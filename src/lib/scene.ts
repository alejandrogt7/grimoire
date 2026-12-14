/**
 * The current scene: where exactly the hero is, who is around and what has already been established.
 *
 * It is kept by a background "scene keeper" call after every narration (and every out-of-character
 * answer), and every prompt reads it, so the narrator, the referee and the out-of-character DM all agree
 * on one tavern, one crowd and one set of facts. Everything here is pure: the model's output is
 * validated against the world's records and the text that was actually narrated.
 */
import { ScenePresence, SceneState } from "@/types/game";

const MAX_PRESENT = 12;
const MAX_FACTS = 14;
const MAX_EXITS = 6;

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const clip = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

export function emptyScene(settlement: string, now = new Date().toISOString()): SceneState {
  return { place: settlement, settlement, description: "", present: [], facts: [], exits: [], updatedAt: now };
}

/** Travelling to another settlement leaves the old scene behind entirely. */
export function resetSceneForTravel(settlement: string, now = new Date().toISOString()): SceneState {
  return emptyScene(settlement, now);
}

/** What the world knows about each named character, to check the model's claims against. */
export interface SceneNpcRef {
  name: string;
  /** Whether the hero has learnt this name. */
  discovered: boolean;
}

export interface SceneContext {
  settlement: string;
  npcs: SceneNpcRef[];
  /** The narration or out-of-character answer the update was read from. */
  sourceText: string;
  now?: string;
}

/** Finds the world record a name refers to ("Gideon" → "Gideon el Rancio"). */
export function matchNpc(rawName: string, npcs: SceneNpcRef[]): SceneNpcRef | undefined {
  const key = norm(rawName);
  if (key.length < 3) return undefined;
  return (
    npcs.find((n) => norm(n.name) === key) ||
    npcs.find((n) => {
      const full = norm(n.name);
      const first = full.split(" ")[0];
      return (
        (first.length >= 4 && key.split(" ")[0] === first) ||
        (key.length >= 5 && (full.startsWith(key) || key.startsWith(full)))
      );
    })
  );
}

function textMentions(text: string, name: string): boolean {
  const t = ` ${norm(text)} `;
  const full = norm(name);
  if (full.length >= 3 && t.includes(` ${full} `)) return true;
  const first = full.split(" ")[0];
  return first.length >= 4 && t.includes(` ${first} `);
}

function sanitizePresence(raw: unknown, prev: SceneState | null, ctx: SceneContext): ScenePresence | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  let label = clip(r.label ?? r.description, 140);
  const rawName = clip(r.name, 60);
  let name: string | undefined;
  let known = false;

  // A "name" in lower case ("guardia", "tabernero") is a role, not a name.
  if (rawName && /^\p{Lu}/u.test(rawName)) {
    const record = matchNpc(rawName, ctx.npcs);
    const before = prev?.present.find((p) => p.name && norm(p.name) === norm(record?.name || rawName));
    if (record) {
      name = record.name;
      known = record.discovered || textMentions(ctx.sourceText, record.name) || Boolean(before?.known);
    } else if (textMentions(ctx.sourceText, rawName)) {
      // Named in the text itself: the hero heard it.
      name = rawName;
      known = true;
    } else if (before) {
      name = before.name;
      known = before.known;
    }
    // Otherwise the model made the name up: keep only how they look.
  }
  if (!label && name) label = known ? name : "";
  if (!label) return null;

  const countRaw = typeof r.count === "number" ? Math.round(r.count) : Number.parseInt(String(r.count ?? ""), 10);
  const count = Number.isFinite(countRaw) && countRaw >= 2 && countRaw <= 50 ? countRaw : undefined;
  const attitude = clip(r.attitude, 60) || undefined;
  return { label, ...(name ? { name } : {}), known, ...(count ? { count } : {}), ...(attitude ? { attitude } : {}) };
}

/**
 * Applies the scene keeper's answer to the previous scene. Anything missing keeps its previous value;
 * names that match no record and appear nowhere in the text are dropped; facts accumulate.
 */
