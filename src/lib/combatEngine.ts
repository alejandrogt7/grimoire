import { buildEnemyStatBlock } from "./bestiary";
import {
  ActionEconomy,
  BattlemapBiome,
  BattlemapPropType,
  Character,
  Combatant,
  CombatState,
  CombatZone,
  Companion,
  ConditionKey,
  InventoryItem,
  NpcRecord,
  RollResult,
  Spell,
  TerrainFeature,
  BattlemapMemory,
} from "@/types/game";
import {
  ensureBattlemapAndPositions,
  evaluateLineOfSightAndCover,
  isRangedCombatant,
  refreshUnitElevation,
  findGridPath,
  findNearestOpenTile,
  computeReachableTiles,
  generateProceduralBattlemap,
  getWeaponRangeInfo,
  isTileBlocked,
  syncZoneFromGrid,
  TILE_SIZE_FT,
  tileDistanceFt,
} from "./battlemap";
import { groundElevationAt, terrainAt, terrainInfoAt } from "./battlemapCore";
import {
  getSpellAffectedTiles,
  inferSpellTacticalMeta,
} from "./spellTemplates";
import {
  abilityModifier,
  applyCharacterPatch,
  calculateArmorClass,
  computeAutoAdvantage,
  formatMod,
  getPrimaryAttackAbility,
  getSaveBonus,
  getSkillBonus,
  proficiencyBonus,
  randomDie,
  rollD20,
  rollFormula,
} from "./rules";
import { resolveEnemyStatblockFromNpc } from "./simulation";
import {
  adjustDamageForTarget,
  casterSpellName,
  combatXp,
  combineAdvantage,
  effectiveSpellDice,
  lowestSlotAtLeast,
  multiattackCount,
  spellSaveDcOf,
  standUp,
  targetConditionMode,
  damagePlayer,
  enemySaveBonus,
  expireTurnEffects,
  isEnemyCaster,
  startConcentration,
  tryCounterspellReaction,
  tryPlayerOpportunityAttack,
  tryShieldReaction,
} from "./combatExtras";
import { getSpellReference } from "./spellReference";

export const FRESH_ECONOMY: ActionEconomy = {
  actionUsed: false,
  bonusActionUsed: false,
  movementUsed: false,
  movementRemaining: 1,
  movementFtRemaining: 30,
  reactionUsed: false,
};

export function normalizeEconomy(
  econ?: ActionEconomy,
  speedFt = 30
): Required<ActionEconomy> {
  if (!econ) {
    return {
      ...FRESH_ECONOMY,
      movementRemaining: 1,
      movementFtRemaining: speedFt,
    };
  }
  const movRem =
    typeof econ.movementRemaining === "number"
      ? econ.movementRemaining
      : econ.movementUsed
        ? 0
        : 1;
  const movFt =
    typeof econ.movementFtRemaining === "number"
      ? Math.max(0, econ.movementFtRemaining)
      : movRem > 0
        ? speedFt * movRem
        : 0;
  return {
    actionUsed: Boolean(econ.actionUsed),
    bonusActionUsed: Boolean(econ.bonusActionUsed),
    movementUsed: movFt <= 0 && movRem <= 0,
    movementRemaining: Math.max(0, movRem),
    movementFtRemaining: movFt,
    reactionUsed: Boolean(econ.reactionUsed),
  };
}

export function computeEnemyMorale(enemy: Combatant): "steady" | "shaken" | "broken" {
  if (enemy.currentHp <= 0) return "broken";
  const pct = enemy.currentHp / Math.max(1, enemy.maxHp);
  if (pct <= 0.25) return "broken";
  if (pct <= 0.5) return "shaken";
  return "steady";
}

export function buildDefaultTerrainForLocation(locationName: string): TerrainFeature[] {
  const loc = locationName.toLowerCase();
  if (loc.includes("posada") || loc.includes("taberna") || loc.includes("cantina")) {
    return [
      { id: crypto.randomUUID(), name: "Mesas de roble", zone: "melee", effect: "Volcar para Cobertura (+2 CA)" },
      { id: crypto.randomUUID(), name: "Brasero encendido", zone: "near", effect: "Empujar rival o arrojar brasas (1d6 fuego)" },
      { id: crypto.randomUUID(), name: "Lámpara colgante", zone: "far", effect: "Cortar cuerda: golpe en área (2d6)" },
    ];
  }
  if (loc.includes("ciudad") || loc.includes("calle") || loc.includes("puerto") || loc.includes("barrio") || loc.includes("villa")) {
    return [
      { id: crypto.randomUUID(), name: "Carreta y barriles", zone: "near", effect: "Cobertura (+2 CA) o barril inflamable" },
      { id: crypto.randomUUID(), name: "Callejón estrecho", zone: "melee", effect: "Cuello de botella táctico" },
      { id: crypto.randomUUID(), name: "Tejado bajo", zone: "far", effect: "Altura: ventaja a distancia" },
    ];
  }
  return [
    { id: crypto.randomUUID(), name: "Rocas / Columnas", zone: "near", effect: "Cobertura media (+2 CA)" },
    { id: crypto.randomUUID(), name: "Terreno inestable", zone: "melee", effect: "Fácil derribar rivales" },
    { id: crypto.randomUUID(), name: "Posición elevada", zone: "far", effect: "Ventaja para arcos y conjuros" },
  ];
}

export function isRangedWeapon(item?: InventoryItem): boolean {
  if (!item) return false;
  const n = `${item.name} ${item.description}`.toLowerCase();
  return /\b(arco|ballesta|honda|dardo|jabalina|arrojad|bow|crossbow|sling)\b/.test(n);
}

export function isPlayerTurnActive(combat: CombatState): boolean {
  if (!combat.active || combat.combatants.length === 0) return false;
  const idx = ((combat.turnIndex % combat.combatants.length) + combat.combatants.length) % combat.combatants.length;
  const active = combat.combatants[idx];
  return Boolean(active && active.kind === "player" && active.currentHp > 0 && !active.surprised);
}

export function getPlayerUnit(combat: CombatState): Combatant | undefined {
  return combat.combatants.find((c) => c.kind === "player");
}

function stepZoneToward(from: CombatZone, target: CombatZone): CombatZone {
  if (from === target) return from;
  if (from === "far" && target === "melee") return "near";
  if (from === "melee" && target === "far") return "near";
  return target;
}

function doubleDice(formula: string): string {
  const clean = formula.replace(/\s+/g, "").toLowerCase();
  const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!match) return formula;
  const count = Math.max(1, parseInt(match[1] || "1", 10)) * 2;
  return `${count}d${match[2]}${match[3] || ""}`;
}

function zoneLabel(z: CombatZone): string {
  return z === "melee" ? "Cuerpo a cuerpo" : z === "near" ? "Cercano" : "Lejano";
}

/**
 * Classifies free-text player input during active combat:
 * - "dialogue": speaking/shouting/taunting/looking -> FREE action (0 cost!)
 * - "mechanical": attacking/casting/shoving/jumping/stunt -> requires available Action!
 */
