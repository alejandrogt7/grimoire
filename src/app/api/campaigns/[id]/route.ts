import { NextRequest, NextResponse } from "next/server";
import { applyArcaneRecovery } from "@/lib/combatExtras";
import {
  EMPTY_COMBAT,
  addChapter,
  addMessage,
  deleteCampaign,
  getCampaignBundle,
  getSettings,
  removeCompanion,
  saveCampaignSnapshot,
  saveCharacter,
  saveLocationsBatch,
  saveSettings,
  updateCampaign,
  upsertClock,
  upsertCompanion,
  upsertNpc,
  upsertQuest,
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
import { forgePersonalQuest } from "@/lib/ai/personalQuest";
import { generatePortrait } from "@/lib/ai/portrait";
import { companionSubject, heroSubject, npcSubject, PortraitSubject } from "@/lib/portraitPrompt";
import {
  AbilityKey,
  ActionEconomy,
  CampaignLethality,
  CampaignTone,
  CharacterGender,
  CombatZone,
  ContentRating,
  InventoryItem,
  Spell,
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
      | "create_chapter_summary"
      | "buy_item"
      | "sell_item"
      | "level_up"
      | "set_gender"
      | "set_portrait"
      | "generate_portrait"
      | "ensure_personal_quest";
    gender?: CharacterGender;
    /** An uploaded image (/api/assets/…), or null to remove the portrait. */
    portraitUrl?: string | null;
    /** Extra wishes for a painted portrait ("con capucha", "más joven"). */
    portraitPrompt?: string;
    /** Whose portrait: the hero when missing. The DM's portrait is shared by every game. */
    portraitTarget?: { kind: "hero" | "npc" | "companion" | "dm"; id?: string };
    itemId?: string;
    itemName?: string;
    priceGold?: number;
    note?: string;
    hpGain?: number;
    abilityIncrease?: AbilityKey;
    newSpell?: Omit<Spell, "id">;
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

  if (body.action === "ensure_personal_quest") {
    // Older games were created without the hero's own quest: forge it once from their backstory.
    if (!bundle.quests.some((q) => q.personal)) {
      const draft = await forgePersonalQuest(bundle.character, {
        setting: bundle.campaign.setting,
        worldSummary: bundle.campaign.worldSummary,
        startingLocation: bundle.campaign.currentLocation,
        tone: bundle.campaign.tone,
        openingHook: "",
      });
      // A second request may have finished while the model was writing.
      if (!(getCampaignBundle(id)?.quests || []).some((q) => q.personal)) {
        upsertQuest(id, {
          title: draft.title,
          status: "active",
          description: draft.description,
          objectives: [{ text: draft.firstObjective, done: false }],
          personal: true,
          secret: draft.secret,
        });
        addMessage(id, "system", `Tu historia te da un propósito: **${draft.title}**. ${draft.firstObjective.replace(/[.\s]+$/, "")}.`, {
          stateChanges: [`Misión personal: ${draft.title}`],
        });
      }
    }
  } else if (body.action === "set_portrait" || body.action === "generate_portrait") {
    const target = body.portraitTarget || { kind: "hero" as const };
    const npc = target.kind === "npc" ? bundle.npcs.find((n) => n.id === target.id) : undefined;
    const companion = target.kind === "companion" ? bundle.companions.find((c) => c.id === target.id) : undefined;
    if ((target.kind === "npc" && !npc) || (target.kind === "companion" && !companion)) {
      return NextResponse.json({ error: "Ese personaje ya no está en la partida." }, { status: 404 });
    }
    const companionRecord = companion ? bundle.npcs.find((n) => n.name.toLowerCase() === companion.name.toLowerCase()) : undefined;
    let url: string | undefined;
    if (body.action === "generate_portrait") {
      const subject: PortraitSubject =
        target.kind === "npc" && npc
          ? npcSubject(npc, { nameKnown: npc.statblock?.discovered !== false })
          : target.kind === "companion" && companion
            ? companionSubject(companion, companionRecord)
            : target.kind === "dm"
              ? { role: "mysterious hooded storyteller, a Dungeon Master", appearance: "Figura encapuchada con capa oscura, el rostro casi oculto en sombra, solo se adivinan los ojos y una barba; sostiene un libro viejo o unos dados a la luz de una vela." }
              : heroSubject(bundle.character);
      try {
        url = await generatePortrait(subject, bundle.campaign.setting, body.portraitPrompt || "");
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "No se ha podido pintar el retrato." },
          { status: 502 }
        );
      }
    } else if (body.portraitUrl) {
      if (!/^\/api\/assets\/[\w-]+\.(png|jpe?g|webp)$/i.test(body.portraitUrl)) {
        return NextResponse.json({ error: "Imagen no válida." }, { status: 400 });
      }
      url = body.portraitUrl;
    }
    // A portrait painted while the request ran is saved over the latest state, not the one read at the start.
    const latest = getCampaignBundle(id) || bundle;
    const combat = latest.campaign.combatState;
    if (target.kind === "dm") {
      saveSettings({ ...getSettings(), dmPortraitUrl: url });
      return NextResponse.json({ bundle: latest, dmPortraitUrl: url ?? null });
    }
    if (target.kind === "hero") {
      saveCharacter({ ...latest.character, tokenImageUrl: url });
    }
    const named = target.kind === "npc" ? npc!.name : target.kind === "companion" ? companion!.name : null;
    if (target.kind === "companion" && companion) {
      upsertCompanion(id, { ...companion, tokenImageUrl: url });
    }
    if (named) {
      const record = target.kind === "npc" ? npc : companionRecord;
      if (record) upsertNpc(id, { name: record.name, statblock: { tokenImageUrl: url } });
    }
    const unit = combat?.combatants?.find((c) =>
      target.kind === "hero" ? c.kind === "player" : named ? c.name.toLowerCase() === named.toLowerCase() : false
    );
    if (combat?.active && unit) {
      unit.tokenImageUrl = url;
      updateCampaign(id, { combatState: combat });
    }
  } else if (body.action === "set_gender" && body.gender && ["female", "male", "neutral"].includes(body.gender)) {
    saveCharacter({ ...bundle.character, gender: body.gender });
  } else if (body.action === "toggle_equip" && body.itemId) {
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
  } else if (body.action === "buy_item" && body.itemName && typeof body.priceGold === "number") {
    const cost = Math.max(0, Math.round(body.priceGold));
    if (bundle.character.gold < cost) {
      return NextResponse.json(
        { error: `No tienes suficiente oro (${bundle.character.gold} po disponibles, cuesta ${cost} po).` },
        { status: 400 }
      );
    }
    saveCampaignSnapshot(id, `Antes de comprar ${body.itemName}`);
    const nextChar = structuredClone(bundle.character);
    nextChar.gold -= cost;
    const lower = body.itemName.toLowerCase();
    const isPotion = /poci[oó]n|elixir|ant[ií]doto|ung[uü]ento/.test(lower);
    const isWeapon = /espada|arco|ballesta|daga|hacha|estoque|cimitarra|maza|lanza|bast[oó]n/.test(lower);
    const isArmor = /armadura|cota|escudo|placas|cuero/.test(lower);

    const existing = nextChar.inventory.find(
      (i) => i.name.toLowerCase() === body.itemName!.toLowerCase()
    );
    if (existing) {
      existing.quantity += 1;
    } else {
      const newItem: InventoryItem = {
        id: crypto.randomUUID(),
        name: body.itemName,
        type: isPotion ? "consumable" : isWeapon ? "weapon" : isArmor ? "armor" : "misc",
        quantity: 1,
        equipped: false,
        description: body.note || `Comprado en ${bundle.campaign.currentLocation}.`,
        ...(isPotion
          ? { effect: lower.includes("superior") ? "heal:4d4+4" : "heal:2d4+2" }
          : {}),
        ...(isWeapon
          ? {
              damageDice: /mandoble|hacha de guerra/.test(lower)
                ? "1d10"
                : /daga/.test(lower)
                  ? "1d4"
                  : "1d8",
              damageType: /arco|ballesta|estoque|daga/.test(lower) ? "perforante" : "cortante",
              attackAbility: /arco|ballesta|estoque|daga|cimitarra/.test(lower) ? "dex" : "str",
            }
          : {}),
        ...(isArmor
          ? lower.includes("escudo")
            ? { acBonus: 2 }
            : { acBase: lower.includes("placas") ? 18 : lower.includes("malla") ? 16 : 12, maxDexBonus: lower.includes("placas") || lower.includes("malla") ? 0 : null }
          : {}),
      };
      nextChar.inventory.push(newItem);
    }
    saveCharacter(nextChar);
    addMessage(
      id,
      "system",
      `🪙 Compras **${body.itemName}** por **${cost} po** en el mercado local (Oro restante: ${nextChar.gold} po).`,
      { stateChanges: [`-${cost} po`, `+ ${body.itemName}`] }
    );
  } else if (body.action === "sell_item" && body.itemId && typeof body.priceGold === "number") {
    const nextChar = structuredClone(bundle.character);
    const idx = nextChar.inventory.findIndex((i) => i.id === body.itemId);
    if (idx >= 0) {
      saveCampaignSnapshot(id, "Antes de vender objeto");
      const item = nextChar.inventory[idx];
      const gain = Math.max(1, Math.round(body.priceGold));
      if (item.quantity > 1) {
        item.quantity -= 1;
      } else {
        nextChar.inventory.splice(idx, 1);
      }
      nextChar.gold += gain;
      nextChar.ac = calculateArmorClass(nextChar);
      saveCharacter(nextChar);
      addMessage(
        id,
        "system",
        `🪙 Vendes **${item.name}** por **+${gain} po** (Oro total: ${nextChar.gold} po).`,
        { stateChanges: [`+${gain} po`, `- ${item.name}`] }
      );
    }
  } else if (body.action === "level_up") {
    saveCampaignSnapshot(id, `Antes de subir a nivel ${bundle.character.level + 1}`);
    const nextChar = structuredClone(bundle.character);
    nextChar.level += 1;
    const hpGain = Math.max(1, Math.round(body.hpGain ?? Math.ceil(nextChar.hitDieType / 2) + 1));
    nextChar.maxHp += hpGain;
    nextChar.currentHp += hpGain;
    nextChar.hitDiceMax = nextChar.level;
    nextChar.hitDiceCurrent = Math.min(nextChar.level, nextChar.hitDiceCurrent + 1);

    const changes: string[] = [`⭐ Nivel ${nextChar.level}`, `+${hpGain} PG Máx`];

    if (body.abilityIncrease && nextChar.abilities[body.abilityIncrease] !== undefined) {
      nextChar.abilities[body.abilityIncrease] = Math.min(
        20,
        nextChar.abilities[body.abilityIncrease] + 2
      );
      changes.push(`+2 ${body.abilityIncrease.toUpperCase()}`);
    }

    // Grant spell slot progression for spellcasters
    if (nextChar.spellcastingAbility || Object.keys(nextChar.spellSlots).length > 0) {
      const slotLevel = nextChar.level >= 5 ? "3" : nextChar.level >= 3 ? "2" : "1";
      const curSlot = nextChar.spellSlots[slotLevel] || { max: 0, current: 0 };
      nextChar.spellSlots[slotLevel] = {
        max: curSlot.max + 1,
        current: curSlot.current + 1,
      };
      changes.push(`+1 Espacio de Conjuro Nv.${slotLevel}`);
    }

    if (body.newSpell?.name) {
      nextChar.spells.push({
        ...body.newSpell,
        id: crypto.randomUUID(),
      });
      changes.push(`Nuevo conjuro: ${body.newSpell.name}`);
    }

    nextChar.ac = calculateArmorClass(nextChar);
    saveCharacter(nextChar);
    addMessage(
      id,
      "system",
      `🎉 **¡${nextChar.name} alcanza el Nivel ${nextChar.level}!** (${changes.join(" · ")})`,
      { stateChanges: changes }
    );
  } else if (body.action === "rest" && body.restType) {
    if (bundle.campaign.combatState.active) {
      return NextResponse.json({ error: "No puedes descansar en mitad de un combate." }, { status: 400 });
    }
    saveCampaignSnapshot(id, `Antes de descanso ${body.restType}`);
    const patched = applyCharacterPatch(bundle.character, {
      rest: body.restType,
    });
    const extraLog: string[] = [...patched.log];
    if (body.restType === "short") {
      // Wizards get spell slots back once per long rest (Arcane Recovery)
      const recovery = applyArcaneRecovery(patched.character);
      if (recovery.recovered.length) {
        patched.character = recovery.character;
        extraLog.push(`Recuperación Arcana: espacios de ${recovery.recovered.join(", ")}`);
      }
    }
    saveCharacter(patched.character);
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
