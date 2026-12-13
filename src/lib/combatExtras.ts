/**
 * The parts of a 5e fight that happen around the main action: concentration checks, reactions the
 * player set to fire on their own (Shield, Counterspell, opportunity attacks), enemy saving throws,
 * and the spoils left when the fight is won.
 */
import {
  AbilityKey,
  Character,
  Combatant,
  CombatLoot,
  CombatState,
  InventoryItem,
  LootEntry,
  ReactionPrefs,
  Spell,
} from "@/types/game";
import { findBestiaryEntry } from "./bestiary";
import { abilityModifier, applyCharacterPatch, calculateArmorClass, getSaveBonus, randomDie, rollD20, rollFormula } from "./rules";

// ── Reactions ────────────────────────────────────────────────────────────────

export const DEFAULT_REACTION_PREFS: Required<ReactionPrefs> = { shield: true, counterspell: true, opportunity: true };

export function reactionPrefs(character: Character): Required<ReactionPrefs> {
  return { ...DEFAULT_REACTION_PREFS, ...(character.reactionPrefs || {}) };
}

const SHIELD_RE = /^(escudo arcano|escudo|shield)$/i;
const COUNTERSPELL_RE = /contra(?:conjuro|hechizo)|counterspell/i;

export function findReactionSpell(character: Character, kind: "shield" | "counterspell"): Spell | undefined {
  return character.spells.find((s) =>
    kind === "shield" ? SHIELD_RE.test(s.name.trim()) : COUNTERSPELL_RE.test(s.name)
  );
}

/** Lowest slot of at least `minLevel` with charges left, as its key ("3"). */
export function lowestSlotAtLeast(character: Character, minLevel: number): string | undefined {
  return Object.keys(character.spellSlots || {})
    .map(Number)
    .filter((lvl) => lvl >= minLevel && (character.spellSlots[String(lvl)]?.current ?? 0) > 0)
    .sort((a, b) => a - b)
    .map(String)[0];
}

/** Whether the player can still react this round (reaction is part of the action economy). */
export function playerReactionFree(combat: CombatState): boolean {
  return !combat.actionEconomy?.reactionUsed;
}

function spendReaction(combat: CombatState) {
  combat.actionEconomy = {
    actionUsed: false,
    bonusActionUsed: false,
    movementUsed: false,
    ...(combat.actionEconomy || {}),
    reactionUsed: true,
  };
}

/**
 * Shield: when an attack would hit and +5 AC turns it into a miss, cast it (1st-level slot or the
 * lowest left). The +5 lasts until the start of the player's next turn, so it also covers later attacks.
 */
export function tryShieldReaction(params: {
  combat: CombatState;
  character: Character;
  attackTotal: number;
  effectiveAc: number;
  natural20: boolean;
  events: string[];
}): { character: Character; blocked: boolean } {
  const { combat, events } = params;
  let character = params.character;
  if (params.natural20 || params.attackTotal < params.effectiveAc) return { character, blocked: false };
  if (params.attackTotal >= params.effectiveAc + 5) return { character, blocked: false };
  if (!reactionPrefs(character).shield || !playerReactionFree(combat)) return { character, blocked: false };
  if ((character.activeEffects || []).some((e) => e.key === "shield")) return { character, blocked: false };
  const spell = findReactionSpell(character, "shield");
  if (!spell) return { character, blocked: false };
  const slot = lowestSlotAtLeast(character, 1);
  if (!slot) return { character, blocked: false };

  character = structuredClone(character);
  character.spellSlots[slot].current -= 1;
  character.activeEffects = [
    ...(character.activeEffects || []),
    { id: crypto.randomUUID(), key: "shield", name: spell.name, acBonus: 5, untilRound: combat.round + 1 },
  ];
  character.ac = calculateArmorClass(character);
  spendReaction(combat);
  const player = combat.combatants.find((c) => c.kind === "player");
  if (player) player.ac = character.ac;
  events.push(
    `🛡️ Reacción: ${spell.name} (espacio de nivel ${slot}). Tu CA sube a ${character.ac} hasta tu próximo turno y el golpe (${params.attackTotal}) no entra.`
  );
  return { character, blocked: true };
}

