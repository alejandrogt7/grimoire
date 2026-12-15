/**
 * Campaign flow: everything that keeps the story moving and coherent BETWEEN player actions.
 *
 * - Director: deterministic, zero-LLM checks after every narrated turn (world clock, completed threat
 *   clocks, off-screen NPC agendas, stalled scenes) that leave hidden "[DIRECTOR]" directives for the
 *   next Referee/Narrator call.
 * - Archivist (background LLM): persists NPCs, quests, rumors and key facts the Narrator invented, so
 *   prose never drifts away from the database.
 * - Memory (background LLM): real chapter summaries at natural scene boundaries and periodic
 *   consolidation of the DM notes.
 */
import {
  addChapter,
  addMessage,
  getCampaignBundle,
  getSettings,
  saveLocationsBatch,
  updateCampaign,
  updateChapter,
  upsertClock,
  upsertLocation,
  upsertNpc,
  upsertQuest,
} from "@/lib/db";
import { buildExtractiveChapterSummary, splitDmNotes } from "@/lib/memory";
import { simulateWorldTick } from "@/lib/simulation";
import { updateSceneFromText } from "./sceneKeeper";
import { fillNpcProfiles } from "./npcProfile";
import { CampaignBundle, ChatMessage } from "@/types/game";
import { callLLM, extractJsonObject, LLMMessage } from "./providers";
import {
  DIRECTOR_PREFIX,
  formatDirectivesBlock,
  getPendingDirectives,
  isDirectorMessage,
  isStoryMessage,
} from "./directives";

export { DIRECTOR_PREFIX, formatDirectivesBlock, getPendingDirectives, isDirectorMessage };

/** One time-of-day slot passes every N player actions (outside combat). */
const TIME_TICK_EVERY_ACTIONS = 8;
/** A scene is "stalled" after this many consecutive narrated turns with no mechanical change. */
const LULL_WINDOW = 6;
/** Chapters close at a scene boundary once they have this many story messages… */
const CHAPTER_MIN_MESSAGES = 8;
/** …or unconditionally at this many. */
const CHAPTER_MAX_MESSAGES = 24;
/** Above this many chars of dynamic DM notes, condense them in the background. */
const DM_NOTES_SOFT_LIMIT = 2600;
/** Max time a new player action waits for the previous turn's scene update. */
const SCENE_WAIT_MS = 15000;

function addDirective(campaignId: string, text: string): void {
  addMessage(campaignId, "system", `${DIRECTOR_PREFIX} ${text}`);
}

// ---------------------------------------------------------------------------------------------
// Background queue (one chain per campaign so archivist/memory writes never interleave)
// ---------------------------------------------------------------------------------------------

const backgroundQueues = new Map<string, Promise<void>>();
/** The latest scene update per campaign: the only background work a new turn has to wait for. */
const sceneTasks = new Map<string, Promise<void>>();

function enqueueBackground(campaignId: string, label: string, task: () => Promise<void>): Promise<void> {
  const prev = backgroundQueues.get(campaignId) ?? Promise.resolve();
  const next: Promise<void> = prev
    .then(task)
    .catch((err) => {
      console.warn(`[Grimoire] Background task "${label}" failed:`, err instanceof Error ? err.message : err);
    })
    .finally(() => {
      if (backgroundQueues.get(campaignId) === next) backgroundQueues.delete(campaignId);
    });
  backgroundQueues.set(campaignId, next);
  return next;
}

/**
 * Updates the scene from a narration or an out-of-character answer, in the background.
 * Dropped if the message it was read from has been undone by then.
 */
export function queueSceneUpdate(campaignId: string, text: string, guardMessageId?: string): void {
  const task = enqueueBackground(campaignId, "scene", () =>
    updateSceneFromText(campaignId, text, () => !guardMessageId || messageStillExists(campaignId, guardMessageId))
  );
  sceneTasks.set(campaignId, task);
  void task.finally(() => {
    if (sceneTasks.get(campaignId) === task) sceneTasks.delete(campaignId);
  });
}

/**
 * Lets the next turn see the scene the previous turn left, without blocking forever.
 * Only the scene update is awaited: the archivist, chapter summaries and DM notes that are
 * queued after it keep running in the background and land a turn later at worst.
 */
