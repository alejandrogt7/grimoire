import {
  AbilityKey,
  CampaignTone,
  CharacterFeature,
  ConditionKey,
  InventoryItem,
  SkillKey,
  Spell,
  SpellSlotTracker,
} from "@/types/game";

export const ABILITY_LABELS: Record<AbilityKey, { short: string; name: string }> = {
  str: { short: "FUE", name: "Fuerza" },
  dex: { short: "DES", name: "Destreza" },
  con: { short: "CON", name: "Constitución" },
  int: { short: "INT", name: "Inteligencia" },
  wis: { short: "SAB", name: "Sabiduría" },
  cha: { short: "CAR", name: "Carisma" },
};

export const SKILLS: Record<SkillKey, { name: string; ability: AbilityKey }> = {
  athletics: { name: "Atletismo", ability: "str" },
  acrobatics: { name: "Acrobacias", ability: "dex" },
  sleight_of_hand: { name: "Juego de Manos", ability: "dex" },
  stealth: { name: "Sigilo", ability: "dex" },
  arcana: { name: "Conocimiento Arcano", ability: "int" },
  history: { name: "Historia", ability: "int" },
  investigation: { name: "Investigación", ability: "int" },
  nature: { name: "Naturaleza", ability: "int" },
  religion: { name: "Religión", ability: "int" },
  animal_handling: { name: "Trato con Animales", ability: "wis" },
  insight: { name: "Perspicacia", ability: "wis" },
  medicine: { name: "Medicina", ability: "wis" },
  perception: { name: "Percepción", ability: "wis" },
  survival: { name: "Supervivencia", ability: "wis" },
  deception: { name: "Engaño", ability: "cha" },
  intimidation: { name: "Intimidación", ability: "cha" },
  performance: { name: "Interpretación", ability: "cha" },
  persuasion: { name: "Persuasión", ability: "cha" },
};

export const CONDITIONS: Record<ConditionKey, { name: string; hint: string }> = {
  blinded: { name: "Cegado", hint: "Desventaja al atacar; ataques contra ti tienen ventaja." },
  charmed: { name: "Hechizado", hint: "No puedes atacar al encantador; tiene ventaja social." },
  deafened: { name: "Ensordecido", hint: "Fallas pruebas basadas en el oído." },
  frightened: { name: "Asustado", hint: "Desventaja en pruebas y ataques mientras ves la fuente." },
  grappled: { name: "Agarrado", hint: "Tu velocidad pasa a 0 y no puedes cambiar de zona." },
  incapacitated: { name: "Incapacitado", hint: "No puedes realizar acciones ni reacciones." },
  invisible: { name: "Invisible", hint: "Ventaja al atacar; ataques contra ti tienen desventaja." },
  paralyzed: { name: "Paralizado", hint: "Incapacitado; golpes cuerpo a cuerpo son críticos." },
  petrified: { name: "Petrificado", hint: "Convertido en piedra; resistencia a todo el daño." },
  poisoned: { name: "Envenenado", hint: "Desventaja en tiradas de ataque y pruebas de característica." },
  prone: { name: "Derribado", hint: "Ataques cuerpo a cuerpo contra ti tienen ventaja; a distancia desventaja." },
  restrained: { name: "Apresado", hint: "Velocidad 0; desventaja al atacar y en salvaciones de DES." },
  stunned: { name: "Aturdido", hint: "Incapacitado; fallas salvaciones de FUE y DES." },
  unconscious: { name: "Inconsciente", hint: "Derribado e incapacitado; tiradas de salvación contra muerte." },
  bleeding: { name: "Sangrando", hint: "Pierdes 1d4 PG al inicio de cada turno hasta ser curado." },
};

export interface RaceTemplate {
  id: string;
  name: string;
  description: string;
  speed: number;
  bonuses: Partial<Record<AbilityKey, number>>;
  features: CharacterFeature[];
}

