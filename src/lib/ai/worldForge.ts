import {
  addChapter,
  addMessage,
  getCampaignBundle,
  getSettings,
  updateCampaign,
  upsertClock,
  upsertLocation,
  upsertNpc,
  upsertQuest,
} from "@/lib/db";
import { callLLM, extractJsonObject, LLMMessage } from "@/lib/ai/providers";
import { genderRule } from "@/lib/gender";
import { describePersonalQuestForDm } from "@/lib/personalQuest";
import {
  WORLD_SCALE_PROFILES,
  WorldScale,
  WorldScaleProfile,
} from "@/lib/worldScale";
import { CampaignBundle, LocationRecord, NpcStatblock } from "@/types/game";

export type { WorldScale, WorldScaleProfile };
export { WORLD_SCALE_PROFILES };

const FAERUN_MACRO_REGIONS = [
  {
    name: "Costa de la Espada Norte",
    biome: "Costas frías, bosques ancestrales y grandes puertos libres",
    theme: "Comercio marítimo, gremios de aventureros y la Alianza de los Lores (ej: Luskan, Triboar, Phandalin, Leilon, Yartar, Longsaddle, Mirabar)",
  },
  {
    name: "Tierras Centrales y Costa de la Espada Sur",
    biome: "Llanuras fértiles, caminos reales y fortalezas mercantes",
    theme: "Intrigas nobles, caravanas, bibliotecas antiguas y guerras fronterizas (ej: Candelero/Candlekeep, Beregost, Nashkel, Elturel, Berdusk, Scornubel, Iriaebor)",
  },
  {
    name: "El Norte Salvaje y Valle del Viento Helado",
    biome: "Tundra helada, picos nevados y bastiones enanos",
    theme: "Supervivencia extrema, magia arcana norteña y clanes guerreros (ej: Bryn Shander, Lunargenta/Silverymoon, Everlund, Salón de Mithral, Sundabar, Nesmé, Caer-Dineval)",
  },
  {
    name: "Cormyr y el Mar de las Estrellas Caídas",
    biome: "Reinos feudales, bosques reales y puertos interiores",
    theme: "Caballeros Dragón Púrpura, magos de guerra, piratas y espionaje (ej: Suzail, Marsember, Arabel, Puerta Oeste/Westgate, Sembia/Ordulin, Saerloon, Tsurlagol)",
  },
  {
    name: "Amn, Tethyr y Calimshan",
    biome: "Ciudades doradas, bazares exóticos y desiertos abrasadores",
    theme: "Mercaderes despiadados, magos encapuchados, ladrones de sombras y genios (ej: Athkatla, Crimmor, Murann, Zazesspur, Darromar, Calimport, Memnon, Almraiven)",
  },
  {
    name: "Tierras Orientales, el Valle y Thay",
    biome: "Mesetas volcánicas, valles místicos y fortalezas de Magos Rojos",
    theme: "Nigromancia imperial, esclavismo, resistencias arcanas y portales planares (ej: Shadowdale, Daggerdale, Bezantur, Eltabbar, Mulmaster, Hillsfar, Phlan, Zhentil Keep)",
  },
];

export interface WorldForgeProgress {
  phase: number;
  totalPhases: number;
  title: string;
  detail: string;
  counts: {
    locations: number;
    npcs: number;
    quests: number;
    clocks: number;
  };
}

export interface WorldForgeCallbacks {
  onProgress?: (progress: WorldForgeProgress) => void;
}

function safeParseJson<T>(raw: string): T | null {
  try {
    const parsed = extractJsonObject(raw);
    return parsed ? (parsed as unknown as T) : null;
  } catch {
    return null;
  }
}

export async function callForgeJson<T>(
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 2600
): Promise<T | null> {
  const settings = getSettings();
  const config = settings.sameModelForBoth ? settings.narrator : settings.referee;
  const messages: LLMMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  try {
    const res = await callLLM({
      config: { ...config, maxTokens, temperature: 0.78 },
      settings,
      messages,
      jsonMode: true,
    });
    const parsed = safeParseJson<T>(res.text);
    if (parsed) return parsed;
  } catch {
    // fallback retry without strict jsonMode for local models that reject response_format
  }

  try {
    const res2 = await callLLM({
      config: { ...config, maxTokens, temperature: 0.7 },
      settings,
      messages: [
        ...messages,
        {
          role: "user",
          content: "Devuelve ÚNICAMENTE el objeto JSON válido sin texto extra ni comentarios.",
        },
      ],
      jsonMode: false,
    });
    return safeParseJson<T>(res2.text);
  } catch {
    return null;
  }
}

interface ForgedRegionPlan {
  name: string;
  biome: string;
  theme: string;
}

interface Phase1GeoResponse {
  worldBible?: string;
  centralConflict?: string;
  factions?: Array<{ name: string; goal: string; territory: string }>;
  regions?: ForgedRegionPlan[];
  locations?: Array<{
    name: string;
    region?: string;
    dangerLevel?: LocationRecord["dangerLevel"];
    description?: string;
    populationSize?: string;
    governor?: string;
    economy?: string;
    orderLevel?: number;
    prosperity?: number;
    guardAlert?: number;
    factions?: string[];
    rumors?: string[];
    connectedTo?: string[];
    shopItems?: Array<{ name: string; priceGold: number; note?: string }>;
  }>;
}

interface PhaseRegionBatchResponse {
  locations?: Phase1GeoResponse["locations"];
}

interface ForgedNpcJson {
  name: string;
  title?: string;
  location?: string;
  archetype?: NpcStatblock["archetype"];
  recruitable?: boolean;
  description?: string;
  appearance?: string;
  personality?: string;
  likes?: string[];
  dislikes?: string[];
  agenda?: string;
  secrets?: string;
  personalQuest?: string;
  trust?: number;
  fear?: number;
  respect?: number;
  statblock?: {
    maxHp?: number;
    ac?: number;
    attackBonus?: number;
    damageDice?: string;
    role?: string;
    pockets?: string[];
  };
}

interface PhaseNpcResponse {
  npcs?: ForgedNpcJson[];
}

