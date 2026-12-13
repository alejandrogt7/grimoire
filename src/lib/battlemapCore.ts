/**
 * Shared, dependency-free building blocks of the tactical map: the prop catalog (with the "verbs"
 * each object offers to the DM and the player) and the terrain/elevation rules every system uses.
 */
import {
  BattlemapProp,
  BattlemapPropTag,
  BattlemapPropType,
  BattlemapState,
  BattlemapTerrainCode,
} from "@/types/game";

export interface PropDefinition {
  blocksMovement: boolean;
  cover: BattlemapProp["cover"];
  label: string;
  /** Spanish names the AI or the player may use to refer to it. */
  names: string[];
  tags: BattlemapPropTag[];
  /** Height a unit stands at when perched on top of it (climbable props). */
  perchElevation?: number;
  opaque?: boolean;
  elevation?: number;
}

export const PROP_CATALOG: Record<BattlemapPropType, PropDefinition> = {
  table: { blocksMovement: true, cover: "half", label: "Mesa", names: ["mesa", "mesas"], tags: ["climbable", "breakable", "flammable", "pushable"], perchElevation: 1 },
  barrel: { blocksMovement: true, cover: "half", label: "Barril", names: ["barril", "barriles", "tonel", "toneles"], tags: ["breakable", "flammable", "pushable"] },
  crate: { blocksMovement: true, cover: "half", label: "Cajas", names: ["caja", "cajas", "cajon", "cajones", "mercancia"], tags: ["climbable", "breakable", "flammable", "pushable"], perchElevation: 1 },
  pillar: { blocksMovement: true, cover: "three_quarters", label: "Columna", names: ["columna", "columnas", "pilar", "pilares"], tags: [], opaque: true },
  wall: { blocksMovement: true, cover: "three_quarters", label: "Muro", names: ["muro", "pared", "muros"], tags: ["climbable"], opaque: true },
  tree: { blocksMovement: true, cover: "three_quarters", label: "Árbol", names: ["arbol", "arboles", "roble", "pino"], tags: ["climbable", "flammable"], opaque: true, perchElevation: 2 },
  rock: { blocksMovement: true, cover: "half", label: "Roca", names: ["roca", "rocas", "peñasco", "piedra"], tags: ["climbable"], perchElevation: 1 },
  campfire: { blocksMovement: true, cover: "none", label: "Hoguera", names: ["hoguera", "fogata", "fuego"], tags: ["fire_source"] },
  brazier: { blocksMovement: true, cover: "half", label: "Brasero", names: ["brasero", "braseros", "chimenea", "hogar"], tags: ["fire_source", "toppleable"] },
  balcony: { blocksMovement: false, cover: "none", label: "Altillo elevado", names: ["altillo", "balcon"], tags: [], elevation: 1 },
  water: { blocksMovement: true, cover: "none", label: "Agua profunda", names: ["agua"], tags: [] },
  cart: { blocksMovement: true, cover: "half", label: "Carreta", names: ["carreta", "carro", "carromato"], tags: ["climbable", "pushable", "flammable", "hiding"], perchElevation: 1 },
  altar: { blocksMovement: true, cover: "half", label: "Altar", names: ["altar"], tags: ["climbable"], perchElevation: 1 },
  counter: { blocksMovement: true, cover: "half", label: "Barra", names: ["barra", "mostrador"], tags: ["climbable", "breakable", "hiding"], perchElevation: 1 },
  chandelier: { blocksMovement: false, cover: "none", label: "Lámpara colgante", names: ["lampara", "candelabro", "araña", "arana"], tags: ["hanging", "toppleable", "fire_source"] },
  shelf: { blocksMovement: true, cover: "three_quarters", label: "Estantería", names: ["estanteria", "estanterias", "estante", "libreria"], tags: ["toppleable", "breakable", "flammable"], opaque: true },
  statue: { blocksMovement: true, cover: "three_quarters", label: "Estatua", names: ["estatua", "estatuas"], tags: ["toppleable", "climbable"], opaque: true, perchElevation: 1 },
  sarcophagus: { blocksMovement: true, cover: "half", label: "Sarcófago", names: ["sarcofago", "sarcofagos", "tumba", "ataud"], tags: ["climbable", "hiding"], perchElevation: 1 },
  tent: { blocksMovement: true, cover: "three_quarters", label: "Tienda de campaña", names: ["tienda", "tiendas"], tags: ["flammable", "hiding"], opaque: true },
  throne: { blocksMovement: true, cover: "half", label: "Trono", names: ["trono"], tags: ["climbable"], perchElevation: 1 },
  well: { blocksMovement: true, cover: "half", label: "Pozo", names: ["pozo"], tags: ["climbable"], perchElevation: 1 },
  stall: { blocksMovement: true, cover: "half", label: "Puesto de mercado", names: ["puesto", "puestos", "tenderete"], tags: ["breakable", "flammable", "toppleable", "climbable"], perchElevation: 1 },
  bush: { blocksMovement: false, cover: "half", label: "Matorral", names: ["arbusto", "arbustos", "matorral", "maleza"], tags: ["hiding", "flammable"] },
  haystack: { blocksMovement: true, cover: "half", label: "Montón de heno", names: ["heno", "paja", "pajar"], tags: ["flammable", "climbable", "hiding"], perchElevation: 1 },
  ladder: { blocksMovement: false, cover: "none", label: "Escalera de mano", names: ["escalera de mano", "escala"], tags: ["climbable", "pushable"] },
  door: { blocksMovement: false, cover: "none", label: "Puerta", names: ["puerta", "puertas", "portón", "porton"], tags: ["breakable"] },
  log: { blocksMovement: true, cover: "half", label: "Tronco caído", names: ["tronco", "troncos"], tags: ["climbable", "pushable", "flammable"], perchElevation: 1 },
};

