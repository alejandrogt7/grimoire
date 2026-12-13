import assert from "node:assert/strict";
import test from "node:test";
import { chooseMapSize, extractMapMemory, floodReachable, generateTacticalMap, MAP_SIZES, MapSize } from "../src/lib/mapgen";
import {
  describeBattlemapForAI,
  findGridPath,
  makeProp,
  unitElevationAt,
} from "../src/lib/battlemap";
import { applyCombatantMoves, applyMapChanges } from "../src/lib/mapActions";
import { classifyCombatChatIntent } from "../src/lib/combatEngine";
import { BattlemapBiome, BattlemapState, Combatant, CombatState } from "../src/types/game";

const BIOMES: BattlemapBiome[] = [
  "tavern",
  "warehouse",
  "street",
  "forest",
  "dungeon",
  "crypt",
  "cave",
  "camp",
  "throne",
  "bridge",
];

const PLACES = [
  "Taberna del Yunque",
  "Puerta de Baldur",
  "Ruinas de Myth Drannor",
  "Cripta de los Olvidados",
  "Muelle Gris",
  "Bosque de Neverwinter",
  "Mina Perdida de Phandelver",
  "Castillo Cragmaw",
  "Paso del Puente Roto",
  "Campamento goblin",
  "Callejón del Mercado",
  "Salón del Trono de Waterdeep",
];

test("every biome builds a valid, fair battlefield for many places", () => {
  for (const biome of BIOMES) {
    for (const place of PLACES) {
      const map = generateTacticalMap({ locationName: place, biome });
      assert.equal(map.terrain?.length, map.rows, `${biome}/${place} rows`);
      assert.ok(map.terrain!.every((r) => r.length === map.cols), `${biome}/${place} cols`);
      assert.ok(map.spawns!.player.length >= 2, `${biome}/${place} player spawns`);
      assert.ok(map.spawns!.enemy.length >= 2, `${biome}/${place} enemy spawns`);

      // Both sides can reach each other on foot
      const reach = floodReachable(map, map.spawns!.player[0]);
      assert.ok(
        map.spawns!.enemy.every((e) => reach.has(`${e.x},${e.y}`)),
        `${biome}/${place}: enemies unreachable`
      );
      // Spawn tiles are never inside walls or props
      for (const s of [...map.spawns!.player, ...map.spawns!.enemy]) {
        assert.ok(!map.props.some((p) => p.blocksMovement && p.x === s.x && p.y === s.y), `${biome}/${place} spawn on prop`);
      }
      // The map has things to hide behind
      assert.ok(map.props.filter((p) => p.cover !== "none").length >= 3, `${biome}/${place} too little cover`);
    }
  }
});

test("the same place gives the same map; another area of it gives a different one", () => {
  const a = generateTacticalMap({ locationName: "Taberna del Yunque", biome: "tavern" });
  const b = generateTacticalMap({ locationName: "Taberna del Yunque", biome: "tavern" });
  const c = generateTacticalMap({ locationName: "Taberna del Yunque", biome: "tavern", area: "sótano" });
  assert.deepEqual(a.terrain, b.terrain);
  assert.deepEqual(
    a.props.map((p) => `${p.type}@${p.x},${p.y}`),
    b.props.map((p) => `${p.type}@${p.x},${p.y}`)
  );
  assert.equal(a.mapKey, b.mapKey);
  assert.notEqual(a.mapKey, c.mapKey);
  assert.notDeepEqual(a.terrain, c.terrain);

  // Different taverns do not look alike
  const other = generateTacticalMap({ locationName: "Posada del Ciervo Blanco", biome: "tavern" });
  assert.notDeepEqual(a.terrain, other.terrain);
});

test("features asked by the AI shape the map", () => {
  const tavern = generateTacticalMap({ locationName: "La Jarra Rota", biome: "tavern", features: ["barra", "altillo", "chimenea"] });
  assert.deepEqual(tavern.features, ["barra", "altillo", "chimenea"], "the map keeps the features so it can be rebuilt in another biome");
  assert.ok(tavern.terrain!.some((r) => r.includes("^")), "mezzanine");
  assert.ok(tavern.props.some((p) => p.type === "counter"), "bar counter");
  assert.ok(tavern.props.some((p) => p.type === "brazier"), "fireplace");

  const street = generateTacticalMap({ locationName: "Calle de los Tintes", biome: "street", features: ["tejados"] });
  assert.ok(street.terrain!.some((r) => r.includes("R")), "roofs");
  assert.ok(street.props.some((p) => p.type === "ladder"), "a way up");

  const forest = generateTacticalMap({ locationName: "Vado del Ciervo", biome: "forest", features: ["río"] });
  assert.ok(forest.terrain!.some((r) => r.includes("~") || r.includes("w")), "river");
});

