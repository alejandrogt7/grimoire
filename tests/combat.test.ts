import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceInitiativeToPlayerTurn,
  classifyCombatChatIntent,
  computeEnemyMorale,
  executePlayerCombatMove,
  executePlayerGridMove,
  executePlayerMove,
  executePlayerDamageRoll,
  executePlayerWeaponAttack,
  FRESH_ECONOMY,
  isPlayerTurnActive,
  startCombatEncounter,
} from "../src/lib/combatEngine";
import {
  evaluateLineOfSightAndCover,
  findGridPath,
  makeProp,
  inferBiomeFromLocation,
  tileDistanceFt,
} from "../src/lib/battlemap";
import { BattlemapState, Character, Combatant, CombatState } from "../src/types/game";

function makeRogue(): Character {
  return {
    id: "p1",
    campaignId: "c1",
    name: "Kaelen Vale",
    race: "Elfo Oscuro (Drow)",
    className: "Pícaro",
    background: "Criminal",
    alignment: "Caótico Neutral",
    level: 1,
    xp: 0,
    abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 10, cha: 14 },
    maxHp: 20,
    currentHp: 20,
    tempHp: 0,
    ac: 15,
    speed: 30,
    hitDieType: 8,
    hitDiceMax: 1,
    hitDiceCurrent: 1,
    savingThrowProficiencies: ["dex", "int"],
    skillProficiencies: ["stealth", "deception"],
    expertise: ["stealth"],
    conditions: [],
    gold: 20,
    inventory: [
      {
        id: "w1",
        name: "Estoque",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Arma sutil",
        damageDice: "1d8",
        damageType: "perforante",
        attackAbility: "dex",
      },
    ],
    spells: [],
    spellSlots: {},
    features: [],
    backstory: "",
    appearance: "",
  };
}

function makeEnemy(overrides: Partial<Combatant> = {}): Combatant {
  return {
    id: "e1",
    name: "Harlem",
    kind: "enemy",
    initiative: 10,
    maxHp: 30,
    currentHp: 30,
    ac: 14,
    zone: "melee",
    conditions: [],
    attackBonus: 4,
    damageDice: "1d8+2",
    ...overrides,
  };
}

test("Combat Engine 2.0 strictly blocks attacking twice in the same turn", () => {
  const rogue = makeRogue();
  const combat: CombatState = {
    active: true,
    phase: "player_turn",
    round: 1,
    turnIndex: 0,
    combatants: [
      {
        id: rogue.id,
        name: rogue.name,
        kind: "player",
        initiative: 18,
        maxHp: rogue.maxHp,
        currentHp: rogue.currentHp,
        ac: rogue.ac,
        zone: "melee",
        conditions: [],
      },
      makeEnemy(),
    ],
    actionEconomy: { ...FRESH_ECONOMY },
  };

  const first = executePlayerWeaponAttack({ combat, character: rogue, targetId: "e1" });
  assert.equal(first.ok, true);
  assert.equal(first.combat.actionEconomy?.actionUsed, true);
  assert.ok(first.rollResult);

  // Attempting a second attack on the same turn MUST fail deterministically!
  const second = executePlayerWeaponAttack({
    combat: first.combat,
    character: first.character,
    targetId: "e1",
  });
  assert.equal(second.ok, false);
  assert.ok(second.error?.includes("Acción"));
});

test("Combat Engine 2.0 enforces movement budget, Dash, and Disengage vs Opportunity Attacks", () => {
  const rogue = makeRogue();
  const combat: CombatState = {
    active: true,
    phase: "player_turn",
    round: 1,
    turnIndex: 0,
    combatants: [
      {
        id: rogue.id,
        name: rogue.name,
        kind: "player",
        initiative: 18,
        maxHp: rogue.maxHp,
        currentHp: rogue.currentHp,
        ac: rogue.ac,
        zone: "melee",
        conditions: [],
      },
      makeEnemy(),
    ],
    actionEconomy: { ...FRESH_ECONOMY },
  };

  // Disengage (Bonus for Rogue!) prevents Opportunity Attack when leaving melee
  const dis = executePlayerCombatMove({ combat, character: rogue, move: "disengage" });
  assert.equal(dis.ok, true);
  assert.equal(dis.combat.actionEconomy?.bonusActionUsed, true);

  const move1 = executePlayerMove(dis.combat, dis.character, "near");
  assert.equal(move1.ok, true);
  assert.equal(move1.combat.actionEconomy?.movementRemaining, 0);
  assert.ok(!move1.events.some((e) => e.includes("Oportunidad")));

  // Second move without Dash MUST fail!
  const move2 = executePlayerMove(move1.combat, move1.character, "far");
  assert.equal(move2.ok, false);

  // Dash grants +1 Movement so player CAN move to far!
  const dash = executePlayerCombatMove({ combat: move1.combat, character: move1.character, move: "dash" });
  assert.equal(dash.ok, true);
  const move3 = executePlayerMove(dash.combat, dash.character, "far");
  assert.equal(move3.ok, true);
});