export async function awaitSceneWork(campaignId: string): Promise<void> {
  const pending = sceneTasks.get(campaignId);
  if (!pending) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    pending,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SCENE_WAIT_MS);
    }),
  ]);
  if (timer) clearTimeout(timer);
}

function backgroundConfig() {
  const settings = getSettings();
  return { settings, config: settings.sameModelForBoth ? settings.narrator : settings.referee };
}

async function callBackgroundJson<T>(system: string, user: string): Promise<T | null> {
  const { settings, config } = backgroundConfig();
  const messages: LLMMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const resp = await callLLM({ config, settings, messages, jsonMode: true });
  return extractJsonObject<T>(resp.text);
}

/** Background work must not write into a turn that the player has since undone. */
function messageStillExists(campaignId: string, messageId: string): boolean {
  return Boolean(getCampaignBundle(campaignId)?.messages.some((m) => m.id === messageId));
}

// ---------------------------------------------------------------------------------------------
// Director (deterministic)
// ---------------------------------------------------------------------------------------------

function pickOne<T>(items: T[], seed: number): T | undefined {
  if (!items.length) return undefined;
  return items[Math.abs(seed) % items.length];
}

function runWorldClock(bundle: CampaignBundle, stateChanges: string[]): void {
  const campaignId = bundle.campaign.id;
  if (bundle.campaign.combatState.active) return;
  const playerActions = bundle.messages.filter(
    (m) => m.role === "user" && !m.content.trim().startsWith("/")
  ).length;
  const timeAlreadyMoved = stateChanges.some((c) => c.startsWith("Tiempo:"));
  if (playerActions === 0 || playerActions % TIME_TICK_EVERY_ACTIONS !== 0 || timeAlreadyMoved) return;

  const tick = simulateWorldTick({
    locations: bundle.locations,
    clocks: bundle.clocks,
    currentTime: bundle.campaign.inWorldTime,
    timeSteps: 1,
  });
  saveLocationsBatch(tick.updatedLocations);
  for (const nc of tick.newClocks) upsertClock(campaignId, nc);
  updateCampaign(campaignId, { inWorldTime: tick.nextTimeLabel });

  // Secret plots (hidden clocks) and manhunts advance on their own while time passes.
  for (const clock of bundle.clocks) {
    if (clock.filled >= clock.segments) continue;
    if (clock.hidden || clock.title.startsWith("Búsqueda y Captura")) {
      upsertClock(campaignId, { title: clock.title, delta: 1 });
    }
  }

  // One NPC elsewhere in the world moves their agenda forward.
  const here = bundle.campaign.currentLocation.toLowerCase();
  const offscreen = bundle.npcs.filter(
    (n) => n.status === "alive" && n.agenda?.trim() && n.location && n.location.toLowerCase() !== here
  );
  const mover = pickOne(offscreen, playerActions);
  if (mover) {
    addDirective(
      campaignId,
      `AGENDA FUERA DE ESCENA: ${mover.name} (${mover.location}) avanza en su plan: "${mover.agenda}". Si encaja, deja que el jugador note sus consecuencias (un rumor, un mensajero, un cambio en la ciudad); no lo fuerces si la escena actual no lo permite.`
    );
  }

  addMessage(campaignId, "system", `⏳ El tiempo pasa: ${tick.nextTimeLabel}`);
}

function runClockConsequences(bundle: CampaignBundle): boolean {
  let fired = false;
  for (const clock of bundle.clocks) {
    if (clock.filled < clock.segments) continue;
    const marker = `${DIRECTOR_PREFIX} RELOJ COMPLETO: ${clock.title} —`;
    if (bundle.messages.some((m) => m.role === "system" && m.content.startsWith(marker))) continue;
    addMessage(
      bundle.campaign.id,
      "system",
      `${marker} ${clock.description || "la amenaza se cumple"}. La amenaza se materializa AHORA o en la próxima escena: muestra consecuencias concretas en el mundo y deja reaccionar al jugador.`
    );
    if (!clock.hidden) {
      addMessage(bundle.campaign.id, "system", `⚠️ El reloj «${clock.title}» se ha completado.`);
    }
    fired = true;
  }
  return fired;
}