export const RACES: RaceTemplate[] = [
  {
    id: "human",
    name: "Humano",
    description: "Versátiles, ambiciosos y adaptables a cualquier destino.",
    speed: 30,
    bonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
    features: [{ name: "Determinación Humana", description: "+1 a todos los atributos y facilidad para aprender cualquier oficio." }],
  },
  {
    id: "elf_drow",
    name: "Elfo Oscuro (Drow)",
    description: "Nacidos de la Infraoscuridad, letales en las sombras y maestros de la intriga.",
    speed: 30,
    bonuses: { dex: 2, cha: 1 },
    features: [
      { name: "Visión en la Oscuridad Superior", description: "Ves en oscuridad total hasta 36 metros." },
      { name: "Linaje Feérico", description: "Ventaja en salvaciones contra ser hechizado; inmune al sueño mágico." },
    ],
  },
  {
    id: "elf_high",
    name: "Alto Elfo",
    description: "Longevos herederos de tradiciones arcanas y elegancia marcial.",
    speed: 30,
    bonuses: { dex: 2, int: 1 },
    features: [
      { name: "Sentidos Agudos", description: "Competencia natural en Percepción y visión en la oscuridad." },
      { name: "Linaje Feérico", description: "Ventaja contra encantamientos y trance meditativo de 4 horas." },
    ],
  },
  {
    id: "dwarf",
    name: "Enano de la Montaña",
    description: "Forjados en piedra y acero, resistentes al veneno y a la adversidad.",
    speed: 25,
    bonuses: { con: 2, str: 2 },
    features: [
      { name: "Resistencia Enana", description: "Ventaja en salvaciones contra veneno y resistencia al daño por veneno." },
      { name: "Visión en la Oscuridad", description: "Ves en la penumbra y oscuridad hasta 18 metros." },
    ],
  },
  {
    id: "tiefling",
    name: "Tiefling",
    description: "Marcados por sangre infernal, temidos por los supersticiosos y temibles en la magia.",
    speed: 30,
    bonuses: { cha: 2, int: 1 },
    features: [
      { name: "Resistencia Infernal", description: "Resistencia al daño por fuego." },
      { name: "Legado Infernal", description: "Afinidad innata con la taumaturgia y las llamas oscuras." },
    ],
  },
  {
    id: "half_orc",
    name: "Semiorco",
    description: "Fuerza bruta indomable y ferocidad capaz de desafiar a la muerte.",
    speed: 30,
    bonuses: { str: 2, con: 1 },
    features: [
      { name: "Resistencia Implacable", description: "Una vez por descanso largo, si caes a 0 PG te quedas en 1 PG." },
      { name: "Ataques Salvajes", description: "En un golpe crítico cuerpo a cuerpo, tira un dado extra de daño." },
    ],
  },
  {
    id: "halfling",
    name: "Mediano",
    description: "Ágiles, discretos y bendecidos con una suerte insultante.",
    speed: 25,
    bonuses: { dex: 2, cha: 1 },
    features: [
      { name: "Afortunado", description: "Cuando sacas un 1 natural en un d20, puedes volver a tirar el dado." },
      { name: "Valiente", description: "Ventaja en salvaciones contra quedar asustado." },
    ],
  },
  {
    id: "dragonborn",
    name: "Dracónido",
    description: "Orgullosos guerreros de escamas metálicas o cromáticas con aliento elemental.",
    speed: 30,
    bonuses: { str: 2, cha: 1 },
    features: [
      { name: "Arma de Aliento", description: "Una vez por descanso corto, exhalas fuego destructivo (2d6 daño, salvación DES)." },
    ],
  },
];

export interface ClassTemplate {
  id: string;
  name: string;
  description: string;
  hitDie: number;
  primaryAbility: AbilityKey;
  savingThrows: AbilityKey[];
  recommendedSkills: SkillKey[];
  spellcastingAbility?: AbilityKey;
  startingSlots: SpellSlotTracker;
  startingSpells: Omit<Spell, "id">[];
  startingEquipment: Omit<InventoryItem, "id">[];
  features: CharacterFeature[];
  defaultArray: Record<AbilityKey, number>;
}

