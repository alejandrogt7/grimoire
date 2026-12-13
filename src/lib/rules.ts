import {
  AbilityKey,
  AdvantageMode,
  Character,
  ConditionKey,
  InventoryItem,
  PendingRoll,
  RollResult,
  SkillKey,
} from "@/types/game";
import { ABILITY_LABELS, SKILLS } from "./srd5e";

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatMod(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

export function proficiencyBonus(level: number): number {
  return Math.floor((Math.max(1, level) - 1) / 4) + 2;
}

export function xpForNextLevel(level: number): number {
  const table: Record<number, number> = {
    1: 300,
    2: 900,
    3: 2700,
    4: 6500,
    5: 14000,
    6: 23000,
    7: 34000,
    8: 48000,
    9: 64000,
    10: 85000,
  };
  return table[level] ?? level * 10000;
}

export function getSkillBonus(character: Character, skill: SkillKey): number {
  const ability = SKILLS[skill].ability;
  const base = abilityModifier(character.abilities[ability]);
  const prof = proficiencyBonus(character.level);
  if (character.expertise.includes(skill)) return base + prof * 2;
  if (character.skillProficiencies.includes(skill)) return base + prof;
  return base;
}

export function getSaveBonus(character: Character, ability: AbilityKey): number {
  const base = abilityModifier(character.abilities[ability]);
  const prof = character.savingThrowProficiencies.includes(ability)
    ? proficiencyBonus(character.level)
    : 0;
  return base + prof;
}

export function getPassivePerception(character: Character): number {
  return 10 + getSkillBonus(character, "perception");
}

export function computeAutoAdvantage(
  character: Character,
  pending: Pick<PendingRoll, "kind" | "ability" | "skill" | "advantage" | "reason">
): { mode: AdvantageMode; reasons: string[] } {
  const advSources: string[] = [];
  const disadvSources: string[] = [];

  if (pending.advantage === "advantage") {
    advSources.push("Situación táctica");
  } else if (pending.advantage === "disadvantage") {
    disadvSources.push("Desventaja situacional");
  }

  const conds = character.conditions || [];
  const isCheck =
    pending.kind === "attack" || pending.kind === "skill" || pending.kind === "ability";

  if (isCheck && conds.includes("poisoned")) {
    disadvSources.push("Envenenado");
  }
  if (isCheck && conds.includes("frightened")) {
    disadvSources.push("Asustado");
  }

  if (pending.kind === "attack") {
    if (conds.includes("invisible")) advSources.push("Invisible");
    if (conds.includes("blinded")) disadvSources.push("Cegado");
    if (conds.includes("prone")) disadvSources.push("Derribado");
    if (conds.includes("restrained")) disadvSources.push("Apresado");
  }

  if (pending.kind === "saving_throw") {
    const r = (pending.reason || "").toLowerCase();
    const race = character.race.toLowerCase();
    if (pending.ability === "dex" && conds.includes("restrained")) {
      disadvSources.push("Apresado");
    }
    if (race.includes("enano") && (r.includes("venen") || r.includes("poison"))) {
      advSources.push("Resistencia Enana");
    }
    if (race.includes("elfo") && (r.includes("hechiz") || r.includes("charm") || r.includes("encant"))) {
      advSources.push("Linaje Feérico");
    }
    if (race.includes("mediano") && (r.includes("miedo") || r.includes("asust") || r.includes("fear"))) {
      advSources.push("Valiente (Mediano)");
    }
  }

  // Official 5e rule: ANY advantage + ANY disadvantage cancel out to Normal
  if (advSources.length > 0 && disadvSources.length > 0) {
    return {
      mode: "normal",
      reasons: [`Anulado (${advSources.join(", ")} vs ${disadvSources.join(", ")})`],
    };
  }
  if (advSources.length > 0) {
    return { mode: "advantage", reasons: advSources };
  }
  if (disadvSources.length > 0) {
    return { mode: "disadvantage", reasons: disadvSources };
  }
  return { mode: "normal", reasons: [] };
}

function doubleDiceCount(formula: string): string {
  const clean = formula.replace(/\s+/g, "").toLowerCase();
  const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!match) return formula;
  const count = Math.max(1, parseInt(match[1] || "1", 10)) * 2;
  return `${count}d${match[2]}${match[3] || ""}`;
}