test("startCombatEncounter always lands cleanly on player turn and skips Surprised enemies", () => {
  const rogue = makeRogue();
  const started = startCombatEncounter({
    character: rogue,
    companions: [],
    npcs: [],
    locationName: "Posada del Cuervo Ahorcado",
    surprisedSide: "enemies",
    enemies: [{ name: "Harlem", maxHp: 30, ac: 14, zone: "melee" }],
  });

  assert.equal(started.combat.active, true);
  assert.equal(isPlayerTurnActive(started.combat), true);

  // End turn -> advances round and resets fresh economy
  const ended = advanceInitiativeToPlayerTurn({
    combat: started.combat,
    character: started.character,
    fromEndPlayerTurn: true,
  });
  assert.equal(isPlayerTurnActive(ended.combat), true);
  assert.equal(ended.combat.actionEconomy?.actionUsed, false);
  assert.equal(ended.combat.actionEconomy?.movementRemaining, 1);
});

test("classifyCombatChatIntent distinguishes free dialogue vs mechanical actions", () => {
  assert.equal(classifyCombatChatIntent('"¡Ríndete, Harlem, o mueres aquí!"'), "dialogue");
  assert.equal(classifyCombatChatIntent("Le grito que tire el arma"), "dialogue");
  assert.equal(classifyCombatChatIntent("Vuelco la mesa en llamas sobre los bandidos"), "mechanical");
  assert.equal(classifyCombatChatIntent("Le clavo mi daga en el costado"), "mechanical");
  assert.equal(computeEnemyMorale(makeEnemy({ currentHp: 5, maxHp: 30 })), "broken");
});

test("5ft Tactical Battlemap enforces exact movement feet, pathfinding, weapon reach, and cover", () => {
  assert.equal(inferBiomeFromLocation("Altillo del Almacén Disputado"), "warehouse");
  assert.equal(inferBiomeFromLocation("Taberna del Yunque Partido"), "tavern");

  const rogue = makeRogue();
  // Hand-built open room (no terrain layer) with a single pillar, to test the movement and cover rules
  const map: BattlemapState = {
    biome: "dungeon",
    cols: 12,
    rows: 10,
    tileSizeFt: 5,
    props: [makeProp("pillar", 5, 5, { id: "pillar-test" })],
  };
  const combat: CombatState = {
    active: true,
    phase: "player_turn",
    round: 1,
    turnIndex: 0,
    battlemap: map,
    combatants: [
      {
        id: rogue.id,
        name: rogue.name,
        kind: "player",
        initiative: 18,
        maxHp: rogue.maxHp,
        currentHp: rogue.currentHp,
        ac: rogue.ac,
        zone: "near",
        x: 5,
        y: 8,
        conditions: [],
      },
      makeEnemy({ x: 5, y: 3, zone: "near" }),
    ],
    actionEconomy: { ...FRESH_ECONOMY, movementFtRemaining: 30 },
  };

  // Pillar at (5,5) between (5,8) and (5,3) grants 3/4 cover (+5 AC)!
  const cover = evaluateLineOfSightAndCover(map, { x: 5, y: 8 }, { x: 5, y: 3 });
  assert.equal(cover.cover, "three_quarters");
  assert.equal(cover.acBonus, 5);

  // Enemy is 25 ft away -> Rapier (5 ft melee) MUST be blocked as out of range!
  assert.equal(tileDistanceFt({ x: 5, y: 8 }, { x: 5, y: 3 }), 25);
  const farAtk = executePlayerWeaponAttack({ combat, character: rogue, targetId: "e1" });
  assert.equal(farAtk.ok, false);
  assert.ok(farAtk.error?.includes("25 pies"));

  // Grid pathfinding routes cleanly around the pillar at (5,5) to adjacent square (5,4) within 30 ft!
  const path = findGridPath({
    map,
    combatants: combat.combatants,
    moverId: rogue.id,
    startX: 5,
    startY: 8,
    targetX: 5,
    targetY: 4,
    maxSteps: 6,
  });
  assert.equal(path.reachable, true);
  assert.ok(path.path.every((p) => !(p.x === 5 && p.y === 5)));

  const moved = executePlayerGridMove({
    combat,
    character: rogue,
    targetX: 5,
    targetY: 4,
  });
  assert.equal(moved.ok, true);
  assert.equal(moved.combat.actionEconomy?.movementFtRemaining, 30 - path.feetCost);

  // Now at 5 ft away -> melee attack succeeds!
  const closeAtk = executePlayerWeaponAttack({
    combat: moved.combat,
    character: moved.character,
    targetId: "e1",
  });
  assert.equal(closeAtk.ok, true);
  assert.ok(closeAtk.rollResult);
});

