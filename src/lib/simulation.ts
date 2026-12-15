import {
  Combatant,
  LocationRecord,
  NpcRecord,
  SceneState,
  ThreatClock,
} from "@/types/game";
import { matchNpc, norm as sceneNorm, sceneNames } from "./scene";
import { affectionStage } from "./relationship";

export interface SettlementModifiers {
  priceMultiplier: number; // e.g. 0.9, 1.0, 1.25
  priceLabel: string;
  mechanicalHints: string[];
  bountyRisk: boolean;
}

export function getSettlementModifiers(loc: LocationRecord): SettlementModifiers {
  let priceMultiplier = 1.0;
  const mechanicalHints: string[] = [];

  if (loc.prosperity <= 25) {
    priceMultiplier += 0.2;
    mechanicalHints.push("Escasez local: suministros raros y +20% en precios.");
  } else if (loc.prosperity >= 75) {
    priceMultiplier -= 0.1;
    mechanicalHints.push("Comercio próspero: fácil encontrar equipo (-10% precios).");
  }

  if (loc.reputation <= -50) {
    priceMultiplier += 0.3;
    mechanicalHints.push(
      "Infamia local: mercaderes te temen o rechazan (+30% precios); ventaja en Intimidación, desventaja en Persuasión."
    );
  } else if (loc.reputation <= -20) {
    priceMultiplier += 0.1;
    mechanicalHints.push("Mala fama: los locales desconfían (+10% precios).");
  } else if (loc.reputation >= 50) {
    priceMultiplier -= 0.15;
    mechanicalHints.push(
      "Héroe local: descuentos (-15%) y ventaja en Persuasión con ciudadanos."
    );
  }

  if (loc.guardAlert >= 70) {
    mechanicalHints.push(
      "Alerta máxima de la guardia: patrullas constantes; desventaja en Sigilo en calles abiertas."
    );
  } else if (loc.guardAlert >= 40) {
    mechanicalHints.push("Guardia en alerta: controles en puertas y tabernas.");
  }

  if (loc.orderLevel <= 25) {
    mechanicalHints.push("Anarquía / Ley del más fuerte: pocas patrullas, alto riesgo de emboscadas.");
  }

  const pct = Math.round((priceMultiplier - 1) * 100);
  const priceLabel =
    pct === 0 ? "Precios normales" : pct > 0 ? `Precios +${pct}%` : `Precios ${pct}%`;

  return {
    priceMultiplier: Number(priceMultiplier.toFixed(2)),
    priceLabel,
    mechanicalHints,
    bountyRisk: loc.reputation <= -40 || loc.guardAlert >= 75,
  };
}

export interface WorldTickResult {
  updatedLocations: LocationRecord[];
  newClocks: Omit<ThreatClock, "id" | "campaignId">[];
  eventsLog: string[];
  nextTimeLabel: string;
}

export const TIME_SLOTS = ["Amanecer", "Mediodía", "Atardecer", "Anochecer", "Noche cerrada"];

// Harptos month names (first word of FORGOTTEN_REALMS_CALENDAR); each month has 30 days.
const HARPTOS_MONTHS = [
  "Martillo", "Alturiak", "Ches", "Tarsakh", "Mirtul", "Kythorn",
  "Flamerule", "Eleasis", "Eleint", "Marpenoth", "Uktar", "Nightal",
];

