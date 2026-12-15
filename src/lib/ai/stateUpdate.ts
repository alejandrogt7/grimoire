import { paceDelta, paceInitial } from "@/lib/relationship";
import { buildEnemyStatBlock } from "../bestiary";
import { buildCombatLoot, combatXp } from "../combatExtras";
import {
  EMPTY_COMBAT,
  getBattlemapMemory,
  getCampaignBundle,
  saveCharacter,
  saveLocationsBatch,
  updateCampaign,
  upsertClock,
  upsertLocation,
  upsertNpc,
  upsertQuest,
} from "@/lib/db";
import { applyCharacterPatch, formatMod, randomDie } from "@/lib/rules";
import { computeEnemyMorale, expandEnemyGroups, normalizeEconomy, startCombatEncounter } from "@/lib/combatEngine";
import { isStructuredWorldTime, simulateWorldTick } from "@/lib/simulation";
import { CampaignBundle, CombatState, ConditionKey } from "@/types/game";
import { RefereeOutput } from "./refereeSchema";
import { ensureBattlemapAndPositions, inferBiomeFromLocation } from "@/lib/battlemap";
import { buildMapKey } from "@/lib/mapgen";
import { applyCombatantMoves, applyMapChanges } from "@/lib/mapActions";
import { norm, resetSceneForTravel } from "@/lib/scene";

export const DM_NOTES_HARD_LIMIT = 12000;

/**
 * Organic Fog-of-Discovery: unlocks ONLY NPCs and Locations whose real name
 * was explicitly mentioned in the DM's narration (zero spoilers!).
 */
export function discoverMentionedEntities(campaignId: string, narrative: string): void {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle || !narrative) return;
  const textLower = narrative.toLowerCase();

  for (const npc of bundle.npcs) {
    if (npc.statblock?.discovered !== false) continue;
    const fullLower = npc.name.toLowerCase();
    if (fullLower.length >= 4 && textLower.includes(fullLower)) {
      upsertNpc(campaignId, {
        name: npc.name,
        statblock: { discovered: true },
        addMemory: {
          summary: `Escuchaste su nombre o lo conociste en ${bundle.campaign.currentLocation}.`,
          impact: "neutral",
          date: bundle.campaign.inWorldTime,
        },
      });
    }
  }

  for (const loc of bundle.locations) {
    if (loc.discovered !== false) continue;
    // Match either full location name or base name before parenthesis (e.g. "Puerta de Baldur")
    const baseName = loc.name.split("(")[0].trim().toLowerCase();
    if (
      (loc.name.length >= 4 && textLower.includes(loc.name.toLowerCase())) ||
      (baseName.length >= 4 && textLower.includes(baseName))
    ) {
      upsertLocation(campaignId, {
        name: loc.name,
        discovered: true,
      });
    }
  }
}

