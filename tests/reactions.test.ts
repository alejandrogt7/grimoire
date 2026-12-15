import assert from "node:assert/strict";
import test from "node:test";
import { applyVoiceShortcuts } from "../src/components/useDictation";
import { advanceInitiativeToPlayerTurn, executePlayerCastSpell } from "../src/lib/combatEngine";
import {
  applyArcaneRecovery,
  buildCombatLoot,
  concentrationCheck,
  endConcentration,
  expireTurnEffects,
  hitChance,
  saveSuccessChance,
  startConcentration,
  takeLoot,
  tryCounterspellReaction,
  tryShieldReaction,
} from "../src/lib/combatExtras";
import { buildEnemyStatBlock } from "../src/lib/bestiary";
import { calculateArmorClass } from "../src/lib/rules";
import { Character, Combatant, CombatState, Spell } from "../src/types/game";

const spell = (name: string, level: number, extra: Partial<Spell> = {}): Spell => ({
  id: name, name, level, school: "evocation", description: "", castingTime: "1 acción", range: "60 pies", ...extra,
});

function elara(): Character {
  return {
    id: "p1", campaignId: "c1", name: "Elara Vex", race: "Alto Elfo", className: "Mago", background: "Erudito",
    alignment: "Neutral Bueno", level: 9, xp: 0, abilities: { str: 8, dex: 16, con: 14, int: 20, wis: 12, cha: 10 },
    maxHp: 56, currentHp: 56, tempHp: 0, ac: 13, speed: 30, hitDieType: 6, hitDiceMax: 9, hitDiceCurrent: 9,
    savingThrowProficiencies: ["int", "wis"], skillProficiencies: [], expertise: [], conditions: [], gold: 10,
    inventory: [{ id: "st", name: "Bastón Arcano", type: "weapon", quantity: 1, equipped: true, description: "", damageDice: "1d6" }],
    spells: [
      spell("Escudo Arcano", 1, { castingTime: "1 reacción", range: "Personal" }),
      spell("Contraconjuro", 3, { castingTime: "1 reacción" }),
      spell("Telaraña", 2, { description: "Telarañas en un cubo de 20 pies; las criaturas quedan apresadas (salvación de Destreza)." }),
      spell("Armadura de Mago", 1, { range: "Toque" }),
    ],
    spellSlots: { "1": { max: 4, current: 4 }, "2": { max: 3, current: 3 }, "3": { max: 3, current: 3 }, "4": { max: 3, current: 3 }, "5": { max: 1, current: 1 } },
    features: [], backstory: "", appearance: "",
  };
}

const unit = (o: Partial<Combatant>): Combatant => ({
  id: "u", name: "Unidad", kind: "enemy", initiative: 10, maxHp: 10, currentHp: 10, ac: 12, zone: "near", conditions: [], ...o,
});

function fight(units: Combatant[], extra: Partial<CombatState> = {}): CombatState {
  return { active: true, phase: "npc_turn", round: 1, turnIndex: 0, combatants: units, actionEconomy: { actionUsed: false, bonusActionUsed: false, movementUsed: false, reactionUsed: false }, ...extra };
}

test("Mage Armor: 13 + DEX unarmoured, from the active feature or the cast spell, never over body armour", () => {
  const c = elara();
  assert.equal(calculateArmorClass(c), 13);
  c.features = [{ name: "Armadura de Mago (activa)", description: "Tu CA base es 13 + DES." }];
  assert.equal(calculateArmorClass(c), 16);
  c.features = [];
  c.activeEffects = [{ id: "m", key: "mage_armor", name: "Armadura de Mago", acBase: 13 }];
  assert.equal(calculateArmorClass(c), 16);
  c.inventory.push({ id: "a", name: "Cota de mallas", type: "armor", quantity: 1, equipped: true, description: "", acBase: 16, maxDexBonus: 0 });
  assert.equal(calculateArmorClass(c), 16, "armour replaces Mage Armor, it does not stack");
});

test("casting Mage Armor in combat raises the AC and spends the slot", () => {
  const c = elara();
  const combat = fight([unit({ id: "p1", name: "Elara Vex", kind: "player", ac: 13, zone: "near" }), unit({ id: "e1" })], { phase: "player_turn" });
  const res = executePlayerCastSpell({ combat, character: c, spellId: "Armadura de Mago", targetX: 0, targetY: 0 });
  assert.ok(res.ok, res.error);
  assert.equal(res.character.ac, 16);
  assert.equal(res.character.spellSlots["1"].current, 3);
  assert.equal(res.combat.combatants[0].ac, 16);
});