function stripAccents(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Index of the time-of-day slot named in the label, or -1. "Noche cerrada" wins over "Anochecer". */
function findSlotIndex(label: string): number {
  const norm = stripAccents(label);
  for (const idx of [4, 3, 0, 1, 2]) {
    if (norm.includes(stripAccents(TIME_SLOTS[idx]))) return idx;
  }
  return -1;
}

const HARPTOS_DATE = /(\d+)\s+de\s+([A-Za-zÀ-ÿ]+)/;

/** True when advanceInWorldTime understands the label (so the Referee can be held to that format). */
export function isStructuredWorldTime(label: string): boolean {
  return findSlotIndex(label) !== -1 && (/D[ií]a\s+\d+/i.test(label) || HARPTOS_DATE.test(label));
}

function replaceSlot(label: string, nextSlot: string): string {
  const pattern = /noche cerrada|anochecer|amanecer|medio\s?d[ií]a|atardecer/i;
  return pattern.test(label) ? label.replace(pattern, nextSlot) : `${label}, ${nextSlot}`;
}

/**
 * Advances in-world time by N day slots while PRESERVING the campaign's calendar format:
 * - "Día 3 — Atardecer"                 → "Día 4 — Amanecer" (after 3 slots)
 * - "1494 CV · 30 de Tarsakh, Noche cerrada" → "1494 CV · 1 de Mirtul, Amanecer"
 * Free-form labels fall back to the classic "Día N — Slot" format.
 */
export function advanceInWorldTime(currentTime: string, steps = 1): string {
  let slotIdx = findSlotIndex(currentTime);
  const hadSlot = slotIdx !== -1;
  if (!hadSlot) slotIdx = 3; // Anochecer default

  const totalSlots = slotIdx + steps;
  const daysPassed = Math.floor(totalSlots / TIME_SLOTS.length);
  const nextSlot = TIME_SLOTS[((totalSlots % TIME_SLOTS.length) + TIME_SLOTS.length) % TIME_SLOTS.length];

  // 1. Harptos calendar ("<n> de <Mes>"): keep year/month format and roll over 30-day months.
  const harptos = currentTime.match(HARPTOS_DATE);
  const monthIdx = harptos
    ? HARPTOS_MONTHS.findIndex((m) => stripAccents(m) === stripAccents(harptos[2]))
    : -1;
  if (harptos && monthIdx !== -1 && hadSlot) {
    let day = parseInt(harptos[1], 10) + daysPassed;
    let month = monthIdx;
    let yearBump = 0;
    while (day > 30) {
      day -= 30;
      month += 1;
      if (month >= HARPTOS_MONTHS.length) {
        month = 0;
        yearBump += 1;
      }
    }
    let label = currentTime.replace(harptos[0], `${day} de ${HARPTOS_MONTHS[month]}`);
    if (yearBump) {
      label = label.replace(/(\d{3,4})\s*CV/, (_m, y: string) => `${parseInt(y, 10) + yearBump} CV`);
    }
    return replaceSlot(label, nextSlot);
  }

  // 2. "Día N" format (default)
  const dayMatch = currentTime.match(/D[ií]a\s+(\d+)/i);
  const day = (dayMatch ? parseInt(dayMatch[1], 10) : 1) + daysPassed;
  return `Día ${day} — ${nextSlot}`;
}

export function simulateWorldTick(params: {
  locations: LocationRecord[];
  clocks: ThreatClock[];
  currentTime: string;
  timeSteps?: number;
}): WorldTickResult {
  const steps = Math.max(1, params.timeSteps ?? 2);
  const nextTimeLabel = advanceInWorldTime(params.currentTime, steps);
  const updatedLocations = structuredClone(params.locations);
  const newClocks: Omit<ThreatClock, "id" | "campaignId">[] = [];
  const eventsLog: string[] = [];

  // 1. Collect hot rumors (heat >= 2) to propagate to other discovered settlements
  const hotRumors: Array<{ source: string; text: string; heat: 1 | 2 | 3 }> = [];
  for (const loc of updatedLocations) {
    for (const r of loc.rumors) {
      if (r.heat >= 2) {
        hotRumors.push({ source: loc.name, text: r.text, heat: r.heat });
      }
    }
  }

  for (const loc of updatedLocations) {
    // Guard alert cools slightly over time if not in extreme chaos
    if (loc.guardAlert > 15 && loc.reputation > -40) {
      const cool = Math.min(loc.guardAlert - 15, steps * 5);
      loc.guardAlert -= cool;
      if (cool > 0) {
        eventsLog.push(`${loc.name}: la alerta de la guardia baja a ${loc.guardAlert}%.`);
      }
    }

    // Propagate regional rumors from other settlements
    for (const hr of hotRumors) {
      if (hr.source === loc.name) continue;
      const alreadyHas = loc.rumors.some(
        (r) => r.text.toLowerCase() === hr.text.toLowerCase()
      );
      if (!alreadyHas && (hr.heat >= 3 || steps >= 2)) {
        loc.rumors.push({
          text: hr.text,
          heat: hr.heat === 3 ? 2 : 1,
          createdAt: new Date().toISOString(),
        });
        loc.rumors = loc.rumors.slice(-10);
        eventsLog.push(`Rumores desde ${hr.source} han llegado a ${loc.name}.`);
      }
    }

    // High infamy or lockdown spawns a Bounty / Manhunt Threat Clock if not already active
    const mods = getSettlementModifiers(loc);
    if (mods.bountyRisk) {
      const clockTitle = `Búsqueda y Captura (${loc.name})`;
      const exists =
        params.clocks.some(
          (c) => c.title.toLowerCase() === clockTitle.toLowerCase()
        ) ||
        newClocks.some(
          (c) => c.title.toLowerCase() === clockTitle.toLowerCase()
        );
      if (!exists) {
        newClocks.push({
          title: clockTitle,
          segments: 6,
          filled: 1,
          hidden: false,
          description: `Las autoridades o facciones de ${loc.name} están organizando una batida contra ti.`,
        });
        eventsLog.push(`¡Nuevo reloj de amenaza: ${clockTitle}!`);
      }
    }
  }

  if (eventsLog.length === 0) {
    eventsLog.push(`El tiempo avanza hasta ${nextTimeLabel}. El mundo sigue su curso en calma aparente.`);
  }

  return {
    updatedLocations,
    newClocks,
    eventsLog,
    nextTimeLabel,
  };
}

/** How the hero feels about someone, in words a player can read. */
function relationWords(n: NpcRecord): string {
  const parts: string[] = [];
  if (n.trust >= 40) parts.push("confía en ti");
  else if (n.trust <= -30) parts.push("desconfía de ti");
  if ((n.affection ?? 0) >= 50) parts.push("te aprecia");
  if (n.fear >= 50) parts.push("te teme");
  if (n.respect >= 40) parts.push("te respeta");
  else if (n.respect <= -30) parts.push("te desprecia");
  return parts.join(", ");
}

function isHere(n: NpcRecord, currentLocation: string): boolean {
  const a = sceneNorm(n.location || "");
  const b = sceneNorm(currentLocation);
  const bBase = sceneNorm(currentLocation.split("(")[0]);
  return Boolean(a) && (a === b || a.includes(bBase) || b.includes(a));
}

/**
 * The people block of every prompt, with information fog:
 * - DM view: full cards ONLY for who is in the scene right now (or named by the player); everyone else in
 *   the settlement is a one-liner marked known/unknown to the hero, and the rest of the world is far away.
 * - Player view (out of character): only people the hero has met, without secrets, agendas or stats.
 */
export function buildInformationFogNpcSection(
  npcs: NpcRecord[],
  currentLocation: string,
  queryHint = "",
  scene: SceneState | null = null,
  audience: "dm" | "player" = "dm"
): string {
  if (npcs.length === 0) return audience === "dm" ? "Ninguno registrado aún." : "Aún no conoces a nadie por su nombre.";

  const refs = npcs.map((n) => ({ name: n.name, discovered: n.statblock?.discovered !== false }));
  const inSceneNames = new Set(
    sceneNames(scene)
      .map((nm) => matchNpc(nm, refs)?.name)
      .filter((nm): nm is string => Boolean(nm))
  );
  const queryLower = sceneNorm(queryHint);
  const mentioned = (n: NpcRecord) =>
    Boolean(queryLower) &&
    n.name
      .split(/\s+/)
      .map(sceneNorm)
      .filter((p) => p.length >= 4)
      .some((p) => ` ${queryLower} `.includes(` ${p} `));
  const known = (n: NpcRecord) => n.statblock?.discovered !== false;

  if (audience === "player") {
    const met = npcs.filter(known);
    if (!met.length) return "Aún no conoces a nadie por su nombre.";
    return met
      .sort((a, b) => Number(inSceneNames.has(b.name)) - Number(inSceneNames.has(a.name)))
      .slice(0, 25)
      .map((n) => {
        const where = inSceneNames.has(n.name) ? "aquí, en la escena" : n.location ? `visto por última vez en ${n.location}` : "paradero desconocido";
        const rel = relationWords(n);
        return `- ${n.name} (${n.title}${n.status === "dead" ? ", muerto" : ""}) — ${where}${rel ? `; ${rel}` : ""}`;
      })
      .join("\n");
  }

  const scenePeople: NpcRecord[] = [];
  const named: NpcRecord[] = [];
  const area: NpcRecord[] = [];
  const distantPool: Array<{ npc: NpcRecord; priority: number }> = [];

  for (const n of npcs) {
    if (inSceneNames.has(n.name)) scenePeople.push(n);
    else if (mentioned(n)) named.push(n);
    else if (isHere(n, currentLocation)) area.push(n);
    else {
      // Score distant NPCs so dead, met or major plot NPCs never vanish in 100+ NPC worlds.
      let priority = 0;
      if (n.status === "dead") priority += 40;
      if (known(n)) priority += 25;
      if (n.memories && n.memories.length > 0) priority += 20;
      if (n.statblock?.archetype === "antagonist") priority += 18;
      if (n.statblock?.archetype === "faction_leader") priority += 12;
      if (n.statblock?.recruitable) priority += 10;
      distantPool.push({ npc: n, priority });
    }
  }

  const knowTag = (n: NpcRecord) =>
    known(n) ? "" : " [el héroe NO sabe su nombre: preséntalo por su aspecto u oficio hasta que se presente]";

  const formatNpc = (n: NpcRecord) => {
    const mems = n.memories?.length
      ? ` | Recuerdos propios: ${n.memories
          .slice(-4)
          .map((m) => `"${m.summary}"`)
          .join("; ")}`
      : "";
    const pocketsStr =
      n.statblock && Array.isArray(n.statblock.pockets)
        ? n.statblock.pockets.length > 0
          ? `, Bolsillos reales: [${n.statblock.pockets.join(", ")}]`
          : `, Bolsillos reales: [VACÍOS — nada de valor]`
        : "";
    const recruitStr = n.statblock?.recruitable ? ", Posible compañero" : "";
    const appearanceStr = n.statblock?.appearance ? ` | Aspecto: ${n.statblock.appearance}` : "";
    const personalityStr = n.statblock?.personality ? ` | Personalidad: ${n.statblock.personality}` : "";
    const likesStr = n.statblock?.likes?.length ? ` | Le gusta: ${n.statblock.likes.join(", ")}` : "";
    const dislikesStr = n.statblock?.dislikes?.length ? ` | Detesta: ${n.statblock.dislikes.join(", ")}` : "";
    const topicsStr = n.statblock?.topics?.length ? ` | Disfruta hablando de: ${n.statblock.topics.join(", ")}` : "";
    const intimacyStr = audience === "dm" && n.statblock?.intimacy ? ` | En la intimidad: ${n.statblock.intimacy}` : "";
    const stage = affectionStage(n.affection ?? 0);
    const stageStr = (n.affection ?? 0) > 0 ? ` | Vínculo con el héroe: ${stage.label} (abierto a: ${stage.openTo})` : "";
    const sb = n.statblock
      ? ` [Ficha: PG ${n.statblock.currentHp}/${n.statblock.maxHp}, CA ${n.statblock.ac}, Atq +${n.statblock.attackBonus} ${n.statblock.damageDice}${pocketsStr}${recruitStr}]`
      : "";
    return `- ${n.name} (${n.title}, estado: ${n.status}, lugar: ${n.location || "?"} | Amor/Afecto: ${n.affection ?? 0}/100, Lealtad: ${n.trust}, Respeto: ${n.respect}, Miedo: ${n.fear})${knowTag(n)}${sb}: ${n.description}${appearanceStr}${personalityStr}${likesStr}${dislikesStr}${topicsStr}${intimacyStr}${stageStr}${n.agenda ? ` | Agenda: ${n.agenda}` : ""}${mems}${n.secrets ? ` [SECRETO DM: ${n.secrets}]` : ""}`;
  };

  const formatAreaNpc = (n: NpcRecord) =>
    `- ${n.name} (${n.title}${n.location ? `, ${n.location}` : ""}${n.status === "dead" ? ", MUERTO" : ""})${known(n) ? " [conocido]" : " [DESCONOCIDO para el héroe]"}${n.agenda ? `: ${n.agenda.slice(0, 120)}` : ""}`;

  const formatDistantNpc = (n: NpcRecord) => {
    const statusTag = n.status === "dead" ? "MUERTO (no resucitar)" : n.status;
    const mem = n.memories?.length ? ` · Último recuerdo: "${n.memories[n.memories.length - 1].summary}"` : "";
    return `- ${n.name} (${n.title}, en ${n.location || "?"}, ${statusTag}${known(n) ? "" : ", desconocido para el héroe"})${mem}`;
  };

  const blocks: string[] = [];
  blocks.push(
    scenePeople.length
      ? `[EN LA ESCENA AHORA — pueden actuar y hablar]:\n${scenePeople.map(formatNpc).join("\n")}`
      : "[EN LA ESCENA AHORA]: ningún PNJ con nombre registrado (puede haber gente anónima: ver ESCENA ACTUAL)."
  );
  if (named.length) {
    blocks.push(`[MENCIONADOS POR EL JUGADOR — NO están aquí salvo que la escena lo diga]:\n${named.slice(0, 4).map(formatNpc).join("\n")}`);
  }
  if (area.length) {
    const shown = area.slice(0, 20);
    blocks.push(
      `[EN ESTA ZONA PERO FUERA DE LA ESCENA — NO están aquí; solo aparecen si el héroe va a su sitio o la historia los trae, y si son DESCONOCIDOS no digas su nombre]:\n${shown.map(formatAreaNpc).join("\n")}${area.length > shown.length ? `\n… y ${area.length - shown.length} más` : ""}`
    );
  }
  const distant = distantPool
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 12)
    .map((x) => x.npc);
  if (distant.length) {
    blocks.push(`[EN OTRAS UBICACIONES — NIEBLA DE INFORMACIÓN: NO saben lo que pasa aquí]:\n${distant.map(formatDistantNpc).join("\n")}`);
  }
  return blocks.join("\n\n");
}

export function resolveEnemyStatblockFromNpc(
  enemyName: string,
  npcs: NpcRecord[]
): Partial<Combatant> | null {
  const match = npcs.find(
    (n) =>
      n.status === "alive" &&
      (n.name.toLowerCase() === enemyName.toLowerCase() ||
        enemyName.toLowerCase().includes(n.name.toLowerCase()))
  );
  if (!match?.statblock) return null;
  return {
    maxHp: match.statblock.maxHp,
    currentHp: match.statblock.currentHp,
    ac: match.statblock.ac,
    attackBonus: match.statblock.attackBonus,
    damageDice: match.statblock.damageDice,
  };
}