test("a place remembers what was destroyed and burnt there", () => {
  const first = generateTacticalMap({ locationName: "Taberna del Yunque", biome: "tavern" });
  const victim = first.props.find((p) => p.type === "table")!;
  first.props = first.props.filter((p) => p.id !== victim.id);
  first.surfaces = [{ id: "f1", type: "fire", x: 3, y: 3 }, { id: "g1", type: "grease", x: 4, y: 4 }];

  const memory = extractMapMemory(first);
  assert.ok(memory.removedPropIds.includes(victim.id));
  assert.deepEqual(memory.surfaces.map((s) => s.type), ["scorch"]);

  const again = generateTacticalMap({ locationName: "Taberna del Yunque", biome: "tavern", memory });
  assert.ok(!again.props.some((p) => p.id === victim.id));
  assert.equal(again.surfaces?.[0].type, "scorch");
});

function smallMap(rows: string[]): BattlemapState {
  return { biome: "tavern", cols: rows[0].length, rows: rows.length, tileSizeFt: 5, props: [], terrain: rows };
}

function unit(id: string, kind: Combatant["kind"], x: number, y: number, name = id): Combatant {
  return { id, name, kind, initiative: 10, maxHp: 10, currentHp: 10, ac: 12, zone: "near", x, y, conditions: [] };
}

test("heights: you only walk up by stairs or ladders, and high ground is tracked", () => {
  const map = smallMap([
    "^^^^^",
    "^^^^^",
    ".....",
    ".....",
  ]);
  const units = [unit("p", "player", 2, 3)];
  const blocked = findGridPath({ map, combatants: units, moverId: "p", startX: 2, startY: 3, targetX: 2, targetY: 0, maxSteps: 10 });
  assert.equal(blocked.reachable, false);

  const withStairs = smallMap(["^^^^^", "^^^^^", "..=..", "....."]);
  const up = findGridPath({ map: withStairs, combatants: units, moverId: "p", startX: 2, startY: 3, targetX: 2, targetY: 0, maxSteps: 10 });
  assert.equal(up.reachable, true);
  assert.equal(unitElevationAt(withStairs, 2, 0), 1);

  // Difficult terrain doubles the cost
  const mud = smallMap(["..:..", "....."]);
  const through = findGridPath({ map: mud, combatants: [unit("p", "player", 2, 1)], moverId: "p", startX: 2, startY: 1, targetX: 2, targetY: 0, maxSteps: 5 });
  assert.equal(through.feetCost, 10);
});

function combatOn(map: BattlemapState, combatants: Combatant[]): CombatState {
  return { active: true, phase: "player_turn", round: 1, turnIndex: 0, combatants, battlemap: map };
}

test("the DM can move pieces to named places and next to someone", () => {
  const map = smallMap(["RRRRR", "RRRRR", ".....", ".....", "....."]);
  map.props.push(makeProp("table", 0, 4, { id: "t1" }));
  const combat = combatOn(map, [unit("p", "player", 2, 4, "Arwen"), unit("e", "enemy", 4, 2, "Bandido 1")]);

  applyCombatantMoves(combat, [{ name: "JUGADOR", toFeature: "tejado" }]);
  const player = combat.combatants[0];
  assert.equal(map.terrain![player.y!][player.x!], "R");
  assert.equal(player.elevation, 2);

  applyCombatantMoves(combat, [{ name: "Arwen", toward: "Bandido 1" }]);
  assert.ok(Math.max(Math.abs(player.x! - 4), Math.abs(player.y! - 2)) <= 1);
  assert.equal(player.elevation, 0);

  applyCombatantMoves(combat, [{ name: "Arwen", toFeature: "la mesa" }]);
  assert.deepEqual([player.x, player.y, player.elevation], [0, 4, 1]);
});

