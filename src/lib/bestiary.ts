/**
 * Enemy stat blocks for the "examine" card: type, abilities, equipment, traits and actions, like the
 * creature pages of the 5e Monster Manual (SRD 5.1 data). An enemy gets its block from this table by
 * name; whatever the DM adds (equipment, traits) is layered on top; and an enemy nobody knows gets a
 * coherent block inferred from its HP, AC and attack.
 */
import { AbilityKey, Combatant, EnemyStatBlock } from "@/types/game";

type Abilities = Record<AbilityKey, number>;
const ab = (str: number, dex: number, con: number, int: number, wis: number, cha: number): Abilities => ({ str, dex, con, int, wis, cha });

export interface BestiaryEntry {
  match: RegExp;
  name: string;
  maxHp: number;
  ac: number;
  attackBonus: number;
  damageDice: string;
  zone?: "melee" | "near" | "far";
  block: EnemyStatBlock;
}

// Singular and plural forms share one pattern; more specific entries go first.
export const BESTIARY: BestiaryEntry[] = [
  {
    match: /cultistas? fan[aá]tic|fan[aá]tic[oa]s?/, name: "Cultista fanático", maxHp: 33, ac: 13, attackBonus: 4, damageDice: "1d4+2",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "2", speedFt: 30, abilities: ab(11, 14, 12, 10, 13, 14),
      equipment: ["Daga ceremonial", "Armadura de cuero", "Símbolo profano"],
      traits: [{ name: "Devoción oscura", description: "Ventaja en salvaciones contra ser hechizado o asustado." }, { name: "Lanzador de conjuros", description: "Sabiduría (CD 11): Infligir heridas, Sostener persona, Arma espiritual." }],
      actions: [{ name: "Multiataque", description: "Dos ataques cuerpo a cuerpo." }, { name: "Daga", description: "+4 al impacto, 1d4+2 perforante." }] },
  },
  {
    match: /cultistas?/, name: "Cultista", maxHp: 9, ac: 12, attackBonus: 3, damageDice: "1d6+1",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/8", speedFt: 30, abilities: ab(11, 12, 10, 10, 11, 10),
      equipment: ["Cimitarra", "Armadura de cuero", "Túnica con capucha del culto"],
      traits: [{ name: "Devoción oscura", description: "Ventaja en salvaciones contra ser hechizado o asustado." }],
      actions: [{ name: "Cimitarra", description: "+3 al impacto, 1d6+1 cortante." }] },
  },
  {
    match: /mat[oó]n(?:es)?|rufi[aá]n(?:es)?/, name: "Matón", maxHp: 32, ac: 11, attackBonus: 4, damageDice: "1d6+2",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/2", speedFt: 30, abilities: ab(15, 11, 14, 10, 10, 11),
      equipment: ["Maza", "Ballesta pesada", "Armadura de cuero"],
      traits: [{ name: "Tácticas de manada", description: "Ventaja al atacar si un aliado no incapacitado está a 5 pies del objetivo." }],
      actions: [{ name: "Multiataque", description: "Dos ataques cuerpo a cuerpo." }, { name: "Maza", description: "+4 al impacto, 1d6+2 contundente." }, { name: "Ballesta pesada", description: "+2 al impacto, 100/400 pies, 1d10 perforante." }] },
  },
  {
    match: /capit[aá]n bandido|jefe bandido|l[ií]der bandido/, name: "Capitán bandido", maxHp: 65, ac: 15, attackBonus: 5, damageDice: "1d6+3",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "2", speedFt: 30, abilities: ab(15, 16, 14, 14, 11, 14),
      equipment: ["Cimitarra", "Daga", "Armadura de cuero tachonado"],
      traits: [],
      actions: [{ name: "Multiataque", description: "Dos con la cimitarra y uno con la daga." }, { name: "Cimitarra", description: "+5 al impacto, 1d6+3 cortante." }],
      reactions: [{ name: "Parada", description: "+2 a la CA contra un ataque cuerpo a cuerpo que vea venir." }] },
  },
  {
    match: /bandid[oa]s?|salteador(?:es)?|forajid[oa]s?/, name: "Bandido", maxHp: 11, ac: 12, attackBonus: 3, damageDice: "1d6+1",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/8", speedFt: 30, abilities: ab(11, 12, 12, 10, 10, 10),
      equipment: ["Cimitarra", "Ballesta ligera", "Armadura de cuero"],
      actions: [{ name: "Cimitarra", description: "+3 al impacto, 1d6+1 cortante." }, { name: "Ballesta ligera", description: "+3 al impacto, 80/320 pies, 1d8+1 perforante." }] },
  },
  {
    match: /guardias?|soldad[oa]s?|centinelas?/, name: "Guardia", maxHp: 11, ac: 16, attackBonus: 3, damageDice: "1d6+1",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/8", speedFt: 30, abilities: ab(13, 12, 12, 10, 11, 10),
      equipment: ["Lanza", "Cota de mallas parcial", "Escudo"],
      actions: [{ name: "Lanza", description: "+3 al impacto, 1d6+1 perforante (1d8+1 a dos manos)." }] },
  },
  {
    match: /veteran[oa]s?|mercenari[oa]s?/, name: "Veterano", maxHp: 58, ac: 17, attackBonus: 5, damageDice: "1d8+3",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "3", speedFt: 30, abilities: ab(16, 13, 14, 10, 11, 10),
      equipment: ["Espada larga", "Espada corta", "Ballesta pesada", "Cota de bandas"],
      actions: [{ name: "Multiataque", description: "Dos con la espada larga; si tiene la espada corta desenvainada, también uno con ella." }, { name: "Espada larga", description: "+5 al impacto, 1d8+3 cortante." }] },
  },
  {
    match: /asesin[oa]s?/, name: "Asesino", maxHp: 78, ac: 15, attackBonus: 6, damageDice: "1d6+3",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "8", speedFt: 30, abilities: ab(11, 16, 14, 13, 11, 10),
      equipment: ["Espada corta envenenada", "Ballesta ligera", "Armadura de cuero tachonado", "Viales de veneno"],
      resistances: ["veneno"],
      traits: [{ name: "Asesinar", description: "En su primer turno tiene ventaja contra quien no haya actuado; un golpe contra un sorprendido es crítico." }, { name: "Evasión", description: "Si supera una salvación de Destreza por mitad de daño, no recibe ninguno." }, { name: "Ataque furtivo", description: "+4d6 una vez por turno con ventaja o un aliado adyacente." }],
      actions: [{ name: "Espada corta", description: "+6 al impacto, 1d6+3 perforante + 7d6 veneno (CON CD 15 mitad)." }] },
  },
  {
    match: /piratas?|corsari[oa]s?/, name: "Pirata", maxHp: 11, ac: 12, attackBonus: 3, damageDice: "1d6+1",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/8", speedFt: 30, abilities: ab(11, 12, 12, 10, 10, 10),
      equipment: ["Sable", "Pistola de chispa (sin munición)", "Armadura de cuero"],
      actions: [{ name: "Sable", description: "+3 al impacto, 1d6+1 cortante." }] },
  },
  {
    match: /orcos?/, name: "Orco", maxHp: 15, ac: 13, attackBonus: 5, damageDice: "1d12+3",
    block: { creatureType: "Humanoide (orco)", size: "Mediano", cr: "1/2", speedFt: 30, abilities: ab(16, 12, 16, 7, 11, 10), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Gran hacha", "Jabalinas (x3)", "Armadura de pieles"],
      traits: [{ name: "Agresivo", description: "Como acción adicional se mueve hasta su velocidad hacia un enemigo que vea." }],
      actions: [{ name: "Gran hacha", description: "+5 al impacto, 1d12+3 cortante." }, { name: "Jabalina", description: "+5 al impacto, 30/120 pies, 1d6+3 perforante." }] },
  },
  {
    match: /hobgoblins?/, name: "Hobgoblin", maxHp: 11, ac: 18, attackBonus: 3, damageDice: "1d8+1",
    block: { creatureType: "Humanoide (goblinoide)", size: "Mediano", cr: "1/2", speedFt: 30, abilities: ab(13, 12, 12, 10, 10, 9), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Espada larga", "Arco largo", "Cota de mallas", "Escudo"],
      traits: [{ name: "Ventaja marcial", description: "Una vez por turno +2d6 de daño si un aliado está a 5 pies del objetivo." }],
      actions: [{ name: "Espada larga", description: "+3 al impacto, 1d8+1 cortante." }, { name: "Arco largo", description: "+3 al impacto, 150/600 pies, 1d8+1 perforante." }] },
  },
  {
    match: /jefe goblin|cabecilla goblin/, name: "Jefe goblin", maxHp: 21, ac: 17, attackBonus: 4, damageDice: "1d6+2",
    block: { creatureType: "Humanoide (goblinoide)", size: "Pequeño", cr: "1", speedFt: 30, abilities: ab(10, 14, 10, 10, 8, 10), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Cimitarra", "Jabalina", "Cota de mallas", "Escudo"],
      traits: [{ name: "Huida ágil", description: "Destrabarse o Esconderse como acción adicional." }],
      actions: [{ name: "Multiataque", description: "Dos con la cimitarra; el segundo con desventaja." }, { name: "Cimitarra", description: "+4 al impacto, 1d6+2 cortante." }],
      reactions: [{ name: "Redirigir ataque", description: "Cambia de sitio con un goblin a 5 pies, que recibe el ataque." }] },
  },
  {
    match: /goblins?|trasgos?/, name: "Goblin", maxHp: 7, ac: 15, attackBonus: 4, damageDice: "1d6+2",
    block: { creatureType: "Humanoide (goblinoide)", size: "Pequeño", cr: "1/4", speedFt: 30, abilities: ab(8, 14, 10, 10, 8, 8), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Cimitarra", "Arco corto", "Armadura de cuero", "Escudo"],
      traits: [{ name: "Huida ágil", description: "Destrabarse o Esconderse como acción adicional en cada turno." }],
      actions: [{ name: "Cimitarra", description: "+4 al impacto, 1d6+2 cortante." }, { name: "Arco corto", description: "+4 al impacto, 80/320 pies, 1d6+2 perforante." }] },
  },
  {
    match: /kobolds?/, name: "Kobold", maxHp: 5, ac: 12, attackBonus: 4, damageDice: "1d4+2",
    block: { creatureType: "Humanoide (kobold)", size: "Pequeño", cr: "1/8", speedFt: 30, abilities: ab(7, 15, 9, 8, 7, 8), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Daga", "Honda"],
      traits: [{ name: "Sensibilidad a la luz solar", description: "Desventaja en ataques y Percepción con luz del sol." }, { name: "Tácticas de manada", description: "Ventaja si un aliado está a 5 pies del objetivo." }],
      actions: [{ name: "Daga", description: "+4 al impacto, 1d4+2 perforante." }, { name: "Honda", description: "+4 al impacto, 30/120 pies, 1d4+2 contundente." }] },
  },
  {
    match: /gnolls?/, name: "Gnoll", maxHp: 22, ac: 15, attackBonus: 4, damageDice: "1d6+2",
    block: { creatureType: "Humanoide (gnoll)", size: "Mediano", cr: "1/2", speedFt: 30, abilities: ab(14, 12, 11, 6, 10, 7), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Lanza", "Arco largo", "Armadura de pieles", "Escudo"],
      traits: [{ name: "Desenfreno", description: "Al reducir a 0 PG a una criatura, muerde y se mueve como acción adicional." }],
      actions: [{ name: "Lanza", description: "+4 al impacto, 1d6+2 perforante." }, { name: "Mordisco", description: "+4 al impacto, 1d4+2 perforante." }] },
  },
  {
    match: /esqueletos?/, name: "Esqueleto", maxHp: 13, ac: 13, attackBonus: 4, damageDice: "1d6+2",
    block: { creatureType: "No muerto", size: "Mediano", cr: "1/4", speedFt: 30, abilities: ab(10, 14, 15, 6, 8, 5), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Espada corta", "Arco corto", "Restos de armadura"],
      vulnerabilities: ["contundente"], immunities: ["veneno"], conditionImmunities: ["agotamiento", "envenenado"],
      actions: [{ name: "Espada corta", description: "+4 al impacto, 1d6+2 perforante." }, { name: "Arco corto", description: "+4 al impacto, 80/320 pies, 1d6+2 perforante." }] },
  },
  {
    match: /zombis?|zombies?/, name: "Zombi", maxHp: 22, ac: 8, attackBonus: 3, damageDice: "1d6+1",
    block: { creatureType: "No muerto", size: "Mediano", cr: "1/4", speedFt: 20, abilities: ab(13, 6, 16, 3, 6, 5), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Harapos"],
      immunities: ["veneno"], conditionImmunities: ["envenenado"],
      traits: [{ name: "Fortaleza de no muerto", description: "Al caer a 0 PG, salvación de CON (CD 5 + daño) para quedarse a 1 PG, salvo daño radiante o crítico." }],
      actions: [{ name: "Golpe", description: "+3 al impacto, 1d6+1 contundente." }] },
  },
  {
    match: /necr[oó]fagos?|ghouls?/, name: "Necrófago", maxHp: 22, ac: 12, attackBonus: 4, damageDice: "2d6+2",
    block: { creatureType: "No muerto", size: "Mediano", cr: "1", speedFt: 30, abilities: ab(13, 15, 10, 7, 10, 6), senses: "Visión en la oscuridad 60 pies",
      immunities: ["veneno"], conditionImmunities: ["hechizado", "agotamiento", "envenenado"],
      actions: [{ name: "Mordisco", description: "+2 al impacto, 2d6+2 perforante." }, { name: "Garras", description: "+4 al impacto, 2d4+2 cortante; CON CD 10 o paralizado 1 minuto (no elfos)." }] },
  },
  {
    match: /lobos? huargos?|huargos?/, name: "Huargo", maxHp: 26, ac: 13, attackBonus: 5, damageDice: "2d6+3",
    block: { creatureType: "Monstruosidad", size: "Grande", cr: "1/2", speedFt: 50, abilities: ab(16, 13, 13, 7, 11, 8), senses: "Visión en la oscuridad 60 pies",
      traits: [{ name: "Oído y olfato agudos", description: "Ventaja en Percepción por oído u olfato." }],
      actions: [{ name: "Mordisco", description: "+5 al impacto, 2d6+3 perforante; FUE CD 13 o derribado." }] },
  },
  {
    match: /lobos?/, name: "Lobo", maxHp: 11, ac: 13, attackBonus: 4, damageDice: "2d4+2",
    block: { creatureType: "Bestia", size: "Mediano", cr: "1/4", speedFt: 40, abilities: ab(12, 15, 12, 3, 12, 6),
      traits: [{ name: "Tácticas de manada", description: "Ventaja si un aliado está a 5 pies del objetivo." }, { name: "Oído y olfato agudos", description: "Ventaja en Percepción por oído u olfato." }],
      actions: [{ name: "Mordisco", description: "+4 al impacto, 2d4+2 perforante; FUE CD 11 o derribado." }] },
  },
  {
    match: /ogros?/, name: "Ogro", maxHp: 59, ac: 11, attackBonus: 6, damageDice: "2d8+4",
    block: { creatureType: "Gigante", size: "Grande", cr: "2", speedFt: 40, abilities: ab(19, 8, 16, 5, 7, 7), senses: "Visión en la oscuridad 60 pies",
      equipment: ["Gran garrote", "Jabalinas", "Armadura de pieles"],
      actions: [{ name: "Gran garrote", description: "+6 al impacto, 2d8+4 contundente." }, { name: "Jabalina", description: "+6 al impacto, 30/120 pies, 2d6+4 perforante." }] },
  },
  {
    match: /trolls?|trols?/, name: "Trol", maxHp: 84, ac: 15, attackBonus: 7, damageDice: "2d6+4",
    block: { creatureType: "Gigante", size: "Grande", cr: "5", speedFt: 30, abilities: ab(18, 13, 20, 7, 9, 7), senses: "Visión en la oscuridad 60 pies",
      traits: [{ name: "Regeneración", description: "Recupera 10 PG al inicio de su turno salvo si recibió daño de ácido o fuego." }, { name: "Olfato agudo", description: "Ventaja en Percepción por olfato." }],
      actions: [{ name: "Multiataque", description: "Un mordisco y dos garras." }, { name: "Garra", description: "+7 al impacto, 2d6+4 cortante." }] },
  },
  {
    match: /osos?/, name: "Oso pardo", maxHp: 34, ac: 11, attackBonus: 6, damageDice: "2d6+4",
    block: { creatureType: "Bestia", size: "Grande", cr: "1", speedFt: 40, abilities: ab(19, 10, 16, 2, 13, 7),
      traits: [{ name: "Olfato agudo", description: "Ventaja en Percepción por olfato." }],
      actions: [{ name: "Multiataque", description: "Un mordisco y un zarpazo." }, { name: "Garras", description: "+6 al impacto, 2d6+4 cortante." }] },
  },
  {
    match: /ara[nñ]as? gigantes?|ara[nñ]as?/, name: "Araña gigante", maxHp: 26, ac: 14, attackBonus: 5, damageDice: "1d8+3",
    block: { creatureType: "Bestia", size: "Grande", cr: "1", speedFt: 30, abilities: ab(14, 16, 12, 2, 11, 4), senses: "Vista ciega 10 pies, visión en la oscuridad 60 pies",
      traits: [{ name: "Trepar cual arácnido", description: "Trepa por paredes y techos sin pruebas." }, { name: "Andar por telarañas", description: "Ignora las restricciones de movimiento de las telarañas." }],
      actions: [{ name: "Mordisco", description: "+5 al impacto, 1d8+3 perforante + 2d8 veneno (CON CD 11 mitad)." }, { name: "Telaraña (5-6)", description: "+5 al impacto, 30/60 pies; el objetivo queda apresado." }] },
  },
  {
    match: /ratas? gigantes?|ratas?/, name: "Rata gigante", maxHp: 7, ac: 12, attackBonus: 4, damageDice: "1d4+2",
    block: { creatureType: "Bestia", size: "Pequeño", cr: "1/8", speedFt: 30, abilities: ab(7, 15, 11, 2, 10, 4), senses: "Visión en la oscuridad 60 pies",
      traits: [{ name: "Tácticas de manada", description: "Ventaja si un aliado está a 5 pies del objetivo." }],
      actions: [{ name: "Mordisco", description: "+4 al impacto, 1d4+2 perforante." }] },
  },
  {
    match: /ballester[oa]s?|arquer[oa]s?|tirador(?:es)?|explorador(?:es)?/, name: "Explorador", maxHp: 16, ac: 13, attackBonus: 4, damageDice: "1d8+2", zone: "far",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "1/2", speedFt: 30, abilities: ab(11, 14, 12, 11, 13, 11),
      equipment: ["Arco largo", "Espada corta", "Armadura de cuero"],
      traits: [{ name: "Vista y oído agudos", description: "Ventaja en Percepción por vista u oído." }],
      actions: [{ name: "Multiataque", description: "Dos ataques a distancia." }, { name: "Arco largo", description: "+4 al impacto, 150/600 pies, 1d8+2 perforante." }] },
  },
  {
    match: /sacerdot(?:e|isa)s?|cl[eé]rig[oa]s?/, name: "Sacerdote", maxHp: 27, ac: 13, attackBonus: 2, damageDice: "1d6", zone: "far",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "2", speedFt: 25, abilities: ab(10, 10, 12, 13, 16, 13),
      equipment: ["Maza", "Camisote de mallas", "Símbolo sagrado"],
      traits: [{ name: "Eminencia divina", description: "Al impactar, gasta un espacio para +3d6 radiante." }, { name: "Lanzador de conjuros", description: "Sabiduría (CD 13): Llama sagrada, Curar heridas, Saeta guía, Espíritus guardianes." }],
      actions: [{ name: "Maza", description: "+2 al impacto, 1d6 contundente." }] },
  },
  {
    match: /mag[oa]s?|hechicer[oa]s?|brujos?|brujas?|nigromantes?|archimag/, name: "Mago", maxHp: 40, ac: 12, attackBonus: 5, damageDice: "2d10", zone: "far",
    block: { creatureType: "Humanoide (cualquier raza)", size: "Mediano", cr: "6", speedFt: 30, abilities: ab(9, 14, 11, 17, 12, 11),
      equipment: ["Bastón o vara arcana", "Daga", "Libro de conjuros", "Bolsa de componentes"],
      traits: [{ name: "Lanzador de conjuros", description: "Inteligencia (CD 14, +6): Descarga de fuego, Escudo, Proyectil mágico, Paso brumoso, Bola de fuego, Contraconjuro, Cono de frío." }],
      actions: [{ name: "Descarga de fuego", description: "+6 al impacto, 120 pies, 2d10 fuego." }, { name: "Daga", description: "+5 al impacto, 1d4+2 perforante." }] },
  },
];