function runLullDirector(bundle: CampaignBundle): void {
  if (bundle.campaign.combatState.active) return;
  const story = bundle.messages.filter(isStoryMessage);
  const recentAssistant = story.filter((m) => m.role === "assistant").slice(-LULL_WINDOW);
  if (recentAssistant.length < LULL_WINDOW) return;
  const stalled = recentAssistant.every((m) => !(m.metadata?.stateChanges?.length));
  if (!stalled) return;
  // Don't nag: at most one hook per stalled stretch.
  if (bundle.messages.slice(-LULL_WINDOW * 3).some(isDirectorMessage)) return;

  const here = bundle.campaign.currentLocation.toLowerCase();
  const latent = bundle.quests.filter((q) => q.status === "unoffered");
  const localQuest =
    latent.find((q) => `${q.title} ${q.description}`.toLowerCase().includes(here)) || latent[0];
  if (localQuest) {
    addDirective(
      bundle.campaign.id,
      `GANCHO: la escena se ha estancado. Introduce de forma natural (un PNJ que se acerca, una noticia, un incidente) la misión latente «${localQuest.title}»: ${localQuest.description}. Pásala a "offered" cuando se la ofrezcan.`
    );
    return;
  }

  const localNpc = bundle.npcs.find(
    (n) => n.status === "alive" && n.agenda?.trim() && n.location?.toLowerCase() === here
  );
  if (localNpc) {
    addDirective(
      bundle.campaign.id,
      `GANCHO: la escena se ha estancado. ${localNpc.name} actúa según su agenda ("${localNpc.agenda}") y aborda al jugador o provoca un incidente que exija una decisión.`
    );
    return;
  }

  addDirective(
    bundle.campaign.id,
    "GANCHO: la escena se ha estancado. Haz que ocurra algo concreto que obligue a decidir (una llegada inesperada, una amenaza, una oportunidad), coherente con los relojes, rumores y facciones del mundo."
  );
}

// ---------------------------------------------------------------------------------------------
// Archivist (background LLM): persist what the Narrator invented
// ---------------------------------------------------------------------------------------------

interface ArchivistOutput {
  npcs?: Array<{ name?: string; title?: string; description?: string; location?: string; agenda?: string }>;
  quests?: Array<{ title?: string; description?: string; status?: string }>;
  rumors?: string[];
  facts?: string[];
}

const ARCHIVIST_SYSTEM = `Eres el ARCHIVISTA de una partida de rol D&D 5e. Lees la última narración del Dungeon Master y extraes SOLO hechos NUEVOS que deben quedar registrados para que la historia sea coherente más adelante.
Devuelve ÚNICAMENTE un JSON con esta forma (listas vacías si no hay nada):
{
  "npcs": [{ "name": "Nombre propio", "title": "oficio/rol", "description": "1 frase", "location": "dónde está", "agenda": "qué quiere (si se intuye)" }],
  "quests": [{ "title": "", "description": "1-2 frases", "status": "offered" | "unoffered" }],
  "rumors": ["rumor que circula, 1 frase"],
  "facts": ["promesa, deuda, pista, acuerdo u objeto clave, 1 frase"]
}
REGLAS:
- "npcs": solo personajes con NOMBRE PROPIO que NO estén en la lista de PNJs conocidos. Nada de "un guardia" o "la multitud".
- "quests": "offered" solo si alguien le ofrece explícitamente un trabajo al jugador; "unoffered" si se menciona un problema concreto que podría convertirse en misión. Nunca repitas misiones conocidas.
- "facts": máximo 3, solo cosas que un DM apuntaría en sus notas (no describas el ambiente).
- No inventes nada que no esté en la narración.`;