/** Effects that last "until the start of your next turn" end here. */
export function expireTurnEffects(character: Character): Character {
  if (!(character.activeEffects || []).some((e) => e.key === "shield")) return character;
  const next = structuredClone(character);
  next.activeEffects = (next.activeEffects || []).filter((e) => e.key !== "shield");
  next.ac = calculateArmorClass(next);
  return next;
}

/** An enemy whose attack is a spell (a mage, a priest, an inferred caster). */
export function isEnemyCaster(unit: Combatant): boolean {
  const traits = (unit.statBlock?.traits || []).map((t) => t.name).join(" ");
  const equipment = (unit.statBlock?.equipment || []).join(" ");
  return /lanzador de conjuros|spellcast/i.test(traits) || /foco arcano|s[ií]mbolo sagrado/i.test(equipment) ||
    /\b(mag[oa]s?|hechicer|brujo|bruja|nigromante|sacerdot|cl[eé]rig|chaman|archimag)/i.test(unit.name);
}

/** The attack a caster throws at range (the stat block's spell, or a generic one). */
export function casterSpellName(unit: Combatant): string {
  const actions = unit.statBlock?.actions || [];
  const spellAction = actions.find((a) => /rayo|descarga|llama|conjuro|proyectil|toque|orbe|dardo/i.test(a.name));
  return spellAction?.name || "un conjuro de ataque";
}

/** Counterspell against a caster within 60 ft: a 3rd-level slot (or higher) undoes the enemy spell. */
export function tryCounterspellReaction(params: {
  combat: CombatState;
  character: Character;
  caster: Combatant;
  distanceFt: number;
  events: string[];
}): { character: Character; countered: boolean } {
  const { combat, events, caster } = params;
  let character = params.character;
  if (params.distanceFt > 60) return { character, countered: false };
  if (!reactionPrefs(character).counterspell || !playerReactionFree(combat)) return { character, countered: false };
  const spell = findReactionSpell(character, "counterspell");
  if (!spell) return { character, countered: false };
  const slot = lowestSlotAtLeast(character, 3);
  if (!slot) return { character, countered: false };
  character = structuredClone(character);
  character.spellSlots[slot].current -= 1;
  spendReaction(combat);
  events.push(
    `🌀 Reacción: ${spell.name} (espacio de nivel ${slot}). Deshaces ${casterSpellName(caster)} de ${caster.name} antes de que tome forma.`
  );
  return { character, countered: true };
}

/**
 * The player strikes an enemy that leaves their reach (server-rolled: there is no time to throw dice
 * in the middle of the enemy's turn). Melee weapons only.
 */
export function tryPlayerOpportunityAttack(params: {
  combat: CombatState;
  character: Character;
  enemy: Combatant;
  events: string[];
}): boolean {
  const { combat, character, enemy, events } = params;
  if (!reactionPrefs(character).opportunity || !playerReactionFree(combat)) return false;
  const player = combat.combatants.find((c) => c.kind === "player");
  if (!player || player.currentHp <= 0 || enemy.currentHp <= 0) return false;
  const weapon = character.inventory.find((i) => i.type === "weapon" && i.equipped);
  if (weapon && /arco|ballesta|honda|bow|crossbow|sling/i.test(weapon.name)) return false;
  const ability: AbilityKey =
    weapon?.attackAbility ?? (/daga|estoque|espada corta|cimitarra|dagger|rapier/i.test(weapon?.name || "") && character.abilities.dex > character.abilities.str ? "dex" : "str");
  const mod = abilityModifier(character.abilities[ability]);
  const prof = Math.ceil(character.level / 4) + 1;
  spendReaction(combat);
  const d20 = rollD20("normal");
  const total = d20.chosen + mod + prof;
  const hit = d20.critical === "nat20" || (d20.critical !== "nat1" && total >= enemy.ac);
  const name = weapon?.name || "tus puños";
  if (!hit) {
    events.push(`⚡ Ataque de oportunidad con ${name} contra ${enemy.name} al huir (${total} vs CA ${enemy.ac}): falla.`);
    return true;
  }
  const dice = weapon?.damageDice || "1d4";
  let dmg = Math.max(1, rollFormula(`${dice}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ""}`).total);
  if (d20.critical === "nat20") dmg += Math.max(1, rollFormula(dice.replace(/[+-]\d+$/, "")).total);
  const adjusted = adjustDamageForTarget(enemy, dmg, weapon?.damageType);
  dmg = adjusted.damage;
  enemy.currentHp = Math.max(0, enemy.currentHp - dmg);
  events.push(
    `⚡ Ataque de oportunidad con ${name} contra ${enemy.name} al huir (${total} vs CA ${enemy.ac}): ${dmg} de daño${adjusted.note ? ` (${adjusted.note})` : ""}${enemy.currentHp === 0 ? " — ¡ABATIDO!" : ` (${enemy.currentHp}/${enemy.maxHp})`}.`
  );
  return true;
}

