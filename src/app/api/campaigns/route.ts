import { NextRequest, NextResponse } from "next/server";
import { forgeDeepWorldForCampaign, WorldScale } from "@/lib/ai/worldForge";
import {
  createCampaignWithCharacter,
  getCampaignBundle,
  listCampaigns,
  upsertLocation,
  upsertQuest,
} from "@/lib/db";
import {
  buildForgottenRealmsCanonBible,
  FORGOTTEN_REALMS_CITIES,
} from "@/lib/forgottenRealms";
import { abilityModifier, calculateArmorClass } from "@/lib/rules";
import { BACKGROUNDS, CLASSES, RACES, SETTING_PRESETS } from "@/lib/srd5e";
import {
  AbilityKey,
  CharacterGender,
  CampaignLethality,
  CampaignTone,
  Character,
  ContentRating,
  SkillKey,
} from "@/types/game";
import { genderRule } from "@/lib/gender";
import { forgePersonalQuest } from "@/lib/ai/personalQuest";
import { queueSceneUpdate } from "@/lib/ai/campaignFlow";

export async function GET() {
  try {
    const campaigns = listCampaigns();
    return NextResponse.json({ campaigns });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error listando campañas" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      title: string;
      settingPresetId?: string;
      customSetting?: string;
      customWorldSummary?: string;
      customStartingLocation?: string;
      customOpeningHook?: string;
      tone: CampaignTone;
      lethality: CampaignLethality;
      contentRating: ContentRating;
      deepForge?: boolean;
      worldScale?: WorldScale;
      character: {
        name: string;
        raceId: string;
        classId: string;
        backgroundId: string;
        alignment: string;
        gender?: CharacterGender;
        abilities: Record<AbilityKey, number>;
        backstory: string;
        appearance: string;
      };
    };

    const race = RACES.find((r) => r.id === body.character.raceId) || RACES[0];
    const cls = CLASSES.find((c) => c.id === body.character.classId) || CLASSES[0];
    const bg =
      BACKGROUNDS.find((b) => b.id === body.character.backgroundId) || BACKGROUNDS[0];
    const preset = SETTING_PRESETS.find((p) => p.id === body.settingPresetId);

    const campaignId = crypto.randomUUID();
    const finalAbilities: Record<AbilityKey, number> = {
      str: (body.character.abilities.str || 10) + (race.bonuses.str || 0),
      dex: (body.character.abilities.dex || 10) + (race.bonuses.dex || 0),
      con: (body.character.abilities.con || 10) + (race.bonuses.con || 0),
      int: (body.character.abilities.int || 10) + (race.bonuses.int || 0),
      wis: (body.character.abilities.wis || 10) + (race.bonuses.wis || 0),
      cha: (body.character.abilities.cha || 10) + (race.bonuses.cha || 0),
    };

    const conMod = abilityModifier(finalAbilities.con);
    const maxHp = Math.max(4, cls.hitDie + conMod);

    const skillSet = new Set<SkillKey>([...cls.recommendedSkills, ...bg.skills]);

    const character: Character = {
      id: crypto.randomUUID(),
      campaignId,
      name: body.character.name.trim() || "Aventurero Sin Nombre",
      race: race.name,
      className: cls.name,
      background: bg.name,
      alignment: body.character.alignment || "Caótico Neutral",
      gender: ["female", "male", "neutral"].includes(body.character.gender ?? "") ? body.character.gender : undefined,
      level: 1,
      xp: 0,
      abilities: finalAbilities,
      maxHp,
      currentHp: maxHp,
      tempHp: 0,
      ac: 10,
      speed: race.speed,
      hitDieType: cls.hitDie,
      hitDiceMax: 1,
      hitDiceCurrent: 1,
      savingThrowProficiencies: cls.savingThrows,
      skillProficiencies: Array.from(skillSet),
      expertise: cls.id === "rogue" ? ["stealth", "sleight_of_hand"] : [],
      conditions: [],
      gold: bg.gold,
      inventory: cls.startingEquipment.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
      })),
      spells: cls.startingSpells.map((sp) => ({
        ...sp,
        id: crypto.randomUUID(),
      })),
      spellSlots: structuredClone(cls.startingSlots),
      spellcastingAbility: cls.spellcastingAbility,
      features: [...race.features, ...cls.features],
      backstory: body.character.backstory || "",
      appearance: body.character.appearance || "",
    };
    character.ac = calculateArmorClass(character);

    const settingName =
      body.customSetting?.trim() || preset?.name || "Mundo de Fantasía";
    const worldSummary =
      body.customWorldSummary?.trim() ||
      preset?.summary ||
      "Tierras peligrosas llenas de acero, magia y ambición.";
    const startingLocation =
      body.customStartingLocation?.trim() ||
      preset?.startingLocation ||
      "Posada del Cruce";
    const openingHook =
      body.customOpeningHook?.trim() ||
      preset?.openingHook ||
      "La noche cae sobre el camino mientras te preparas para dar tu primer paso.";

    const isForgottenRealms = body.settingPresetId === "forgotten_realms";
    const startTime = isForgottenRealms ? "1494 CV · 1 de Tarsakh, Anochecer" : "Día 1 — Anochecer";

    // The hero's own quest, from their backstory: a goal from turn one and a first lead in the opening scene.
    const personalQuest = await forgePersonalQuest(character, {
      setting: settingName,
      worldSummary,
      startingLocation,
      tone: body.tone || preset?.tone || "grimdark",
      openingHook,
    });

    // With the deep forge, its own opening scene (phase 5) carries the first lead; keep the first message short.
    const openingMessage = body.deepForge
      ? `**${startingLocation}** — *${startTime}*\n\n${openingHook}`
      : `**${startingLocation}** — *${startTime}*\n\n${personalQuest.openingScene}`;
    const initialDmNotes = isForgottenRealms
      ? `${buildForgottenRealmsCanonBible()}\n\nPersonaje: ${character.name} (${character.alignment}). ${genderRule(character.gender)} Trasfondo: ${character.backstory || bg.description}`
      : `Inicio de campaña. Personaje: ${character.name} (${character.alignment}). ${genderRule(character.gender)} Trasfondo: ${character.backstory || bg.description}`;

    let bundle = createCampaignWithCharacter({
      campaign: {
        id: campaignId,
        title: body.title.trim() || `Crónica de ${character.name}`,
        setting: settingName,
        tone: body.tone || preset?.tone || "grimdark",
        lethality: body.lethality || "balanced",
        contentRating: body.contentRating || "mature_dark",
        worldSummary,
        currentLocation: startingLocation,
        inWorldTime: startTime,
        dmNotes: initialDmNotes,
      },
      character,
      openingMessage,
    });

    // Read the opening scene into the scene state now, so the first action and OOC questions already know it.
    if (!body.deepForge) queueSceneUpdate(campaignId, openingMessage);

    upsertQuest(campaignId, {
      title: personalQuest.title,
      status: "active",
      description: personalQuest.description,
      objectives: [{ text: personalQuest.firstObjective, done: false }],
      personal: true,
      secret: personalQuest.secret,
    });
    bundle = getCampaignBundle(campaignId) || bundle;

    // If Forgotten Realms is selected, immediately seed ALL 10 canonical cities of Faerûn!
    if (isForgottenRealms) {
      FORGOTTEN_REALMS_CITIES.forEach((city, idx) => {
        upsertLocation(campaignId, {
          name: city.name,
          region: city.region,
          dangerLevel: city.dangerLevel,
          description: city.description,
          populationSize: city.populationSize,
          governor: city.governor,
          economy: city.economy,
          shopItems: city.shopItems,
          connectedTo: city.connectedTo,
          discovered: idx === 0,
          orderDelta: city.orderLevel - 55,
          prosperityDelta: city.prosperity - 50,
          guardAlertDelta: city.guardAlert - 15,
          addFactions: city.factions,
          addRumor: city.rumors[0] ? { text: city.rumors[0], heat: 1 } : undefined,
        });
      });
      bundle = getCampaignBundle(campaignId) || bundle;
    }

    if (body.deepForge) {
      const enc = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event: string, data: unknown) => {
            controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          };
          try {
            const forgedBundle = await forgeDeepWorldForCampaign(
              campaignId,
              {
                onProgress: (progress) => send("progress", progress),
              },
              body.worldScale || "medium"
            );
            const opening = [...forgedBundle.messages].reverse().find((m) => m.role === "assistant");
            if (opening) queueSceneUpdate(campaignId, opening.content);
            send("done", { bundle: forgedBundle });
          } catch (err) {
            send("error", {
              error: err instanceof Error ? err.message : "Error forjando el mundo",
              bundle,
            });
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    return NextResponse.json({ bundle }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando campaña" },
      { status: 500 }
    );
  }
}
