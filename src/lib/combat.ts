import {
  ActionEconomy,
  Character,
  Combatant,
  CombatState,
  CombatZone,
  TerrainFeature,
} from "@/types/game";
import { applyCharacterPatch, randomDie, rollD20, rollFormula } from "./rules";

export const FRESH_ACTION_ECONOMY: ActionEconomy = {
  actionUsed: false,
  bonusActionUsed: false,
  movementUsed: false,
  reactionUsed: false,
};

export interface ClassTacticalMove {
  id: string;
  label: string;
  cost: "action" | "bonus" | "reaction";
  hint: string;
  promptTemplate: (targetName: string, weaponName: string) => string;
}

export function getClassTacticalAbilities(character: Character): ClassTacticalMove[] {
  const cls = character.className.toLowerCase();

  if (cls.includes("pícaro") || cls.includes("picaro")) {
    return [
      {
        id: "sneak_attack",
        label: "Ataque Furtivo (+1d6)",
        cost: "action",
        hint: "Aprovecha ventaja o distracción para clavar daño extra letal.",
        promptTemplate: (t, w) =>
          `Busco un ángulo letal y lanzo un Ataque Furtivo contra ${t} con ${w}.`,
      },
      {
        id: "cunning_hide",
        label: "Acción Astuta: Esconderse",
        cost: "bonus",
        hint: "Acción adicional para ganar estado Oculto y ventaja en el próximo ataque.",
        promptTemplate: () =>
          "Uso Acción Astuta para deslizarme entre sombras y cobertura, escondiéndome para preparar el siguiente golpe.",
      },
    ];
  }

  if (cls.includes("guerrero")) {
    return [
      {
        id: "second_wind",
        label: "Tomar Aliento",
        cost: "bonus",
        hint: "Recupera 1d10 + nivel PG como acción adicional.",
        promptTemplate: () =>
          "Uso Tomar Aliento para recuperar fuerzas en mitad del combate y mantengo la guardia alta.",
      },
      {
        id: "shove_prone",
        label: "Derribar / Empujar",
        cost: "action",
        hint: "Prueba de Atletismo para tirar al suelo al rival y ganar ventaja.",
        promptTemplate: (t) =>
          `Cargo contra ${t} intentando derribarlo al suelo con un empujón táctico.`,
      },
    ];
  }

  if (cls.includes("bárbaro") || cls.includes("barbaro")) {
    return [
      {
        id: "rage",
        label: "Entrar en Furia",
        cost: "bonus",
        hint: "+2 daño cuerpo a cuerpo, ventaja en FUE y resistencia física.",
        promptTemplate: () =>
          "Desato mi Furia con un rugido, ignorando el dolor y lanzándome a la refriega.",
      },
      {
        id: "reckless",
        label: "Ataque Temerario",
        cost: "action",
        hint: "Atacas con ventaja, pero los enemigos ganan ventaja contra ti.",
        promptTemplate: (t, w) =>
          `Lanzo un Ataque Temerario a matar contra ${t} con ${w}, dejando de lado mi defensa.`,
      },
    ];
  }

  if (cls.includes("paladín") || cls.includes("paladin")) {
    return [
      {
        id: "smite",
        label: "Castigo Divino",
        cost: "action",
        hint: "Imbuye tu golpe de energía radiante/abrasadora gastando un espacio.",
        promptTemplate: (t, w) =>
          `Golpeo a ${t} con ${w} canalizando un Castigo Divino en el impacto.`,
      },
      {
        id: "lay_on_hands",
        label: "Imposición de Manos",
        cost: "action",
        hint: "Cura heridas propias o de un aliado al tacto.",
        promptTemplate: () =>
          "Canalizo Imposición de Manos para cerrar mis heridas en combate.",
      },
    ];
  }

  if (cls.includes("brujo")) {
    return [
      {
        id: "hex",
        label: "Maleficio (Hex)",
        cost: "bonus",
        hint: "Maldice al rival (+1d6 necrótico a tus impactos).",
        promptTemplate: (t) =>
          `Lanzo Maleficio (Hex) sobre ${t} debilitando su cuerpo y marcándolo con energía oscura.`,
      },
      {
        id: "eldritch_blast",
        label: "Descarga Sobrenatural",
        cost: "action",
        hint: "Truco a distancia (1d10 fuerza).",
        promptTemplate: (t) =>
          `Disparo una Descarga Sobrenatural directa al pecho de ${t}.`,
      },
    ];
  }

  if (cls.includes("mago")) {
    return [
      {
        id: "fire_bolt",
        label: "Descarga de Fuego",
        cost: "action",
        hint: "Truco arcano (1d10 fuego).",
        promptTemplate: (t) => `Lanzo Descarga de Fuego contra ${t}.`,
      },
      {
        id: "shield_spell",
        label: "Escudo Arcano (+5 CA)",
        cost: "reaction",
        hint: "Reacción defensiva gastando un espacio de nivel 1.",
        promptTemplate: () =>
          "Preparo Escudo Arcano como reacción lista para desviar el próximo golpe enemigo.",
      },
    ];
  }

  if (cls.includes("clérigo") || cls.includes("clerigo")) {
    return [
      {
        id: "sacred_flame",
        label: "Llama Sagrada",
        cost: "action",
        hint: "Fuego radiante (1d8, ignora cobertura).",
        promptTemplate: (t) => `Invoco Llama Sagrada descendiendo sobre ${t}.`,
      },
      {
        id: "healing_word",
        label: "Palabra de Curación",
        cost: "bonus",
        hint: "Acción adicional para curarte 1d4 + SAB PG.",
        promptTemplate: () =>
          "Pronuncio una Palabra de Curación para recomponer mis heridas sin perder el ritmo.",
      },
    ];
  }

  if (cls.includes("explorador")) {
    return [
      {
        id: "hunters_mark",
        label: "Marca del Cazador",
        cost: "bonus",
        hint: "+1d6 extra a cada impacto contra la presa marcada.",
        promptTemplate: (t) =>
          `Fijo la Marca del Cazador sobre ${t} buscando sus puntos débiles.`,
      },
    ];
  }

  if (cls.includes("bardo")) {
    return [
      {
        id: "vicious_mockery",
        label: "Burla Dañina",
        cost: "action",
        hint: "1d4 psíquico y desventaja al próximo ataque del rival.",
        promptTemplate: (t) =>
          `Lanzo una Burla Dañina cargada de veneno mental contra ${t} para desconcentrarlo.`,
      },
    ];
  }

  return [];
}