export function findBestiaryEntry(name: string): BestiaryEntry | undefined {
  const n = name.toLowerCase().replace(/\s+\d+$/, "");
  return BESTIARY.find((b) => b.match.test(n));
}

const WEAPON_BY_DIE: Array<[RegExp, string]> = [
  [/^1d4/, "Daga"],
  [/^1d6/, "Espada corta"],
  [/^1d8/, "Espada larga"],
  [/^1d10/, "Alabarda"],
  [/^1d12/, "Gran hacha"],
  [/^2d6/, "Espadón"],
  [/^2d8|^3d/, "Gran garrote"],
];
const ARMOR_BY_AC: Array<[number, string[]]> = [
  [18, ["Armadura de placas", "Escudo"]],
  [16, ["Cota de mallas", "Escudo"]],
  [15, ["Camisote de mallas", "Escudo"]],
  [14, ["Cota de escamas"]],
  [13, ["Armadura de cuero tachonado"]],
  [12, ["Armadura de cuero"]],
  [11, ["Ropa acolchada"]],
];

/** A plausible block for an enemy nobody catalogued, built from its numbers. */
function inferBlock(unit: Pick<Combatant, "maxHp" | "ac" | "attackBonus" | "damageDice">): EnemyStatBlock {
  const atk = unit.attackBonus ?? 3;
  const dice = unit.damageDice || "1d6+1";
  const bonus = parseInt(dice.match(/[+-]\s*\d+/)?.[0]?.replace(/\s/g, "") || "0", 10);
  const physical = 10 + Math.max(0, bonus) * 2;
  const dexy = /^1d4|^1d6/.test(dice);
  // Several dice with no modifier (2d10, 3d8) is a spell, not a weapon
  const caster = bonus === 0 && /^[2-9]d/.test(dice);
  const weapon = caster ? "Foco arcano" : WEAPON_BY_DIE.find(([re]) => re.test(dice))?.[1] ?? "Arma";
  const armor = caster && unit.ac <= 13 ? [] : ARMOR_BY_AC.find(([ac]) => unit.ac >= ac)?.[1] ?? [];
  const cr =
    unit.maxHp >= 90 ? "5" : unit.maxHp >= 60 ? "3" : unit.maxHp >= 40 ? "2" : unit.maxHp >= 25 ? "1" : unit.maxHp >= 15 ? "1/2" : unit.maxHp >= 9 ? "1/4" : "1/8";
  return {
    creatureType: "Desconocido",
    size: unit.maxHp >= 50 ? "Grande" : "Mediano",
    cr,
    speedFt: 30,
    abilities: caster
      ? ab(9, 14, 10 + Math.min(4, Math.floor(unit.maxHp / 15)), 10 + Math.max(2, (atk - 2) * 2), 12, 11)
      : ab(dexy ? 11 : physical, dexy ? physical : 11, 10 + Math.min(6, Math.floor(unit.maxHp / 12)), 10, 10, 10),
    equipment: [weapon, ...armor],
    actions: [{ name: caster ? "Conjuro de ataque" : weapon, description: `+${atk} al impacto, ${dice} de daño.` }],
    traits: caster ? [{ name: "Lanzador de conjuros", description: `Ataque de conjuro +${atk}, CD de salvación ${8 + atk}.` }] : undefined,
    inferred: true,
  };
}

