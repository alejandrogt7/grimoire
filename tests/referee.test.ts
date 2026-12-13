import assert from "node:assert/strict";
import test from "node:test";
import { detectHostileAttackIntent, parseRefereeLenient } from "../src/lib/ai/refereeSchema";
import { CampaignBundle } from "../src/types/game";

const npcs = [
  { name: "Capitán Harlen", status: "alive" },
  { name: "Mirela la Posadera", status: "alive" },
  { name: "Ser Odric", status: "dead" },
] as unknown as CampaignBundle["npcs"];

test("detectHostileAttackIntent recognises conjugated Spanish attack verbs", () => {
  const cases: Array<[string, string]> = [
    ["Apuñalo a Harlen por la espalda", "Capitán Harlen"],
    ["traiciono a Harlen y le clavo la daga", "Capitán Harlen"],
    ["Acuchillo a Mirela sin que se dé cuenta", "Mirela la Posadera"],
    ["embosco a los bandidos desde los árboles", "Bandidos"],
    ["Degüello al centinela en silencio", "Centinela"],
    ["ataco al orco", "Orco"],
  ];
  for (const [text, target] of cases) {
    const res = detectHostileAttackIntent(text, npcs, false);
    assert.ok(res, `debería detectar ataque: "${text}"`);
    assert.equal(res!.targetName, target, text);
  }
});

test("detectHostileAttackIntent flags ambushes only outside combat", () => {
  assert.equal(detectHostileAttackIntent("Apuñalo a Harlen por la espalda", npcs, false)?.isSurpriseAmbush, true);
  assert.equal(detectHostileAttackIntent("Apuñalo a Harlen por la espalda", npcs, true)?.isSurpriseAmbush, false);
  assert.equal(detectHostileAttackIntent("ataco al orco", npcs, false)?.isSurpriseAmbush, false);
});

test("detectHostileAttackIntent ignores non-hostile phrasing", () => {
  for (const text of [
    "mato el rato bebiendo en la barra",
    "clavo mi espada en la mesa y pido cerveza",
    "camino por el matorral",
    "disparo a la cerradura",
    "le pregunto a Harlen por el ataque de ayer",
  ]) {
    assert.equal(detectHostileAttackIntent(text, npcs, false), null, text);
  }
});

test("detectHostileAttackIntent never targets dead NPCs and keeps combat targets open", () => {
  assert.equal(detectHostileAttackIntent("ataco a Odric", npcs, false)?.targetName, "Odric");
  assert.equal(detectHostileAttackIntent("ataco con mi hacha", npcs, true)?.targetName, "Enemigo");
  assert.equal(detectHostileAttackIntent("ataco con mi hacha", npcs, false), null);
});

test("parseRefereeLenient accepts valid JSON wrapped in fences and strips nulls", () => {
  const raw = "```json\n" + JSON.stringify({
    requiresRoll: true,
    pendingRoll: { kind: "skill", label: "Sigilo", skill: "stealth", dc: 13, advantage: "normal", reason: "Guardias atentos" },
    stateUpdate: { combatAction: "none", surprisedSide: "none", mechanicalSummary: "", locationChange: null },
  }) + "\n```";
  const res = parseRefereeLenient(raw);
  assert.ok(res);
  assert.equal(res!.requiresRoll, true);
  assert.equal(res!.pendingRoll?.skill, "stealth");
});

test("parseRefereeLenient recovers combat start when a nested field is invalid", () => {
  const raw = JSON.stringify({
    requiresRoll: false,
    stateUpdate: {
      combatAction: "start",
      surprisedSide: "enemies",
      spawnEnemies: [{ name: "Bandido 1", maxHp: 900, ac: 2 }],
      addConditions: ["not_a_condition"],
      xpDelta: 50,
    },
  });
  const res = parseRefereeLenient(raw);
  assert.ok(res?.stateUpdate);
  assert.equal(res!.stateUpdate!.combatAction, "start");
  assert.equal(res!.stateUpdate!.spawnEnemies?.[0].maxHp, 500);
  assert.equal(res!.stateUpdate!.spawnEnemies?.[0].ac, 8);
  assert.equal(res!.stateUpdate!.xpDelta, 50);
});

test("parseRefereeLenient returns null on non-JSON text", () => {
  assert.equal(parseRefereeLenient("El guardia te mira con desconfianza."), null);
});