export function resolveDeathSave(
  character: Character,
  clientRawRoll?: number
): {
  character: Character;
  rollResult: RollResult;
  statusText: string;
} {
  const next = structuredClone(character);
  const ds = next.deathSaves || { successes: 0, failures: 0, stabilized: false };
  const raw =
    typeof clientRawRoll === "number" &&
    Number.isInteger(clientRawRoll) &&
    clientRawRoll >= 1 &&
    clientRawRoll <= 20
      ? clientRawRoll
      : randomDie(20);
  const critical: "nat20" | "nat1" | null = raw === 20 ? "nat20" : raw === 1 ? "nat1" : null;
  let statusText = "";

  if (raw === 20) {
    next.currentHp = 1;
    next.conditions = next.conditions.filter((c) => c !== "unconscious");
    next.deathSaves = { successes: 0, failures: 0, stabilized: false };
    statusText = "¡20 Natural! Recuperas la consciencia con 1 PG.";
  } else if (raw === 1) {
    ds.failures = Math.min(3, ds.failures + 2);
    next.deathSaves = ds;
    statusText =
      ds.failures >= 3
        ? "¡1 Natural (2 fallos)! Tu personaje ha muerto."
        : `¡1 Natural! Cuentas 2 fallos contra muerte (${ds.failures}/3 fallos).`;
  } else if (raw >= 10) {
    ds.successes = Math.min(3, ds.successes + 1);
    if (ds.successes >= 3) {
      // Solo D&D rule: 3 death save successes grants a 1 HP second-wind recovery so a solo player is never soft-locked at 0 HP!
      next.currentHp = 1;
      next.conditions = next.conditions.filter((c) => c !== "unconscious");
      if (!next.conditions.includes("prone")) next.conditions.push("prone");
      next.deathSaves = { successes: 0, failures: 0, stabilized: false };
      statusText = "¡3 éxitos contra muerte! Te estabilizas y recuperas la consciencia con 1 PG (en el suelo).";
    } else {
      statusText = `Éxito contra muerte (${ds.successes}/3 éxitos, ${ds.failures}/3 fallos).`;
      next.deathSaves = ds;
    }
  } else {
    ds.failures = Math.min(3, ds.failures + 1);
    next.deathSaves = ds;
    statusText =
      ds.failures >= 3
        ? "3 fallos contra muerte: tu personaje ha fallecido."
        : `Fallo contra muerte (${ds.successes}/3 éxitos, ${ds.failures}/3 fallos).`;
  }

  const rollResult: RollResult = {
    rollId: crypto.randomUUID(),
    label: "Salvación contra Muerte",
    diceFormula: "1d20",
    rawRolls: [raw],
    chosenRoll: raw,
    modifier: 0,
    total: raw,
    dc: 10,
    success: raw >= 10,
    critical,
    advantage: "normal",
    reason: statusText,
  };

  return { character: next, rollResult, statusText };
}

