import { LocationRecord } from "@/types/game";

export interface FrCitySeed {
  name: string;
  region: string;
  dangerLevel: LocationRecord["dangerLevel"];
  populationSize: string;
  governor: string;
  economy: string;
  description: string;
  orderLevel: number;
  prosperity: number;
  guardAlert: number;
  factions: string[];
  rumors: string[];
  connectedTo: string[];
  shopItems: Array<{ name: string; priceGold: number; note?: string }>;
}

export interface FrFaction {
  name: string;
  alignment: string;
  symbol: string;
  goal: string;
  headquarters: string;
}

export interface FrDeity {
  name: string;
  title: string;
  alignment: string;
  domains: string;
  portfolio: string;
}

export const FORGOTTEN_REALMS_ERA =
  "1494 CV (Cómputo de los Valles) — Tras la Segunda Secesión y el regreso de Elturel del Averno.";

export const FORGOTTEN_REALMS_CALENDAR = [
  "Martillo (Invierno profundo)",
  "Alturiak (La Garra del Invierno)",
  "Ches (Garra de los Ocaso)",
  "Tarsakh (Garra de las Tormentas)",
  "Mirtul (El Deshielo)",
  "Kythorn (Tiempo de Flores)",
  "Flamerule (Estío)",
  "Eleasis (Sol Alto)",
  "Eleint (El Marchitar)",
  "Marpenoth (Caída de Hoja)",
  "Uktar (La Podredumbre)",
  "Nightal (El Descenso)",
];

export const FORGOTTEN_REALMS_FACTIONS: FrFaction[] = [
  {
    name: "Los Arpistas (Harpers)",
    alignment: "Caótico Bueno / Neutral Bueno",
    symbol: "Arpa plateada entre cuernos de luna creciente",
    goal: "Combatir la tiranía, preservar la historia y mantener el equilibrio entre civilización y naturaleza desde las sombras.",
    headquarters: "Red descentralizada (fuerte presencia en Aguas Profundas, Luna Plateada y Puerta de Baldur)",
  },
  {
    name: "Los Zhentarim (La Red Negra)",
    alignment: "Legal Malvado / Neutral",
    symbol: "Serpiente alada negra",
    goal: "Monopolizar el comercio, los contratos mercenarios y la información en toda la Costa de la Espada.",
    headquarters: "Alcázar Oscuro y células en Aguas Profundas, Puerta de Baldur y Noyvern",
  },
  {
    name: "La Alianza de los Lores",
    alignment: "Legal Neutral",
    symbol: "Corona dorada sobre espada",
    goal: "Coalición diplomática y militar de ciudades libres para proteger el comercio y frenar amenazas externas.",
    headquarters: "Aguas Profundas, Noyvern, Puerta de Baldur, Luna Plateada y Mirabar",
  },
  {
    name: "La Orden del Guantelete",
    alignment: "Legal Bueno",
    symbol: "Guantelete acorazado empuñando una espada",
    goal: "Aplastar el mal abiertamente antes de que eche raíces, con honor y fe en Tyr, Helm o Torm.",
    headquarters: "Elturel, Aguas Profundas y monasterios de la Costa de la Espada",
  },
  {
    name: "El Enclave Esmeralda",
    alignment: "Neutral",
    symbol: "Asta de ciervo entrelazada con hojas",
    goal: "Proteger el equilibrio natural frente a aberraciones, no-muertos y expansión descontrolada.",
    headquarters: "Bosque Alto y arboledas druídicas del Norte",
  },
  {
    name: "El Puño Llameante (Flaming Fist)",
    alignment: "Legal Neutral",
    symbol: "Puño en llamas sobre campo rojo",
    goal: "Compañía mercenaria que ejerce como ejército y policía de Puerta de Baldur.",
    headquarters: "Fuerte del Asiento del Sierpe (Wyrm's Rock), Puerta de Baldur",
  },
  {
    name: "El Gremio de Xanathar",
    alignment: "Caótico Malvado",
    symbol: "Círculo con diez radios (ojo contemplador)",
    goal: "Sindicato criminal subterráneo de Aguas Profundas dirigido en secreto por un Contemplador paranoico.",
    headquarters: "Puerto Calavera y cloacas bajo Aguas Profundas",
  },
  {
    name: "Los Magos Rojos de Thay",
    alignment: "Legal Malvado",
    symbol: "Cabeza rapada tatuada con runas arcanas",
    goal: "Expandir el dominio arcano y nigromántico del lich Szass Tam mediante enclaves comerciales y espionaje.",
    headquarters: "Thay (Meseta de Thay) y enclaves ocultos en la Costa de la Espada",
  },
  {
    name: "El Culto del Dragón",
    alignment: "Neutral Malvado",
    symbol: "Llamas rodeando garras dracónicas",
    goal: "Venerar a los dragones cromáticos y a Tiamat, buscando traer el reinado dracónico a Faerûn.",
    headquarters: "Células secretas y guaridas en las Montañas del Ocaso",
  },
];

