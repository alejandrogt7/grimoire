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
  TerrainFeature,
} from "@/types/game";
import {
  ensureBattlemapAndPositions,
  evaluateLineOfSightAndCover,
  findGridPath,
  generateProceduralBattlemap,
  getWeaponRangeInfo,
  syncZoneFromGrid,
  TILE_SIZE_FT,
  tileDistanceFt,
} from "./battlemap";
import {
  abilityModifier,
  applyCharacterPatch,
  computeAutoAdvantage,
  formatMod,
  getPrimaryAttackAbility,
  getSkillBonus,
  proficiencyBonus,
  randomDie,
  rollD20,
  rollFormula,
} from "./rules";
import { resolveEnemyStatblockFromNpc } from "./simulation";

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
    /\b(ataco|atacar|apuñal|apunal|golpeo|golpear|clavo|clavar|disparo|disparar|lanzo|lanzar|conjuro|hechizo|empujo|empujar|derribo|derribar|vuelco|volcar|salto|saltar|corro|correr|esquivo|esquivar|destrabo|destrabar|huyo|huir|escapo|escapar|bebo|beber|uso|usar|corto|cortar|tiro|tirar|arrojo|arrojar|cargo|cargar|embisto|embestir|me escondo|esconderme|me muevo|moverme|me acerco|acercarme|atrapo|agarro|desarmo|desarmar|pateo|patear)\b/i;

  if (physicalVerbs.test(trimmed)) return "mechanical";

  const speechHints =
    /^["«“¡¿]|(\b(digo|grito|susurro|respondo|pregunto|insulto|provoco|hablo|exijo|río|rio|sonrío|sonrio|miro|observo|amenazo con la voz|le advierto)\b)/i;
  if (speechHints.test(trimmed) || trimmed.length <= 75) {
    return "dialogue";
  }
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

  const enemyUnits: Combatant[] = params.enemies.map((e) => {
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
      surprised: params.surprisedSide === "enemies" || undefined,
    };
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
    params.battlemapProps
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
    const effectiveAc = nextChar.ac + (player.cover ? 2 : 0);
    for (const enemyRef of pathRes.aooEnemies) {
      const enemy = nextCombat.combatants.find((c) => c.id === enemyRef.id);
      if (!enemy || enemy.reactionUsed) continue;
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
        if (player.raging) dmg = Math.max(1, Math.floor(dmg / 2));
        const patched = applyCharacterPatch(nextChar, { hpDelta: -dmg });
        nextChar = patched.character;
        player.currentHp = nextChar.currentHp;
        events.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): ¡te golpea por ${dmg} PG!`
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
  const propHere = map.props.find((p) => p.x === targetX && p.y === targetY && !p.blocksMovement);
  player.elevation = propHere?.elevation ?? 0;
  player.zone = syncZoneFromGrid(nextCombat, player);

  const nextFt = Math.max(0, econ.movementFtRemaining - pathRes.feetCost);
  nextCombat.actionEconomy = {
    ...econ,
    movementFtRemaining: nextFt,
    movementRemaining: nextFt >= TILE_SIZE_FT ? 1 : 0,
    movementUsed: nextFt < TILE_SIZE_FT,
  };

  events.push(
    `👣 Te desplazas ${pathRes.feetCost} pies (${pathRes.steps} casillas) hasta (${targetX + 1}, ${targetY + 1}) · Restante: ${nextFt} pies.`
  );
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

  const livingEnemies = combat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0);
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

  if (hasGrid) {
    gridDistFt = tileDistanceFt(
      { x: player.x!, y: player.y! },
      { x: targetOrig.x!, y: targetOrig.y! }
    );
    const maxAllowedFt = rangeInfo.isRanged || rangeInfo.isThrown ? rangeInfo.longFt : rangeInfo.meleeFt;
    if (gridDistFt > maxAllowedFt) {
      return {
        ok: false,
        error: `${targetOrig.name} está a ${gridDistFt} pies y tu ${weaponName} alcanza ${maxAllowedFt} pies (${rangeInfo.label}). Haz clic en el tablero 3D para acercarte.`,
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
        (c) => c.kind === "enemy" && c.currentHp > 0 && c.zone === player.zone && player.zone === "melee"
      );

  const usingRangedAttack = ranged || (rangeInfo.isThrown && gridDistFt > 5);
  const situationalAdv =
    player.hidden || params.reckless || target.conditions.includes("prone")
      ? "advantage"
      : (usingRangedAttack && meleeHostileAdjacent) || isLongRangeDisadv
        ? "disadvantage"
        : "normal";

  const advReason = player.hidden
    ? "Desde Oculto"
    : params.reckless
      ? "Ataque Temerario"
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

  let d20 = rollD20(autoAdv.mode);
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

  const total = d20.chosen + atkMod;
  const targetAc = target.ac + Math.max(target.cover ? 2 : 0, coverAcBonus);
  const hit =
    d20.critical === "nat20" || (d20.critical !== "nat1" && total >= targetAc);

  let damageRoll: RollResult["damageRoll"] = undefined;
  if (hit) {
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
    diceFormula: `1d20${formatMod(atkMod)}`,
    rawRolls: d20.rawRolls,
    chosenRoll: d20.chosen,
    modifier: atkMod,
    total,
    dc: targetAc,
    success: hit,
    critical: d20.critical,
    advantage: autoAdv.mode,
    advantageReasons: autoAdv.reasons.length ? autoAdv.reasons : undefined,
    luckyReroll: luckyReroll || undefined,
    damageRoll,
    reason: advReason,
  };

  // Check Victory!
  const remaining = workingCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0);
  let combatEnded = false;
  let xpAwarded = 0;
  if (remaining.length === 0) {
    combatEnded = true;
    xpAwarded = workingCombat.combatants.filter((c) => c.kind === "enemy").length * 75;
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
  };
}

/**
 * Deterministic 5e Tactical Actions / Bonus Actions (enforces exact Action or Bonus cost!)
 */
export function executePlayerCombatMove(params: {
  combat: CombatState;
  character: Character;
  move: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion";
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
    const d20 = rollD20("normal");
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
    (c) => c.kind === "enemy" && c.currentHp > 0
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

    if (actor.currentHp <= 0) {
      advancePointer();
      continue;
    }

    actor.reactionUsed = false;

    if (actor.kind === "player") {
      actor.dodging = false;
      actor.disengaged = false;
      actor.currentHp = nextChar.currentHp;
      actor.maxHp = nextChar.maxHp;
      actor.ac = nextChar.ac;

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
        .filter((c) => c.kind === "enemy" && c.currentHp > 0)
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
      if (player && player.currentHp > 0) {
        actor.morale = computeEnemyMorale(actor);
        const useGrid =
          Boolean(nextCombat.battlemap) &&
          typeof actor.x === "number" &&
          typeof actor.y === "number" &&
          typeof player.x === "number" &&
          typeof player.y === "number";

        if (actor.morale === "broken" && randomDie(10) <= 4) {
          if (useGrid) {
            const map = nextCombat.battlemap!;
            const awayX = actor.x! >= player.x! ? map.cols - 1 : 0;
            const awayY = actor.y! >= player.y! ? map.rows - 1 : 0;
            const fleePath = findGridPath({
              map,
              combatants: nextCombat.combatants,
              moverId: actor.id,
              startX: actor.x!,
              startY: actor.y!,
              targetX: awayX,
              targetY: awayY,
              maxSteps: 6,
              allowStopAdjacent: true,
            });
            if (fleePath.steps > 0) {
              const dest = fleePath.path[fleePath.path.length - 1];
              actor.x = dest.x;
              actor.y = dest.y;
            }
          }
          actor.zone = "far";
          turnEvents.push(`🏳️ ${actor.name} (moral quebrada) retrocede buscando huir o rendirse.`);
          advancePointer();
          continue;
        }

        let inAttackReach = false;
        let coverBonus = 0;

        if (useGrid) {
          let dist = tileDistanceFt({ x: actor.x!, y: actor.y! }, { x: player.x!, y: player.y! });
          if (dist > 5) {
            const chase = findGridPath({
              map: nextCombat.battlemap!,
              combatants: nextCombat.combatants,
              moverId: actor.id,
              startX: actor.x!,
              startY: actor.y!,
              targetX: player.x!,
              targetY: player.y!,
              maxSteps: 6,
              allowStopAdjacent: true,
            });
            if (chase.steps > 0) {
              const dest = chase.path[chase.path.length - 1];
              actor.x = dest.x;
              actor.y = dest.y;
              actor.zone = syncZoneFromGrid(nextCombat, actor);
              dist = tileDistanceFt({ x: actor.x, y: actor.y }, { x: player.x!, y: player.y! });
              turnEvents.push(`👣 ${actor.name} avanza ${chase.feetCost} pies (ahora a ${dist} pies de ti).`);
            }
          }
          actor.facing = Math.atan2(player.x! - actor.x!, player.y! - actor.y!);
          inAttackReach = dist <= 5;
          if (inAttackReach) {
            coverBonus = evaluateLineOfSightAndCover(
              nextCombat.battlemap!,
              { x: actor.x!, y: actor.y! },
              { x: player.x!, y: player.y! }
            ).acBonus;
          }
        } else {
          if (actor.zone !== player.zone) {
            actor.zone = stepZoneToward(actor.zone, player.zone);
            turnEvents.push(`👣 ${actor.name} avanza a zona ${zoneLabel(actor.zone)}.`);
          }
          inAttackReach = actor.zone === player.zone;
        }

        if (inAttackReach) {
          const effectiveAc = nextChar.ac + Math.max(player.cover ? 2 : 0, coverBonus);
          const d20 = rollD20(player.dodging ? "disadvantage" : "normal");
          const atkTotal = d20.chosen + (actor.attackBonus ?? 3);
          const hit =
            d20.critical === "nat20" ||
            (d20.critical !== "nat1" && atkTotal >= effectiveAc);

          if (hit) {
            const dice = actor.damageDice || "1d6+1";
            let dmg = Math.max(1, rollFormula(dice).total);
            if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice).total);
            if (player.raging) dmg = Math.max(1, Math.floor(dmg / 2));
            const patched = applyCharacterPatch(nextChar, { hpDelta: -dmg });
            nextChar = patched.character;
            player.currentHp = nextChar.currentHp;
            turnEvents.push(
              `⚔️ ${actor.name} ataca${player.dodging ? " (Desventaja)" : ""} (${atkTotal} vs CA ${effectiveAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}-${dmg} PG${player.raging ? " (mitad por Furia)" : ""} (${nextChar.currentHp}/${nextChar.maxHp}).`
            );
          } else {
            turnEvents.push(
              `🛡️ ${actor.name} ataca${player.dodging ? " (Desventaja)" : ""} (${atkTotal} vs CA ${effectiveAc}): falla contra tu defensa.`
            );
          }
        }
      }
      advancePointer();
    }

    const livingEnemies = nextCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0);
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