export function calculateArmorClass(character: Character): number {
  const dexMod = abilityModifier(character.abilities.dex);
  const conMod = abilityModifier(character.abilities.con);
  const equippedArmor = character.inventory.filter(
    (item) => item.type === "armor" && item.equipped
  );

  let baseAc = 10 + dexMod;
  const mainArmor = equippedArmor.find((item) => typeof item.acBase === "number");

  if (mainArmor && typeof mainArmor.acBase === "number") {
    const allowedDex =
      mainArmor.maxDexBonus === null || mainArmor.maxDexBonus === undefined
        ? dexMod
        : Math.min(dexMod, mainArmor.maxDexBonus);
    baseAc = mainArmor.acBase + allowedDex;
  } else if (character.className.toLowerCase().includes("bárbaro")) {
    baseAc = 10 + dexMod + conMod;
  }

  // Mage Armor: an active effect, or a feature the sheet marks as active ("Armadura de Mago (activa)")
  if (!mainArmor) {
    const effectBase = Math.max(0, ...(character.activeEffects || []).map((e) => e.acBase ?? 0));
    const featureActive = (character.features || []).some((f) =>
      /armadura de mago|mage armor/i.test(f.name) && /activa|active/i.test(`${f.name} ${f.description}`)
    );
    const mageArmor = Math.max(effectBase, featureActive ? 13 : 0);
    if (mageArmor) baseAc = Math.max(baseAc, mageArmor + dexMod);
  }

  const bonusAc = equippedArmor.reduce((sum, item) => sum + (item.acBonus ?? 0), 0);
  const effectBonus = (character.activeEffects || []).reduce((sum, e) => sum + (e.acBonus ?? 0), 0);
  return Math.max(10, baseAc + bonusAc + effectBonus);
}

export function randomDie(sides: number): number {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return (buf[0] % sides) + 1;
  }
  return Math.floor(Math.random() * sides) + 1;
}

export function rollD20(
  advantage: AdvantageMode = "normal",
  clientRawRolls?: number[]
): {
  rawRolls: number[];
  chosen: number;
  critical: "nat20" | "nat1" | null;
} {
  const validClient = (clientRawRolls || []).filter(
    (n) => Number.isInteger(n) && n >= 1 && n <= 20
  );
  if (advantage === "normal") {
    const r = validClient[0] ?? randomDie(20);
    return {
      rawRolls: [r],
      chosen: r,
      critical: r === 20 ? "nat20" : r === 1 ? "nat1" : null,
    };
  }
  const r1 = validClient[0] ?? randomDie(20);
  const r2 = validClient[1] ?? randomDie(20);
  const chosen = advantage === "advantage" ? Math.max(r1, r2) : Math.min(r1, r2);
  return {
    rawRolls: [r1, r2],
    chosen,
    critical: chosen === 20 ? "nat20" : chosen === 1 ? "nat1" : null,
  };
}

export function rollFormula(
  formula: string,
  clientRawRolls?: number[]
): {
  rawRolls: number[];
  modifier: number;
  total: number;
  normalized: string;
} {
  const clean = formula.replace(/\s+/g, "").toLowerCase();
  const match = clean.match(/^(\d*)d(\d+)([+-]\d+)?$/);
  if (!match) {
    const valid = (clientRawRolls || []).find(
      (n) => Number.isInteger(n) && n >= 1 && n <= 20
    );
    const r = valid ?? randomDie(20);
    return { rawRolls: [r], modifier: 0, total: r, normalized: "1d20" };
  }
  const count = Math.min(20, Math.max(1, parseInt(match[1] || "1", 10)));
  const sides = Math.min(100, Math.max(2, parseInt(match[2], 10)));
  const modifier = match[3] ? parseInt(match[3], 10) : 0;
  const rawRolls: number[] = [];
  for (let i = 0; i < count; i++) {
    const c = clientRawRolls?.[i];
    if (typeof c === "number" && Number.isInteger(c) && c >= 1 && c <= sides) {
      rawRolls.push(c);
    } else {
      rawRolls.push(randomDie(sides));
    }
  }
  const sum = rawRolls.reduce((a, b) => a + b, 0);
  return {
    rawRolls,
    modifier,
    total: sum + modifier,
    normalized: `${count}d${sides}${modifier ? formatMod(modifier) : ""}`,
  };
}