// ── Concentration ────────────────────────────────────────────────────────────

/** Ends the held spell and lifts the condition it put on its victims (Web stops restraining). */
export function endConcentration(
  combat: CombatState | undefined,
  character: Character,
  reason: string,
  events: string[]
): Character {
  const held = character.concentration;
  if (!held) return character;
  const next = structuredClone(character);
  delete next.concentration;
  if (combat && held.condition && held.affectedIds?.length) {
    for (const unit of combat.combatants) {
      if (held.affectedIds.includes(unit.id)) {
        unit.conditions = unit.conditions.filter((c) => c !== held.condition);
      }
    }
  }
  events.push(`💭 Pierdes la concentración en ${held.spellName}${reason ? ` (${reason})` : ""}.`);
  return next;
}

/** Starting a concentration spell drops the previous one. */
export function startConcentration(
  combat: CombatState | undefined,
  character: Character,
  held: NonNullable<Character["concentration"]>,
  events: string[]
): Character {
  let next = character;
  if (next.concentration) next = endConcentration(combat, next, `empiezas ${held.spellName}`, events);
  next = structuredClone(next);
  next.concentration = held;
  events.push(`💭 Te concentras en ${held.spellName}.`);
  return next;
}

/** CON save after taking damage while concentrating: DC 10 or half the damage, whichever is higher. */
export function concentrationCheck(
  combat: CombatState | undefined,
  character: Character,
  damage: number,
  events: string[]
): Character {
  if (!character.concentration || damage <= 0) return character;
  if (character.currentHp <= 0) return endConcentration(combat, character, "caes inconsciente", events);
  const dc = Math.max(10, Math.floor(damage / 2));
  const bonus = getSaveBonus(character, "con");
  const roll = randomDie(20);
  const total = roll + bonus;
  if (roll !== 1 && (roll === 20 || total >= dc)) {
    events.push(`💭 Mantienes la concentración en ${character.concentration.spellName} (Con ${total} vs CD ${dc}).`);
    return character;
  }
  return endConcentration(combat, character, `Con ${total} vs CD ${dc}`, events);
}

/** Damage to the player from any source, with the concentration check that follows. */
export function damagePlayer(
  combat: CombatState,
  character: Character,
  damage: number,
  events: string[]
): Character {
  let next = applyCharacterPatch(character, { hpDelta: -damage }).character;
  const player = combat.combatants.find((c) => c.kind === "player");
  if (player) player.currentHp = next.currentHp;
  next = concentrationCheck(combat, next, damage, events);
  return next;
}

// ── Enemy saving throws ──────────────────────────────────────────────────────

/** Save bonus of an enemy: its stat block ability, or a modest default. */
export function enemySaveBonus(unit: Combatant, ability: AbilityKey): number {
  const score = unit.statBlock?.abilities?.[ability] ?? findBestiaryEntry(unit.name)?.block.abilities?.[ability];
  return typeof score === "number" ? Math.floor((score - 10) / 2) : 1;
}

/** Chance (0-1) that a d20 + bonus meets the DC (a natural 1 or 20 does not matter for saves). */
export function saveSuccessChance(bonus: number, dc: number): number {
  const needed = dc - bonus;
  return Math.min(1, Math.max(0, (21 - needed) / 20));
}