export const FORGOTTEN_REALMS_DEITIES: FrDeity[] = [
  { name: "Mystra", title: "Señora de los Misterios", alignment: "NB", domains: "Arcano, Conocimiento", portfolio: "La Urdimbre, la magia y los conjuros" },
  { name: "Selûne", title: "Nuestra Señora de Plata", alignment: "CB", domains: "Conocimiento, Vida, Crepúsculo", portfolio: "La luna, las estrellas, navegantes y licántropos buenos" },
  { name: "Shar", title: "Señora de la Pérdida", alignment: "NM", domains: "Muerte, Engaño, Crepúsculo", portfolio: "Oscuridad, secretos, olvido y la Urdimbre Sombría" },
  { name: "Lathander", title: "El Señor del Alba", alignment: "NB", domains: "Vida, Luz", portfolio: "Amanecer, renovación, juventud y vitalidad" },
  { name: "Tyr", title: "El Dios Manco", alignment: "LB", domains: "Orden, Guerra", portfolio: "Justicia, ley y castigo recto" },
  { name: "Kelemvor", title: "Señor de los Muertos", alignment: "LN", domains: "Muerte, Tumba", portfolio: "Juicio justo de las almas; odia a los no-muertos" },
  { name: "Helm", title: "El Vigilante", alignment: "LN", domains: "Vida, Luz, Orden", portfolio: "Guardianes, vigilancia y protección inquebrantable" },
  { name: "Tymora", title: "Dama Fortuna", alignment: "CB", domains: "Engaño", portfolio: "Buena suerte, aventureros y audacia" },
  { name: "Bane", title: "La Mano Negra", alignment: "LM", domains: "Orden, Guerra", portfolio: "Tiranía, miedo y dominación" },
  { name: "Bhaal", title: "Señor del Asesinato", alignment: "NM", domains: "Muerte", portfolio: "Asesinato ritual y violencia sangrienta" },
  { name: "Myrkul", title: "Señor de los Huesos", alignment: "NM", domains: "Muerte", portfolio: "Nigromancia, decadencia y terror a la muerte" },
  { name: "Lolth", title: "Reina Araña", alignment: "CM", domains: "Engaño, Guerra", portfolio: "Arañas, caos, traición y la sociedad drow de Menzoberranzan" },
  { name: "Tiamat", title: "Reina de los Dragones Malvados", alignment: "LM", domains: "Engaño, Guerra", portfolio: "Dragones cromáticos, codicia y conquista" },
  { name: "Silvanus", title: "El Padre Roble", alignment: "N", domains: "Naturaleza", portfolio: "Naturaleza salvaje y equilibrio druídico" },
  { name: "Gond", title: "Señor de los Forjadores", alignment: "N", domains: "Forja, Conocimiento", portfolio: "Artesanía, inventos, pólvora de humo y herrería" },
  { name: "Oghma", title: "El Señor del Conocimiento", alignment: "N", domains: "Conocimiento", portfolio: "Libros, bardos, invención e historia" },
];