test("Shield fires only when +5 turns a hit into a miss, and lasts until the next turn", () => {
  const combat = fight([unit({ id: "p1", kind: "player" })]);
  const events: string[] = [];
  const near = tryShieldReaction({ combat, character: elara(), attackTotal: 16, effectiveAc: 13, natural20: false, events });
  assert.ok(near.blocked);
  assert.equal(near.character.ac, 18);
  assert.equal(near.character.spellSlots["1"].current, 3);
  assert.ok(combat.actionEconomy?.reactionUsed);
  assert.equal(expireTurnEffects(near.character).ac, 13);

  const fresh = () => fight([unit({ id: "p1", kind: "player" })]);
  assert.ok(!tryShieldReaction({ combat: fresh(), character: elara(), attackTotal: 18, effectiveAc: 13, natural20: false, events }).blocked, "+5 is not enough");
  assert.ok(!tryShieldReaction({ combat: fresh(), character: elara(), attackTotal: 14, effectiveAc: 13, natural20: true, events }).blocked, "a natural 20 hits anyway");
  const off = { ...elara(), reactionPrefs: { shield: false } };
  assert.ok(!tryShieldReaction({ combat: fresh(), character: off, attackTotal: 14, effectiveAc: 13, natural20: false, events }).blocked);
});

test("Counterspell needs a 3rd-level slot and a caster within 60 ft", () => {
  const mage = unit({ id: "m", name: "Mago" });
  const events: string[] = [];
  const far = tryCounterspellReaction({ combat: fight([mage]), character: elara(), caster: mage, distanceFt: 90, events });
  assert.ok(!far.countered);
  const close = tryCounterspellReaction({ combat: fight([mage]), character: elara(), caster: mage, distanceFt: 40, events });
  assert.ok(close.countered);
  assert.equal(close.character.spellSlots["3"].current, 2);
  const noSlots = elara();
  for (const k of ["3", "4", "5"]) noSlots.spellSlots[k].current = 0;
  assert.ok(!tryCounterspellReaction({ combat: fight([mage]), character: noSlots, caster: mage, distanceFt: 40, events }).countered);
});

test("an enemy mage's spell is undone by Counterspell on its own turn", () => {
  const mage = unit({ id: "m", name: "Mago del culto", attackBonus: 6, damageDice: "3d10", zone: "far" });
  mage.statBlock = buildEnemyStatBlock(mage);
  const combat = fight([mage, unit({ id: "p1", name: "Elara Vex", kind: "player", maxHp: 56, currentHp: 56, ac: 13, zone: "near" })]);
  const res = advanceInitiativeToPlayerTurn({ combat, character: elara(), fromEndPlayerTurn: false });
  assert.ok(res.turnEvents.some((e) => e.includes("Contraconjuro")), res.turnEvents.join("\n"));
  assert.equal(res.character.currentHp, 56);
  assert.equal(res.character.spellSlots["3"].current, 2);
});

test("concentration: a new spell replaces the old one and lifts its restraints; going down ends it", () => {
  const goblin = unit({ id: "g", name: "Goblin", conditions: ["restrained"] });
  const combat = fight([goblin]);
  const events: string[] = [];
  let c = startConcentration(combat, elara(), { spellName: "Telaraña", condition: "restrained", affectedIds: ["g"] }, events);
  assert.equal(c.concentration?.spellName, "Telaraña");
  c = startConcentration(combat, c, { spellName: "Sostener persona" }, events);
  assert.equal(c.concentration?.spellName, "Sostener persona");
  assert.deepEqual(goblin.conditions, []);
  const down = concentrationCheck(combat, { ...c, currentHp: 0 }, 12, events);
  assert.equal(down.concentration, undefined);
  assert.equal(endConcentration(combat, elara(), "", events).concentration, undefined);
});

test("a lone enemy with broken morale surrenders, and that wins the fight", () => {
  const bandit = unit({ id: "b", name: "Bandido", maxHp: 11, currentHp: 2, zone: "near" });
  const combat = fight([bandit, unit({ id: "p1", name: "Elara Vex", kind: "player", maxHp: 56, currentHp: 56 })]);
  const res = advanceInitiativeToPlayerTurn({ combat, character: elara(), fromEndPlayerTurn: false });
  assert.ok(res.combat.combatants[0].surrendered);
  assert.ok(res.combatEnded);
});