/** Chance (0-1) that an attack hits: natural 20 always does, natural 1 never. */
export function hitChance(attackBonus: number, ac: number, mode: "normal" | "advantage" | "disadvantage" = "normal"): number {
  const p = Math.min(0.95, Math.max(0.05, (21 - (ac - attackBonus)) / 20));
  if (mode === "advantage") return 1 - (1 - p) * (1 - p);
  if (mode === "disadvantage") return p * p;
  return p;
}

// ── Combat log ───────────────────────────────────────────────────────────────

export function appendCombatLog(combat: CombatState, events: string[]): void {
  if (!events.length) return;
  combat.log = [...(combat.log || []), ...events].slice(-300);
}

// ── Loot ─────────────────────────────────────────────────────────────────────

const GOLD_BY_CR: Record<string, [number, number]> = {
  "0": [0, 2], "1/8": [1, 6], "1/4": [2, 8], "1/2": [3, 12], "1": [5, 20], "2": [10, 35], "3": [15, 50], "4": [20, 70], "5": [30, 100],
};

/** Typical price (gp) of common gear, to help choosing what to carry. */
const VALUES: Array<[RegExp, number]> = [
  [/placas/i, 1500], [/semiplacas/i, 750], [/cota de mallas/i, 75], [/camisote/i, 50], [/escamas/i, 50], [/tachonad/i, 45],
  [/cuero/i, 10], [/acolchad/i, 5], [/escudo/i, 10], [/espad[oó]n|gran hacha|alabarda|guja/i, 25], [/espada larga|hacha de batalla|martillo de guerra/i, 15],
  [/cimitarra|estoque|lucero/i, 25], [/espada corta|hacha de mano/i, 8], [/arco largo/i, 50], [/arco corto/i, 25], [/ballesta pesada/i, 50],
  [/ballesta ligera/i, 25], [/maza/i, 5], [/lanza|jabalina/i, 1], [/daga/i, 2], [/garrote|clava/i, 1], [/foco arcano|orbe|vara/i, 10],
  [/s[ií]mbolo/i, 5], [/poci[oó]n/i, 50], [/pergamino/i, 25], [/anillo|amuleto|colgante/i, 30], [/llave/i, 0],
];

const WEAPON_DATA: Array<[RegExp, Pick<InventoryItem, "damageDice" | "damageType"> & { ability?: AbilityKey }]> = [
  [/espad[oó]n/i, { damageDice: "2d6", damageType: "cortante" }],
  [/gran hacha/i, { damageDice: "1d12", damageType: "cortante" }],
  [/alabarda|guja/i, { damageDice: "1d10", damageType: "cortante" }],
  [/espada larga/i, { damageDice: "1d8", damageType: "cortante" }],
  [/hacha de batalla/i, { damageDice: "1d8", damageType: "cortante" }],
  [/martillo de guerra/i, { damageDice: "1d8", damageType: "contundente" }],
  [/lucero|maza de armas/i, { damageDice: "1d8", damageType: "perforante" }],
  [/cimitarra/i, { damageDice: "1d6", damageType: "cortante", ability: "dex" }],
  [/estoque/i, { damageDice: "1d8", damageType: "perforante", ability: "dex" }],
  [/espada corta/i, { damageDice: "1d6", damageType: "perforante", ability: "dex" }],
  [/hacha de mano/i, { damageDice: "1d6", damageType: "cortante" }],
  [/arco largo/i, { damageDice: "1d8", damageType: "perforante", ability: "dex" }],
  [/arco/i, { damageDice: "1d6", damageType: "perforante", ability: "dex" }],
  [/ballesta pesada/i, { damageDice: "1d10", damageType: "perforante", ability: "dex" }],
  [/ballesta/i, { damageDice: "1d8", damageType: "perforante", ability: "dex" }],
  [/maza/i, { damageDice: "1d6", damageType: "contundente" }],
  [/lanza/i, { damageDice: "1d6", damageType: "perforante" }],
  [/jabalina/i, { damageDice: "1d6", damageType: "perforante" }],
  [/daga|cuchillo|pu[nñ]al/i, { damageDice: "1d4", damageType: "perforante", ability: "dex" }],
  [/garrote|clava|bast[oó]n/i, { damageDice: "1d6", damageType: "contundente" }],
];