export const FORGOTTEN_REALMS_CITIES: FrCitySeed[] = [
  {
    name: "Puerta de Baldur (Baldur's Gate)",
    region: "Costa de la Espada",
    dangerLevel: "high",
    populationSize: "Metrópoli portuaria (~125.000 hab.)",
    governor: "Consejo de los Cuatro (Gran Duque Ulder Ravengard)",
    economy: "Comercio marítimo brutal, contrabando, banca patriar y contratos mercenarios del Puño Llameante.",
    description: "Ciudad brumosa dividida entre la opulenta Ciudad Alta de los patriars, la bulliciosa Ciudad Baja y la Ciudad Exterior sin ley. La sangre y el oro valen lo mismo tras el anochecer.",
    orderLevel: 50,
    prosperity: 78,
    guardAlert: 40,
    factions: ["El Puño Llameante", "El Gremio de Nine-Fingers", "Los Patriars", "Culto de los Tres Muertos"],
    rumors: [
      "Refugiados de Elturel saturan los arrabales mientras el Puño Llameante cobra sobornos en las puertas.",
      "El Gremio y los Zhentarim libran una guerra silenciosa en los muelles de la Ciudad Baja.",
    ],
    connectedTo: ["Candelero (Candlekeep)", "Elturel", "Aguas Profundas (Waterdeep)"],
    shopItems: [
      { name: "Poción de Curación", priceGold: 50, note: "Boticario de la Ciudad Baja" },
      { name: "Herramientas de Ladrón", priceGold: 25, note: "Mercado negro del Gremio" },
      { name: "Armadura de Cuero Tachonado", priceGold: 45, note: "Armería del Puño" },
      { name: "Estoque de Acero Balduriano", priceGold: 30, note: "Forja de calidad" },
      { name: "Pergamino de Escudo (Nv.1)", priceGold: 65, note: "Varios de Hechicería" },
    ],
  },
  {
    name: "Aguas Profundas (Waterdeep)",
    region: "Costa de la Espada",
    dangerLevel: "medium",
    populationSize: "Ciudad de los Esplendores (~130.000 hab.)",
    governor: "Lady Laeral Silverhand (Señora Abierta) y los Lores Enmascarados",
    economy: "Capital mercantil del Norte: gremios estrictos, magia legal regulada, astilleros y expediciones a Bajomontaña.",
    description: "Majestuosa metrópoli costera dominada por el Monte Aguas Profundas y sus ocho distritos. En la taberna El Portal Bostezante un pozo desciende directo a la legendaria mazmorra de Bajomontaña.",
    orderLevel: 82,
    prosperity: 92,
    guardAlert: 30,
    factions: ["La Alianza de los Lores", "Los Arpistas", "El Gremio de Xanathar", "Los Zhentarim", "Fuerza Gris"],
    rumors: [
      "Bandas con tatuajes de ojo y serpientes aladas se acuchillan cada noche en el Distrito de los Muelles.",
      "Durnan ofrece recompensa por recuperar un relicario perdido en el tercer nivel de Bajomontaña.",
    ],
    connectedTo: ["Noyvern (Neverwinter)", "Puerta de Baldur (Baldur's Gate)", "Luskan"],
    shopItems: [
      { name: "Poción de Curación Superior", priceGold: 150, note: "Gremio de Alquimistas" },
      { name: "Cota de Malla Reforzada", priceGold: 75, note: "Distrito de Comercio" },
      { name: "Grimorio en Blanco (Cuero)", priceGold: 50, note: "Orden de los Magos" },
      { name: "Ballesta Ligera + 20 Virotes", priceGold: 28, note: "Armería del Castillo" },
      { name: "Antídoto Certificado", priceGold: 50, note: "Boticario del Norte" },
    ],
  },
  {
    name: "Noyvern (Neverwinter)",
    region: "Costa de la Espada Norte",
    dangerLevel: "medium",
    populationSize: "Ciudad reconstruida (~25.000 hab.)",
    governor: "Lord Protector Dagult Neverember",
    economy: "Artesanía fina (lámparas y relojes), reconstrucción portuaria y rutas mineras hacia Phandalin y el Bosque de Noyvern.",
    description: "La Joya del Norte, calentada incluso en invierno por el río Noyvern. Sus murallas muestran cicatrices del cataclismo del Monte Hotenow y la tensión entre leales a Neverember y rebeldes.",
    orderLevel: 68,
    prosperity: 72,
    guardAlert: 25,
    factions: ["La Alianza de los Lores", "Guardia de Noyvern", "Hijos de Alagondar", "Los Zhentarim"],
    rumors: [
      "Expediciones hacia las minas de la Ola de Eco pagan bien a escoltas con acero firme.",
      "Agentes de Thay han sido vistos rondando las ruinas del Distrito del Abismo.",
    ],
    connectedTo: ["Aguas Profundas (Waterdeep)", "Luskan", "Diez Ciudades (Valle del Viento Helado)"],
    shopItems: [
      { name: "Poción de Curación", priceGold: 50, note: "Botica del Puente Alado" },
      { name: "Arco Largo de Tejo del Norte", priceGold: 55, note: "Arquería del Bosque" },
      { name: "Kit de Explorador", priceGold: 12, note: "Suministros de caravana" },
      { name: "Cota de Escamas", priceGold: 50, note: "Forja de los Enanos" },
    ],
  },
  {
    name: "Candelero (Candlekeep)",
    region: "Costa de la Espada Sur",
    dangerLevel: "low",
    populationSize: "Fortaleza-Biblioteca (~300 eruditos y monjes)",
    governor: "Guardián de los Tomos Janussi y los Grandes Lectores",
    economy: "Saber arcano e histórico incalculable; la entrada exige donar un libro o tomo que la biblioteca no posea.",
    description: "Ciudadela de torres sobre un acantilado marino que alberga la mayor colección de libros y profecías de Toril, protegida por guardianes mágicos contra incendios y robos.",
    orderLevel: 95,
    prosperity: 80,
    guardAlert: 20,
    factions: ["Los Avowed (Eruditos de Candelero)", "Los Arpistas", "Seguidores de Oghma"],
    rumors: [
      "Un tomo encadenado de las bóvedas inferiores ha comenzado a susurrar en abisal.",
      "Un archimago busca aventureros discretos para verificar una profecía de Alaundo.",
    ],
    connectedTo: ["Puerta de Baldur (Baldur's Gate)", "Athkatla (Amn)"],
    shopItems: [
      { name: "Pergamino de Detectar Magia", priceGold: 45, note: "Copistas de la Casa del Descanso" },
      { name: "Tinta Arcana y Pluma", priceGold: 20, note: "Bazar del Patio" },
      { name: "Poción de Curación", priceGold: 55, note: "Botica de los Avowed" },
    ],
  },
  {
    name: "Elturel",
    region: "Tierras del Corazón Occidental",
    dangerLevel: "medium",
    populationSize: "Ciudad sagrada (~22.000 hab.)",
    governor: "Consejo de Paladines y Caballeros Jinetes Infernales",
    economy: "Agricultura del río Chionthar, rutas fluviales y peregrinajes militares de la Orden del Guantelete.",
    description: "Ciudad sobre riscos marcada para siempre por haber sido arrastrada brevemente al Averno y devuelta a Toril. Sus habitantes alternan fanatismo protector con sospecha hacia cualquier tiefling o brujo.",
    orderLevel: 76,
    prosperity: 58,
    guardAlert: 45,
    factions: ["La Orden del Guantelete", "Jinetes Infernales (Hellriders)", "Iglesia de Torm y Lathander"],
    rumors: [
      "Reliquias de hierro infernal siguen apareciendo en sótanos desde el regreso del Averno.",
      "Algunos nobles exigen purgar a cualquier sospechoso de pacto diabólico.",
    ],
    connectedTo: ["Puerta de Baldur (Baldur's Gate)", "Suzail (Cormyr)"],
    shopItems: [
      { name: "Agua Bendita (Frasco)", priceGold: 25, note: "Templo de Torm" },
      { name: "Espada Larga Plateada", priceGold: 115, note: "Armería de los Jinetes" },
      { name: "Poción de Curación", priceGold: 50, note: "Sanadores del Alba" },
    ],
  },
  {
    name: "Luskan (La Ciudad de las Velas)",
    region: "Costa de la Espada Norte",
    dangerLevel: "high",
    populationSize: "Puerto pirata (~16.000 hab.)",
    governor: "Los Cinco Capitanes Supremos (bajo la sombra de Jarlaxle y la Hermandad Arcana)",
    economy: "Piratería, pesca de ballenas, comercio ilegal y hechicería mercenaria de la Torre del Anfitrión.",
    description: "Puerto sombrío y frío donde mandan capitanes corsarios y los magos sin escrúpulos de la Hermandad Arcana. Aquí la ley es el filo más rápido.",
    orderLevel: 25,
    prosperity: 48,
    guardAlert: 15,
    factions: ["Hermandad Arcana", "Bregan D'aerthe (Drow mercenarios)", "Capitanes Supremos"],
    rumors: [
      "Un drow de sombrero emplumado maneja los hilos de los Capitanes desde las sombras.",
      "La Torre del Anfitrión busca especímenes raros del Valle del Viento Helado.",
    ],
    connectedTo: ["Noyvern (Neverwinter)", "Diez Ciudades (Valle del Viento Helado)"],
    shopItems: [
      { name: "Veneno Básico (Vial)", priceGold: 95, note: "Callejón de los Muelles" },
      { name: "Cimitarra Corsaria", priceGold: 25, note: "Mercado de la Vela Rota" },
      { name: "Pólvora de Humo (Bolsa)", priceGold: 80, note: "Contrabandistas de Luskan" },
    ],
  },
  {
    name: "Diez Ciudades (Valle del Viento Helado)",
    region: "El Norte Helado (Icewind Dale)",
    dangerLevel: "high",
    populationSize: "Confederación ártica (~5.500 hab.)",
    governor: "Consejo de los Diez Portavoces (Bryn Shander)",
    economy: "Tallado de marfil de trucha nudosa, pieles, minería y expediciones a glaciares antiguos.",
    description: "Diez pueblos resistentes acurrucados alrededor de tres lagos helados más allá de la Espina del Mundo. Refugio de exiliados, fugitivos y cazadores curtidos.",
    orderLevel: 45,
    prosperity: 38,
    guardAlert: 15,
    factions: ["Consejo de Portavoces", "Los Arpistas", "Tribus de Reghed"],
    rumors: [
      "Las ventiscas se vuelven antinaturales cuando cae la aurora de Auril sobre el horizonte.",
      "Un barco congelado en el Mar de Hielo Móvil esconde un tesoro de antiguos magos neterinos.",
    ],
    connectedTo: ["Luskan", "Noyvern (Neverwinter)"],
    shopItems: [
      { name: "Ropa de Invierno Extremo", priceGold: 10, note: "Peletero de Bryn Shander" },
      { name: "Hacha de Guerra Enana", priceGold: 15, note: "Forja del Valle" },
      { name: "Raciones de Viaje (5 días)", priceGold: 5, note: "Almacén del Lago" },
    ],
  },
  {
    name: "Athkatla (La Ciudad de la Moneda)",
    region: "Amn",
    dangerLevel: "medium",
    populationSize: "Metrópoli mercantil (~118.000 hab.)",
    governor: "El Consejo de los Cinco",
    economy: "Capital financiera del sur: casas mercantiles inmensamente ricas, especias, esclavismo encubierto y licencias arcanas.",
    description: "Todo tiene un precio en Athkatla. Los Ladrones de las Sombras controlan el submundo con permiso tácito, mientras los temidos Magos Encapuchados arrestan a quien lance magia arcana sin licencia.",
    orderLevel: 65,
    prosperity: 95,
    guardAlert: 40,
    factions: ["Ladrones de las Sombras", "Magos Encapuchados", "Consejo de los Cinco"],
    rumors: [
      "Los Magos Encapuchados han cerrado el Distrito del Paseo por un duelo arcano ilegal.",
      "Una casa mercantil ofrece 500 po por robar los libros contables de un rival.",
    ],
    connectedTo: ["Candelero (Candlekeep)", "Puerta de Baldur (Baldur's Gate)"],
    shopItems: [
      { name: "Licencia de Magia Arcana", priceGold: 500, note: "Edificio del Gobierno" },
      { name: "Poción de Curación", priceGold: 45, note: "Paseo de Waukeen" },
      { name: "Armadura de Placas (Encargo)", priceGold: 1500, note: "Forja Maestra de Amn" },
    ],
  },
  {
    name: "Suzail (Reino de Cormyr)",
    region: "Tierras del Corazón",
    dangerLevel: "low",
    populationSize: "Capital real (~45.000 hab.)",
    governor: "Reina Raedra Obarskyr",
    economy: "Comercio real regulado, cría de corceles de guerra, vino y cartas de aventura oficiales.",
    description: "Capital limpia y marcial del Reino del Bosque, patrullada por los incorruptibles Caballeros del Dragón Púrpura y vigilada por los Magos de Guerra reales.",
    orderLevel: 90,
    prosperity: 84,
    guardAlert: 35,
    factions: ["Dragones Púrpuras", "Magos de Guerra de Cormyr", "Los Arpistas"],
    rumors: [
      "Los aventureros sin Carta Real pagan multas severas si portan armas desenfundadas en la capital.",
      "Rumores de espías de Sembia y antiguos seguidores de la Sombra inquietan la frontera.",
    ],
    connectedTo: ["Elturel"],
    shopItems: [
      { name: "Carta de Aventurero de Cormyr", priceGold: 100, note: "Palacio Real" },
      { name: "Espada Larga de Dragón Púrpura", priceGold: 25, note: "Armería del Puerto" },
      { name: "Poción de Curación", priceGold: 50, note: "Botica de la Corona" },
    ],
  },
  {
    name: "Menzoberranzan (La Ciudad de las Arañas)",
    region: "Infraoscuridad (Underdark)",
    dangerLevel: "deadly",
    populationSize: "Metrópoli subterránea (~20.000 drow + esclavos)",
    governor: "Matrona Quenthel Baenre y el Consejo de las Ocho Casas",
    economy: "Forja de adamantita, venenos letales, magia oscura de Sorcere y tráfico de cautivos de la superficie.",
    description: "Caverna colosal iluminada por fuegos feéricos violetas y estalactitas esculpidas en palacios nobles. La traición entre Casas es ley sagrada de la Reina Araña Lolth.",
    orderLevel: 70,
    prosperity: 85,
    guardAlert: 60,
    factions: ["Casa Baenre", "Bregan D'aerthe", "Sacerdotisas de Lolth", "Academia Tier Breche"],
    rumors: [
      "Una Casa menor conspira para derrocar a su rival antes del próximo solsticio subterráneo.",
      "Un mercenario de Bregan D'aerthe vende rutas secretas hacia la superficie por el precio justo.",
    ],
    connectedTo: ["Luskan", "Aguas Profundas (Waterdeep)"],
    shopItems: [
      { name: "Veneno de Sueño Drow (Vial)", priceGold: 200, note: "Bazar de Menzoberranzan" },
      { name: "Ballesta de Mano Drow", priceGold: 85, note: "Armeros de Melee-Magthere" },
      { name: "Capa de Piwafwi (Sigilo)", priceGold: 350, note: "Tejedores de la Casa" },
    ],
  },
];

