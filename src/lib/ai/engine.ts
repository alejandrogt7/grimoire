import {
  addMessage,
  EMPTY_COMBAT,
  getBattlemapMemory,
  getCampaignBundle,
  getSettings,
  saveCampaignSnapshot,
  saveCharacter,
  updateCampaign,
  upsertCompanion,
  upsertNpc,
} from "@/lib/db";
import { buildLibraryContext, citeHit } from "@/lib/library";
import { appendCombatLog, buildCombatLoot, endConcentration, takeLoot } from "@/lib/combatExtras";
import { buildMapKey } from "@/lib/mapgen";
import {
  formatMod,
  randomDie,
  resolvePendingRoll,
} from "@/lib/rules";
import {
  advanceInitiativeToPlayerTurn,
  classifyCombatChatIntent,
  computeEnemyMorale,
  executePlayerCastSpell,
  executePlayerDamageRoll,
  executePlayerCombatMove,
  executePlayerGridMove,
  executePlayerMove,
  executePlayerShove,
  executePlayerWeaponAttack,
  executeSwapWeapon,
  normalizeEconomy,
} from "@/lib/combatEngine";
import {
  ensureBattlemapAndPositions,
  findNearestOpenTile,
  generateProceduralBattlemap,
  makeProp,
  syncZoneFromGrid,
} from "@/lib/battlemap";
import {
  AdvantageMode,
  AppSettings,
  BattlemapBiome,
  BattlemapPropType,
  BattlemapSurfaceType,
  CampaignBundle,
  Character,
  Combatant,
  CombatState,
  CombatZone,
  PendingRoll,
  RollResult,
} from "@/types/game";
import { callLLM, callLLMStream, extractJsonObject, LLMMessage } from "./providers";
import {
  detectHostileAttackIntent,
  parseRefereeLenient,
  REFEREE_JSON_SCHEMA,
  RefereeOutput,
} from "./refereeSchema";
import { buildNarratorSystemPrompt, buildRefereeSystemPrompt, parseSuggestedActions } from "./prompts";
import { buildWorldSnapshot } from "./worldSnapshot";
import { applyRefereeStateUpdate, discoverMentionedEntities } from "./stateUpdate";
import { detectSceneEnemies } from "./sceneEnemies";
import { buildEnemyStatBlock } from "../bestiary";
import {
  awaitSceneWork,
  formatDirectivesBlock,
  getPendingDirectives,
  queueSceneUpdate,
  runPostTurnFlow,
} from "./campaignFlow";
import { ensureScene } from "./sceneKeeper";

export { detectHostileAttackIntent };

export interface StreamCallbacks {
  onPhase?: (phase: string) => void;
  onToken?: (delta: string) => void;
  onRollResolved?: (roll: RollResult) => void;
  onStateChanges?: (changes: string[]) => void;
}

export interface TurnOutcome {
  status: "needs_roll" | "completed";
  pendingRoll?: PendingRoll;
  rollResult?: RollResult;
  bundle: CampaignBundle;
}

export async function syncCombatantsFromScene(
  campaignId: string,
  callbacks?: StreamCallbacks
): Promise<TurnOutcome> {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");
  if (!bundle.campaign.combatState.active) {
    throw new Error("No hay combate activo para sincronizar.");
  }

  saveCampaignSnapshot(campaignId, "Sincronizar combatientes");
  callbacks?.onPhase?.("Analizando la escena para sincronizar enemigos y aliados...");

  const settings = getSettings();
  const refereeConfig = settings.sameModelForBoth ? settings.narrator : settings.referee;
  const recentMsgs = bundle.messages
    .slice(-8)
    .map((m) => `${m.role === "user" ? "JUGADOR" : m.role === "system" ? "SISTEMA" : "DM"}: ${m.content}`)
    .join("\n\n");
  const presentNpcs = bundle.npcs
    .filter((n) => n.status === "alive")
    .map((n) => `- ${n.name} (${n.title}, PG ${n.statblock?.currentHp ?? 14}/${n.statblock?.maxHp ?? 14}, CA ${n.statblock?.ac ?? 12}, lugar: ${n.location})`)
    .join("\n");
  const existingNames = bundle.campaign.combatState.combatants
    .map((c) => `${c.name} (${c.kind}, PG ${c.currentHp}/${c.maxHp})`)
    .join(", ");

  const resp = await callLLM({
    config: refereeConfig,
    settings,
    jsonMode: true,
    messages: [
      {
        role: "system",
        content: `Eres el Árbitro mecánico de D&D 5e. Lee los últimos mensajes de la escena de combate y devuelve SOLO un JSON con TODOS los enemigos vivos actualmente presentes en la pelea y TODOS los PNJs aliados que estén presentes luchando junto al jugador (NO incluyas enemigos ya muertos ni al propio jugador).
Formato JSON exacto:
{
  "enemies": [{ "name": "Matón con maza", "maxHp": 16, "currentHp": 16, "ac": 12, "zone": "melee", "attackBonus": 3, "damageDice": "1d6+1" }],
  "allies": [{ "name": "Capitán Harlen", "maxHp": 28, "currentHp": 28, "ac": 15, "zone": "near", "attackBonus": 5, "damageDice": "1d8+3" }]
}`,
      },
      {
        role: "user",
        content: `UBICACIÓN ACTUAL: ${bundle.campaign.currentLocation}\nJUGADOR: ${bundle.character.name}\nYA REGISTRADOS EN ARENA: ${existingNames}\nPNJs CONOCIDOS:\n${presentNpcs || "(ninguno)"}\n\nHISTORIAL RECIENTE DE LA ESCENA:\n${recentMsgs}\n\nDevuelve el JSON con los enemigos vivos y aliados activos que deberían estar en el campo de batalla ahora mismo.`,
      },
    ],
  });

  const raw = extractJsonObject(resp.text) as {
    enemies?: Array<Record<string, unknown>>;
    allies?: Array<Record<string, unknown>>;
  } | null;

  const nextCombat = structuredClone(bundle.campaign.combatState);
  const addedEvents: string[] = [];

  const existingLower = new Set(nextCombat.combatants.map((c) => c.name.toLowerCase()));
  const playerNameLower = bundle.character.name.toLowerCase();

  const parseZone = (z: unknown): CombatZone =>
    z === "melee" || z === "near" || z === "far" ? z : "melee";

  for (const e of Array.isArray(raw?.enemies) ? raw!.enemies : []) {
    const name = typeof e?.name === "string" ? e.name.trim() : "";
    if (!name || existingLower.has(name.toLowerCase()) || name.toLowerCase() === playerNameLower) {
      continue;
    }
    const maxHp = typeof e.maxHp === "number" ? Math.max(1, Math.min(500, Math.round(e.maxHp))) : 16;
    const currentHp =
      typeof e.currentHp === "number" ? Math.max(1, Math.min(maxHp, Math.round(e.currentHp))) : maxHp;
    const ac = typeof e.ac === "number" ? Math.max(8, Math.min(25, Math.round(e.ac))) : 12;
    const unit = {
      id: crypto.randomUUID(),
      name,
      kind: "enemy" as const,
      initiative: randomDie(20) + 1,
      maxHp,
      currentHp,
      ac,
      zone: parseZone(e.zone),
      conditions: [],
      attackBonus: typeof e.attackBonus === "number" ? Math.round(e.attackBonus) : 3,
      damageDice: typeof e.damageDice === "string" ? e.damageDice : "1d6+1",
      morale: "steady" as "steady" | "shaken" | "broken",
    };
    (unit as Combatant).statBlock = buildEnemyStatBlock(unit);
    unit.morale = computeEnemyMorale(unit);
    nextCombat.combatants.push(unit);
    existingLower.add(name.toLowerCase());
    addedEvents.push(`⚔️ Enemigo sincronizado: ${name} (${currentHp}/${maxHp} PG, CA ${ac})`);
  }

  for (const a of Array.isArray(raw?.allies) ? raw!.allies : []) {
    const name = typeof a?.name === "string" ? a.name.trim() : "";
    if (!name || existingLower.has(name.toLowerCase()) || name.toLowerCase() === playerNameLower) {
      continue;
    }
    const maxHp = typeof a.maxHp === "number" ? Math.max(1, Math.min(500, Math.round(a.maxHp))) : 24;
    const currentHp =
      typeof a.currentHp === "number" ? Math.max(1, Math.min(maxHp, Math.round(a.currentHp))) : maxHp;
    const ac = typeof a.ac === "number" ? Math.max(8, Math.min(25, Math.round(a.ac))) : 14;
    nextCombat.combatants.push({
      id: crypto.randomUUID(),
      name,
      kind: "companion",
      initiative: randomDie(20) + 1,
      maxHp,
      currentHp,
      ac,
      zone: parseZone(a.zone || "near"),
      conditions: [],
      attackBonus: typeof a.attackBonus === "number" ? Math.round(a.attackBonus) : 4,
      damageDice: typeof a.damageDice === "string" ? a.damageDice : "1d8+2",
    });
    existingLower.add(name.toLowerCase());
    addedEvents.push(`🤝 Aliado sincronizado: ${name} (${currentHp}/${maxHp} PG, CA ${ac})`);
  }

  // Re-sort by Initiative DESC while keeping turnIndex cleanly on the Player!
  const priority = (k: string) => (k === "player" ? 2 : k === "companion" ? 1 : 0);
  nextCombat.combatants.sort(
    (a, b) => b.initiative - a.initiative || priority(b.kind) - priority(a.kind)
  );
  const playerIdx = nextCombat.combatants.findIndex((c) => c.kind === "player");
  if (playerIdx >= 0) {
    nextCombat.turnIndex = playerIdx;
    nextCombat.phase = "player_turn";
  }

  if (addedEvents.length === 0) {
    addedEvents.push("ℹ️ No se detectaron combatientes nuevos que añadir en la escena.");
  } else {
    nextCombat.recentEvents = [...(nextCombat.recentEvents || []), ...addedEvents].slice(-8);
  }

  const positioned = ensureBattlemapAndPositions(
    nextCombat,
    bundle.campaign.currentLocation
  );
  updateCampaign(campaignId, { combatState: positioned });
  callbacks?.onStateChanges?.(addedEvents);
  addMessage(campaignId, "system", addedEvents.join("\n"), {
    stateChanges: addedEvents,
  });

  return { status: "completed", bundle: getCampaignBundle(campaignId)! };
}