const ARMOR_DATA: Array<[RegExp, Pick<InventoryItem, "acBase" | "acBonus" | "maxDexBonus">]> = [
  [/semiplacas/i, { acBase: 15, maxDexBonus: 2 }],
  [/placas/i, { acBase: 18, maxDexBonus: 0 }],
  [/cota de mallas/i, { acBase: 16, maxDexBonus: 0 }],
  [/camisote/i, { acBase: 13, maxDexBonus: 2 }],
  [/escamas/i, { acBase: 14, maxDexBonus: 2 }],
  [/cuero tachonado/i, { acBase: 12, maxDexBonus: null }],
  [/cuero/i, { acBase: 11, maxDexBonus: null }],
  [/acolchad/i, { acBase: 11, maxDexBonus: null }],
  [/escudo/i, { acBonus: 2 }],
];

/** Turns a piece of equipment named on a stat block into an inventory item. */
export function equipmentToItem(name: string): Omit<InventoryItem, "id" | "equipped"> {
  const clean = name.trim();
  const weapon = WEAPON_DATA.find(([re]) => re.test(clean));
  const armor = ARMOR_DATA.find(([re]) => re.test(clean));
  if (armor && /armadura|cota|camisote|placas|escudo|cuero|acolchad/i.test(clean)) {
    return { name: clean, type: "armor", quantity: 1, description: "Recuperado tras el combate.", ...armor[1] };
  }
  if (weapon && !/foco|s[ií]mbolo/i.test(clean)) {
    const { ability, ...rest } = weapon[1];
    return { name: clean, type: "weapon", quantity: 1, description: "Recuperado tras el combate.", ...rest, attackAbility: ability };
  }
  if (/poci[oó]n/i.test(clean)) {
    return { name: clean, type: "consumable", quantity: 1, description: "Recupera 2d4+2 PG.", effect: "heal:2d4+2" };
  }
  return { name: clean, type: "misc", quantity: 1, description: "Recuperado tras el combate." };
}

function valueOf(name: string): number | undefined {
  return VALUES.find(([re]) => re.test(name))?.[1];
}

/** Things nobody wants to carry off a battlefield: natural weapons, clothing, beasts' parts. */
const NOT_LOOT = /mordisco|garra|garras|cola|aguij[oó]n|t[uú]nica|ropa|harapos|pelaje|colmillos|cuerno|telara/i;

/**
 * The spoils of a won fight: each fallen or surrendered enemy leaves its gear and some coin,
 * merged by name ("Cimitarra ×3"). Beasts leave nothing but what the DM gave them.
 */
export function buildCombatLoot(combat: CombatState, title?: string): CombatLoot | undefined {
  const defeated = combat.combatants.filter((c) => c.kind === "enemy" && (c.currentHp <= 0 || c.surrendered));
  if (!defeated.length) return undefined;
  let gold = 0;
  const merged = new Map<string, LootEntry>();
  for (const enemy of defeated) {
    const block = enemy.statBlock;
    const beast = /bestia|monstruosidad|no muerto|aberraci|cieno|planta/i.test(block?.creatureType || "");
    if (!beast) {
      const [lo, hi] = GOLD_BY_CR[block?.cr || "1/4"] ?? GOLD_BY_CR["1"];
      gold += lo + Math.floor(Math.random() * (hi - lo + 1));
    }
    for (const raw of block?.equipment || []) {
      if (NOT_LOOT.test(raw)) continue;
      const item = equipmentToItem(raw);
      const key = item.name.toLowerCase();
      const prev = merged.get(key);
      if (prev) {
        prev.item.quantity += 1;
        if (!prev.from.includes(enemy.name)) prev.from = `${prev.from}, ${enemy.name}`;
      } else {
        merged.set(key, { id: crypto.randomUUID(), from: enemy.name, item, valueGp: valueOf(item.name) });
      }
    }
  }
  // Humanoid bands sometimes carry a healing potion
  const humanoids = defeated.filter((d) => /humanoide/i.test(d.statBlock?.creatureType || "")).length;
  if (humanoids >= 2 && Math.random() < 0.35 + humanoids * 0.05) {
    merged.set("pocion", {
      id: crypto.randomUUID(),
      from: "Bolsas de los caídos",
      item: equipmentToItem("Poción de Curación"),
      valueGp: 50,
    });
  }
  const items = [...merged.values()].sort((a, b) => (b.valueGp ?? 0) - (a.valueGp ?? 0));
  if (!items.length && gold === 0) return undefined;
  return { id: crypto.randomUUID(), title: title || "Botín de la pelea", gold, items };
}

