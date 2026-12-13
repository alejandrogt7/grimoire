import assert from "node:assert/strict";
import test from "node:test";
import { parseEnemiesFromText } from "../src/lib/ai/sceneEnemies";
import { expandEnemyGroups, startCombatEncounter } from "../src/lib/combatEngine";
import { resolveMapTargetTiles, tileDistanceFt } from "../src/lib/battlemap";
import { buildEnemyStatBlock, findBestiaryEntry, statMod } from "../src/lib/bestiary";
import { Character } from "../src/types/game";

const SCENE =
  "Coronas el último tramo de escalones derruidos y el patio del viejo templo se abre ante ti, iluminado por braseros. " +
  "Seis cultistas del Círculo de Ceniza cantan en corro, muy juntos, alrededor de un altar agrietado; tras ellos, un ogro encadenado tira de su collar y gruñe. " +
  "Al fondo, sobre la escalinata del pórtico, la Hermana Vesna, maga del culto, alza una vara encendida.";

test("the narration alone is enough to know who is in the fight", () => {
  const found = parseEnemiesFromText(SCENE);
  const cultists = found.find((e) => e.name === "Cultista");
  assert.equal(cultists?.count, 6);
  assert.equal(cultists?.near, "altar");
  assert.ok(found.some((e) => e.name === "Ogro" && (e.count ?? 1) === 1));
  const mage = found.find((e) => e.name === "Mago");
  assert.equal(mage?.zone, "far");
  assert.equal(parseEnemiesFromText("El tabernero limpia un vaso y te sonríe.").length, 0);
});

test("groups become numbered individuals", () => {
  const units = expandEnemyGroups([
    { name: "Cultista", count: 3 },
    { name: "Ogro" },
    { name: "Cultista", count: 1 },
  ]);
  assert.deepEqual(
    units.map((u) => u.name),
    ["Cultista 1", "Cultista 2", "Cultista 3", "Ogro", "Cultista"]
  );
});

function wizard(): Character {
  return {
    id: "p1", campaignId: "c1", name: "Elara Vex", race: "Alto Elfo", className: "Mago", background: "Erudito",
    alignment: "Neutral Bueno", level: 9, xp: 0, abilities: { str: 8, dex: 16, con: 14, int: 20, wis: 12, cha: 10 },
    maxHp: 56, currentHp: 56, tempHp: 0, ac: 13, speed: 30, hitDieType: 6, hitDiceMax: 9, hitDiceCurrent: 9,
    savingThrowProficiencies: ["int", "wis"], skillProficiencies: [], expertise: [], conditions: [], gold: 0,
    inventory: [], spells: [], spellSlots: {}, features: [], backstory: "", appearance: "",
  };
}

test("a group 'around the altar' starts in a ring around the altar, not next to the player", () => {
  const started = startCombatEncounter({
    character: wizard(),
    companions: [],
    npcs: [],
    locationName: "Ruinas del Templo de Amaunator",
    // Surprised enemies lose their first turn, so what we see is the starting formation
    // (otherwise those who win initiative already walked toward the player)
    surprisedSide: "enemies",
    battlemapBiome: "crypt",
    battlemapFeatures: ["altar", "columnas", "escalinata", "braseros"],
    enemies: [
      { name: "Cultista", count: 6, maxHp: 9, ac: 12, zone: "near", near: "altar" },
      { name: "Ogro", maxHp: 59, ac: 11, zone: "near", near: "altar" },
    ],
  });
  const map = started.combat.battlemap!;
  assert.equal(map.mapSize, "large", "a temple courtyard with eight foes is a large map");
  const altar = resolveMapTargetTiles(map, "altar")[0];
  assert.ok(altar, "the crypt has an altar");
  const cultists = started.combat.combatants.filter((c) => c.name.startsWith("Cultista"));
  assert.equal(cultists.length, 6);
  for (const c of cultists) {
    assert.ok(tileDistanceFt({ x: c.x!, y: c.y! }, altar) <= 15, `${c.name} is by the altar`);
  }
  const player = started.combat.combatants.find((c) => c.kind === "player")!;
  for (const c of cultists) {
    assert.ok(tileDistanceFt({ x: c.x!, y: c.y! }, { x: player.x!, y: player.y! }) > 5, `${c.name} is not glued to the player`);
  }
});

test("every enemy gets a sheet: catalogued, described by the DM, or estimated", () => {
  const cultist = buildEnemyStatBlock({ name: "Cultista 3", maxHp: 9, ac: 12, attackBonus: 3, damageDice: "1d6+1" });
  assert.equal(cultist.creatureType, "Humanoide (cualquier raza)");
  assert.equal(cultist.abilities?.dex, 12);
  assert.ok(cultist.equipment?.includes("Cimitarra"));
  assert.ok(cultist.traits?.some((t) => t.name === "Devoción oscura"));

  // What the DM describes replaces the generic kit; the armour the AC depends on stays
  const described = buildEnemyStatBlock(
    { name: "Cultista", maxHp: 9, ac: 12 },
    { equipment: ["Daga ceremonial de obsidiana"], traits: ["Marca de ceniza: resistente al fuego"] }
  );
  assert.deepEqual(described.equipment, ["Daga ceremonial de obsidiana", "Armadura de cuero"]);
  assert.ok(described.traits?.some((t) => t.name === "Marca de ceniza" && /fuego/.test(t.description)));
  assert.ok(!described.actions?.some((a) => a.name === "Cimitarra"), "no scimitar attack without a scimitar");

  const unknown = buildEnemyStatBlock({ name: "Guardián de Vesna", maxHp: 45, ac: 16, attackBonus: 5, damageDice: "1d10+3" });
  assert.equal(unknown.inferred, true);
  assert.ok(unknown.equipment?.includes("Alabarda") && unknown.equipment.includes("Cota de mallas"));
  assert.equal(statMod(unknown.abilities!.str), "+3");
  assert.equal(findBestiaryEntry("Esqueleto 2")?.block.vulnerabilities?.[0], "contundente");
});

test("enemies start the fight with their sheet", () => {
  const started = startCombatEncounter({
    character: wizard(),
    companions: [],
    npcs: [],
    locationName: "Cueva",
    surprisedSide: "none",
    battlemapBiome: "cave",
    enemies: [{ name: "Goblin", count: 2, maxHp: 7, ac: 15, zone: "near", equipment: ["Lanza oxidada"] }],
  });
  const goblins = started.combat.combatants.filter((c) => c.kind === "enemy");
  assert.equal(goblins.length, 2);
  for (const g of goblins) {
    assert.equal(g.statBlock?.size, "Pequeño");
    assert.equal(g.statBlock?.equipment?.[0], "Lanza oxidada");
  }
});