export function applySceneUpdate(prev: SceneState | null, raw: unknown, ctx: SceneContext): SceneState {
  const now = ctx.now || new Date().toISOString();
  const base = prev && norm(prev.settlement) === norm(ctx.settlement) ? prev : emptyScene(ctx.settlement, now);
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  let present = base.present;
  if (Array.isArray(r.present)) {
    const seen = new Set<string>();
    present = [];
    for (const item of r.present) {
      const p = sanitizePresence(item, base, ctx);
      if (!p) continue;
      const key = norm(p.name || p.label);
      if (seen.has(key)) continue;
      seen.add(key);
      present.push(p);
      if (present.length >= MAX_PRESENT) break;
    }
  }

  const facts = [...base.facts];
  const factKeys = new Set(facts.map(norm));
  for (const f of Array.isArray(r.addFacts) ? r.addFacts : []) {
    const fact = clip(f, 180);
    if (fact.length < 6 || factKeys.has(norm(fact))) continue;
    facts.push(fact);
    factKeys.add(norm(fact));
  }

  const exits = Array.isArray(r.exits)
    ? r.exits.map((e) => clip(e, 80)).filter(Boolean).slice(0, MAX_EXITS)
    : base.exits;

  return {
    place: clip(r.place, 120) || base.place || ctx.settlement,
    settlement: ctx.settlement,
    description: clip(r.description, 320) || base.description,
    present,
    facts: facts.slice(-MAX_FACTS),
    exits,
    updatedAt: now,
  };
}

function placeLine(scene: SceneState): string {
  const inside = norm(scene.place).includes(norm(scene.settlement.split("(")[0]));
  return `${scene.place}${inside || norm(scene.place) === norm(scene.settlement) ? "" : ` (en ${scene.settlement})`}`;
}

function presenceLine(p: ScenePresence, audience: "dm" | "player"): string {
  const who = `${p.count ? `${p.count}× ` : ""}${p.label}`;
  let nameNote = "";
  if (p.name && p.known && norm(p.label) !== norm(p.name) && !norm(p.label).includes(norm(p.name))) nameNote = ` — ${p.name}`;
  if (p.name && !p.known && audience === "dm") {
    nameNote = ` — en realidad es ${p.name} [el héroe NO sabe su nombre: no lo uses hasta que se presente o alguien lo diga]`;
  }
  return `- ${who}${nameNote}${p.attitude ? ` (${p.attitude})` : ""}`;
}

/** The scene block for prompts. The player's version never carries names the hero has not learnt. */
export function formatScene(scene: SceneState | null | undefined, audience: "dm" | "player"): string {
  if (!scene || (!scene.description && !scene.present.length && !scene.facts.length && norm(scene.place) === norm(scene.settlement))) {
    return audience === "dm"
      ? `Lugar exacto: aún sin fijar dentro de ${scene?.settlement || "la zona actual"}. Manda la última narración; si algo no está claro, decídelo de forma verosímil y mantenlo a partir de ahí.`
      : `Lugar exacto: lo que describa la última narración${scene?.settlement ? ` (en ${scene.settlement})` : ""}.`;
  }
  const lines = [`Lugar exacto: ${placeLine(scene)}`];
  if (scene.description) lines.push(`Cómo es: ${scene.description}`);
  lines.push(
    scene.present.length
      ? `Presentes ahora:\n${scene.present.map((p) => presenceLine(p, audience)).join("\n")}`
      : "Presentes ahora: nadie a la vista aparte del héroe y su grupo."
  );
  if (scene.facts.length) lines.push(`Ya establecido (no lo contradigas): ${scene.facts.join(" · ")}`);
  if (scene.exits.length) lines.push(`Cerca / salidas: ${scene.exits.join(", ")}`);
  return lines.join("\n");
}

/** Names of the people in the scene, to bring their full cards into the prompt. */
export function sceneNames(scene: SceneState | null | undefined): string[] {
  return (scene?.present || []).map((p) => p.name).filter((n): n is string => Boolean(n));
}
