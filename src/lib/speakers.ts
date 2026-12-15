import { CampaignBundle } from "@/types/game";

/**
 * Who speaks in each paragraph of a narration, so the chronicle can show it like a group chat:
 * the DM narrates, and a paragraph where a character talks becomes that character's message, with their portrait.
 * Read from the text alone (no extra model call): a paragraph with dialogue goes to the person named closest to it.
 */

export interface Speaker {
  /** Stable key for React and lookups: "npc:<id>", "companion:<id>", "hero". */
  key: string;
  kind: "npc" | "companion" | "hero";
  id: string;
  /** What the chat shows: the name if the hero knows it, otherwise how the hero sees them ("Tabernero"). */
  display: string;
  known: boolean;
  portrait?: string;
  /** Text that refers to them in the narration: names (case kept) and, for people known only by sight, their label. */
  aliases: Array<{ text: string; caseSensitive: boolean }>;
}

export interface NarrationSegment {
  speaker: Speaker | null;
  paragraphs: string[];
}

/** Words that look like first names but are common Spanish words, so they never count as a name on their own. */
const COMMON_WORDS = new Set(
  "el la los las un una mar sol luz paz rosa flor alba luna fe gracia piedad dolores rey reina lord lady señor señora don doña sir hermano hermana padre madre capitán capitana maestre".split(" ")
);

function firstName(name: string): string | null {
  const first = name.trim().split(/\s+/)[0] || "";
  if (first.length < 4 || first === name.trim() || COMMON_WORDS.has(first.toLowerCase())) return null;
  return first;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** How someone known only by sight is labelled: "el tabernero, calvo…" → "Tabernero". */
export function labelForDisplay(label: string): string {
  const head = label.split(/[,(;]/)[0].trim().replace(/^(el|la|los|las|un|una)\s+/i, "");
  return capitalise(head);
}

export function buildSpeakers(bundle: Pick<CampaignBundle, "npcs" | "companions" | "campaign">): Speaker[] {
  const speakers: Speaker[] = [];
  const byName = new Map(bundle.npcs.map((n) => [n.name.toLowerCase(), n] as const));

  for (const c of bundle.companions) {
    const record = byName.get(c.name.toLowerCase());
    speakers.push({
      key: `companion:${c.id}`,
      kind: "companion",
      id: c.id,
      display: c.name,
      known: true,
      portrait: c.tokenImageUrl || record?.statblock?.tokenImageUrl,
      aliases: [{ text: c.name, caseSensitive: true }],
    });
  }
  const companionNames = new Set(bundle.companions.map((c) => c.name.toLowerCase()));

  for (const n of bundle.npcs) {
    if (companionNames.has(n.name.toLowerCase())) continue;
    if (n.statblock?.discovered === false) continue;
    speakers.push({
      key: `npc:${n.id}`,
      kind: "npc",
      id: n.id,
      display: n.name,
      known: true,
      portrait: n.statblock?.tokenImageUrl,
      aliases: [{ text: n.name, caseSensitive: true }],
    });
  }

  // People in the scene whose name the hero does not know yet: matched by how the narration describes them.
  for (const p of bundle.campaign.scene?.present || []) {
    if (!p.name || p.known || (p.count && p.count > 1)) continue;
    const record = byName.get(p.name.toLowerCase());
    if (!record || speakers.some((s) => s.id === record.id)) continue;
    const head = p.label.split(/[,(;]/)[0].trim().replace(/^(el|la|los|las|un|una)\s+/i, "");
    if (!head || head.split(/\s+/).length > 4) continue;
    speakers.push({
      key: `npc:${record.id}`,
      kind: "npc",
      id: record.id,
      display: labelForDisplay(p.label),
      known: false,
      portrait: record.statblock?.tokenImageUrl,
      aliases: [{ text: head, caseSensitive: false }],
    });
  }

  // First names last, and only when no one else shares them.
  const firstCounts = new Map<string, number>();
  for (const s of speakers) {
    if (!s.known) continue;
    const f = firstName(s.display);
    if (f) firstCounts.set(f, (firstCounts.get(f) || 0) + 1);
  }
  for (const s of speakers) {
    if (!s.known) continue;
    const f = firstName(s.display);
    if (f && firstCounts.get(f) === 1) s.aliases.push({ text: f, caseSensitive: true });
  }
  return speakers;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Where a paragraph's speech starts: a dialogue dash or an opening quote. -1 when nobody talks. */
export function dialogueStart(paragraph: string): number {
  const m = paragraph.match(/(^|[\s(])[—–―]\s?(?=[\p{L}¿¡.])|[«“"]/u);
  if (!m || m.index === undefined) return -1;
  return m.index + (m[1]?.length || 0);
}

/** The narration speaks to the hero in the second person: "—Encantada —respondes." means the hero talks. */
const HERO_VERBS =
  "respondes|dices|preguntas|replicas|contestas|murmuras|añades|susurras|exclamas|gritas|insistes|explicas|comentas|admites|bromeas|ordenas|prometes|juras|anuncias|saludas|sentencias|aclaras|mientes|sonríes";
/** The verb tags the line: right after it closes («…», respondes) or right before it opens (le preguntas: «…»). */
const HERO_TAG_AFTER = new RegExp(`(?:["”»]\\s*,?\\s*|[—–―]\\s?)(?:le\\s+|les\\s+)?(?:${HERO_VERBS})(?![\\p{L}])`, "iu");
const HERO_TAG_BEFORE = new RegExp(`(?<![\\p{L}])(?:${HERO_VERBS})(?![\\p{L}])[^.!?«"“—]{0,40}[:,]\\s*["«“—–]`, "iu");

/** Stands for the hero when the narration has them talk. */
export const HERO_SPEAKER: Speaker = { key: "hero", kind: "hero", id: "hero", display: "", known: true, aliases: [] };

/** The person named closest to where the talking starts, or null when no one known is named. */
export function speakerOf(paragraph: string, speakers: Speaker[]): Speaker | null {
  const at = dialogueStart(paragraph);
  if (at < 0) return null;
  if (HERO_TAG_AFTER.test(paragraph) || HERO_TAG_BEFORE.test(paragraph)) return HERO_SPEAKER;
  let best: { s: Speaker; distance: number } | null = null;
  for (const s of speakers) {
    for (const alias of s.aliases) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(alias.text)}(?![\\p{L}\\p{N}])`, alias.caseSensitive ? "gu" : "giu");
      for (const m of paragraph.matchAll(re)) {
        const pos = m.index ?? 0;
        const distance = pos >= at ? pos - at : at - (pos + m[0].length);
        if (!best || distance < best.distance) best = { s, distance };
      }
    }
  }
  return best?.s ?? null;
}

/** Splits a narration into the DM's paragraphs and the paragraphs each character speaks, keeping the order. */
export function segmentNarration(text: string, speakers: Speaker[]): NarrationSegment[] {
  const segments: NarrationSegment[] = [];
  for (const paragraph of text.split(/\n\n+/)) {
    if (!paragraph.trim()) continue;
    const speaker = speakerOf(paragraph, speakers);
    const last = segments[segments.length - 1];
    if (last && (last.speaker?.key ?? null) === (speaker?.key ?? null)) last.paragraphs.push(paragraph);
    else segments.push({ speaker, paragraphs: [paragraph] });
  }
  return segments;
}