export const CLASSES: ClassTemplate[] = [
  {
    id: "fighter",
    name: "Guerrero",
    description: "Maestro del acero, la táctica y la resistencia en primera línea.",
    hitDie: 10,
    primaryAbility: "str",
    savingThrows: ["str", "con"],
    recommendedSkills: ["athletics", "intimidation", "perception"],
    startingSlots: {},
    startingSpells: [],
    startingEquipment: [
      {
        name: "Espada Larga",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Acero bien equilibrado, versátil a una o dos manos.",
        damageDice: "1d8",
        damageType: "cortante",
        attackAbility: "str",
      },
      {
        name: "Cota de Malla",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "Armadura pesada de anillas entrelazadas (CA base 16).",
        acBase: 16,
        maxDexBonus: 0,
      },
      {
        name: "Escudo de Acero",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "+2 a la Clase de Armadura.",
        acBonus: 2,
      },
      {
        name: "Poción de Curación",
        type: "consumable",
        quantity: 2,
        equipped: false,
        description: "Restaura 2d4+2 PG al beberla.",
        effect: "heal:2d4+2",
      },
    ],
    features: [
      { name: "Tomar Aliento", description: "Acción adicional (1/descanso corto): recuperas 1d10 + nivel PG." },
      { name: "Estilo de Combate: Duelo", description: "+2 al daño con arma cuerpo a cuerpo a una mano." },
    ],
    defaultArray: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
  },
  {
    id: "rogue",
    name: "Pícaro",
    description: "Asesino, ladrón o espía letal cuando ataca desde las sombras.",
    hitDie: 8,
    primaryAbility: "dex",
    savingThrows: ["dex", "int"],
    recommendedSkills: ["stealth", "sleight_of_hand", "deception", "perception", "acrobatics"],
    startingSlots: {},
    startingSpells: [],
    startingEquipment: [
      {
        name: "Estoque Afilado",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Arma sutil perfecta para estocadas precisas.",
        damageDice: "1d8",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Daga Envenenable",
        type: "weapon",
        quantity: 2,
        equipped: true,
        description: "Ligera y ocultable, arrojadiza.",
        damageDice: "1d4",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Armadura de Cuero Tachonado",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "Silenciosa y flexible (CA 12 + DES).",
        acBase: 12,
        maxDexBonus: null,
      },
      {
        name: "Herramientas de Ladrón",
        type: "misc",
        quantity: 1,
        equipped: false,
        description: "Ganzúas, lima pequeña y espejo para cerraduras y trampas.",
      },
      {
        name: "Poción de Curación",
        type: "consumable",
        quantity: 1,
        equipped: false,
        description: "Restaura 2d4+2 PG al beberla.",
        effect: "heal:2d4+2",
      },
    ],
    features: [
      { name: "Ataque Furtivo (+1d6)", description: "Añades +1d6 de daño extra cuando atacas con ventaja o un aliado distrae al enemigo." },
      { name: "Jerga de Ladrones", description: "Reconoces señales secretas del submundo y escondrijos." },
    ],
    defaultArray: { str: 8, dex: 15, con: 13, int: 12, wis: 10, cha: 14 },
  },
  {
    id: "wizard",
    name: "Mago",
    description: "Erudito de lo arcano capaz de doblar la realidad, el fuego o la muerte.",
    hitDie: 6,
    primaryAbility: "int",
    savingThrows: ["int", "wis"],
    recommendedSkills: ["arcana", "investigation", "history"],
    spellcastingAbility: "int",
    startingSlots: { "1": { max: 2, current: 2 } },
    startingSpells: [
      {
        name: "Descarga de Fuego",
        level: 0,
        school: "Evocación",
        description: "Lanzas una mota de fuego ardiente a distancia.",
        damageDice: "1d10",
        castingTime: "1 acción",
        range: "Lejano",
      },
      {
        name: "Mano de Mago",
        level: 0,
        school: "Conjuración",
        description: "Invocas una mano espectral para manipular objetos a distancia.",
        castingTime: "1 acción",
        range: "Cercano",
      },
      {
        name: "Proyectil Mágico",
        level: 1,
        school: "Evocación",
        description: "Tres dardos de energía infalibles impactan automáticamente (3d4+3 fuerza).",
        damageDice: "3d4+3",
        castingTime: "1 acción",
        range: "Lejano",
      },
      {
        name: "Escudo Arcano",
        level: 1,
        school: "Abjuración",
        description: "Reacción: +5 a tu CA hasta tu siguiente turno.",
        castingTime: "1 reacción",
        range: "Personal",
      },
      {
        name: "Hechizar Persona",
        level: 1,
        school: "Encantamiento",
        description: "Un humanoide debe superar salvación de SAB o considerarte un aliado cercano.",
        castingTime: "1 acción",
        range: "Cercano",
      },
    ],
    startingEquipment: [
      {
        name: "Bastón Arcano",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Foco arcano tallado con runas.",
        damageDice: "1d6",
        damageType: "contundente",
        attackAbility: "str",
      },
      {
        name: "Libro de Conjuros",
        type: "misc",
        quantity: 1,
        equipped: true,
        description: "Grimorio encuadernado en cuero negro con tus fórmulas arcanas.",
      },
      {
        name: "Poción de Curación",
        type: "consumable",
        quantity: 2,
        equipped: false,
        description: "Restaura 2d4+2 PG al beberla.",
        effect: "heal:2d4+2",
      },
    ],
    features: [
      { name: "Recuperación Arcana", description: "Una vez al día en descanso corto, recuperas un espacio de conjuro de nivel 1." },
    ],
    defaultArray: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
  },
  {
    id: "warlock",
    name: "Brujo",
    description: "Pactado con un patrón infernal, feérico o abisal a cambio de poder prohibido.",
    hitDie: 8,
    primaryAbility: "cha",
    savingThrows: ["wis", "cha"],
    recommendedSkills: ["deception", "intimidation", "arcana"],
    spellcastingAbility: "cha",
    startingSlots: { "1": { max: 2, current: 2 } },
    startingSpells: [
      {
        name: "Descarga Sobrenatural",
        level: 0,
        school: "Evocación",
        description: "Un rayo crepitante de energía oscura impacta al objetivo.",
        damageDice: "1d10",
        castingTime: "1 acción",
        range: "Lejano",
      },
      {
        name: "Maleficio (Hex)",
        level: 1,
        school: "Encantamiento",
        description: "Maldices a un enemigo: +1d6 necrótico a tus impactos y desventaja en una característica.",
        damageDice: "1d6",
        castingTime: "1 acción adicional",
        range: "Lejano",
      },
      {
        name: "Reprensión Infernal",
        level: 1,
        school: "Evocación",
        description: "Reacción al recibir daño: envuelves al atacante en llamas (2d10 fuego).",
        damageDice: "2d10",
        castingTime: "1 reacción",
        range: "Cercano",
      },
    ],
    startingEquipment: [
      {
        name: "Daga Ritual",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Hoja curva grabada con el sello de tu patrón.",
        damageDice: "1d4",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Armadura de Cuero",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "Cuero oscuro endurecido (CA 11 + DES).",
        acBase: 11,
        maxDexBonus: null,
      },
      {
        name: "Poción de Curación",
        type: "consumable",
        quantity: 1,
        equipped: false,
        description: "Restaura 2d4+2 PG al beberla.",
        effect: "heal:2d4+2",
      },
    ],
    features: [
      { name: "Magia de Pacto", description: "Recuperas todos tus espacios de conjuro incluso en descansos cortos." },
      { name: "Bendición del Oscuro", description: "Al reducir un enemigo a 0 PG, ganas PG temporales igual a tu mod. CAR + nivel." },
    ],
    defaultArray: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 },
  },
  {
    id: "barbarian",
    name: "Bárbaro",
    description: "Furia desatada capaz de resistir golpes mortales y partir enemigos en dos.",
    hitDie: 12,
    primaryAbility: "str",
    savingThrows: ["str", "con"],
    recommendedSkills: ["athletics", "intimidation", "survival"],
    startingSlots: {},
    startingSpells: [],
    startingEquipment: [
      {
        name: "Gran Hacha",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Hoja pesada de doble filo diseñada para decapitar.",
        damageDice: "1d12",
        damageType: "cortante",
        attackAbility: "str",
      },
      {
        name: "Hachas de Mano",
        type: "weapon",
        quantity: 2,
        equipped: false,
        description: "Útiles en combate cerrado o arrojadas a distancia cercana.",
        damageDice: "1d6",
        damageType: "cortante",
        attackAbility: "str",
      },
      {
        name: "Poción de Curación",
        type: "consumable",
        quantity: 2,
        equipped: false,
        description: "Restaura 2d4+2 PG.",
        effect: "heal:2d4+2",
      },
    ],
    features: [
      { name: "Furia (2/descanso largo)", description: "Ventaja en FUE, +2 al daño cuerpo a cuerpo y resistencia a daño físico." },
      { name: "Defensa sin Armadura", description: "Sin armadura, tu CA es 10 + mod. DES + mod. CON." },
    ],
    defaultArray: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
  },
  {
    id: "paladin",
    name: "Paladín",
    description: "Caballero de juramento inquebrantable — ya sea de luz sagrada o de venganza implacable.",
    hitDie: 10,
    primaryAbility: "str",
    savingThrows: ["wis", "cha"],
    recommendedSkills: ["intimidation", "persuasion", "athletics"],
    spellcastingAbility: "cha",
    startingSlots: { "1": { max: 2, current: 2 } },
    startingSpells: [
      {
        name: "Castigo Abrasador",
        level: 1,
        school: "Evocación",
        description: "Tu siguiente golpe arma arde con +1d6 fuego y puede incendiar al blanco.",
        damageDice: "1d6",
        castingTime: "1 acción adicional",
        range: "Personal",
      },
      {
        name: "Curar Heridas",
        level: 1,
        school: "Evocación",
        description: "Curas 1d8 + mod. CAR PG al tacto.",
        damageDice: "1d8",
        castingTime: "1 acción",
        range: "Cuerpo a cuerpo",
      },
    ],
    startingEquipment: [
      {
        name: "Mandoble",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Espada enorme a dos manos de golpe devastador.",
        damageDice: "2d6",
        damageType: "cortante",
        attackAbility: "str",
      },
      {
        name: "Cota de Malla",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "Armadura pesada completa (CA 16).",
        acBase: 16,
        maxDexBonus: 0,
      },
      {
        name: "Símbolo del Juramento",
        type: "misc",
        quantity: 1,
        equipped: true,
        description: "Medallón consagrado a tu causa.",
      },
    ],
    features: [
      { name: "Imposición de Manos", description: "Reserva de curación de 5 × nivel PG por descanso largo." },
      { name: "Sentido Divino", description: "Detectas celestiales, infernales y muertos vivientes cercanos." },
    ],
    defaultArray: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 },
  },
  {
    id: "cleric",
    name: "Clérigo",
    description: "Conducto de un dios benigno o cruel, entre milagros sanadores y cólera divina.",
    hitDie: 8,
    primaryAbility: "wis",
    savingThrows: ["wis", "cha"],
    recommendedSkills: ["insight", "religion", "medicine"],
    spellcastingAbility: "wis",
    startingSlots: { "1": { max: 2, current: 2 } },
    startingSpells: [
      {
        name: "Llama Sagrada",
        level: 0,
        school: "Evocación",
        description: "Fuego radiante desciende sobre un objetivo (1d8 radiante, salvación DES).",
        damageDice: "1d8",
        castingTime: "1 acción",
        range: "Lejano",
      },
      {
        name: "Infligir Heridas",
        level: 1,
        school: "Nigromancia",
        description: "Ataque de toque necrótico devastador (3d10 daño necrótico).",
        damageDice: "3d10",
        castingTime: "1 acción",
        range: "Cuerpo a cuerpo",
      },
      {
        name: "Palabra de Curación",
        level: 1,
        school: "Evocación",
        description: "Acción adicional: curas 1d4 + mod. SAB PG a distancia.",
        damageDice: "1d4",
        castingTime: "1 acción adicional",
        range: "Cercano",
      },
    ],
    startingEquipment: [
      {
        name: "Maza de Guerra",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Cabeza de hierro con puntas romas.",
        damageDice: "1d6",
        damageType: "contundente",
        attackAbility: "str",
      },
      {
        name: "Cota de Escamas",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "Armadura media (CA 14 + DES máx. 2).",
        acBase: 14,
        maxDexBonus: 2,
      },
      {
        name: "Escudo",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "+2 a la CA.",
        acBonus: 2,
      },
    ],
    features: [
      { name: "Favor Divino", description: "Canalizas el poder de tu deidad para sanar o castigar." },
    ],
    defaultArray: { str: 14, dex: 10, con: 13, int: 8, wis: 15, cha: 12 },
  },
  {
    id: "ranger",
    name: "Explorador",
    description: "Cazador de monstruos y rastreador infalible en tierras salvajes.",
    hitDie: 10,
    primaryAbility: "dex",
    savingThrows: ["str", "dex"],
    recommendedSkills: ["survival", "perception", "stealth", "nature"],
    spellcastingAbility: "wis",
    startingSlots: { "1": { max: 1, current: 1 } },
    startingSpells: [
      {
        name: "Marca del Cazador",
        level: 1,
        school: "Adivinación",
        description: "+1d6 extra de daño en cada impacto al objetivo marcado y ventaja al rastrearlo.",
        damageDice: "1d6",
        castingTime: "1 acción adicional",
        range: "Lejano",
      },
    ],
    startingEquipment: [
      {
        name: "Arco Largo",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Alcance letal con carcaj de 20 flechas.",
        damageDice: "1d8",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Espada Corta",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Hoja rápida para distancias cortas.",
        damageDice: "1d6",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Armadura de Cuero Tachonado",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "CA 12 + DES.",
        acBase: 12,
        maxDexBonus: null,
      },
    ],
    features: [
      { name: "Cazador Nato", description: "Ventaja al rastrear presas y detectar emboscadas en terreno salvaje." },
    ],
    defaultArray: { str: 12, dex: 15, con: 13, int: 8, wis: 14, cha: 10 },
  },
  {
    id: "bard",
    name: "Bardo",
    description: "Encantador, manipulador y cronista capaz de dominar cortes o destruir mentes con palabras.",
    hitDie: 8,
    primaryAbility: "cha",
    savingThrows: ["dex", "cha"],
    recommendedSkills: ["persuasion", "deception", "performance", "insight"],
    spellcastingAbility: "cha",
    startingSlots: { "1": { max: 2, current: 2 } },
    startingSpells: [
      {
        name: "Burla Dañina",
        level: 0,
        school: "Encantamiento",
        description: "Insulto psíquico: 1d4 psíquico y desventaja al próximo ataque del enemigo.",
        damageDice: "1d4",
        castingTime: "1 acción",
        range: "Cercano",
      },
      {
        name: "Susurros Disonantes",
        level: 1,
        school: "Encantamiento",
        description: "Melodía terrorífica: 3d6 psíquico y obliga a huir si falla salvación de SAB.",
        damageDice: "3d6",
        castingTime: "1 acción",
        range: "Cercano",
      },
      {
        name: "Palabra de Curación",
        level: 1,
        school: "Evocación",
        description: "Curas 1d4 + mod. CAR PG como acción adicional.",
        damageDice: "1d4",
        castingTime: "1 acción adicional",
        range: "Cercano",
      },
    ],
    startingEquipment: [
      {
        name: "Estoque",
        type: "weapon",
        quantity: 1,
        equipped: true,
        description: "Elegante y mortal.",
        damageDice: "1d8",
        damageType: "perforante",
        attackAbility: "dex",
      },
      {
        name: "Armadura de Cuero",
        type: "armor",
        quantity: 1,
        equipped: true,
        description: "CA 11 + DES.",
        acBase: 11,
        maxDexBonus: null,
      },
      {
        name: "Laúd de Ébano",
        type: "misc",
        quantity: 1,
        equipped: true,
        description: "Instrumento musical y foco arcano.",
      },
    ],
    features: [
      { name: "Inspiración Bárdica (1d6)", description: "Concedes 1d6 extra a un aliado (o a tu moral narrativa) en pruebas críticas." },
    ],
    defaultArray: { str: 8, dex: 14, con: 12, int: 10, wis: 13, cha: 15 },
  },
];