test("weapon attacks are two-step: the hit waits for the damage dice the player throws", () => {
  const rogue = makeRogue();
  const combat: CombatState = {
    active: true,
    phase: "player_turn",
    round: 1,
    turnIndex: 0,
    combatants: [
      { id: rogue.id, name: rogue.name, kind: "player", initiative: 20, maxHp: rogue.maxHp, currentHp: rogue.currentHp, ac: rogue.ac, zone: "melee", conditions: [] },
      makeEnemy(),
    ],
    actionEconomy: { ...FRESH_ECONOMY },
  };

  // Natural 20: hits, nothing applied yet, the rapier dice are doubled for the player to throw
  const attack = executePlayerWeaponAttack({ combat, character: rogue, targetId: "e1", clientRawRolls: [20] });
  assert.equal(attack.ok, true);
  assert.equal(attack.awaitingDamage, true);
  assert.equal(attack.rollResult?.success, true);
  assert.equal(attack.rollResult?.damageRoll, undefined);
  assert.equal(attack.combat.combatants.find((c) => c.id === "e1")?.currentHp, 30);
  assert.equal(attack.combat.pendingDamage?.dice, "2d8");
  assert.equal(attack.combat.pendingDamage?.modifier, 3);
  assert.equal(attack.combat.pendingDamage?.critical, true);

  // The player throws 8 and 8: 8 + 8 + 3 (DEX) = 19
  const damage = executePlayerDamageRoll({ combat: attack.combat, character: attack.character, clientRawRolls: [8, 8] });
  assert.equal(damage.ok, true);
  assert.equal(damage.rollResult?.total, 19);
  assert.deepEqual(damage.rollResult?.rawRolls, [8, 8]);
  assert.equal(damage.combat.combatants.find((c) => c.id === "e1")?.currentHp, 11);
  assert.equal(damage.combat.pendingDamage, undefined);

  // Nothing pending any more
  assert.equal(executePlayerDamageRoll({ combat: damage.combat, character: damage.character }).ok, false);
});

test("a miss never asks for damage", () => {
  const rogue = makeRogue();
  const combat: CombatState = {
    active: true,
    phase: "player_turn",
    round: 1,
    turnIndex: 0,
    combatants: [
      { id: rogue.id, name: rogue.name, kind: "player", initiative: 20, maxHp: rogue.maxHp, currentHp: rogue.currentHp, ac: rogue.ac, zone: "melee", conditions: [] },
      makeEnemy(),
    ],
    actionEconomy: { ...FRESH_ECONOMY },
  };
  const attack = executePlayerWeaponAttack({ combat, character: rogue, targetId: "e1", clientRawRolls: [1] });
  assert.equal(attack.rollResult?.success, false);
  assert.ok(!attack.awaitingDamage);
  assert.equal(attack.combat.pendingDamage, undefined);
});