/** Adds the chosen spoils to the character: items stack by name, coin goes to the purse. */
export function takeLoot(
  character: Character,
  loot: CombatLoot,
  entryIds: string[],
  takeGold: boolean
): { character: Character; taken: string[] } {
  const next = structuredClone(character);
  const taken: string[] = [];
  for (const entry of loot.items.filter((e) => entryIds.includes(e.id))) {
    const existing = next.inventory.find((i) => i.name.toLowerCase() === entry.item.name.toLowerCase());
    if (existing) existing.quantity += entry.item.quantity;
    else next.inventory.push({ ...entry.item, id: crypto.randomUUID(), equipped: false });
    taken.push(entry.item.quantity > 1 ? `${entry.item.name} ×${entry.item.quantity}` : entry.item.name);
  }
  if (takeGold && loot.gold > 0) {
    next.gold += loot.gold;
    taken.push(`${loot.gold} po`);
  }
  return { character: next, taken };
}

// ── Rests ────────────────────────────────────────────────────────────────────

/**
 * Arcane Recovery (wizard, once per long rest, on a short rest): regain slots whose levels add up to
 * half the wizard level (rounded up), none above 5th. Highest useful slots first.
 */
export function applyArcaneRecovery(character: Character): { character: Character; recovered: string[] } {
  if (!/mago|wizard/i.test(character.className) || character.arcaneRecoveryUsed) {
    return { character, recovered: [] };
  }
  const next = structuredClone(character);
  let budget = Math.ceil(next.level / 2);
  const recovered: string[] = [];
  for (let lvl = Math.min(5, budget); lvl >= 1; lvl--) {
    const slot = next.spellSlots[String(lvl)];
    while (slot && slot.current < slot.max && budget >= lvl) {
      slot.current += 1;
      budget -= lvl;
      recovered.push(`nivel ${lvl}`);
    }
  }
  if (!recovered.length) return { character, recovered };
  next.arcaneRecoveryUsed = true;
  return { character: next, recovered };
}

// ── Conditions and damage types ──────────────────────────────────────────────

/** 5e: advantage and disadvantage cancel out, however many sources each has. */
export function combineAdvantage(advantage: boolean, disadvantage: boolean): "normal" | "advantage" | "disadvantage" {
  if (advantage && !disadvantage) return "advantage";
  if (disadvantage && !advantage) return "disadvantage";
  return "normal";
}

/**
 * How attacking this target is affected by its conditions: a prone target is easy to hit up close
 * but hard at range; a restrained one is easy either way.
 */
export function targetConditionMode(target: Combatant, distanceFt: number): { advantage: boolean; disadvantage: boolean } {
  const prone = target.conditions.includes("prone");
  const restrained = target.conditions.includes("restrained");
  return {
    advantage: restrained || (prone && distanceFt <= 5),
    disadvantage: prone && distanceFt > 5,
  };
}

/** Standing up from prone costs half the speed. Returns the feet spent (0 when not prone). */
export function standUp(unit: Combatant, speedFt: number, events: string[], who?: string): number {
  if (!unit.conditions.includes("prone") || unit.currentHp <= 0) return 0;
  unit.conditions = unit.conditions.filter((c) => c !== "prone");
  const cost = Math.floor(speedFt / 2 / 5) * 5;
  events.push(`🧍 ${who ?? unit.name} se levanta del suelo (gasta ${cost} pies de movimiento).`);
  return cost;
}

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Applies the target's immunities, resistances and vulnerabilities from its stat block.
 * Generic types ("físico", "mágico") match nothing: only named damage types count.
 */