/**
 * The block to show (and store) for an enemy: the catalogued creature, plus what the DM said it
 * carries or can do. Nothing here changes the numbers the engine fights with (HP, AC, attack).
 */
export function buildEnemyStatBlock(
  unit: Pick<Combatant, "name" | "maxHp" | "ac" | "attackBonus" | "damageDice" | "notes">,
  extra?: { equipment?: string[]; traits?: string[]; creatureType?: string }
): EnemyStatBlock {
  const entry = findBestiaryEntry(unit.name);
  const base: EnemyStatBlock = entry ? structuredClone(entry.block) : inferBlock(unit);
  if (extra?.creatureType) base.creatureType = extra.creatureType;
  if (extra?.equipment?.length) {
    // What the DM described replaces the generic kit, keeping armour the AC depends on if the DM named none
    const named = extra.equipment.map((e) => e.trim()).filter(Boolean);
    const mentionsArmour = named.some((e) => /armadura|cota|camisote|placas|cuero|escudo|t[uú]nica|ropa/i.test(e));
    const keptArmour = mentionsArmour ? [] : (base.equipment || []).filter((e) => /armadura|cota|camisote|placas|cuero|escudo/i.test(e));
    // Attacks with weapons of the replaced kit go too (a cultist with a dagger has no scimitar attack)
    const dropped = (base.equipment || []).filter((e) => !keptArmour.includes(e)).map((e) => e.toLowerCase());
    base.actions = (base.actions || []).filter((a) => !dropped.some((d) => d.startsWith(a.name.toLowerCase())));
    base.equipment = [...named, ...keptArmour];
    base.inferred = false;
  }
  if (extra?.traits?.length) {
    base.traits = [
      ...(base.traits || []),
      ...extra.traits.map((t) => {
        const [name, ...rest] = t.split(/[:—-]\s*/);
        return rest.length ? { name: name.trim(), description: rest.join(" ").trim() } : { name: t.trim(), description: "" };
      }),
    ];
  }
  return base;
}

/** Ability modifier as shown on a stat block: 14 → "+2". */
export function statMod(score: number): string {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
}
