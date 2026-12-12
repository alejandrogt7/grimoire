import {
  Combatant,
  LocationRecord,
  NpcRecord,
  ThreatClock,
} from "@/types/game";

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

const TIME_SLOTS = ["Amanecer", "Mediodía", "Atardecer", "Anochecer", "Noche cerrada"];

export function advanceInWorldTime(currentTime: string, steps = 1): string {
  const dayMatch = currentTime.match(/Día\s+(\d+)/i);
  let day = dayMatch ? parseInt(dayMatch[1], 10) : 1;

  let slotIdx = TIME_SLOTS.findIndex((s) =>
    currentTime.toLowerCase().includes(s.toLowerCase())
  );
  if (slotIdx === -1) slotIdx = 3; // Anochecer default

  const totalSlots = slotIdx + steps;
  day += Math.floor(totalSlots / TIME_SLOTS.length);
  const nextSlot = TIME_SLOTS[((totalSlots % TIME_SLOTS.length) + TIME_SLOTS.length) % TIME_SLOTS.length];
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

export function buildInformationFogNpcSection(
  npcs: NpcRecord[],
  currentLocation: string
): string {
  if (npcs.length === 0) return "Ninguno registrado aún.";

  const locLower = currentLocation.toLowerCase();
  const present: NpcRecord[] = [];
  const distant: NpcRecord[] = [];

  for (const n of npcs.slice(0, 14)) {
    const nLoc = (n.location || "").toLowerCase();
    if (!nLoc || nLoc === locLower || locLower.includes(nLoc) || nLoc.includes(locLower)) {
      present.push(n);
    } else {
      distant.push(n);
    }
  }

  const formatNpc = (n: NpcRecord) => {
    const mems = n.memories?.length
      ? ` | Recuerdos propios: ${n.memories
          .slice(-4)
          .map((m) => `"${m.summary}"`)
          .join("; ")}`
      : "";
    const sb = n.statblock
      ? ` [Ficha: PG ${n.statblock.currentHp}/${n.statblock.maxHp}, CA ${n.statblock.ac}, Atq +${n.statblock.attackBonus} ${n.statblock.damageDice}]`
      : "";
    return `- ${n.name} (${n.title}, estado: ${n.status}, lugar: ${n.location || "?"} | Confianza: ${n.trust}, Miedo: ${n.fear}, Respeto: ${n.respect})${sb}: ${n.description}${n.agenda ? ` | Agenda: ${n.agenda}` : ""}${mems}${n.secrets ? ` [SECRETO DM: ${n.secrets}]` : ""}`;
  };

  const blocks: string[] = [];
  if (present.length) {
    blocks.push(
      `[PRESENTES O EN LA ZONA ACTUAL — pueden reaccionar a lo que ocurra aquí]:\n${present.map(formatNpc).join("\n")}`
    );
  }
  if (distant.length) {
    blocks.push(
      `[EN OTRAS UBICACIONES — NIEBLA DE INFORMACIÓN: NO saben lo que pasa aquí salvo rumores o mensajeros]:\n${distant.map(formatNpc).join("\n")}`
    );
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