/**
 * Full canonical Forgotten Realms Lore Bible injected into dmNotes when playing in Faerûn.
 */
export function buildForgottenRealmsCanonBible(): string {
  return [
    `=== CANON OFICIAL: LOS REINOS OLVIDADOS (FAERÛN — ${FORGOTTEN_REALMS_ERA}) ===`,
    `GEOGRAFÍA Y CIUDADES CLAVE: Costa de la Espada (Puerta de Baldur, Aguas Profundas, Noyvern, Candelero, Luskan), Elturel, Valle del Viento Helado (Diez Ciudades), Amn (Athkatla), Cormyr (Suzail) y la Infraoscuridad (Menzoberranzan).`,
    `FACCIONES ACTIVAS: ${FORGOTTEN_REALMS_FACTIONS.map((f) => `${f.name} (${f.goal})`).join(" | ")}`,
    `PANTEÓN PRINCIPAL: ${FORGOTTEN_REALMS_DEITIES.map((d) => `${d.name} [${d.portfolio}]`).join(", ")}.`,
    `CALENDARIO DE HARPTOS: 12 meses de 30 días (${FORGOTTEN_REALMS_CALENDAR.join(", ")}) + 5 días festivos. Moneda: cobre (pc), plata (pp), electrum (pe), oro (po), platino (ppt).`,
    `REGLA DE CANON: Usa SIEMPRE los gobernadores, dioses, facciones, leyes locales (ej. magia ilegal en Athkatla, Puño Llameante en Baldur's Gate, Lores Enmascarados en Aguas Profundas) y geografía fieles a Faerûn.`,
  ].join("\n");
}
