/**
 * The rules text a player expects when hovering a spell (components, duration, concentration,
 * damage type, saving throw, higher levels). Spells only store name/level/range/dice, so the rest
 * comes from this SRD table by name, or is read from the description when the spell is not in it.
 */
import { AbilityKey, Spell } from "@/types/game";

export interface SpellReference {
  verbal: boolean;
  somatic: boolean;
  material?: string; // the material component, when there is one
  duration: string;
  concentration: boolean;
  ritual?: boolean;
  damageType?: string;
  save?: AbilityKey;
  /** "Ataque de conjuro" spells roll to hit instead of forcing a save. */
  attack?: "melee" | "ranged";
  higherLevels?: string;
}

type Ref = SpellReference;
const V = true;
const S = true;

// SRD 5.1 data. Keys are normalised names (no accents, lower case); Spanish and English both map.
const TABLE: Array<[string[], Ref]> = [
  [["descarga de fuego", "fire bolt"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "fuego", attack: "ranged", higherLevels: "+1d10 a nivel 5, 11 y 17" }],
  [["rayo de escarcha", "ray of frost"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "frío", attack: "ranged", higherLevels: "+1d8 a nivel 5, 11 y 17" }],
  [["mano de mago", "mage hand"], { verbal: V, somatic: S, duration: "1 minuto", concentration: false }],
  [["luz", "light"], { verbal: V, somatic: false, material: "una luciérnaga o musgo fosforescente", duration: "1 hora", concentration: false }],
  [["prestidigitacion", "prestidigitation"], { verbal: V, somatic: S, duration: "Hasta 1 hora", concentration: false }],
  [["salpicadura de acido", "acid splash"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "ácido", save: "dex", higherLevels: "+1d6 a nivel 5, 11 y 17" }],
  [["toque helado", "chill touch"], { verbal: V, somatic: S, duration: "1 asalto", concentration: false, damageType: "necrótico", attack: "ranged", higherLevels: "+1d8 a nivel 5, 11 y 17" }],
  [["agarre electrizante", "shocking grasp"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "relámpago", attack: "melee", higherLevels: "+1d8 a nivel 5, 11 y 17" }],
  [["rocio venenoso", "poison spray"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "veneno", save: "con", higherLevels: "+1d12 a nivel 5, 11 y 17" }],
  [["llama sagrada", "sacred flame"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "radiante", save: "dex", higherLevels: "+1d8 a nivel 5, 11 y 17" }],
  [["burla cruel", "burla malvada", "vicious mockery"], { verbal: V, somatic: false, duration: "Instantáneo", concentration: false, damageType: "psíquico", save: "wis", higherLevels: "+1d4 a nivel 5, 11 y 17" }],
  [["descarga sobrenatural", "eldritch blast"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "fuerza", attack: "ranged", higherLevels: "Un rayo más a nivel 5, 11 y 17" }],
  [["proyectil magico", "misil magico", "magic missile"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "fuerza", higherLevels: "+1 dardo por cada nivel de espacio por encima de 1" }],
  [["manos ardientes", "burning hands"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "fuego", save: "dex", higherLevels: "+1d6 por cada nivel de espacio por encima de 1" }],
  [["escudo arcano", "escudo", "shield"], { verbal: V, somatic: S, duration: "1 asalto", concentration: false }],
  [["armadura de mago", "mage armor"], { verbal: V, somatic: S, material: "un trozo de cuero curtido", duration: "8 horas", concentration: false }],
  [["grasa", "grease"], { verbal: V, somatic: S, material: "un poco de corteza de cerdo o mantequilla", duration: "1 minuto", concentration: false, save: "dex" }],
  [["onda atronadora", "ola atronadora", "thunderwave"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "trueno", save: "con", higherLevels: "+1d8 por cada nivel de espacio por encima de 1" }],
  [["dormir", "sueno", "sleep"], { verbal: V, somatic: S, material: "una pizca de arena fina, pétalos de rosa o un grillo", duration: "1 minuto", concentration: false, higherLevels: "+2d8 PG afectados por cada nivel por encima de 1" }],
  [["hechizar persona", "encantar persona", "charm person"], { verbal: V, somatic: S, duration: "1 hora", concentration: false, save: "wis" }],
  [["detectar magia", "detect magic"], { verbal: V, somatic: S, duration: "Hasta 10 minutos", concentration: true, ritual: true }],
  [["curar heridas", "cure wounds"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, higherLevels: "+1d8 por cada nivel de espacio por encima de 1" }],
  [["palabra de curacion", "healing word"], { verbal: V, somatic: false, duration: "Instantáneo", concentration: false, higherLevels: "+1d4 por cada nivel de espacio por encima de 1" }],
  [["infligir heridas", "inflict wounds"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "necrótico", attack: "melee", higherLevels: "+1d10 por cada nivel de espacio por encima de 1" }],
  [["bendicion", "bless"], { verbal: V, somatic: S, material: "una pizca de agua bendita", duration: "Hasta 1 minuto", concentration: true }],
  [["perdicion", "bane"], { verbal: V, somatic: S, material: "una gota de sangre", duration: "Hasta 1 minuto", concentration: true, save: "cha" }],
  [["fuego feerico", "faerie fire"], { verbal: V, somatic: false, duration: "Hasta 1 minuto", concentration: true, save: "dex" }],
  [["marca del cazador", "hunter's mark"], { verbal: V, somatic: false, duration: "Hasta 1 hora", concentration: true }],
  [["castigo atronador", "thunderous smite"], { verbal: V, somatic: false, duration: "Hasta 1 minuto", concentration: true, damageType: "trueno", save: "str" }],
  [["rayo guia", "saeta guia", "guiding bolt"], { verbal: V, somatic: S, duration: "1 asalto", concentration: false, damageType: "radiante", attack: "ranged", higherLevels: "+1d6 por cada nivel de espacio por encima de 1" }],
  [["paso brumoso", "misty step"], { verbal: V, somatic: false, duration: "Instantáneo", concentration: false }],
  [["telarana", "web"], { verbal: V, somatic: S, material: "un trozo de telaraña", duration: "Hasta 1 hora", concentration: true, save: "dex" }],
  [["rayo abrasador", "scorching ray"], { verbal: V, somatic: S, duration: "Instantáneo", concentration: false, damageType: "fuego", attack: "ranged", higherLevels: "+1 rayo por cada nivel de espacio por encima de 2" }],
  [["sostener persona", "inmovilizar persona", "hold person"], { verbal: V, somatic: S, material: "un trozo de hierro recto", duration: "Hasta 1 minuto", concentration: true, save: "wis", higherLevels: "+1 humanoide por cada nivel por encima de 2" }],
  [["invisibilidad", "invisibility"], { verbal: V, somatic: S, material: "una pestaña envuelta en goma arábiga", duration: "Hasta 1 hora", concentration: true }],
  [["estallar", "destrozar", "shatter"], { verbal: V, somatic: S, material: "una astilla de mica", duration: "Instantáneo", concentration: false, damageType: "trueno", save: "con", higherLevels: "+1d8 por cada nivel de espacio por encima de 2" }],
  [["arma espiritual", "spiritual weapon"], { verbal: V, somatic: S, duration: "1 minuto", concentration: false, damageType: "fuerza", attack: "melee", higherLevels: "+1d8 por cada dos niveles por encima de 2" }],
  [["bola de fuego", "fireball"], { verbal: V, somatic: S, material: "una bolita de guano de murciélago y azufre", duration: "Instantáneo", concentration: false, damageType: "fuego", save: "dex", higherLevels: "+1d6 por cada nivel de espacio por encima de 3" }],
  [["relampago", "rayo relampago", "lightning bolt"], { verbal: V, somatic: S, material: "un trozo de piel y una varilla de ámbar, cristal o vidrio", duration: "Instantáneo", concentration: false, damageType: "relámpago", save: "dex", higherLevels: "+1d6 por cada nivel de espacio por encima de 3" }],
  [["contraconjuro", "counterspell"], { verbal: false, somatic: S, duration: "Instantáneo", concentration: false, higherLevels: "Anula automáticamente conjuros de nivel igual o inferior al espacio usado" }],
  [["acelerar", "prisa", "haste"], { verbal: V, somatic: S, material: "una viruta de raíz de regaliz", duration: "Hasta 1 minuto", concentration: true }],
  [["ralentizar", "lentitud", "slow"], { verbal: V, somatic: S, material: "una gota de melaza", duration: "Hasta 1 minuto", concentration: true, save: "wis" }],
  [["espiritus guardianes", "spirit guardians"], { verbal: V, somatic: S, material: "un símbolo sagrado", duration: "Hasta 10 minutos", concentration: true, damageType: "radiante o necrótico", save: "wis", higherLevels: "+1d8 por cada nivel de espacio por encima de 3" }],
  [["tormenta de hielo", "ice storm"], { verbal: V, somatic: S, material: "una pizca de polvo y unas gotas de agua", duration: "Instantáneo", concentration: false, damageType: "contundente y frío", save: "dex", higherLevels: "+1d8 contundente por cada nivel de espacio por encima de 4" }],
  [["muro de fuego", "wall of fire"], { verbal: V, somatic: S, material: "un trozo de fósforo", duration: "Hasta 1 minuto", concentration: true, damageType: "fuego", save: "dex", higherLevels: "+1d8 por cada nivel de espacio por encima de 4" }],
  [["destierro", "banishment"], { verbal: V, somatic: S, material: "un objeto repugnante para el objetivo", duration: "Hasta 1 minuto", concentration: true, save: "cha" }],
  [["polimorfar", "polimorfia", "polymorph"], { verbal: V, somatic: S, material: "un capullo de oruga", duration: "Hasta 1 hora", concentration: true, save: "wis" }],
  [["cono de frio", "cone of cold"], { verbal: V, somatic: S, material: "un pequeño cono de cristal o vidrio", duration: "Instantáneo", concentration: false, damageType: "frío", save: "con", higherLevels: "+1d8 por cada nivel de espacio por encima de 5" }],
  [["nube aniquiladora", "nube letal", "cloudkill"], { verbal: V, somatic: S, duration: "Hasta 10 minutos", concentration: true, damageType: "veneno", save: "con", higherLevels: "+1d8 por cada nivel de espacio por encima de 5" }],
  [["golpe flamigero", "columna de llamas", "flame strike"], { verbal: V, somatic: S, material: "una pizca de azufre", duration: "Instantáneo", concentration: false, damageType: "fuego y radiante", save: "dex", higherLevels: "+1d6 fuego o radiante por cada nivel por encima de 5" }],
];