export function computeEnemyMorale(enemy: Combatant): "steady" | "shaken" | "broken" {
  if (enemy.currentHp <= 0) return "broken";
  const pct = enemy.currentHp / Math.max(1, enemy.maxHp);
  if (pct <= 0.25) return "broken";
  if (pct <= 0.5) return "shaken";
  return "steady";
}

export function buildDefaultTerrainForLocation(locationName: string): TerrainFeature[] {
  const loc = locationName.toLowerCase();
  if (loc.includes("posada") || loc.includes("taberna") || loc.includes("cantina")) {
    return [
      {
        id: crypto.randomUUID(),
        name: "Mesas de roble",
        zone: "melee",
        effect: "Volcar para ganar Cobertura (+2 CA)",
      },
      {
        id: crypto.randomUUID(),
        name: "Brasero encendido",
        zone: "near",
        effect: "Empujar rival o arrojar brasas (1d6 fuego)",
      },
      {
        id: crypto.randomUUID(),
        name: "Lámpara colgante",
        zone: "far",
        effect: "Cortar cuerda para derribar en área (2d6)",
      },
    ];
  }

  if (loc.includes("ciudad") || loc.includes("calle") || loc.includes("puerto") || loc.includes("barrio") || loc.includes("villa")) {
    return [
      {
        id: crypto.randomUUID(),
        name: "Carreta y barriles",
        zone: "near",
        effect: "Cobertura (+2 CA) o barril inflamable",
      },
      {
        id: crypto.randomUUID(),
        name: "Callejón estrecho",
        zone: "melee",
        effect: "Cuello de botella: evita ser rodeado",
      },
      {
        id: crypto.randomUUID(),
        name: "Tejado bajo",
        zone: "far",
        effect: "Terreno elevado: ventaja a distancia",
      },
    ];
  }

  return [
    {
      id: crypto.randomUUID(),
      name: "Rocas / Columnas",
      zone: "near",
      effect: "Cobertura media (+2 CA contra proyectiles)",
    },
    {
      id: crypto.randomUUID(),
      name: "Terreno inestable",
      zone: "melee",
      effect: "Fácil derribar rivales o frenar cargas",
    },
    {
      id: crypto.randomUUID(),
      name: "Posición elevada",
      zone: "far",
      effect: "Ventaja táctica para arcos y conjuros",
    },
  ];
}

