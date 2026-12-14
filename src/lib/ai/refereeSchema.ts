import { z } from "zod";
import { SKILLS } from "../srd5e";
import { CampaignBundle, SkillKey } from "../../types/game";
import { extractJsonObject } from "./providers";

export const VALID_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const VALID_SKILLS = Object.keys(SKILLS) as [SkillKey, ...SkillKey[]];
export const VALID_CONDITIONS = [
  "blinded",
  "charmed",
  "deafened",
  "frightened",
  "grappled",
  "incapacitated",
  "invisible",
  "paralyzed",
  "petrified",
  "poisoned",
  "prone",
  "restrained",
  "stunned",
  "unconscious",
  "bleeding",
] as const;

export const RefereeResponseSchema = z.object({
  requiresRoll: z.boolean().default(false),
  pendingRoll: z
    .object({
      kind: z
        .enum(["skill", "ability", "saving_throw", "attack", "damage", "initiative"])
        .default("skill"),
      label: z.string().default("Prueba de habilidad"),
      ability: z.enum(VALID_ABILITIES).optional(),
      skill: z.enum(VALID_SKILLS).optional(),
      dc: z.number().int().min(5).max(30).optional(),
      formula: z.string().optional(),
      advantage: z.enum(["normal", "advantage", "disadvantage"]).default("normal"),
      reason: z.string().default("Resultado incierto"),
    })
    .nullable()
    .optional(),
  stateUpdate: z
    .object({
      hpDelta: z.number().int().optional(),
      tempHp: z.number().int().optional(),
      goldDelta: z.number().int().optional(),
      xpDelta: z.number().int().optional(),
      spendSpellSlotLevel: z.number().int().min(1).max(9).optional(),
      addConditions: z.array(z.enum(VALID_CONDITIONS)).optional(),
      removeConditions: z.array(z.enum(VALID_CONDITIONS)).optional(),
      addItems: z
        .array(
          z.object({
            name: z.string(),
            type: z
              .enum(["weapon", "armor", "consumable", "quest", "misc"])
              .default("misc"),
            quantity: z.number().int().default(1),
            description: z.string().default(""),
            damageDice: z.string().optional(),
            damageType: z.string().optional(),
            effect: z.string().optional(),
          })
        )
        .optional(),
      removeItemNames: z.array(z.string()).optional(),
      rest: z.enum(["short", "long"]).optional(),
      locationChange: z
        .object({
          name: z.string(),
          region: z.string().optional(),
          dangerLevel: z
            .enum(["safe", "low", "medium", "high", "deadly"])
            .optional(),
          description: z.string().optional(),
        })
        .nullable()
        .optional(),
      inWorldTime: z.string().optional(),
      combatAction: z.enum(["none", "start", "update", "end"]).default("none"),
      surprisedSide: z.enum(["none", "enemies", "player"]).default("none"),
      battlemapBiome: z
        .enum([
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
        ])
        .optional(),
      battlemapProps: z
        .array(
          z.object({
            type: z.enum([
              "table",
              "barrel",
              "crate",
              "pillar",
              "wall",
              "tree",
              "rock",
              "campfire",
              "brazier",
              "balcony",
              "water",
              "cart",
              "altar",
            ]),
            // Legacy: coordinates are ignored, only the type is used as a hint of what the place contains
            x: z.number().default(0),
            y: z.number().default(0),
            label: z.string().optional(),
          })
        )
        .optional(),
      battlemapFeatures: z.array(z.string()).max(16).optional(),
      battlemapArea: z.string().optional(),
      combatantMoves: z
        .array(
          z.object({
            name: z.string(),
            toFeature: z.string().optional(),
            toward: z.string().optional(),
            x: z.number().int().optional(),
            y: z.number().int().optional(),
          })
        )
        .max(8)
        .optional(),
      mapChanges: z
        .array(
          z.object({
            target: z.string(),
            near: z.string().optional(),
            effect: z.enum(["destroy", "ignite", "topple", "extinguish", "grease", "flood", "rubble"]),
          })
        )
        .max(8)
        .optional(),
      spawnEnemies: z
        .array(
          z.object({
            name: z.string(),
            maxHp: z.number().int().min(1).max(500).default(12),
            ac: z.number().int().min(8).max(25).default(12),
            zone: z.enum(["melee", "near", "far"]).default("near"),
            attackBonus: z.number().int().default(3),
            damageDice: z.string().default("1d6+1"),
            notes: z.string().optional(),
            /** Identical enemies as one entry: "Cultista" x6 becomes Cultista 1…6. */
            count: z.number().int().min(1).max(30).optional(),
            /** Where they stand, in the words of the scene: "altar", "escalinata", "barra". */
            near: z.string().optional(),
            /** What they carry and wear, as the scene describes it: "daga ceremonial", "túnica roja". */
            equipment: z.array(z.string()).optional(),
            /** Special qualities: "Resistente al fuego", "Regeneración: recupera 10 PG por turno". */
            traits: z.array(z.string()).optional(),
            creatureType: z.string().optional(),
          })
        )
        .optional(),
      spawnAllies: z
        .array(
          z.object({
            name: z.string(),
            maxHp: z.number().int().min(1).max(500).default(20),
            ac: z.number().int().min(8).max(25).default(14),
            zone: z.enum(["melee", "near", "far"]).default("near"),
            attackBonus: z.number().int().default(4),
            damageDice: z.string().default("1d8+2"),
            notes: z.string().optional(),
          })
        )
        .optional(),
      enemyUpdates: z
        .array(
          z.object({
            name: z.string(),
            hpDelta: z.number().int().optional(),
            zone: z.enum(["melee", "near", "far"]).optional(),
            addConditions: z.array(z.enum(VALID_CONDITIONS)).optional(),
          })
        )
        .optional(),
      npcsUpsert: z
        .array(
          z.object({
            name: z.string(),
            title: z.string().optional(),
            dispositionDelta: z.number().int().optional(),
            trustDelta: z.number().int().optional(),
            affectionDelta: z.number().int().optional(),
            fearDelta: z.number().int().optional(),
            respectDelta: z.number().int().optional(),
            status: z.enum(["alive", "dead", "missing", "unknown"]).optional(),
            location: z.string().optional(),
            description: z.string().optional(),
            agenda: z.string().optional(),
            secrets: z.string().optional(),
            statblock: z
              .object({
                maxHp: z.number().int().min(1).max(500).optional(),
                ac: z.number().int().min(8).max(25).optional(),
                attackBonus: z.number().int().optional(),
                damageDice: z.string().optional(),
                role: z.string().optional(),
              })
              .optional(),
            addMemory: z
              .object({
                summary: z.string(),
                impact: z.enum(["positive", "negative", "neutral", "fear"]).default("neutral"),
              })
              .optional(),
          })
        )
        .optional(),
      settlementUpdate: z
        .object({
          name: z.string(),
          populationSize: z.string().optional(),
          orderDelta: z.number().int().optional(),
          prosperityDelta: z.number().int().optional(),
          guardAlertDelta: z.number().int().optional(),
          reputationDelta: z.number().int().optional(),
          addFactions: z.array(z.string()).optional(),
          addRumor: z
            .object({
              text: z.string(),
              heat: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
            })
            .optional(),
        })
        .nullable()
        .optional(),
      questsUpsert: z
        .array(
          z.object({
            title: z.string(),
            status: z
              .enum(["unoffered", "offered", "active", "completed", "failed", "declined"])
              .optional(),
            description: z.string().optional(),
            objectives: z
              .array(z.object({ text: z.string(), done: z.boolean() }))
              .optional(),
            addObjective: z.string().optional(),
            completeObjective: z.string().optional(),
          })
        )
        .optional(),
      clocksUpsert: z
        .array(
          z.object({
            title: z.string(),
            segments: z.number().int().min(2).max(12).optional(),
            delta: z.number().int().optional(),
            hidden: z.boolean().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),
      dmNotesAppend: z.string().optional(),
      mechanicalSummary: z.string().default(""),
    })
    .optional(),
});

export function stripNullValues(val: unknown): unknown {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val)) {
    return val.map(stripNullValues).filter((v) => v !== undefined);
  }
  if (typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const cleaned = stripNullValues(v);
      if (cleaned !== undefined) out[k] = cleaned;
    }
    return out;
  }
  return val;
}

