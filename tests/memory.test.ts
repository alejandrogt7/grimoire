import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExtractiveChapterSummary,
  formatDmNotesForPrompt,
  splitDmNotes,
  extractMemoryKeywords,
  scoreLongTermMessages,
} from "../src/lib/memory";
import { ChatMessage } from "../src/types/game";

function makeMsg(id: string, role: "user" | "assistant", content: string): ChatMessage {
  return {
    id,
    campaignId: "camp-1",
    role,
    content,
    createdAt: new Date().toISOString(),
  };
}

test("extractMemoryKeywords strips Spanish/English stopwords and accents", () => {
  const kws = extractMemoryKeywords("Le pregunto al tabernero por Lord Corvus y la moneda de plata");
  assert.ok(kws.includes("tabernero"));
  assert.ok(kws.includes("corvus"));
  assert.ok(kws.includes("moneda"));
  assert.ok(!kws.includes("pregunto"));
});

test("scoreLongTermMessages retrieves relevant memories outside recent window", () => {
  const msgs: ChatMessage[] = [
    makeMsg("m1", "assistant", "Lord Corvus dejó un sello de cera negra en la cripta antigua."),
    makeMsg("m2", "user", "Hablo con el herrero sobre una espada."),
    ...Array.from({ length: 15 }, (_, i) =>
      makeMsg(`recent-${i}`, "assistant", `Turno reciente número ${i} en la posada.`)
    ),
  ];

  const hits = scoreLongTermMessages(msgs, "¿Qué sabemos del sello de Lord Corvus?", 14, 3);
  assert.equal(hits.length, 1);
  assert.ok(hits[0].excerpt.includes("Lord Corvus"));
});

test("buildExtractiveChapterSummary creates concise chapter record", () => {
  const msgs: ChatMessage[] = [
    makeMsg("u1", "user", "Investigo el pozo del pueblo de noche."),
    {
      ...makeMsg("a1", "assistant", "Encuentras una daga ensangrentada."),
      metadata: { stateChanges: ["Objeto obtenido: Daga ensangrentada", "PNJ: Garrick"] },
    },
  ];
  const chap = buildExtractiveChapterSummary(msgs, 1, "Villa Ceniza");
  assert.equal(chap.title, "Capítulo 1: Villa Ceniza");
  assert.ok(chap.summary.includes("Investigo el pozo"));
  assert.ok(chap.summary.includes("Garrick"));
});

test("splitDmNotes keeps the World Bible, player notes and dynamic notes apart", () => {
  const notes = "=== CANON ===\nLínea de biblia\n• Harlen debe 50 po al jugador\n• [Jugador] sospecho de Mirela\n• El ritual empieza en luna llena";
  const parts = splitDmNotes(notes);
  assert.equal(parts.bible, "=== CANON ===\nLínea de biblia");
  assert.deepEqual(parts.playerNotes, ["• [Jugador] sospecho de Mirela"]);
  assert.deepEqual(parts.dynamic, ["• Harlen debe 50 po al jugador", "• El ritual empieza en luna llena"]);
});

test("formatDmNotesForPrompt keeps bible head and newest notes, never the middle only", () => {
  const dynamic = Array.from({ length: 60 }, (_, i) => `• Hecho número ${i} con algo de texto de relleno`);
  const out = formatDmNotesForPrompt(["BIBLIA DEL MUNDO", ...dynamic].join("\n"), 2600, 500);
  assert.ok(out.startsWith("BIBLIA DEL MUNDO"));
  assert.ok(out.includes("Hecho número 59"));
  assert.ok(!out.includes("Hecho número 0 "));
  assert.ok(out.includes("notas antiguas condensadas"));
  assert.equal(formatDmNotesForPrompt(""), "Ninguna todavía.");
});
