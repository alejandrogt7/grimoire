import assert from "node:assert/strict";
import test from "node:test";
import { buildDiary, computeHeroStats, foeKind } from "../src/lib/heroStats";
import { CampaignBundle, ChatMessage, MessageMetadata, RollResult } from "../src/types/game";

let n = 0;
function msg(role: ChatMessage["role"], content: string, minutes: number, metadata?: MessageMetadata): ChatMessage {
  n++;
  return {
    id: `m${n}`,
    campaignId: "c1",
    role,
    content,
    metadata,
    createdAt: new Date(Date.UTC(2026, 11, 1, 18, 0) + minutes * 60000).toISOString(),
  };
}

function d20(roll: number, extra: Partial<RollResult> = {}): RollResult {
  return {
    rollId: `r${roll}-${n}`,
    label: "Ataque",
    diceFormula: "1d20+5",
    rawRolls: [roll],
    chosenRoll: roll,
    modifier: 5,
    total: roll + 5,
    critical: roll === 20 ? "nat20" : roll === 1 ? "nat1" : null,
    advantage: "normal",
    reason: "",
    ...extra,
  };
}

function bundle(messages: ChatMessage[]): CampaignBundle {
  return {
    campaign: { inWorldTime: "Día 3 — Tarde" },
    character: { level: 2, xp: 450, gold: 37 },
    companions: [],
    messages,
    npcs: [
      { id: "n1", name: "Gideon", title: "tabernero", trust: 50, disposition: 20, status: "alive", statblock: { discovered: true } },
      { id: "n2", name: "Varek", title: "espía", trust: 0, disposition: -60, status: "alive", statblock: { discovered: false } },
    ],
    quests: [
      { id: "q1", title: "La Sombra del Fresno Negro", status: "active", personal: true, objectives: [{ text: "Encuentra a Corwin", done: false }], updatedAt: "2026-12-01T18:00:00.000Z" },
      { id: "q2", title: "Ratas en la bodega", status: "completed", objectives: [], updatedAt: "2026-12-02T19:30:00.000Z" },
    ],
    locations: [{ name: "Puerta de Baldur", discovered: true }, { name: "Candelero", discovered: false }],
    clocks: [],
    chapters: [{ id: "ch1", campaignId: "c1", chapterNumber: 1, title: "Niebla", summary: "Llegas a la ciudad.", inWorldTime: "Día 1", createdAt: "2026-12-01T18:40:00.000Z" }],
  } as unknown as CampaignBundle;
}

const messages = [
  msg("assistant", "**Puerta de Baldur** — *Día 1, Anochecer*\n\nLa niebla…", 0),
  msg("user", "Entro en la taberna", 2),
  msg("assistant", "Gideon te sirve.", 3, { stateChanges: ["PNJ: Gideon", "PNJ: Varek", "Lugar: Puerta de Baldur"] }),
  msg("user", "/ooc ¿hay guardias?", 4),
  msg("system", "⚔️ ¡Combate iniciado! Iniciativa: Seraphina (15) → Bandido 1 (12) → Bandido 2 (8)", 5),
  msg("system", "⚔️ Espada larga contra Bandido 1 (21 vs CA 12): ¡CRÍTICO! impactas por 14 cortante — ¡ABATIDO!", 6, { rollResult: d20(20) }),
  msg("system", "⚔️ Bandido 2 ataca (14 vs CA 18): -5 PG (7/12). · 🛡️ Bandido 2 ataca a Aldric (9 vs CA 15): falla.", 7),
  msg("system", "🩸 Espada larga → Bandido 2: 6 de daño cortante — ¡ABATIDO! · 🏆 ¡Victoria! Todos los enemigos han caído (+50 PX).", 8, { rollResult: d20(1) }),
  msg("assistant", "Los bandidos yacen en el suelo.", 9, { stateChanges: ["🏆 Victoria (+50 PX)"] }),
  msg("system", "🎉 **¡Seraphina alcanza el Nivel 2!** (⭐ Nivel 2)", 10),
  // Next day: a new session
  msg("user", "Bajo a la bodega", 24 * 60),
  msg("assistant", "Las ratas huyen.", 24 * 60 + 1, { stateChanges: ["Paso cumplido en «La Sombra del Fresno Negro»", "Lugar: Candelero"], rollResult: d20(12, { dc: 10, success: true }) }),
];

test("hero stats are read from the chronicle", () => {
  const s = computeHeroStats(bundle(messages));
  assert.equal(s.play.sessions, 2);
  assert.equal(s.play.actions, 2);
  assert.equal(s.play.oocQuestions, 1);
  assert.equal(s.combat.fights, 1);
  assert.equal(s.combat.victories, 1, "the narration's 🏆 is the same victory");
  assert.equal(s.combat.kills, 2);
  assert.equal(s.combat.damageDealt, 20);
  assert.equal(s.combat.damageTaken, 5, "only the blow on the hero, not the one at Aldric");
  assert.equal(s.combat.bestHit?.amount, 14);
  assert.deepEqual(s.combat.foesDefeated, [{ name: "Bandido", count: 2 }]);
  assert.equal(s.dice.d20Rolls, 3);
  assert.equal(s.dice.nat20, 1);
  assert.equal(s.dice.nat1, 1);
  assert.equal(s.dice.checks, 1);
  assert.equal(s.dice.checksPassed, 1);
  assert.equal(s.world.day, 3);
  assert.equal(s.world.peopleKnown, 1, "Varek's name is still unknown");
  assert.equal(s.world.placesKnown, 1);
  assert.equal(s.world.friends, 1);
  assert.equal(s.world.questsCompleted, 1);
  assert.equal(s.hero.level, 2);
});

test("the diary tells the story session by session", () => {
  const diary = buildDiary(bundle(messages));
  assert.equal(diary.length, 2);
  const first = diary[0].entries.map((e) => e.title);
  assert.equal(first[0], "Comienza la aventura en Puerta de Baldur");
  assert.equal(first[1], "Tu propósito: La Sombra del Fresno Negro");
  assert.ok(first.includes("Conoces a Gideon"));
  assert.ok(!first.some((t) => t.includes("Varek")), "unknown people stay out of the diary");
  assert.ok(!first.includes("Llegas a Puerta de Baldur"), "the starting place is not reached twice");
  const victory = diary[0].entries.find((e) => e.kind === "victory");
  assert.equal(victory?.text, "Caen: Bandido ×2.");
  assert.ok(first.includes("Alcanzas el nivel 2"));
  assert.ok(first.includes("Capítulo 1: Niebla"));
  const second = diary[1].entries.map((e) => e.title);
  assert.ok(second.includes("Avanzas en «La Sombra del Fresno Negro»"));
  assert.ok(second.includes("Llegas a Candelero"));
  assert.ok(second.includes("Misión cumplida: Ratas en la bodega"));
  assert.equal(foeKind("Lobo gris 3"), "Lobo gris");
});