/**
 * A won (or ended) fight: the board clears, the spoils wait for the player to choose, and
 * concentration spells (a minute long) end with it.
 */
export function closeCombat(combat: CombatState, character: Character): { combatState: CombatState; character: Character } {
  const loot = buildCombatLoot(combat);
  const events: string[] = [];
  const nextChar = character.concentration ? endConcentration(undefined, character, "el combate termina", events) : character;
  return {
    combatState: loot ? { ...EMPTY_COMBAT, pendingLoot: loot } : EMPTY_COMBAT,
    character: nextChar,
  };
}

export async function runDeterministicCombatAction(params: {
  campaignId: string;
  action: {
    type:
      | "weapon_attack"
      | "shove"
      | "cast_spell"
      | "swap_weapon"
      | "move"
      | "grid_move"
      | "move_ability"
      | "toggle_cover"
      | "end_turn"
      | "end_manual"
      | "sync_combatants"
      | "reposition_token"
      | "set_token_asset"
      | "set_map_biome"
      | "set_map_floor"
      | "toggle_prop"
      | "toggle_surface"
      | "roll_damage"
      | "take_loot"
      | "set_reaction_pref"
      | "end_concentration";
    targetId?: string;
    /** take_loot: the entries to keep; takeGold picks up the coin too. Empty and no gold = leave it all. */
    lootIds?: string[];
    takeGold?: boolean;
    slotLevel?: number;
    reactionPrefs?: { shield?: boolean; counterspell?: boolean; opportunity?: boolean };
    combatantId?: string;
    spellId?: string;
    weaponId?: string;
    reckless?: boolean;
    zone?: CombatZone;
    x?: number;
    y?: number;
    biome?: BattlemapBiome;
    floorImageUrl?: string | null;
    tokenModelUrl?: string | null;
    tokenImageUrl?: string | null;
    propType?: BattlemapPropType | null;
    surfaceType?: BattlemapSurfaceType | null;
    clientRawRolls?: number[];
    move?: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion";
  };
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  if (params.action.type === "end_manual") {
    saveCampaignSnapshot(params.campaignId, "Antes de cerrar combate");
    updateCampaign(params.campaignId, { combatState: EMPTY_COMBAT, pendingRoll: null });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (params.action.type === "sync_combatants") {
    return syncCombatantsFromScene(params.campaignId, params.callbacks);
  }

  // Reaction toggles live on the sheet: they can change in or out of a fight
  if (params.action.type === "set_reaction_pref" && params.action.reactionPrefs) {
    saveCharacter({
      ...bundle.character,
      reactionPrefs: { ...(bundle.character.reactionPrefs || {}), ...params.action.reactionPrefs },
    });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (params.action.type === "end_concentration") {
    const combat = structuredClone(bundle.campaign.combatState);
    const events: string[] = [];
    const nextChar = endConcentration(combat, bundle.character, "la sueltas a voluntad", events);
    saveCharacter(nextChar);
    appendCombatLog(combat, events);
    updateCampaign(params.campaignId, { combatState: combat });
    if (events.length) addMessage(params.campaignId, "system", events.join(" · "), { stateChanges: events });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  // Spoils of the last fight: keep what was picked, the rest stays behind
  if (params.action.type === "take_loot") {
    const loot = bundle.campaign.combatState.pendingLoot;
    if (!loot) throw new Error("No hay botín pendiente.");
    const { character, taken } = takeLoot(bundle.character, loot, params.action.lootIds || [], Boolean(params.action.takeGold));
    saveCharacter(character);
    const nextCombat = structuredClone(bundle.campaign.combatState);
    delete nextCombat.pendingLoot;
    updateCampaign(params.campaignId, { combatState: nextCombat });
    const text = taken.length ? `🎒 Botín recogido: ${taken.join(", ")}.` : "🎒 Dejas el botín donde está.";
    addMessage(params.campaignId, "system", text, { stateChanges: taken.length ? taken.map((t) => `Objeto obtenido: ${t}`) : [text] });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (!bundle.campaign.combatState.active) {
    throw new Error("No hay ningún combate activo.");
  }

  // A hit still waiting for its damage dice is settled (server roll) before anything else happens
  if (bundle.campaign.combatState.pendingDamage && params.action.type !== "roll_damage") {
    const settled = executePlayerDamageRoll({
      combat: bundle.campaign.combatState,
      character: bundle.character,
    });
    if (settled.ok) {
      bundle.campaign.combatState = settled.combat;
      bundle.character = settled.character;
      saveCharacter(settled.character);
      appendCombatLog(settled.combat, settled.events);
      if (settled.combatEnded) {
        const closed = closeCombat(settled.combat, settled.character);
        saveCharacter(closed.character);
        updateCampaign(params.campaignId, { combatState: closed.combatState });
      } else {
        updateCampaign(params.campaignId, { combatState: settled.combat });
      }
      if (settled.events.length) {
        addMessage(params.campaignId, "system", settled.events.join(" · "), {
          rollResult: settled.rollResult,
          stateChanges: settled.events,
        });
      }
      if (settled.combatEnded) {
        return { status: "completed", rollResult: settled.rollResult, bundle: getCampaignBundle(params.campaignId)! };
      }
    }
  }

  // Tabletop customization actions (no turn cost, instant!)
  if (params.action.type === "set_map_biome" && params.action.biome) {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    // Same place, same described features and area: only the look of the ground changes
    const previousMap = nextCombat.battlemap;
    const freshMap = generateProceduralBattlemap(
      bundle.campaign.currentLocation,
      params.action.biome,
      undefined,
      {
        features: previousMap?.features,
        area: previousMap?.areaName,
        size: previousMap?.mapSize,
        combatantCount: nextCombat.combatants.length,
        memory: getBattlemapMemory(
          params.campaignId,
          buildMapKey(bundle.campaign.currentLocation, params.action.biome, previousMap?.areaName)
        ),
      }
    );
    freshMap.floorImageUrl = nextCombat.battlemap?.floorImageUrl;
    nextCombat.battlemap = freshMap;
    for (const c of nextCombat.combatants) {
      const pos = findNearestOpenTile(
        freshMap,
        nextCombat.combatants,
        c.x ?? 5,
        c.y ?? 5,
        c.id
      );
      c.x = pos.x;
      c.y = pos.y;
    }
    updateCampaign(params.campaignId, { combatState: nextCombat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (params.action.type === "set_map_floor") {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    if (nextCombat.battlemap) {
      nextCombat.battlemap.floorImageUrl = params.action.floorImageUrl || undefined;
    }
    updateCampaign(params.campaignId, { combatState: nextCombat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (params.action.type === "set_token_asset" && params.action.combatantId) {
    const nextCombat = structuredClone(bundle.campaign.combatState);
    const unit = nextCombat.combatants.find((c) => c.id === params.action.combatantId);
    if (unit) {
      if (params.action.tokenModelUrl !== undefined) {
        unit.tokenModelUrl = params.action.tokenModelUrl || undefined;
      }
      if (params.action.tokenImageUrl !== undefined) {
        unit.tokenImageUrl = params.action.tokenImageUrl || undefined;
      }
      if (unit.kind === "player") {
        const nextChar = structuredClone(bundle.character);
        if (params.action.tokenModelUrl !== undefined) {
          nextChar.tokenModelUrl = params.action.tokenModelUrl || undefined;
        }
        if (params.action.tokenImageUrl !== undefined) {
          nextChar.tokenImageUrl = params.action.tokenImageUrl || undefined;
        }
        saveCharacter(nextChar);
      } else {
        const matchedNpc = bundle.npcs.find(
          (n) =>
            n.name.toLowerCase() === unit.name.toLowerCase() ||
            unit.name.toLowerCase().includes(n.name.toLowerCase())
        );
        if (matchedNpc) {
          upsertNpc(params.campaignId, {
            name: matchedNpc.name,
            statblock: {
              ...matchedNpc.statblock,
              tokenModelUrl:
                params.action.tokenModelUrl !== undefined
                  ? params.action.tokenModelUrl || undefined
                  : matchedNpc.statblock.tokenModelUrl,
              tokenImageUrl:
                params.action.tokenImageUrl !== undefined
                  ? params.action.tokenImageUrl || undefined
                  : matchedNpc.statblock.tokenImageUrl,
            },
          });
        }
      }
      updateCampaign(params.campaignId, { combatState: nextCombat });
    }
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  if (
    params.action.type === "reposition_token" &&
    params.action.combatantId &&
    typeof params.action.x === "number" &&
    typeof params.action.y === "number"
  ) {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    const unit = nextCombat.combatants.find((c) => c.id === params.action.combatantId);
    if (unit && nextCombat.battlemap) {
      const pos = findNearestOpenTile(
        nextCombat.battlemap,
        nextCombat.combatants,
        params.action.x,
        params.action.y,
        unit.id
      );
      unit.x = pos.x;
      unit.y = pos.y;
      unit.zone = syncZoneFromGrid(nextCombat, unit);
      updateCampaign(params.campaignId, { combatState: nextCombat });
    }
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  // Save full atomic snapshot BEFORE mutating combat/character/NPC state!
  saveCampaignSnapshot(params.campaignId, `Combate: ${params.action.type}`);

  if (params.action.type === "end_turn") {
    return advanceCombatTurnsWithNarration({
      campaignId: params.campaignId,
      fromEndPlayerTurn: true,
      callbacks: params.callbacks,
    });
  }

  if (params.action.type === "toggle_cover") {
    const nextCombat = structuredClone(bundle.campaign.combatState);
    const p = nextCombat.combatants.find((c) => c.kind === "player");
    if (p) p.cover = !p.cover;
    updateCampaign(params.campaignId, { combatState: nextCombat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  // Live 2D Tabletop Editor: Toggle Prop on Grid (instant, no turn cost)
  if (
    params.action.type === "toggle_prop" &&
    typeof params.action.x === "number" &&
    typeof params.action.y === "number"
  ) {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    const map = nextCombat.battlemap!;
    const gx = Math.round(params.action.x);
    const gy = Math.round(params.action.y);
    const existingIdx = map.props.findIndex((p) => p.x === gx && p.y === gy);
    if (!params.action.propType) {
      if (existingIdx >= 0) map.props.splice(existingIdx, 1);
    } else if (existingIdx >= 0 && map.props[existingIdx].type === params.action.propType) {
      map.props.splice(existingIdx, 1);
    } else {
      if (existingIdx >= 0) map.props.splice(existingIdx, 1);
      map.props.push(makeProp(params.action.propType, gx, gy, { id: crypto.randomUUID() }));
    }
    updateCampaign(params.campaignId, { combatState: nextCombat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  // Live 2D Tabletop Editor: Toggle BG3 Surface on Grid (instant, no turn cost)
  if (
    params.action.type === "toggle_surface" &&
    typeof params.action.x === "number" &&
    typeof params.action.y === "number"
  ) {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    const map = nextCombat.battlemap!;
    const surfaces = map.surfaces || [];
    const gx = Math.round(params.action.x);
    const gy = Math.round(params.action.y);
    const idx = surfaces.findIndex((s) => s.x === gx && s.y === gy);
    if (!params.action.surfaceType) {
      if (idx >= 0) surfaces.splice(idx, 1);
    } else if (idx >= 0 && surfaces[idx].type === params.action.surfaceType) {
      surfaces.splice(idx, 1);
    } else {
      if (idx >= 0) surfaces[idx].type = params.action.surfaceType;
      else surfaces.push({ id: crypto.randomUUID(), type: params.action.surfaceType, x: gx, y: gy });
    }
    map.surfaces = surfaces;
    updateCampaign(params.campaignId, { combatState: nextCombat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  // Instant Free Weapon Swap (no LLM turn needed!)
  if (params.action.type === "swap_weapon" && params.action.weaponId) {
    const swapRes = executeSwapWeapon(
      bundle.campaign.combatState,
      bundle.character,
      params.action.weaponId
    );
    if (!swapRes.ok) throw new Error(swapRes.error || "No se pudo cambiar el arma.");
    saveCharacter(swapRes.character);
    updateCampaign(params.campaignId, { combatState: swapRes.combat });
    return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
  }

  let res: ReturnType<typeof executePlayerMove>;
  if (
    params.action.type === "grid_move" &&
    typeof params.action.x === "number" &&
    typeof params.action.y === "number"
  ) {
    res = executePlayerGridMove({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      targetX: params.action.x,
      targetY: params.action.y,
      locationName: bundle.campaign.currentLocation,
    });
  } else if (params.action.type === "move" && params.action.zone) {
    res = executePlayerMove(
      bundle.campaign.combatState,
      bundle.character,
      params.action.zone
    );
  } else if (params.action.type === "weapon_attack") {
    res = executePlayerWeaponAttack({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      targetId: params.action.targetId,
      reckless: params.action.reckless,
      clientRawRolls: params.action.clientRawRolls,
    });
  } else if (params.action.type === "roll_damage") {
    res = executePlayerDamageRoll({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      clientRawRolls: params.action.clientRawRolls,
    });
  } else if (params.action.type === "shove" && params.action.targetId) {
    res = executePlayerShove({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      targetId: params.action.targetId,
      clientRawRolls: params.action.clientRawRolls,
    });
  } else if (
    params.action.type === "cast_spell" &&
    params.action.spellId &&
    typeof params.action.x === "number" &&
    typeof params.action.y === "number"
  ) {
    res = executePlayerCastSpell({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      spellId: params.action.spellId,
      targetX: params.action.x,
      targetY: params.action.y,
      targetId: params.action.targetId,
      clientRawRolls: params.action.clientRawRolls,
      slotLevel: params.action.slotLevel,
    });
  } else if (params.action.type === "move_ability" && params.action.move) {
    res = executePlayerCombatMove({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      move: params.action.move,
      clientRawRolls: params.action.clientRawRolls,
    });
  } else {
    throw new Error("Acción de combate no reconocida.");
  }

  if (!res.ok) {
    throw new Error(res.error || "No puedes realizar esa acción ahora.");
  }

  // Emit 3D roll immediately before narration!
  if (res.rollResult) {
    params.callbacks?.onRollResolved?.(res.rollResult);
  }
  if (res.events.length) {
    params.callbacks?.onStateChanges?.(res.events);
  }

  appendCombatLog(res.combat, res.events);
  if (res.combatEnded) {
    const closed = closeCombat(res.combat, res.character);
    res.character = closed.character;
    updateCampaign(params.campaignId, { combatState: closed.combatState, pendingRoll: null });
  } else {
    updateCampaign(params.campaignId, { combatState: res.combat, pendingRoll: null });
  }
  saveCharacter(res.character);

  // Sync enemy HP/death back to NPC codex
  for (const unit of res.combat.combatants) {
    if (unit.kind === "enemy") {
      const matchedNpc = bundle.npcs.find(
        (n) =>
          n.name.toLowerCase() === unit.name.toLowerCase() ||
          unit.name.toLowerCase().includes(n.name.toLowerCase())
      );
      if (matchedNpc && matchedNpc.statblock.currentHp !== unit.currentHp) {
        upsertNpc(params.campaignId, {
          name: matchedNpc.name,
          status: unit.currentHp <= 0 ? "dead" : "alive",
          statblock: { currentHp: unit.currentHp },
          addMemory:
            unit.currentHp <= 0
              ? {
                  summary: `Abatido en combate por ${res.character.name}.`,
                  impact: "negative",
                  date: bundle.campaign.inWorldTime,
                }
              : undefined,
        });
      }
    }
  }

  // The attack hit and now waits for the damage dice: no narration yet, the client opens the damage tray
  if (res.awaitingDamage) {
    addMessage(params.campaignId, "system", res.events.join(" · "), {
      rollResult: res.rollResult,
      stateChanges: res.events,
    });
    return {
      status: "completed",
      rollResult: res.rollResult,
      bundle: getCampaignBundle(params.campaignId)!,
    };
  }

  // For lightweight tactical toggles (move, dodge, disengage, dash, potion) without weapon attack, log cleanly in chronicle without burning LLM latency!
  const narrated =
    params.action.type === "weapon_attack" ||
    (params.action.type === "roll_damage" && bundle.campaign.combatState.pendingDamage?.source === "weapon");
  if (!narrated && !res.combatEnded) {
    addMessage(params.campaignId, "system", res.events.join(" · "), {
      rollResult: res.rollResult,
      stateChanges: res.events,
    });
    return {
      status: "completed",
      rollResult: res.rollResult,
      bundle: getCampaignBundle(params.campaignId)!,
    };
  }

  // For weapon attacks (or Victory!), stream a crisp, punchy 1-paragraph cinematic narration directly (NO slow Referee call!)
  params.callbacks?.onPhase?.("El Master narra el impacto...");
  const latestBundle = getCampaignBundle(params.campaignId)!;
  const settings = getSettings();
  const snapshot = buildWorldSnapshot(latestBundle);

  const messages: LLMMessage[] = [
    {
      role: "system",
      content: `${buildNarratorSystemPrompt(
        latestBundle,
        "concise",
        settings.uiLanguage || "es"
      )}\n\n${snapshot}\n\n=== EVENTO DE COMBATE RESUELTO (OBLIGATORIO RESPETAR AL PIE DE LA LETRA — SOLO 1 PÁRRAFO CORTO Y CINEMATOGRÁFICO, SIN CONTRAATAQUES ENEMIGOS) ===\n${res.events.join("\n")}`,
    },
    {
      role: "user",
      content: res.combatEnded
        ? "Narra el golpe final y el desenlace inmediato tras ganar el combate."
        : "Narra brevemente este golpe del jugador (sin resolver todavía el contraataque enemigo, que ocurrirá en su turno).",
    },
  ];

  const resp = params.callbacks?.onToken
    ? await callLLMStream(
        { config: settings.narrator, settings, messages, jsonMode: false },
        params.callbacks.onToken
      )
    : await callLLM({
        config: settings.narrator,
        settings,
        messages,
        jsonMode: false,
      });

  const { narrative, suggestedActions } = parseSuggestedActions(resp.text);
  addMessage(params.campaignId, "assistant", narrative, {
    rollResult: res.rollResult,
    stateChanges: res.events,
    suggestedActions: suggestedActions.length ? suggestedActions : undefined,
    modelUsed: `${resp.provider}:${resp.model}`,
  });

  return {
    status: "completed",
    rollResult: res.rollResult,
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

export async function advanceCombatTurnsWithNarration(params: {
  campaignId: string;
  fromEndPlayerTurn: boolean;
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");
  if (!bundle.campaign.combatState.active) {
    return { status: "completed", bundle };
  }

  params.callbacks?.onPhase?.("Resolviendo turnos por orden de iniciativa...");

  const result = advanceInitiativeToPlayerTurn({
    combat: bundle.campaign.combatState,
    character: bundle.character,
    fromEndPlayerTurn: params.fromEndPlayerTurn,
  });

  appendCombatLog(result.combat, result.turnEvents);
  if (result.combatEnded) {
    const closed = closeCombat(result.combat, result.character);
    result.character = closed.character;
    updateCampaign(params.campaignId, { combatState: closed.combatState });
  } else {
    updateCampaign(params.campaignId, { combatState: result.combat });
  }
  saveCharacter(result.character);

  // Companions hit by enemies keep their wounds after the fight
  for (const unit of result.combat.combatants) {
    if (unit.kind !== "companion") continue;
    const companion = bundle.companions.find((c) => c.name.toLowerCase() === unit.name.toLowerCase());
    if (companion && companion.currentHp !== unit.currentHp) {
      upsertCompanion(params.campaignId, { ...companion, currentHp: Math.max(0, unit.currentHp) });
    }
  }

  // Sync any enemy deaths caused by companions back to NPCs table
  for (const unit of result.combat.combatants) {
    if (unit.kind === "enemy" && unit.currentHp <= 0) {
      const matchedNpc = bundle.npcs.find(
        (n) =>
          n.status === "alive" &&
          (n.name.toLowerCase() === unit.name.toLowerCase() ||
            unit.name.toLowerCase().includes(n.name.toLowerCase()))
      );
      if (matchedNpc) {
        upsertNpc(params.campaignId, {
          name: matchedNpc.name,
          status: "dead",
          statblock: { currentHp: 0 },
        });
      }
    }
  }

  if (result.turnEvents.length > 0) {
    params.callbacks?.onStateChanges?.(result.turnEvents);
  }

  const latestBundle = getCampaignBundle(params.campaignId)!;
  if (result.turnEvents.length === 0) {
    return { status: "completed", bundle: latestBundle };
  }

  params.callbacks?.onPhase?.("El Master narra la réplica del combate...");
  const settings = getSettings();
  const snapshot = buildWorldSnapshot(latestBundle);

  const messages: LLMMessage[] = [
    {
      role: "system",
      content: `${buildNarratorSystemPrompt(
        latestBundle,
        "concise",
        settings.uiLanguage || "es"
      )}\n\n${snapshot}\n\n=== TURNOS DE INICIATIVA RESUELTOS (OBLIGATORIO NARRAR FIELMENTE EN 1-2 PÁRRAFOS TENSOS) ===\n${result.turnEvents.join("\n")}`,
    },
    {
      role: "user",
      content:
        "Narra brevemente y con impacto cinematográfico los movimientos y ataques de los enemigos/compañeros que acaban de ocurrir, y devuelve el control al jugador para su nuevo turno.",
    },
  ];

  const resp = params.callbacks?.onToken
    ? await callLLMStream(
        { config: settings.narrator, settings, messages, jsonMode: false },
        params.callbacks.onToken
      )
    : await callLLM({
        config: settings.narrator,
        settings,
        messages,
        jsonMode: false,
      });

  const { narrative, suggestedActions } = parseSuggestedActions(resp.text);
  addMessage(params.campaignId, "assistant", narrative, {
    stateChanges: result.turnEvents,
    suggestedActions: suggestedActions.length ? suggestedActions : undefined,
    modelUsed: `${resp.provider}:${resp.model}`,
  });

  return {
    status: "completed",
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

export async function processOocMessage(params: {
  campaignId: string;
  question: string;
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  // The answer must see the scene the last narration left, so wait for (or build) it first.
  await awaitSceneWork(params.campaignId);
  await ensureScene(params.campaignId);
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  const settings = getSettings();
  // Player view: no secrets, no hidden plots, no names the hero has not learnt.
  const snapshot = buildWorldSnapshot(bundle, params.question, { audience: "player" });
  const recentStory = bundle.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .filter((m) => !m.content.trim().startsWith("/ooc"))
    .slice(-6)
    .map((m) => `${m.role === "user" ? "JUGADOR" : "MASTER"}: ${m.content.length > 1500 ? `…${m.content.slice(-1500)}` : m.content}`)
    .join("\n\n");
  const earlierOoc = bundle.messages
    .filter((m) => (m.role === "user" && m.content.trim().startsWith("/ooc")) || m.content.startsWith("**[OOC Master]**"))
    .slice(-6)
    .map((m) => (m.role === "user" ? `P: ${m.content.replace(/^\/ooc\s*/, "")}` : `R: ${m.content.replace("**[OOC Master]** ", "")}`))
    .join("\n");
  // Out-of-character questions are often about rules or lore: give the DM both shelves
  const oocRules = buildLibraryContext({ query: params.question, kind: "rules", budget: 2600, limit: 4 });
  const oocLore = buildLibraryContext({ query: params.question, kind: "lore", budget: 1600, limit: 2 });
  const oocLibrary = [oocRules.text, oocLore.text].filter(Boolean).join("\n\n");
  params.callbacks?.onPhase?.("El Master responde fuera de personaje (OOC)...");

  addMessage(params.campaignId, "user", `/ooc ${params.question}`);

  const messages: LLMMessage[] = [
    {
      role: "system",
      content: `Eres el Dungeon Master respondiendo FUERA DE PERSONAJE (OOC) a una pregunta del jugador. Responde en ${settings.uiLanguage === "en" ? "inglés" : "español"}, claro y breve (1 a 4 frases; lista solo si preguntan por varias cosas).
CÓMO RESPONDER:
- Responde desde lo que el personaje percibe o sabe AHORA: manda la "ESCENA ACTUAL" y la narración reciente. Lo que no está en la escena no está aquí.
- Si pregunta quién hay cerca: nombra a TODOS los de "Presentes ahora", descritos como los vería su personaje (oficio, aspecto, actitud). Usa un nombre propio SOLO si aparece en "PERSONAS QUE CONOCES". Nunca enumeres gente de otras partes de la ciudad.
- Si pregunta por algo que la escena no fija (¿hay un guardia cerca?, ¿hay nobles?, ¿hay una salida trasera?), decide como un buen Master lo verosímil en ese sitio y a esa hora (una taberna de los muelles de noche no está llena de nobles; por una calle principal patrulla la guardia), dilo concreto y mantenlo: desde ahora queda establecido.
- No contradigas la narración ni tus aclaraciones anteriores.
- Si es una duda de reglas, contesta con las reglas de D&D 5e (usa los fragmentos del manual si vienen).
- No avances la escena, no tires dados, no hagas actuar a nadie y no decidas por el personaje.
- NUNCA reveles secretos (verdades ocultas, intenciones, nombres que el personaje no sabe, tramas no descubiertas). Si te lo piden, di que eso se descubre jugando.`,
    },
    {
      role: "user",
      content: `${snapshot}${recentStory ? `\n\n=== NARRACIÓN RECIENTE ===\n${recentStory}` : ""}${earlierOoc ? `\n\n=== ACLARACIONES OOC ANTERIORES (no las contradigas) ===\n${earlierOoc}` : ""}${oocLibrary ? `\n\n${oocLibrary}` : ""}\n\n=== PREGUNTA DEL JUGADOR (fuera de personaje) ===\n${params.question}`,
    },
  ];

  const resp = params.callbacks?.onToken
    ? await callLLMStream(
        { config: settings.narrator, settings, messages, jsonMode: false },
        params.callbacks.onToken
      )
    : await callLLM({ config: settings.narrator, settings, messages, jsonMode: false });

  const oocSources = [...oocRules.hits, ...oocLore.hits].map(citeHit);
  const answer = addMessage(params.campaignId, "system", `**[OOC Master]** ${resp.text}`, {
    modelUsed: `${resp.provider}:${resp.model}`,
    sources: oocSources.length ? oocSources : undefined,
  });
  // Whatever the DM just settled ("two guards at the door") becomes part of the scene.
  queueSceneUpdate(
    params.campaignId,
    `PREGUNTA DEL JUGADOR (fuera de personaje): ${params.question}\nRESPUESTA DEL MASTER: ${resp.text}`,
    answer.id
  );

  return {
    status: "completed",
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

const REFEREE_FALLBACK_WARNING =
  "⚠️ El Árbitro no devolvió un JSON válido: se narra sin cambios mecánicos (puedes Deshacer y repetir la acción).";

/**
 * Runs the JSON Referee. Fatal provider errors (missing key, server down, HTTP errors) are thrown so the
 * player sees them; malformed or empty JSON degrades to narration-only with a visible warning instead of
 * silently desynchronising the world state.
 */
/**
 * A combat that starts without its enemies (small models forget "spawnEnemies") gets them from the
 * scene before anything is applied, instead of a generic "Enemigo" glued to the player.
 */
async function fillMissingEnemies(
  bundle: CampaignBundle,
  update: RefereeOutput["stateUpdate"] | undefined,
  actionText: string,
  callbacks?: StreamCallbacks
) {
  if (!update || update.combatAction !== "start" || bundle.campaign.combatState.active) return;
  if (update.spawnEnemies && update.spawnEnemies.length > 0) return;
  callbacks?.onPhase?.("Reuniendo a los enemigos de la escena...");
  const found = await detectSceneEnemies({ bundle, settings: getSettings(), actionText });
  if (found.length) {
    update.spawnEnemies = found.map((f) => ({
      name: f.name,
      maxHp: f.maxHp,
      ac: f.ac,
      zone: f.zone,
      attackBonus: f.attackBonus,
      damageDice: f.damageDice,
      notes: f.notes,
      count: f.count,
      near: f.near,
    }));
  }
}

async function runRefereeStage(params: {
  config: AppSettings["referee"];
  settings: AppSettings;
  hasRollResult: boolean;
  userContent: string;
}): Promise<{ data: RefereeOutput | null; warning?: string }> {
  const messages: LLMMessage[] = [
    { role: "system", content: buildRefereeSystemPrompt(params.hasRollResult) },
    { role: "user", content: params.userContent },
  ];
  try {
    const resp = await callLLM({
      config: params.config,
      settings: params.settings,
      messages,
      jsonMode: true,
      jsonSchema: REFEREE_JSON_SCHEMA,
    });
    const parsed = parseRefereeLenient(resp.text);
    if (!parsed) {
      console.warn("[Grimoire] Referee returned unparseable JSON:", resp.text.slice(0, 400));
      return { data: null, warning: REFEREE_FALLBACK_WARNING };
    }
    return { data: parsed };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("API key") ||
      msg.includes("conectar") ||
      msg.includes("Error Gemini") ||
      msg.includes("Error del proveedor") ||
      msg.includes("LM Studio") ||
      msg.includes("Error de red")
    ) {
      throw err;
    }
    console.warn("[Grimoire] Referee failed:", msg);
    return { data: null, warning: REFEREE_FALLBACK_WARNING };
  }
}

export async function processPlayerAction(params: {
  campaignId: string;
  actionText: string;
  skipRollCheck?: boolean;
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  // Let the previous turn's scene update land so this turn starts from the right place and people.
  await awaitSceneWork(params.campaignId);
  await ensureScene(params.campaignId);
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  const settings = getSettings();
  const refereeConfig = settings.sameModelForBoth
    ? settings.narrator
    : settings.referee;

  // STRICT COMBAT 2.0 CHAT GUARD:
  // During active combat, distinguish FREE dialogue/roleplay vs Mechanical Actions (which require available Action!).
  // Exception: if the player is downed at 0 HP, ALWAYS route through the Referee so calls for help/guards/mercy can actually spawn allies, heal, or resolve capture!
  if (bundle.campaign.combatState.active && bundle.character.currentHp > 0) {
    const intent = classifyCombatChatIntent(params.actionText);
    const econ = normalizeEconomy(bundle.campaign.combatState.actionEconomy);

    if (intent === "dialogue") {
      // FREE ACTION: Roleplay / Shout / Taunt in combat without spending Action or calling Referee!
      saveCampaignSnapshot(params.campaignId, "Diálogo en combate");
      addMessage(params.campaignId, "user", params.actionText);
      params.callbacks?.onPhase?.("Los combatientes reaccionan a tus palabras (Acción gratuita)...");
      const refreshedDialogue = getCampaignBundle(params.campaignId)!;
      const snapshot = buildWorldSnapshot(refreshedDialogue, params.actionText);
      const messages: LLMMessage[] = [
        {
          role: "system",
          content: `${buildNarratorSystemPrompt(
            refreshedDialogue,
            "concise",
            settings.uiLanguage || "es"
          )}\n\n${snapshot}\n\n=== DIÁLOGO GRATUITO EN COMBATE ===\nEl jugador solo está hablando/provocando/observando durante su turno (acción gratuita). Responde en 2-3 frases breves con la reacción o respuesta verbal de los PNJs SIN mover turnos ni aplicar daño.`,
        },
        { role: "user", content: params.actionText },
      ];
      const resp = params.callbacks?.onToken
        ? await callLLMStream(
            { config: settings.narrator, settings, messages, jsonMode: false },
            params.callbacks.onToken
          )
        : await callLLM({ config: settings.narrator, settings, messages, jsonMode: false });
      const { narrative } = parseSuggestedActions(resp.text);
      addMessage(params.campaignId, "assistant", narrative, {
        stateChanges: ["💬 Diálogo en combate (Gratis · tu economía de acción sigue intacta)"],
        modelUsed: `${resp.provider}:${resp.model}`,
      });
      return { status: "completed", bundle: getCampaignBundle(params.campaignId)! };
    }

    if (econ.actionUsed) {
      throw new Error(
        "Ya has gastado tu Acción principal en este turno. Puedes usar tu Bonus o Movimiento restante, hablar/provocar gratis, o pulsar 'Terminar Turno'."
      );
    }
  }

  // Save full atomic snapshot BEFORE recording user message or mutating world/combat/character state!
  saveCampaignSnapshot(params.campaignId, params.actionText.slice(0, 60));

  // Record the player's action in the chronicle
  addMessage(params.campaignId, "user", params.actionText);
  params.callbacks?.onPhase?.("El Árbitro evalúa reglas y estado del mundo...");

  const refreshed = getCampaignBundle(params.campaignId)!;
  const snapshot = buildWorldSnapshot(refreshed, params.actionText);
  const recentHistory = refreshed.messages
    .filter(
      (m) =>
        m.role !== "system" &&
        !m.content.trim().startsWith("/ooc") &&
        !m.content.includes("[OOC Master]")
    )
    .slice(-10)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

  const directivesText = formatDirectivesBlock(getPendingDirectives(refreshed));

  // Stage A: Referee evaluates rules & checks whether a dice roll is required
  let refData: RefereeOutput = {
    requiresRoll: false,
    stateUpdate: { combatAction: "none", surprisedSide: "none", mechanicalSummary: "" },
  };

  const refereeRun = await runRefereeStage({
    config: refereeConfig,
    settings,
    hasRollResult: Boolean(params.skipRollCheck),
    userContent: `${snapshot}\n\n=== HISTORIAL RECIENTE ===\n${recentHistory
      .map((m) => `${m.role === "user" ? "JUGADOR" : "DM"}: ${m.content}`)
      .join("\n\n")}${directivesText ? `\n\n${directivesText}` : ""}${rulesBlock(params.actionText)}\n\n=== NUEVA ACCIÓN DEL JUGADOR ===\n"${params.actionText}"\n\nEvalúa esta acción y devuelve SOLO el JSON.`,
  });
  if (refereeRun.data) refData = refereeRun.data;

  // Deterministic Attack / Betrayal Guardrail:
  // If the player explicitly attacks or betrays an NPC, NEVER let the AI skip combat or skip the attack roll!
  if (!params.skipRollCheck && !refData.requiresRoll) {
    const hostile = detectHostileAttackIntent(
      params.actionText,
      refreshed.npcs,
      refreshed.campaign.combatState.active
    );
    if (hostile) {
      const matchedNpc = refreshed.npcs.find(
        (n) => n.name.toLowerCase() === hostile.targetName.toLowerCase()
      );
      const targetAc = matchedNpc?.statblock?.ac ?? 13;
      const targetHp = matchedNpc?.statblock?.maxHp ?? 22;

      if (!refreshed.campaign.combatState.active) {
        refData.stateUpdate = {
          ...(refData.stateUpdate || { combatAction: "none", surprisedSide: "none", mechanicalSummary: "" }),
          combatAction: "start",
          surprisedSide: hostile.isSurpriseAmbush ? "enemies" : "none",
          spawnEnemies: [
            {
              name: matchedNpc?.name || hostile.targetName,
              maxHp: targetHp,
              ac: targetAc,
              zone: "melee",
              attackBonus: matchedNpc?.statblock?.attackBonus ?? 4,
              damageDice: matchedNpc?.statblock?.damageDice ?? "1d8+2",
            },
          ],
        };
      }

      refData.requiresRoll = true;
      refData.pendingRoll = {
        kind: "attack",
        label: `Ataque contra ${matchedNpc?.name || hostile.targetName}`,
        dc: targetAc,
        advantage: hostile.isSurpriseAmbush ? "advantage" : "normal",
        reason: hostile.isSurpriseAmbush
          ? `Ataque a traición / emboscada contra CA ${targetAc} (Enemigo sorprendido)`
          : `Tirada de ataque cuerpo a cuerpo/distancia contra CA ${targetAc}`,
      };
    }
  }

  await fillMissingEnemies(refreshed, refData.stateUpdate, params.actionText, params.callbacks);

  // If combat is starting right now AND an attack roll is pending, start combat FIRST so the Initiative Ribbon & Enemy Card appear immediately!
  if (
    !params.skipRollCheck &&
    refData.requiresRoll &&
    refData.pendingRoll &&
    refData.stateUpdate?.combatAction === "start" &&
    !refreshed.campaign.combatState.active
  ) {
    applyRefereeStateUpdate(refreshed, {
      ...refData.stateUpdate,
      hpDelta: undefined,
      enemyUpdates: undefined,
    });
  }

  if (!params.skipRollCheck && refData.requiresRoll && refData.pendingRoll) {
    const pending: PendingRoll = {
      id: crypto.randomUUID(),
      kind: refData.pendingRoll.kind,
      label: refData.pendingRoll.label,
      ability: refData.pendingRoll.ability,
      skill: refData.pendingRoll.skill,
      dc: refData.pendingRoll.dc,
      formula: refData.pendingRoll.formula,
      advantage: refData.pendingRoll.advantage,
      reason: refData.pendingRoll.reason,
      originalAction: params.actionText,
    };
    updateCampaign(params.campaignId, { pendingRoll: pending });
    const nextBundle = getCampaignBundle(params.campaignId)!;
    return { status: "needs_roll", pendingRoll: pending, bundle: nextBundle };
  }

  // Apply state update (if any) and narrate
  let stateChanges: string[] = [];
  let latestBundle = refreshed;
  if (refData.stateUpdate) {
    const applied = applyRefereeStateUpdate(refreshed, refData.stateUpdate);
    stateChanges = applied.stateChanges;
    latestBundle = applied.updatedBundle;
  }

  if (refereeRun.warning) stateChanges.unshift(refereeRun.warning);
  if (stateChanges.length) {
    params.callbacks?.onStateChanges?.(stateChanges);
  }
  params.callbacks?.onPhase?.("El Dungeon Master narra la escena...");

  await runNarratorStage({
    bundle: latestBundle,
    actionText: params.actionText,
    mechanicalSummary: refData.stateUpdate?.mechanicalSummary || "",
    stateChanges,
    onToken: params.callbacks?.onToken,
  });

  return {
    status: "completed",
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

export async function resolveRollAndContinue(params: {
  campaignId: string;
  advantageOverride?: AdvantageMode;
  clientRawRolls?: number[];
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");
  if (!bundle.campaign.pendingRoll) {
    throw new Error("No hay ninguna tirada pendiente en esta campaña.");
  }

  const pending = bundle.campaign.pendingRoll;
  const playerUnit = bundle.campaign.combatState.active
    ? bundle.campaign.combatState.combatants.find((c) => c.kind === "player")
    : undefined;
  const enrichedPending: PendingRoll =
    pending.kind === "attack" && playerUnit?.hidden && pending.advantage === "normal"
      ? {
          ...pending,
          advantage: "advantage",
          reason: `${pending.reason} (Atacando desde Oculto)`,
        }
      : pending;

  const rollResult = resolvePendingRoll(
    bundle.character,
    enrichedPending,
    params.advantageOverride,
    params.clientRawRolls
  );
  params.callbacks?.onRollResolved?.(rollResult);
  params.callbacks?.onPhase?.("El Árbitro calcula las consecuencias del dado...");

  // Clear pending roll immediately
  updateCampaign(params.campaignId, { pendingRoll: null });

  const settings = getSettings();
  const refereeConfig = settings.sameModelForBoth
    ? settings.narrator
    : settings.referee;

  const refreshed = getCampaignBundle(params.campaignId)!;
  const snapshot = buildWorldSnapshot(refreshed, pending.originalAction);
  const recentHistory = refreshed.messages
    .filter(
      (m) =>
        m.role !== "system" &&
        !m.content.trim().startsWith("/ooc") &&
        !m.content.includes("[OOC Master]")
    )
    .slice(-10);

  const directivesText = formatDirectivesBlock(getPendingDirectives(refreshed));
  const rollSummaryText = `RESULTADO REAL DE TIRADA (INMUTABLE):
- Prueba: ${rollResult.label} (${rollResult.reason})
- Fórmula: ${rollResult.diceFormula} | Dados: [${rollResult.rawRolls.join(", ")}] (${rollResult.advantage}${rollResult.advantageReasons?.length ? `: ${rollResult.advantageReasons.join(", ")}` : ""})
- Total final: ${rollResult.total}${typeof rollResult.dc === "number" ? ` vs CD ${rollResult.dc} -> ${rollResult.success ? "ÉXITO" : "FALLO"}` : ""}${rollResult.critical === "nat20" ? " ¡CRÍTICO NATURAL 20!" : rollResult.critical === "nat1" ? " ¡PIFIA NATURAL 1!" : ""}${rollResult.damageRoll ? `\n- DAÑO REAL DEL ARMA TIRADO (OBLIGATORIO APLICAR AL ENEMIGO): ${rollResult.damageRoll.total} de daño ${rollResult.damageRoll.damageType} (${rollResult.damageRoll.formula})` : ""}`;

  // Stage A2: Referee resolves mechanical consequences of the roll
  let refData: RefereeOutput = {
    requiresRoll: false,
    stateUpdate: { combatAction: "none", surprisedSide: "none", mechanicalSummary: rollSummaryText },
  };

  // Fast path: a plain weapon attack in active combat is fully deterministic (hit → real weapon damage,
  // miss → nothing), so a second Referee call adds latency without adding information.
  const deterministicAttack =
    pending.kind === "attack" && refreshed.campaign.combatState.active;
  let refereeWarning: string | undefined;
  if (!deterministicAttack) {
    const refereeRun = await runRefereeStage({
      config: refereeConfig,
      settings,
      hasRollResult: true,
      userContent: `${snapshot}\n\n=== HISTORIAL RECIENTE ===\n${recentHistory
        .map((m) => `${m.role === "user" ? "JUGADOR" : "DM"}: ${m.content}`)
        .join("\n\n")}${directivesText ? `\n\n${directivesText}` : ""}${rulesBlock(`${pending.originalAction} ${rollResult.label}`)}\n\n=== ACCIÓN QUE DESENCADENÓ LA TIRADA ===\n"${pending.originalAction}"\n\n${rollSummaryText}\n\nCalcula las consecuencias mecánicas exactas en JSON.`,
    });
    if (refereeRun.data) refData = refereeRun.data;
    refereeWarning = refereeRun.warning;
  } else {
    params.callbacks?.onPhase?.("Aplicando el resultado del ataque...");
  }

  // Deterministic Weapon Damage Enforcement:
  // If an attack roll HIT and rolled real weapon damage, ALWAYS ensure that exact damage is applied to the target enemy!
  if (
    rollResult.damageRoll &&
    refreshed.campaign.combatState.active &&
    (!refData.stateUpdate?.enemyUpdates || refData.stateUpdate.enemyUpdates.length === 0)
  ) {
    const livingEnemies = refreshed.campaign.combatState.combatants.filter(
      (c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered
    );
    const searchStr = `${pending.label} ${pending.originalAction}`.toLowerCase();
    const target =
      livingEnemies.find((e) => searchStr.includes(e.name.toLowerCase())) ||
      livingEnemies[0];
    if (target) {
      refData.stateUpdate = {
        ...(refData.stateUpdate || {
          combatAction: "update",
          surprisedSide: "none",
          mechanicalSummary: rollSummaryText,
        }),
        enemyUpdates: [
          {
            name: target.name,
            hpDelta: -rollResult.damageRoll.total,
          },
        ],
      };
    }
  }

  await fillMissingEnemies(refreshed, refData.stateUpdate, pending.originalAction, params.callbacks);

  let stateChanges: string[] = [];
  let latestBundle = refreshed;
  if (refData.stateUpdate) {
    const applied = applyRefereeStateUpdate(refreshed, refData.stateUpdate);
    stateChanges = applied.stateChanges;
    latestBundle = applied.updatedBundle;
  }

  if (refereeWarning) stateChanges.unshift(refereeWarning);
  if (stateChanges.length) {
    params.callbacks?.onStateChanges?.(stateChanges);
  }
  params.callbacks?.onPhase?.("El Dungeon Master narra el resultado...");

  await runNarratorStage({
    bundle: latestBundle,
    actionText: pending.originalAction,
    rollResult,
    mechanicalSummary: refData.stateUpdate?.mechanicalSummary || rollSummaryText,
    stateChanges,
    onToken: params.callbacks?.onToken,
  });

  return {
    status: "completed",
    rollResult,
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

/** Rules passages from the player's books that match the action (empty without a library). */
function rulesBlock(query: string): string {
  const ctx = buildLibraryContext({ query, kind: "rules", budget: 2400, limit: 3 });
  return ctx.text ? `\n\n${ctx.text}` : "";
}

async function runNarratorStage(params: {
  bundle: CampaignBundle;
  actionText: string;
  rollResult?: RollResult;
  mechanicalSummary: string;
  stateChanges: string[];
  onToken?: (delta: string) => void;
}): Promise<void> {
  const settings = getSettings();
  const narratorConfig = settings.narrator;
  const snapshot = buildWorldSnapshot(params.bundle, params.actionText);

  const historyMsgs: LLMMessage[] = params.bundle.messages
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        !m.content.trim().startsWith("/ooc")
    )
    .slice(-14)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

  const directives = getPendingDirectives(params.bundle);
  // Lore of the place and the action from the player's Faerûn books; rules consulted by the referee
  const lore = buildLibraryContext({
    query: `${params.actionText} ${params.bundle.campaign.currentLocation}`,
    kind: "lore",
    budget: 2000,
    limit: 3,
  });
  const consulted = [
    ...buildLibraryContext({ query: params.actionText, kind: "rules", limit: 3 }).hits,
    ...lore.hits,
  ].map(citeHit);
  const contextDirective = [
    snapshot,
    formatDirectivesBlock(directives),
    params.rollResult
      ? `=== TIRADA RESUELTA ===\n${params.rollResult.label}: [${params.rollResult.rawRolls.join(", ")}] ${formatMod(params.rollResult.modifier)} = ${params.rollResult.total}${typeof params.rollResult.dc === "number" ? ` vs CD ${params.rollResult.dc} (${params.rollResult.success ? "ÉXITO" : "FALLO"})` : ""}${params.rollResult.critical === "nat20" ? " ¡20 NATURAL!" : params.rollResult.critical === "nat1" ? " ¡1 NATURAL!" : ""}`
      : "",
    params.mechanicalSummary
      ? `=== RESOLUCIÓN DEL ÁRBITRO (OBLIGATORIO RESPETAR) ===\n${params.mechanicalSummary}`
      : "",
    params.stateChanges.length
      ? `=== CAMBIOS APLICADOS EN FICHA/MUNDO ===\n${params.stateChanges.join(" | ")}`
      : "",
    lore.text,
  ]
    .filter(Boolean)
    .join("\n\n");

  // Prompt layout: the system prompt depends only on campaign tone/style, so it stays byte-identical
  // between turns (Gemini implicit caching / local KV-cache reuse). The per-turn world state goes in
  // the final user turn, right next to the action it must resolve.
  const messages: LLMMessage[] = [
    {
      role: "system",
      content: buildNarratorSystemPrompt(
        params.bundle,
        settings.narratorStyle,
        settings.uiLanguage || "es"
      ),
    },
    ...historyMsgs,
  ];

  const last = messages[messages.length - 1];
  const actionTurn = last.role === "user" ? last.content : params.actionText;
  if (last.role === "user") messages.pop();
  messages.push({
    role: "user",
    content: `${contextDirective}\n\n=== ACCIÓN DEL JUGADOR (narra su resolución) ===\n${actionTurn}`,
  });

  const resp = params.onToken
    ? await callLLMStream(
        {
          config: narratorConfig,
          settings,
          messages,
          jsonMode: false,
        },
        params.onToken
      )
    : await callLLM({
        config: narratorConfig,
        settings,
        messages,
        jsonMode: false,
      });

  const { narrative } = parseSuggestedActions(resp.text);
  const narrativeMsg = addMessage(params.bundle.campaign.id, "assistant", narrative, {
    rollResult: params.rollResult,
    stateChanges: params.stateChanges.length ? params.stateChanges : undefined,
    modelUsed: `${resp.provider}:${resp.model}`,
    sources: consulted.length ? consulted : undefined,
  });

  // Organic Fog-of-Discovery: reveal ONLY NPCs and Cities explicitly mentioned in the narration!
  discoverMentionedEntities(params.bundle.campaign.id, narrative);

  // Director (world clock, threat clocks, stalled scenes), archivist, chapters and DM notes.
  runPostTurnFlow({
    campaignId: params.bundle.campaign.id,
    narrativeMessageId: narrativeMsg.id,
    actionText: params.actionText,
    narrative,
    stateChanges: params.stateChanges,
  });
}
