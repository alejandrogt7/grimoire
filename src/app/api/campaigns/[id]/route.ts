import { NextRequest, NextResponse } from "next/server";
import {
  EMPTY_COMBAT,
  addChapter,
  addMessage,
  deleteCampaign,
  getCampaignBundle,
  removeCompanion,
  saveCampaignSnapshot,
  saveCharacter,
  saveLocationsBatch,
  updateCampaign,
  upsertClock,
  upsertCompanion,
  upsertNpc,
} from "@/lib/db";
import { buildExtractiveChapterSummary } from "@/lib/memory";
import {
  startCombatEncounter,
} from "@/lib/combatEngine";
import {
  applyCharacterPatch,
  calculateArmorClass,
  rollFormula,
} from "@/lib/rules";
import { simulateWorldTick } from "@/lib/simulation";
import {
  ActionEconomy,
  CampaignLethality,
  CampaignTone,
  CombatZone,
  ContentRating,
} from "@/types/game";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const bundle = getCampaignBundle(id);
  if (!bundle) {
    return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });
  }
  return NextResponse.json({ bundle });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const bundle = getCampaignBundle(id);
  if (!bundle) {
    return NextResponse.json({ error: "Campaña no encontrada" }, { status: 404 });
  }

  const body = (await req.json()) as {
    action?:
      | "toggle_equip"
      | "use_consumable"
      | "rest"
      | "update_campaign_meta"
      | "clear_pending_roll"
      | "world_tick"
      | "recruit_npc"
      | "attack_npc"
      | "dismiss_companion"
      | "add_npc_memory"
      | "combat_move_zone"
      | "combat_toggle_cover"
      | "combat_stance"
      | "combat_toggle_pip"
      | "combat_end_manual"
      | "create_chapter_summary";
    itemId?: string;
    restType?: "short" | "long";
    tone?: CampaignTone;
    lethality?: CampaignLethality;
    contentRating?: ContentRating;
    dmNotes?: string;
    timeSteps?: number;
    npcId?: string;
    companionId?: string;
    memoryText?: string;
    zone?: CombatZone;
    stance?: "dodge" | "disengage" | "hide";
    pip?: keyof ActionEconomy;
  };

  if (body.action === "toggle_equip" && body.itemId) {
    const nextChar = structuredClone(bundle.character);
    const item = nextChar.inventory.find((i) => i.id === body.itemId);
    if (item) {
      item.equipped = !item.equipped;
      nextChar.ac = calculateArmorClass(nextChar);
      saveCharacter(nextChar);
    }
  } else if (body.action === "use_consumable" && body.itemId) {
    saveCampaignSnapshot(id, "Antes de usar consumible");
    const item = bundle.character.inventory.find((i) => i.id === body.itemId);
    if (item) {
      let hpDelta = 0;
      if (item.effect?.startsWith("heal:")) {
        const formula = item.effect.replace("heal:", "");
        hpDelta = rollFormula(formula).total;
      }
      const patched = applyCharacterPatch(bundle.character, {
        hpDelta,
        removeItemNames: [item.name],
      });
      saveCharacter(patched.character);
      addMessage(
        id,
        "system",
        `Usas **${item.name}**. ${patched.log.join(" · ")}`,
        { stateChanges: patched.log }
      );
    }
  } else if (body.action === "rest" && body.restType) {
    saveCampaignSnapshot(id, `Antes de descanso ${body.restType}`);
    const patched = applyCharacterPatch(bundle.character, {
      rest: body.restType,
    });
    saveCharacter(patched.character);
    const extraLog: string[] = [...patched.log];
    if (body.restType === "long") {
      const tick = simulateWorldTick({
        locations: bundle.locations,
        clocks: bundle.clocks,
        currentTime: bundle.campaign.inWorldTime,
        timeSteps: 2,
      });
      saveLocationsBatch(tick.updatedLocations);
      for (const nc of tick.newClocks) upsertClock(id, nc);
      updateCampaign(id, { inWorldTime: tick.nextTimeLabel });
      extraLog.push(...tick.eventsLog);
    }
    addMessage(
      id,
      "system",
      body.restType === "long"
        ? `Has completado un **Descanso Largo**. ${extraLog.join(" · ")}`
        : `Has tomado un **Descanso Corto**. ${extraLog.join(" · ")}`,
      { stateChanges: extraLog }
    );
  } else if (body.action === "world_tick") {
    saveCampaignSnapshot(id, "Antes de simular mundo");
    const tick = simulateWorldTick({
      locations: bundle.locations,
      clocks: bundle.clocks,
      currentTime: bundle.campaign.inWorldTime,
      timeSteps: body.timeSteps ?? 2,
    });
    saveLocationsBatch(tick.updatedLocations);
    for (const nc of tick.newClocks) upsertClock(id, nc);
    updateCampaign(id, { inWorldTime: tick.nextTimeLabel });
    addMessage(
      id,
      "system",
      `**Simulación del Mundo (${tick.nextTimeLabel}):** ${tick.eventsLog.join(" · ")}`,
      { stateChanges: tick.eventsLog }
    );
  } else if (body.action === "recruit_npc" && body.npcId) {
    const npc = bundle.npcs.find((n) => n.id === body.npcId);
    if (npc && npc.status === "alive") {
      upsertCompanion(id, {
        name: npc.name,
        role: npc.statblock?.role || npc.title || "Compañero",
        maxHp: npc.statblock?.maxHp || 14,
        currentHp: npc.statblock?.currentHp || 14,
        ac: npc.statblock?.ac || 12,
        attackBonus: npc.statblock?.attackBonus || 3,
        damageDice: npc.statblock?.damageDice || "1d6+1",
        loyalty: npc.trust,
        personality: npc.description || npc.agenda || "Leal por conveniencia.",
        notes: npc.agenda || "",
      });
      upsertNpc(id, {
        name: npc.name,
        addMemory: {
          summary: `Se unió al grupo de ${bundle.character.name} como compañero.`,
          impact: "positive",
          date: bundle.campaign.inWorldTime,
        },
      });
      addMessage(
        id,
        "system",
        `**${npc.name}** (${npc.title}) se ha unido a tu grupo como compañero.`,
        { stateChanges: [`Compañero reclutado: ${npc.name}`] }
      );
    }
  } else if (body.action === "attack_npc" && body.npcId) {
    saveCampaignSnapshot(id, "Antes de atacar PNJ");
    const npc = bundle.npcs.find((n) => n.id === body.npcId);
    if (npc && npc.status === "alive") {
      const started = startCombatEncounter({
        character: bundle.character,
        companions: bundle.companions.filter(
          (c) => c.name.toLowerCase() !== npc.name.toLowerCase()
        ),
        npcs: bundle.npcs,
        locationName: bundle.campaign.currentLocation,
        surprisedSide: "none",
        enemies: [
          {
            name: npc.name,
            maxHp: npc.statblock?.maxHp || 20,
            ac: npc.statblock?.ac || 13,
            zone: "melee",
            attackBonus: npc.statblock?.attackBonus ?? 4,
            damageDice: npc.statblock?.damageDice || "1d8+2",
          },
        ],
      });
      saveCharacter(started.character);
      updateCampaign(id, { combatState: started.combat, pendingRoll: null });
      upsertNpc(id, {
        name: npc.name,
        trustDelta: -60,
        addMemory: {
          summary: `${bundle.character.name} me atacó abiertamente.`,
          impact: "negative",
          date: bundle.campaign.inWorldTime,
        },
      });
      addMessage(id, "system", started.events.join(" · "), {
        stateChanges: started.events,
      });
    }
  } else if (body.action === "dismiss_companion" && body.companionId) {
    const comp = bundle.companions.find((c) => c.id === body.companionId);
    removeCompanion(id, body.companionId);
    if (comp) {
      addMessage(
        id,
        "system",
        `**${comp.name}** ha abandonado tu grupo.`,
        { stateChanges: [`Compañero despedido: ${comp.name}`] }
      );
    }
  } else if (body.action === "add_npc_memory" && body.npcId && body.memoryText?.trim()) {
    const npc = bundle.npcs.find((n) => n.id === body.npcId);
    if (npc) {
      upsertNpc(id, {
        name: npc.name,
        addMemory: {
          summary: body.memoryText.trim(),
          impact: "neutral",
          date: bundle.campaign.inWorldTime,
        },
      });
    }
  } else if (body.action === "combat_end_manual") {
    updateCampaign(id, { combatState: EMPTY_COMBAT });
  } else if (body.action === "create_chapter_summary") {
    const nextNum = bundle.chapters.length + 1;
    const chap = buildExtractiveChapterSummary(
      bundle.messages,
      nextNum,
      bundle.campaign.currentLocation
    );
    addChapter(id, {
      chapterNumber: nextNum,
      title: chap.title,
      summary: chap.summary,
      inWorldTime: bundle.campaign.inWorldTime,
    });
  } else if (body.action === "clear_pending_roll") {
    updateCampaign(id, { pendingRoll: null });
  } else if (body.action === "update_campaign_meta") {
    updateCampaign(id, {
      tone: body.tone,
      lethality: body.lethality,
      contentRating: body.contentRating,
      dmNotes: body.dmNotes,
    });
  }

  return NextResponse.json({ bundle: getCampaignBundle(id) });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  deleteCampaign(id);
  return NextResponse.json({ ok: true });
}