export function applyRefereeStateUpdate(
  bundle: CampaignBundle,
  update: NonNullable<RefereeOutput["stateUpdate"]>
): { stateChanges: string[]; updatedBundle: CampaignBundle } {
  const stateChanges: string[] = [];
  const campaignId = bundle.campaign.id;

  // 1. Character mechanical patch
  const hasCharPatch =
    update.hpDelta ||
    update.tempHp ||
    update.goldDelta ||
    update.xpDelta ||
    update.spendSpellSlotLevel ||
    update.addConditions?.length ||
    update.removeConditions?.length ||
    update.addItems?.length ||
    update.removeItemNames?.length ||
    update.rest;

  let character = bundle.character;
  if (hasCharPatch) {
    const patched = applyCharacterPatch(character, {
      hpDelta: update.hpDelta,
      tempHp: update.tempHp,
      goldDelta: update.goldDelta,
      xpDelta: update.xpDelta,
      spendSpellSlotLevel: update.spendSpellSlotLevel,
      addConditions: update.addConditions as ConditionKey[] | undefined,
      removeConditions: update.removeConditions as ConditionKey[] | undefined,
      addItems: update.addItems?.map((i) => ({ ...i, equipped: false })),
      removeItemNames: update.removeItemNames,
      rest: update.rest,
    });
    character = patched.character;
    saveCharacter(character);
    stateChanges.push(...patched.log);
  }

  // 2. Combat state transitions (Single Source of Truth: combatEngine.ts)
  let combatState: CombatState = structuredClone(bundle.campaign.combatState);
  if (update.combatAction === "start") {
    const fightLocation = update.locationChange?.name || bundle.campaign.currentLocation;
    const mapBiome = update.battlemapBiome || inferBiomeFromLocation(fightLocation);
    const started = startCombatEncounter({
      character,
      companions: bundle.companions,
      npcs: bundle.npcs,
      locationName: fightLocation,
      surprisedSide: update.surprisedSide || "none",
      battlemapBiome: mapBiome,
      battlemapProps: update.battlemapProps,
      battlemapFeatures: update.battlemapFeatures,
      battlemapArea: update.battlemapArea,
      mapMemory: getBattlemapMemory(campaignId, buildMapKey(fightLocation, mapBiome, update.battlemapArea)),
      allies: update.spawnAllies,
      enemies:
        update.spawnEnemies && update.spawnEnemies.length > 0
          ? update.spawnEnemies
          : [{ name: "Enemigo", maxHp: 16, ac: 13, zone: "near", attackBonus: 3, damageDice: "1d6+1" }],
    });
    combatState = started.combat;
    character = started.character;
    saveCharacter(character);
    stateChanges.push(...started.events);
  } else if (update.combatAction === "end") {
    const loot = combatState.active ? buildCombatLoot(combatState) : undefined;
    combatState = loot ? { ...EMPTY_COMBAT, pendingLoot: loot } : EMPTY_COMBAT;
    stateChanges.push("Combate finalizado");
  } else if (combatState.active) {
    // Sync player HP/AC/conditions
    const playerC = combatState.combatants.find((c) => c.kind === "player");
    if (playerC) {
      playerC.currentHp = character.currentHp;
      playerC.maxHp = character.maxHp;
      playerC.ac = character.ac;
      playerC.conditions = [...character.conditions];
    }

    if (update.spawnEnemies?.length) {
      for (const e of expandEnemyGroups(update.spawnEnemies)) {
        if (
          combatState.combatants.some(
            (c) => c.kind === "enemy" && c.name.toLowerCase() === e.name.toLowerCase()
          )
        ) {
          continue;
        }
        combatState.combatants.push({
          id: crypto.randomUUID(),
          name: e.name,
          kind: "enemy",
          initiative: randomDie(20) + 1,
          maxHp: e.maxHp,
          currentHp: e.maxHp,
          ac: e.ac,
          zone: e.zone,
          conditions: [],
          attackBonus: e.attackBonus,
          damageDice: e.damageDice,
          notes: e.notes,
          anchor: e.near,
          statBlock: buildEnemyStatBlock(e, e),
        });
        stateChanges.push(`Nuevo enemigo: ${e.name}`);
      }
    }

    if (update.spawnAllies?.length) {
      for (const a of update.spawnAllies) {
        if (
          combatState.combatants.some(
            (c) =>
              (c.kind === "companion" || c.kind === "player") &&
              c.name.toLowerCase() === a.name.toLowerCase()
          )
        ) {
          continue;
        }
        combatState.combatants.push({
          id: crypto.randomUUID(),
          name: a.name,
          kind: "companion",
          initiative: randomDie(20) + 1,
          maxHp: a.maxHp,
          currentHp: a.maxHp,
          ac: a.ac,
          zone: a.zone,
          conditions: [],
          attackBonus: a.attackBonus,
          damageDice: a.damageDice,
          notes: a.notes,
        });
        stateChanges.push(`Aliado en combate: ${a.name}`);
      }
    }

    if (update.enemyUpdates?.length) {
      for (const eu of update.enemyUpdates) {
        const target = combatState.combatants.find(
          (c) =>
            c.kind === "enemy" &&
            c.name.toLowerCase().includes(eu.name.toLowerCase())
        );
        if (target) {
          if (typeof eu.hpDelta === "number" && eu.hpDelta !== 0) {
            target.currentHp = Math.max(
              0,
              Math.min(target.maxHp, target.currentHp + eu.hpDelta)
            );
            target.morale = computeEnemyMorale(target);
            stateChanges.push(
              `${target.name}: ${eu.hpDelta > 0 ? "+" : ""}${eu.hpDelta} PG (${target.currentHp}/${target.maxHp})`
            );
            // Sync damage/death back to NPC record if this enemy is a known NPC
            const matchedNpc = bundle.npcs.find(
              (n) =>
                n.name.toLowerCase() === target.name.toLowerCase() ||
                target.name.toLowerCase().includes(n.name.toLowerCase())
            );
            if (matchedNpc) {
              upsertNpc(campaignId, {
                name: matchedNpc.name,
                status: target.currentHp <= 0 ? "dead" : "alive",
                trustDelta: -25,
                fearDelta: 20,
                statblock: { currentHp: target.currentHp, discovered: true, combatStatsRevealed: true },
                addMemory:
                  target.currentHp <= 0
                    ? {
                        summary: `Derrotado en combate por ${character.name}.`,
                        impact: "negative",
                        date: bundle.campaign.inWorldTime,
                      }
                    : {
                        summary: `Herido en combate por ${character.name}.`,
                        impact: "fear",
                        date: bundle.campaign.inWorldTime,
                      },
              });
            }
          }
          if (eu.zone) target.zone = eu.zone;
          if (eu.addConditions?.length) {
            for (const cond of eu.addConditions) {
              if (!target.conditions.includes(cond)) target.conditions.push(cond);
            }
          }
        }
      }
    }

    // Improvised tactics: pieces placed on the board by the DM, and the board itself transformed
    if (update.spawnEnemies?.length || update.spawnAllies?.length || update.combatantMoves?.length || update.mapChanges?.length) {
      combatState = ensureBattlemapAndPositions(combatState, bundle.campaign.currentLocation);
    }
    if (update.combatantMoves?.length) {
      stateChanges.push(...applyCombatantMoves(combatState, update.combatantMoves));
    }
    if (update.mapChanges?.length) {
      stateChanges.push(...applyMapChanges(combatState, update.mapChanges));
    }

    // Mark player's main action used & clear hidden after acting; Round advances strictly on End Turn!
    const curEcon = normalizeEconomy(combatState.actionEconomy);
    combatState.actionEconomy = {
      ...curEcon,
      actionUsed: true,
    };
    if (playerC) {
      playerC.hidden = false;
    }
    const livingEnemies = combatState.combatants.filter(
      (c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered
    );
    if (livingEnemies.length === 0 && combatState.combatants.some((c) => c.kind === "enemy")) {
      // Same victory XP rule as the deterministic combat engine, unless the Referee already awarded XP.
      if (!update.xpDelta) {
        const xpAwarded = combatXp(combatState);
        const patched = applyCharacterPatch(character, { xpDelta: xpAwarded });
        character = patched.character;
        saveCharacter(character);
        stateChanges.push(`🏆 Victoria (+${xpAwarded} PX)`);
      }
      const loot = buildCombatLoot(combatState);
      combatState = loot ? { ...EMPTY_COMBAT, pendingLoot: loot } : EMPTY_COMBAT;
      stateChanges.push("¡Todos los enemigos han sido derrotados!");
    }
  }

  // 3. Location, time, DM notes
  const campaignPatch: Parameters<typeof updateCampaign>[1] = {
    combatState,
    pendingRoll: null,
  };

  if (update.locationChange?.name) {
    const existingLoc = bundle.locations.find(
      (l) => l.name.toLowerCase() === update.locationChange!.name.trim().toLowerCase()
    );
    const canonicalName = existingLoc?.name || update.locationChange.name.trim();
    campaignPatch.currentLocation = canonicalName;
    // Travelling elsewhere leaves the old scene (its tavern, its crowd) behind.
    if (norm(canonicalName) !== norm(bundle.campaign.currentLocation)) {
      campaignPatch.scene = resetSceneForTravel(canonicalName);
    }
    upsertLocation(campaignId, {
      name: canonicalName,
      region: update.locationChange.region || existingLoc?.region || bundle.campaign.setting,
      dangerLevel: update.locationChange.dangerLevel || existingLoc?.dangerLevel || "medium",
      description: update.locationChange.description || existingLoc?.description || "",
      discovered: true,
    });
    stateChanges.push(`Lugar: ${canonicalName}`);
  }

  // Only accept a Referee time label that keeps the campaign's calendar format, so the deterministic
  // world clock (advanceInWorldTime) never loses the day count or the Harptos date.
  if (
    update.inWorldTime?.trim() &&
    (isStructuredWorldTime(update.inWorldTime) || !isStructuredWorldTime(bundle.campaign.inWorldTime))
  ) {
    campaignPatch.inWorldTime = update.inWorldTime.trim();
  }

  if (update.dmNotesAppend) {
    const existing = bundle.campaign.dmNotes?.trim();
    const nextNotes = existing
      ? `${existing}\n• ${update.dmNotesAppend}`
      : `• ${update.dmNotesAppend}`;
    // Notes are condensed by an LLM in the background (campaignFlow.consolidateDmNotes) once they pass
    // DM_NOTES_SOFT_LIMIT; this hard cap only protects the DB if that never succeeds (e.g. offline model).
    campaignPatch.dmNotes =
      nextNotes.length <= DM_NOTES_HARD_LIMIT
        ? nextNotes
        : `${nextNotes.slice(0, 4000)}\n[...]\n${nextNotes.slice(-(DM_NOTES_HARD_LIMIT - 4000))}`;
  }

  updateCampaign(campaignId, campaignPatch);

  // 4. Codex & World Simulation updates (NPCs, Settlements, Quests, Clocks)
  if (update.npcsUpsert?.length) {
    const heroNames = [bundle.character.name, bundle.character.name.split(/\s+/)[0]].map((x) => x.trim().toLowerCase());
    for (const npc of update.npcsUpsert) {
      if (!npc.name?.trim()) continue;
      // The hero is not a person of the world to keep a card on.
      if (heroNames.includes(npc.name.trim().toLowerCase())) continue;
      const existingNpc = bundle.npcs.find(
        (n) => n.name.toLowerCase() === npc.name.trim().toLowerCase()
      );
      // Never teleport an existing distant NPC to currentLocation if Referee omitted location!
      const resolvedLocation =
        npc.location?.trim() ||
        existingNpc?.location ||
        campaignPatch.currentLocation ||
        bundle.campaign.currentLocation;

      // Bonds grow slowly: one scene moves them a little, and less the closer someone already is.
      const paced = existingNpc
        ? {
            affectionDelta: paceDelta(existingNpc.affection ?? 0, npc.affectionDelta),
            trustDelta: paceDelta(existingNpc.trust, npc.trustDelta ?? npc.dispositionDelta),
            respectDelta: paceDelta(existingNpc.respect, npc.respectDelta),
            dispositionDelta: paceDelta(existingNpc.disposition, npc.dispositionDelta ?? npc.trustDelta),
          }
        : {
            affectionDelta: paceInitial(npc.affectionDelta),
            trustDelta: paceInitial(npc.trustDelta ?? npc.dispositionDelta),
            respectDelta: paceInitial(npc.respectDelta),
            dispositionDelta: paceInitial(npc.dispositionDelta ?? npc.trustDelta),
          };
      upsertNpc(campaignId, {
        ...npc,
        ...paced,
        name: existingNpc?.name || npc.name.trim(),
        location: resolvedLocation,
        statblock: { ...(npc.statblock || {}), discovered: true },
        addMemory: npc.addMemory
          ? { ...npc.addMemory, date: campaignPatch.inWorldTime || bundle.campaign.inWorldTime }
          : undefined,
      });
      stateChanges.push(`PNJ: ${existingNpc?.name || npc.name}`);
    }
  }

  if (update.settlementUpdate?.name) {
    const existingSettlement = bundle.locations.find(
      (l) => l.name.toLowerCase() === update.settlementUpdate!.name.trim().toLowerCase()
    );
    upsertLocation(campaignId, {
      name: existingSettlement?.name || update.settlementUpdate.name.trim(),
      region: existingSettlement?.region || bundle.campaign.setting,
      populationSize: update.settlementUpdate.populationSize,
      orderDelta: update.settlementUpdate.orderDelta,
      prosperityDelta: update.settlementUpdate.prosperityDelta,
      guardAlertDelta: update.settlementUpdate.guardAlertDelta,
      reputationDelta: update.settlementUpdate.reputationDelta,
      addFactions: update.settlementUpdate.addFactions,
      addRumor: update.settlementUpdate.addRumor,
    });
    if (update.settlementUpdate.reputationDelta) {
      stateChanges.push(
        `Reputación en ${update.settlementUpdate.name}: ${formatMod(update.settlementUpdate.reputationDelta)}`
      );
    }
    if (update.settlementUpdate.guardAlertDelta) {
      stateChanges.push(
        `Alerta guardia (${update.settlementUpdate.name}): ${formatMod(update.settlementUpdate.guardAlertDelta)}`
      );
    }
    if (update.settlementUpdate.addRumor?.text) {
      stateChanges.push(`Nuevo rumor en ${update.settlementUpdate.name}`);
    }
  }

  if (update.questsUpsert?.length) {
    for (const q of update.questsUpsert) {
      if (!q.title?.trim()) continue;
      const existing = bundle.quests.find((e) => e.title.toLowerCase() === q.title.trim().toLowerCase());
      if (existing?.personal) {
        // The hero's own quest only ever grows: a full objectives list from the model is read as additions and ticks.
        upsertQuest(campaignId, { title: existing.title, status: q.status, description: q.description, addObjective: q.addObjective, completeObjective: q.completeObjective });
        for (const o of q.objectives || []) {
          upsertQuest(campaignId, { title: existing.title, addObjective: o.text, completeObjective: o.done ? o.text : undefined });
        }
      } else {
        upsertQuest(campaignId, q);
      }
      if (q.addObjective?.trim()) stateChanges.push(`Nuevo paso en «${existing?.title || q.title}»: ${q.addObjective.trim()}`);
      else if (q.completeObjective?.trim()) stateChanges.push(`Paso cumplido en «${existing?.title || q.title}»`);
      else stateChanges.push(`Misión: ${q.title}`);
    }
  }

  if (update.clocksUpsert?.length) {
    for (const cl of update.clocksUpsert) {
      if (!cl.title?.trim()) continue;
      upsertClock(campaignId, cl);
      if (!cl.hidden) stateChanges.push(`Reloj: ${cl.title}`);
    }
  }

  // On Long Rest, advance the living world simulation (rumors propagate, alerts evolve)
  if (update.rest === "long") {
    const preTickBundle = getCampaignBundle(campaignId);
    if (preTickBundle) {
      const tick = simulateWorldTick({
        locations: preTickBundle.locations,
        clocks: preTickBundle.clocks,
        currentTime: preTickBundle.campaign.inWorldTime,
        timeSteps: 2,
      });
      saveLocationsBatch(tick.updatedLocations);
      for (const nc of tick.newClocks) {
        upsertClock(campaignId, nc);
      }
      updateCampaign(campaignId, { inWorldTime: tick.nextTimeLabel });
      stateChanges.push(`Tiempo: ${tick.nextTimeLabel}`);
    }
  }

  const updatedBundle = getCampaignBundle(campaignId);
  if (!updatedBundle) throw new Error("No se pudo recargar la campaña.");
  return { stateChanges, updatedBundle };
}
