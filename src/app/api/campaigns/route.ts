import { NextRequest, NextResponse } from "next/server";
import { createCampaignWithCharacter, listCampaigns } from "@/lib/db";
import { abilityModifier, calculateArmorClass } from "@/lib/rules";
import { BACKGROUNDS, CLASSES, RACES, SETTING_PRESETS } from "@/lib/srd5e";
import {
  AbilityKey,
  CampaignLethality,
  CampaignTone,
  Character,
  ContentRating,
  SkillKey,
} from "@/types/game";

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
      character: {
        name: string;
        raceId: string;
        classId: string;
        backgroundId: string;
        alignment: string;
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

    const openingMessage = `**${startingLocation}** — *Día 1, Anochecer*\n\n${openingHook}\n\nEres **${character.name}** (${character.race} ${character.className}, ${character.alignment}). ¿Cuál es tu primer movimiento?`;

    const bundle = createCampaignWithCharacter({
      campaign: {
        id: campaignId,
        title: body.title.trim() || `Crónica de ${character.name}`,
        setting: settingName,
        tone: body.tone || preset?.tone || "grimdark",
        lethality: body.lethality || "balanced",
        contentRating: body.contentRating || "mature_dark",
        worldSummary,
        currentLocation: startingLocation,
        inWorldTime: "Día 1 — Anochecer",
        dmNotes: `Inicio de campaña. Personaje: ${character.name} (${character.alignment}). Trasfondo: ${character.backstory || bg.description}`,
      },
      character,
      openingMessage,
    });

    return NextResponse.json({ bundle }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Error creando campaña" },
      { status: 500 }
    );
  }
}
