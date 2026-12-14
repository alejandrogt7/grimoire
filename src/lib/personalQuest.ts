import { Character } from "@/types/game";

/** What the hero's own quest looks like before it is saved. */
export interface PersonalQuestDraft {
  title: string;
  /** What the hero knows and wants, shown in the journal. */
  description: string;
  /** The single step visible from turn one. */
  firstObjective: string;
  /** DM-only: the truth behind it and the clues that reveal it, in order. */
  secret: string;
  /** Opening scene in second person that puts a concrete lead in front of the hero. */
  openingScene: string;
}

type Objective = { text: string; done: boolean };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Adds a newly uncovered step and/or ticks one off, without ever wiping the list. */
export function applyObjectiveChanges(
  objectives: Objective[],
  addObjective?: string,
  completeObjective?: string
): Objective[] {
  const next = objectives.map((o) => ({ ...o }));
  const add = addObjective?.trim();
  if (add && !next.some((o) => norm(o.text) === norm(add))) next.push({ text: add, done: false });
  const done = completeObjective?.trim();
  if (done) {
    const key = norm(done);
    const hit =
      next.find((o) => !o.done && norm(o.text) === key) ||
      next.find((o) => !o.done && (norm(o.text).includes(key) || key.includes(norm(o.text))));
    if (hit) hit.done = true;
  }
  return next;
}

const clip = (s: unknown, max: number) => (typeof s === "string" ? s.trim().slice(0, max) : "");

/** Accepts the model's JSON only if it has what the game needs; otherwise null so the fallback runs. */
export function normalizePersonalQuest(raw: unknown): PersonalQuestDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const clues = Array.isArray(r.clues) ? r.clues.filter((c) => typeof c === "string" && c.trim()) : [];
  const truth = clip(r.hiddenTruth ?? r.secret, 900);
  const draft: PersonalQuestDraft = {
    title: clip(r.title, 80).replace(/^\[.*?\]\s*/, ""),
    description: clip(r.description, 500),
    firstObjective: clip(r.firstObjective, 160),
    secret: [truth, clues.length ? `Pistas, en orden: ${clues.map((c, i) => `${i + 1}) ${String(c).trim()}`).join(" ")}` : ""]
      .filter(Boolean)
      .join("\n"),
    openingScene: clip(r.openingScene, 1800),
  };
  if (!draft.title || !draft.description || !draft.firstObjective || !truth) return null;
  return draft;
}

/** Used when no model is reachable: still gives the hero a goal born from who they are. */
export function fallbackPersonalQuest(character: Character, openingHook: string): PersonalQuestDraft {
  const story = character.backstory?.trim();
  const firstSentence = story ? story.split(/(?<=[.!?])\s+/)[0] : "";
  return {
    title: `El juramento de ${character.name.split(" ")[0]}`,
    description: story
      ? `${firstSentence} Hay asuntos de tu pasado que siguen sin resolver y no te dejarán en paz.`
      : `Algo de tu pasado como ${character.background.toLowerCase()} sigue pendiente, y este viaje es tu oportunidad de cerrarlo.`,
    firstObjective: "Encontrar la primera pista sobre lo que dejaste atrás",
    secret:
      "Improvisa la verdad a partir de la historia del personaje y mantenla coherente desde que la establezcas. " +
      "Revélala en 3 o 4 pistas repartidas en distintas sesiones; la primera debe aparecer en la escena inicial o la siguiente.",
    openingScene: openingHook,
  };
}

/** The DM-facing block for the personal quest inside the campaign snapshot. */
export function describePersonalQuestForDm(q: {
  title: string;
  description: string;
  objectives: Objective[];
  secret?: string;
}): string {
  const steps = q.objectives.length
    ? q.objectives.map((o) => `${o.done ? "[hecho]" : "[pendiente]"} ${o.text}`).join(" · ")
    : "ninguno todavía";
  return [
    `- [PERSONAL · ACTIVA · nace de la historia del héroe] ${q.title}: ${q.description}`,
    `  Pasos que el héroe conoce: ${steps}`,
    q.secret ? `  VERDAD OCULTA (solo para ti, NUNCA la digas de golpe): ${q.secret}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