/** Lowercase + strip accents (ñ→n, ü→u) so ASCII \\b word boundaries work on Spanish text. */
export function normalizeForIntent(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Verb forms are matched on accent-stripped text. Stems take any suffix only when the stem
// itself is unambiguous (apuñalar, acuchillar, emboscar...); short verbs list explicit forms so
// "mato el rato" or "matorral" never count as attacks.
const ATTACK_VERBS =
  /\b(?:atac(?:o|ar|arle|arlo|arla|a|as|amos|ando)|lanzo un ataque|apunal\w*|acuchill\w*|degoll\w*|deguell\w*|traicion\w*|embosc\w*|estrangul\w*|ensart\w*|decapit\w*|golpe(?:o|ar|arle|arlo|arla)|dispar(?:o|ar|arle|arla|arlo)|asest(?:o|ar)|raj(?:o|ar|arle)|clav(?:o|ar|arle)|mat(?:o|ar|arle|arlo|arla)|me abalanzo|le doy de (?:h?ostias|punetazos|golpes)|corto el cuello|le corto|carg(?:o|ar) contra)\b/;

const AMBUSH_MARKERS =
  /\b(?:traicion\w*|espalda|sorpresa|embosc\w*|desprevenid\w*|sigilo\w*|cuello|ocult\w*|sin que se de cuenta|por detras)\b/;

// A personal target after the verb: "a/al/contra (el|la|ese...) <noun>"
const TARGET_PHRASE =
  /\b(?:a|al|contra)\s+(?:(?:el|la|los|las|un|una|ese|esa|este|esta|aquel|aquella|mi|su)\s+)?([a-z]{3,})/;

const NON_PERSON_TARGETS = new Set([
  "mesa", "puerta", "pared", "suelo", "barra", "rato", "tiempo", "aire", "cerradura", "caja", "cofre",
]);

const NAME_STOPWORDS = new Set(["lord", "lady", "capitan", "senor", "senora", "maese", "hermano", "hermana", "del", "los", "las", "the"]);

export function detectHostileAttackIntent(
  actionText: string,
  npcs: CampaignBundle["npcs"],
  combatActive: boolean
): { targetName: string; isSurpriseAmbush: boolean } | null {
  const norm = normalizeForIntent(actionText);
  if (!ATTACK_VERBS.test(norm)) return null;

  const isSurpriseAmbush = !combatActive && AMBUSH_MARKERS.test(norm);

  // 1. A known living NPC named in the action (whole-word match on any distinctive name part)
  for (const npc of npcs) {
    if (npc.status !== "alive") continue;
    const parts = normalizeForIntent(npc.name)
      .split(/[^a-z0-9]+/)
      .filter((p) => p.length >= 3 && !NAME_STOPWORDS.has(p));
    if (parts.some((p) => new RegExp(`\\b${p}\\b`).test(norm))) {
      return { targetName: npc.name, isSurpriseAmbush };
    }
  }

  // 2. In active combat the target is resolved against the existing combatants later
  if (combatActive) return { targetName: "Enemigo", isSurpriseAmbush };

  // 3. Outside combat only start a fight when there is an explicit personal target
  const target = norm.match(TARGET_PHRASE)?.[1];
  if (!target || NON_PERSON_TARGETS.has(target)) return null;
  return { targetName: target.charAt(0).toUpperCase() + target.slice(1), isSurpriseAmbush };
}

export function parseRefereeLenient(rawText: string): RefereeOutput | null {
  const rawObj = extractJsonObject(rawText);
  if (!rawObj) return null;
  const cleaned = stripNullValues(rawObj) as Record<string, unknown>;
  const full = RefereeResponseSchema.safeParse(cleaned);
  if (full.success) return full.data;

  // Fallback partial recovery so one bad optional nested field NEVER drops requiresRoll or combatAction!
  const requiresRoll = Boolean(cleaned.requiresRoll);
  const pendingParsed = cleaned.pendingRoll
    ? RefereeResponseSchema.shape.pendingRoll.safeParse(cleaned.pendingRoll)
    : null;
  const stateParsed = cleaned.stateUpdate
    ? RefereeResponseSchema.shape.stateUpdate.safeParse(cleaned.stateUpdate)
    : null;

  let recoveredState = stateParsed?.success ? stateParsed.data : undefined;
  if (!recoveredState && cleaned.stateUpdate && typeof cleaned.stateUpdate === "object") {
    const su = cleaned.stateUpdate as Record<string, unknown>;
    const sanitizeUnits = (arr: unknown) => {
      if (!Array.isArray(arr)) return undefined;
      const valid = arr
        .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === "object" && typeof (u as Record<string, unknown>).name === "string"))
        .map((u) => ({
          name: String(u.name),
          maxHp: typeof u.maxHp === "number" ? Math.max(1, Math.min(500, Math.round(u.maxHp))) : 14,
          ac: typeof u.ac === "number" ? Math.max(8, Math.min(25, Math.round(u.ac))) : 12,
          zone: (u.zone === "melee" || u.zone === "near" || u.zone === "far" ? u.zone : "near") as "melee" | "near" | "far",
          attackBonus: typeof u.attackBonus === "number" ? Math.round(u.attackBonus) : 3,
          damageDice: typeof u.damageDice === "string" ? u.damageDice : "1d6+1",
          notes: typeof u.notes === "string" ? u.notes : undefined,
          count: typeof u.count === "number" ? Math.max(1, Math.min(30, Math.round(u.count))) : undefined,
          near: typeof u.near === "string" && u.near.trim() ? u.near.trim() : undefined,
          equipment: Array.isArray(u.equipment) ? u.equipment.filter((x): x is string => typeof x === "string").slice(0, 8) : undefined,
          traits: Array.isArray(u.traits) ? u.traits.filter((x): x is string => typeof x === "string").slice(0, 6) : undefined,
          creatureType: typeof u.creatureType === "string" ? u.creatureType : undefined,
        }));
      return valid.length ? valid : undefined;
    };
    recoveredState = {
      combatAction:
        su.combatAction === "start" || su.combatAction === "update" || su.combatAction === "end"
          ? su.combatAction
          : "none",
      surprisedSide:
        su.surprisedSide === "enemies" || su.surprisedSide === "player"
          ? su.surprisedSide
          : "none",
      spawnEnemies: sanitizeUnits(su.spawnEnemies),
      spawnAllies: sanitizeUnits(su.spawnAllies),
      mechanicalSummary: typeof su.mechanicalSummary === "string" ? su.mechanicalSummary : "",
      battlemapFeatures: Array.isArray(su.battlemapFeatures)
        ? su.battlemapFeatures.filter((f): f is string => typeof f === "string").slice(0, 16)
        : undefined,
      combatantMoves: RefereeResponseSchema.shape.stateUpdate.unwrap().shape.combatantMoves.safeParse(su.combatantMoves).data,
      mapChanges: RefereeResponseSchema.shape.stateUpdate.unwrap().shape.mapChanges.safeParse(su.mapChanges).data,
      hpDelta: typeof su.hpDelta === "number" ? Math.round(su.hpDelta) : undefined,
      goldDelta: typeof su.goldDelta === "number" ? Math.round(su.goldDelta) : undefined,
      xpDelta: typeof su.xpDelta === "number" ? Math.round(su.xpDelta) : undefined,
    };
  }

  return {
    requiresRoll,
    pendingRoll: pendingParsed?.success ? pendingParsed.data : undefined,
    stateUpdate: recoveredState,
  };
}

