import { z } from "zod";
import {
  addChapter,
  addMessage,
  EMPTY_COMBAT,
  getCampaignBundle,
  getSettings,
  saveCampaignSnapshot,
  saveCharacter,
  saveLocationsBatch,
  searchCampaignMemoryFTS,
  updateCampaign,
  upsertClock,
  upsertLocation,
  upsertNpc,
  upsertQuest,
} from "@/lib/db";
import {
  buildExtractiveChapterSummary,
  scoreLongTermMessages,
} from "@/lib/memory";
import {
  abilityModifier,
  applyCharacterPatch,
  formatMod,
  getPassivePerception,
  proficiencyBonus,
  randomDie,
  resolvePendingRoll,
} from "@/lib/rules";
import {
  advanceInitiativeToPlayerTurn,
  classifyCombatChatIntent,
  computeEnemyMorale,
  executePlayerCombatMove,
  executePlayerGridMove,
  executePlayerMove,
  executePlayerWeaponAttack,
  FRESH_ECONOMY,
  normalizeEconomy,
  startCombatEncounter,
} from "@/lib/combatEngine";
import {
  ensureBattlemapAndPositions,
  findNearestOpenTile,
  generateProceduralBattlemap,
  syncZoneFromGrid,
} from "@/lib/battlemap";
import {
  buildInformationFogNpcSection,
  getSettlementModifiers,
  resolveEnemyStatblockFromNpc,
  simulateWorldTick,
} from "@/lib/simulation";
import { ABILITY_LABELS, SKILLS } from "@/lib/srd5e";
import {
  AdvantageMode,
  BattlemapBiome,
  CampaignBundle,
  Combatant,
  CombatState,
  CombatZone,
  ConditionKey,
  PendingRoll,
  RollResult,
  SkillKey,
} from "@/types/game";
import { callLLM, callLLMStream, extractJsonObject, LLMMessage } from "./providers";