const normalise = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z' ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const INDEX = new Map<string, Ref>();
for (const [names, ref] of TABLE) for (const n of names) INDEX.set(normalise(n), ref);

const DAMAGE_TYPES: Array<[RegExp, string]> = [
  [/fuego|flam|ardient|igne/, "fuego"],
  [/fr[ií]o|hielo|escarcha|helad/, "frío"],
  [/rel[aá]mpago|el[eé]ctric|rayo/, "relámpago"],
  [/trueno|atronador|s[oó]nic/, "trueno"],
  [/[aá]cid/, "ácido"],
  [/venen|t[oó]xic/, "veneno"],
  [/necr[oó]tic/, "necrótico"],
  [/radiant/, "radiante"],
  [/ps[ií]quic/, "psíquico"],
  [/fuerza/, "fuerza"],
];

const SAVE_WORDS: Array<[RegExp, AbilityKey]> = [
  [/salvaci[oó]n de destreza|tirada de destreza|\bdes(?:treza)?\b.*salvaci/, "dex"],
  [/salvaci[oó]n de constituci[oó]n|\bcon\b.*salvaci/, "con"],
  [/salvaci[oó]n de sabidur[ií]a/, "wis"],
  [/salvaci[oó]n de fuerza/, "str"],
  [/salvaci[oó]n de carisma/, "cha"],
  [/salvaci[oó]n de inteligencia/, "int"],
];

