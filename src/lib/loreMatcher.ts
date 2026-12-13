import {
  InventoryItem,
  LocationRecord,
  NpcRecord,
  QuestRecord,
  Spell,
} from "../types/game";

export interface LoreIndex {
  npcs: NpcRecord[];
  locations: LocationRecord[];
  items: InventoryItem[];
  spells: Spell[];
  quests: QuestRecord[];
}

export type EntityMatch =
  | { kind: "npc"; name: string; data: NpcRecord }
  | { kind: "location"; name: string; data: LocationRecord }
  | { kind: "item"; name: string; data: InventoryItem }
  | { kind: "spell"; name: string; data: Spell }
  | { kind: "quest"; name: string; data: QuestRecord };

export interface LoreMatcher {
  regex: RegExp | null;
  lookup: Map<string, EntityMatch>;
}

export interface LoreSegment {
  text: string;
  entity?: EntityMatch;
}

/** Lowercase, no accents, single spaces: the key used to map any typed variant back to its entity. */
export function normalizeLoreKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const ACCENT_CLASSES: Record<string, string> = {
  a: "[aáàäâ]",
  e: "[eéèëê]",
  i: "[iíìïî]",
  o: "[oóòöô]",
  u: "[uúùüû]",
  n: "[nñ]",
  c: "[cç]",
};

/** Regex source for an alias that tolerates missing/extra accents and flexible spacing. */
function accentTolerantPattern(alias: string): string {
  return Array.from(normalizeLoreKey(alias))
    .map((ch) => {
      if (ch === " ") return "\\s+";
      if (ACCENT_CLASSES[ch]) return ACCENT_CLASSES[ch];
      return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("");
}

// Titles and particles that must never match on their own ("Capitán", "de", "Lord"...).
const NAME_PART_STOPWORDS = new Set([
  "capitan", "capitana", "lord", "lady", "senor", "senora", "sir", "ser", "dama", "maese", "maestro",
  "maestra", "hermano", "hermana", "padre", "madre", "rey", "reina", "principe", "princesa", "duque",
  "duquesa", "conde", "condesa", "baron", "baronesa", "sargento", "teniente", "general",
  "viejo", "vieja", "joven", "gran", "alto", "alta", "del", "de", "la", "el", "los", "las", "y", "the",
  "of", "von", "van", "posadera", "posadero", "tabernero", "tabernera", "guardia", "mercader",
]);

/**
 * Builds the matcher for the chronicle and the composer. Besides full names it also recognises the
 * distinctive part of an NPC name ("Harlen" → "Capitán Harlen") and the base name of a location
 * ("Puerta de Baldur" → "Puerta de Baldur (Costa de la Espada)"), always accent-insensitive.
 * A partial alias shared by two entities is dropped, so it never points at the wrong one.
 */
export function buildLoreMatcher(lore?: LoreIndex): LoreMatcher {
  const lookup = new Map<string, EntityMatch>();
  if (!lore) return { regex: null, lookup };

  const all: EntityMatch[] = [
    ...lore.npcs.map((d) => ({ kind: "npc" as const, name: d.name, data: d })),
    ...lore.locations.map((d) => ({ kind: "location" as const, name: d.name, data: d })),
    ...lore.items.map((d) => ({ kind: "item" as const, name: d.name, data: d })),
    ...lore.spells.map((d) => ({ kind: "spell" as const, name: d.name, data: d })),
    ...lore.quests.map((d) => ({ kind: "quest" as const, name: d.title, data: d })),
  ].filter((e) => e.name && e.name.trim().length >= 3);

  const full = new Map<string, EntityMatch>();
  for (const e of all) {
    const key = normalizeLoreKey(e.name);
    if (!full.has(key)) full.set(key, e);
  }

  const partial = new Map<string, EntityMatch | null>(); // null = ambiguous
  const addPartial = (alias: string, e: EntityMatch) => {
    const key = normalizeLoreKey(alias);
    if (key.length < 4 || full.has(key)) return;
    const prev = partial.get(key);
    if (prev === undefined) partial.set(key, e);
    else if (prev !== null && prev.data !== e.data) partial.set(key, null);
  };

  for (const e of all) {
    if (e.kind === "npc") {
      for (const part of e.name.split(/[\s,]+/)) {
        const key = normalizeLoreKey(part);
        if (!NAME_PART_STOPWORDS.has(key)) addPartial(part, e);
      }
    } else if (e.kind === "location") {
      const base = e.name.split("(")[0].trim();
      if (base !== e.name.trim()) addPartial(base, e);
    }
  }

  for (const [key, e] of full) lookup.set(key, e);
  for (const [key, e] of partial) if (e) lookup.set(key, e);

  // Longest aliases first so "Puerta de Baldur" wins over "Baldur".
  const aliases = Array.from(lookup.keys()).sort((a, b) => b.length - a.length);
  if (!aliases.length) return { regex: null, lookup };
  const regex = new RegExp(
    `(?<![\\p{L}\\p{N}])(${aliases.map(accentTolerantPattern).join("|")})(?![\\p{L}\\p{N}])`,
    "giu"
  );
  return { regex, lookup };
}

/** Splits plain text into plain/entity segments using a matcher. */
export function segmentLoreText(text: string, matcher: LoreMatcher): LoreSegment[] {
  if (!matcher.regex || !text) return [{ text }];
  const segments: LoreSegment[] = [];
  let last = 0;
  matcher.regex.lastIndex = 0;
  for (const m of text.matchAll(matcher.regex)) {
    const start = m.index ?? 0;
    const entity = matcher.lookup.get(normalizeLoreKey(m[0]));
    if (!entity) continue;
    if (start > last) segments.push({ text: text.slice(last, start) });
    segments.push({ text: m[0], entity });
    last = start + m[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last) });
  return segments.length ? segments : [{ text }];
}
