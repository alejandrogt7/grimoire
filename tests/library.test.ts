import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

// A throwaway database: the library must never touch the real one in tests
process.env.GRIMOIRE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "grimoire-lib-"));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const lib = require("../src/lib/library") as typeof import("../src/lib/library");

async function makePdf(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([600, 800]);
    lines.forEach((line, i) => page.drawText(line, { x: 40, y: 760 - i * 16, size: 11, font }));
  }
  return doc.save();
}

test("pages become cited passages under their nearest heading", () => {
  const chunks = lib.chunkPages([
    "CAPITULO 9: COMBATE\nPRESA\nCuando quieres agarrar a una criatura, puedes usar la accion de Ataque para hacer un ataque especial cuerpo a cuerpo, una presa.\nEl objetivo no puede ser mas de un tamano mayor que tu.",
  ]);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].heading, "PRESA");
  assert.equal(chunks[0].page, 1);
  assert.deepEqual(lib.searchTerms("Quiero agarrar al cultista con una presa"), ["agarrar", "cultista", "presa"]);
});

test("a PDF goes in, and the right page comes out for the action", async () => {
  const pdf = await makePdf([
    ["CAPITULO 9: COMBATE", "PRESA", "Cuando quieres agarrar a una criatura, puedes usar la accion de Ataque", "para hacer un ataque especial: una prueba de Fuerza (Atletismo) enfrentada.", "Si tienes exito, el objetivo queda agarrado."],
    ["DERRIBADO", "Una criatura derribada solo puede arrastrarse. Levantarse cuesta la mitad", "de su velocidad. Los ataques a 5 pies tienen ventaja contra ella."],
    ["AGUAS PROFUNDAS", "La Ciudad del Esplendor se alza en la Costa de la Espada, gobernada", "por los Senores Enmascarados y vigilada por la Guardia de la ciudad."],
  ]);
  const pages = await lib.extractPdfPages(pdf);
  assert.equal(pages.length, 3);
  const doc = lib.addLibraryDocument({ title: "Manual de prueba", kind: "rules", pages });
  assert.equal(doc.pages, 3);

  const hits = lib.searchLibrary("Intento agarrar al cultista", { kind: "rules" });
  assert.equal(hits[0]?.page, 1, JSON.stringify(hits));
  assert.match(lib.citeHit(hits[0]), /Manual de prueba, p\. 1 — PRESA/);

  const prone = lib.searchLibrary("me levanto del suelo derribado");
  assert.equal(prone[0]?.page, 2);

  assert.equal(lib.searchLibrary("agarrar", { kind: "lore" }).length, 0);
  const ctx = lib.buildLibraryContext({ query: "agarrar presa", kind: "rules" });
  assert.match(ctx.text, /REFERENCIA DE REGLAS/);

  lib.removeLibraryDocument(doc.id);
  assert.equal(lib.listLibraryDocuments().length, 0);
  assert.equal(lib.searchLibrary("agarrar").length, 0);
});