const VALID_ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
const VALID_SKILLS = Object.keys(SKILLS) as [SkillKey, ...SkillKey[]];
const VALID_CONDITIONS = [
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

const RefereeResponseSchema = z.object({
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
            status: z.enum(["active", "completed", "failed"]).optional(),
            description: z.string().optional(),
            objectives: z
              .array(z.object({ text: z.string(), done: z.boolean() }))
              .optional(),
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

function stripNullValues(val: unknown): unknown {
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

export function detectHostileAttackIntent(
  actionText: string,
  npcs: CampaignBundle["npcs"],
  combatActive: boolean
): { targetName: string; isSurpriseAmbush: boolean } | null {
  const lower = actionText.toLowerCase();
  const attackVerbs =
    /\b(ataco|atacar|apuñal|apunal|clavo|clavar|corto el cuello|degoll|degüell|golpeo|golpear|disparo|disparar|traicion|embosc|asesto|asestar|rajo|rajar|mato|matar|acuchill|lanzo un ataque|le doy de hostias|le doy de ostias|me abalanzo)\b/i;
  if (!attackVerbs.test(lower)) return null;

  const isSurpriseAmbush =
    !combatActive &&
    /\b(traicion|espalda|sorpresa|embosc|desprevenid|sigilo|cuello|ocult|sin que se de cuenta|por detrás|por detras)\b/i.test(
      lower
    );

  // Match against any known living NPC mentioned in the action text
  for (const npc of npcs) {
    if (npc.status !== "alive") continue;
    const parts = npc.name
      .toLowerCase()
      .split(/\s+/)
      .filter((p) => p.length >= 3);
    if (parts.some((p) => lower.includes(p))) {
      return { targetName: npc.name, isSurpriseAmbush };
    }
  }

  return { targetName: "Enemigo", isSurpriseAmbush };
}

function parseRefereeLenient(rawText: string): RefereeOutput | null {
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

type RefereeOutput = z.infer<typeof RefereeResponseSchema>;

function buildWorldSnapshot(bundle: CampaignBundle, queryHint = ""): string {
  const { campaign, character, companions, npcs, quests, clocks, chapters } = bundle;
  const prof = proficiencyBonus(character.level);
  const statsLine = (Object.keys(ABILITY_LABELS) as Array<keyof typeof ABILITY_LABELS>)
    .map(
      (k) =>
        `${ABILITY_LABELS[k].short} ${character.abilities[k]} (${formatMod(abilityModifier(character.abilities[k]))})`
    )
    .join(" | ");

  const equipped = character.inventory
    .filter((i) => i.equipped)
    .map((i) => `${i.name}${i.damageDice ? ` (${i.damageDice})` : ""}`)
    .join(", ");

  const bag = character.inventory
    .filter((i) => !i.equipped)
    .map((i) => `${i.name} x${i.quantity}`)
    .join(", ");

  const slots = Object.entries(character.spellSlots)
    .map(([lvl, s]) => `Nv.${lvl}: ${s.current}/${s.max}`)
    .join(", ");

  const spellsList = character.spells.map((s) => `${s.name} (Nv.${s.level})`).join(", ");

  const combatText = campaign.combatState.active
    ? `COMBATE ACTIVO (Ronda ${campaign.combatState.round} | Turno actual: ${campaign.combatState.combatants[campaign.combatState.turnIndex]?.name || "?"}):\n` +
      campaign.combatState.combatants
        .map(
          (c, i) =>
            `${i === campaign.combatState.turnIndex ? "▶ " : "- "}[${c.kind.toUpperCase()}] ${c.name}: PG ${c.currentHp}/${c.maxHp}, CA ${c.ac}${c.cover ? " (+2 Cobertura)" : ""}, Zona: ${c.zone}, Ini ${c.initiative}${c.surprised ? ", SORPRENDIDO" : ""}${c.dodging ? ", ESQUIVANDO" : ""}${c.hidden ? ", OCULTO" : ""}${c.morale ? `, Moral: ${c.morale}` : ""}${c.conditions.length ? `, Estados: ${c.conditions.join(",")}` : ""}`
        )
        .join("\n") +
      (campaign.combatState.terrainFeatures?.length
        ? `\nEntorno táctico: ${campaign.combatState.terrainFeatures
            .map((t) => `${t.name} [${t.zone}]: ${t.effect}`)
            .join(" | ")}`
        : "")
    : "Fuera de combate.";

  const npcsText = buildInformationFogNpcSection(npcs, campaign.currentLocation);

  const currentLocRecord = bundle.locations.find(
    (l) => l.name.toLowerCase() === campaign.currentLocation.toLowerCase()
  ) || bundle.locations[0];

  const settlementMods = currentLocRecord
    ? getSettlementModifiers(currentLocRecord)
    : null;

  const settlementText = currentLocRecord
    ? `${currentLocRecord.name} (${currentLocRecord.populationSize}) | Reputación del jugador: ${currentLocRecord.reputation} | Alerta guardia: ${currentLocRecord.guardAlert}/100 | Orden: ${currentLocRecord.orderLevel}/100 | Prosperidad: ${currentLocRecord.prosperity}/100 | ${settlementMods?.priceLabel || ""}${
        currentLocRecord.factions.length
          ? ` | Facciones: ${currentLocRecord.factions.join(", ")}`
          : ""
      }${
        settlementMods?.mechanicalHints.length
          ? `\nEfectos activos del asentamiento: ${settlementMods.mechanicalHints.join(" ")}`
          : ""
      }${
        currentLocRecord.rumors.length
          ? `\nRumores circulando: ${currentLocRecord.rumors
              .slice(-4)
              .map((r) => `"${r.text}"`)
              .join(" · ")}`
          : ""
      }`
    : `${campaign.currentLocation} (Sin datos detallados aún)`;

  const questsText =
    quests
      .filter((q) => q.status === "active")
      .map((q) => `- ${q.title}: ${q.description}`)
      .join("\n") || "Sin misiones activas registradas.";

  const clocksText =
    clocks
      .map(
        (c) =>
          `- ${c.title}: ${c.filled}/${c.segments}${c.hidden ? " [OCULTO]" : ""} (${c.description})`
      )
      .join("\n") || "Sin relojes activos.";

  const companionsText = companions.length
    ? companions
        .map(
          (c) =>
            `- ${c.name} (${c.role}): PG ${c.currentHp}/${c.maxHp}, CA ${c.ac}, Lealtad ${c.loyalty}`
        )
        .join("\n")
    : "Viajas solo.";

  const chaptersText = chapters?.length
    ? chapters
        .slice(-5)
        .map((ch) => `- ${ch.title} (${ch.inWorldTime}): ${ch.summary}`)
        .join("\n")
    : "";

  // Long-term memory retrieval (FTS5 first, fallback to keyword scoring over older turns)
  let retrievedMemories: string[] = [];
  if (queryHint && bundle.messages.length > 14) {
    const recentIds = new Set(bundle.messages.slice(-14).map((m) => m.id));
    retrievedMemories = searchCampaignMemoryFTS(
      campaign.id,
      queryHint,
      recentIds,
      3
    );
    if (retrievedMemories.length === 0) {
      retrievedMemories = scoreLongTermMessages(bundle.messages, queryHint, 14, 3).map(
        (m) => m.excerpt
      );
    }
  }

  return `=== ESTADO ACTUAL DE LA CAMPAÑA ===
Campaña: ${campaign.title} | Mundo: ${campaign.setting}
Tono: ${campaign.tone} | Letalidad: ${campaign.lethality} | Clasificación: ${campaign.contentRating}
Ubicación actual: ${campaign.currentLocation} | Tiempo: ${campaign.inWorldTime}
Resumen del mundo: ${campaign.worldSummary}
Notas secretas del DM: ${campaign.dmNotes || "Ninguna todavía."}

=== PERSONAJE JUGADOR ===
${character.name} — ${character.race} ${character.className} Nv.${character.level} (${character.alignment}, ${character.background})
${character.backstory ? `Trasfondo y matices del personaje: ${character.backstory}\n` : ""}PG: ${character.currentHp}/${character.maxHp} (Temp: ${character.tempHp}) | CA: ${character.ac} | Competencia: +${prof} | Percepción Pasiva: ${getPassivePerception(character)} | Oro: ${character.gold} po
Atributos: ${statsLine}
Estados activos: ${character.conditions.length ? character.conditions.join(", ") : "Ninguno"}
Equipado: ${equipped || "Nada"}
Mochila: ${bag || "Vacía"}
Conjuros: ${spellsList || "Ninguno"} | Espacios: ${slots || "N/A"}
Compañeros:
${companionsText}

=== COMBATE ===
${combatText}

=== ASENTAMIENTO / POBLACIÓN ACTUAL ===
${settlementText}

=== PNJs CONOCIDOS (NIEBLA DE INFORMACIÓN: cada PNJ solo sabe sus recuerdos o lo presente) ===
${npcsText}

=== MISIONES ACTIVAS ===
${questsText}

=== RELOJES DE AMENAZA / TRAMA ===
${clocksText}${
    chaptersText ? `\n\n=== CRÓNICA DE CAPÍTULOS ANTERIORES ===\n${chaptersText}` : ""
  }${
    retrievedMemories.length
      ? `\n\n=== RECUERDOS RECUPERADOS DE SESIONES ANTERIORES ===\n${retrievedMemories
          .map((m) => `• ${m}`)
          .join("\n")}`
      : ""
  }`;
}

function toneInstructions(bundle: CampaignBundle): string {
  const { tone, lethality, contentRating } = bundle.campaign;
  const toneMap: Record<string, string> = {
    classic_fantasy:
      "Fantasía épica clásica de D&D: aventura, misterio, peligro real y sentido de maravilla.",
    grimdark:
      "Fantasía oscura cruda (estilo Berserk / The Witcher / Dark Souls): barro, acero, moral gris, traiciones y consecuencias sangrientas.",
    political_intrigue:
      "Intriga urbana y conspiración: dobles intenciones, facciones, venenos, chantajes y secretos.",
    villain_conquest:
      "Campaña de villano / conquista oscura (estilo Baldur's Gate 3 Dark Urge): el jugador puede ser cruel, ambicioso, tiránico o caótico; el mundo reacciona con miedo, resistencia, cazarrecompensas o pactos oscuros.",
    dark_comedy:
      "Fantasía irreverente y humor negro afilado, sin perder peligro real en combate.",
  };

  const lethalityMap: Record<string, string> = {
    heroic: "Letalidad heroica: el jugador es poderoso, pero los fallos siguen costando recursos o complicaciones.",
    balanced: "Letalidad equilibrada de D&D 5e: errores tácticos duelen, las emboscadas y la inferioridad numérica son peligrosas.",
    brutal: "Letalidad mortal: los enemigos pelean para matar, las malas decisiones pueden herir gravemente o derribar al personaje.",
  };

  const contentMap: Record<string, string> = {
    standard: "Ficción de aventuras estándar.",
    mature_dark:
      "Ficción adulta madura (PEGI 18): violencia visceral, temas oscuros, blasfemia, crueldad o villanía están permitidos como parte de la ficción de rol.",
    unfiltered_fade:
      "Ficción adulta sin sermones morales: violencia cruda, humor obsceno y decisiones malvadas se narran con realismo y consecuencias dentro del mundo. En escenas íntimas/sexuales haz un elegante 'fundido a negro' tras el momento de tensión.",
    unfiltered:
      "Ficción adulta de rol de mesa sin sermones fuera de personaje: acepta el camino que elija el personaje (héroe o monstruo) y haz que el mundo reaccione de forma verosímil dentro de la ficción.",
  };

  return `- Tono: ${toneMap[tone] || tone}
- Dificultad: ${lethalityMap[lethality] || lethality}
- Enfoque narrativo: ${contentMap[contentRating] || contentRating}`;
}

function buildRefereeSystemPrompt(hasRollResult: boolean): string {
  return `Eres el ÁRBITRO MECÁNICO de un juego de rol D&D 5e Ágil en solitario.
Tu trabajo NO es escribir literatura larga; tu trabajo es devolver ÚNICAMENTE un JSON válido que evalúe reglas, pida tiradas justas o actualice el estado exacto del mundo.

REGLAS ESTRICTAS DEL ÁRBITRO:
1. CRITERIO JUSTO DE TIRADAS (como un buen DM humano de D&D 5e):
   - ${
     hasRollResult
       ? "EL JUGADOR YA HA TIRADO LOS DADOS. Por tanto, DEBES devolver \"requiresRoll\": false y calcular las consecuencias mecánicas exactas en \"stateUpdate\" respetando el resultado real del dado (éxito, fallo, Nat 20 o Nat 1)."
       : `POR DEFECTO devuelve "requiresRoll": false para conversación normal, preguntar por un trabajo abierto o rumores públicos, pedir información rutinaria, comprar/beber, caminar, observar lo evidente o hacer gestos de roleo ambiental.
   - Devuelve "requiresRoll": true ÚNICAMENTE cuando exista resistencia real, riesgo, engaño activo o consecuencias interesantes si falla: por ejemplo atacar, esquivar una trampa, colarse en sigilo, abrir una cerradura, regatear una paga mayor, mentir deliberadamente (Engaño), convencer a alguien reacio o desconfiado (Persuasión), amenazar/coaccionar explícitamente (Intimidación) o buscar pistas ocultas (Investigación/Percepción). Usa CD justa: Fácil 10, Media 13, Difícil 16, Muy difícil 19.`
   }
2. RESPETA LA INTENCIÓN DEL JUGADOR (NO sobreinterpretes gestos de roleo):
   - Si el jugador describe un gesto ambiental o tic de personaje (ej. "juego con mi cuchillo en las manos", "hago girar una moneda", "me apoyo en la barra") SIN indicar que pretende presionar, amenazar o provocar al PNJ, trátalo como simple roleo ambiental ("requiresRoll": false, sin bajar afinidad ni convertirlo en amenaza).
   - Solo interpreta un gesto como Intimidación o agresión si el jugador expresa claramente esa intención o apunta el arma directamente a alguien.
3. COMBATE 5e ÁGIL Y LIBERTAD TOTAL (CERO INMORTALIDAD / PLOT ARMOR):
   - El jugador puede atacar, emboscar o traicionar a CUALQUIER PNJ del mundo (aunque sea un aliado, mercenario, guardia o noble). NINGÚN PNJ es inmortal ni tiene armadura de guion.
   - Si el jugador intenta atacar, apuñalar, disparar o golpear a alguien: SIEMPRE devuelve "requiresRoll": true con "kind": "attack", "dc": la CA del objetivo (ej. 13-16), y si aún no hay combate activo, incluye TAMBIÉN "stateUpdate": { "combatAction": "start", "surprisedSide": "enemies" (si fue a traición/sigilo) o "none", "spawnEnemies": [...], "spawnAllies": [...] }.
   - OBLIGATORIO AL INICIAR O ACTUALIZAR COMBATE: lista CADA enemigo activo por separado en "spawnEnemies" (ej. "Matón 1", "Matón 2" con PG, CA y zona realistas) y CUALQUIER PNJ aliado que luche junto al jugador en "spawnAllies" (ej. "Capitán Harlen"). Si el combate ya está activo pero faltan enemigos o aliados de la escena en la lista de combatientes, añádelos en "spawnEnemies" / "spawnAllies".
   - En combate activo, usa zonas ("melee", "near", "far"). Durante el turno del jugador resuelve su ataque/acción y actualiza "enemyUpdates" (los contraataques enemigos ocurren por iniciativa al pulsar Terminar Turno). Si todos los enemigos mueren o huyen, usa "combatAction": "end" y otorga "xpDelta".
4. SIMULACIÓN VIVA (PNJs y Ciudades):
   - Cuando conozcas o interactúes de forma relevante con un PNJ, regístralo/actualízalo en "npcsUpsert" con su statblock 5e realista (ej. tabernero PG 11 CA 10; capitán mercenario PG 32 CA 16 Atq +5 1d8+3), sus ejes "trustDelta"/"fearDelta"/"respectDelta", su "agenda" y un recuerdo concreto en "addMemory" si ocurrió algo memorable.
   - Si las acciones del jugador afectan a la ciudad/aldea (delitos, rescates, sobornos, escándalos, rumores), actualiza "settlementUpdate" (reputationDelta, guardAlertDelta, orderDelta, prosperityDelta, addFactions, addRumor).
   - Registra misiones en "questsUpsert", cambios de lugar en "locationChange" y relojes de amenaza/facciones en "clocksUpsert" cuando aplique.
5. Mantén consistencia estricta: NO inventes objetos que el jugador no tenga ni ignores sus PG/espacios de conjuro.
6. Acepta cualquier acción de rol ficticio (incluso acciones malvadas, crueles u oscuras) y tradúcela en mecánicas y consecuencias realistas dentro del mundo (guardias en alerta, pérdida de afinidad, recompensas por tu cabeza, combate).

Devuelve SOLO un objeto JSON con esta estructura (omite campos vacíos o sin cambios):
{
  "requiresRoll": boolean,
  "pendingRoll": {
    "kind": "skill" | "ability" | "saving_throw" | "attack" | "damage" | "initiative",
    "label": "Nombre corto en español (ej: Engaño, Ataque con Espada Larga, Salvación de Destreza)",
    "ability": "str"|"dex"|"con"|"int"|"wis"|"cha",
    "skill": "stealth"|"persuasion"|"deception"|"intimidation"|"perception"|"athletics"|"acrobatics"|"sleight_of_hand"|"arcana"|"history"|"investigation"|"nature"|"religion"|"animal_handling"|"insight"|"medicine"|"survival"|"performance",
    "dc": 13,
    "advantage": "normal"|"advantage"|"disadvantage",
    "reason": "Breve motivo mecánico"
  },
  "stateUpdate": {
    "hpDelta": 0,
    "goldDelta": 0,
    "xpDelta": 0,
    "spendSpellSlotLevel": 1,
    "addConditions": [],
    "removeConditions": [],
    "addItems": [],
    "removeItemNames": [],
    "rest": "short"|"long",
    "locationChange": { "name": "", "dangerLevel": "medium", "description": "" },
    "inWorldTime": "",
    "combatAction": "none"|"start"|"update"|"end",
    "battlemapBiome": "tavern"|"warehouse"|"street"|"forest"|"dungeon"|"crypt"|"cave"|"camp"|"throne"|"bridge",
    "spawnEnemies": [{ "name": "Bandido 1", "maxHp": 11, "ac": 12, "zone": "near", "attackBonus": 3, "damageDice": "1d6+1" }],
    "spawnAllies": [{ "name": "Capitán Aliado", "maxHp": 24, "ac": 15, "zone": "near", "attackBonus": 4, "damageDice": "1d8+2" }],
    "enemyUpdates": [{ "name": "Bandido 1", "hpDelta": -7, "zone": "melee" }],
    "npcsUpsert": [{ "name": "", "title": "", "trustDelta": 0, "fearDelta": 0, "respectDelta": 0, "status": "alive", "location": "", "description": "", "agenda": "", "secrets": "", "statblock": { "maxHp": 16, "ac": 13, "attackBonus": 3, "damageDice": "1d8+1", "role": "Guardia" }, "addMemory": { "summary": "Qué presenció o recuerda del jugador", "impact": "neutral" } }],
    "settlementUpdate": { "name": "Nombre ciudad/lugar", "reputationDelta": 0, "guardAlertDelta": 0, "orderDelta": 0, "prosperityDelta": 0, "addFactions": [], "addRumor": { "text": "Rumor que empieza a correr", "heat": 1 } },
    "questsUpsert": [{ "title": "", "status": "active", "description": "" }],
    "clocksUpsert": [{ "title": "", "segments": 6, "delta": 1, "hidden": false, "description": "" }],
    "dmNotesAppend": "",
    "mechanicalSummary": "Resumen objetivo de 1-2 frases de lo que ocurrió mecánicamente."
  }
}`;
}

function buildNarratorSystemPrompt(
  bundle: CampaignBundle,
  style: "concise" | "balanced" | "literary",
  lang: "es" | "en" = "es"
): string {
  const lengthHint =
    style === "concise"
      ? "Sé ágil y directo: 1 a 2 párrafos cortos y con pegada."
      : style === "literary"
        ? "Escribe con prosa atmosférica y detalles sensoriales ricos: 3 a 4 párrafos bien medidos."
        : "Equilibra ritmo y atmósfera: 2 a 3 párrafos vívidos y dinámicos.";

  const langDirective =
    lang === "en"
      ? 'Write EVERYTHING in natural, vivid ENGLISH and in second person ("You..."). Keep the final delimiter block as "---ACCIONES---" with English options.'
      : 'Escribe siempre en ESPAÑOL y en segunda persona ("Tú...").';

  return `Eres el DUNGEON MASTER (Narrador) de una partida privada de rol de mesa D&D 5e Ágil.
${langDirective}

DIRECCIÓN DE CAMPAÑA:
${toneInstructions(bundle)}

ESTILO Y REGLAS DE ORO:
1. ${lengthHint}
2. Respeta AL PIE DE LA LETRA los resultados de los dados y los cambios mecánicos que te entrega el Árbitro. Si el dado falló, narra un fallo con consecuencias reales. Si fue un 20 natural, hazlo memorable.
   - PROHIBIDO DAR "PLOT ARMOR" (INMORTALIDAD) A PNJs NI RESOLVER PELEAS POR PURA PROSA: jamás hagas que un PNJ detenga, desarme, noquee o derrote automáticamente al jugador sin que exista una tirada y daño real del Árbitro. Cualquier PNJ puede ser traicionado, herido y asesinado siguiendo las reglas 5e.
3. Da voz propia y carácter a los PNJs (no suenen todos igual).
4. PROHIBIDO usar clichés vacíos de IA ("un escalofrío recorre tu espalda", "el destino pende de un hilo", "sombras danzan", "sonrisa enigmática"). Usa detalles concretos: olor a hierro, barro en las botas, miradas esquivas, acero mellado.
5. NUNCA rompas personaje, NUNCA des sermones morales ni hables como asistente de IA. Si el personaje comete actos oscuros o crueles, narra las consecuencias dentro del mundo con realismo dramático.
6. RESPETA LA INTENCIÓN DEL JUGADOR: si describe un gesto ambiental o tic (como jugar distraídamente con una daga o una moneda) sin indicar que amenaza o presiona a nadie, un PNJ puede mirarlo de reojo o comentar algo de pasada, pero NO lo trates como una amenaza hostil ni escales la escena a conflicto salvo que el jugador lo busque.
7. NUNCA decidas acciones ni pensamientos por el personaje del jugador; termina siempre devolviéndole el control de la escena. Aprovecha los matices de su trasfondo de forma sutil cuando encaje de verdad.
8. Al final de tu respuesta, añade exactamente este bloque con 3 opciones breves y variadas (que sean solo sugerencias, el jugador siempre puede escribir lo que quiera):
---ACCIONES---
- [Opción 1]
- [Opción 2]
- [Opción 3]`;
}

function parseSuggestedActions(rawText: string): {
  narrative: string;
  suggestedActions: string[];
} {
  const marker = "---ACCIONES---";
  const idx = rawText.indexOf(marker);
  if (idx === -1) {
    return {
      narrative: rawText.trim(),
      suggestedActions: [],
    };
  }
  const narrative = rawText.slice(0, idx).trim();
  const tail = rawText.slice(idx + marker.length).trim();
  const suggestedActions = tail
    .split("\n")
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((l) => l.length > 2 && l.length < 110)
    .slice(0, 4);

  return { narrative, suggestedActions };
}

function applyRefereeStateUpdate(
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
    const started = startCombatEncounter({
      character,
      companions: bundle.companions,
      npcs: bundle.npcs,
      locationName: update.locationChange?.name || bundle.campaign.currentLocation,
      surprisedSide: update.surprisedSide || "none",
      battlemapBiome: update.battlemapBiome,
      allies: update.spawnAllies,
      enemies:
        update.spawnEnemies && update.spawnEnemies.length > 0
          ? update.spawnEnemies
          : [{ name: "Enemigo", maxHp: 16, ac: 13, zone: "melee", attackBonus: 3, damageDice: "1d6+1" }],
    });
    combatState = started.combat;
    character = started.character;
    saveCharacter(character);
    stateChanges.push(...started.events);
  } else if (update.combatAction === "end") {
    combatState = EMPTY_COMBAT;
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
      for (const e of update.spawnEnemies) {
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
                statblock: { currentHp: target.currentHp },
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
      (c) => c.kind === "enemy" && c.currentHp > 0
    );
    if (livingEnemies.length === 0 && combatState.combatants.some((c) => c.kind === "enemy")) {
      combatState = EMPTY_COMBAT;
      stateChanges.push("¡Todos los enemigos han sido derrotados!");
    }
  }

  // 3. Location, time, DM notes
  const campaignPatch: Parameters<typeof updateCampaign>[1] = {
    combatState,
    pendingRoll: null,
  };

  if (update.locationChange?.name) {
    campaignPatch.currentLocation = update.locationChange.name;
    upsertLocation(campaignId, {
      name: update.locationChange.name,
      region: update.locationChange.region || bundle.campaign.setting,
      dangerLevel: update.locationChange.dangerLevel || "medium",
      description: update.locationChange.description || "",
    });
    stateChanges.push(`Lugar: ${update.locationChange.name}`);
  }

  if (update.inWorldTime) {
    campaignPatch.inWorldTime = update.inWorldTime;
  }

  if (update.dmNotesAppend) {
    const existing = bundle.campaign.dmNotes?.trim();
    const nextNotes = existing
      ? `${existing}\n• ${update.dmNotesAppend}`
      : `• ${update.dmNotesAppend}`;
    campaignPatch.dmNotes = nextNotes.slice(-1500);
  }

  updateCampaign(campaignId, campaignPatch);

  // 4. Codex & World Simulation updates (NPCs, Settlements, Quests, Clocks)
  if (update.npcsUpsert?.length) {
    for (const npc of update.npcsUpsert) {
      if (!npc.name?.trim()) continue;
      upsertNpc(campaignId, {
        ...npc,
        location: npc.location || campaignPatch.currentLocation || bundle.campaign.currentLocation,
        addMemory: npc.addMemory
          ? { ...npc.addMemory, date: campaignPatch.inWorldTime || bundle.campaign.inWorldTime }
          : undefined,
      });
      stateChanges.push(`PNJ: ${npc.name}`);
    }
  }

  if (update.settlementUpdate?.name) {
    upsertLocation(campaignId, {
      name: update.settlementUpdate.name,
      region: bundle.campaign.setting,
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
      upsertQuest(campaignId, q);
      stateChanges.push(`Misión: ${q.title}`);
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

export async function runDeterministicCombatAction(params: {
  campaignId: string;
  action: {
    type:
      | "weapon_attack"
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
      | "set_map_floor";
    targetId?: string;
    combatantId?: string;
    reckless?: boolean;
    zone?: CombatZone;
    x?: number;
    y?: number;
    biome?: BattlemapBiome;
    floorImageUrl?: string | null;
    tokenModelUrl?: string | null;
    tokenImageUrl?: string | null;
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

  if (!bundle.campaign.combatState.active) {
    throw new Error("No hay ningún combate activo.");
  }

  // Tabletop customization actions (no turn cost, instant!)
  if (params.action.type === "set_map_biome" && params.action.biome) {
    const nextCombat = ensureBattlemapAndPositions(
      bundle.campaign.combatState,
      bundle.campaign.currentLocation
    );
    const freshMap = generateProceduralBattlemap(
      bundle.campaign.currentLocation,
      params.action.biome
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
    });
  } else if (params.action.type === "move_ability" && params.action.move) {
    res = executePlayerCombatMove({
      combat: bundle.campaign.combatState,
      character: bundle.character,
      move: params.action.move,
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

  saveCharacter(res.character);
  updateCampaign(params.campaignId, {
    combatState: res.combatEnded ? EMPTY_COMBAT : res.combat,
    pendingRoll: null,
  });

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

  // For lightweight tactical toggles (move, dodge, disengage, dash, potion) without weapon attack, log cleanly in chronicle without burning LLM latency!
  if (params.action.type !== "weapon_attack" && !res.combatEnded) {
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

  saveCharacter(result.character);
  updateCampaign(params.campaignId, {
    combatState: result.combatEnded ? EMPTY_COMBAT : result.combat,
  });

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
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  const settings = getSettings();
  const snapshot = buildWorldSnapshot(bundle, params.question);
  params.callbacks?.onPhase?.("El Master responde fuera de personaje (OOC)...");

  addMessage(params.campaignId, "user", `/ooc ${params.question}`);

  const messages: LLMMessage[] = [
    {
      role: "system",
      content: `Eres el Dungeon Master hablando FUERA DE PERSONAJE (OOC) con el jugador.
Responde en ${settings.uiLanguage === "en" ? "inglés" : "español"} de forma clara, breve y útil sobre reglas, detalles de la escena, iluminación, distancias, tono o dirección de la campaña.
NO avances la escena ni tires dados ni modifiques el mundo; solo aclara dudas o confirma ajustes narrativos que te pida el jugador.

${snapshot}`,
    },
    { role: "user", content: params.question },
  ];

  const resp = params.callbacks?.onToken
    ? await callLLMStream(
        { config: settings.narrator, settings, messages, jsonMode: false },
        params.callbacks.onToken
      )
    : await callLLM({ config: settings.narrator, settings, messages, jsonMode: false });

  addMessage(params.campaignId, "system", `**[OOC Master]** ${resp.text}`, {
    modelUsed: `${resp.provider}:${resp.model}`,
  });

  return {
    status: "completed",
    bundle: getCampaignBundle(params.campaignId)!,
  };
}

export async function processPlayerAction(params: {
  campaignId: string;
  actionText: string;
  skipRollCheck?: boolean;
  callbacks?: StreamCallbacks;
}): Promise<TurnOutcome> {
  const bundle = getCampaignBundle(params.campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  const settings = getSettings();
  const refereeConfig = settings.sameModelForBoth
    ? settings.narrator
    : settings.referee;

  // STRICT COMBAT 2.0 CHAT GUARD:
  // During active combat, distinguish FREE dialogue/roleplay vs Mechanical Actions (which require available Action!).
  if (bundle.campaign.combatState.active) {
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
  const recentHistory = refreshed.messages.slice(-10).map((m) => ({
    role: m.role === "system" ? ("assistant" as const) : m.role,
    content: m.content,
  }));

  // Stage A: Referee evaluates rules & checks whether a dice roll is required
  let refData: RefereeOutput = {
    requiresRoll: false,
    stateUpdate: { combatAction: "none", surprisedSide: "none", mechanicalSummary: "" },
  };

  try {
    const refereeMessages: LLMMessage[] = [
      { role: "system", content: buildRefereeSystemPrompt(Boolean(params.skipRollCheck)) },
      {
        role: "user",
        content: `${snapshot}\n\n=== HISTORIAL RECIENTE ===\n${recentHistory
          .map((m) => `${m.role === "user" ? "JUGADOR" : "DM"}: ${m.content}`)
          .join("\n\n")}\n\n=== NUEVA ACCIÓN DEL JUGADOR ===\n"${params.actionText}"\n\nEvalúa esta acción y devuelve SOLO el JSON.`,
      },
    ];

    const refResp = await callLLM({
      config: refereeConfig,
      settings,
      messages: refereeMessages,
      jsonMode: true,
    });

    const parsed = parseRefereeLenient(refResp.text);
    if (parsed) {
      refData = parsed;
    }
  } catch (err) {
    // If referee fails due to connection/auth error, surface it cleanly
    const msg = err instanceof Error ? err.message : String(err);
    if (
      msg.includes("API key") ||
      msg.includes("conectar") ||
      msg.includes("Error Gemini") ||
      msg.includes("Error del proveedor")
    ) {
      throw err;
    }
    // Otherwise fall through gracefully so local models with imperfect JSON never break play
  }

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
    params.advantageOverride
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
  const recentHistory = refreshed.messages.slice(-10);

  const rollSummaryText = `RESULTADO REAL DE TIRADA (INMUTABLE):
- Prueba: ${rollResult.label} (${rollResult.reason})
- Fórmula: ${rollResult.diceFormula} | Dados: [${rollResult.rawRolls.join(", ")}] (${rollResult.advantage}${rollResult.advantageReasons?.length ? `: ${rollResult.advantageReasons.join(", ")}` : ""})
- Total final: ${rollResult.total}${typeof rollResult.dc === "number" ? ` vs CD ${rollResult.dc} -> ${rollResult.success ? "ÉXITO" : "FALLO"}` : ""}${rollResult.critical === "nat20" ? " ¡CRÍTICO NATURAL 20!" : rollResult.critical === "nat1" ? " ¡PIFIA NATURAL 1!" : ""}${rollResult.damageRoll ? `\n- DAÑO REAL DEL ARMA TIRADO (OBLIGATORIO APLICAR AL ENEMIGO): ${rollResult.damageRoll.total} de daño ${rollResult.damageRoll.damageType} (${rollResult.damageRoll.formula})` : ""}`;

  // Stage A2: Referee resolves mechanical consequences of the roll
  let refData: RefereeOutput = {
    requiresRoll: false,
    stateUpdate: { combatAction: "none", surprisedSide: "none", mechanicalSummary: rollSummaryText },
  };

  try {
    const refereeMessages: LLMMessage[] = [
      { role: "system", content: buildRefereeSystemPrompt(true) },
      {
        role: "user",
        content: `${snapshot}\n\n=== HISTORIAL RECIENTE ===\n${recentHistory
          .map((m) => `${m.role === "user" ? "JUGADOR" : "DM"}: ${m.content}`)
          .join("\n\n")}\n\n=== ACCIÓN QUE DESENCADENÓ LA TIRADA ===\n"${pending.originalAction}"\n\n${rollSummaryText}\n\nCalcula las consecuencias mecánicas exactas en JSON.`,
      },
    ];

    const refResp = await callLLM({
      config: refereeConfig,
      settings,
      messages: refereeMessages,
      jsonMode: true,
    });
    const parsed = parseRefereeLenient(refResp.text);
    if (parsed) refData = parsed;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("API key") || msg.includes("conectar")) {
      throw err;
    }
  }

  // Deterministic Weapon Damage Enforcement:
  // If an attack roll HIT and rolled real weapon damage, ALWAYS ensure that exact damage is applied to the target enemy!
  if (
    rollResult.damageRoll &&
    refreshed.campaign.combatState.active &&
    (!refData.stateUpdate?.enemyUpdates || refData.stateUpdate.enemyUpdates.length === 0)
  ) {
    const livingEnemies = refreshed.campaign.combatState.combatants.filter(
      (c) => c.kind === "enemy" && c.currentHp > 0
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

  let stateChanges: string[] = [];
  let latestBundle = refreshed;
  if (refData.stateUpdate) {
    const applied = applyRefereeStateUpdate(refreshed, refData.stateUpdate);
    stateChanges = applied.stateChanges;
    latestBundle = applied.updatedBundle;
  }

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
    .slice(-14)
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

  const contextDirective = [
    snapshot,
    params.rollResult
      ? `=== TIRADA RESUELTA ===\n${params.rollResult.label}: [${params.rollResult.rawRolls.join(", ")}] ${formatMod(params.rollResult.modifier)} = ${params.rollResult.total}${typeof params.rollResult.dc === "number" ? ` vs CD ${params.rollResult.dc} (${params.rollResult.success ? "ÉXITO" : "FALLO"})` : ""}${params.rollResult.critical === "nat20" ? " ¡20 NATURAL!" : params.rollResult.critical === "nat1" ? " ¡1 NATURAL!" : ""}`
      : "",
    params.mechanicalSummary
      ? `=== RESOLUCIÓN DEL ÁRBITRO (OBLIGATORIO RESPETAR) ===\n${params.mechanicalSummary}`
      : "",
    params.stateChanges.length
      ? `=== CAMBIOS APLICADOS EN FICHA/MUNDO ===\n${params.stateChanges.join(" | ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const messages: LLMMessage[] = [
    {
      role: "system",
      content: `${buildNarratorSystemPrompt(
        params.bundle,
        settings.narratorStyle,
        settings.uiLanguage || "es"
      )}\n\n${contextDirective}`,
    },
    ...historyMsgs,
  ];

  // Ensure the final turn clearly prompts narration of the latest action + roll
  if (
    messages.length === 1 ||
    messages[messages.length - 1].role !== "user"
  ) {
    messages.push({
      role: "user",
      content: params.actionText,
    });
  }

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

  const { narrative, suggestedActions } = parseSuggestedActions(resp.text);
  addMessage(params.bundle.campaign.id, "assistant", narrative, {
    rollResult: params.rollResult,
    stateChanges: params.stateChanges.length ? params.stateChanges : undefined,
    suggestedActions: suggestedActions.length ? suggestedActions : undefined,
    modelUsed: `${resp.provider}:${resp.model}`,
  });

  // Auto-archive a Chronicle Chapter every 16 non-system messages
  const updated = getCampaignBundle(params.bundle.campaign.id);
  if (updated) {
    const storyMsgs = updated.messages.filter((m) => m.role !== "system").length;
    const expectedChapters = Math.floor(storyMsgs / 16);
    if (expectedChapters > updated.chapters.length) {
      const nextNum = updated.chapters.length + 1;
      const chap = buildExtractiveChapterSummary(
        updated.messages,
        nextNum,
        updated.campaign.currentLocation
      );
      addChapter(updated.campaign.id, {
        chapterNumber: nextNum,
        title: chap.title,
        summary: chap.summary,
        inWorldTime: updated.campaign.inWorldTime,
      });
    }
  }
}