interface Phase4PlotResponse {
  mainQuest?: {
    title: string;
    description: string;
    objectives?: string[];
  };
  sideQuests?: Array<{
    title: string;
    description: string;
    objectives?: string[];
  }>;
  clocks?: Array<{
    title: string;
    segments?: number;
    description?: string;
  }>;
}

function persistNpcList(
  campaignId: string,
  npcs: ForgedNpcJson[],
  startingLocation: string,
  allLocationNames: string[],
  usedNpcNames: Set<string>
): number {
  let saved = 0;

  for (const n of npcs) {
    const cleanName = n?.name?.trim();
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (usedNpcNames.has(key)) continue;
    usedNpcNames.add(key);

    const loc =
      n.location?.trim() ||
      allLocationNames[(usedNpcNames.size - 1) % Math.max(1, allLocationNames.length)] ||
      startingLocation;

    const maxHp = Math.max(4, Math.min(300, Math.round(n.statblock?.maxHp ?? 14)));
    const ac = Math.max(9, Math.min(22, Math.round(n.statblock?.ac ?? 12)));
    const attackBonus = Math.max(0, Math.min(14, Math.round(n.statblock?.attackBonus ?? 3)));
    const pockets = Array.isArray(n.statblock?.pockets)
      ? n.statblock!.pockets.map((p) => String(p).trim()).filter(Boolean).slice(0, 6)
      : [];

    // Strangers ALWAYS start with 0/5 relationship (discovered: false until actually met or mentioned!)
    upsertNpc(campaignId, {
      name: cleanName,
      title: n.title?.trim() || "Habitante",
      location: loc,
      description: n.description?.trim() || "",
      agenda: n.agenda?.trim() || "",
      secrets: n.secrets?.trim() || "",
      trustDelta: 0,
      affectionDelta: 0,
      fearDelta: 0,
      respectDelta: 0,
      statblock: {
        maxHp,
        currentHp: maxHp,
        ac,
        attackBonus,
        damageDice: n.statblock?.damageDice?.trim() || "1d6+1",
        role: n.statblock?.role?.trim() || n.title?.trim() || "Civil",
        appearance: n.appearance?.trim() || undefined,
        personality: n.personality?.trim() || undefined,
        likes: Array.isArray(n.likes) ? n.likes.map(String).slice(0, 4) : undefined,
        dislikes: Array.isArray(n.dislikes) ? n.dislikes.map(String).slice(0, 4) : undefined,
        personalQuest: n.personalQuest?.trim() || undefined,
        pockets,
        recruitable: Boolean(n.recruitable),
        archetype: n.archetype || "local",
        discovered: false,
        insightsRevealed: false,
        combatStatsRevealed: false,
      },
    });
    saved += 1;
  }
  return saved;
}

function persistLocationBatch(
  campaignId: string,
  locations: NonNullable<Phase1GeoResponse["locations"]>,
  startingLocation: string,
  defaultRegion: string,
  locationNames: string[],
  usedLocKeys: Set<string>,
  borderHub?: string
): string[] {
  const newlyAdded: string[] = [];
  locations.forEach((loc, idx) => {
    const rawName = loc?.name?.trim();
    if (!rawName) return;
    const isStart =
      rawName.toLowerCase() === startingLocation.toLowerCase();
    const finalName = isStart ? startingLocation : rawName;
    const key = finalName.toLowerCase();

    const connected = Array.isArray(loc.connectedTo)
      ? loc.connectedTo.map((c) => String(c).trim()).filter(Boolean).slice(0, 5)
      : [];
    // Ensure inter-regional connectivity by linking the first hub of a new region to the previous region's hub
    if (idx === 0 && borderHub && !connected.includes(borderHub) && borderHub !== finalName) {
      connected.push(borderHub);
    }

    if (!usedLocKeys.has(key)) {
      usedLocKeys.add(key);
      locationNames.push(finalName);
      newlyAdded.push(finalName);
    }

    upsertLocation(campaignId, {
      name: finalName,
      region: loc.region?.trim() || defaultRegion,
      dangerLevel: loc.dangerLevel || "medium",
      description: loc.description || "",
      populationSize: loc.populationSize || "Asentamiento local",
      governor: loc.governor || "",
      economy: loc.economy || "",
      shopItems: Array.isArray(loc.shopItems) ? loc.shopItems.slice(0, 6) : [],
      connectedTo: connected,
      discovered: isStart,
      orderDelta: typeof loc.orderLevel === "number" ? loc.orderLevel - 55 : 0,
      prosperityDelta: typeof loc.prosperity === "number" ? loc.prosperity - 50 : 0,
      guardAlertDelta: typeof loc.guardAlert === "number" ? loc.guardAlert - 15 : 0,
      addFactions: Array.isArray(loc.factions) ? loc.factions.slice(0, 4) : [],
      addRumor: loc.rumors?.[0] ? { text: loc.rumors[0], heat: 1 } : undefined,
    });
  });
  return newlyAdded;
}

/**
 * Scalable Chunked Deep World Forge: builds anything from a tight 5-hour One-Shot ("small")
 * up to a massive 42–48 city, 100–120 NPC living continent ("realistic") via resilient
 * regional & population batches streamed live to the UI.
 */