/** Full rules data for a spell: the SRD entry when known, otherwise read from its own text. */
export function getSpellReference(spell: Spell): SpellReference {
  const key = normalise(spell.name);
  const known = INDEX.get(key) ?? [...INDEX.entries()].find(([k]) => key.startsWith(`${k} `) || key === k)?.[1];
  if (known) return known;

  const text = `${spell.name} ${spell.description}`.toLowerCase();
  const material = text.match(/\(m[^)]*?:\s*([^)]+)\)/)?.[1] || (/componente material|\bm:/.test(text) ? "ver descripción" : undefined);
  return {
    verbal: !/\bsin componente verbal\b|\bsolo s[oó]matic/.test(text),
    somatic: !/\bsolo verbal\b/.test(text),
    material,
    duration:
      text.match(/duraci[oó]n:?\s*([^.;,]+)/)?.[1]?.trim() ||
      (/concentraci[oó]n/.test(text) ? "Concentración" : "Instantáneo"),
    concentration: /concentraci[oó]n/.test(text),
    damageType: spell.damageDice ? DAMAGE_TYPES.find(([re]) => re.test(text))?.[1] : undefined,
    save: SAVE_WORDS.find(([re]) => re.test(text))?.[1],
    attack: /ataque de conjuro|ataque m[aá]gico a distancia/.test(text) ? "ranged" : /ataque de conjuro cuerpo a cuerpo/.test(text) ? "melee" : undefined,
  };
}

export const SCHOOL_LABELS: Record<string, string> = {
  abjuration: "Abjuración",
  conjuration: "Conjuración",
  divination: "Adivinación",
  enchantment: "Encantamiento",
  evocation: "Evocación",
  illusion: "Ilusión",
  necromancy: "Nigromancia",
  transmutation: "Transmutación",
};
