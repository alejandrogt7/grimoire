import assert from "node:assert/strict";
import test from "node:test";
import {
  abilityModifier,
  applyCharacterPatch,
  calculateArmorClass,
  computeAutoAdvantage,
  getPassivePerception,
  getSaveBonus,
  getSkillBonus,
  proficiencyBonus,
  resolveDeathSave,
  resolvePendingRoll,
  rollFormula,
} from "../src/lib/rules";
import { extractJsonObject, stripThinkingTags } from "../src/lib/ai/providers";
import { Character } from "../src/types/game";

function makeTestRogue(): Character {
  return {
    id: "char-1",
    campaignId: "camp-1",
    name: "Kaelen Vale",
    race: "Elfo Oscuro (Drow)",
    className: "Pícaro",
    background: "Criminal",
    alignment: "Caótico Neutral",
    level: 1,
    xp: 0,
    abilities: { str: 8, dex: 17, con: 13, int: 12, wis: 10, cha: 14 },
    maxHp: 9,
    currentHp: 9,
    tempHp: 0,
    ac: 15,
    speed: 30,
    hitDieType: 8,
    hitDiceMax: 1,
    hitDiceCurrent: 1,
    savingThrowProficiencies: ["dex", "int"],
    skillProficiencies: ["stealth", "deception", "perception"],
    expertise: ["stealth"],
    conditions: [],
    gold: 20,
    inventory: [
      {
        id: "arm-1",
        name: "Cuero Tachonado",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "CA 12 + DES",
        acBase: 12,
        maxDexBonus: null,
      },
      {
        id: "pot-1",
        name: "Poción de Curación",
        type: "consumable",
        quantity: 2,
        equipped: false,
        description: "Cura 2d4+2",
        effect: "heal:2d4+2",
      },
    ],
    spells: [],
    spellSlots: { "1": { max: 2, current: 2 } },
    features: [],
    backstory: "Ex-ladrona",
    appearance: "",
  };
}

test("5e ability modifiers and proficiency bonus", () => {
  assert.equal(abilityModifier(8), -1);
  assert.equal(abilityModifier(10), 0);
  assert.equal(abilityModifier(17), 3);
  assert.equal(abilityModifier(20), 5);
  assert.equal(proficiencyBonus(1), 2);
  assert.equal(proficiencyBonus(5), 3);
  assert.equal(proficiencyBonus(9), 4);
});

test("5e skill, expertise, saving throw, and AC calculations", () => {
  const rogue = makeTestRogue();
  // Stealth: DEX +3 + Expertise (2*2) = +7
  assert.equal(getSkillBonus(rogue, "stealth"), 7);
  // Deception: CHA +2 + Prof +2 = +4
  assert.equal(getSkillBonus(rogue, "deception"), 4);
  // Athletics: STR -1 (unproficient)
  assert.equal(getSkillBonus(rogue, "athletics"), -1);
  // DEX save: +3 +2 = +5
  assert.equal(getSaveBonus(rogue, "dex"), 5);
  // Studded leather (12 + DEX 3 = 15)
  assert.equal(calculateArmorClass(rogue), 15);
});

test("applyCharacterPatch handles tempHp absorption, gold clamping, spell slots, XP level-up, and rests", () => {
  const rogue = makeTestRogue();

  // Temp HP absorbs damage first
  const step1 = applyCharacterPatch(rogue, { tempHp: 4, hpDelta: -6 });
  assert.equal(step1.character.tempHp, 0);
  assert.equal(step1.character.currentHp, 7);

  // Gold never goes negative & spell slot decrements
  const step2 = applyCharacterPatch(step1.character, {
    goldDelta: -999,
    spendSpellSlotLevel: 1,
    removeItemNames: ["Poción de Curación"],
  });
  assert.equal(step2.character.gold, 0);
  assert.equal(step2.character.spellSlots["1"].current, 1);
  assert.equal(step2.character.inventory.find((i) => i.name.includes("Poción"))?.quantity, 1);

  // Long rest restores HP and spell slots
  const step3 = applyCharacterPatch(step2.character, { rest: "long" });
  assert.equal(step3.character.currentHp, step3.character.maxHp);
  assert.equal(step3.character.spellSlots["1"].current, 2);

  // XP triggers automatic level-up at 300 XP
  const step4 = applyCharacterPatch(step3.character, { xpDelta: 300 });
  assert.equal(step4.character.level, 2);
  assert.ok(step4.character.maxHp > rogue.maxHp);
});

test("resolvePendingRoll and rollFormula respect bounds and advantage", () => {
  const rogue = makeTestRogue();
  const res = resolvePendingRoll(rogue, {
    id: "r1",
    kind: "skill",
    skill: "stealth",
    label: "Sigilo",
    dc: 14,
    advantage: "advantage",
    reason: "Esconderse",
    originalAction: "Me escondo",
  });
  assert.equal(res.rawRolls.length, 2);
  assert.equal(res.chosenRoll, Math.max(res.rawRolls[0], res.rawRolls[1]));
  assert.equal(res.modifier, 7);
  assert.equal(res.total, res.chosenRoll + 7);

  const dmg = rollFormula("2d6+3");
  assert.equal(dmg.rawRolls.length, 2);
  assert.ok(dmg.total >= 5 && dmg.total <= 15);
});

test("LLM JSON extraction strips <think> tags and code fences", () => {
  const raw = `<think>Reasoning about D&D DC...</think>\n\`\`\`json\n{"requiresRoll": false, "stateUpdate": {"goldDelta": 5}}\n\`\`\``;
  assert.equal(stripThinkingTags("<think>abc</think>Hola"), "Hola");
  const parsed = extractJsonObject<{ requiresRoll: boolean; stateUpdate: { goldDelta: number } }>(raw);
  assert.ok(parsed);
  assert.equal(parsed.requiresRoll, false);
  assert.equal(parsed.stateUpdate.goldDelta, 5);
});

test("5e automatic advantage, cancellation, passive perception, and death saves", () => {
  const rogue = makeTestRogue();
  // Passive Perception: 10 + WIS(0) + Prof(2) = 12
  assert.equal(getPassivePerception(rogue), 12);

  // Poisoned causes automatic disadvantage on skill checks
  const poisoned = { ...rogue, conditions: ["poisoned" as const] };
  const adv1 = computeAutoAdvantage(poisoned, {
    kind: "skill",
    skill: "stealth",
    advantage: "normal",
    reason: "Sigilo",
  });
  assert.equal(adv1.mode, "disadvantage");

  // Official 5e cancellation: Advantage + Disadvantage = Normal
  const advCancel = computeAutoAdvantage(poisoned, {
    kind: "attack",
    advantage: "advantage",
    reason: "Atacar desde las sombras",
  });
  assert.equal(advCancel.mode, "normal");
  assert.ok(advCancel.reasons[0].includes("Anulado"));

  // Death save produces valid d20 result against DC 10
  const downed = applyCharacterPatch(rogue, { hpDelta: -20 }).character;
  assert.equal(downed.currentHp, 0);
  assert.ok(downed.conditions.includes("unconscious"));
  const ds = resolveDeathSave(downed);
  assert.equal(ds.rollResult.dc, 10);
  assert.ok(ds.rollResult.total >= 1 && ds.rollResult.total <= 20);
});