export async function forgeDeepWorldForCampaign(
  campaignId: string,
  callbacks?: WorldForgeCallbacks,
  worldScale: WorldScale = "medium"
): Promise<CampaignBundle> {
  const initialBundle = getCampaignBundle(campaignId);
  if (!initialBundle) throw new Error("Campaña no encontrada.");

  const profile = WORLD_SCALE_PROFILES[worldScale] || WORLD_SCALE_PROFILES.medium;
  const { campaign, character } = initialBundle;
  const counts = { locations: 1, npcs: 0, quests: 0, clocks: 0 };

  const emit = (phase: number, title: string, detail: string) => {
    callbacks?.onProgress?.({
      phase,
      totalPhases: 5,
      title,
      detail,
      counts: { ...counts },
    });
  };

  const heroBrief = `HÉROE: ${character.name} (${character.race} ${character.className}, Nv.${character.level}, ${character.alignment})${genderRule(character.gender) ? ` ${genderRule(character.gender)}` : ""}
Trasfondo: ${character.background} — ${character.backstory || "Sin historia adicional"}
Apariencia: ${character.appearance || "No especificada"}
Campaña: "${campaign.title}" | Ambientación: ${campaign.setting} | Tono: ${campaign.tone} | Escala: ${profile.label} (${profile.badge})
Lugar inicial: ${campaign.currentLocation}
Premisa del jugador: ${campaign.worldSummary}`;

  const isPreSeededFr =
    initialBundle.locations.length >= 6 ||
    campaign.setting.toLowerCase().includes("reinos olvidados") ||
    campaign.setting.toLowerCase().includes("faer");

  const existingLocationNames = initialBundle.locations.map((l) => l.name);
  const locationNames: string[] = Array.from(
    new Set([campaign.currentLocation, ...existingLocationNames])
  );
  const usedLocKeys = new Set(locationNames.map((n) => n.toLowerCase()));
  const usedNpcNames = new Set<string>();
  counts.locations = locationNames.length;

  // ─── PHASE 1: WORLD BIBLE, FACTIONS & REGIONAL GEOGRAPHY (CHUNKED BY REGION) ─
  emit(
    1,
    `Forjando Atlas (${profile.label}: ${profile.locationsRange})`,
    isPreSeededFr
      ? `Anclando el canon de Faerûn y trazando ${profile.regionsCount} región(es)...`
      : `Diseñando la biblia secreta del mundo y ${profile.regionsCount} región(es) conectadas...`
  );

  let phase1: Phase1GeoResponse | null = null;
  if (profile.regionsCount === 1 && !isPreSeededFr) {
    // Small One-Shot: generate bible + all 4-5 locations in one fast call
    phase1 = await callForgeJson<Phase1GeoResponse>(
      `Eres un arquitecto de mundos de D&D 5e. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Diseña un escenario compacto e intenso para un One-Shot / aventura corta (${profile.locationsPerRegion} lugares exactos).
Devuelve este JSON exacto:
{
  "worldBible": "Biblia secreta del DM (2 párrafos): conflicto principal hilado con el trasfondo del héroe.",
  "centralConflict": "Resumen en 1 frase del conflicto.",
  "factions": [{ "name": "Nombre facción", "goal": "Qué busca", "territory": "Dónde opera" }],
  "locations": [
    {
      "name": "Nombre exacto (la PRIMERA debe ser el lugar inicial del jugador)",
      "region": "Comarca o provincia",
      "dangerLevel": "safe"|"low"|"medium"|"high"|"deadly",
      "description": "Descripción vívida de 2 frases.",
      "populationSize": "Ej: Villa (~800 hab.) / Ruina",
      "governor": "Quién manda aquí",
      "economy": "Actividad económica principal",
      "orderLevel": 60,
      "prosperity": 60,
      "guardAlert": 20,
      "factions": ["Facción 1"],
      "rumors": ["Rumor concreto"],
      "connectedTo": ["Otro lugar de esta lista"],
      "shopItems": [{ "name": "Objeto disponible", "priceGold": 15, "note": "detalle" }]
    }
  ]
}
Crea EXACTAMENTE ${profile.locationsPerRegion} ubicaciones (el lugar inicial + 2-3 lugares cercanos + 1-2 mazmorras/enclaves clave).`,
      heroBrief,
      2600
    );

    if (phase1?.locations?.length) {
      persistLocationBatch(
        campaignId,
        phase1.locations,
        campaign.currentLocation,
        campaign.setting,
        locationNames,
        usedLocKeys
      );
      counts.locations = locationNames.length;
    }
  } else {
    // Medium / Large / Realistic (or Forgotten Realms): Step 1A = Bible + Macro Regions, Step 1B = Per-Region Batches
    phase1 = await callForgeJson<Phase1GeoResponse>(
      isPreSeededFr
        ? `Eres un archivista oficial de Los Reinos Olvidados (D&D 5e, 1494 CV). Responde en ESPAÑOL y SOLO con JSON válido.
Conecta el trasfondo del héroe con las facciones y ciudades canónicas de Faerûn.
Devuelve: { "worldBible": "Biblia secreta del DM (2-3 párrafos) en Faerûn", "centralConflict": "Conflicto central en 1 frase", "factions": [{ "name": "Facción canónica", "goal": "...", "territory": "..." }] }`
        : `Eres un arquitecto de continentes de D&D 5e de nivel Baldur's Gate 3 / Skyrim. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Diseña la macro-estructura de un mundo de escala "${profile.label}" con EXACTAMENTE ${profile.regionsCount} regiones distintas y coherentes.
Devuelve este JSON exacto:
{
  "worldBible": "Biblia secreta del DM (2-3 párrafos): historia oculta, conspiración central hilada con el trasfondo del héroe, qué pasará si no interviene.",
  "centralConflict": "Resumen en 1 frase del gran conflicto del arco actual.",
  "factions": [{ "name": "Nombre facción", "goal": "Qué busca", "territory": "Dónde opera" }],
  "regions": [
    { "name": "Nombre de la Región (la 1ª contiene el lugar inicial)", "biome": "Clima y geografía", "theme": "Tensión política, cultura y economía" }
  ]
}`,
      `${heroBrief}${isPreSeededFr ? `\n\nCIUDADES CANÓNICAS YA CARGADAS:\n${locationNames.join(", ")}` : ""}`,
      2000
    );

    const regionsToForge: ForgedRegionPlan[] = isPreSeededFr
      ? FAERUN_MACRO_REGIONS.slice(0, profile.regionsCount)
      : (phase1?.regions && phase1.regions.length > 0
          ? phase1.regions.slice(0, profile.regionsCount)
          : Array.from({ length: profile.regionsCount }, (_, i) => ({
              name: i === 0 ? `Tierras de ${campaign.currentLocation}` : `Provincia Exterior ${i + 1}`,
              biome: "Tierras variadas con ciudades, caminos y fronteras salvajes",
              theme: "Comercio, intriga política y peligros antiguos",
            })));

    // For Forgotten Realms, 10 cities are already seeded in Costa de la Espada.
    // For "small", 10 canonical cities is already enough; for medium/large/realistic we forge additional Faerûn regions!
    const targetLocationCount = profile.regionsCount * profile.locationsPerRegion;
    const regionLoopList =
      isPreSeededFr && worldScale === "small"
        ? []
        : regionsToForge;

    let lastHub = campaign.currentLocation;

    for (let rIdx = 0; rIdx < regionLoopList.length; rIdx++) {
      if (counts.locations >= targetLocationCount + 2) break;
      const reg = regionLoopList[rIdx];
      const remainingNeeded = Math.max(
        4,
        Math.min(profile.locationsPerRegion, targetLocationCount - counts.locations + (rIdx === 0 && !isPreSeededFr ? 1 : 0))
      );

      emit(
        1,
        `Forjando Región ${rIdx + 1}/${regionLoopList.length}: ${reg.name}`,
        `${counts.locations} lugares creados · Construyendo ciudades, gobernadores, mercados y rutas de ${reg.name}...`
      );

      const avoidList = locationNames.slice(-45).join(", ");
      const regionBatch = await callForgeJson<PhaseRegionBatchResponse>(
        `Eres un cartógrafo y diseñador de mundos de D&D 5e. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Forja EXACTAMENTE ${remainingNeeded} ubicaciones NUEVAS y variadas dentro de la región "${reg.name}" (${reg.biome}. Tema: ${reg.theme}).
${isPreSeededFr ? "USA CIUDADES, PUEBLOS, FORTALEZAS Y RUINAS CANÓNICAS DE LOS REINOS OLVIDADOS (FAERÛN) que NO estén en la lista de ya creados." : "Crea nombres originales, evocadores y coherentes con la región."}
${rIdx === 0 && !isPreSeededFr ? `La PRIMERA ubicación debe ser "${campaign.currentLocation}".` : `Conecta al menos 1 ciudad fronteriza o puerto con "${lastHub}" en connectedTo.`}
Mezcla ciudades/pueblos vivos (con gobernador, población, economía y 2-4 shopItems) con 1-2 ruinas, bosques o mazmorras peligrosas (shopItems: []).

Devuelve SOLO:
{
  "locations": [
    {
      "name": "Nombre único",
      "region": "${reg.name}",
      "dangerLevel": "safe"|"low"|"medium"|"high"|"deadly",
      "description": "1-2 frases vívidas.",
      "populationSize": "Ej: Ciudad (~18.000 hab.) / Aldea (~600 hab.) / Ruina",
      "governor": "Nombre y cargo",
      "economy": "De qué vive",
      "orderLevel": 60,
      "prosperity": 60,
      "guardAlert": 20,
      "factions": ["Facción"],
      "rumors": ["Rumor local concreto"],
      "connectedTo": ["Otro lugar de esta región o ${lastHub}"],
      "shopItems": [{ "name": "Objeto", "priceGold": 15, "note": "breve" }]
    }
  ]
}`,
        `${heroBrief}\n\nCONFLICTO CENTRAL: ${phase1?.centralConflict || campaign.worldSummary}\nLUGARES YA EXISTENTES (NO REPETIR NINGUNO):\n${avoidList}`,
        3000
      );

      if (regionBatch?.locations?.length) {
        const added = persistLocationBatch(
          campaignId,
          regionBatch.locations,
          campaign.currentLocation,
          reg.name,
          locationNames,
          usedLocKeys,
          rIdx > 0 ? lastHub : undefined
        );
        if (added.length > 0) lastHub = added[0];
        counts.locations = locationNames.length;
      }
    }
  }

  const worldBibleSummary = [
    phase1?.worldBible || "",
    phase1?.centralConflict ? `CONFLICTO CENTRAL: ${phase1.centralConflict}` : "",
    phase1?.factions?.length
      ? `FACCIONES: ${phase1.factions.map((f) => `${f.name} (${f.goal})`).join(" | ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // ─── PHASE 2: MAJOR CAST (ANTAGONISTS, LEADERS & RECRUITABLE COMPANIONS) ────
  const majorBatchCount = profile.majorNpcCount > 8 ? 2 : 1;
  const majorPerBatch = Math.ceil(profile.majorNpcCount / majorBatchCount);
  const majorNpcRecords: ForgedNpcJson[] = [];

  for (let mb = 0; mb < majorBatchCount; mb++) {
    emit(
      2,
      majorBatchCount > 1
        ? `Creando figuras clave (${mb + 1}/${majorBatchCount})`
        : "Creando protagonistas, antagonistas y compañeros",
      `Poblando ${counts.locations} lugares con fichas 5e, agendas, gustos, secretos y bolsillos reales (${counts.npcs} PNJs)...`
    );

    const sampleLocs =
      mb === 0
        ? locationNames.slice(0, 18)
        : locationNames.slice(Math.floor(locationNames.length / 2), Math.floor(locationNames.length / 2) + 18);

    const roleDirective =
      mb === 0
        ? `- 1 Antagonista Principal (archetype: "antagonist") conectado al trasfondo del héroe.
- 1 Lugarteniente o rival directo (archetype: "antagonist").
- ${Math.max(2, majorPerBatch - 3)} Posibles Compañeros reclutables (archetype: "companion_candidate", recruitable: true) en DISTINTAS ubicaciones, con personalQuest.
- 1 Gobernador / Líder de facción (archetype: "faction_leader").`
        : `- 1 Antagonista regional o jefe criminal secreto (archetype: "antagonist").
- 2 Posibles Compañeros reclutables en regiones lejanas (archetype: "companion_candidate", recruitable: true) con personalQuest.
- ${Math.max(2, majorPerBatch - 3)} Gobernadores, archimagos o líderes de gremio (archetype: "faction_leader").`;

    const phase2 = await callForgeJson<PhaseNpcResponse>(
      `Eres un diseñador narrativo de CRPGs (Baldur's Gate 3). Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Crea EXACTAMENTE ${majorPerBatch} PNJs MAYORES únicos:
${roleDirective}

Devuelve este JSON exacto:
{
  "npcs": [
    {
      "name": "Nombre completo único",
      "title": "Cargo o epíteto",
      "location": "UNO de los lugares exactos de la lista de ubicaciones",
      "archetype": "antagonist"|"companion_candidate"|"faction_leader",
      "recruitable": true,
      "description": "Resumen breve de quién es",
      "appearance": "Rasgos físicos, ropa, detalles memorables",
      "personality": "Carácter, forma de hablar, virtudes y defectos",
      "likes": ["Cosa que le gana confianza"],
      "dislikes": ["Cosa que le enfurece"],
      "agenda": "Objetivo personal concreto",
      "secrets": "Secreto oculto solo para el DM",
      "personalQuest": "Misión secundaria personal",
      "statblock": {
        "maxHp": 24,
        "ac": 14,
        "attackBonus": 4,
        "damageDice": "1d8+2",
        "role": "Asesino / Paladín / Hechicera...",
        "pockets": ["Objeto real encima (o [] si no lleva nada especial)"]
      }
    }
  ]
}`,
      `${heroBrief}\n\nBIBLIA DEL MUNDO:\n${worldBibleSummary}\n\nUBICACIONES PARA ESTE LOTE (usa nombres exactos):\n${sampleLocs.join(", ")}${usedNpcNames.size > 0 ? `\n\nNOMBRES YA USADOS (NO REPETIR): ${Array.from(usedNpcNames).slice(-40).join(", ")}` : ""}`,
      3000
    );

    if (phase2?.npcs?.length) {
      counts.npcs += persistNpcList(
        campaignId,
        phase2.npcs,
        campaign.currentLocation,
        sampleLocs.length ? sampleLocs : locationNames,
        usedNpcNames
      );
      majorNpcRecords.push(...phase2.npcs);
    }
  }

  // ─── PHASE 3: CHUNKED LIVING POPULATION & MISSABLE DISTANT NPCS ────────────
  for (let b = 0; b < profile.npcBatches; b++) {
    // Distribute cities across batches evenly; Batch 0 always prioritizes the starting location!
    let batchLocations: string[];
    if (b === 0) {
      batchLocations = locationNames.slice(0, Math.min(5, locationNames.length));
    } else {
      const sliceSize = Math.max(3, Math.ceil(locationNames.length / Math.max(1, profile.npcBatches)));
      const startIdx = (b * sliceSize) % Math.max(1, locationNames.length);
      batchLocations = [];
      for (let k = 0; k < Math.min(6, locationNames.length); k++) {
        batchLocations.push(locationNames[(startIdx + k) % locationNames.length]);
      }
    }

    emit(
      3,
      `Poblando el mundo (lote ${b + 1}/${profile.npcBatches})`,
      `${counts.locations} lugares · ${counts.npcs} habitantes forjados · Sembrando PNJs en ${batchLocations.slice(0, 3).join(", ")}...`
    );

    const recentNames = Array.from(usedNpcNames).slice(-55).join(", ");
    const batchFocus =
      b === 0
        ? `- 3 o 4 DEBEN estar en el lugar inicial ("${campaign.currentLocation}"): por ejemplo un guardia/capitán, un tabernero/anfitrión, un informante o un noble/mercader presente desde el minuto 1.
- El resto repartidos en las otras ubicaciones de la lista.`
        : `- Reparte los ${profile.npcsPerBatch} PNJs de forma equilibrada entre TODAS las ubicaciones de la lista (personajes que el jugador quizá nunca conozca si no viaja allí: herreros, contrabandistas, capitanes de guardia, eruditos, mercaderes, clérigos, cazadores de recompensas, posaderos, espías, nobles locales).`;

    const phase3 = await callForgeJson<PhaseNpcResponse>(
      `Eres un diseñador de mundos vivos para D&D 5e. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Crea EXACTAMENTE ${profile.npcsPerBatch} PNJs SECUNDARIOS Y HABITANTES ÚNICOS para este lote:
${batchFocus}
- REGLA DE BOLSILLOS OBJETIVOS: al menos la mitad deben tener pockets: [] (vacío) o solo cosas mundanas ("4 cobres", "pañuelo", "llave oxidada"), para que saquear sea realista.
- Todos los nombres deben ser 100% NUEVOS y variados (no repitas apellidos ni nombres de la lista de ya usados).

Devuelve SOLO { "npcs": [ { "name", "title", "location", "archetype": "local"|"wanderer", "recruitable": false, "description", "appearance", "personality", "likes": ["..."], "dislikes": ["..."], "agenda", "secrets", "statblock": { "maxHp", "ac", "attackBonus", "damageDice", "role", "pockets": [] } } ] }.`,
      `${heroBrief}\n\nUBICACIONES DE ESTE LOTE (usa nombres exactos):\n${batchLocations.join(", ")}\n\nNOMBRES YA CREADOS (PROHIBIDO REPETIR):\n${recentNames}`,
      3000
    );

    if (phase3?.npcs?.length) {
      counts.npcs += persistNpcList(
        campaignId,
        phase3.npcs,
        campaign.currentLocation,
        batchLocations,
        usedNpcNames
      );
    }
  }

  // ─── PHASE 4: MAIN ARC, REGIONAL SIDE QUESTS & HIDDEN CLOCKS ───────────────
  emit(
    4,
    "Tejiendo el arco principal, misiones y relojes ocultos",
    `Conectando tu trasfondo con ${counts.npcs} personajes, ${counts.locations} lugares y amenazas vivas...`
  );

  const companionHints = majorNpcRecords
    .filter((n) => n.recruitable || n.personalQuest)
    .slice(0, 8)
    .map((n) => `- ${n.name} (${n.location}): ${n.personalQuest || n.agenda}`)
    .join("\n");

  const firstQuestBatchCount = Math.min(6, profile.sideQuestCount);
  const phase4 = await callForgeJson<Phase4PlotResponse>(
    `Eres el Director de Campaña de D&D 5e. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Crea la estructura narrativa del Arco I conectada al trasfondo del héroe, al antagonista y a los compañeros:
{
  "mainQuest": {
    "title": "Título épico del objetivo principal del Arco I",
    "description": "Qué está en juego y cómo conecta con el pasado del protagonista.",
    "objectives": ["Paso 1 concreto", "Paso 2 concreto", "Paso 3 clímax final"]
  },
  "sideQuests": [
    {
      "title": "Título de misión secundaria memorable",
      "description": "Premisa atractiva con dilema moral o misterio, indicando qué lugar o PNJ la dispara.",
      "objectives": ["Objetivo 1", "Objetivo 2"]
    }
  ],
  "clocks": [
    {
      "title": "Nombre de amenaza o plan en marcha",
      "segments": 6,
      "description": "Qué ocurre en el mundo si este reloj llega al máximo sin que el héroe lo impida."
    }
  ]
}
Crea EXACTAMENTE ${firstQuestBatchCount} sideQuests y ${profile.clockCount} clocks ocultos.`,
    `${heroBrief}\n\nBIBLIA DEL MUNDO:\n${worldBibleSummary}\n\nPOSIBLES COMPAÑEROS Y GANCHOS:\n${companionHints || "Ninguno especificado"}\n\nUBICACIONES PRINCIPALES:\n${locationNames.slice(0, 20).join(", ")}`,
    2600
  );

  // All forged quests start HIDDEN ("unoffered") until organically offered in play & accepted by the player!
  if (phase4?.mainQuest?.title) {
    upsertQuest(campaignId, {
      title: `[Arco I] ${phase4.mainQuest.title}`,
      status: "unoffered",
      description: phase4.mainQuest.description || "",
      objectives: (phase4.mainQuest.objectives || []).map((t) => ({ text: t, done: false })),
    });
    counts.quests += 1;
  }
  for (const sq of (phase4?.sideQuests || []).slice(0, firstQuestBatchCount)) {
    if (!sq?.title) continue;
    upsertQuest(campaignId, {
      title: sq.title,
      status: "unoffered",
      description: sq.description || "",
      objectives: (sq.objectives || []).map((t) => ({ text: t, done: false })),
    });
    counts.quests += 1;
  }
  for (const ck of (phase4?.clocks || []).slice(0, profile.clockCount)) {
    if (!ck?.title) continue;
    upsertClock(campaignId, {
      title: ck.title,
      segments: Math.max(4, Math.min(10, Math.round(ck.segments ?? 6))),
      filled: 0,
      hidden: true,
      description: ck.description || "",
    });
    counts.clocks += 1;
  }

  // Extra regional side quest batches for Large & Realistic worlds
  const remainingSideQuests = profile.sideQuestCount - firstQuestBatchCount;
  if (remainingSideQuests > 0) {
    const extraBatches = Math.ceil(remainingSideQuests / 6);
    for (let qb = 0; qb < extraBatches; qb++) {
      const wantCount = Math.min(6, remainingSideQuests - qb * 6);
      const startLocIdx = Math.min(locationNames.length - 1, (qb + 1) * 10);
      const regionalLocs = locationNames.slice(startLocIdx, startLocIdx + 14);
      if (!regionalLocs.length) break;

      emit(
        4,
        `Tejiendo tramas regionales (${qb + 1}/${extraBatches})`,
        `${counts.quests} misiones ocultas · Creando intrigas locales en ${regionalLocs.slice(0, 3).join(", ")}...`
      );

      const extraQ = await callForgeJson<{ sideQuests?: Phase4PlotResponse["sideQuests"] }>(
        `Eres el Director de Campaña de D&D 5e. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
Crea ${wantCount} misiones secundarias REGIONALES variadas y perdibles ambientadas en los lugares de la lista (intrigas políticas, desapariciones, contrabandistas, monstruos, reliquias, guerras de gremios).
Devuelve SOLO: { "sideQuests": [{ "title": "...", "description": "Premisa y qué lugar/PNJ la dispara", "objectives": ["Paso 1", "Paso 2"] }] }`,
        `${heroBrief}\n\nUBICACIONES REGIONALES:\n${regionalLocs.join(", ")}`,
        2200
      );

      for (const sq of (extraQ?.sideQuests || []).slice(0, wantCount)) {
        if (!sq?.title) continue;
        upsertQuest(campaignId, {
          title: sq.title,
          status: "unoffered",
          description: sq.description || "",
          objectives: (sq.objectives || []).map((t) => ({ text: t, done: false })),
        });
        counts.quests += 1;
      }
    }
  }

  // Save the Secret World Bible into dmNotes so the Referee always respects the forged canon!
  const updatedDmNotes = [
    `=== CRÓNICA I (MUNDO FORJADO · ESCALA ${profile.label.toUpperCase()}) ===`,
    worldBibleSummary,
    phase4?.mainQuest
      ? `OBJETIVO FINAL DEL ARCO I: ${phase4.mainQuest.title} — ${phase4.mainQuest.description}`
      : "",
    `Personaje: ${character.name} (${character.race} ${character.className}, ${character.alignment}). Trasfondo: ${character.backstory || character.background}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  updateCampaign(campaignId, {
    dmNotes: updatedDmNotes,
    worldSummary: phase1?.centralConflict
      ? `${campaign.worldSummary}\n\nConflicto actual: ${phase1.centralConflict}`
      : campaign.worldSummary,
  });

  // ─── PHASE 5: CANON-GROUNDED OPENING SCENE ─────────────────────────────────
  emit(
    5,
    "Escribiendo tu escena de apertura",
    `Anclando el primer instante en ${campaign.currentLocation} con los personajes presentes...`
  );

  const bundleBeforeOpening = getCampaignBundle(campaignId)!;
  const startLower = campaign.currentLocation.toLowerCase();
  const localNpcs = bundleBeforeOpening.npcs.filter(
    (n) =>
      n.location &&
      (n.location.toLowerCase() === startLower ||
        startLower.includes(n.location.toLowerCase()) ||
        n.location.toLowerCase().includes(startLower))
  );
  const startLoc = bundleBeforeOpening.locations.find(
    (l) => l.name.toLowerCase() === startLower
  );

  const personal = bundleBeforeOpening.quests.find((q) => q.personal && q.status === "active");
  const personalBlock = personal ? describePersonalQuestForDm(personal) : "";

  const settings = getSettings();
  try {
    const openingResp = await callLLM({
      config: { ...settings.narrator, maxTokens: 750, temperature: 0.85 },
      settings,
      jsonMode: false,
      messages: [
        {
          role: "system",
          content: `Eres un Dungeon Master de mesa real de D&D 5e. Escribe en ESPAÑOL y en segunda persona ("Tú...").
Redacta una escena de apertura inmersiva (2-3 párrafos concretos, sin clichés de IA) en "${campaign.currentLocation}".
- Sitúa al héroe en UN sitio concreto y con nombre dentro de "${campaign.currentLocation}" (una taberna, un muelle, una plaza); si el gancho inicial menciona un sitio, usa ese.
- Describe lo que el jugador VE y OYE a su alrededor (${startLoc?.description || ""}).
- Puedes presentar de forma natural a 1 persona cercana (sin volcar su biografía ni spoilers).
- PROHIBIDO incluir menús, listas de opciones ni bloques "---ACCIONES---".
- Si el héroe tiene MISIÓN PERSONAL, la escena termina con su PRIMERA PISTA delante de él (una persona, un objeto o un rumor), sin revelar la verdad oculta.
- Termina de forma abierta como un DM real devolviendo el control al jugador (ej: "¿Qué decides hacer?").`,
        },
        {
          role: "user",
          content: `${heroBrief}\n\nLUGAR INICIAL: ${campaign.currentLocation}\nPNJs CERCANOS (opcional mencionar solo si encaja a simple vista):\n${localNpcs.slice(0, 3).map((n) => `- ${n.name} (${n.title}): ${n.statblock?.appearance || n.description}`).join("\n")}\n\nGANCHO INICIAL DEL JUGADOR:\n${bundleBeforeOpening.messages[0]?.content || ""}${personalBlock ? `\n\nMISIÓN PERSONAL DEL HÉROE:\n${personalBlock}` : ""}`,
        },
      ],
    });

    const raw = openingResp.text.trim();
    const narrative = raw.includes("---ACCIONES") ? raw.split("---ACCIONES")[0].trim() : raw;

    // Organic Discovery: ONLY reveal NPCs that were ACTUALLY named in the opening scene!
    const narrativeLower = narrative.toLowerCase();
    for (const npc of bundleBeforeOpening.npcs) {
      if (npc.name.length >= 3 && narrativeLower.includes(npc.name.toLowerCase())) {
        upsertNpc(campaignId, {
          name: npc.name,
          statblock: { discovered: true },
          addMemory: {
            summary: `Lo divisaste al llegar a ${campaign.currentLocation}.`,
            impact: "neutral",
            date: campaign.inWorldTime,
          },
        });
      }
    }

    if (narrative.length > 40) {
      addMessage(campaignId, "assistant", narrative, {
        stateChanges: [
          `🌍 Mundo forjado en secreto (${counts.locations} lugares · ${counts.npcs} habitantes · ${counts.clocks} relojes vivos en el mundo)`,
        ],
        modelUsed: `${openingResp.provider}:${openingResp.model}`,
      });
    }
  } catch {
    // Keep original opening message if narrator fails
  }

  return getCampaignBundle(campaignId)!;
}

/**
 * Endless Saga Continuation: archives the finished Chronicle as a permanent Chapter,
 * keeps the exact Character (level, gear, companions, reputation, living NPCs),
 * and forges a brand-new escalated Act (Arco II, III, IV...) with new regions,
 * a new antagonist reacting to your legacy, new companions, quests, and clocks!
 */
export async function forgeNextChronicle(
  campaignId: string,
  callbacks?: WorldForgeCallbacks
): Promise<CampaignBundle> {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle) throw new Error("Campaña no encontrada.");

  const { campaign, character, companions, npcs, locations, quests, chapters } = bundle;
  const nextArcNum = chapters.length + 2; // Arco II, III, IV...
  const counts = { locations: 0, npcs: 0, quests: 0, clocks: 0 };

  const emit = (phase: number, title: string, detail: string) => {
    callbacks?.onProgress?.({
      phase,
      totalPhases: 4,
      title,
      detail,
      counts: { ...counts },
    });
  };

  // 1. Archive completed Saga into permanent historical Chapter
  emit(
    1,
    `Archivando legado y abriendo Crónica ${nextArcNum}`,
    `Conservando a ${character.name} (Nv.${character.level}), compañeros y consecuencias del mundo...`
  );

  const completedQuests = quests
    .filter((q) => q.status === "completed")
    .map((q) => q.title)
    .join(", ");
  const deadNpcs = npcs
    .filter((n) => n.status === "dead")
    .map((n) => n.name)
    .join(", ");
  const allyNames = companions.map((c) => `${c.name} (${c.role})`).join(", ");

  addChapter(campaignId, {
    chapterNumber: chapters.length + 1,
    title: `Fin de Crónica ${chapters.length + 1}: ${campaign.title}`,
    summary: `Héroe: ${character.name} (Nv.${character.level}). Compañeros: ${allyNames || "en solitario"}. Logros: ${completedQuests || "sobrevivió al arco anterior"}. Caídos: ${deadNpcs || "ninguno"}. Ubicación: ${campaign.currentLocation}.`,
    inWorldTime: campaign.inWorldTime,
  });

  const tierHint =
    character.level >= 9
      ? "Nivel Épico (amenazas continentales, conspiraciones planares, señores de la guerra)"
      : character.level >= 5
        ? "Nivel Regional (guerras entre facciones, cultos poderosos, ciudades en crisis)"
        : "Nivel Local-Regional (nuevas intrigas, gremios rivales, fronteras peligrosas)";

  const legacyContext = `HÉROE CONTINUANDO SU SAGA: ${character.name} (${character.race} ${character.className}, Nivel ${character.level}, ${character.alignment})${genderRule(character.gender) ? ` ${genderRule(character.gender)}` : ""}
Compañeros actuales: ${allyNames || "Ninguno"}
Ubicación actual: ${campaign.currentLocation}
Misiones pasadas: ${quests.map((q) => `${q.title} [${q.status}]`).join(" | ")}
PNJs conocidos existentes: ${npcs.slice(0, 12).map((n) => `${n.name} (${n.status}, ${n.location})`).join(", ")}
Lugares ya existentes: ${locations.map((l) => l.name).join(", ")}
Escala recomendada para Crónica ${nextArcNum}: ${tierHint}`;

  // 2. Forge new frontier regions & cities
  emit(
    2,
    `Forjando nuevas regiones para la Crónica ${nextArcNum}`,
    "Creando territorios inexplorados, economías y facciones que reaccionan a tu fama..."
  );

  const expGeo = await callForgeJson<Phase1GeoResponse>(
    `Eres el Director de Campaña creando la CONTINUACIÓN (Crónica ${nextArcNum}) de una campaña de D&D 5e existente. Responde en ESPAÑOL y SOLO con JSON válido.
Crea 4-5 NUEVAS ubicaciones/regiones (sin repetir los nombres ya existentes) y una nueva Biblia Secreta del Arco ${nextArcNum} que reaccione al pasado del héroe.
Formato JSON: { "worldBible": "...", "centralConflict": "...", "factions": [...], "locations": [{ "name", "region", "dangerLevel", "description", "populationSize", "governor", "economy", "factions", "rumors", "connectedTo", "shopItems" }] }`,
    legacyContext,
    2600
  );

  const newLocNames: string[] = [];
  for (const loc of expGeo?.locations || []) {
    if (!loc?.name?.trim()) continue;
    newLocNames.push(loc.name.trim());
    upsertLocation(campaignId, {
      name: loc.name.trim(),
      region: loc.region || campaign.setting,
      dangerLevel: loc.dangerLevel || "high",
      description: loc.description || "",
      populationSize: loc.populationSize || "Asentamiento fronterizo",
      governor: loc.governor || "",
      economy: loc.economy || "",
      shopItems: Array.isArray(loc.shopItems) ? loc.shopItems.slice(0, 6) : [],
      connectedTo: Array.isArray(loc.connectedTo) ? loc.connectedTo.slice(0, 4) : [campaign.currentLocation],
      discovered: false,
      addFactions: Array.isArray(loc.factions) ? loc.factions.slice(0, 4) : [],
      addRumor: loc.rumors?.[0] ? { text: loc.rumors[0], heat: 2 } : undefined,
    });
    counts.locations += 1;
  }

  // 3. Forge new Antagonist, Companions & Regional NPCs scaled to hero's level
  emit(
    3,
    `Creando nuevo antagonista y reparto de Crónica ${nextArcNum}`,
    `Escalando desafíos para Nivel ${character.level}...`
  );

  const expNpcs = await callForgeJson<PhaseNpcResponse>(
    `Crea 6-8 NUEVOS PNJs para la Crónica ${nextArcNum} de esta campaña (escalados para un héroe de Nivel ${character.level}):
- 1 Nuevo Antagonista Principal que reaccione a las hazañas/enemigos pasados del héroe.
- 2 Nuevos Posibles Compañeros reclutables con personalidad, gustos/disgustos y misión personal.
- 3-5 PNJs locales/remotos con bolsillos objetivos (al menos la mitad con pockets vacíos o mundanos).
Responde en ESPAÑOL con JSON { "npcs": [...] } usando los lugares: ${[campaign.currentLocation, ...newLocNames].join(", ")}.`,
    `${legacyContext}\n\nNUEVO CONFLICTO:\n${expGeo?.worldBible || ""}`,
    2800
  );

  if (expNpcs?.npcs?.length) {
    counts.npcs += persistNpcList(
      campaignId,
      expNpcs.npcs,
      campaign.currentLocation,
      newLocNames.length ? newLocNames : [campaign.currentLocation],
      new Set(npcs.map((n) => n.name.toLowerCase()))
    );
  }

  // 4. New Main Quest, Side Quests, Clocks & Opening Hook
  emit(
    4,
    `Iniciando Crónica ${nextArcNum}`,
    "Tejiendo nuevas misiones, relojes ocultos y la escena de apertura del nuevo arco..."
  );

  const expPlot = await callForgeJson<Phase4PlotResponse>(
    `Crea el nuevo Arco Principal (mainQuest), 3 sideQuests y 3 clocks ocultos para la Crónica ${nextArcNum}. Responde en ESPAÑOL con JSON { "mainQuest": {...}, "sideQuests": [...], "clocks": [...] }.`,
    `${legacyContext}\n\nNUEVA BIBLIA:\n${expGeo?.worldBible || ""}\n\nNUEVOS LUGARES: ${newLocNames.join(", ")}`,
    2000
  );

  if (expPlot?.mainQuest?.title) {
    upsertQuest(campaignId, {
      title: `[Crónica ${nextArcNum}] ${expPlot.mainQuest.title}`,
      status: "unoffered",
      description: expPlot.mainQuest.description || "",
      objectives: (expPlot.mainQuest.objectives || []).map((t) => ({ text: t, done: false })),
    });
    counts.quests += 1;
  }
  for (const sq of (expPlot?.sideQuests || []).slice(0, 3)) {
    if (!sq?.title) continue;
    upsertQuest(campaignId, {
      title: sq.title,
      status: "unoffered",
      description: sq.description || "",
      objectives: (sq.objectives || []).map((t) => ({ text: t, done: false })),
    });
    counts.quests += 1;
  }
  for (const ck of (expPlot?.clocks || []).slice(0, 3)) {
    if (!ck?.title) continue;
    upsertClock(campaignId, {
      title: ck.title,
      segments: Math.max(4, Math.min(10, Math.round(ck.segments ?? 6))),
      filled: 0,
      hidden: true,
      description: ck.description || "",
    });
    counts.clocks += 1;
  }

  updateCampaign(campaignId, {
    dmNotes: `${campaign.dmNotes}\n\n=== CRÓNICA ${nextArcNum} ===\n${expGeo?.worldBible || ""}\nOBJETIVO: ${expPlot?.mainQuest?.title || ""}`,
  });

  // Narrate the arrival of the new Chronicle (open-ended, NO suggested action menus!)
  const openingText = `### ✦ Comienza la Crónica ${nextArcNum}\n\n${expGeo?.centralConflict || "Nuevas fuerzas se mueven más allá de las fronteras que conoces."}\n\nTu reputación ya corre de boca en boca, **${character.name}**. Nuevos rumores llegan desde el horizonte... ¿Qué decides hacer?`;

  addMessage(campaignId, "assistant", openingText, {
    stateChanges: [
      `📜 Crónica ${nextArcNum} forjada en secreto (+${counts.locations} regiones · +${counts.npcs} habitantes · +${counts.clocks} relojes ocultos)`,
    ],
  });

  return getCampaignBundle(campaignId)!;
}