export function classifyCombatChatIntent(text: string): "dialogue" | "mechanical" {
  const trimmed = text.trim();
  // Pure quoted speech or dialogue-only verbs without physical combat verbs
  const physicalVerbs =
    /\b(ataco|atacar|apuñal|apunal|golpeo|golpear|clavo|clavar|disparo|disparar|lanzo|lanzar|conjuro|hechizo|empujo|empujar|derribo|derribar|vuelco|volcar|salto|saltar|corro|correr|esquivo|esquivar|destrabo|destrabar|huyo|huir|escapo|escapar|bebo|beber|uso|usar|corto|cortar|tiro|tirar|arrojo|arrojar|cargo|cargar|embisto|embestir|me escondo|esconderme|me muevo|moverme|me acerco|acercarme|atrapo|agarro|desarmo|desarmar|pateo|patear|ayuda|ayúdame|ayudame|socorro|auxilio|guardia|guardias|rindo|rendirme|clemencia|piedad|salvadme|detened|que alguien)\b/i;

  if (physicalVerbs.test(trimmed)) return "mechanical";

  const speechHints =
    /^["«“¡¿—–-]|\?$|(\b(digo|grito|susurro|respondo|pregunto|insulto|provoco|hablo|exijo|río|rio|sonrío|sonrio|miro|observo|amenazo con la voz|le advierto|me burlo|maldigo|rezo en voz)\b)/i;
  if (speechHints.test(trimmed)) {
    return "dialogue";
  }
  // Anything else is a deed: improvised stunts ("me subo al tejado y le caigo encima") must reach the Referee
  return "mechanical";
}

export interface CombatActionResult {
  ok: boolean;
  error?: string;
  combat: CombatState;
  character: Character;
  rollResult?: RollResult;
  events: string[];
  combatEnded: boolean;
  xpAwarded?: number;
  /** The attack hit: the player must now throw the damage dice (combat.pendingDamage). */
  awaitingDamage?: boolean;
}

/**
 * "Cultista" x6 → Cultista 1…6. Names stay unique so the DM can address each one.
 */
export function expandEnemyGroups<T extends { name: string; count?: number }>(list: T[]): T[] {
  const out: T[] = [];
  const used = new Set<string>();
  for (const e of list) {
    const n = Math.max(1, Math.min(30, e.count ?? 1));
    const base = e.name.trim();
    for (let i = 0; i < n; i++) {
      let name = n > 1 && !/\d+$/.test(base) ? `${base} ${i + 1}` : base;
      let k = 2;
      while (used.has(name.toLowerCase())) name = `${base} ${k++}`;
      used.add(name.toLowerCase());
      out.push({ ...e, name, count: undefined });
    }
  }
  return out;
}

/**
 * Starts a clean, strictly-ordered 5e combat encounter.
 * If an enemy won Initiative AND is NOT surprised, resolves opening enemy turns
 * immediately so the encounter ALWAYS hands clean control to the Player's turn!
 */
export function startCombatEncounter(params: {
  character: Character;
  companions: Companion[];
  npcs: NpcRecord[];
  locationName: string;
  surprisedSide: "none" | "enemies" | "player";
  battlemapBiome?: BattlemapBiome;
  battlemapProps?: Array<{
    type: BattlemapPropType;
    x: number;
    y: number;
    label?: string;
  }>;
  /** What the place contains, in plain words ("barra", "altillo", "tejados"…). */
  battlemapFeatures?: string[];
  /** Which part of the place the fight happens in ("patio", "cripta inferior"…). */
  battlemapArea?: string;
  /** What this place remembers from earlier fights. */
  mapMemory?: BattlemapMemory | null;
  allies?: Array<{
    name: string;
    maxHp: number;
    ac: number;
    zone: CombatZone;
    attackBonus?: number;
    damageDice?: string;
    notes?: string;
  }>;
  enemies: Array<{
    name: string;
    maxHp: number;
    ac: number;
    zone: CombatZone;
    attackBonus?: number;
    damageDice?: string;
    notes?: string;
    count?: number;
    near?: string;
    equipment?: string[];
    traits?: string[];
    creatureType?: string;
  }>;
}): {
  combat: CombatState;
  character: Character;
  events: string[];
} {
  const playerInit = randomDie(20) + abilityModifier(params.character.abilities.dex);

  const playerUnit: Combatant = {
    id: params.character.id,
    name: params.character.name,
    kind: "player",
    initiative: playerInit,
    maxHp: params.character.maxHp,
    currentHp: params.character.currentHp,
    ac: params.character.ac,
    zone: params.enemies.some((e) => e.zone === "melee") ? "melee" : "near",
    tokenModelUrl: params.character.tokenModelUrl,
    tokenImageUrl: params.character.tokenImageUrl,
    conditions: [...params.character.conditions],
    surprised: params.surprisedSide === "player" || undefined,
  };

  const companionUnits: Combatant[] = params.companions.map((comp) => ({
    id: comp.id,
    name: comp.name,
    kind: "companion",
    initiative: randomDie(20) + 1,
    maxHp: comp.maxHp,
    currentHp: comp.currentHp,
    ac: comp.ac,
    zone: "near",
    conditions: [],
    attackBonus: comp.attackBonus,
    damageDice: comp.damageDice,
    surprised: params.surprisedSide === "player" || undefined,
  }));

  const existingAllyNames = new Set(
    companionUnits.map((c) => c.name.toLowerCase())
  );
  const extraAllyUnits: Combatant[] = (params.allies || [])
    .filter((a) => a.name && !existingAllyNames.has(a.name.toLowerCase()))
    .map((a) => {
      const npcStats = resolveEnemyStatblockFromNpc(a.name, params.npcs);
      const maxHp = npcStats?.maxHp ?? a.maxHp;
      return {
        id: crypto.randomUUID(),
        name: a.name,
        kind: "companion" as const,
        initiative: randomDie(20) + 1,
        maxHp,
        currentHp: npcStats?.currentHp ?? maxHp,
        ac: npcStats?.ac ?? a.ac,
        zone: a.zone || "near",
        tokenModelUrl: npcStats?.tokenModelUrl,
        tokenImageUrl: npcStats?.tokenImageUrl,
        conditions: [],
        attackBonus: npcStats?.attackBonus ?? a.attackBonus ?? 4,
        damageDice: npcStats?.damageDice ?? a.damageDice ?? "1d8+2",
        notes: a.notes,
        surprised: params.surprisedSide === "player" || undefined,
      };
    });

  const enemyUnits: Combatant[] = expandEnemyGroups(params.enemies).map((e) => {
    const npcStats = resolveEnemyStatblockFromNpc(e.name, params.npcs);
    const maxHp = npcStats?.maxHp ?? e.maxHp;
    const unit: Combatant = {
      id: crypto.randomUUID(),
      name: e.name,
      kind: "enemy",
      initiative: randomDie(20) + 1,
      maxHp,
      currentHp: npcStats?.currentHp ?? maxHp,
      ac: npcStats?.ac ?? e.ac,
      zone: e.zone,
      tokenModelUrl: npcStats?.tokenModelUrl,
      tokenImageUrl: npcStats?.tokenImageUrl,
      conditions: [],
      attackBonus: npcStats?.attackBonus ?? e.attackBonus ?? 3,
      damageDice: npcStats?.damageDice ?? e.damageDice ?? "1d6+1",
      notes: e.notes,
      anchor: e.near,
      surprised: params.surprisedSide === "enemies" || undefined,
    };
    unit.statBlock = buildEnemyStatBlock(unit, e);
    unit.morale = computeEnemyMorale(unit);
    return unit;
  });

  // Sort strictly by Initiative DESC (ties favor Player -> Companion -> Enemy)
  const priority = (k: Combatant["kind"]) => (k === "player" ? 2 : k === "companion" ? 1 : 0);
  const combatants = [playerUnit, ...companionUnits, ...extraAllyUnits, ...enemyUnits].sort(
    (a, b) => b.initiative - a.initiative || priority(b.kind) - priority(a.kind)
  );

  const initEvents: string[] = [
    `⚔️ ¡Combate iniciado! Iniciativa: ${combatants.map((c) => `${c.name} (${c.initiative})`).join(" → ")}`,
  ];
  if (params.surprisedSide === "enemies") {
    initEvents.push("⚡ ¡Emboscada! Los enemigos están Sorprendidos en la Ronda 1.");
  } else if (params.surprisedSide === "player") {
    initEvents.push("💫 ¡Te han emboscado! Estás Sorprendido en la Ronda 1.");
  }

  const battlemap = generateProceduralBattlemap(
    params.locationName,
    params.battlemapBiome,
    params.battlemapProps,
    {
      features: params.battlemapFeatures,
      area: params.battlemapArea,
      memory: params.mapMemory,
      combatantCount: combatants.length,
    }
  );

  let combat: CombatState = ensureBattlemapAndPositions(
    {
      active: true,
      phase: "npc_turn",
      round: 1,
      turnIndex: 0,
      combatants,
      terrainFeatures: buildDefaultTerrainForLocation(params.locationName),
      battlemap,
      actionEconomy: {
        ...FRESH_ECONOMY,
        movementFtRemaining: params.character.speed || 30,
      },
      recentEvents: [...initEvents],
    },
    params.locationName
  );

  // Automatically resolve any turns BEFORE the player's first actionable turn (e.g., faster un-surprised enemies or surprised Round 1 skip)
  const resolved = advanceInitiativeToPlayerTurn({
    combat,
    character: params.character,
    fromEndPlayerTurn: false,
  });

  const allEvents = [...initEvents, ...resolved.turnEvents];
  resolved.combat.recentEvents = allEvents.slice(-8);

  return {
    combat: resolved.combat,
    character: resolved.character,
    events: allEvents,
  };
}

/**
 * Deterministic 5e 5-Foot Grid Movement (Pathfinding + exact feet budget + Opportunity Attacks!)
 */
export function executePlayerGridMove(params: {
  combat: CombatState;
  character: Character;
  targetX: number;
  targetY: number;
  locationName?: string;
}): CombatActionResult {
  const { character, targetX, targetY } = params;
  if (!isPlayerTurnActive(params.combat)) {
    return {
      ok: false,
      error: "No es tu turno todavía.",
      combat: params.combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const nextCombat = ensureBattlemapAndPositions(
    params.combat,
    params.locationName || params.combat.battlemap?.title || ""
  );
  const map = nextCombat.battlemap!;
  let nextChar = structuredClone(character);
  const player = getPlayerUnit(nextCombat)!;
  const econ = normalizeEconomy(nextCombat.actionEconomy, nextChar.speed || 30);

  if (econ.movementFtRemaining < TILE_SIZE_FT) {
    return {
      ok: false,
      error: "No te quedan pies de movimiento este turno (usa Correr/Dash para ganar +30 pies).",
      combat: params.combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const startX = player.x ?? Math.floor(map.cols / 2);
  const startY = player.y ?? map.rows - 3;

  const pathRes = findGridPath({
    map,
    combatants: nextCombat.combatants,
    moverId: player.id,
    startX,
    startY,
    targetX,
    targetY,
    maxSteps: Math.floor(econ.movementFtRemaining / TILE_SIZE_FT),
    disengaged: Boolean(player.disengaged),
  });

  if (!pathRes.reachable || pathRes.steps === 0) {
    return {
      ok: false,
      error: `Casilla (${targetX + 1}, ${targetY + 1}) fuera de alcance o bloqueada (te quedan ${econ.movementFtRemaining} pies).`,
      combat: params.combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const events: string[] = [];

  if (pathRes.provokesAoO && pathRes.aooEnemies.length > 0) {
    for (const enemyRef of pathRes.aooEnemies) {
      const enemy = nextCombat.combatants.find((c) => c.id === enemyRef.id);
      if (!enemy || enemy.reactionUsed) continue;
      enemy.reactionUsed = true;
      const effectiveAc = nextChar.ac + (player.cover ? 2 : 0);
      const d20 = rollD20(player.dodging ? "disadvantage" : "normal");
      const atkTotal = d20.chosen + (enemy.attackBonus ?? 3);
      let hit =
        d20.critical === "nat20" ||
        (d20.critical !== "nat1" && atkTotal >= effectiveAc);
      if (hit) {
        const shield = tryShieldReaction({
          combat: nextCombat,
          character: nextChar,
          attackTotal: atkTotal,
          effectiveAc,
          natural20: d20.critical === "nat20",
          events,
        });
        nextChar = shield.character;
        hit = !shield.blocked;
        if (!hit) continue;
      }
      if (hit) {
        const dice = enemy.damageDice || "1d6+1";
        let dmg = Math.max(1, rollFormula(dice).total);
        if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice).total);
        if (player.raging) dmg = Math.max(1, Math.floor(dmg / 2));
        const after: string[] = [];
        nextChar = damagePlayer(nextCombat, nextChar, dmg, after);
        events.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): ¡te golpea por ${dmg} PG!`,
          ...after
        );
      } else {
        events.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): esquivas el golpe al separarte.`
        );
      }
    }
  }

  player.facing = Math.atan2(targetX - startX, targetY - startY);
  player.x = targetX;
  player.y = targetY;
  refreshUnitElevation(map, player);
  player.zone = syncZoneFromGrid(nextCombat, player);

  // Active BG3 Tactical Surface Mechanics (Difficult Terrain, Fire, Grease!)
  const surfaces = map.surfaces || [];
  // Difficult terrain is already priced into pathRes.feetCost (each such square costs 10 ft)
  let steppedOnFire = false;
  let steppedOnGrease = false;

  for (const stepCoord of pathRes.path) {
    const sHere = surfaces.find((s) => s.x === stepCoord.x && s.y === stepCoord.y);
    if (!sHere) continue;
    if (sHere.type === "fire") steppedOnFire = true;
    if (sHere.type === "grease") steppedOnGrease = true;
  }

  const totalFeetSpent = pathRes.feetCost;
  const crossedDifficult = totalFeetSpent > pathRes.steps * TILE_SIZE_FT;
  const nextFt = Math.max(0, econ.movementFtRemaining - totalFeetSpent);
  nextCombat.actionEconomy = {
    ...econ,
    movementFtRemaining: nextFt,
    movementRemaining: nextFt >= TILE_SIZE_FT ? 1 : 0,
    movementUsed: nextFt < TILE_SIZE_FT,
  };

  events.push(
    `👣 Te desplazas ${totalFeetSpent} pies (${pathRes.steps} casillas${crossedDifficult ? ", terreno difícil" : ""}) hasta (${targetX + 1}, ${targetY + 1}) · Restante: ${nextFt} pies.`
  );

  if (steppedOnFire) {
    const burn = rollFormula("1d6").total;
    const after: string[] = [];
    nextChar = damagePlayer(nextCombat, nextChar, burn, after);
    events.push(`🔥 Pisas llamas en el suelo: sufres ${burn} PG de daño por fuego (${nextChar.currentHp}/${nextChar.maxHp}).`, ...after);
  }

  if (steppedOnGrease && player.currentHp > 0) {
    const dexSave = randomDie(20) + getSaveBonus(nextChar, "dex");
    if (dexSave < 12) {
      if (!player.conditions.includes("prone")) player.conditions.push("prone");
      if (!nextChar.conditions.includes("prone")) nextChar.conditions.push("prone");
      nextCombat.actionEconomy.movementFtRemaining = 0;
      nextCombat.actionEconomy.movementUsed = true;
      events.push(`🛢️ ¡Resbalas en la grasa! (Salvación DES ${dexSave} vs CD 12): caes Derribado.`);
    } else {
      events.push(`🛢️ Mantienes el equilibrio sobre la grasa (Salvación DES ${dexSave} vs CD 12).`);
    }
  }

  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);

  return {
    ok: true,
    combat: nextCombat,
    character: nextChar,
    events,
    combatEnded: false,
  };
}

/**
 * Deterministic 5e Player Movement (enforces movementRemaining > 0 & Opportunity Attacks!)
 */
export function executePlayerMove(
  combat: CombatState,
  character: Character,
  targetZone: CombatZone
): CombatActionResult {
  if (!isPlayerTurnActive(combat)) {
    return {
      ok: false,
      error: "No es tu turno todavía.",
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const econ = normalizeEconomy(combat.actionEconomy);
  if (econ.movementRemaining <= 0) {
    return {
      ok: false,
      error: "Ya has gastado tu Movimiento este turno (usa Correr/Dash para ganar otro movimiento).",
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const nextCombat = structuredClone(combat);
  let nextChar = structuredClone(character);
  const player = getPlayerUnit(nextCombat)!;
  const events: string[] = [];

  if (player.zone === targetZone) {
    return {
      ok: false,
      error: `Ya estás en la zona ${zoneLabel(targetZone)}.`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const leavingMelee = player.zone === "melee" && targetZone !== "melee";
  if (leavingMelee && !player.disengaged) {
    const threats = nextCombat.combatants.filter(
      (c) =>
        c.kind === "enemy" &&
        c.currentHp > 0 &&
        c.zone === "melee" &&
        !c.surprised &&
        !c.reactionUsed
    );
    const effectiveAc = nextChar.ac + (player.cover ? 2 : 0);
    for (const enemy of threats) {
      enemy.reactionUsed = true;
      const d20 = rollD20(player.dodging ? "disadvantage" : "normal");
      const atkTotal = d20.chosen + (enemy.attackBonus ?? 3);
      const hit =
        d20.critical === "nat20" ||
        (d20.critical !== "nat1" && atkTotal >= effectiveAc);
      if (hit) {
        const dice = enemy.damageDice || "1d6+1";
        let dmg = Math.max(1, rollFormula(dice).total);
        if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice).total);
        const patched = applyCharacterPatch(nextChar, { hpDelta: -dmg });
        nextChar = patched.character;
        player.currentHp = nextChar.currentHp;
        events.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): ¡te golpea por ${dmg} PG!`
        );
      } else {
        events.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): esquivas el tajo al retroceder.`
        );
      }
    }
  }

  player.zone = targetZone;
  const nextMov = econ.movementRemaining - 1;
  nextCombat.actionEconomy = {
    ...econ,
    movementRemaining: nextMov,
    movementUsed: nextMov <= 0,
  };
  events.push(`👣 Te desplazas a zona ${zoneLabel(targetZone)}.`);
  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);

  return {
    ok: true,
    combat: nextCombat,
    character: nextChar,
    events,
    combatEnded: false,
  };
}

/**
 * Deterministic 5e Player Weapon Attack (Zero LLM Referee round-trip, enforces Action + Range + Crits + Sneak Attack!)
 */
export function executePlayerWeaponAttack(params: {
  combat: CombatState;
  character: Character;
  targetId?: string;
  reckless?: boolean;
  clientRawRolls?: number[];
  /** Legacy one-step resolution (tests, AI-driven attacks): damage rolled by the server. */
  serverRollsDamage?: boolean;
}): CombatActionResult {
  const { combat, character } = params;
  if (!isPlayerTurnActive(combat)) {
    return { ok: false, error: "No es tu turno.", combat, character, events: [], combatEnded: false };
  }

  const econ = normalizeEconomy(combat.actionEconomy);
  if (econ.actionUsed) {
    return {
      ok: false,
      error: "Ya has gastado tu Acción principal este turno. Usa Bonus/Movimiento o pulsa Terminar Turno.",
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const livingEnemies = combat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  const targetOrig =
    (params.targetId && livingEnemies.find((e) => e.id === params.targetId)) ||
    livingEnemies[0];

  if (!targetOrig) {
    return { ok: false, error: "No quedan enemigos vivos.", combat, character, events: [], combatEnded: true };
  }

  let workingCombat = structuredClone(combat);
  let workingChar = structuredClone(character);
  const events: string[] = [];

  const weapon = workingChar.inventory.find((i) => i.type === "weapon" && i.equipped);
  const weaponName = weapon?.name || "Ataque desarmado";
  const rangeInfo = getWeaponRangeInfo(weapon);
  const ranged = rangeInfo.isRanged;
  let player = getPlayerUnit(workingCombat)!;

  const hasGrid =
    Boolean(workingCombat.battlemap) &&
    typeof player.x === "number" &&
    typeof player.y === "number" &&
    typeof targetOrig.x === "number" &&
    typeof targetOrig.y === "number";

  let gridDistFt = 5;
  let isLongRangeDisadv = false;
  let coverAcBonus = 0;
  let coverNote: string | undefined;
  let highGroundBonus = 0;

  if (hasGrid) {
    gridDistFt = tileDistanceFt(
      { x: player.x!, y: player.y! },
      { x: targetOrig.x!, y: targetOrig.y! }
    );
    const maxAllowedFt = rangeInfo.isRanged || rangeInfo.isThrown ? rangeInfo.longFt : rangeInfo.meleeFt;
    if (gridDistFt > maxAllowedFt) {
      return {
        ok: false,
        error: `${targetOrig.name} está a ${gridDistFt} pies y tu ${weaponName} alcanza ${maxAllowedFt} pies (${rangeInfo.label}). Haz clic en el tablero para acercarte.`,
        combat: workingCombat,
        character: workingChar,
        events,
        combatEnded: false,
      };
    }
    if ((rangeInfo.isRanged || rangeInfo.isThrown) && gridDistFt > rangeInfo.normalFt) {
      isLongRangeDisadv = true;
    }
    const coverEval = evaluateLineOfSightAndCover(
      workingCombat.battlemap!,
      { x: player.x!, y: player.y! },
      { x: targetOrig.x!, y: targetOrig.y! }
    );
    coverAcBonus = coverEval.acBonus;
    coverNote = coverEval.reason;
    highGroundBonus = coverEval.highGroundBonus ?? 0;
    player.facing = Math.atan2(targetOrig.x! - player.x!, targetOrig.y! - player.y!);
  } else if (!ranged && player.zone !== targetOrig.zone) {
    // Legacy zone mode fallback (unit tests without grid)
    const curEcon = normalizeEconomy(workingCombat.actionEconomy, workingChar.speed || 30);
    if (curEcon.movementRemaining > 0) {
      const nextStep = stepZoneToward(player.zone, targetOrig.zone);
      const moveRes = executePlayerMove(workingCombat, workingChar, nextStep);
      workingCombat = moveRes.combat;
      workingChar = moveRes.character;
      events.push(...moveRes.events);
      player = getPlayerUnit(workingCombat)!;
    }
    if (player.zone !== targetOrig.zone) {
      return {
        ok: false,
        error: `${targetOrig.name} está en zona ${zoneLabel(targetOrig.zone)} (fuera de alcance cuerpo a cuerpo). Acércate primero o usa un arma a distancia.`,
        combat: workingCombat,
        character: workingChar,
        events,
        combatEnded: false,
      };
    }
  }

  const target = workingCombat.combatants.find((c) => c.id === targetOrig.id)!;

  // Compute real 5e Advantage / Disadvantage
  const meleeHostileAdjacent = hasGrid
    ? workingCombat.combatants.some(
        (c) =>
          c.kind === "enemy" &&
          c.currentHp > 0 &&
          !c.surprised &&
          typeof c.x === "number" &&
          typeof c.y === "number" &&
          tileDistanceFt({ x: player.x!, y: player.y! }, { x: c.x, y: c.y }) <= 5
      )
    : workingCombat.combatants.some(
        (c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered && c.zone === player.zone && player.zone === "melee"
      );

  const usingRangedAttack = ranged || (rangeInfo.isThrown && gridDistFt > 5);
  const targetMode = targetConditionMode(target, gridDistFt);
  const attackerHampered = player.conditions.includes("prone") || player.conditions.includes("restrained");
  const situationalAdv = combineAdvantage(
    Boolean(player.hidden || params.reckless || targetMode.advantage),
    (usingRangedAttack && meleeHostileAdjacent) || isLongRangeDisadv || targetMode.disadvantage || attackerHampered
  );

  const advReason = player.hidden
    ? "Desde Oculto"
    : params.reckless
      ? "Ataque Temerario"
      : target.conditions.includes("restrained")
        ? `${target.name} está apresado`
        : target.conditions.includes("prone")
          ? gridDistFt > 5 ? `${target.name} está derribado (a distancia: desventaja)` : `${target.name} está derribado`
      : isLongRangeDisadv
        ? `Alcance largo (${gridDistFt} pies)`
        : usingRangedAttack && meleeHostileAdjacent
          ? "Ataque a distancia con enemigo cuerpo a cuerpo"
          : coverNote
            ? `Ataque a ${gridDistFt} pies (${coverNote})`
            : hasGrid
              ? `Ataque a ${gridDistFt} pies`
              : "Ataque en combate";

  const autoAdv = computeAutoAdvantage(workingChar, {
    kind: "attack",
    advantage: situationalAdv,
    reason: advReason,
  });

  const attackAbility = weapon?.attackAbility ?? getPrimaryAttackAbility(workingChar);
  const atkMod =
    abilityModifier(workingChar.abilities[attackAbility]) +
    proficiencyBonus(workingChar.level);

  let d20 = rollD20(autoAdv.mode, params.clientRawRolls);
  let luckyReroll = false;
  if (d20.chosen === 1 && workingChar.race.toLowerCase().includes("mediano")) {
    const reroll = randomDie(20);
    d20 = {
      rawRolls: [...d20.rawRolls.slice(0, -1), reroll],
      chosen: reroll,
      critical: reroll === 20 ? "nat20" : reroll === 1 ? "nat1" : null,
    };
    luckyReroll = true;
  }

  const total = d20.chosen + atkMod + highGroundBonus;
  const targetAc = target.ac + Math.max(target.cover ? 2 : 0, coverAcBonus);
  const hit =
    d20.critical === "nat20" || (d20.critical !== "nat1" && total >= targetAc);

  let damageRoll: RollResult["damageRoll"] = undefined;
  let awaitingDamage = false;
  if (hit && !params.serverRollsDamage) {
    // Two-step 5e attack: the player throws the damage dice next.
    const baseDice = weapon?.damageDice || "1d4";
    const dmgMod = abilityModifier(workingChar.abilities[attackAbility]) + (player.raging && !ranged ? 2 : 0);
    const crit = d20.critical === "nat20";
    const isRogue = /p[ií]caro/i.test(workingChar.className);
    const allyNear = workingCombat.combatants.some(
      (c) =>
        c.kind === "companion" &&
        c.currentHp > 0 &&
        (hasGrid && typeof c.x === "number" && typeof c.y === "number"
          ? tileDistanceFt({ x: c.x, y: c.y }, { x: target.x!, y: target.y! }) <= 5
          : c.zone === target.zone)
    );
    const sneak = isRogue && (autoAdv.mode === "advantage" || allyNear) && autoAdv.mode !== "disadvantage";
    workingCombat.pendingDamage = {
      id: crypto.randomUUID(),
      source: "weapon",
      sourceName: weaponName,
      targetId: target.id,
      targetName: target.name,
      dice: (crit ? doubleDice(baseDice) : baseDice).replace(/[+-]\d+$/, ""),
      modifier: dmgMod + (Number((baseDice.match(/([+-]\d+)$/) || [])[1]) || 0),
      extraDice: sneak ? (crit ? "2d6" : "1d6") : undefined,
      extraLabel: sneak ? "Ataque Furtivo" : undefined,
      damageType: weapon?.damageType || "físico",
      critical: crit,
      attackTotal: total,
      targetAc,
    };
    awaitingDamage = true;
    events.push(
      `⚔️ ${weaponName} contra ${target.name} (${total} vs CA ${targetAc}): ${crit ? "¡CRÍTICO! " : ""}¡impactas! Tira el daño.`
    );
  } else if (hit) {
    const baseDice = weapon?.damageDice || "1d4";
    const dmgMod = abilityModifier(workingChar.abilities[attackAbility]) + (player.raging && !ranged ? 2 : 0);
    const expr = d20.critical === "nat20" ? doubleDice(baseDice) : baseDice;
    const rolled = rollFormula(`${expr}${dmgMod ? formatMod(dmgMod) : ""}`);
    let totalDmg = Math.max(1, rolled.total);

    // Rogue Sneak Attack: Advantage OR an allied companion is within 5ft (or same zone) of the target!
    const isRogue =
      workingChar.className.toLowerCase().includes("pícaro") ||
      workingChar.className.toLowerCase().includes("picaro");
    const allyDistracts = workingCombat.combatants.some(
      (c) =>
        c.kind === "companion" &&
        c.currentHp > 0 &&
        (hasGrid && typeof c.x === "number" && typeof c.y === "number"
          ? tileDistanceFt({ x: c.x, y: c.y }, { x: target.x!, y: target.y! }) <= 5
          : c.zone === target.zone)
    );
    let sneakAdded = false;
    if (isRogue && (autoAdv.mode === "advantage" || allyDistracts) && autoAdv.mode !== "disadvantage") {
      const sneakExpr = d20.critical === "nat20" ? "2d6" : "1d6";
      totalDmg += rollFormula(sneakExpr).total;
      sneakAdded = true;
    }

    const weaponAdjusted = adjustDamageForTarget(target, totalDmg, weapon?.damageType);
    totalDmg = weaponAdjusted.damage;
    damageRoll = {
      formula: `${rolled.normalized}${sneakAdded ? (d20.critical === "nat20" ? " + 2d6 Furtivo" : " + 1d6 Furtivo") : ""}`,
      total: totalDmg,
      damageType: weapon?.damageType || "físico",
      sneakAttackAdded: sneakAdded,
    };

    target.currentHp = Math.max(0, target.currentHp - totalDmg);
    target.morale = computeEnemyMorale(target);
    events.push(
      `⚔️ ${weaponName} contra ${target.name} (${total} vs CA ${targetAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}impactas por ${totalDmg} ${damageRoll.damageType}${target.currentHp === 0 ? " — ¡ABATIDO!" : ` (${target.currentHp}/${target.maxHp} PG)`}`
    );
  } else {
    events.push(
      `⚔️ ${weaponName} contra ${target.name} (${total} vs CA ${targetAc}): ${d20.critical === "nat1" ? "¡Pifia!" : "el golpe falla."}`
    );
  }

  // Consume Action and break Stealth (Hidden)
  const finalEcon = normalizeEconomy(workingCombat.actionEconomy);
  workingCombat.actionEconomy = { ...finalEcon, actionUsed: true };
  player.hidden = false;

  const rollResult: RollResult = {
    rollId: crypto.randomUUID(),
    label: `Ataque con ${weaponName} → ${target.name}`,
    diceFormula: `1d20${formatMod(atkMod + highGroundBonus)}`,
    rawRolls: d20.rawRolls,
    chosenRoll: d20.chosen,
    modifier: atkMod + highGroundBonus,
    total,
    dc: targetAc,
    success: hit,
    critical: d20.critical,
    advantage: autoAdv.mode,
    advantageReasons: autoAdv.reasons.length ? autoAdv.reasons : undefined,
    luckyReroll: luckyReroll || undefined,
    damageRoll,
    reason: highGroundBonus ? `${advReason} · Terreno elevado +${highGroundBonus}` : advReason,
  };

  // Check Victory!
  const remaining = workingCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  let combatEnded = false;
  let xpAwarded = 0;
  if (remaining.length === 0) {
    combatEnded = true;
    xpAwarded = combatXp(workingCombat);
    const xpPatched = applyCharacterPatch(workingChar, { xpDelta: xpAwarded });
    workingChar = xpPatched.character;
    workingCombat.active = false;
    workingCombat.phase = "ended";
    events.push(`🏆 ¡Victoria! Todos los enemigos han caído (+${xpAwarded} PX).`);
  }

  workingCombat.recentEvents = [...(workingCombat.recentEvents || []), ...events].slice(-8);

  return {
    ok: true,
    combat: workingCombat,
    character: workingChar,
    rollResult,
    events,
    combatEnded,
    xpAwarded,
    awaitingDamage,
  };
}

/**
 * Second step of an attack that hit: applies the damage dice the player threw.
 * Without client dice (cancelled tray, or another action came first) the server rolls them.
 */
export function executePlayerDamageRoll(params: {
  combat: CombatState;
  character: Character;
  clientRawRolls?: number[];
}): CombatActionResult {
  const pending = params.combat.pendingDamage;
  if (!pending) {
    return { ok: false, error: "No hay ningún daño pendiente de tirar.", combat: params.combat, character: params.character, events: [], combatEnded: false };
  }
  const workingCombat: CombatState = structuredClone(params.combat);
  let workingChar = params.character;
  delete workingCombat.pendingDamage;
  const target = workingCombat.combatants.find((c) => c.id === pending.targetId);
  if (!target || target.currentHp <= 0) {
    return { ok: true, combat: workingCombat, character: workingChar, events: [], combatEnded: false };
  }

  const main = rollFormula(`${pending.dice}${pending.modifier ? formatMod(pending.modifier) : ""}`, params.clientRawRolls);
  let total = Math.max(1, main.total);
  const rawRolls = [...main.rawRolls];
  let extraText = "";
  if (pending.extraDice) {
    const mainSides = pending.dice.match(/d(\d+)/)?.[1];
    const extraSides = pending.extraDice.match(/d(\d+)/)?.[1];
    // Same die type: the player threw them together with the main dice
    const extra = rollFormula(
      pending.extraDice,
      mainSides === extraSides ? params.clientRawRolls?.slice(main.rawRolls.length) : undefined
    );
    total += extra.total;
    if (mainSides === extraSides) rawRolls.push(...extra.rawRolls);
    extraText = ` + ${pending.extraDice} ${pending.extraLabel || "extra"}`;
  }

  const typed = adjustDamageForTarget(target, total, pending.damageType);
  total = typed.damage;
  target.currentHp = Math.max(0, target.currentHp - total);
  target.morale = computeEnemyMorale(target);
  const events = [
    `${pending.source === "spell" ? "✨" : "🩸"} ${pending.sourceName} → ${target.name}: ${pending.critical ? "¡CRÍTICO! " : ""}${total} de daño ${pending.damageType}${typed.note ? ` (${typed.note})` : ""}${target.currentHp === 0 ? " — ¡ABATIDO!" : ` (${target.currentHp}/${target.maxHp} PG)`}`,
  ];

  const rollResult: RollResult = {
    rollId: crypto.randomUUID(),
    label: `Daño: ${pending.sourceName} → ${target.name}`,
    diceFormula: `${main.normalized}${extraText}`,
    rawRolls,
    chosenRoll: rawRolls.reduce((a, b) => a + b, 0),
    modifier: main.modifier,
    total,
    success: true,
    critical: pending.critical ? "nat20" : null,
    advantage: "normal",
    damageRoll: {
      formula: `${main.normalized}${extraText}`,
      total,
      damageType: pending.damageType,
      sneakAttackAdded: pending.extraLabel === "Ataque Furtivo" || undefined,
    },
    reason: `Impacto (${pending.attackTotal} vs CA ${pending.targetAc})`,
  };

  const remaining = workingCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  let combatEnded = false;
  let xpAwarded = 0;
  if (remaining.length === 0) {
    combatEnded = true;
    xpAwarded = combatXp(workingCombat);
    workingChar = applyCharacterPatch(workingChar, { xpDelta: xpAwarded }).character;
    workingCombat.active = false;
    workingCombat.phase = "ended";
    events.push(`🏆 ¡Victoria! Todos los enemigos han caído (+${xpAwarded} PX).`);
  }
  workingCombat.recentEvents = [...(workingCombat.recentEvents || []), ...events].slice(-8);
  return { ok: true, combat: workingCombat, character: workingChar, rollResult, events, combatEnded, xpAwarded };
}

/**
 * Deterministic 5e Tactical Actions / Bonus Actions (enforces exact Action or Bonus cost!)
 */
export function executePlayerCombatMove(params: {
  combat: CombatState;
  character: Character;
  move: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion";
  clientRawRolls?: number[];
}): CombatActionResult {
  const { combat, character, move } = params;
  if (!isPlayerTurnActive(combat)) {
    return { ok: false, error: "No es tu turno.", combat, character, events: [], combatEnded: false };
  }

  const nextCombat = structuredClone(combat);
  let nextChar = structuredClone(character);
  const player = getPlayerUnit(nextCombat)!;
  const econ = normalizeEconomy(nextCombat.actionEconomy);
  const isRogue =
    nextChar.className.toLowerCase().includes("pícaro") ||
    nextChar.className.toLowerCase().includes("picaro");

  const events: string[] = [];

  if (move === "dodge") {
    if (econ.actionUsed) return { ok: false, error: "Ya gastaste tu Acción.", combat, character, events: [], combatEnded: false };
    player.dodging = true;
    nextCombat.actionEconomy = { ...econ, actionUsed: true };
    events.push("🛡️ Esquivar (Acción): los ataques enemigos tienen Desventaja hasta tu próximo turno.");
  } else if (move === "disengage") {
    const usesBonus = isRogue && !econ.bonusActionUsed;
    if (!usesBonus && econ.actionUsed) {
      return { ok: false, error: "No te queda Acción (ni Bonus de Pícaro) para Destrabarte.", combat, character, events: [], combatEnded: false };
    }
    player.disengaged = true;
    nextCombat.actionEconomy = usesBonus
      ? { ...econ, bonusActionUsed: true }
      : { ...econ, actionUsed: true };
    events.push(
      `💨 Destrabarse (${usesBonus ? "Acción Astuta · Bonus" : "Acción"}): puedes salir de Cuerpo a cuerpo sin Ataques de Oportunidad.`
    );
  } else if (move === "dash") {
    const usesBonus = isRogue && !econ.bonusActionUsed;
    if (!usesBonus && econ.actionUsed) {
      return { ok: false, error: "No te queda Acción para Correr (Dash).", combat, character, events: [], combatEnded: false };
    }
    const speedBonus = nextChar.speed || 30;
    const nextMov = econ.movementRemaining + 1;
    const nextFt = econ.movementFtRemaining + speedBonus;
    nextCombat.actionEconomy = {
      ...econ,
      ...(usesBonus ? { bonusActionUsed: true } : { actionUsed: true }),
      movementRemaining: nextMov,
      movementFtRemaining: nextFt,
      movementUsed: false,
    };
    events.push(`🏃 Correr (${usesBonus ? "Acción Astuta · Bonus" : "Acción"}): ganas +${speedBonus} pies de movimiento (${nextFt} pies disponibles).`);
  } else if (move === "hide") {
    const usesBonus = isRogue;
    if (usesBonus && econ.bonusActionUsed) {
      return { ok: false, error: "Ya gastaste tu Acción Adicional (Bonus).", combat, character, events: [], combatEnded: false };
    }
    if (!usesBonus && econ.actionUsed) {
      return { ok: false, error: "Ya gastaste tu Acción.", combat, character, events: [], combatEnded: false };
    }
    const stealthMod = getSkillBonus(nextChar, "stealth");
    const d20 = rollD20("normal", params.clientRawRolls);
    const total = d20.chosen + stealthMod;
    const dc = 12;
    const success = total >= dc;
    if (success) player.hidden = true;
    nextCombat.actionEconomy = usesBonus
      ? { ...econ, bonusActionUsed: true }
      : { ...econ, actionUsed: true };

    const rollResult: RollResult = {
      rollId: crypto.randomUUID(),
      label: usesBonus ? "Acción Astuta: Sigilo" : "Esconderse (Sigilo)",
      diceFormula: `1d20${formatMod(stealthMod)}`,
      rawRolls: d20.rawRolls,
      chosenRoll: d20.chosen,
      modifier: stealthMod,
      total,
      dc,
      success,
      critical: d20.critical,
      advantage: "normal",
      reason: "Ocultarse en combate para ganar Ventaja",
    };
    events.push(
      success
        ? `👁️ Sigilo (${total} vs CD ${dc}): te fundes con las sombras (Oculto — Ventaja en tu próximo ataque).`
        : `👁️ Sigilo (${total} vs CD ${dc}): no logras perder de vista a los enemigos.`
    );
    nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
    return { ok: true, combat: nextCombat, character: nextChar, rollResult, events, combatEnded: false };
  } else if (move === "second_wind") {
    if (econ.bonusActionUsed) return { ok: false, error: "Ya gastaste tu Bonus.", combat, character, events: [], combatEnded: false };
    const heal = randomDie(10) + nextChar.level;
    const patched = applyCharacterPatch(nextChar, { hpDelta: heal });
    nextChar = patched.character;
    player.currentHp = nextChar.currentHp;
    nextCombat.actionEconomy = { ...econ, bonusActionUsed: true };
    events.push(`💚 Tomar Aliento (Bonus): recuperas +${heal} PG (${nextChar.currentHp}/${nextChar.maxHp}).`);
  } else if (move === "rage") {
    if (econ.bonusActionUsed) return { ok: false, error: "Ya gastaste tu Bonus.", combat, character, events: [], combatEnded: false };
    player.raging = true;
    nextCombat.actionEconomy = { ...econ, bonusActionUsed: true };
    events.push("🔥 ¡Entras en Furia (Bonus)! +2 al daño cuerpo a cuerpo y resistencia a daño físico.");
  } else if (move === "potion") {
    if (econ.bonusActionUsed) return { ok: false, error: "Ya gastaste tu Bonus.", combat, character, events: [], combatEnded: false };
    const pot = nextChar.inventory.find((i) => i.type === "consumable");
    if (!pot) return { ok: false, error: "No tienes pociones en tu mochila.", combat, character, events: [], combatEnded: false };
    const heal = pot.effect?.startsWith("heal:") ? rollFormula(pot.effect.replace("heal:", "")).total : rollFormula("2d4+2").total;
    const patched = applyCharacterPatch(nextChar, { hpDelta: heal, removeItemNames: [pot.name] });
    nextChar = patched.character;
    player.currentHp = nextChar.currentHp;
    nextCombat.actionEconomy = { ...econ, bonusActionUsed: true };
    events.push(`🧪 Bebes ${pot.name} (Bonus): +${heal} PG (${nextChar.currentHp}/${nextChar.maxHp}).`);
  }

  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
  return { ok: true, combat: nextCombat, character: nextChar, events, combatEnded: false };
}

/**
 * Advances strict D&D 5e Initiative order from current turnIndex until it lands cleanly
 * on the Player's next actionable turn (resolving Enemy & Companion turns with real dice,
 * Surprise skipping on Round 1, Cover, Dodge, Rage resistance, and Morale).
 */
export function advanceInitiativeToPlayerTurn(params: {
  combat: CombatState;
  character: Character;
  fromEndPlayerTurn: boolean;
}): {
  combat: CombatState;
  character: Character;
  turnEvents: string[];
  combatEnded: boolean;
} {
  const nextCombat = structuredClone(params.combat);
  let nextChar = structuredClone(params.character);
  const turnEvents: string[] = [];

  if (!nextCombat.active || nextCombat.combatants.length === 0) {
    return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: false };
  }

  // Guard against empty/orphaned enemy rosters so we never loop ghost rounds without foes!
  const initialLivingEnemies = nextCombat.combatants.filter(
    (c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered
  );
  if (initialLivingEnemies.length === 0) {
    const hadAnyEnemy = nextCombat.combatants.some((c) => c.kind === "enemy");
    if (hadAnyEnemy) {
      nextCombat.active = false;
      nextCombat.phase = "ended";
      turnEvents.push("🏆 ¡Todos los enemigos han sido derrotados!");
      return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: true };
    }
    return { combat: nextCombat, character: nextChar, turnEvents: [], combatEnded: false };
  }

  const totalUnits = nextCombat.combatants.length;
  const advancePointer = () => {
    nextCombat.turnIndex = (nextCombat.turnIndex + 1) % totalUnits;
    if (nextCombat.turnIndex === 0) {
      nextCombat.round += 1;
      turnEvents.push(`— Comienza la Ronda ${nextCombat.round} —`);
    }
  };

  if (params.fromEndPlayerTurn) {
    advancePointer();
  }

  let safety = 0;
  const maxSteps = totalUnits * 2 + 2;

  while (safety < maxSteps) {
    safety++;
    const actor = nextCombat.combatants[nextCombat.turnIndex];
    if (!actor) break;

    if (actor.kind !== "player" && (actor.currentHp <= 0 || actor.surrendered)) {
      advancePointer();
      continue;
    }

    actor.reactionUsed = false;

    if (actor.kind === "player") {
      actor.dodging = false;
      actor.disengaged = false;
      // Shield and other "until your next turn" effects end now
      nextChar = expireTurnEffects(nextChar);
      actor.currentHp = nextChar.currentHp;
      actor.maxHp = nextChar.maxHp;
      actor.ac = nextChar.ac;

      // If player is unconscious at 0 HP, STOP cleanly on their turn (do NOT loop through 4 empty rounds!)
      if (actor.currentHp <= 0) {
        nextCombat.phase = "player_turn";
        nextCombat.actionEconomy = {
          actionUsed: true,
          bonusActionUsed: true,
          movementUsed: true,
          movementRemaining: 0,
          movementFtRemaining: 0,
          reactionUsed: true,
        };
        turnEvents.push(
          "🩸 Estás inconsciente en el suelo (0 PG). Haz tu Salvación contra Muerte (o pide ayuda/clemencia en el chat)."
        );
        break;
      }

      if (actor.surprised) {
        actor.surprised = false;
        turnEvents.push(`💫 ${actor.name} estaba sorprendido y pierde su primer turno (ya puede usar Reacciones).`);
        advancePointer();
        continue;
      }

      nextCombat.phase = "player_turn";
      nextCombat.actionEconomy = {
        ...FRESH_ECONOMY,
        movementFtRemaining: nextChar.speed || 30,
      };
      // Standing up from prone costs half your speed
      if (actor.conditions.includes("prone") || nextChar.conditions.includes("prone")) {
        const cost = Math.floor((nextChar.speed || 30) / 2 / 5) * 5;
        actor.conditions = actor.conditions.filter((c) => c !== "prone");
        nextChar = { ...nextChar, conditions: nextChar.conditions.filter((c) => c !== "prone") };
        nextCombat.actionEconomy.movementFtRemaining = Math.max(0, (nextChar.speed || 30) - cost);
        turnEvents.push(`🧍 Te levantas del suelo (gastas ${cost} pies de movimiento).`);
      }
      break;
    }

    if (actor.surprised) {
      actor.surprised = false;
      turnEvents.push(`💫 ${actor.name} está sorprendido y pierde su turno en Ronda ${nextCombat.round}.`);
      advancePointer();
      continue;
    }

    if (actor.kind === "companion") {
      const target = nextCombat.combatants
        .filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered)
        .sort((a, b) => a.currentHp - b.currentHp)[0];
      if (target) {
        const useGrid =
          Boolean(nextCombat.battlemap) &&
          typeof actor.x === "number" &&
          typeof actor.y === "number" &&
          typeof target.x === "number" &&
          typeof target.y === "number";

        let canAttack = true;
        if (useGrid) {
          let dist = tileDistanceFt({ x: actor.x!, y: actor.y! }, { x: target.x!, y: target.y! });
          if (dist > 5) {
            const pathRes = findGridPath({
              map: nextCombat.battlemap!,
              combatants: nextCombat.combatants,
              moverId: actor.id,
              startX: actor.x!,
              startY: actor.y!,
              targetX: target.x!,
              targetY: target.y!,
              maxSteps: 6,
              allowStopAdjacent: true,
            });
            if (pathRes.steps > 0) {
              const dest = pathRes.path[pathRes.path.length - 1];
              actor.x = dest.x;
              actor.y = dest.y;
              actor.zone = syncZoneFromGrid(nextCombat, actor);
              dist = tileDistanceFt({ x: actor.x, y: actor.y }, { x: target.x!, y: target.y! });
              turnEvents.push(`👣 ${actor.name} avanza ${pathRes.feetCost} pies hacia ${target.name}.`);
            }
          }
          actor.facing = Math.atan2(target.x! - actor.x!, target.y! - actor.y!);
          canAttack = dist <= 5;
        } else if (actor.zone !== target.zone) {
          actor.zone = stepZoneToward(actor.zone, target.zone);
        }

        if (canAttack) {
          const d20 = rollD20("normal");
          const atk = d20.chosen + (actor.attackBonus ?? 3);
          if (d20.critical === "nat20" || (d20.critical !== "nat1" && atk >= target.ac)) {
            const dice = actor.damageDice || "1d6+1";
            let dmg = Math.max(1, rollFormula(dice).total);
            if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice).total);
            target.currentHp = Math.max(0, target.currentHp - dmg);
            target.morale = computeEnemyMorale(target);
            turnEvents.push(
              `🤝 ${actor.name} golpea a ${target.name} (${atk} vs CA ${target.ac}): ${dmg} PG${target.currentHp === 0 ? " — ¡abatido!" : ` (${target.currentHp}/${target.maxHp})`}`
            );
          } else {
            turnEvents.push(`🤝 ${actor.name} falla su ataque contra ${target.name} (${atk} vs CA ${target.ac}).`);
          }
        }
      }
      advancePointer();
    } else {
      // Enemy turn
      const player = getPlayerUnit(nextCombat);
      const livingAlly = nextCombat.combatants.find(
        (c) => c.kind === "companion" && c.currentHp > 0
      );
      if (player && player.currentHp <= 0 && !livingAlly) {
        // Player is downed at 0 HP with no allies left: enemy stands over them instead of spinning empty rounds
        turnEvents.push(
          `⚠️ ${actor.name} se inclina sobre tu cuerpo inconsciente (0 PG), listo para rematarte o capturarte si nadie interviene.`
        );
      } else if (player) {
        nextChar = runEnemyTurn({ combat: nextCombat, character: nextChar, actor, events: turnEvents });
      }
      advancePointer();
    }

    const livingEnemies = nextCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
    if (livingEnemies.length === 0) {
      nextCombat.active = false;
      nextCombat.phase = "ended";
      turnEvents.push("🏆 ¡Todos los enemigos han sido derrotados!");
      return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: true };
    }
  }

  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...turnEvents].slice(-8);
  return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: false };
}