test("the spoils merge gear by name, skip claws and clothes, and go to the bag you choose", () => {
  const cultists = [1, 2, 3].map((n) => {
    const u = unit({ id: `c${n}`, name: `Cultista ${n}`, currentHp: 0 });
    u.statBlock = buildEnemyStatBlock(u);
    return u;
  });
  const wolf = unit({ id: "w", name: "Lobo", currentHp: 0 });
  wolf.statBlock = buildEnemyStatBlock(wolf);
  const loot = buildCombatLoot(fight([...cultists, wolf]))!;
  const scimitars = loot.items.find((i) => i.item.name === "Cimitarra");
  assert.equal(scimitars?.item.quantity, 3);
  assert.equal(scimitars?.item.type, "weapon");
  assert.equal(scimitars?.item.damageDice, "1d6");
  assert.ok(!loot.items.some((i) => /t[uú]nica|mordisco/i.test(i.item.name)));
  assert.ok(loot.gold > 0);

  const { character, taken } = takeLoot(elara(), loot, [scimitars!.id], true);
  assert.equal(character.inventory.find((i) => i.name === "Cimitarra")?.quantity, 3);
  assert.equal(character.gold, 10 + loot.gold);
  assert.equal(taken.length, 2);
});

test("Arcane Recovery gives back slots worth half the wizard level, once per long rest", () => {
  const c = elara();
  c.spellSlots["3"].current = 0;
  c.spellSlots["2"].current = 1;
  delete (c.spellSlots as Record<string, unknown>)["5"];
  const first = applyArcaneRecovery(c);
  assert.deepEqual(first.recovered, ["nivel 3", "nivel 2"]);
  assert.equal(first.character.spellSlots["3"].current, 1);
  assert.equal(first.character.spellSlots["2"].current, 2);
  assert.equal(applyArcaneRecovery(first.character).recovered.length, 0);
});

test("odds shown to the player follow 5e: natural 20 and 1, advantage", () => {
  assert.equal(hitChance(5, 15), 0.55);
  assert.equal(hitChance(20, 10), 0.95);
  assert.equal(hitChance(0, 30), 0.05);
  assert.ok(Math.abs(hitChance(5, 15, "advantage") - 0.7975) < 1e-9);
  assert.equal(saveSuccessChance(2, 17), 0.3);
});

test("conditions: prone is easy up close and hard at range; restrained enemies stay put", async () => {
  const { targetConditionMode, combineAdvantage, adjustDamageForTarget } = await import("../src/lib/combatExtras");
  const prone = unit({ conditions: ["prone"] });
  assert.deepEqual(targetConditionMode(prone, 5), { advantage: true, disadvantage: false });
  assert.deepEqual(targetConditionMode(prone, 30), { advantage: false, disadvantage: true });
  assert.equal(combineAdvantage(true, true), "normal");

  const webbed = unit({ id: "g", name: "Goblin", conditions: ["restrained"], zone: "far" });
  webbed.statBlock = buildEnemyStatBlock(webbed);
  const combat = fight([webbed, unit({ id: "p1", name: "Elara Vex", kind: "player", maxHp: 56, currentHp: 56, zone: "near" })]);
  const res = advanceInitiativeToPlayerTurn({ combat, character: elara(), fromEndPlayerTurn: false });
  assert.equal(res.combat.combatants[0].zone, "far", "a restrained goblin does not walk");
  assert.ok(res.turnEvents.some((e) => /forcejea|se libera/.test(e)), res.turnEvents.join("\n"));

  const skeleton = unit({ name: "Esqueleto" });
  skeleton.statBlock = buildEnemyStatBlock(skeleton);
  assert.equal(adjustDamageForTarget(skeleton, 7, "contundente").damage, 14);
  assert.equal(adjustDamageForTarget(skeleton, 7, "veneno").damage, 0);
  assert.equal(adjustDamageForTarget(skeleton, 7, "cortante").damage, 7);
  assert.equal(adjustDamageForTarget(skeleton, 7, "mágico").damage, 7);
});

test("you stand up at the start of your turn, paying half your speed", () => {
  const goblin = unit({ id: "g", name: "Goblin", zone: "far", surprised: true });
  const me = unit({ id: "p1", name: "Elara Vex", kind: "player", maxHp: 56, currentHp: 56, conditions: ["prone"] });
  const c = { ...elara(), conditions: ["prone" as const] };
  const res = advanceInitiativeToPlayerTurn({ combat: fight([goblin, me]), character: c, fromEndPlayerTurn: false });
  assert.ok(!res.character.conditions.includes("prone"));
  assert.equal(res.combat.actionEconomy?.movementFtRemaining, 15);
});

