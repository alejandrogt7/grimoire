import { Character, Companion, NpcRecord } from "@/types/game";

/**
 * Who a portrait shows, taken from the sheet (hero) or the record (other people), and the prompts made from it:
 * a detailed Spanish one to paste in the Gemini app, and English ones for the painters the app calls itself.
 * Only looks and role go in: never a secret, an agenda or the chronicle.
 */

export interface PortraitSubject {
  /** Left out for people whose name the hero does not know yet. */
  name?: string;
  gender?: "female" | "male" | "neutral";
  race?: string;
  /** Class for the hero, trade or title for everyone else ("tabernero", "capitana de la guardia"). */
  role: string;
  appearance?: string;
  gear?: string[];
  /** A hint of who they are, for the expression ("noble caída que busca justicia"). */
  mood?: string;
}

function clip(text: string | undefined, max: number): string {
  const t = (text || "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
}

export function heroSubject(character: Character): PortraitSubject {
  return {
    name: character.name,
    gender: character.gender,
    race: character.race,
    role: character.className,
    appearance: character.appearance,
    gear: (character.inventory || []).filter((i) => i.equipped).map((i) => i.name).slice(0, 4),
    mood: [character.background, character.alignment].filter(Boolean).join(", "),
  };
}

/** Man or woman, read from how the story describes them ("un hombre robusto", "la tabernera"). */
export function guessGender(...texts: Array<string | undefined>): PortraitSubject["gender"] {
  const t = texts.filter(Boolean).join(" ").toLowerCase();
  const female = (t.match(/(?<![\p{L}])(mujer|anciana|muchacha|chica|joven dama|dama|señora|ella|tabernera|posadera|sacerdotisa|capitana|guerrera|hechicera|bruja|reina|princesa|madre|hermana|viuda|niña)(?![\p{L}])/gu) || []).length;
  const male = (t.match(/(?<![\p{L}])(hombre|anciano|muchacho|chico|caballero|señor|él|tabernero|posadero|sacerdote|capitán|guerrero|hechicero|brujo|rey|príncipe|padre|hermano|viudo|niño)(?![\p{L}])/gu) || []).length;
  if (female > male) return "female";
  if (male > female) return "male";
  return undefined;
}

export function npcSubject(npc: NpcRecord, opts: { nameKnown: boolean; label?: string }): PortraitSubject {
  return {
    name: opts.nameKnown ? npc.name : undefined,
    gender: guessGender(npc.title, npc.statblock?.appearance, npc.description, opts.label),
    role: npc.title || npc.statblock?.role || opts.label || "habitante del lugar",
    appearance: [npc.statblock?.appearance, npc.description].filter(Boolean).join(". "),
    mood: npc.statblock?.personality,
  };
}

export function companionSubject(companion: Companion, record?: NpcRecord): PortraitSubject {
  return {
    name: companion.name,
    gender: guessGender(companion.role, record?.title, record?.statblock?.appearance, record?.description),
    role: companion.role || record?.title || "aventurero",
    appearance: [record?.statblock?.appearance, record?.description].filter(Boolean).join(". "),
    mood: companion.personality || record?.statblock?.personality,
  };
}

const GENDER_ES: Record<string, string> = { female: "mujer", male: "hombre", neutral: "persona de aspecto andrógino" };
const GENDER_EN: Record<string, string> = { female: "a woman", male: "a man", neutral: "an androgynous person" };

/** For the Gemini app: everything we know, in Spanish, ready to paste. */
export function geminiAppPrompt(s: PortraitSubject, setting = ""): string {
  const who = [s.name, [GENDER_ES[s.gender || ""], s.race, s.role].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [
    "Retrato de fantasía oscura al óleo, estilo ilustración de personaje de Dungeons & Dragons, formato vertical 3:4.",
    "",
    `${who}.`,
    s.appearance ? `Aspecto: ${clip(s.appearance, 700)}` : "",
    s.gear?.length ? `Lleva: ${s.gear.join(", ")}.` : "",
    s.mood ? `Carácter (que se note en la expresión): ${clip(s.mood, 200)}.` : "",
    setting ? `Mundo: ${clip(setting, 120)}.` : "",
    "",
    "Plano de busto, de tres cuartos, mirando ligeramente fuera de cuadro. Luz cálida lateral que recorta la silueta, el resto en penumbra. Paleta apagada de bronces, grises y tinta. Fondo oscuro y desenfocado.",
    "Pincelada pictórica visible, realista y sobria, sin estética anime. Una sola persona, con la cara bien visible. Sin texto, sin letras, sin marco.",
  ]
    .filter((l, i, all) => l !== "" || (i > 0 && all[i - 1] !== ""))
    .join("\n");
}

const CLASS_LOOK: Array<[RegExp, string]> = [
  [/palad/i, "paladin in polished plate armor with a holy symbol"],
  [/guerr|fighter/i, "fighter in battle-worn armor"],
  [/mago|wizard/i, "wizard in layered robes, arcane runes"],
  [/p[ií]car|rogue/i, "rogue in a dark hooded leather jerkin"],
  [/cl[eé]rig|cleric/i, "cleric in vestments over mail, holy symbol"],
  [/explor|ranger/i, "ranger in a weathered cloak, bow on the shoulder"],
  [/b[aá]rbar/i, "barbarian with furs and war paint"],
  [/bardo|bard/i, "bard in fine travel clothes, a lute strap"],
  [/druid/i, "druid with leaves and bone charms"],
  [/monje|monk/i, "monk in simple wrapped garments"],
  [/hechicer|sorcer/i, "sorcerer with faint glowing eyes"],
  [/brujo|warlock/i, "warlock in dark eldritch attire"],
  [/artific/i, "artificer with brass goggles and tools"],
  [/taberner|posader/i, "innkeeper in a stained apron"],
  [/guardia|soldad|capit/i, "city guard in a tabard and helmet"],
  [/mercader|comerciant/i, "merchant in fine but practical clothes"],
  [/sacerdot|clérig/i, "priest in temple robes"],
  [/marinero|capitán de barco/i, "sailor with weathered skin"],
  [/noble|lord|dama/i, "noble in rich embroidered clothes"],
];

const RACE_WORDS: Array<[RegExp, string]> = [
  [/semielf|half-elf/i, "half-elf"],
  [/semiorc|half-orc/i, "half-orc with tusks"],
  [/elf/i, "elf with pointed ears"],
  [/enan|dwarf/i, "dwarf"],
  [/median|halfling/i, "halfling"],
  [/gnom/i, "gnome"],
  [/tiefling/i, "tiefling with horns"],
  [/drac[oó]n|dragonborn/i, "dragonborn with draconic scales"],
  [/human/i, "human"],
];

function pick(list: Array<[RegExp, string]>, text: string): string | null {
  return list.find(([re]) => re.test(text))?.[1] || null;
}

/** Looks the free painter only follows in English: the usual Spanish traits, translated. */
const TRAITS: Array<[RegExp, string]> = [
  [/canos[oa]|pelo gris|cabello gris|pelo blanco|cabello blanco|encaneci/i, "grey hair"],
  [/calv[oa]/i, "bald"],
  [/barba/i, "beard"],
  [/bigote/i, "moustache"],
  [/pelirroj[oa]|pelo rojo|cabello rojo|cobriz/i, "red hair"],
  [/rubi[oa]|pelo dorado|cabello dorado/i, "blond hair"],
  [/castañ[oa]/i, "brown hair"],
  [/pelo negro|cabello negro|azabache|moren[oa]/i, "black hair"],
  [/trenza/i, "braided hair"],
  [/pelo corto|cabello corto|rapad/i, "short hair"],
  [/melena|pelo largo|cabello largo/i, "long hair"],
  [/anci[aá]n[oa]|viej[oa]|arrugas|entrad[oa] en años/i, "old, wrinkled"],
  [/joven|muchach/i, "young"],
  [/de mediana edad|cuarent|cincuent/i, "middle-aged"],
  [/robust[oa]|corpulent|fornid|gord|barrig/i, "stout, heavy-set"],
  [/delgad|enjut|flac/i, "thin"],
  [/musculos|fuerte|ancho de hombros|hombros anchos/i, "broad-shouldered, strong"],
  [/alt[oa]\b|imponente/i, "tall"],
  [/cicatriz/i, "a visible scar"],
  [/tuert|parche/i, "eyepatch"],
  [/tatuaj/i, "tattoos"],
  [/ojos? verdes/i, "green eyes"],
  [/ojos? azules/i, "blue eyes"],
  [/ojos? grises/i, "grey eyes"],
  [/ojos? (oscuros|negros|marrones)/i, "dark eyes"],
  [/delantal/i, "an apron"],
  [/capucha|encapuchad/i, "a hood"],
  [/túnica|hábito/i, "robes"],
  [/armadura|cota de malla/i, "armor"],
  [/manos callosas|curtid/i, "weathered skin"],
  [/pecas/i, "freckles"],
  [/elegante|ricas? ropas?|seda/i, "elegant rich clothes"],
  [/harapos|andrajos|raíd/i, "ragged clothes"],
];

export function traitsInEnglish(text = ""): string[] {
  return TRAITS.filter(([re]) => re.test(text)).map(([, en]) => en);
}

/** A few English words a painter understands: "a woman, human paladin in polished plate armor…". */
export function subjectInEnglish(s: PortraitSubject): string {
  const who = GENDER_EN[s.gender || ""] || "a person";
  const race = pick(RACE_WORDS, s.race || "") || "";
  const look = pick(CLASS_LOOK, s.role) || `${s.role} (written in Spanish)`;
  return `${who}, ${race ? `${race} ` : ""}${look}`;
}

/** For Gemini's image model, which reads long prompts and Spanish well. */
export function paintPrompt(s: PortraitSubject, setting = "", extra = ""): string {
  return [
    "Paint a single fantasy character portrait for a tabletop role-playing game.",
    `Subject: ${s.name ? `${s.name}, ` : ""}${subjectInEnglish(s)}.`,
    s.appearance ? `Appearance (follow it closely; written in Spanish): ${clip(s.appearance, 600)}` : "",
    traitsInEnglish(s.appearance).length ? `Key traits: ${traitsInEnglish(s.appearance).join(", ")}.` : "",
    s.gear?.length ? `Visible gear: ${s.gear.join(", ")}.` : "",
    s.mood ? `Character, to show in the expression (Spanish): ${clip(s.mood, 200)}` : "",
    setting ? `World: ${clip(setting, 120)}.` : "",
    extra ? `Player's request: ${clip(extra, 300)}` : "",
    "Style: painterly dark-fantasy oil painting, head and shoulders, three-quarter view, looking slightly past the viewer, dramatic warm rim light, muted bronze and ink palette, softly blurred dark background.",
    "Exactly one person, face fully visible and centred in the upper half. No text, no letters, no watermark, no frame, no border.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** For the free painter, which follows the first words most: style and subject first, short. */
export function shortPaintPrompt(s: PortraitSubject, extra = ""): string {
  return [
    `Dark fantasy oil painting, head and shoulders portrait of ${subjectInEnglish(s)}`,
    traitsInEnglish(s.appearance).join(", "),
    "D&D character art, three-quarter view, dramatic warm rim light, dark background, painterly brushwork",
    s.appearance ? `appearance: ${clip(s.appearance, 200)}` : "",
    s.gear?.length ? `gear: ${s.gear.slice(0, 3).join(", ")}` : "",
    extra ? clip(extra, 160) : "",
    "no text",
  ]
    .filter(Boolean)
    .join(". ");
}