export function resolvePendingRoll(
  character: Character,
  pending: PendingRoll,
  overrideAdvantage?: AdvantageMode,
  clientRawRolls?: number[]
): RollResult {
  const autoAdv = computeAutoAdvantage(character, pending);
  const advantage = overrideAdvantage ?? autoAdv.mode;

  if (pending.kind === "damage" && pending.formula) {
    const res = rollFormula(pending.formula, clientRawRolls);
    return {
      rollId: pending.id,
      label: pending.label,
      diceFormula: res.normalized,
      rawRolls: res.rawRolls,
      chosenRoll: res.rawRolls.reduce((a, b) => a + b, 0),
      modifier: res.modifier,
      total: Math.max(1, res.total),
      critical: null,
      advantage: "normal",
      reason: pending.reason,
    };
  }

  let modifier = 0;
  if (pending.kind === "skill" && pending.skill && SKILLS[pending.skill]) {
    modifier = getSkillBonus(character, pending.skill);
  } else if (pending.kind === "saving_throw" && pending.ability) {
    modifier = getSaveBonus(character, pending.ability);
  } else if (pending.kind === "ability" && pending.ability) {
    modifier = abilityModifier(character.abilities[pending.ability]);
  } else if (pending.kind === "initiative") {
    modifier = abilityModifier(character.abilities.dex);
  } else if (pending.kind === "attack") {
    const ab = pending.ability ?? getPrimaryAttackAbility(character);
    modifier = abilityModifier(character.abilities[ab]) + proficiencyBonus(character.level);
  }

  let d20 = rollD20(advantage, clientRawRolls);
  let luckyReroll = false;
  // Halfling Lucky trait: automatically reroll a natural 1 once
  if (d20.chosen === 1 && character.race.toLowerCase().includes("mediano")) {
    const reroll = randomDie(20);
    d20 = {
      rawRolls: [...d20.rawRolls.slice(0, -1), reroll],
      chosen: reroll,
      critical: reroll === 20 ? "nat20" : reroll === 1 ? "nat1" : null,
    };
    luckyReroll = true;
  }

  const total = d20.chosen + modifier;
  const dc = pending.dc;
  let success: boolean | undefined = undefined;
  if (typeof dc === "number") {
    // Official 5e: Nat 20 / Nat 1 auto-hit/miss applies to attack rolls; skill/ability checks compare total vs DC
    if (pending.kind === "attack" && d20.critical === "nat20") success = true;
    else if (pending.kind === "attack" && d20.critical === "nat1") success = false;
    else success = total >= dc;
  }

  // If an attack hits, automatically roll real equipped weapon damage (doubling dice on Nat 20!)
  let damageRoll: RollResult["damageRoll"] = undefined;
  if (pending.kind === "attack" && (success === true || (dc === undefined && d20.critical !== "nat1"))) {
    const weapon = character.inventory.find((i) => i.type === "weapon" && i.equipped);
    const baseDice = weapon?.damageDice || "1d6";
    const ab = weapon?.attackAbility ?? getPrimaryAttackAbility(character);
    const dmgMod = abilityModifier(character.abilities[ab]);
    const diceExpr = d20.critical === "nat20" ? doubleDiceCount(baseDice) : baseDice;
    const rolled = rollFormula(`${diceExpr}${dmgMod ? formatMod(dmgMod) : ""}`);
    let totalDmg = Math.max(1, rolled.total);
    let sneakAttackAdded = false;
    // Rogue Sneak Attack (+1d6, doubled on crit) when attacking with advantage
    if (
      (character.className.toLowerCase().includes("pícaro") ||
        character.className.toLowerCase().includes("picaro")) &&
      advantage === "advantage"
    ) {
      const sneakDice = d20.critical === "nat20" ? "2d6" : "1d6";
      totalDmg += rollFormula(sneakDice).total;
      sneakAttackAdded = true;
    }
    damageRoll = {
      formula: `${rolled.normalized}${sneakAttackAdded ? (d20.critical === "nat20" ? " + 2d6 Furtivo" : " + 1d6 Furtivo") : ""}`,
      total: totalDmg,
      damageType: weapon?.damageType || "físico",
      sneakAttackAdded,
    };
  }

  const label =
    pending.label ||
    (pending.skill
      ? SKILLS[pending.skill]?.name
      : pending.ability
        ? ABILITY_LABELS[pending.ability]?.name
        : "Tirada d20");

  return {
    rollId: pending.id,
    label,
    diceFormula: `1d20${modifier !== 0 ? formatMod(modifier) : ""}`,
    rawRolls: d20.rawRolls,
    chosenRoll: d20.chosen,
    modifier,
    total,
    dc,
    success,
    critical: d20.critical,
    advantage,
    advantageReasons: autoAdv.reasons.length ? autoAdv.reasons : undefined,
    luckyReroll: luckyReroll || undefined,
    damageRoll,
    reason: pending.reason,
  };
}

