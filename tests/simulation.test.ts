import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceInWorldTime,
  buildInformationFogNpcSection,
  getSettlementModifiers,
  resolveEnemyStatblockFromNpc,
  simulateWorldTick,
} from "../src/lib/simulation";
import { LocationRecord, NpcRecord } from "../src/types/game";

function makeLoc(overrides: Partial<LocationRecord> = {}): LocationRecord {
  return {
    id: "loc-1",
    campaignId: "camp-1",
    name: "Villa Ceniza",
    region: "Marcas de Ceniza",
    dangerLevel: "medium",
    description: "Aldea embarrada",
    populationSize: "Aldea (~400 hab.)",
    orderLevel: 50,
    prosperity: 50,
    guardAlert: 20,
    reputation: 0,
    factions: ["Guardia Local"],
    rumors: [],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeNpc(overrides: Partial<NpcRecord> = {}): NpcRecord {
  return {
    id: "npc-1",
    campaignId: "camp-1",
    name: "Capitán Varek",
    title: "Mercenario tuerto",
    disposition: 0,
    trust: 10,
    fear: 0,
    respect: 15,
    status: "alive",
    location: "Villa Ceniza",
    description: "Veterano de guerra",
    agenda: "Conseguir oro rápido",
    secrets: "Trabaja para Lord Corvus",
    statblock: {
      maxHp: 34,
      currentHp: 34,
      ac: 16,
      attackBonus: 5,
      damageDice: "1d8+3",
      role: "Capitán mercenario",
    },
    memories: [{ date: "Día 1", summary: "Habló con Kaelen sobre un contrato.", impact: "neutral" }],
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

test("getSettlementModifiers computes price multipliers and bounty risk", () => {
  const infamous = makeLoc({ reputation: -60, guardAlert: 80, prosperity: 20 });
  const mods = getSettlementModifiers(infamous);
  assert.equal(mods.bountyRisk, true);
  assert.ok(mods.priceMultiplier >= 1.5);
  assert.ok(mods.mechanicalHints.length >= 3);

  const hero = makeLoc({ reputation: 65, prosperity: 85, guardAlert: 10 });
  const heroMods = getSettlementModifiers(hero);
  assert.equal(heroMods.bountyRisk, false);
  assert.ok(heroMods.priceMultiplier < 1.0);
});

test("simulateWorldTick advances time, propagates hot rumors, and spawns bounty clock", () => {
  const villa = makeLoc({
    id: "loc-1",
    name: "Villa Ceniza",
    reputation: -55,
    guardAlert: 80,
    rumors: [{ text: "Una pícara robó al capitán y quemó el establo", heat: 3, createdAt: "" }],
  });
  const capital = makeLoc({ id: "loc-2", name: "Valdoria", guardAlert: 30, reputation: 0 });

  const tick = simulateWorldTick({
    locations: [villa, capital],
    clocks: [],
    currentTime: "Día 1 — Anochecer",
    timeSteps: 2,
  });

  assert.equal(tick.nextTimeLabel, "Día 2 — Amanecer");
  const updatedCapital = tick.updatedLocations.find((l) => l.name === "Valdoria")!;
  assert.equal(updatedCapital.rumors.length, 1);
  assert.equal(updatedCapital.rumors[0].heat, 2);
  assert.ok(tick.newClocks.some((c) => c.title.includes("Búsqueda y Captura")));
});

test("buildInformationFogNpcSection separates present vs distant NPCs and resolves combat statblock", () => {
  const localNpc = makeNpc({ name: "Capitán Varek", location: "Villa Ceniza" });
  const farNpc = makeNpc({ id: "npc-2", name: "Lord Corvus", location: "Valdoria" });

  const section = buildInformationFogNpcSection([localNpc, farNpc], "Villa Ceniza");
  assert.ok(section.includes("[EN ESTA ZONA PERO FUERA DE LA ESCENA"));
  assert.ok(section.includes("[EN OTRAS UBICACIONES — NIEBLA DE INFORMACIÓN"));

  const stats = resolveEnemyStatblockFromNpc("Capitán Varek", [localNpc, farNpc]);
  assert.ok(stats);
  assert.equal(stats.maxHp, 34);
  assert.equal(stats.ac, 16);
  assert.equal(advanceInWorldTime("Día 1 — Noche cerrada", 1), "Día 2 — Amanecer");
});

test("advanceInWorldTime preserves the Forgotten Realms calendar", () => {
  assert.equal(
    advanceInWorldTime("1494 CV · 1 de Tarsakh, Anochecer", 1),
    "1494 CV · 1 de Tarsakh, Noche cerrada"
  );
  assert.equal(
    advanceInWorldTime("1494 CV · 30 de Tarsakh, Noche cerrada", 1),
    "1494 CV · 1 de Mirtul, Amanecer"
  );
  assert.equal(
    advanceInWorldTime("1494 CV · 30 de Nightal, Noche cerrada", 1),
    "1495 CV · 1 de Martillo, Amanecer"
  );
  assert.equal(advanceInWorldTime("Día 3 — Mediodía", 2), "Día 3 — Anochecer");
});