test("spells scale: cantrips with level, leveled spells with the slot spent", async () => {
  const { effectiveSpellDice, combatXp, multiattackCount } = await import("../src/lib/combatExtras");
  assert.equal(effectiveSpellDice(spell("Descarga de Fuego", 0, { damageDice: "1d10" }), 9), "2d10");
  assert.equal(effectiveSpellDice(spell("Descarga de Fuego", 0, { damageDice: "1d10" }), 17), "4d10");
  assert.equal(effectiveSpellDice(spell("Bola de Fuego", 3, { damageDice: "8d6" }), 9, 5), "10d6");
  assert.equal(effectiveSpellDice(spell("Proyectil Mágico", 1, { damageDice: "3d4+3" }), 9, 3), "5d4+5");

  // Fireball with a 4th-level slot spends that slot; with the 3rd ones gone it goes up on its own
  const c = elara();
  c.spells.push(spell("Bola de Fuego", 3, { damageDice: "8d6", range: "150 pies", description: "Una explosión de fuego en una esfera de 20 pies de radio." }));
  const combat = fight([unit({ id: "p1", name: "Elara Vex", kind: "player", zone: "near" }), unit({ id: "e1" })], { phase: "player_turn" });
  const up = executePlayerCastSpell({ combat, character: c, spellId: "Bola de Fuego", targetX: 0, targetY: 0, slotLevel: 4 });
  assert.ok(up.ok, up.error);
  assert.equal(up.character.spellSlots["4"].current, 2);
  assert.equal(up.character.spellSlots["3"].current, 3);
  assert.ok(up.events.some((e) => e.includes("nivel 4") && e.includes("9d6")), up.events.join("\n"));
  c.spellSlots["3"].current = 0;
  const auto = executePlayerCastSpell({ combat, character: c, spellId: "Bola de Fuego", targetX: 0, targetY: 0 });
  assert.ok(auto.ok, auto.error);
  assert.equal(auto.character.spellSlots["4"].current, 2);

  // Experience by challenge rating; multiattack read from the stat block
  const ogre = unit({ name: "Ogro" });
  ogre.statBlock = buildEnemyStatBlock(ogre);
  const goblin = unit({ name: "Goblin" });
  goblin.statBlock = buildEnemyStatBlock(goblin);
  assert.equal(combatXp({ combatants: [ogre, goblin] }), 450 + 50);
  const thug = unit({ name: "Matón" });
  thug.statBlock = buildEnemyStatBlock(thug);
  assert.equal(multiattackCount(thug), 2);
  assert.equal(multiattackCount(goblin), 1);
});

test("the DM is told how to refer to the hero, and old saves get nothing", async () => {
  const { genderRule } = await import("../src/lib/gender");
  assert.match(genderRule("female"), /femenino/);
  assert.match(genderRule("male"), /masculino/);
  assert.match(genderRule("neutral"), /no marcar/);
  assert.equal(genderRule(undefined), "");
});

test("the personal quest only grows: steps are added once and ticked by loose text", async () => {
  const { applyObjectiveChanges, normalizePersonalQuest } = await import("../src/lib/personalQuest");
  let steps = [{ text: "Averiguar quién está detrás del incendio", done: false }];
  steps = applyObjectiveChanges(steps, "Seguir al mercenario del fresno negro");
  steps = applyObjectiveChanges(steps, "seguir al mercenario del fresno negro."); // duplicate, ignored
  assert.equal(steps.length, 2);
  steps = applyObjectiveChanges(steps, undefined, "averiguar quien esta detras del incendio");
  assert.equal(steps[0].done, true);
  assert.equal(steps[1].done, false);

  assert.equal(normalizePersonalQuest({ title: "Sin verdad", description: "x", firstObjective: "y" }), null);
  const ok = normalizePersonalQuest({
    title: "[Personal] La noche del fresno negro",
    description: "Quieres saber quién quemó tu casa.",
    firstObjective: "Hablar con el mercenario del emblema",
    hiddenTruth: "Tu tío Corwin pagó a la compañía.",
    clues: ["El emblema", "Una carta sellada"],
    openingScene: "La taberna huele a humo...",
  });
  assert.equal(ok?.title, "La noche del fresno negro");
  assert.match(ok?.secret || "", /Corwin[\s\S]*1\) El emblema/);
});

test("voice dictation: saying 'fuera de personaje' or 'OOC' first turns into /ooc", () => {
  assert.equal(applyVoiceShortcuts("fuera de personaje, ¿hay guardias cerca?"), "/ooc ¿hay guardias cerca?");
  assert.equal(applyVoiceShortcuts("OOC qué hora es"), "/ooc Qué hora es");
  assert.equal(applyVoiceShortcuts("Desenvaino la espada"), "Desenvaino la espada");
  assert.equal(applyVoiceShortcuts("Me acerco a la barra"), "Me acerco a la barra");
});