export type RefereeOutput = z.infer<typeof RefereeResponseSchema>;

/**
 * JSON Schema sent to providers that support structured output (Gemini `responseJsonSchema`,
 * LM Studio / Ollama `response_format.json_schema`). It is intentionally loose — enums only where
 * a wrong value would break the game loop — and the Zod schema above stays the real validator.
 */
const looseObjectArray = { type: "array", items: { type: "object" } } as const;
const looseObject = { type: "object" } as const;
const int = { type: "integer" } as const;
const str = { type: "string" } as const;

export const REFEREE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    requiresRoll: { type: "boolean" },
    pendingRoll: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["skill", "ability", "saving_throw", "attack", "damage", "initiative"] },
        label: str,
        ability: { type: "string", enum: [...VALID_ABILITIES] },
        skill: { type: "string", enum: [...VALID_SKILLS] },
        dc: int,
        formula: str,
        advantage: { type: "string", enum: ["normal", "advantage", "disadvantage"] },
        reason: str,
      },
    },
    stateUpdate: {
      type: "object",
      properties: {
        hpDelta: int,
        tempHp: int,
        goldDelta: int,
        xpDelta: int,
        spendSpellSlotLevel: int,
        addConditions: { type: "array", items: { type: "string", enum: [...VALID_CONDITIONS] } },
        removeConditions: { type: "array", items: { type: "string", enum: [...VALID_CONDITIONS] } },
        addItems: looseObjectArray,
        removeItemNames: { type: "array", items: str },
        rest: { type: "string", enum: ["short", "long"] },
        locationChange: looseObject,
        inWorldTime: str,
        combatAction: { type: "string", enum: ["none", "start", "update", "end"] },
        surprisedSide: { type: "string", enum: ["none", "enemies", "player"] },
        battlemapBiome: str,
        battlemapProps: looseObjectArray,
        battlemapFeatures: { type: "array", items: str },
        battlemapArea: str,
        combatantMoves: looseObjectArray,
        mapChanges: looseObjectArray,
        spawnEnemies: looseObjectArray,
        spawnAllies: looseObjectArray,
        enemyUpdates: looseObjectArray,
        npcsUpsert: looseObjectArray,
        settlementUpdate: looseObject,
        questsUpsert: looseObjectArray,
        clocksUpsert: looseObjectArray,
        dmNotesAppend: str,
        mechanicalSummary: str,
      },
    },
  },
  required: ["requiresRoll"],
};