async function runArchivist(campaignId: string, narrativeMessageId: string, actionText: string, narrative: string) {
  if (!messageStillExists(campaignId, narrativeMessageId)) return;
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) return;

  const knownNpcs = bundle.npcs.map((n) => n.name);
  const knownQuests = bundle.quests.map((q) => q.title);
  const out = await callBackgroundJson<ArchivistOutput>(
    ARCHIVIST_SYSTEM,
    `Lugar actual: ${bundle.campaign.currentLocation}
PNJs conocidos: ${knownNpcs.join(", ") || "ninguno"}
Misiones conocidas: ${knownQuests.join(", ") || "ninguna"}

ACCIÓN DEL JUGADOR: ${actionText}

NARRACIÓN DEL DM:
${narrative}`
  );
  if (!out || !messageStillExists(campaignId, narrativeMessageId)) return;

  const fresh = getCampaignBundle(campaignId);
  if (!fresh) return;
  const npcNames = new Set(fresh.npcs.map((n) => n.name.toLowerCase()));
  const questTitles = new Set(fresh.quests.map((q) => q.title.toLowerCase()));
  const narrativeLower = narrative.toLowerCase();

  for (const npc of (out.npcs || []).slice(0, 4)) {
    const name = npc.name?.trim();
    // Must be new AND literally present in the narration (guards against archivist hallucinations).
    if (!name || name.length < 3 || npcNames.has(name.toLowerCase()) || !narrativeLower.includes(name.toLowerCase())) continue;
    upsertNpc(campaignId, {
      name,
      title: npc.title?.trim() || undefined,
      description: npc.description?.trim() || "",
      location: npc.location?.trim() || fresh.campaign.currentLocation,
      agenda: npc.agenda?.trim() || undefined,
      statblock: { discovered: true },
      addMemory: {
        summary: `Conoció a ${fresh.character.name} en ${fresh.campaign.currentLocation}.`,
        impact: "neutral",
        date: fresh.campaign.inWorldTime,
      },
    });
    npcNames.add(name.toLowerCase());
  }

  for (const q of (out.quests || []).slice(0, 2)) {
    const title = q.title?.trim();
    if (!title || questTitles.has(title.toLowerCase())) continue;
    upsertQuest(campaignId, {
      title,
      description: q.description?.trim() || "",
      status: q.status === "offered" ? "offered" : "unoffered",
    });
    questTitles.add(title.toLowerCase());
  }

  for (const rumor of (out.rumors || []).slice(0, 2)) {
    if (!rumor?.trim()) continue;
    upsertLocation(campaignId, { name: fresh.campaign.currentLocation, addRumor: { text: rumor.trim(), heat: 1 } });
  }

  const facts = (out.facts || []).map((f) => f?.trim()).filter(Boolean).slice(0, 3);
  if (facts.length) {
    const notes = fresh.campaign.dmNotes?.trim() || "";
    const additions = facts.filter((f) => !notes.includes(f!)).map((f) => `• [Hecho] ${f}`);
    if (additions.length) {
      updateCampaign(campaignId, { dmNotes: [notes, ...additions].filter(Boolean).join("\n") });
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Memory: chapters at scene boundaries + DM notes consolidation
// ---------------------------------------------------------------------------------------------

function storyMessagesSinceLastChapter(bundle: CampaignBundle): ChatMessage[] {
  const last = bundle.chapters[bundle.chapters.length - 1];
  const story = bundle.messages.filter(isStoryMessage);
  return last ? story.filter((m) => m.createdAt > last.createdAt) : story;
}

function isSceneBoundary(stateChanges: string[]): boolean {
  return stateChanges.some(
    (c) =>
      c.startsWith("Lugar:") ||
      c.includes("Combate finalizado") ||
      c.includes("enemigos han sido derrotados") ||
      c.startsWith("Descanso largo")
  );
}

function maybeCloseChapter(campaignId: string, stateChanges: string[]): { chapterId: string; messages: ChatMessage[] } | null {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) return null;
  const since = storyMessagesSinceLastChapter(bundle);
  const shouldClose =
    (isSceneBoundary(stateChanges) && since.length >= CHAPTER_MIN_MESSAGES) ||
    since.length >= CHAPTER_MAX_MESSAGES;
  if (!shouldClose) return null;

  const nextNum = bundle.chapters.length + 1;
  // Immediate extractive summary so memory is never empty; the background LLM pass upgrades it.
  const chap = buildExtractiveChapterSummary(since, nextNum, bundle.campaign.currentLocation);
  const record = addChapter(campaignId, {
    chapterNumber: nextNum,
    title: chap.title,
    summary: chap.summary,
    inWorldTime: bundle.campaign.inWorldTime,
  });
  return { chapterId: record.id, messages: since };
}

async function summarizeChapterWithLLM(chapterId: string, chapterNumber: number, messages: ChatMessage[]) {
  const transcript = messages
    .map((m) => `${m.role === "user" ? "JUGADOR" : "DM"}: ${m.content.length > 700 ? `${m.content.slice(0, 700)}…` : m.content}`)
    .join("\n\n");
  const out = await callBackgroundJson<{ title?: string; summary?: string }>(
    `Eres el cronista de una campaña de D&D. Resume el capítulo para la memoria a largo plazo del DM.
Devuelve SOLO JSON: { "title": "título evocador corto (máx 6 palabras)", "summary": "4-6 frases: qué pasó, decisiones del jugador, PNJs implicados y consecuencias. Termina con 'Hilos abiertos: ...' listando lo pendiente." }
No inventes nada que no esté en la transcripción.`,
    transcript.slice(-12000)
  );
  if (!out?.summary?.trim()) return;
  updateChapter(chapterId, {
    title: out.title?.trim() ? `Capítulo ${chapterNumber}: ${out.title.trim()}` : undefined,
    summary: out.summary.trim().slice(0, 1200),
  });
}

async function consolidateDmNotes(campaignId: string) {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) return;
  const original = bundle.campaign.dmNotes || "";
  const { dynamic } = splitDmNotes(original);
  if (dynamic.join("\n").length <= DM_NOTES_SOFT_LIMIT) return;

  const out = await callBackgroundJson<{ notes?: string[] }>(
    `Eres el ayudante del Dungeon Master. Condensa sus notas de campaña sin perder NINGÚN hecho importante para la trama (muertes, traiciones, deudas, promesas, secretos descubiertos, alianzas, objetos clave, amenazas en curso). Fusiona duplicados y elimina detalles irrelevantes.
Devuelve SOLO JSON: { "notes": ["nota breve 1", "nota breve 2", ...] } con un máximo de 18 notas.`,
    dynamic.join("\n")
  );
  const condensed = (out?.notes || []).map((n) => n?.trim()).filter(Boolean) as string[];
  if (!condensed.length) return;

  // Re-read: keep anything appended while the LLM was working.
  const current = getCampaignBundle(campaignId)?.campaign.dmNotes || "";
  const now = splitDmNotes(current);
  const appendedMeanwhile = now.dynamic.filter((l) => !dynamic.includes(l));
  const rebuilt = [
    now.bible,
    ...now.playerNotes,
    ...condensed.map((n) => (n.startsWith("•") ? n : `• ${n}`)),
    ...appendedMeanwhile,
  ]
    .filter(Boolean)
    .join("\n");
  updateCampaign(campaignId, { dmNotes: rebuilt });
}