export function getPrimaryAttackAbility(character: Character): AbilityKey {
  const equippedWeapon = character.inventory.find(
    (item) => item.type === "weapon" && item.equipped
  );
  if (equippedWeapon?.attackAbility) return equippedWeapon.attackAbility;
  return character.abilities.dex > character.abilities.str ? "dex" : "str";
}

export interface CharacterPatch {
  hpDelta?: number;
  tempHp?: number;
  goldDelta?: number;
  xpDelta?: number;
  addConditions?: ConditionKey[];
  removeConditions?: ConditionKey[];
  spendSpellSlotLevel?: number;
  addItems?: Omit<InventoryItem, "id">[];
  removeItemNames?: string[];
  rest?: "short" | "long";
}

export function applyCharacterPatch(
  character: Character,
  patch: CharacterPatch
): { character: Character; log: string[] } {
  const next: Character = structuredClone(character);
  const log: string[] = [];

  if (typeof patch.tempHp === "number" && patch.tempHp > 0) {
    next.tempHp = Math.max(next.tempHp, patch.tempHp);
    log.push(`+${patch.tempHp} PG temporales`);
  }

  if (typeof patch.hpDelta === "number" && patch.hpDelta !== 0) {
    if (patch.hpDelta < 0) {
      let dmg = Math.abs(patch.hpDelta);
      if (next.tempHp > 0) {
        const absorbed = Math.min(next.tempHp, dmg);
        next.tempHp -= absorbed;
        dmg -= absorbed;
      }
      next.currentHp = Math.max(0, next.currentHp - dmg);
      log.push(`${patch.hpDelta} PG (${next.currentHp}/${next.maxHp})`);
      if (next.currentHp === 0) {
        if (!next.conditions.includes("unconscious")) {
          next.conditions.push("unconscious");
        }
        next.deathSaves = next.deathSaves || { successes: 0, failures: 0, stabilized: false };
        log.push("¡Caes inconsciente (0 PG)! Debes hacer Salvaciones contra Muerte.");
      }
    } else {
      next.currentHp = Math.min(next.maxHp, next.currentHp + patch.hpDelta);
      if (next.currentHp > 0) {
        next.conditions = next.conditions.filter((c) => c !== "unconscious");
        next.deathSaves = { successes: 0, failures: 0, stabilized: false };
      }
      log.push(`+${patch.hpDelta} PG (${next.currentHp}/${next.maxHp})`);
    }
  }

  if (typeof patch.goldDelta === "number" && patch.goldDelta !== 0) {
    next.gold = Math.max(0, next.gold + patch.goldDelta);
    log.push(`${patch.goldDelta > 0 ? "+" : ""}${patch.goldDelta} monedas de oro`);
  }

  if (typeof patch.xpDelta === "number" && patch.xpDelta > 0) {
    next.xp += patch.xpDelta;
    log.push(`+${patch.xpDelta} PX`);
    while (next.xp >= xpForNextLevel(next.level) && next.level < 20) {
      next.level += 1;
      const conMod = abilityModifier(next.abilities.con);
      const hpGain = Math.max(1, Math.floor(next.hitDieType / 2) + 1 + conMod);
      next.maxHp += hpGain;
      next.currentHp = next.maxHp;
      next.hitDiceMax = next.level;
      next.hitDiceCurrent = Math.min(next.hitDiceMax, next.hitDiceCurrent + 1);
      log.push(`¡SUBIDA DE NIVEL! Ahora eres Nivel ${next.level} (+${hpGain} PG máx.)`);
    }
  }

  if (patch.addConditions?.length) {
    for (const c of patch.addConditions) {
      if (!next.conditions.includes(c)) {
        next.conditions.push(c);
        log.push(`Estado añadido: ${c}`);
      }
    }
  }

  if (patch.removeConditions?.length) {
    for (const c of patch.removeConditions) {
      if (next.conditions.includes(c)) {
        next.conditions = next.conditions.filter((x) => x !== c);
        log.push(`Estado eliminado: ${c}`);
      }
    }
  }

  if (typeof patch.spendSpellSlotLevel === "number" && patch.spendSpellSlotLevel >= 1) {
    const key = String(patch.spendSpellSlotLevel);
    if (next.spellSlots[key] && next.spellSlots[key].current > 0) {
      next.spellSlots[key].current -= 1;
      log.push(`Espacio de conjuro Nv.${key} gastado (${next.spellSlots[key].current}/${next.spellSlots[key].max})`);
    }
  }

  if (patch.addItems?.length) {
    for (const item of patch.addItems) {
      const existing = next.inventory.find(
        (i) => i.name.toLowerCase() === item.name.toLowerCase()
      );
      if (existing) {
        existing.quantity += Math.max(1, item.quantity || 1);
      } else {
        next.inventory.push({
          ...item,
          id: crypto.randomUUID(),
          quantity: Math.max(1, item.quantity || 1),
        });
      }
      log.push(`Objeto obtenido: ${item.name}`);
    }
  }

  if (patch.removeItemNames?.length) {
    for (const rawName of patch.removeItemNames) {
      const idx = next.inventory.findIndex((i) =>
        i.name.toLowerCase().includes(rawName.toLowerCase())
      );
      if (idx !== -1) {
        const target = next.inventory[idx];
        if (target.quantity > 1) {
          target.quantity -= 1;
        } else {
          next.inventory.splice(idx, 1);
        }
        log.push(`Objeto usado/perdido: ${target.name}`);
      }
    }
  }

  if (patch.rest === "short") {
    if (next.hitDiceCurrent > 0 && next.currentHp < next.maxHp) {
      next.hitDiceCurrent -= 1;
      const heal = Math.max(
        1,
        randomDie(next.hitDieType) + abilityModifier(next.abilities.con)
      );
      next.currentHp = Math.min(next.maxHp, next.currentHp + heal);
      log.push(`Descanso corto: +${heal} PG (1 Dado de Golpe gastado)`);
    } else {
      log.push("Descanso corto completado");
    }
    if (next.className.toLowerCase().includes("brujo")) {
      for (const k of Object.keys(next.spellSlots)) {
        next.spellSlots[k].current = next.spellSlots[k].max;
      }
      log.push("Espacios de Magia de Pacto restaurados");
    }
  }

  if (patch.rest === "long") {
    next.currentHp = next.maxHp;
    next.tempHp = 0;
    next.hitDiceCurrent = Math.min(
      next.hitDiceMax,
      next.hitDiceCurrent + Math.max(1, Math.floor(next.hitDiceMax / 2))
    );
    for (const k of Object.keys(next.spellSlots)) {
      next.spellSlots[k].current = next.spellSlots[k].max;
    }
    next.conditions = next.conditions.filter((c) => c === "petrified");
    // Spells that last hours (Mage Armor) wear off overnight; Arcane Recovery is ready again
    next.activeEffects = [];
    delete next.concentration;
    next.arcaneRecoveryUsed = false;
    log.push("Descanso largo: PG, conjuros y estados restaurados");
  }

  next.ac = calculateArmorClass(next);
  return { character: next, log };
}