export interface BackgroundTemplate {
  id: string;
  name: string;
  description: string;
  skills: SkillKey[];
  gold: number;
}

export const BACKGROUNDS: BackgroundTemplate[] = [
  { id: "mercenary", name: "Mercenario", description: "Has vendido tu acero al mejor postor en guerras sucias.", skills: ["athletics", "intimidation"], gold: 25 },
  { id: "criminal", name: "Criminal", description: "Conoces contrabandistas, asesinos a sueldo y cárceles por dentro.", skills: ["deception", "stealth"], gold: 20 },
  { id: "noble", name: "Noble Caído", description: "Sangre azul, modales impecables y cuentas pendientes con rivales.", skills: ["history", "persuasion"], gold: 40 },
  { id: "sage", name: "Erudito Prohibido", description: "Has leído tomos que las órdenes religiosas prefieren quemados.", skills: ["arcana", "investigation"], gold: 15 },
  { id: "outlander", name: "Errante", description: "Sobrevives lejos de murallas, donde solo manda la ley del más fuerte.", skills: ["survival", "perception"], gold: 15 },
  { id: "acolyte", name: "Aposta / Acólito", description: "Criado entre altares, secretos eclesiásticos o cultos ocultos.", skills: ["religion", "insight"], gold: 20 },
];

