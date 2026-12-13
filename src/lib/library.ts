/**
 * The reference library: PDFs the player owns (Player's Handbook, Faerûn sourcebooks, the free SRD)
 * turned into searchable passages. Each turn, the referee gets the rules passages that match the
 * action and the narrator gets the lore passages that match the scene, within a small budget, so
 * even a local model with a short context can use a 300-page book.
 *
 * Only the extracted text is kept, in the local SQLite database (data/, never committed).
 */
import { getDb } from "./db";

export type LibraryKind = "rules" | "lore";

export interface LibraryDoc {
  id: string;
  title: string;
  kind: LibraryKind;
  pages: number;
  chunks: number;
  createdAt: string;
}

export interface LibraryHit {
  docId: string;
  title: string;
  kind: LibraryKind;
  page: number;
  heading: string;
  body: string;
  score: number;
}

let schemaReady = false;

function db() {
  const d = getDb();
  if (!schemaReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS library_docs (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        pages INTEGER NOT NULL,
        chunks INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS library_fts USING fts5(
        doc_id UNINDEXED,
        page UNINDEXED,
        heading,
        body,
        tokenize = 'unicode61 remove_diacritics 2'
      );
    `);
    schemaReady = true;
  }
  return d;
}

// ── Chunking ─────────────────────────────────────────────────────────────────

/** A short line in capitals or Title Case without a final period reads as a section heading. */
function looksLikeHeading(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 60 || /[.,;:]$/.test(t) || /^\d+$/.test(t)) return false;
  const letters = t.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, "");
  if (letters.length < 3) return false;
  const upper = letters.replace(/[^A-ZÁÉÍÓÚÜÑ]/g, "").length;
  const words = t.split(/\s+/);
  return upper / letters.length > 0.6 || (words.length <= 6 && words.every((w) => /^[A-ZÁÉÍÓÚÜÑ0-9(]/.test(w) || w.length <= 3));
}

/** Repairs the usual PDF extraction damage: hyphenated line breaks, ligatures, stray spaces. */
export function cleanPdfText(text: string): string {
  return text
    .replace(/ﬁ/g, "fi")
    .replace(/ﬂ/g, "fl")
    .replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface Chunk {
  page: number;
  heading: string;
  body: string;
}

/**
 * Splits pages into passages of about `target` characters, each labelled with the closest heading
 * above it, so a hit can be cited ("Manual del Jugador, p. 195 — Presa").
 */
export function chunkPages(pages: string[], target = 900): Chunk[] {
  const chunks: Chunk[] = [];
  let heading = "";
  for (let p = 0; p < pages.length; p++) {
    const lines = cleanPdfText(pages[p] || "").split("\n");
    let buf: string[] = [];
    let bufHeading = heading;
    const flush = () => {
      const body = buf.join(" ").replace(/\s+/g, " ").trim();
      if (body.length >= 60) chunks.push({ page: p + 1, heading: bufHeading, body });
      buf = [];
    };
    for (const line of lines) {
      if (looksLikeHeading(line)) {
        if (buf.join(" ").length > 200) flush();
        heading = line.trim().replace(/\s+/g, " ");
        if (!buf.length) bufHeading = heading;
        continue;
      }
      if (!line.trim()) continue;
      buf.push(line.trim());
      if (buf.join(" ").length >= target) {
        flush();
        bufHeading = heading;
      }
    }
    flush();
  }
  return chunks;
}

// ── Import ───────────────────────────────────────────────────────────────────

/** Text of each page of a PDF. Scanned books (images only) come back empty. */
export async function extractPdfPages(data: Uint8Array): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const { text } = await extractText(pdf, { mergePages: false });
  return Array.isArray(text) ? text : [text];
}

export function addLibraryDocument(params: { title: string; kind: LibraryKind; pages: string[] }): LibraryDoc {
  const chunks = chunkPages(params.pages);
  if (chunks.length === 0) {
    throw new Error(
      "No se ha podido leer texto de este PDF. Si es un libro escaneado (páginas como imágenes), necesita OCR antes de subirlo."
    );
  }
  const d = db();
  const doc: LibraryDoc = {
    id: crypto.randomUUID(),
    title: params.title.trim() || "Documento",
    kind: params.kind,
    pages: params.pages.length,
    chunks: chunks.length,
    createdAt: new Date().toISOString(),
  };
  const insert = d.prepare("INSERT INTO library_fts (doc_id, page, heading, body) VALUES (?, ?, ?, ?)");
  d.exec("BEGIN");
  try {
    d.prepare("INSERT INTO library_docs (id, title, kind, pages, chunks, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      doc.id, doc.title, doc.kind, doc.pages, doc.chunks, doc.createdAt
    );
    for (const c of chunks) insert.run(doc.id, c.page, c.heading, c.body);
    d.exec("COMMIT");
  } catch (err) {
    d.exec("ROLLBACK");
    throw err;
  }
  return doc;
}

export function listLibraryDocuments(): LibraryDoc[] {
  const rows = db().prepare("SELECT * FROM library_docs ORDER BY created_at ASC").all() as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    kind: r.kind === "lore" ? "lore" : "rules",
    pages: Number(r.pages),
    chunks: Number(r.chunks),
    createdAt: String(r.created_at),
  }));
}

export function removeLibraryDocument(id: string): void {
  const d = db();
  d.prepare("DELETE FROM library_fts WHERE doc_id = ?").run(id);
  d.prepare("DELETE FROM library_docs WHERE id = ?").run(id);
}

// ── Search ───────────────────────────────────────────────────────────────────

const STOP = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "al", "en", "con", "por", "para", "que", "como",
  "pero", "mas", "muy", "sin", "sobre", "entre", "hacia", "desde", "hasta", "mis", "tus", "sus", "este", "esta", "eso",
  "esto", "ese", "esa", "cual", "donde", "cuando", "quiero", "intento", "hago", "voy", "puedo", "tengo", "hacer", "algo",
  "ahora", "luego", "otra", "otro", "todo", "toda", "the", "and", "for", "with", "that", "this", "from", "into", "your",
  "have", "will", "would", "there", "their", "they", "them", "then", "what", "when", "which",
]);

/** Search terms from free text: no accents, no stop words, no duplicates. */
export function searchTerms(text: string, max = 12): string[] {
  const words = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));
  return [...new Set(words)].slice(0, max);
}

/** Best passages for a query, by BM25 (headings weigh three times the body). */
export function searchLibrary(query: string, opts: { kind?: LibraryKind; limit?: number } = {}): LibraryHit[] {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const d = db();
  const docs = new Map(listLibraryDocuments().map((doc) => [doc.id, doc]));
  if (!docs.size) return [];
  // Prefix match ("conjur*") so "conjuro" finds "conjuros"
  const match = terms.map((t) => `"${t}"*`).join(" OR ");
  const rows = d
    .prepare(
      `SELECT doc_id, page, heading, body, bm25(library_fts, 0, 0, 3.0, 1.0) AS score
       FROM library_fts WHERE library_fts MATCH ? ORDER BY score LIMIT ?`
    )
    .all(match, (opts.limit ?? 4) * 6) as Array<{ doc_id: string; page: number; heading: string; body: string; score: number }>;
  const hits: LibraryHit[] = [];
  for (const r of rows) {
    const doc = docs.get(r.doc_id);
    if (!doc || (opts.kind && doc.kind !== opts.kind)) continue;
    hits.push({ docId: r.doc_id, title: doc.title, kind: doc.kind, page: Number(r.page), heading: r.heading, body: r.body, score: r.score });
    if (hits.length >= (opts.limit ?? 4)) break;
  }
  return hits;
}

export function citeHit(hit: Pick<LibraryHit, "title" | "page" | "heading">): string {
  return `${hit.title}, p. ${hit.page}${hit.heading ? ` — ${hit.heading}` : ""}`;
}

/**
 * The block added to a prompt: the best passages within a character budget, each with its citation.
 * Empty when the library is empty or nothing matches.
 */
export function buildLibraryContext(params: {
  query: string;
  kind: LibraryKind;
  budget?: number;
  limit?: number;
}): { text: string; hits: LibraryHit[] } {
  let hits: LibraryHit[] = [];
  try {
    hits = searchLibrary(params.query, { kind: params.kind, limit: params.limit ?? 4 });
  } catch {
    return { text: "", hits: [] };
  }
  if (!hits.length) return { text: "", hits: [] };
  const budget = params.budget ?? 2400;
  const per = Math.floor(budget / hits.length);
  const blocks = hits.map((h) => `[${citeHit(h)}]\n${h.body.length > per ? `${h.body.slice(0, per - 1)}…` : h.body}`);
  const header =
    params.kind === "rules"
      ? "=== REFERENCIA DE REGLAS (de los libros del jugador; aplícalas si vienen al caso y cita la fuente entre paréntesis, ej. «(📖 Manual del Jugador, p. 195)») ==="
      : "=== LORE DE LOS REINOS OLVIDADOS (de los libros del jugador; respétalo y no lo contradigas; no lo copies literalmente) ===";
  return { text: `${header}\n${blocks.join("\n\n")}`, hits };
}
