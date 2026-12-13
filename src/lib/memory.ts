import { ChatMessage } from "@/types/game";

const STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "a",
  "en", "con", "por", "para", "que", "como", "pero", "mas", "más", "muy", "sin",
  "sobre", "entre", "hacia", "desde", "hasta", "mi", "mis", "tu", "tus", "su",
  "sus", "me", "te", "se", "nos", "le", "les", "lo", "yo", "este", "esta", "eso",
  "the", "and", "for", "with", "that", "this", "from", "into", "about", "what",
  "your", "have", "will", "would", "there", "their", "they", "them", "then",
  "intento", "quiero", "hacer", "digo", "pregunto", "miro", "voy", "hago",
]);

export function extractMemoryKeywords(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));

  return Array.from(new Set(tokens)).slice(0, 8);
}

export function scoreLongTermMessages(
  messages: ChatMessage[],
  queryText: string,
  excludeRecentCount = 14,
  limit = 4
): Array<{ excerpt: string; role: string; score: number }> {
  if (messages.length <= excludeRecentCount) return [];
  const keywords = extractMemoryKeywords(queryText);
  if (keywords.length === 0) return [];

  const older = messages.slice(0, messages.length - excludeRecentCount);
  const scored: Array<{ excerpt: string; role: string; score: number }> = [];

  for (const msg of older) {
    if (msg.role === "system") continue;
    const norm = msg.content
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    let score = 0;
    for (const kw of keywords) {
      if (norm.includes(kw)) score += 1;
    }
    if (score > 0) {
      scored.push({
        excerpt:
          msg.content.length > 260
            ? `${msg.content.slice(0, 260).trim()}…`
            : msg.content.trim(),
        role: msg.role,
        score,
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function buildExtractiveChapterSummary(
  messages: ChatMessage[],
  chapterNumber: number,
  location: string
): { title: string; summary: string } {
  const recent = messages.filter((m) => m.role !== "system").slice(-16);
  const highlights = recent
    .filter((m) => m.role === "user" || (m.metadata?.stateChanges?.length ?? 0) > 0)
    .slice(0, 6)
    .map((m) => {
      if (m.role === "user") return `Acción: ${m.content.slice(0, 90)}`;
      return `Eventos: ${(m.metadata?.stateChanges || []).slice(0, 3).join(", ")}`;
    });

  const summary =
    highlights.length > 0
      ? highlights.join(" · ")
      : `Acontecimientos vividos en ${location} durante el capítulo ${chapterNumber}.`;

  return {
    title: `Capítulo ${chapterNumber}: ${location}`,
    summary: summary.slice(0, 500),
  };
}

/** Splits DM notes into the founding World Bible (kept verbatim) and the dynamic bullet notes. */
export function splitDmNotes(notes: string): { bible: string; playerNotes: string[]; dynamic: string[] } {
  const lines = notes.split("\n");
  const firstBullet = lines.findIndex((l) => l.trim().startsWith("•"));
  const bibleLines = firstBullet === -1 ? lines : lines.slice(0, firstBullet);
  const rest = firstBullet === -1 ? [] : lines.slice(firstBullet);
  const playerNotes: string[] = [];
  const dynamic: string[] = [];
  for (const line of rest) {
    const t = line.trim();
    if (!t || t === "[...]") continue;
    if (t.startsWith("• [Jugador]")) playerNotes.push(t);
    else if (t.startsWith("•")) dynamic.push(t);
    else bibleLines.push(line); // stray non-bullet text stays with the bible
  }
  return { bible: bibleLines.join("\n").trim(), playerNotes, dynamic };
}

/**
 * DM notes for prompts: the World Bible keeps its head, and the newest dynamic notes (player notes
 * first, then Referee/Archivist bullets) fill the rest, so neither the main plot nor recent facts
 * get cut out of the middle.
 */
export function formatDmNotesForPrompt(notes: string, bibleBudget = 2600, notesBudget = 2400): string {
  if (!notes?.trim()) return "Ninguna todavía.";
  const { bible, playerNotes, dynamic } = splitDmNotes(notes);
  const bibleText = bible.length <= bibleBudget ? bible : `${bible.slice(0, bibleBudget)}\n[...]`;
  const kept: string[] = [];
  let used = 0;
  for (const line of [...dynamic].reverse()) {
    if (used + line.length > notesBudget) break;
    kept.unshift(line);
    used += line.length + 1;
  }
  const omitted = dynamic.length - kept.length;
  return [
    bibleText,
    ...playerNotes,
    omitted > 0 ? `[... ${omitted} notas antiguas condensadas en los capítulos]` : "",
    ...kept,
  ]
    .filter(Boolean)
    .join("\n");
}