export const TAG_LABELS: Record<BattlemapPropTag, string> = {
  climbable: "trepable",
  flammable: "inflamable",
  breakable: "rompible",
  toppleable: "derribable",
  hanging: "colgante",
  pushable: "empujable",
  hiding: "escondite",
  fire_source: "fuego",
};

const COVER_SUFFIX: Record<BattlemapProp["cover"], string> = {
  none: "",
  half: " (+2 CA)",
  three_quarters: " (+5 CA)",
};

export function makeProp(
  type: BattlemapPropType,
  x: number,
  y: number,
  overrides: Partial<BattlemapProp> = {}
): BattlemapProp {
  const d = PROP_CATALOG[type];
  return {
    id: overrides.id ?? `${type}-${x}-${y}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    x,
    y,
    elevation: d.elevation ?? 0,
    blocksMovement: d.blocksMovement,
    cover: d.cover,
    label: `${d.label}${COVER_SUFFIX[d.cover]}`,
    tags: [...d.tags],
    ...overrides,
  };
}

export function propTags(prop: BattlemapProp): BattlemapPropTag[] {
  return prop.tags ?? PROP_CATALOG[prop.type]?.tags ?? [];
}

// ─── Terrain ────────────────────────────────────────────────────────────────

export interface TerrainInfo {
  walkable: boolean;
  difficult: boolean;
  elevation: number;
  opaque: boolean;
  label: string;
  names: string[];
}

export const TERRAIN_INFO: Record<BattlemapTerrainCode, TerrainInfo> = {
  ".": { walkable: true, difficult: false, elevation: 0, opaque: false, label: "Suelo", names: ["suelo"] },
  ",": { walkable: true, difficult: false, elevation: 0, opaque: false, label: "Camino", names: ["camino", "alfombra", "calle", "sendero", "puente"] },
  "#": { walkable: false, difficult: false, elevation: 3, opaque: true, label: "Muro", names: ["muro", "pared", "roca"] },
  "~": { walkable: true, difficult: true, elevation: 0, opaque: false, label: "Agua poco profunda", names: ["agua", "charca", "orilla", "vado"] },
  w: { walkable: false, difficult: false, elevation: 0, opaque: false, label: "Agua profunda / abismo", names: ["rio", "agua profunda", "foso", "abismo", "sima", "precipicio", "canal"] },
  "^": { walkable: true, difficult: false, elevation: 1, opaque: false, label: "Zona elevada", names: ["altillo", "balcon", "galeria", "saliente", "estrado", "plataforma", "repisa", "cornisa"] },
  R: { walkable: true, difficult: false, elevation: 2, opaque: false, label: "Tejado", names: ["tejado", "tejados", "azotea", "techo"] },
  "=": { walkable: true, difficult: false, elevation: 0, opaque: false, label: "Escaleras", names: ["escalera", "escaleras", "rampa", "escalones"] },
  ":": { walkable: true, difficult: true, elevation: 0, opaque: false, label: "Escombros", names: ["escombros", "cascotes", "derrumbe"] },
  g: { walkable: true, difficult: false, elevation: 0, opaque: false, label: "Hierba", names: ["hierba", "pasto"] },
};

export function terrainAt(map: BattlemapState, x: number, y: number): BattlemapTerrainCode {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return "#";
  const row = map.terrain?.[y];
  const c = row?.[x] as BattlemapTerrainCode | undefined;
  return c && c in TERRAIN_INFO ? c : ".";
}

export function terrainInfoAt(map: BattlemapState, x: number, y: number): TerrainInfo {
  return TERRAIN_INFO[terrainAt(map, x, y)];
}

/** Height of the ground at a tile, in levels of 10 ft (legacy balcony props count as height 1). */
export function groundElevationAt(map: BattlemapState, x: number, y: number): number {
  const t = terrainAt(map, x, y);
  if (t === "=") return 0;
  const base = TERRAIN_INFO[t].elevation;
  if (base > 0) return base;
  const legacy = map.props.find((p) => p.x === x && p.y === y && !p.blocksMovement && (p.elevation ?? 0) > 0);
  return legacy?.elevation ?? 0;
}

/** Height a unit standing on this tile is at (ground + a perch prop such as a table or a cart). */
export function unitElevationAt(map: BattlemapState, x: number, y: number): number {
  const ground = groundElevationAt(map, x, y);
  const perch = map.props.find((p) => p.x === x && p.y === y && p.blocksMovement);
  const perchHeight = perch ? PROP_CATALOG[perch.type]?.perchElevation ?? 0 : 0;
  return ground + perchHeight;
}

export function isConnectorTile(map: BattlemapState, x: number, y: number): boolean {
  if (terrainAt(map, x, y) === "=") return true;
  return map.props.some((p) => p.type === "ladder" && p.x === x && p.y === y);
}

/**
 * Whether a unit can walk from one tile to an adjacent one: same height, or one of the two is a
 * stair/ramp/ladder. Climbing walls and jumping down ledges are improvised actions the DM arbitrates.
 */
export function canStepBetween(
  map: BattlemapState,
  from: { x: number; y: number },
  to: { x: number; y: number }
): boolean {
  if (!terrainInfoAt(map, to.x, to.y).walkable) return false;
  const a = groundElevationAt(map, from.x, from.y);
  const b = groundElevationAt(map, to.x, to.y);
  if (a === b) return true;
  return isConnectorTile(map, from.x, from.y) || isConnectorTile(map, to.x, to.y);
}

export function isDifficultTile(map: BattlemapState, x: number, y: number): boolean {
  if (terrainInfoAt(map, x, y).difficult) return true;
  return (map.surfaces || []).some(
    (s) => s.x === x && s.y === y && (s.type === "difficult" || s.type === "water")
  );
}

/** Movement cost of entering a tile, in 5 ft squares (difficult terrain costs double). */
export function tileMoveCost(map: BattlemapState, x: number, y: number): number {
  return isDifficultTile(map, x, y) ? 2 : 1;
}

/** Whether a tile blocks sight for a viewer standing at the given height. */
export function blocksSightAt(map: BattlemapState, x: number, y: number, viewerElevation = 0): boolean {
  const t = terrainAt(map, x, y);
  if (TERRAIN_INFO[t].opaque) return true;
  if (t === "R" && viewerElevation < 2) return true;
  return map.props.some(
    (p) => p.x === x && p.y === y && p.blocksMovement && (PROP_CATALOG[p.type]?.opaque ?? false)
  );
}

export function normalizeMapText(text: string): string {
  return (text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}
