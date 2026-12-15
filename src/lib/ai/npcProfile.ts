import { getCampaignBundle, upsertNpc } from "@/lib/db";
import { norm, sceneNames } from "@/lib/scene";
import { CampaignBundle, NpcRecord, NpcStatblock } from "@/types/game";
import { callForgeJson } from "./worldForge";

/**
 * Gives the people the hero is getting close to a sheet of tastes: personality, what they like and
 * hate, what they love talking about and how they are in intimacy.
 * The narrator plays them by it and the referee rewards (or punishes) the hero for heeding it.
 * Filled in the background after a turn, one person at a time, and never overwrites what exists.
 */

interface ProfileDraft {
  personality?: string;
  likes?: string[];
  dislikes?: string[];
  topics?: string[];
  intimacy?: string;
}

const SYSTEM = `Eres un guionista de personajes para una partida de rol de fantasía. Escribes en español, concreto y con personalidad, sin clichés.
Devuelve SOLO un JSON válido.`;

function missing(npc: NpcRecord, central: boolean): Array<keyof ProfileDraft> {
  const s = npc.statblock || ({} as NpcStatblock);
  const out: Array<keyof ProfileDraft> = [];
  if (!s.personality?.trim()) out.push("personality");
  if (!s.likes?.length) out.push("likes");
  if (!s.dislikes?.length) out.push("dislikes");
  if (!s.topics?.length) out.push("topics");
  // How someone is in bed only matters once there is attraction, or they are at the heart of the scene.
  if (((npc.affection ?? 0) >= 42 || central) && !s.intimacy?.trim()) out.push("intimacy");
  return out;
}

/**
 * The names a person goes by in the scene: their record's name, plus the scene's name for them when the
 * referee stored them by what they are ("Cortesana Elfa") and the story has since named them ("Eolande").
 */
function namesFor(bundle: CampaignBundle, n: NpcRecord): string[] {
  const key = norm(n.name);
  const linked = (bundle.campaign.scene?.present || [])
    .filter((p) => p.name && norm(p.name) !== key && norm(p.label).includes(key))
    .map((p) => p.name as string);
  return [n.name, ...linked];
}

/** Someone the hero is getting to know, in this scene or travelling with them, who lacks part of their sheet. */
export function profileCandidate(bundle: CampaignBundle): { npc: NpcRecord; fields: Array<keyof ProfileDraft> } | null {
  const companions = new Set(bundle.companions.map((c) => norm(c.name)));
  const lastNarrations = bundle.messages.filter((m) => m.role === "assistant").slice(-3).map((m) => norm(m.content));
  // At the heart of the scene: named in at least two of the last three narrations.
  const central = (n: NpcRecord) =>
    namesFor(bundle, n).some((nm) => lastNarrations.filter((t) => t.includes(norm(nm))).length >= 2);
  const ranked = bundle.npcs
    .filter((n) => n.status !== "dead" && n.statblock?.discovered !== false)
    .filter((n) => namesFor(bundle, n).length > 1 || sceneNames(bundle.campaign.scene).map(norm).includes(norm(n.name)) || companions.has(norm(n.name)))
    .filter((n) => (n.affection ?? 0) >= 12 || n.trust >= 26 || companions.has(norm(n.name)) || central(n))
    .map((n) => ({ npc: n, fields: missing(n, central(n)) }))
    .filter((c) => c.fields.length > 0)
    .sort((a, b) => (b.npc.affection ?? 0) - (a.npc.affection ?? 0));
  return ranked[0] ?? null;
}

function recentLines(bundle: CampaignBundle, npc: NpcRecord): string {
  const keys = namesFor(bundle, npc).map((nm) => norm(nm.split(/\s+/)[0]));
  return bundle.messages
    .filter((m) => m.role === "assistant" && keys.some((k) => norm(m.content).includes(k)))
    .slice(-3)
    .map((m) => m.content.slice(0, 700))
    .join("\n---\n");
}

function list(v: unknown, max = 4): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => String(x).trim()).filter(Boolean).slice(0, max);
  return out.length ? out : undefined;
}

export async function fillNpcProfiles(campaignId: string): Promise<void> {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) return;
  const pick = profileCandidate(bundle);
  if (!pick) return;
  const { npc, fields } = pick;
  const s = npc.statblock || ({} as NpcStatblock);

  const ask: string[] = [];
  if (fields.includes("personality")) ask.push(`"personality": "carácter, forma de hablar, virtudes y defectos (2-3 frases)"`);
  if (fields.includes("likes")) ask.push(`"likes": ["3-4 cosas concretas que le ganan (gestos, regalos, actitudes)"]`);
  if (fields.includes("dislikes")) ask.push(`"dislikes": ["3-4 cosas concretas que le molestan o le ofenden"]`);
  if (fields.includes("topics")) ask.push(`"topics": ["3-4 temas de los que disfruta hablando"]`);
  if (fields.includes("intimacy")) {
    ask.push(
      `"intimacy": "cómo es en la intimidad, 2-3 frases concretas y adultas: qué le excita, qué le gusta hacer y que le hagan, si toma la iniciativa o se deja llevar, cómo habla"`
    );
  }

  const user = `Personaje (ADULTO) de la partida "${bundle.campaign.title}" (${bundle.campaign.setting}):
Nombre: ${namesFor(bundle, npc).slice(-1)[0]} — ${npc.title}
Descripción: ${npc.description}
${s.appearance ? `Aspecto: ${s.appearance}\n` : ""}${npc.agenda ? `Lo que busca: ${npc.agenda}\n` : ""}${s.personality ? `Personalidad ya establecida (respétala): ${s.personality}\n` : ""}${s.likes?.length ? `Le gusta (ya establecido): ${s.likes.join(", ")}\n` : ""}Relación con ${bundle.character.name}: afecto ${npc.affection ?? 0}/100, confianza ${npc.trust}, respeto ${npc.respect}.
${npc.memories.length ? `Lo vivido con el héroe:\n${npc.memories.slice(-6).map((m) => `- ${m.summary}`).join("\n")}\n` : ""}${recentLines(bundle, npc) ? `Cómo se ha comportado en la historia:\n${recentLines(bundle, npc)}\n` : ""}
Completa su ficha siendo coherente con todo lo anterior. Devuelve SOLO:
{ ${ask.join(", ")} }`;

  const draft = await callForgeJson<ProfileDraft>(SYSTEM, user, 700);
  if (!draft) return;

  const patch: Partial<NpcStatblock> = {};
  if (fields.includes("personality") && typeof draft.personality === "string" && draft.personality.trim()) {
    patch.personality = draft.personality.trim().slice(0, 500);
  }
  if (fields.includes("likes")) patch.likes = list(draft.likes);
  if (fields.includes("dislikes")) patch.dislikes = list(draft.dislikes);
  if (fields.includes("topics")) patch.topics = list(draft.topics);
  if (fields.includes("intimacy") && typeof draft.intimacy === "string" && draft.intimacy.trim()) {
    patch.intimacy = draft.intimacy.trim().slice(0, 600);
  }
  const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<NpcStatblock>;
  if (Object.keys(clean).length === 0) return;

  // The turn may have been undone or the person gone meanwhile: only fill a sheet that still exists.
  const fresh = getCampaignBundle(campaignId)?.npcs.find((n) => n.id === npc.id);
  if (!fresh) return;
  upsertNpc(campaignId, { name: fresh.name, statblock: clean });
}