const onGrid = (u?: Combatant): u is Combatant & { x: number; y: number } =>
  Boolean(u) && typeof u!.x === "number" && typeof u!.y === "number";

/**
 * One enemy's turn: morale (flee or surrender), choosing whom to hit (the wounded, the one holding
 * concentration, the closest), archers and casters keeping their distance, then the attack, with the
 * player's automatic reactions (Counterspell, Shield, opportunity attacks).
 */
function runEnemyTurn(p: {
  combat: CombatState;
  character: Character;
  actor: Combatant;
  events: string[];
}): Character {
  const { combat, actor, events } = p;
  let character = p.character;
  const player = getPlayerUnit(combat)!;
  const map = combat.battlemap;
  const useGrid = Boolean(map) && onGrid(actor);
  const caster = isEnemyCaster(actor);
  const ranged = isRangedCombatant(actor) || caster;
  const maxRangeFt = caster ? 120 : 80;
  actor.morale = computeEnemyMorale(actor);
  // Conditions: restrained creatures cannot move; standing up from prone costs half the speed
  const restrained = actor.conditions.includes("restrained");
  let moveSteps = restrained ? 0 : 6;
  const standCost = restrained ? 0 : standUp(actor, 30, events);
  if (standCost) moveSteps = Math.max(0, moveSteps - standCost / 5);

  const distTo = (t: Combatant) =>
    useGrid && onGrid(t) ? tileDistanceFt({ x: actor.x!, y: actor.y! }, { x: t.x, y: t.y }) : t.zone === actor.zone ? 5 : 30;
  const playerAdjacent = () => player.currentHp > 0 && distTo(player) <= 5;

  // ── Morale: a broken enemy alone gives up; with friends still fighting it may run ──
  const alliesStanding = combat.combatants.filter(
    (c) => c.kind === "enemy" && c.id !== actor.id && c.currentHp > 0 && !c.surrendered
  ).length;
  if (actor.morale === "broken" && (alliesStanding === 0 || (!restrained && randomDie(10) <= 4))) {
    // Nobody left to fight beside it: it throws its weapons down
    if (alliesStanding === 0) {
      actor.surrendered = true;
      events.push(`🏳️ ${actor.name} arroja sus armas y se rinde.`);
      return character;
    }
    const wasAdjacent = playerAdjacent();
    let moved = false;
    if (useGrid && onGrid(player)) {
      const awayX = actor.x! >= player.x ? map!.cols - 1 : 0;
      const awayY = actor.y! >= player.y ? map!.rows - 1 : 0;
      const fleePath = findGridPath({
        map: map!,
        combatants: combat.combatants,
        moverId: actor.id,
        startX: actor.x!,
        startY: actor.y!,
        targetX: awayX,
        targetY: awayY,
        maxSteps: moveSteps,
        allowStopAdjacent: true,
      });
      if (fleePath.steps > 0) {
        const dest = fleePath.path[fleePath.path.length - 1];
        actor.x = dest.x;
        actor.y = dest.y;
        moved = true;
      }
    }
    actor.zone = "far";
    if (wasAdjacent && moved && !playerAdjacent()) {
      tryPlayerOpportunityAttack({ combat, character, enemy: actor, events });
      actor.morale = computeEnemyMorale(actor);
    }
    if (actor.currentHp <= 0) return character;
    const atEdge = useGrid && (actor.x === 0 || actor.y === 0 || actor.x === map!.cols - 1 || actor.y === map!.rows - 1);
    if (useGrid && (!moved || atEdge)) {
      actor.surrendered = true;
      events.push(`🏳️ ${actor.name}, acorralado y sin salida, se rinde.`);
    } else {
      events.push(`🏃 ${actor.name} (moral quebrada) huye del combate.`);
    }
    return character;
  }

  // ── Whom to attack ──
  const candidates = combat.combatants.filter(
    (c) => (c.kind === "player" || c.kind === "companion") && c.currentHp > 0
  );
  if (!candidates.length) return character;
  const score = (t: Combatant) => {
    const d = distTo(t);
    let s = (ranged ? 0.25 : 1) * d;
    if (ranged && d > maxRangeFt) s += 200;
    s -= (1 - t.currentHp / Math.max(1, t.maxHp)) * 20;
    s += ((t.kind === "player" ? character.ac : t.ac) - 12) * 3;
    if (t.kind === "player") s -= character.concentration ? 20 : 6;
    return s;
  };
  const target = [...candidates].sort((a, b) => score(a) - score(b))[0];
  const targetIsPlayer = target.kind === "player";

  // ── Movement ──
  let inReach = false;
  let coverBonus = 0;
  let highGround = 0;
  let shoots = false;

  if (useGrid && onGrid(target)) {
    let dist = distTo(target);
    // Archers and casters do not trade blows: they step back, even if it means an opportunity attack
    if (ranged && dist <= 5) {
      const wasAdjacent = playerAdjacent();
      const reach = computeReachableTiles({ map: map!, combatants: combat.combatants, moverId: actor.id, maxFeet: moveSteps * 5, disengaged: true });
      const spot = [...reach.values()]
        .map((t) => ({ ...t, d: tileDistanceFt(t, { x: target.x, y: target.y }) }))
        .filter((t) => t.d >= 15 && t.d <= maxRangeFt && !evaluateLineOfSightAndCover(map!, t, { x: target.x, y: target.y }).terrainBlocked)
        .sort((a, b) => a.feetCost - b.feetCost || b.d - a.d)[0];
      if (spot) {
        actor.x = spot.x;
        actor.y = spot.y;
        actor.zone = syncZoneFromGrid(combat, actor);
        dist = distTo(target);
        events.push(`↩️ ${actor.name} retrocede ${spot.feetCost} pies para tomar distancia.`);
        if (wasAdjacent && !playerAdjacent()) {
          tryPlayerOpportunityAttack({ combat, character, enemy: actor, events });
          if (actor.currentHp <= 0) return character;
        }
      }
    }
    if (ranged && dist > 5 && dist <= maxRangeFt) {
      shoots = !evaluateLineOfSightAndCover(map!, { x: actor.x!, y: actor.y! }, { x: target.x, y: target.y }).terrainBlocked;
    }
    if (dist > 5 && !shoots && moveSteps > 0) {
      const chase = findGridPath({
        map: map!,
        combatants: combat.combatants,
        moverId: actor.id,
        startX: actor.x!,
        startY: actor.y!,
        targetX: target.x,
        targetY: target.y,
        maxSteps: moveSteps,
        allowStopAdjacent: true,
      });
      if (chase.steps > 0) {
        const dest = chase.path[chase.path.length - 1];
        actor.x = dest.x;
        actor.y = dest.y;
        actor.zone = syncZoneFromGrid(combat, actor);
        dist = distTo(target);
        events.push(
          `👣 ${actor.name} avanza ${chase.feetCost} pies${targetIsPlayer ? ` (ahora a ${dist} pies de ti)` : ` hacia ${target.name}`}.`
        );
        if (ranged && dist > 5 && dist <= maxRangeFt) {
          shoots = !evaluateLineOfSightAndCover(map!, { x: actor.x!, y: actor.y! }, { x: target.x, y: target.y }).terrainBlocked;
        }
      } else if (dist > 5) {
        events.push(`🧗 ${actor.name} no encuentra camino para alcanzar a ${targetIsPlayer ? "ti" : target.name} y busca cómo subir o rodear.`);
      }
    }
    refreshUnitElevation(map!, actor);
    actor.facing = Math.atan2(target.x - actor.x!, target.y - actor.y!);
    inReach = dist <= 5 || shoots;
    if (inReach) {
      const ev = evaluateLineOfSightAndCover(map!, { x: actor.x!, y: actor.y! }, { x: target.x, y: target.y });
      coverBonus = ev.acBonus;
      highGround = ev.highGroundBonus ?? 0;
    }
  } else {
    if (moveSteps > 0 && actor.zone !== target.zone && !(ranged && target.zone !== "melee")) {
      actor.zone = stepZoneToward(actor.zone, target.zone);
      events.push(`👣 ${actor.name} avanza a zona ${zoneLabel(actor.zone)}.`);
    }
    inReach = actor.zone === target.zone || ranged;
    shoots = ranged && actor.zone !== target.zone;
  }

  if (!inReach) {
    // Stuck in a web with nobody to hit: it spends its action pulling free (Strength vs your spell DC)
    if (restrained) {
      const dc = character.concentration?.affectedIds?.includes(actor.id) ? spellSaveDcOf(character) : 12;
      const roll = randomDie(20) + enemySaveBonus(actor, "str");
      if (roll >= dc) {
        actor.conditions = actor.conditions.filter((c) => c !== "restrained");
        events.push(`🕸️ ${actor.name} se libera a tirones (Fuerza ${roll} vs CD ${dc}).`);
      } else {
        events.push(`🕸️ ${actor.name} forcejea sin poder soltarse (Fuerza ${roll} vs CD ${dc}).`);
      }
    }
    return character;
  }

  // ── The attack ──
  const usesSpell = caster && (shoots || ranged);
  if (usesSpell) {
    const cs = tryCounterspellReaction({ combat, character, caster: actor, distanceFt: distTo(player), events });
    character = cs.character;
    if (cs.countered) return character;
  }

  // Multiattack: several weapon blows (spells are one per turn); stops when the target drops
  const swings = usesSpell || shoots ? 1 : multiattackCount(actor);
  for (let swing = 0; swing < swings && target.currentHp > 0; swing++) {
    const baseAc = targetIsPlayer ? character.ac : target.ac;
    const effectiveAc = baseAc + Math.max(target.cover ? 2 : 0, coverBonus);
    const targetMode = targetConditionMode(target, distTo(target));
    const mode = combineAdvantage(targetMode.advantage, Boolean(target.dodging) || targetMode.disadvantage || restrained);
    const d20 = rollD20(mode);
    const atkTotal = d20.chosen + (actor.attackBonus ?? 3) + highGround;
    let hit = d20.critical === "nat20" || (d20.critical !== "nat1" && atkTotal >= effectiveAc);
    const verb = usesSpell ? `lanza ${casterSpellName(actor)}` : shoots ? "dispara" : "ataca";
    const icon = usesSpell ? "✨" : shoots ? "🏹" : "⚔️";
    const who = targetIsPlayer ? "" : ` a ${target.name}`;
    const tags = `${highGround ? " desde lo alto" : ""}${mode === "disadvantage" ? " (Desventaja)" : mode === "advantage" ? " (Ventaja)" : ""}`;

    if (hit && targetIsPlayer) {
      const shield = tryShieldReaction({
        combat,
        character,
        attackTotal: atkTotal,
        effectiveAc,
        natural20: d20.critical === "nat20",
        events,
      });
      character = shield.character;
      if (shield.blocked) {
        // The blow glances off the shield
        continue;
      }
    }

    if (!hit) {
      events.push(`🛡️ ${actor.name} ${verb}${who}${tags} (${atkTotal} vs CA ${effectiveAc}): falla.`);
      continue;
    }

    const dice = actor.damageDice || "1d6+1";
    let dmg = Math.max(1, rollFormula(dice).total);
    if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice.replace(/[+-]\d+$/, "")).total);
    if (targetIsPlayer) {
      if (player.raging && !usesSpell) dmg = Math.max(1, Math.floor(dmg / 2));
      const afterEvents: string[] = [];
      character = damagePlayer(combat, character, dmg, afterEvents);
      events.push(
        `${icon} ${actor.name} ${verb}${tags} (${atkTotal} vs CA ${effectiveAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}-${dmg} PG${player.raging && !usesSpell ? " (mitad por Furia)" : ""} (${character.currentHp}/${character.maxHp}).`,
        ...afterEvents
      );
    } else {
      target.currentHp = Math.max(0, target.currentHp - dmg);
      events.push(
        `${icon} ${actor.name} ${verb}${who}${tags} (${atkTotal} vs CA ${effectiveAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}-${dmg} PG${target.currentHp === 0 ? " — ¡cae al suelo!" : ` (${target.currentHp}/${target.maxHp})`}.`
      );
    }
  }
  return character;
}

