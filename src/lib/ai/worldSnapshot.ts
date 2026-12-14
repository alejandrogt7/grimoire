import { searchCampaignMemoryFTS } from "@/lib/db";
import { formatDmNotesForPrompt, scoreLongTermMessages } from "@/lib/memory";
import { DIRECTOR_PREFIX } from "./directives";
import { abilityModifier, formatMod, getPassivePerception, proficiencyBonus } from "@/lib/rules";
import { buildInformationFogNpcSection, getSettlementModifiers } from "@/lib/simulation";
import { ABILITY_LABELS } from "@/lib/srd5e";
import { genderRule } from "@/lib/gender";
import { describePersonalQuestForDm } from "@/lib/personalQuest";
import { CampaignBundle } from "@/types/game";
import { describeBattlemapForAI } from "@/lib/battlemap";
import { formatScene } from "@/lib/scene";

/**
 * Everything a prompt needs to know about the campaign, in two views:
 * - "dm" (narrator, referee): the whole truth, secrets included, with the current scene LAST so it sits
 *   right next to the action being resolved.
 * - "player" (out-of-character answers): only what the hero can see or knows. No secrets, no hidden
 *   plots, no names of people the hero has not met, so an OOC answer can never spoil anything.
 */
export function buildWorldSnapshot(
  bundle: CampaignBundle,
  queryHint = "",
  opts: { audience?: "dm" | "player" } = {}
): string {
  const audience = opts.audience ?? "dm";
  const { campaign, character, companions, npcs, quests, clocks, chapters } = bundle;
  const scene = campaign.scene ?? null;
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
        : "") +
      (campaign.combatState.battlemap
        ? `\n\n${describeBattlemapForAI(campaign.combatState.battlemap, campaign.combatState.combatants)}`
        : "")
    : "Fuera de combate.";

  const npcsText = buildInformationFogNpcSection(npcs, campaign.currentLocation, queryHint, scene, audience);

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
        currentLocRecord.governor ? `\nGobernador/Autoridad: ${currentLocRecord.governor}` : ""
      }${
        currentLocRecord.economy ? `\nEconomía local: ${currentLocRecord.economy}` : ""
      }${
        currentLocRecord.shopItems?.length
          ? `\nMercado local fijo (solo se vende esto): ${currentLocRecord.shopItems
              .map((s) => `${s.name} (${s.priceGold} po${s.note ? ` · ${s.note}` : ""})`)
              .join(", ")}`
          : ""
      }${
        currentLocRecord.connectedTo?.length
          ? `\nRutas/Lugares conectados: ${currentLocRecord.connectedTo.join(", ")}`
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

  const personalQuests = quests
    .filter((q) => q.personal && q.status === "active")
    .map((q) => describePersonalQuestForDm(q));
  const activeQuests = quests
    .filter((q) => q.status === "active" && !q.personal)
    .map((q) => {
      const next = q.objectives.find((o) => !o.done);
      return `- [ACTIVA] ${q.title}: ${q.description}${next ? ` (siguiente paso: ${next.text})` : ""}`;
    });
  const offeredQuests = quests
    .filter((q) => q.status === "offered")
    .map((q) => `- [OFRECIDA · esperando si acepta/rechaza] ${q.title}: ${q.description}`);
  const latentQuests = quests
    .filter((q) => q.status === "unoffered")
    .slice(0, 4)
    .map((q) => `- [LATENTE EN EL MUNDO · NO activa aún] ${q.title}: ${q.description}`);
  const questsText =
    [...personalQuests, ...activeQuests, ...offeredQuests, ...latentQuests].join("\n") ||
    "Sin misiones activas todavía.";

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
    // The action's own words lead; names of who/where the scene is about widen recall to past
    // encounters with them even when the player doesn't repeat those names.
    const whoIsHere = (scene?.present || [])
      .filter((p) => p.name)
      .slice(0, 3)
      .map((p) => p.name as string);
    const memoryQuery = [queryHint, ...whoIsHere, scene?.place || "", campaign.currentLocation].join(" ");
    retrievedMemories = searchCampaignMemoryFTS(campaign.id, memoryQuery, recentIds, 5)
      .filter((m) => !m.startsWith(DIRECTOR_PREFIX))
      .slice(0, 3);
    if (retrievedMemories.length === 0) {
      retrievedMemories = scoreLongTermMessages(bundle.messages, memoryQuery, 14, 3).map(
        (m) => m.excerpt
      );
    }
  }

  // Preserve BOTH the Secret World Bible (head) and recent dynamic DM notes (tail) so the main plot NEVER gets truncated!
  const formattedDmNotes = formatDmNotesForPrompt(campaign.dmNotes);

  // Immutable Canon Ledger: facts that ALREADY happened and must NEVER be contradicted or re-invented
  const deadNpcsList = npcs
    .filter((n) => n.status === "dead")
    .map((n) => `${n.name} (${n.location || "?"})`);
  const resolvedQuestsList = quests
    .filter((q) => q.status === "completed" || q.status === "failed" || q.status === "declined")
    .map((q) => `${q.title} [${q.status === "completed" ? "COMPLETADA" : q.status === "failed" ? "FALLADA" : "RECHAZADA"}]`);
  const visitedLocsList = bundle.locations
    .filter((l) => l.discovered !== false)
    .slice(0, 16)
    .map((l) => l.name);

  // If the player explicitly mentions a distant location in queryHint, inject its real canon card so the DM never invents it!
  const queryLower = queryHint.toLowerCase();
  const mentionedDistantLocs = queryLower
    ? bundle.locations
        .filter(
          (l) =>
            l.name.toLowerCase() !== campaign.currentLocation.toLowerCase() &&
            (queryLower.includes(l.name.toLowerCase()) ||
              (l.name.split("(")[0].trim().length >= 4 &&
                queryLower.includes(l.name.split("(")[0].trim().toLowerCase())))
        )
        .slice(0, 2)
        .map(
          (l) =>
            `- ${l.name} (${l.region}, ${l.populationSize}, peligro: ${l.dangerLevel}${l.governor ? `, autoridad: ${l.governor}` : ""}${l.economy ? `, economía: ${l.economy}` : ""}): ${l.description}`
        )
    : [];

  const canonLedgerLines: string[] = [];
  if (deadNpcsList.length) {
    canonLedgerLines.push(`- PNJs FALLECIDOS (NO resucitar): ${deadNpcsList.join(", ")}`);
  }
  if (resolvedQuestsList.length) {
    canonLedgerLines.push(`- Misiones ya resueltas/rechazadas (NO volver a ofrecer): ${resolvedQuestsList.join(" | ")}`);
  }
  if (visitedLocsList.length > 1) {
    canonLedgerLines.push(`- Lugares ya conocidos por el jugador: ${visitedLocsList.join(", ")}`);
  }
  if (mentionedDistantLocs.length) {
    canonLedgerLines.push(`- Datos reales de lugares lejanos mencionados ahora:\n${mentionedDistantLocs.join("\n")}`);
  }
  const canonLedgerText = canonLedgerLines.length
    ? `\n\n=== CANON INMUTABLE (PROHIBIDO CONTRADECIR O INVENTAR) ===\n${canonLedgerLines.join("\n")}`
    : "";

  const characterBlock = `=== PERSONAJE JUGADOR ===
${character.name} — ${character.race} ${character.className} Nv.${character.level} (${character.alignment}, ${character.background})
${genderRule(character.gender) ? `${genderRule(character.gender)}\n` : ""}${character.backstory ? `Trasfondo y matices del personaje: ${character.backstory}\n` : ""}PG: ${character.currentHp}/${character.maxHp} (Temp: ${character.tempHp}) | CA: ${character.ac} | Competencia: +${prof} | Percepción Pasiva: ${getPassivePerception(character)} | Oro: ${character.gold} po
Atributos: ${statsLine}
Estados activos: ${character.conditions.length ? character.conditions.join(", ") : "Ninguno"}
Equipado: ${equipped || "Nada"}
Mochila: ${bag || "Vacía"}
Conjuros: ${spellsList || "Ninguno"} | Espacios: ${slots || "N/A"}
Compañeros:
${companionsText}`;

  const chroniclesBlock = `${
    chaptersText ? `\n\n=== CRÓNICA DE CAPÍTULOS ANTERIORES ===\n${chaptersText}` : ""
  }${
    retrievedMemories.length
      ? `\n\n=== RECUERDOS RECUPERADOS DE SESIONES ANTERIORES ===\n${retrievedMemories
          .map((m) => `• ${m}`)
          .join("\n")}`
      : ""
  }`;

  if (audience === "player") {
    const knownQuests = quests
      .filter((q) => q.status === "active" || q.status === "offered")
      .map((q) => {
        const next = q.objectives.find((o) => !o.done);
        return `- ${q.personal ? "[Personal] " : ""}${q.title}${q.status === "offered" ? " (te la han ofrecido)" : ""}: ${q.description}${next ? ` · Siguiente paso: ${next.text}` : ""}`;
      })
      .join("\n");
    const publicSettlement = currentLocRecord
      ? `${currentLocRecord.name} (${currentLocRecord.populationSize})${currentLocRecord.governor ? ` · Autoridad: ${currentLocRecord.governor}` : ""}${
          currentLocRecord.factions.length ? ` · Facciones visibles: ${currentLocRecord.factions.join(", ")}` : ""
        }${currentLocRecord.description ? `\n${currentLocRecord.description}` : ""}${
          currentLocRecord.guardAlert >= 60 ? "\nLa guardia está en alerta y se nota en las calles." : ""
        }${
          currentLocRecord.rumors.length
            ? `\nRumores que has podido oír: ${currentLocRecord.rumors
                .slice(-3)
                .map((r) => `"${r.text}"`)
                .join(" · ")}`
            : ""
        }${currentLocRecord.connectedTo?.length ? `\nCaminos desde aquí: ${currentLocRecord.connectedTo.join(", ")}` : ""}`
      : campaign.currentLocation;
    return `=== LO QUE SABE TU PERSONAJE (vista del jugador: sin secretos del Master) ===
Campaña: ${campaign.title} | Mundo: ${campaign.setting}
Zona: ${campaign.currentLocation} | Momento: ${campaign.inWorldTime}
Lo que se sabe del mundo: ${campaign.worldSummary}

${characterBlock}

=== COMBATE ===
${campaign.combatState.active ? combatText : "Fuera de combate."}

=== ZONA ACTUAL ===
${publicSettlement}

=== PERSONAS QUE CONOCES ===
${npcsText}

=== TUS MISIONES ===
${knownQuests || "Ninguna en curso."}

=== LUGARES QUE CONOCES ===
${visitedLocsList.join(", ") || campaign.currentLocation}${chroniclesBlock}

=== ESCENA ACTUAL (lo que tu personaje ve aquí y ahora) ===
${formatScene(scene, "player")}`;
  }

  return `=== ESTADO ACTUAL DE LA CAMPAÑA ===
Campaña: ${campaign.title} | Mundo: ${campaign.setting}
Tono: ${campaign.tone} | Letalidad: ${campaign.lethality} | Clasificación: ${campaign.contentRating}
Zona: ${campaign.currentLocation} | Tiempo: ${campaign.inWorldTime}
Resumen del mundo: ${campaign.worldSummary}

=== SOLO PARA EL MASTER: BIBLIA Y NOTAS SECRETAS (nunca las reveles sin que el héroe las descubra) ===
${formattedDmNotes}${canonLedgerText}

${characterBlock}

=== COMBATE ===
${combatText}

=== ASENTAMIENTO / POBLACIÓN ACTUAL ===
${settlementText}

=== PNJs (NIEBLA DE INFORMACIÓN: solo actúan los que están en la escena) ===
${npcsText}

=== MISIONES ===
${questsText}

=== RELOJES DE AMENAZA / TRAMA ===
${clocksText}${chroniclesBlock}

=== ESCENA ACTUAL (AQUÍ Y AHORA — manda sobre todo lo demás; no la contradigas) ===
${formatScene(scene, "dm")}
Momento: ${campaign.inWorldTime}`;
}