// ---------------------------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------------------------

/**
 * Runs after every narrated player turn. Deterministic parts run inline (cheap, no LLM); LLM parts
 * are queued in the background so the player can keep reading/typing.
 */
export function runPostTurnFlow(params: {
  campaignId: string;
  narrativeMessageId: string;
  actionText: string;
  narrative: string;
  stateChanges: string[];
}): void {
  const { campaignId } = params;
  const before = getCampaignBundle(campaignId);
  if (!before) return;

  runWorldClock(before, params.stateChanges);

  const afterClock = getCampaignBundle(campaignId);
  if (afterClock) {
    const fired = runClockConsequences(afterClock);
    if (!fired) runLullDirector(afterClock);
  }

  const chapter = maybeCloseChapter(campaignId, params.stateChanges);
  const chapterNumber = getCampaignBundle(campaignId)?.chapters.length ?? 0;

  // Scene first: it is what the next turn needs most (where exactly, who is around).
  queueSceneUpdate(
    campaignId,
    `ACCIÓN DEL JUGADOR: ${params.actionText}\n\nNARRACIÓN DEL MASTER:\n${params.narrative}`,
    params.narrativeMessageId
  );
  enqueueBackground(campaignId, "archivist", () =>
    runArchivist(campaignId, params.narrativeMessageId, params.actionText, params.narrative)
  );
  if (chapter) {
    enqueueBackground(campaignId, "chapter-summary", () =>
      summarizeChapterWithLLM(chapter.chapterId, chapterNumber, chapter.messages)
    );
  }
  enqueueBackground(campaignId, "dm-notes", () => consolidateDmNotes(campaignId));
  // Whoever the hero is getting close to gets a sheet of tastes to be played by.
  enqueueBackground(campaignId, "npc-profile", () => fillNpcProfiles(campaignId));
}