function findNearestOpenTileForUnit(combat: CombatState, x: number, y: number, unitId: string) {
  return findNearestOpenTile(combat.battlemap!, combat.combatants, x, y, unitId);
}

/**
 * BG3-Style Tactical Shove (Empujar): Athletics check vs DC 12 (or enemy AC-based resist).
 * Pushes target 5ft away (or knocks Prone if blocked). Pushing into fire/campfire/brazier deals 1d6 fire damage!
 */
export function executePlayerShove(params: {
  combat: CombatState;
  character: Character;
  targetId: string;
  clientRawRolls?: number[];
}): CombatActionResult {
  const { combat, character, targetId, clientRawRolls } = params;
  if (!isPlayerTurnActive(combat)) {
    return { ok: false, error: "No es tu turno.", combat, character, events: [], combatEnded: false };
  }
  const econ = normalizeEconomy(combat.actionEconomy, character.speed || 30);
  if (econ.actionUsed) {
    return { ok: false, error: "Ya gastaste tu Acción este turno.", combat, character, events: [], combatEnded: false };
  }

  const nextCombat = structuredClone(combat);
  let nextChar = structuredClone(character);
  const player = getPlayerUnit(nextCombat)!;
  const target = nextCombat.combatants.find((c) => c.id === targetId && c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  if (!target) {
    return { ok: false, error: "Objetivo inválido para empujar.", combat, character, events: [], combatEnded: false };
  }

  const px = player.x ?? 0;
  const py = player.y ?? 0;
  const tx = target.x ?? px;
  const ty = target.y ?? py;
  const distFt = tileDistanceFt({ x: px, y: py }, { x: tx, y: ty });
  if (distFt > 5) {
    return {
      ok: false,
      error: `${target.name} está a ${distFt} pies (necesitas estar a 5 pies para empujar).`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  const athMod = getSkillBonus(nextChar, "athletics");
  const d20 = rollD20("normal", clientRawRolls);
  const total = d20.chosen + athMod;
  const resistDc = Math.max(10, Math.min(17, target.ac - 1));
  const success = d20.critical === "nat20" || (d20.critical !== "nat1" && total >= resistDc);

  nextCombat.actionEconomy = { ...econ, actionUsed: true };
  const events: string[] = [];

  if (success && nextCombat.battlemap) {
    const dx = Math.sign(tx - px);
    const dy = Math.sign(ty - py);
    const pushX = tx + dx;
    const pushY = ty + dy;
    const map = nextCombat.battlemap;

    const blocked = isTileBlocked(map, nextCombat.combatants, pushX, pushY, target.id);
    const fromGround = groundElevationAt(map, tx, ty);
    const intoDeep =
      pushX >= 0 && pushY >= 0 && pushX < map.cols && pushY < map.rows && terrainAt(map, pushX, pushY) === "w";
    const ledgeDrop =
      !blocked && terrainAt(map, tx, ty) !== "=" ? fromGround - groundElevationAt(map, pushX, pushY) : 0;

    if (intoDeep) {
      // Into deep water / a chasm: hurt, loses the next turn clawing back to the nearest edge
      const dmg = rollFormula("2d6").total;
      target.currentHp = Math.max(0, target.currentHp - dmg);
      target.morale = computeEnemyMorale(target);
      const edge = findNearestOpenTileForUnit(nextCombat, pushX, pushY, target.id);
      target.x = edge.x;
      target.y = edge.y;
      target.surprised = true;
      if (!target.conditions.includes("prone")) target.conditions.push("prone");
      refreshUnitElevation(map, target);
      target.zone = syncZoneFromGrid(nextCombat, target);
      events.push(
        `🌊 Empujón (${total} vs CD ${resistDc}): ¡${target.name} cae al agua/abismo! Sufre ${dmg} PG y pierde su próximo turno saliendo como puede.`
      );
    } else if (!blocked && ledgeDrop > 0) {
      // Off a ledge or a roof: 1d6 per 10 ft and lands prone
      const dmg = rollFormula(`${ledgeDrop}d6`).total;
      target.x = pushX;
      target.y = pushY;
      target.currentHp = Math.max(0, target.currentHp - dmg);
      target.morale = computeEnemyMorale(target);
      if (!target.conditions.includes("prone")) target.conditions.push("prone");
      refreshUnitElevation(map, target);
      target.zone = syncZoneFromGrid(nextCombat, target);
      events.push(
        `🪂 Empujón (${total} vs CD ${resistDc}): ¡${target.name} cae ${ledgeDrop * 10} pies! Sufre ${dmg} PG de caída y queda Derribado.`
      );
    } else if (!blocked && ledgeDrop === 0) {
      target.x = pushX;
      target.y = pushY;
      target.zone = syncZoneFromGrid(nextCombat, target);
      events.push(`💪 Empujón (${total} vs CD ${resistDc}): lanzas a ${target.name} 5 pies hacia atrás.`);

      // Check BG3 surface hazard (fire!)
      const onFire = (map.surfaces || []).some((s) => s.type === "fire" && s.x === pushX && s.y === pushY);
      if (onFire) {
        const burn = rollFormula("1d6").total;
        target.currentHp = Math.max(0, target.currentHp - burn);
        target.morale = computeEnemyMorale(target);
        events.push(`🔥 ¡${target.name} cae sobre las llamas y sufre ${burn} PG de fuego!`);
      }
    } else {
      // Blocked against wall/obstacle -> knocked Prone!
      if (!target.conditions.includes("prone")) target.conditions.push("prone");
      events.push(`💥 Empujón (${total} vs CD ${resistDc}): ${target.name} choca contra el obstáculo y cae Derribado (Ventaja en CaC).`);
    }
  } else if (success) {
    if (!target.conditions.includes("prone")) target.conditions.push("prone");
    events.push(`💥 Empujón (${total} vs CD ${resistDc}): derribas a ${target.name}.`);
  } else {
    events.push(`🛡️ Empujón (${total} vs CD ${resistDc}): ${target.name} mantiene el equilibrio.`);
  }

  const rollResult: RollResult = {
    rollId: crypto.randomUUID(),
    label: `Empujar → ${target.name}`,
    diceFormula: `1d20${formatMod(athMod)}`,
    rawRolls: d20.rawRolls,
    chosenRoll: d20.chosen,
    modifier: athMod,
    total,
    dc: resistDc,
    success,
    critical: d20.critical,
    advantage: "normal",
    reason: "Maniobra táctica de Atletismo (Empujar/Derribar)",
  };

  const remaining = nextCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  let combatEnded = false;
  let xpAwarded = 0;
  if (remaining.length === 0) {
    combatEnded = true;
    xpAwarded = combatXp(nextCombat);
    nextChar = applyCharacterPatch(nextChar, { xpDelta: xpAwarded }).character;
    nextCombat.active = false;
    nextCombat.phase = "ended";
    events.push(`🏆 ¡Victoria! Todos los enemigos han caído (+${xpAwarded} PX).`);
  }

  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
  return { ok: true, combat: nextCombat, character: nextChar, rollResult, events, combatEnded, xpAwarded };
}

/**
 * BG3-Style Deterministic Spell Casting on the 2D Grid!
 * Supports Single Target, Sphere, Cone, Line, Self/Healing, Spell Slots, and creates fire/grease surfaces!
 */
export function executePlayerCastSpell(params: {
  combat: CombatState;
  character: Character;
  spellId: string;
  targetX: number;
  targetY: number;
  targetId?: string;
  clientRawRolls?: number[];
  serverRollsDamage?: boolean;
  /** Slot level to spend (upcasting). Defaults to the spell's level, or the lowest higher one left. */
  slotLevel?: number;
}): CombatActionResult {
  const { combat, character, spellId, targetX, targetY, targetId, clientRawRolls } = params;
  if (!isPlayerTurnActive(combat)) {
    return { ok: false, error: "No es tu turno.", combat, character, events: [], combatEnded: false };
  }
  const econ = normalizeEconomy(combat.actionEconomy, character.speed || 30);
  const spell = character.spells.find((s) => s.id === spellId);
  if (!spell) {
    return { ok: false, error: "Conjuro no encontrado en tu libro.", combat, character, events: [], combatEnded: false };
  }

  const isBonusSpell = /adicional|bonus/i.test(spell.castingTime || "");
  if (isBonusSpell && econ.bonusActionUsed) {
    return { ok: false, error: "Ya gastaste tu Acción Adicional (Bonus) este turno.", combat, character, events: [], combatEnded: false };
  }
  if (!isBonusSpell && econ.actionUsed) {
    return { ok: false, error: "Ya gastaste tu Acción este turno.", combat, character, events: [], combatEnded: false };
  }

  const nextCombat = structuredClone(combat);
  let nextChar = structuredClone(character);
  const player = getPlayerUnit(nextCombat)!;
  const map = nextCombat.battlemap;

  // Check & consume spell slot if leveled spell
  let castLevel = spell.level;
  if (spell.level > 0) {
    const asked = params.slotLevel && params.slotLevel >= spell.level ? String(params.slotLevel) : undefined;
    const slotKey = asked ?? lowestSlotAtLeast(nextChar, spell.level) ?? String(spell.level);
    const slot = nextChar.spellSlots[slotKey];
    castLevel = Number(slotKey);
    if (!slot || slot.current <= 0) {
      return {
        ok: false,
        error: asked
          ? `No te quedan espacios de conjuro de nivel ${asked}.`
          : `No te quedan espacios de conjuro de nivel ${spell.level} ni superior.`,
        combat,
        character,
        events: [],
        combatEnded: false,
      };
    }
    slot.current -= 1;
  }

  const meta = inferSpellTacticalMeta(spell);
  const spellRef = getSpellReference(spell);
  if (/^(escudo arcano|escudo|shield)$/i.test(spell.name.trim()) || /contra(?:conjuro|hechizo)|counterspell/i.test(spell.name)) {
    return {
      ok: false,
      error: `${spell.name} es una Reacción: se lanza sola cuando hace falta (actívala o desactívala en «Reacciones» del panel de combate).`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }
  if (/armadura de mago|mage armor/i.test(spell.name)) {
    // Self buff: 13 + DEX while unarmoured, for 8 hours (until the next long rest here)
    nextChar.activeEffects = [
      ...(nextChar.activeEffects || []).filter((e) => e.key !== "mage_armor"),
      { id: crypto.randomUUID(), key: "mage_armor", name: spell.name, acBase: 13 },
    ];
    nextChar.ac = calculateArmorClass(nextChar);
    player.ac = nextChar.ac;
    nextCombat.actionEconomy = isBonusSpell ? { ...econ, bonusActionUsed: true } : { ...econ, actionUsed: true };
    const events = [`🛡️ ${spell.name}: una fuerza invisible te envuelve. Tu CA pasa a ${nextChar.ac}.`];
    nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
    return { ok: true, combat: nextCombat, character: nextChar, events, combatEnded: false };
  }
  if (meta.narrativeOnly) {
    return {
      ok: false,
      error: `${spell.name} no hace daño en el tablero: descríbelo en el chat ("Lanzo ${spell.name}…") y el DM aplicará su efecto.`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }
  const spellAbility = nextChar.spellcastingAbility || (nextChar.abilities.int >= nextChar.abilities.wis && nextChar.abilities.int >= nextChar.abilities.cha ? "int" : nextChar.abilities.wis >= nextChar.abilities.cha ? "wis" : "cha");
  const spellMod = abilityModifier(nextChar.abilities[spellAbility]);
  const prof = proficiencyBonus(nextChar.level);
  const spellAttackBonus = spellMod + prof;
  const spellSaveDc = 8 + prof + spellMod;

  const px = player.x ?? 0;
  const py = player.y ?? 0;
  const distFt = tileDistanceFt({ x: px, y: py }, { x: targetX, y: targetY });
  const sight =
    map && meta.rangeFt > 0 && !meta.isHealing && (meta.shape === "single" || meta.shape === "sphere")
      ? evaluateLineOfSightAndCover(map, { x: px, y: py }, { x: targetX, y: targetY })
      : undefined;
  if (sight?.terrainBlocked) {
    return {
      ok: false,
      error: `No tienes línea de visión hacia ese punto: un muro o un edificio se interpone. Muévete para verlo.`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }
  if (meta.rangeFt > 0 && distFt > meta.rangeFt) {
    return {
      ok: false,
      error: `${spell.name} tiene un alcance de ${meta.rangeFt} pies (objetivo a ${distFt} pies).`,
      combat,
      character,
      events: [],
      combatEnded: false,
    };
  }

  nextCombat.actionEconomy = isBonusSpell
    ? { ...econ, bonusActionUsed: true }
    : { ...econ, actionUsed: true };

  const events: string[] = [];
  let rollResult: RollResult | undefined;
  let awaitingDamage = false;

  const diceFormula = effectiveSpellDice(spell, nextChar.level, castLevel);
  if (castLevel > spell.level) events.push(`⬆️ ${spell.name} con un espacio de nivel ${castLevel} (${diceFormula}).`);

  if (meta.isHealing) {
    const healRoll = rollFormula(
      `${diceFormula}${spellMod > 0 ? `+${spellMod}` : ""}`,
      clientRawRolls
    );
    const healAmt = Math.max(1, healRoll.total);
    const targetUnit =
      (targetId && nextCombat.combatants.find((c) => c.id === targetId && c.kind !== "enemy")) ||
      player;

    if (targetUnit.kind === "player") {
      nextChar = applyCharacterPatch(nextChar, { hpDelta: healAmt }).character;
      player.currentHp = nextChar.currentHp;
    } else {
      targetUnit.currentHp = Math.min(targetUnit.maxHp, targetUnit.currentHp + healAmt);
    }

    rollResult = {
      rollId: crypto.randomUUID(),
      label: `${spell.name} (Curación)`,
      diceFormula: healRoll.normalized,
      rawRolls: healRoll.rawRolls,
      chosenRoll: healRoll.rawRolls.reduce((a, b) => a + b, 0),
      modifier: healRoll.modifier,
      total: healAmt,
      critical: null,
      advantage: "normal",
      reason: `Conjuro de curación sobre ${targetUnit.name}`,
    };
    events.push(`✨ ${spell.name}: curas +${healAmt} PG a ${targetUnit.name} (${targetUnit.currentHp}/${targetUnit.maxHp}).`);
  } else if (meta.shape === "single") {
    const target =
      (targetId && nextCombat.combatants.find((c) => c.id === targetId && c.kind === "enemy" && c.currentHp > 0 && !c.surrendered)) ||
      nextCombat.combatants.find((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered && c.x === targetX && c.y === targetY);
    if (!target) {
      return {
        ok: false,
        error: `Selecciona un enemigo válido para lanzar ${spell.name}.`,
        combat,
        character,
        events: [],
        combatEnded: false,
      };
    }

    if (meta.autoHit) {
      // Magic Missile never misses: the thrown dice are the damage
      const dmg = rollFormula(diceFormula, clientRawRolls);
      const totalDmg = adjustDamageForTarget(target, Math.max(1, dmg.total), spellRef.damageType || "fuerza").damage;
      target.currentHp = Math.max(0, target.currentHp - totalDmg);
      target.morale = computeEnemyMorale(target);
      events.push(`✨ ${spell.name} → ${target.name}: impacta sin fallar, -${totalDmg} PG (${target.currentHp}/${target.maxHp}).`);
      if (target.currentHp === 0) events.push(`💀 ¡${target.name} cae derrotado por ${spell.name}!`);
      rollResult = {
        rollId: crypto.randomUUID(),
        label: `${spell.name} → ${target.name}`,
        diceFormula: dmg.normalized,
        rawRolls: dmg.rawRolls,
        chosenRoll: dmg.rawRolls.reduce((a, b) => a + b, 0),
        modifier: dmg.modifier,
        total: totalDmg,
        success: true,
        critical: null,
        advantage: "normal",
        damageRoll: { formula: dmg.normalized, total: totalDmg, damageType: "fuerza" },
        reason: "Impacto automático",
      };
    } else {
    // A restrained target (Web) is easier to hit
    const spellMode = typeof target.x === "number" && typeof target.y === "number"
      ? targetConditionMode(target, tileDistanceFt({ x: px, y: py }, { x: target.x, y: target.y }))
      : { advantage: target.conditions.includes("restrained"), disadvantage: false };
    const spellAdv = combineAdvantage(spellMode.advantage, spellMode.disadvantage);
    const d20 = rollD20(spellAdv, clientRawRolls);
    const total = d20.chosen + spellAttackBonus;
    const coverAc = map && typeof target.x === "number" && typeof target.y === "number"
      ? evaluateLineOfSightAndCover(map, { x: px, y: py }, { x: target.x, y: target.y }).acBonus
      : 0;
    const targetAc = target.ac + Math.max(target.cover ? 2 : 0, coverAc);
    const hit = d20.critical === "nat20" || (d20.critical !== "nat1" && total >= targetAc);
    let damageRoll: RollResult["damageRoll"] = undefined;

    if (hit && !params.serverRollsDamage) {
      const crit = d20.critical === "nat20";
      nextCombat.pendingDamage = {
        id: crypto.randomUUID(),
        source: "spell",
        sourceName: spell.name,
        targetId: target.id,
        targetName: target.name,
        dice: (crit ? doubleDice(diceFormula) : diceFormula).replace(/[+-]\d+$/, ""),
        modifier: Number((diceFormula.match(/([+-]\d+)$/) || [])[1]) || 0,
        damageType: spellRef.damageType || "mágico",
        critical: crit,
        attackTotal: total,
        targetAc,
      };
      awaitingDamage = true;
      events.push(
        `✨ ${spell.name} → ${target.name} (${total} vs CA ${targetAc}): ${crit ? "¡CRÍTICO! " : ""}¡impacta! Tira el daño.`
      );
    } else if (hit) {
      const expr = d20.critical === "nat20" ? doubleDice(diceFormula) : diceFormula;
      const dmg = rollFormula(expr);
      const totalDmg = adjustDamageForTarget(target, Math.max(1, dmg.total), spellRef.damageType).damage;
      target.currentHp = Math.max(0, target.currentHp - totalDmg);
      target.morale = computeEnemyMorale(target);
      damageRoll = {
        formula: dmg.normalized,
        total: totalDmg,
        damageType: "mágico",
      };
      events.push(
        `✨ ${spell.name} → ${target.name} (${total} vs CA ${targetAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}-${totalDmg} PG (${target.currentHp}/${target.maxHp}).`
      );
      if (target.currentHp === 0) {
        events.push(`💀 ¡${target.name} cae derrotado por ${spell.name}!`);
      }
    } else {
      events.push(`💨 ${spell.name} → ${target.name} (${total} vs CA ${targetAc}): el conjuro falla.`);
    }

    rollResult = {
      rollId: crypto.randomUUID(),
      label: `${spell.name} → ${target.name}`,
      diceFormula: `1d20${formatMod(spellAttackBonus)}`,
      rawRolls: d20.rawRolls,
      chosenRoll: d20.chosen,
      modifier: spellAttackBonus,
      total,
      dc: targetAc,
      success: hit,
      critical: d20.critical,
      advantage: spellAdv,
      damageRoll,
      reason: coverAc ? `Ataque de conjuro (${spell.school}) · cobertura +${coverAc}` : `Ataque de conjuro (${spell.school})`,
    };
    }
  } else {
    // AoE Spell (Sphere / Cone / Line) -> roll spell damage once, each enemy inside makes a Saving Throw!
    const affectedTiles = map
      ? getSpellAffectedTiles({
          shape: meta.shape,
          casterX: px,
          casterY: py,
          targetX,
          targetY,
          radiusFt: meta.radiusFt,
          lengthFt: meta.lengthFt,
          cols: map.cols,
          rows: map.rows,
        })
      : [];

    const tileSet = new Set(affectedTiles.map((t) => `${t.x},${t.y}`));
    const victims = nextCombat.combatants.filter(
      (c) =>
        c.kind === "enemy" &&
        c.currentHp > 0 &&
        typeof c.x === "number" &&
        typeof c.y === "number" &&
        tileSet.has(`${c.x},${c.y}`)
    );

    const controlled: string[] = [];
    if (meta.controlCondition) {
      // Control area (Grease, Web): each creature inside saves or suffers the condition, no damage
      const condName = meta.controlCondition === "prone" ? "derribado" : "apresado";
      rollResult = {
        rollId: crypto.randomUUID(),
        label: `${spell.name} (Área · CD ${spellSaveDc})`,
        diceFormula: "—",
        rawRolls: [],
        chosenRoll: 0,
        modifier: 0,
        total: victims.length,
        critical: null,
        advantage: "normal",
        reason: `Conjuro de control (${victims.length} objetivos, Salvación CD ${spellSaveDc})`,
      };
      if (victims.length === 0) events.push(`✨ Lanzas ${spell.name} sobre el área (ningún enemigo dentro).`);
      for (const v of victims) {
        const saveRoll = randomDie(20) + enemySaveBonus(v, meta.saveAbility || spellRef.save || "dex");
        const saved = saveRoll >= spellSaveDc;
        if (!saved && !v.conditions.includes(meta.controlCondition)) {
          v.conditions.push(meta.controlCondition);
          controlled.push(v.id);
        }
        events.push(
          `🕸️ ${spell.name} sobre ${v.name}: Salvación ${saveRoll} vs CD ${spellSaveDc} → ${saved ? "se libra" : `¡${condName}!`}`
        );
      }
    }
    const dmgRoll = meta.controlCondition ? null : rollFormula(diceFormula, clientRawRolls);
    const fullDmg = dmgRoll ? Math.max(1, dmgRoll.total) : 0;

    if (dmgRoll) {
    rollResult = {
      rollId: crypto.randomUUID(),
      label: `${spell.name} (Área · CD ${spellSaveDc})`,
      diceFormula: dmgRoll.normalized,
      rawRolls: dmgRoll.rawRolls,
      chosenRoll: fullDmg,
      modifier: dmgRoll.modifier,
      total: fullDmg,
      critical: null,
      advantage: "normal",
      reason: `Conjuro de área (${victims.length} objetivos afectados, Salvación CD ${spellSaveDc})`,
    };

    if (victims.length === 0) {
      events.push(`✨ Lanzas ${spell.name} sobre el área (ningún enemigo dentro de la zona).`);
    } else {
      // (damage per victim)
      for (const v of victims) {
        const saveRoll = randomDie(20) + enemySaveBonus(v, meta.saveAbility || spellRef.save || "dex");
        const saved = saveRoll >= spellSaveDc;
        const typed = adjustDamageForTarget(v, saved ? Math.max(1, Math.floor(fullDmg / 2)) : fullDmg, spellRef.damageType);
        const dealt = typed.damage;
        v.currentHp = Math.max(0, v.currentHp - dealt);
        v.morale = computeEnemyMorale(v);
        events.push(
          `🔥 ${spell.name} sobre ${v.name}: Salvación ${saveRoll} vs CD ${spellSaveDc} (${saved ? "mitad" : "falla"}) → -${dealt} PG${typed.note ? ` (${typed.note})` : ""} (${v.currentHp}/${v.maxHp}).`
        );
        if (v.currentHp === 0) {
          events.push(`💀 ¡${v.name} cae calcinado/derrotado!`);
        }
      }
    }

    }

    // BG3 Synergy: Paint fire/grease surfaces on affected walkable tiles!
    if (map && meta.surfaceCreated) {
      const existing = map.surfaces || [];
      for (const t of affectedTiles.slice(0, 12)) {
        const blocked =
          map.props.some((p) => p.blocksMovement && p.x === t.x && p.y === t.y) ||
          !terrainInfoAt(map, t.x, t.y).walkable;
        if (blocked) continue;
        const idx = existing.findIndex((s) => s.x === t.x && s.y === t.y);
        if (idx >= 0) existing[idx].type = meta.surfaceCreated;
        else existing.push({ id: crypto.randomUUID(), type: meta.surfaceCreated, x: t.x, y: t.y });
      }
      map.surfaces = existing;
    }
    if (spellRef.concentration) {
      nextChar = startConcentration(
        nextCombat,
        nextChar,
        { spellId: spell.id, spellName: spell.name, condition: meta.controlCondition, affectedIds: controlled },
        events
      );
    }
  }
  if (meta.shape !== "sphere" && meta.shape !== "cone" && meta.shape !== "line" && spellRef.concentration) {
    nextChar = startConcentration(nextCombat, nextChar, { spellId: spell.id, spellName: spell.name }, events);
  }

  const remaining = nextCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
  let combatEnded = false;
  let xpAwarded = 0;
  if (remaining.length === 0) {
    combatEnded = true;
    xpAwarded = combatXp(nextCombat);
    nextChar = applyCharacterPatch(nextChar, { xpDelta: xpAwarded }).character;
    nextCombat.active = false;
    nextCombat.phase = "ended";
    events.push(`🏆 ¡Victoria! Todos los enemigos han caído (+${xpAwarded} PX).`);
  }

  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
  return { ok: true, combat: nextCombat, character: nextChar, rollResult, events, combatEnded, xpAwarded, awaitingDamage };
}

/**
 * Quick Weapon Swap during combat (Free object interaction in 5e!).
 */
export function executeSwapWeapon(
  combat: CombatState,
  character: Character,
  weaponId: string
): CombatActionResult {
  const nextChar = structuredClone(character);
  const targetWeapon = nextChar.inventory.find((i) => i.id === weaponId && i.type === "weapon");
  if (!targetWeapon) {
    return { ok: false, error: "Arma no encontrada.", combat, character, events: [], combatEnded: false };
  }
  for (const item of nextChar.inventory) {
    if (item.type === "weapon") {
      item.equipped = item.id === weaponId;
    }
  }
  const nextCombat = structuredClone(combat);
  const events = [`⚔️ Desenvainas ${targetWeapon.name} (${getWeaponRangeInfo(targetWeapon).label}).`];
  nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...events].slice(-8);
  return { ok: true, combat: nextCombat, character: nextChar, events, combatEnded: false };
}