export function adjustDamageForTarget(
  target: Combatant,
  damage: number,
  damageType?: string
): { damage: number; note?: string } {
  const block = target.statBlock;
  if (!block || !damageType || damage <= 0) return { damage };
  const type = strip(damageType);
  if (!type || /^(fisico|magico)$/.test(type)) return { damage };
  const has = (list?: string[]) => (list || []).some((e) => strip(e).includes(type));
  if (has(block.immunities)) return { damage: 0, note: `inmune a ${damageType}` };
  if (has(block.resistances)) return { damage: Math.max(1, Math.floor(damage / 2)), note: `resiste ${damageType}: mitad` };
  if (has(block.vulnerabilities)) return { damage: damage * 2, note: `vulnerable a ${damageType}: doble` };
  return { damage };
}

/** Spell save DC of the character (8 + proficiency + casting ability). */
export function spellSaveDcOf(character: Character): number {
  const a = character.abilities;
  const ability: AbilityKey =
    character.spellcastingAbility || (a.int >= a.wis && a.int >= a.cha ? "int" : a.wis >= a.cha ? "wis" : "cha");
  return 8 + Math.ceil(character.level / 4) + 1 + abilityModifier(a[ability]);
}

// ── Spell scaling, experience, multiattack ───────────────────────────────────

/** Cantrips grow with the caster: ×2 dice at level 5, ×3 at 11, ×4 at 17. */
export function cantripTier(characterLevel: number): number {
  return characterLevel >= 17 ? 4 : characterLevel >= 11 ? 3 : characterLevel >= 5 ? 2 : 1;
}

/**
 * The dice a spell really rolls: cantrips scale with the caster's level, and a spell cast with a
 * higher slot adds one die per level above its own (Magic Missile adds a dart: 1d4+1).
 */
export function effectiveSpellDice(spell: Spell, characterLevel: number, slotLevel?: number): string {
  const base = spell.damageDice || (spell.level === 0 ? "1d10" : `${spell.level + 1}d6`);
  const m = base.replace(/\s+/g, "").match(/^(\d*)d(\d+)([+-]\d+)?$/i);
  if (!m) return base;
  let count = parseInt(m[1] || "1", 10);
  const sides = parseInt(m[2], 10);
  let mod = m[3] ? parseInt(m[3], 10) : 0;
  if (spell.level === 0) {
    count *= cantripTier(characterLevel);
  } else {
    const extra = Math.max(0, (slotLevel ?? spell.level) - spell.level);
    count += extra;
    if (/proyectil m[aá]gico|misil m[aá]gico|magic missile/i.test(spell.name)) mod += extra;
  }
  return `${count}d${sides}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ""}`;
}

const XP_BY_CR: Record<string, number> = {
  "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800, "6": 2300,
  "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000,
};

/** 5e experience for a creature of this challenge rating (75 when it is unknown). */
export function xpForCr(cr?: string): number {
  return (cr && XP_BY_CR[cr.trim()]) || 75;
}

/** Experience for a won fight: every enemy by its challenge rating (a solo hero keeps it all). */
export function combatXp(combat: Pick<CombatState, "combatants">): number {
  return combat.combatants.filter((c) => c.kind === "enemy").reduce((sum, e) => sum + xpForCr(e.statBlock?.cr), 0);
}

const COUNT_WORDS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, two: 2, three: 3, four: 4 };

/** How many weapon attacks a creature makes on its turn ("Multiataque: dos ataques…"). */
export function multiattackCount(unit: Combatant): number {
  const multi = (unit.statBlock?.actions || []).find((a) => /multiataque|multiattack/i.test(a.name));
  if (!multi) return 1;
  const word = multi.description.toLowerCase().match(/\b(dos|tres|cuatro|two|three|four|\d)\b/)?.[1];
  const n = word ? COUNT_WORDS[word] ?? parseInt(word, 10) : 2;
  return Math.min(4, Math.max(1, n || 2));
}