test("the DM can transform the board: topple, ignite, destroy", () => {
  const map = smallMap([".....", ".....", "....."]);
  map.props.push(makeProp("chandelier", 2, 1, { id: "c1" }), makeProp("barrel", 4, 2, { id: "b1" }), makeProp("shelf", 0, 0, { id: "s1" }));
  const combat = combatOn(map, [unit("p", "player", 0, 2), unit("e", "enemy", 2, 2, "Matón")]);

  const ev = applyMapChanges(combat, [
    { target: "lámpara", near: "Matón", effect: "topple" },
    { target: "barril", effect: "ignite" },
    { target: "estantería", effect: "destroy" },
  ]);
  assert.equal(ev.length, 3);
  assert.ok(!map.props.some((p) => p.id === "c1" || p.id === "b1" || p.id === "s1"));
  assert.ok(map.surfaces!.some((s) => s.type === "fire" && s.x === 2 && s.y === 2), "burning candles land on the target");
  assert.ok(map.surfaces!.some((s) => s.type === "fire" && s.x === 4 && s.y === 2));
  assert.ok(map.surfaces!.some((s) => s.type === "difficult" && s.x === 0 && s.y === 0));
});

test("the Referee sees heights, verbs and positions", () => {
  const map = generateTacticalMap({ locationName: "Calle de los Tintes", biome: "street", features: ["tejados"] });
  const text = describeBattlemapForAI(map, [unit("p", "player", map.spawns!.player[0].x, map.spawns!.player[0].y, "Arwen")]);
  assert.ok(text.includes("Tejados"));
  assert.ok(text.includes("trepable"));
  assert.ok(text.includes("Arwen (JUGADOR)"));
});

test("short improvised stunts are deeds, not free dialogue", () => {
  assert.equal(classifyCombatChatIntent("Me subo al tejado y le caigo encima"), "mechanical");
  assert.equal(classifyCombatChatIntent("Corto la cuerda de la lámpara"), "mechanical");
  assert.equal(classifyCombatChatIntent("¡Venid a por mí, cobardes!"), "dialogue");
  assert.equal(classifyCombatChatIntent("¿Quién os paga?"), "dialogue");
});

test("every biome stays valid at every map size", () => {
  const sizes: MapSize[] = ["small", "medium", "large", "huge"];
  for (const size of sizes) {
    for (const biome of BIOMES) {
      for (const place of PLACES.slice(0, 6)) {
        const map = generateTacticalMap({ locationName: place, biome, size });
        const tag = `${size}/${biome}/${place}`;
        assert.equal(map.cols, MAP_SIZES[size].w, tag);
        assert.equal(map.rows, MAP_SIZES[size].h, tag);
        assert.ok(map.terrain!.every((r) => r.length === map.cols), tag);
        assert.ok(map.spawns!.player.length >= 2 && map.spawns!.enemy.length >= 2, `${tag} spawns`);
        const reach = floodReachable(map, map.spawns!.player[0]);
        assert.ok(map.spawns!.enemy.every((e) => reach.has(`${e.x},${e.y}`)), `${tag}: enemies unreachable`);
        // Everything inside the bounds
        assert.ok(map.props.every((p) => p.x >= 0 && p.y >= 0 && p.x < map.cols && p.y < map.rows), `${tag} prop out of bounds`);
      }
    }
  }
});

test("the map size follows the place and the crowd", () => {
  assert.equal(chooseMapSize({ locationName: "Celda de la torre", biome: "dungeon" }), "small");
  assert.equal(chooseMapSize({ locationName: "Taberna del Yunque", biome: "tavern" }), "medium");
  assert.equal(chooseMapSize({ locationName: "Ruinas del Templo de Amaunator", biome: "crypt" }), "large");
  assert.equal(chooseMapSize({ locationName: "Caverna enorme de los Ecos", biome: "cave" }), "huge");
  // A crowd enlarges even a small place
  assert.equal(chooseMapSize({ locationName: "Taberna del Yunque", biome: "tavern", combatantCount: 8 }), "large");
  assert.equal(chooseMapSize({ locationName: "Cueva", biome: "cave", combatantCount: 20 }), "huge");
  // The size is part of the map, so the same place and size always give the same map
  const a = generateTacticalMap({ locationName: "Ruinas del Templo", biome: "crypt", combatantCount: 9 });
  const b = generateTacticalMap({ locationName: "Ruinas del Templo", biome: "crypt", combatantCount: 9 });
  assert.deepEqual(a.terrain, b.terrain);
  assert.equal(a.mapSize, "large");
});