export function getActiveCombatant(combat: CombatState): Combatant | null {
  if (!combat.active || combat.combatants.length === 0) return null;
  const idx = ((combat.turnIndex % combat.combatants.length) + combat.combatants.length) % combat.combatants.length;
  return combat.combatants[idx] || null;
}

export function moveCombatantToZone(
  combat: CombatState,
  combatantId: string,
  targetZone: CombatZone
): CombatState {
  const next: CombatState = structuredClone(combat);
  const unit = next.combatants.find((c) => c.id === combatantId);
  if (!unit) return next;
  unit.zone = targetZone;
  next.actionEconomy = {
    ...(next.actionEconomy || FRESH_ACTION_ECONOMY),
    movementUsed: true,
  };
  return next;
}

export function movePlayerWithOpportunityCheck(
  combat: CombatState,
  character: Character,
  targetZone: CombatZone
): {
  combat: CombatState;
  character: Character;
  logs: string[];
} {
  let nextCombat = structuredClone(combat);
  let nextChar = structuredClone(character);
  const logs: string[] = [];

  const player = nextCombat.combatants.find((c) => c.kind === "player");
  if (!player) return { combat: nextCombat, character: nextChar, logs };

  const leavingMelee = player.zone === "melee" && targetZone !== "melee";

  // D&D 5e Opportunity Attack: leaving melee reach without Disengaging triggers 1 enemy reaction attack!
  if (leavingMelee && !player.disengaged) {
    const threats = nextCombat.combatants.filter(
      (c) =>
        c.kind === "enemy" &&
        c.currentHp > 0 &&
        c.zone === "melee" &&
        !c.surprised &&
        !c.reactionUsed
    );

    const effectiveAc = nextChar.ac + (player.cover ? 2 : 0);
    for (const enemy of threats) {
      enemy.reactionUsed = true;
      const advMode = player.dodging ? "disadvantage" : "normal";
      const d20 = rollD20(advMode);
      const atkTotal = d20.chosen + (enemy.attackBonus ?? 3);
      const hit = d20.critical === "nat20" || (d20.critical !== "nat1" && atkTotal >= effectiveAc);
      if (hit) {
        const baseDice = enemy.damageDice || "1d6+1";
        let dmg = Math.max(1, rollFormula(baseDice).total);
        if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(baseDice).total);
        const patched = applyCharacterPatch(nextChar, { hpDelta: -dmg });
        nextChar = patched.character;
        player.currentHp = nextChar.currentHp;
        logs.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): ¡Impacta por ${dmg} PG!`
        );
      } else {
        logs.push(
          `⚡ Ataque de Oportunidad de ${enemy.name} (${atkTotal} vs CA ${effectiveAc}): Falla mientras retrocedes.`
        );
      }
    }
  }

  nextCombat = moveCombatantToZone(nextCombat, player.id, targetZone);
  const zoneLabel =
    targetZone === "melee" ? "Cuerpo a cuerpo" : targetZone === "near" ? "Cercano" : "Lejano";
  logs.push(`Te mueves a zona ${zoneLabel}.`);
  return { combat: nextCombat, character: nextChar, logs };
}

export function toggleCombatantCover(
  combat: CombatState,
  combatantId: string
): CombatState {
  const next: CombatState = structuredClone(combat);
  const unit = next.combatants.find((c) => c.id === combatantId);
  if (!unit) return next;
  unit.cover = !unit.cover;
  return next;
}

export function applyPlayerCombatStance(
  combat: CombatState,
  stance: "dodge" | "disengage" | "hide"
): { combat: CombatState; log: string } {
  const next = structuredClone(combat);
  const player = next.combatants.find((c) => c.kind === "player");
  if (!player) return { combat: next, log: "" };

  const econ = { ...(next.actionEconomy || FRESH_ACTION_ECONOMY) };
  if (stance === "dodge") {
    player.dodging = true;
    econ.actionUsed = true;
    next.actionEconomy = econ;
    return {
      combat: next,
      log: "🛡️ Esquivar (Acción): los ataques enemigos contra ti tienen Desventaja hasta tu próximo turno.",
    };
  }
  if (stance === "disengage") {
    player.disengaged = true;
    econ.actionUsed = true;
    next.actionEconomy = econ;
    return {
      combat: next,
      log: "💨 Destrabarse (Acción): puedes salir de Cuerpo a cuerpo este turno sin sufrir Ataques de Oportunidad.",
    };
  }
  player.hidden = true;
  econ.bonusActionUsed = true;
  next.actionEconomy = econ;
  return {
    combat: next,
    log: "👁️ Oculto: ganas Ventaja automática en tu próximo ataque desde las sombras.",
  };
}

function stepZoneToward(from: CombatZone, target: CombatZone): CombatZone {
  if (from === target) return from;
  if (from === "far" && target === "melee") return "near";
  if (from === "melee" && target === "far") return "near";
  return target;
}

/**
 * Advances real D&D 5e Initiative turn-by-turn from the current turnIndex until
 * it lands on the Player's next actionable turn (resolving Enemy & Companion turns
 * deterministically with real d20 rolls, Surprise skipping on Round 1, Cover, Dodge, and Morale!).
 */
export function advanceInitiativeToPlayerTurn(params: {
  combat: CombatState;
  character: Character;
  fromEndPlayerTurn: boolean;
}): {
  combat: CombatState;
  character: Character;
  turnEvents: string[];
  combatEnded: boolean;
} {
  const nextCombat = structuredClone(params.combat);
  let nextChar = structuredClone(params.character);
  const turnEvents: string[] = [];

  if (!nextCombat.active || nextCombat.combatants.length === 0) {
    return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: false };
  }

  const totalUnits = nextCombat.combatants.length;

  const advancePointer = () => {
    nextCombat.turnIndex = (nextCombat.turnIndex + 1) % totalUnits;
    if (nextCombat.turnIndex === 0) {
      nextCombat.round += 1;
      turnEvents.push(`— Comienza la Ronda ${nextCombat.round} —`);
    }
  };

  // If the player just clicked "End Turn", step off the player's turn first
  if (params.fromEndPlayerTurn) {
    advancePointer();
  }

  let safetyLoops = 0;
  const maxSteps = totalUnits * 2 + 2;

  while (safetyLoops < maxSteps) {
    safetyLoops++;
    const actor = nextCombat.combatants[nextCombat.turnIndex];
    if (!actor) break;

    // Skip dead units automatically
    if (actor.currentHp <= 0) {
      advancePointer();
      continue;
    }

    // Reset reaction at the start of each creature's own turn (official 5e rule!)
    actor.reactionUsed = false;

    if (actor.kind === "player") {
      // Clear start-of-turn stances from previous round
      actor.dodging = false;
      actor.disengaged = false;
      actor.currentHp = nextChar.currentHp;
      actor.maxHp = nextChar.maxHp;
      actor.ac = nextChar.ac;

      // Official 5e Surprise: if player was surprised on Round 1, they lose this turn and clear Surprised
      if (actor.surprised) {
        actor.surprised = false;
        turnEvents.push(
          `💫 ${actor.name} estaba sorprendido y pierde su turno en la Ronda ${nextCombat.round} (ya puede usar Reacciones).`
        );
        advancePointer();
        continue;
      }

      // Landed cleanly on Player's active turn!
      nextCombat.actionEconomy = { ...FRESH_ACTION_ECONOMY };
      break;
    }

    // Surprised NPC/Enemy skips turn on Round 1 and clears Surprised
    if (actor.surprised) {
      actor.surprised = false;
      turnEvents.push(
        `💫 ${actor.name} está sorprendido y no puede actuar este turno.`
      );
      advancePointer();
      continue;
    }

    if (actor.kind === "companion") {
      const target = nextCombat.combatants
        .filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered)
        .sort((a, b) => a.currentHp - b.currentHp)[0];
      if (target) {
        if (actor.zone !== target.zone) {
          actor.zone = stepZoneToward(actor.zone, target.zone);
        }
        const d20 = rollD20("normal");
        const atk = d20.chosen + (actor.attackBonus ?? 3);
        if (d20.critical === "nat20" || (d20.critical !== "nat1" && atk >= target.ac)) {
          const dmgDice = actor.damageDice || "1d6+1";
          let dmg = Math.max(1, rollFormula(dmgDice).total);
          if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dmgDice).total);
          target.currentHp = Math.max(0, target.currentHp - dmg);
          target.morale = computeEnemyMorale(target);
          turnEvents.push(
            `🤝 ${actor.name} ataca a ${target.name} (${atk} vs CA ${target.ac}): ¡impacta por ${dmg} PG${target.currentHp === 0 ? " y lo abate!" : ` (${target.currentHp}/${target.maxHp})`}`
          );
        } else {
          turnEvents.push(
            `🤝 ${actor.name} intenta golpear a ${target.name} (${atk} vs CA ${target.ac}), pero falla.`
          );
        }
      }
      advancePointer();
      continue;
    }

    // Enemy Turn (tactical AI + real d20 roll vs Player AC/Cover/Dodge!)
    const player = nextCombat.combatants.find((c) => c.kind === "player");
    if (player && player.currentHp > 0) {
      actor.morale = computeEnemyMorale(actor);

      // Broken morale check: 40% chance cowards retreat / yield instead of suicidal attack
      if (actor.morale === "broken" && randomDie(10) <= 4) {
        actor.zone = "far";
        turnEvents.push(
          `🏳️ ${actor.name} (moral quebrada) retrocede a zona Lejana buscando huir o rendirse.`
        );
        advancePointer();
        continue;
      }

      // Close distance if not in melee/near range
      if (actor.zone !== player.zone) {
        actor.zone = stepZoneToward(actor.zone, player.zone);
        turnEvents.push(
          `👣 ${actor.name} avanza hacia zona ${actor.zone === "melee" ? "Cuerpo a cuerpo" : actor.zone === "near" ? "Cercano" : "Lejano"}.`
        );
      }

      // Attack if in melee or near zone
      if (actor.zone === player.zone || actor.zone === "near") {
        const effectiveAc = nextChar.ac + (player.cover ? 2 : 0);
        const advMode = player.dodging ? "disadvantage" : "normal";
        const d20 = rollD20(advMode);
        const atkTotal = d20.chosen + (actor.attackBonus ?? 3);
        const hit =
          d20.critical === "nat20" ||
          (d20.critical !== "nat1" && atkTotal >= effectiveAc);

        if (hit) {
          const dmgDice = actor.damageDice || "1d6+1";
          let dmg = Math.max(1, rollFormula(dmgDice).total);
          if (d20.critical === "nat20") {
            dmg += Math.max(1, rollFormula(dmgDice).total);
          }
          const patched = applyCharacterPatch(nextChar, { hpDelta: -dmg });
          nextChar = patched.character;
          player.currentHp = nextChar.currentHp;
          turnEvents.push(
            `⚔️ ${actor.name} ataca${player.dodging ? " (Desventaja por Esquivar)" : ""} (${atkTotal} vs CA ${effectiveAc}): ${d20.critical === "nat20" ? "¡CRÍTICO! " : ""}te inflige ${dmg} PG (${nextChar.currentHp}/${nextChar.maxHp}).`
          );
        } else {
          turnEvents.push(
            `🛡️ ${actor.name} ataca${player.dodging ? " (Desventaja por Esquivar)" : ""} (${atkTotal} vs CA ${effectiveAc}): falla contra tu defensa.`
          );
        }
      }
    }

    advancePointer();

    // Check if all enemies are dead
    const livingEnemies = nextCombat.combatants.filter(
      (c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered
    );
    if (livingEnemies.length === 0) {
      nextCombat.active = false;
      turnEvents.push("🏆 ¡Todos los enemigos han sido derrotados!");
      return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: true };
    }
  }

  return { combat: nextCombat, character: nextChar, turnEvents, combatEnded: false };
}
