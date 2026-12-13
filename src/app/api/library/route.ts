import { NextRequest, NextResponse } from "next/server";
import {
  addLibraryDocument,
  citeHit,
  extractPdfPages,
  LibraryKind,
  listLibraryDocuments,
  removeLibraryDocument,
  searchLibrary,
} from "@/lib/library";

export const runtime = "nodejs";

const MAX_BYTES = 120 * 1024 * 1024;

/** List the books, or search them (?q=…&kind=rules|lore) to check what the AI would read. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q");
  if (q) {
    const kind = req.nextUrl.searchParams.get("kind");
    const hits = searchLibrary(q, { kind: kind === "lore" || kind === "rules" ? kind : undefined, limit: 6 });
    return NextResponse.json({
      hits: hits.map((h) => ({ cite: citeHit(h), kind: h.kind, excerpt: h.body.slice(0, 320) })),
    });
  }
  return NextResponse.json({ docs: listLibraryDocuments() });
}

/** Upload a PDF (multipart: file, title, kind). Only its text is stored, in the local database. */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Falta el archivo PDF." }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "El PDF pasa de 120 MB." }, { status: 400 });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
      return NextResponse.json({ error: "Ese archivo no es un PDF." }, { status: 400 });
    }
    const kind: LibraryKind = form.get("kind") === "lore" ? "lore" : "rules";
    const title = String(form.get("title") || file.name.replace(/\.pdf$/i, ""));
    const pages = await extractPdfPages(bytes);
    const doc = addLibraryDocument({ title, kind, pages });
    return NextResponse.json({ doc, docs: listLibraryDocuments() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "No se pudo importar el PDF." },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Falta el id." }, { status: 400 });
  removeLibraryDocument(id);
  return NextResponse.json({ docs: listLibraryDocuments() });
}