export interface SettingPreset {
  id: string;
  name: string;
  tone: CampaignTone;
  startingLocation: string;
  summary: string;
  openingHook: string;
}

export const SETTING_PRESETS: SettingPreset[] = [
  {
    id: "shattered_marches",
    name: "Las Marcas de Ceniza (Grimdark)",
    tone: "grimdark",
    startingLocation: "Posada del Cuervo Ahorcado, Villa Ceniza",
    summary:
      "Un reino moribundo tras una guerra civil de diez años. La inquisición quema herejes, señores de la guerra cobran tributos en sangre y antiguas ruinas bajo el barro despiertan hambre olvidada.",
    openingHook:
      "Lluvia helada golpea las contraventanas de la Posada del Cuervo Ahorcado. Llevas tres monedas menos de lo que cuesta una habitación, un cadáver acaba de aparecer en el pozo del pueblo y un capitán mercenario tuerto busca a alguien sin escrúpulos para un trabajo esta misma noche.",
  },
  {
    id: "blood_throne",
    name: "Trono de Sangre (Campaña de Villano / Conquista)",
    tone: "villain_conquest",
    startingLocation: "Fuerte Ruina, frontera de los Ducados Libres",
    summary:
      "Los reinos vecinos son débiles, hipócritas y están divididos. Cultos prohibidos, bandas de saqueadores y artefactos malditos esperan a alguien con suficiente ambición y crueldad para someter la región entera.",
    openingHook:
      "Acabas de escapar de tu propia ejecución tras un motín sangriento. Tienes una banda de tres supervivientes hambrientos mirando tus manos, un pueblo indefenso en el valle inferior y el rumor de una cripta nigromántica a dos leguas.",
  },
  {
    id: "sword_coast",
    name: "Costa de las Tormentas (Fantasía Clásica)",
    tone: "classic_fantasy",
    startingLocation: "Taberna del Dragón Bronceado, Puerto Alba",
    summary:
      "Ciudades portuarias bulliciosas, gremios de aventureros, mazmorras repletas de reliquias y dragones antiguos moviendo sus peones desde las montañas.",
    openingHook:
      "El tablón de contratos de Puerto Alba hierve de rumores: las caravanas desaparecen en el Bosque Espina y un mercader enano ofrece 200 monedas de oro a quien recupere un cofre sellado de la Torre Hundida.",
  },
  {
    id: "veil_city",
    name: "Valdoria, Ciudad de las Máscaras (Intriga Urbana)",
    tone: "political_intrigue",
    startingLocation: "Barrio de los Canales, Valdoria",
    summary:
      "Una metrópoli gótica gobernada por siete casas nobles, sindicatos del crimen y magos de sangre. Las puñaladas aquí se dan con veneno, chantaje y contratos.",
    openingHook:
      "Una nota lacrada con cera negra apareció bajo tu puerta junto a una llave de latón. Alguien sabe tu verdadero nombre y te cita a medianoche en el puente de los usureros.",
  },
];

export const ALIGNMENTS = [
  "Legal Bueno",
  "Neutral Bueno",
  "Caótico Bueno",
  "Legal Neutral",
  "Neutral Auténtico",
  "Caótico Neutral",
  "Legal Malvado",
  "Neutral Malvado",
  "Caótico Malvado",
];
