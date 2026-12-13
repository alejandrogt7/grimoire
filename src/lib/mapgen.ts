/**
 * Tactical map generator.
 *
 * The AI never places coordinates: it describes the place ("taberna con altillo y chimenea") and this
 * module builds a readable battlefield from biome-specific pieces and procedural rules, seeded by the
 * place's name. Same place + same area → same map (plus whatever the place remembers: burnt barrels,
 * broken tables). Every map is validated: both sides can reach each other and have cover nearby.
 */
import {
  BattlemapBiome,
  BattlemapMemory,
  BattlemapProp,
  BattlemapPropType,
  BattlemapState,
  BattlemapTerrainCode,
} from "@/types/game";
import {
  canStepBetween,
  groundElevationAt,
  makeProp,
  normalizeMapText,
  PROP_CATALOG,
  TERRAIN_INFO,
} from "./battlemapCore";

// ─── Seeded randomness ──────────────────────────────────────────────────────

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildMapKey(locationName: string, biome: BattlemapBiome, area?: string): string {
  const loc = normalizeMapText(locationName).replace(/\s+/g, " ");
  const ar = normalizeMapText(area || "").replace(/\s+/g, " ");
  return `${loc}|${biome}|${ar}`;
}

// ─── Semantic features the AI (or the place name) can ask for ───────────────

export type MapFeature =
  | "counter"
  | "fireplace"
  | "mezzanine"
  | "roofs"
  | "water"
  | "river"
  | "bridge"
  | "chandelier"
  | "shelves"
  | "statues"
  | "sarcophagi"
  | "pillars"
  | "barrels"
  | "crates"
  | "carts"
  | "campfire"
  | "tents"
  | "trees"
  | "rocks"
  | "chasm"
  | "rubble"
  | "altar"
  | "throne"
  | "well"
  | "stalls"
  | "bushes"
  | "hay"
  | "ruins"
  | "dock"
  | "ledge";

const FEATURE_PATTERNS: Array<[MapFeature, RegExp]> = [
  ["counter", /\b(barra|mostrador)\b/],
  ["fireplace", /\b(chimenea|hogar|fogon)\b/],
  ["mezzanine", /\b(altillo|balcon|galeria|entresuelo|piso superior|planta alta)\b/],
  ["roofs", /\b(tejados?|azoteas?|techos?)\b/],
  ["river", /\b(rio|torrente|corriente)\b/],
  ["water", /\b(agua|arroyo|estanque|lago|charca|canal|riachuelo|alcantarill)/],
  ["bridge", /\bpuente\b/],
  ["chandelier", /\b(lampara|candelabro|arana)\b/],
  ["shelves", /\b(estanteri|libreri|biblioteca|archivo)/],
  ["statues", /\bestatuas?\b/],
  ["sarcophagi", /\b(sarcofago|tumba|ataud|nicho)/],
  ["pillars", /\b(columnas?|pilares?)\b/],
  ["barrels", /\b(barril|tonel|bodega)/],
  ["crates", /\b(caja|cajon|mercancia|almacen|carga)/],
  ["carts", /\b(carro|carreta|carromato|diligencia)/],
  ["campfire", /\b(hoguera|fogata)\b/],
  ["tents", /\b(tiendas?|campamento)\b/],
  ["trees", /\b(arbol|bosque|arboleda)/],
  ["rocks", /\b(roca|penasco|pedrusco|risco)/],
  ["chasm", /\b(foso|sima|grieta|abismo|precipicio)\b/],
  ["rubble", /\b(escombro|derrumb|cascote)/],
  ["ruins", /\bruinas?\b/],
  ["altar", /\baltar\b/],
  ["throne", /\btrono\b/],
  ["well", /\bpozo\b/],
  ["stalls", /\b(puestos?|mercado|tenderete|feria)\b/],
  ["bushes", /\b(arbusto|matorral|maleza|zarza)/],
  ["hay", /\b(heno|paja|establo|granja|cuadra)/],
  ["dock", /\b(muelle|embarcadero|puerto|pantalan)\b/],
  ["ledge", /\b(saliente|cornisa|repisa|colina|loma|elevacion)\b/],
];

const LEGACY_PROP_FEATURE: Partial<Record<BattlemapPropType, MapFeature>> = {
  pillar: "pillars",
  barrel: "barrels",
  crate: "crates",
  tree: "trees",
  rock: "rocks",
  campfire: "campfire",
  brazier: "fireplace",
  balcony: "mezzanine",
  water: "water",
  cart: "carts",
  altar: "altar",
};

export function parseMapFeatures(
  features: string[] | undefined,
  locationName: string,
  legacyPropTypes: BattlemapPropType[] = []
): Set<MapFeature> {
  const out = new Set<MapFeature>();
  const text = normalizeMapText(`${(features || []).join(" · ")} · ${locationName}`);
  for (const [feature, re] of FEATURE_PATTERNS) {
    if (re.test(text)) out.add(feature);
  }
  for (const t of legacyPropTypes) {
    const f = LEGACY_PROP_FEATURE[t];
    if (f) out.add(f);
  }
  if (out.has("river")) out.add("water");
  return out;
}

// ─── Builder ────────────────────────────────────────────────────────────────

const BASE_W = 16;
const BASE_H = 12;

export type MapSize = "small" | "medium" | "large" | "huge";
export const MAP_SIZES: Record<MapSize, { w: number; h: number }> = {
  small: { w: 14, h: 11 },
  medium: { w: 16, h: 12 },
  large: { w: 22, h: 16 },
  huge: { w: 30, h: 21 },
};

// Generation is synchronous, so the builders read the size of the map being built from here.
let W = BASE_W;
let H = BASE_H;
/** Column / row at a fraction of the map, so layouts stretch with the size. */
const fx = (f: number) => Math.round(f * (W - 1));
const fy = (f: number) => Math.round(f * (H - 1));

type Coord = { x: number; y: number };

class Builder {
  readonly w = W;
  readonly h = H;
  /** Area relative to the base 16×12 map: prop counts grow with it. */
  readonly scale = (W * H) / (BASE_W * BASE_H);
  readonly t: BattlemapTerrainCode[][];
  readonly props: BattlemapProp[] = [];
  /** Tiles that must stay free of props (entrances, walkways). */
  readonly keepClear = new Set<string>();

  constructor(
    readonly rng: () => number,
    readonly flags: Set<MapFeature>,
    fill: BattlemapTerrainCode
  ) {
    this.t = Array.from({ length: H }, () => Array.from({ length: W }, () => fill));
  }

  inB(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x: number, y: number): BattlemapTerrainCode {
    return this.inB(x, y) ? this.t[y][x] : "#";
  }
  set(x: number, y: number, c: BattlemapTerrainCode) {
    if (this.inB(x, y)) this.t[y][x] = c;
  }
  rect(x0: number, y0: number, x1: number, y1: number, c: BattlemapTerrainCode) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.set(x, y, c);
  }
  int(a: number, b: number) {
    return a + Math.floor(this.rng() * (b - a + 1));
  }
  /** A count tuned for the base map, scaled to this map's area. */
  n(a: number, b: number) {
    const lo = Math.round(a * this.scale);
    return this.int(lo, Math.max(lo, Math.round(b * this.scale)));
  }
  chance(p: number) {
    return this.rng() < p;
  }
  pick<T>(arr: T[]): T {
    return arr[Math.floor(this.rng() * arr.length)];
  }
  has(f: MapFeature) {
    return this.flags.has(f);
  }
  propAt(x: number, y: number) {
    return this.props.find((p) => p.x === x && p.y === y);
  }
  walkable(x: number, y: number) {
    return this.inB(x, y) && TERRAIN_INFO[this.get(x, y)].walkable;
  }
  /** Free walkable tile without props, not reserved, not a stair. */
  free(x: number, y: number) {
    return (
      this.walkable(x, y) &&
      this.get(x, y) !== "=" &&
      !this.propAt(x, y) &&
      !this.keepClear.has(`${x},${y}`)
    );
  }
  blockingNear(x: number, y: number, r: number) {
    return this.props.some(
      (p) => p.blocksMovement && Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= r
    );
  }
  add(type: BattlemapPropType, x: number, y: number, extra: Partial<BattlemapProp> = {}): boolean {
    if (!this.free(x, y)) return false;
    const elev = TERRAIN_INFO[this.get(x, y)].elevation;
    this.props.push(
      makeProp(type, x, y, {
        id: `${type}-${x}-${y}`,
        elevation: PROP_CATALOG[type].elevation ?? elev,
        ...extra,
      })
    );
    return true;
  }
  /** Places a prop on a random free tile of the area, keeping `spacing` tiles from other blocking props. */
  scatter(
    type: BattlemapPropType,
    count: number,
    area: { x0: number; y0: number; x1: number; y1: number },
    spacing = 1,
    extra: Partial<BattlemapProp> = {},
    accept: (x: number, y: number) => boolean = () => true
  ): number {
    let placed = 0;
    for (let tries = 0; tries < count * 30 && placed < count; tries++) {
      const x = this.int(area.x0, area.x1);
      const y = this.int(area.y0, area.y1);
      if (!this.free(x, y) || !accept(x, y)) continue;
      if (spacing > 0 && this.blockingNear(x, y, spacing)) continue;
      if (this.add(type, x, y, extra)) placed++;
    }
    return placed;
  }
  clear(x: number, y: number) {
    this.keepClear.add(`${x},${y}`);
  }
  /** Random walk "blob" of terrain, used for ponds, ledges and rubble patches. */
  blob(cx: number, cy: number, size: number, c: BattlemapTerrainCode, canPaint: (x: number, y: number) => boolean) {
    const cells: Coord[] = [];
    let x = cx;
    let y = cy;
    for (let i = 0; i < size * 4 && cells.length < size; i++) {
      if (this.inB(x, y) && canPaint(x, y) && !cells.some((c2) => c2.x === x && c2.y === y)) {
        this.set(x, y, c);
        cells.push({ x, y });
      }
      const d = this.pick([
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]);
      const nx = x + d[0];
      const ny = y + d[1];
      if (nx > 0 && ny > 0 && nx < this.w - 1 && ny < this.h - 1) {
        x = nx;
        y = ny;
      }
    }
    return cells;
  }
}

// ─── Biome builders (canonical orientation: player enters from the south) ───

const inner = () => ({ x0: 1, y0: 1, x1: W - 2, y1: H - 2 });

function walledRoom(b: Builder, opts: { partition?: boolean; cut?: boolean } = {}) {
  b.rect(1, 1, W - 2, H - 2, ".");
  // L-shaped room: wall off a top corner
  if (opts.cut && b.chance(0.4)) {
    const cw = b.int(3, 4);
    const chh = b.int(2, 3);
    if (b.chance(0.5)) b.rect(1, 1, cw, chh, "#");
    else b.rect(W - 1 - cw, 1, W - 2, chh, "#");
  }
  // Side room behind a partition wall with a doorway
  if (opts.partition && b.chance(0.45)) {
    const left = b.chance(0.5);
    const px = left ? b.int(3, 4) : W - 1 - b.int(3, 4);
    for (let y = 1; y <= H - 5; y++) b.set(px, y, "#");
    const gap = b.int(2, H - 6);
    b.set(px, gap, ".");
    b.add("door", px, gap);
  }
  // Main entrance in the south wall
  const dx = b.int(6, W - 7);
  b.set(dx, H - 1, ".");
  b.add("door", dx, H - 1);
  for (let y = H - 3; y <= H - 2; y++) for (let x = dx - 1; x <= dx + 1; x++) b.clear(x, y);
  // Optional side door for flanking
  if (b.chance(0.5)) {
    const sy = b.int(3, H - 4);
    const sx = b.chance(0.5) ? 0 : W - 1;
    if (b.get(sx === 0 ? 1 : W - 2, sy) === ".") {
      b.set(sx, sy, ".");
      b.add("door", sx, sy);
      b.clear(sx === 0 ? 1 : W - 2, sy);
    }
  }
}

function addMezzanine(b: Builder, side: "left" | "right" | "top") {
  if (side === "top") {
    const x0 = b.int(2, 4);
    const x1 = W - 1 - b.int(2, 4);
    b.rect(x0, 1, x1, 2, "^");
    const sx = b.chance(0.5) ? x0 : x1;
    if (b.chance(0.5)) {
      b.set(sx, 3, "=");
    } else {
      b.add("ladder", sx === x0 ? x0 + 1 : x1 - 1, 3);
    }
    return;
  }
  const x0 = side === "left" ? 1 : W - 3;
  const y1 = b.int(5, 7);
  b.rect(x0, 1, x0 + 1, y1, "^");
  b.set(side === "left" ? x0 : x0 + 1, y1 + 1, "=");
}

function buildTavern(b: Builder) {
  walledRoom(b, { partition: true, cut: true });
  const mezzSide: "left" | "right" = b.chance(0.5) ? "left" : "right";
  const wantsMezz = b.has("mezzanine") || b.chance(0.45);
  if (wantsMezz) addMezzanine(b, mezzSide);

  // Bar counter along the back wall, with shelves and barrels behind it
  const len = b.int(4, 6);
  const cx0 = b.int(4, W - 5 - len);
  for (let x = cx0; x < cx0 + len; x++) b.add("counter", x, 3, { orient: 0 });
  for (let x = cx0; x < cx0 + len; x += 2) b.add(b.chance(0.6) ? "shelf" : "barrel", x, 1);
  b.add("barrel", cx0 + len, 1);
  b.add("barrel", cx0 - 1, 1);
  b.clear(cx0 - 1, 3);
  b.clear(cx0 + len, 3);
  for (let x = cx0; x < cx0 + len; x++) b.clear(x, 2);

  // Fireplace on the side opposite the mezzanine, with a rug in front
  const fireX = mezzSide === "left" ? W - 2 : 1;
  const fireY = b.int(5, 7);
  b.add("brazier", fireX, fireY, { label: "Chimenea (+2 CA)" });
  const rugX = mezzSide === "left" ? fireX - 2 : fireX + 1;
  for (let y = fireY - 1; y <= fireY + 1; y++) for (let x = rugX; x <= rugX + 1; x++) if (b.get(x, y) === ".") b.set(x, y, ",");

  b.scatter("table", b.n(6, 8), { x0: 2, y0: 5, x1: W - 3, y1: H - 3 }, 1);
  if (b.has("chandelier") || b.chance(0.55)) {
    b.add("chandelier", Math.floor(W / 2) + b.int(-1, 1), b.int(5, 6));
    if (W >= 20) {
      b.add("chandelier", fx(0.25), fy(0.6));
      b.add("chandelier", fx(0.75), fy(0.6));
    }
  }
  if (b.chance(0.4) || b.has("pillars")) b.scatter("pillar", b.n(2, 2), { x0: 4, y0: 5, x1: W - 5, y1: Math.max(7, H - 5) }, 2);
  b.scatter("barrel", b.n(1, 3), inner(), 1);
  if (b.has("crates")) b.scatter("crate", 2, inner(), 1);
}

function buildWarehouse(b: Builder) {
  walledRoom(b, { partition: false, cut: true });
  if (b.has("dock") || b.has("water")) {
    b.rect(1, 1, W - 2, 2, "w");
    const px = b.int(4, W - 6);
    b.rect(px, 1, px + 1, 2, ",");
  } else if (b.has("mezzanine") || b.chance(0.7)) {
    addMezzanine(b, "top");
    b.scatter("crate", 2, { x0: 2, y0: 1, x1: W - 3, y1: 2 }, 0, {}, (x, y) => b.get(x, y) === "^");
  }
  // Stacks of goods forming aisles
  const stacks = b.n(3, 5);
  for (let i = 0; i < stacks; i++) {
    const vertical = b.chance(0.5);
    const len = b.int(2, 3);
    const x = b.int(2, W - 4);
    const y = b.int(4, H - 5);
    for (let k = 0; k < len; k++) {
      const sx = vertical ? x : x + k;
      const sy = vertical ? y + k : y;
      b.add(b.chance(0.75) ? "crate" : "barrel", sx, sy);
    }
  }
  b.scatter("shelf", b.n(2, 3), { x0: 1, y0: 4, x1: 1, y1: H - 3 }, 0);
  b.scatter("shelf", b.n(1, 3), { x0: W - 2, y0: 4, x1: W - 2, y1: H - 3 }, 0);
  b.scatter("cart", 1, { x0: 3, y0: H - 4, x1: W - 4, y1: H - 3 }, 1, { orient: 0 });
  if (b.has("hay")) b.scatter("haystack", 2, inner(), 1);
}

function buildThroneRoom(b: Builder) {
  walledRoom(b, { partition: false, cut: false });
  const cx = Math.floor(W / 2);
  b.rect(cx - 3, 1, cx + 2, 2, "^");
  b.rect(cx - 1, 3, cx, 3, "=");
  b.add("throne", cx - 1, 1);
  b.add("brazier", cx - 3, 2);
  b.add("brazier", cx + 2, 2);
  for (let y = 4; y <= H - 2; y++) for (let x = cx - 1; x <= cx; x++) b.set(x, y, ",");
  for (let y = 4; y <= H - 2; y++) for (let x = cx - 1; x <= cx; x++) b.clear(x, y);
  const px = b.int(3, 4);
  for (let y = 4; y <= H - 3; y += 2) {
    b.add("pillar", px, y);
    b.add("pillar", W - 1 - px, y);
  }
  if (b.has("statues") || b.chance(0.6)) {
    b.scatter("statue", 2, { x0: 1, y0: 4, x1: 1, y1: H - 3 }, 1);
    b.scatter("statue", 2, { x0: W - 2, y0: 4, x1: W - 2, y1: H - 3 }, 1);
  }
  if (b.has("mezzanine") || b.chance(0.35)) {
    b.rect(1, 4, 1, H - 4, "^");
    b.set(1, H - 3, "=");
  }
  b.add("chandelier", cx - 1, 5);
  if (b.chance(0.5) || W >= 20) b.add("chandelier", cx, fy(0.66));
  b.scatter("table", b.n(0, 2), { x0: 2, y0: 5, x1: W - 3, y1: H - 3 }, 2);
}

function buildCrypt(b: Builder) {
  walledRoom(b, { partition: true, cut: true });
  const cx = Math.floor(W / 2);
  // Altar on a dais at the far end
  b.rect(cx - 2, 1, cx + 1, 1, "^");
  b.set(cx - 1, 2, "=");
  b.set(cx, 2, "=");
  b.add(b.has("altar") || b.chance(0.6) ? "altar" : "statue", cx - 1, 1);
  b.add("brazier", cx - 2, 1);
  b.add("brazier", cx + 1, 1);
  // Rows of sarcophagi
  const colA = b.int(3, 5);
  const colB = W - 1 - colA;
  const cols = [colA, colB];
  // Wide crypts get more rows of tombs, keeping the central aisle to the altar free
  if (W >= 20) for (const c of [colA + 4, colB - 4]) if (Math.abs(c - cx) >= 3) cols.push(c);
  for (let y = 4; y <= H - 4; y += 2) {
    for (const c of cols) if (b.chance(0.8)) b.add("sarcophagus", c, y, { orient: 1 });
  }
  b.scatter("pillar", b.n(2, 4), { x0: 2, y0: 3, x1: W - 3, y1: H - 4 }, 2);
  if (b.has("statues") || b.chance(0.4)) b.scatter("statue", 2, inner(), 2);
  for (let i = 0; i < b.n(2, 4); i++) {
    b.blob(b.int(2, W - 3), b.int(3, H - 3), b.int(2, 4), ":", (x, y) => b.get(x, y) === "." && !b.propAt(x, y));
  }
  if (b.has("chasm")) {
    const sy = b.int(fy(0.33), fy(0.5));
    for (let x = b.int(2, 4); x < W - b.int(3, 6); x++) {
      if (b.get(x, sy) === "." && !b.propAt(x, sy)) b.set(x, sy, "w");
      if (b.chance(0.4) && b.get(x, sy + 1) === "." && !b.propAt(x, sy + 1)) b.set(x, sy + 1, "w");
    }
  }
}

function carveRoom(b: Builder, x0: number, y0: number, x1: number, y1: number, c: BattlemapTerrainCode = ".") {
  b.rect(x0, y0, x1, y1, c);
  return { x: Math.floor((x0 + x1) / 2), y: Math.floor((y0 + y1) / 2), x0, y0, x1, y1 };
}

function carveCorridor(b: Builder, a: Coord, c: Coord, tile: BattlemapTerrainCode = ".") {
  let x = a.x;
  let y = a.y;
  const horizontalFirst = b.chance(0.5);
  const stepX = () => {
    while (x !== c.x) {
      for (let k = 0; k <= 1; k++) if (b.get(x, y + k) === "#" && y + k < H - 1) b.set(x, y + k, tile);
      x += Math.sign(c.x - x);
    }
  };
  const stepY = () => {
    while (y !== c.y) {
      for (let k = 0; k <= 1; k++) if (b.get(x + k, y) === "#" && x + k < W - 1) b.set(x + k, y, tile);
      y += Math.sign(c.y - y);
    }
  };
  if (horizontalFirst) {
    stepX();
    stepY();
  } else {
    stepY();
    stepX();
  }
}

function buildDungeon(b: Builder) {
  const ruins = b.has("ruins");
  b.rect(0, 0, W - 1, H - 1, ruins ? "g" : "#");
  if (ruins) {
    // Outdoor ruins: broken building shells on grass
    const rooms = [
      carveRoom(b, b.int(1, 3), H - 5, b.int(fx(0.69), fx(0.82)), H - 2),
      carveRoom(b, b.int(1, 4), 1, b.int(fx(0.4), fx(0.53)), b.int(fy(0.36), fy(0.45))),
      carveRoom(b, b.int(fx(0.6), fx(0.67)), 1, W - 2, b.int(fy(0.27), fy(0.45))),
    ];
    // Bigger ruins: more broken shells in the middle band
    for (let i = 0; i < Math.round(b.scale) - 1; i++) {
      const x0 = b.int(2, W - 8);
      const y0 = b.int(fy(0.3), fy(0.55));
      rooms.push(carveRoom(b, x0, y0, x0 + b.int(3, 5), Math.min(H - 6, y0 + b.int(2, 3))));
    }
    for (const r of rooms) {
      for (let x = r.x0 - 1; x <= r.x1 + 1; x++) {
        if (b.get(x, r.y0 - 1) === "g") b.set(x, r.y0 - 1, "#");
        if (b.get(x, r.y1 + 1) === "g") b.set(x, r.y1 + 1, "#");
      }
      for (let y = r.y0 - 1; y <= r.y1 + 1; y++) {
        if (b.get(r.x0 - 1, y) === "g") b.set(r.x0 - 1, y, "#");
        if (b.get(r.x1 + 1, y) === "g") b.set(r.x1 + 1, y, "#");
      }
    }
    // Erode the walls: gaps become rubble or grass
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (b.get(x, y) === "#" && b.chance(0.42)) b.set(x, y, b.chance(0.6) ? ":" : "g");
    b.scatter("statue", b.n(1, 2), inner(), 2, { label: "Estatua derribada (+5 CA)" });
    b.scatter("pillar", b.n(2, 4), inner(), 2);
    b.scatter("rock", b.n(2, 3), inner(), 2);
    b.scatter("bush", b.n(3, 5), inner(), 1);
    b.scatter("tree", b.n(1, 3), inner(), 2);
    if (b.has("ledge") || b.chance(0.4)) {
      const cells = b.blob(b.int(3, W - 4), b.int(2, 4), b.n(6, 9), "^", (x, y) => b.get(x, y) === "g" || b.get(x, y) === ".");
      const edge = cells.find((c) => b.get(c.x, c.y + 1) === "g" || b.get(c.x, c.y + 1) === ".");
      if (edge) b.set(edge.x, edge.y + 1, "=");
    }
    return;
  }
  // Classic dungeon: rooms joined by corridors
  const south = carveRoom(b, b.int(fx(0.2), fx(0.33)), H - 5, b.int(fx(0.6), fx(0.8)), H - 2);
  const north = carveRoom(b, b.int(fx(0.2), fx(0.4)), 1, b.int(fx(0.6), fx(0.8)), b.int(fy(0.27), fy(0.36)));
  const rooms = [south, north];
  if (b.chance(0.7)) rooms.push(carveRoom(b, 1, b.int(fy(0.36), fy(0.45)), b.int(fx(0.2), fx(0.27)), b.int(fy(0.64), fy(0.73))));
  if (b.chance(0.7)) rooms.push(carveRoom(b, W - 1 - b.int(fx(0.2), fx(0.27)), b.int(fy(0.36), fy(0.45)), W - 2, b.int(fy(0.64), fy(0.73))));
  // Big dungeons get a central hall between both ends
  if (b.scale > 1.5) rooms.push(carveRoom(b, fx(0.33), fy(0.4), fx(0.67), fy(0.62)));
  for (let i = 1; i < rooms.length; i++) carveCorridor(b, rooms[i - 1], rooms[i]);
  carveCorridor(b, south, north);
  b.set(Math.floor((south.x0 + south.x1) / 2), H - 1, ".");
  b.add("door", Math.floor((south.x0 + south.x1) / 2), H - 1);
  for (const r of rooms) {
    if ((r.x1 - r.x0) >= 5 && b.chance(0.6)) {
      b.add("pillar", r.x0 + 1, r.y0 + 1);
      b.add("pillar", r.x1 - 1, r.y0 + 1);
    }
  }
  b.scatter("crate", b.n(1, 3), inner(), 1);
  b.scatter("barrel", b.n(1, 2), inner(), 1);
  b.scatter("brazier", b.n(1, 2), inner(), 2);
  if (b.has("statues") || b.chance(0.35)) b.scatter("statue", 1, inner(), 2);
  if (b.has("rubble") || b.chance(0.5)) {
    b.blob(b.int(2, W - 3), b.int(3, H - 3), b.int(2, 4), ":", (x, y) => b.get(x, y) === "." && !b.propAt(x, y));
  }
  if (b.has("chasm") || b.has("water")) {
    const r = rooms[rooms.length - 1];
    b.blob(r.x, r.y, b.int(2, 4), b.has("chasm") ? "w" : "~", (x, y) => b.get(x, y) === "." && !b.propAt(x, y));
  }
}

function buildCave(b: Builder) {
  // Cellular automata cavern
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      b.set(x, y, edge || b.rng() < 0.42 ? "#" : ".");
    }
  for (let it = 0; it < 4; it++) {
    const next = b.t.map((row) => [...row]);
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        let walls = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && b.get(x + dx, y + dy) === "#") walls++;
        next[y][x] = walls >= 5 ? "#" : walls <= 2 ? "." : b.t[y][x];
      }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b.t[y][x] = next[y][x];
  }
  // Guarantee open pockets where each side starts
  b.rect(5, H - 3, W - 6, H - 2, ".");
  b.rect(5, 1, W - 6, 2, ".");
  // A raised ledge with a natural ramp
  if (b.has("ledge") || b.chance(0.6)) {
    const left = b.chance(0.5);
    const cells = b.blob(left ? b.int(2, 4) : b.int(W - 5, W - 3), b.int(2, fy(0.45)), b.n(6, 9), "^", (x, y) => b.get(x, y) === "." && y < H - 3);
    const edge = cells.find((c) => b.get(c.x, c.y + 1) === ".");
    if (edge) b.set(edge.x, edge.y + 1, "=");
  }
  const poolC = b.has("water") || b.chance(0.5);
  if (poolC) b.blob(b.int(3, W - 4), b.int(4, H - 5), b.n(3, 6), "~", (x, y) => b.get(x, y) === ".");
  if (b.has("chasm") || b.has("river")) b.blob(b.int(4, W - 5), b.int(fy(0.33), fy(0.6)), b.n(3, 5), "w", (x, y) => b.get(x, y) === ".");
  b.scatter("rock", b.n(3, 5), inner(), 1);
  b.blob(b.int(2, W - 3), b.int(3, H - 3), b.int(2, 4), ":", (x, y) => b.get(x, y) === ".");
  if (b.has("campfire")) b.scatter("campfire", 1, inner(), 2);
  if (b.has("crates") || b.has("barrels")) b.scatter("crate", 2, inner(), 1);
}

function buildStreet(b: Builder) {
  b.rect(0, 0, W - 1, H - 1, ".");
  // North-south road with a cross street
  const roadX0 = b.int(fx(0.33), fx(0.47));
  const roadX1 = roadX0 + b.int(2, 3);
  b.rect(roadX0, 0, roadX1, H - 1, ",");
  const crossY = b.int(fy(0.33), fy(0.55));
  if (b.chance(0.75)) b.rect(0, crossY, W - 1, crossY + 1, ",");
  // Buildings (roofs, height 2) filling the blocks, separated by narrow alleys
  const blocks = [
    { x0: 0, x1: roadX0 - 2 },
    { x0: roadX1 + 2, x1: W - 1 },
  ];
  for (const blk of blocks) {
    if (blk.x1 - blk.x0 < 1) continue;
    let y = 0;
    while (y < H) {
      const bh = b.int(2, 4);
      const y1 = Math.min(H - 1, y + bh - 1);
      let clash = false;
      for (let yy = y; yy <= y1; yy++) if (b.get(blk.x0, yy) === "," || b.get(blk.x1, yy) === ",") clash = true;
      if (!clash && b.chance(0.85)) b.rect(blk.x0, y, blk.x1, y1, "R");
      y = y1 + 1 + (b.chance(0.6) ? 1 : 0);
    }
  }
  // Ladders and stacked crates against some walls (ways up to the roofs)
  let ladders = 0;
  for (let tries = 0; tries < 60 && ladders < Math.round((b.has("roofs") ? 3 : 2) * Math.sqrt(b.scale)); tries++) {
    const x = b.int(1, W - 2);
    const y = b.int(1, H - 2);
    if (b.get(x, y) === "R" || !b.free(x, y)) continue;
    const nearRoof = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => b.get(x + dx, y + dy) === "R");
    if (!nearRoof) continue;
    b.add("ladder", x, y);
    ladders++;
  }
  const sideArea = { x0: 0, y0: 1, x1: W - 1, y1: H - 2 };
  const offRoad = (x: number, y: number) => b.get(x, y) === "." && !(x >= roadX0 && x <= roadX1);
  b.scatter("crate", b.n(2, 3), sideArea, 1, {}, offRoad);
  b.scatter("barrel", b.n(2, 3), sideArea, 1, {}, offRoad);
  if (b.has("stalls") || b.chance(0.5)) b.scatter("stall", b.n(2, 3), sideArea, 1, {}, (x, y) => b.get(x, y) !== "R");
  b.scatter("cart", 1, { x0: roadX0, y0: 2, x1: roadX1, y1: H - 4 }, 2, { orient: 1 });
  if (b.has("well") || b.chance(0.4)) b.scatter("well", 1, { x0: 0, y0: crossY - 1, x1: W - 1, y1: crossY + 2 }, 2, {}, (x, y) => b.get(x, y) !== "R");
  if (b.has("hay")) b.scatter("haystack", 2, sideArea, 1, {}, offRoad);
  for (let x = roadX0; x <= roadX1; x++) {
    b.clear(x, H - 2);
    b.clear(x, 1);
  }
}

function forestFloor(b: Builder) {
  b.rect(0, 0, W - 1, H - 1, "g");
  for (let i = 0; i < Math.round(5 * b.scale); i++) b.blob(b.int(1, W - 2), b.int(1, H - 2), b.int(3, 6), ".", (x, y) => b.get(x, y) === "g");
}

function winding(b: Builder, tile: BattlemapTerrainCode, width: number) {
  let x = b.int(5, W - 6);
  for (let y = H - 1; y >= 0; y--) {
    for (let k = 0; k < width; k++) if (b.get(x + k, y) !== "w") b.set(x + k, y, tile);
    if (b.chance(0.45)) x = Math.max(2, Math.min(W - 2 - width, x + b.pick([-1, 1])));
  }
}

function addStream(b: Builder, deep: boolean) {
  let y = b.int(fy(0.33), fy(0.55));
  for (let x = 0; x < W; x++) {
    b.set(x, y, deep ? "w" : "~");
    if (deep) {
      if (b.get(x, y - 1) !== "w") b.set(x, y - 1, "~");
      if (b.get(x, y + 1) !== "w") b.set(x, y + 1, "~");
    } else if (b.chance(0.4)) b.set(x, y + 1, "~");
    if (b.chance(0.3)) y = Math.max(fy(0.25), Math.min(fy(0.64), y + b.pick([-1, 1])));
  }
}

function buildForest(b: Builder) {
  forestFloor(b);
  if (b.has("river") || b.has("water") || b.chance(0.3)) addStream(b, b.has("river"));
  winding(b, ",", 2);
  // Path over deep water becomes a log bridge
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (b.get(x, y) === "w" && (b.get(x, y - 1) === "," || b.get(x, y + 1) === ",")) b.set(x, y, ",");
  if (b.has("ledge") || b.has("rocks") || b.chance(0.4)) {
    const left = b.chance(0.5);
    const cells = b.blob(left ? b.int(1, 3) : b.int(W - 4, W - 2), b.int(2, fy(0.64)), b.n(5, 8), "^", (x, y) => b.get(x, y) === "g" || b.get(x, y) === ".");
    const edge = cells.find((c) => ["g", "."].includes(b.get(c.x + (left ? 1 : -1), c.y)));
    if (edge) b.set(edge.x + (left ? 1 : -1), edge.y, "=");
  }
  const onGround = (x: number, y: number) => b.get(x, y) === "g" || b.get(x, y) === ".";
  b.scatter("tree", b.n(12, 17), { x0: 0, y0: 0, x1: W - 1, y1: H - 1 }, 1, {}, onGround);
  b.scatter("bush", b.n(5, 8), inner(), 0, {}, onGround);
  b.scatter("rock", b.n(2, 4), inner(), 1, {}, onGround);
  b.scatter("log", b.n(1, 2), inner(), 1, { orient: b.chance(0.5) ? 0 : 1 }, onGround);
  if (b.has("campfire")) b.scatter("campfire", 1, { x0: 4, y0: 4, x1: W - 5, y1: H - 5 }, 2);
  if (b.has("carts")) b.scatter("cart", 1, inner(), 2, { orient: 1 }, (x, y) => b.get(x, y) === ",");
}

function buildCamp(b: Builder) {
  forestFloor(b);
  const cx = Math.floor(W / 2) + b.int(-1, 0);
  const cy = Math.floor(H / 2) + b.int(-1, 0);
  const R = 4.2 * Math.sqrt(b.scale);
  for (let y = cy - Math.ceil(R); y <= cy + Math.ceil(R); y++)
    for (let x = cx - Math.ceil(R); x <= cx + Math.ceil(R); x++) if (Math.hypot(x - cx, (y - cy) * 1.3) < R) b.set(x, y, ".");
  b.add("campfire", cx, cy);
  for (let a = 0; a < 4; a++) {
    const ang = (a / 4) * Math.PI * 2 + b.rng();
    b.add("log", Math.round(cx + Math.cos(ang) * 2), Math.round(cy + Math.sin(ang) * 1.6), { orient: Math.abs(Math.cos(ang)) > 0.6 ? 1 : 0 });
  }
  const tents = b.n(3, 5);
  for (let i = 0; i < tents; i++) {
    const ang = (i / tents) * Math.PI * 2 + b.rng() * 0.5;
    b.add("tent", Math.round(cx + Math.cos(ang) * R * 1.07), Math.round(cy + Math.sin(ang) * R * 0.81));
  }
  b.scatter("crate", b.n(1, 3), inner(), 1);
  b.scatter("barrel", b.n(1, 2), inner(), 1);
  if (b.has("carts") || b.chance(0.6)) b.scatter("cart", 1, inner(), 2, { orient: 0 });
  const outside = (x: number, y: number) => Math.hypot(x - cx, (y - cy) * 1.3) > R + 1.3;
  b.scatter("tree", b.n(8, 12), { x0: 0, y0: 0, x1: W - 1, y1: H - 1 }, 1, {}, outside);
  b.scatter("bush", b.n(3, 6), inner(), 0, {}, outside);
}

function buildBridge(b: Builder) {
  forestFloor(b);
  const ry = b.int(fy(0.33), fy(0.42));
  b.rect(0, ry, W - 1, ry + 1, "w");
  b.rect(0, ry - 1, W - 1, ry - 1, "~");
  b.rect(0, ry + 2, W - 1, ry + 2, "~");
  for (let x = 0; x < W; x++) {
    if (b.chance(0.35)) b.set(x, ry - 2, "~");
    if (b.chance(0.35)) b.set(x, ry + 3, "~");
  }
  const bx = b.int(5, W - 7);
  b.rect(bx, ry - 2, bx + 1, ry + 3, ",");
  for (let y = 0; y < H; y++) {
    if (b.get(bx, y) === "g" || b.get(bx, y) === ".") b.set(bx, y, ",");
    if (b.get(bx + 1, y) === "g" || b.get(bx + 1, y) === ".") b.set(bx + 1, y, ",");
    b.clear(bx, y);
    b.clear(bx + 1, y);
  }
  if (b.chance(0.5)) {
    const sx = bx < W / 2 ? b.int(bx + 4, W - 2) : b.int(1, bx - 3);
    b.set(sx, ry, "~");
    b.set(sx, ry + 1, "~");
  }
  const dry = (x: number, y: number) => b.get(x, y) === "g" || b.get(x, y) === ".";
  b.scatter("tree", b.n(7, 10), { x0: 0, y0: 0, x1: W - 1, y1: H - 1 }, 1, {}, dry);
  b.scatter("rock", b.n(3, 5), inner(), 1, {}, dry);
  b.scatter("bush", b.n(3, 5), inner(), 0, {}, dry);
  b.scatter("cart", 1, { x0: bx - 3, y0: ry + 4, x1: bx + 4, y1: H - 2 }, 1, { orient: 1 }, dry);
  b.scatter("crate", b.int(1, 2), { x0: bx - 3, y0: 0, x1: bx + 4, y1: ry - 3 }, 1, {}, dry);
}

const BUILDERS: Record<BattlemapBiome, (b: Builder) => void> = {
  tavern: buildTavern,
  warehouse: buildWarehouse,
  throne: buildThroneRoom,
  crypt: buildCrypt,
  dungeon: buildDungeon,
  cave: buildCave,
  street: buildStreet,
  forest: buildForest,
  camp: buildCamp,
  bridge: buildBridge,
};

// ─── Validation & repair ────────────────────────────────────────────────────

function asState(b: Builder, biome: BattlemapBiome): BattlemapState {
  return {
    biome,
    cols: b.w,
    rows: b.h,
    tileSizeFt: 5,
    props: b.props,
    terrain: b.t.map((row) => row.join("")),
  };
}

function groundWalkable(map: BattlemapState, x: number, y: number) {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return false;
  const c = (map.terrain?.[y]?.[x] ?? ".") as BattlemapTerrainCode;
  if (!TERRAIN_INFO[c].walkable) return false;
  return !map.props.some((p) => p.x === x && p.y === y && p.blocksMovement);
}

/** Tiles reachable on foot from a start tile, honouring heights, stairs and ladders. */
export function floodReachable(map: BattlemapState, start: Coord): Set<string> {
  const seen = new Set<string>([`${start.x},${start.y}`]);
  const queue: Coord[] = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const n = { x: cur.x + dx, y: cur.y + dy };
        const k = `${n.x},${n.y}`;
        if (seen.has(k) || !groundWalkable(map, n.x, n.y)) continue;
        if (!canStepBetween(map, cur, n)) continue;
        if (dx && dy && (!groundWalkable(map, cur.x + dx, cur.y) && !groundWalkable(map, cur.x, cur.y + dy))) continue;
        seen.add(k);
        queue.push(n);
      }
  }
  return seen;
}

function pickSpawns(map: BattlemapState, side: "south" | "north", count: number): Coord[] {
  const cx = (map.cols - 1) / 2;
  const candidates: Array<Coord & { score: number }> = [];
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      if (!groundWalkable(map, x, y) || groundElevationAt(map, x, y) !== 0) continue;
      const c = (map.terrain?.[y]?.[x] ?? ".") as BattlemapTerrainCode;
      if (c === "~" || c === "=") continue;
      const depth = side === "south" ? map.rows - 1 - y : y;
      candidates.push({ x, y, score: depth * 3 + Math.abs(x - cx) * 0.6 });
    }
  candidates.sort((a, b) => a.score - b.score);
  const chosen: Coord[] = [];
  for (const c of candidates) {
    if (chosen.length >= count) break;
    if (side === "north" && chosen.some((o) => Math.max(Math.abs(o.x - c.x), Math.abs(o.y - c.y)) < 2) && chosen.length < count - 2) continue;
    chosen.push({ x: c.x, y: c.y });
  }
  return chosen;
}

function repairConnectivity(b: Builder, from: Coord, to: Coord, biome: BattlemapBiome) {
  const carve: BattlemapTerrainCode = biome === "cave" || b.has("ruins") ? ":" : ".";
  let x = from.x;
  let y = from.y;
  const visit = () => {
    const c = b.get(x, y);
    if (!TERRAIN_INFO[c].walkable) b.set(x, y, c === "w" ? "," : carve);
    else if (c === "^" || c === "R") b.set(x, y, "=");
    const idx = b.props.findIndex((p) => p.x === x && p.y === y && p.blocksMovement);
    if (idx >= 0) b.props.splice(idx, 1);
  };
  while (y !== to.y) {
    y += Math.sign(to.y - y);
    visit();
  }
  while (x !== to.x) {
    x += Math.sign(to.x - x);
    visit();
  }
}

function coverNear(map: BattlemapState, at: Coord, radius: number) {
  return map.props.filter(
    (p) => p.cover !== "none" && Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y)) <= radius
  ).length;
}

const COVER_PROP: Record<BattlemapBiome, BattlemapPropType> = {
  tavern: "table",
  warehouse: "crate",
  throne: "pillar",
  crypt: "sarcophagus",
  dungeon: "crate",
  cave: "rock",
  street: "crate",
  forest: "rock",
  camp: "crate",
  bridge: "rock",
};

// ─── Public API ─────────────────────────────────────────────────────────────

export interface GenerateMapOptions {
  locationName: string;
  biome: BattlemapBiome;
  features?: string[];
  area?: string;
  legacyPropTypes?: BattlemapPropType[];
  memory?: BattlemapMemory | null;
  title?: string;
  /** Forces a size; otherwise it comes from the place and the number of combatants. */
  size?: MapSize;
  /** Everyone in the fight (player, allies and enemies): crowds need room. */
  combatantCount?: number;
}

const SIZE_ORDER: MapSize[] = ["small", "medium", "large", "huge"];

/** How big the battlefield is: a cell is small, a temple courtyard large, a battlefield huge. */
export function chooseMapSize(opts: Pick<GenerateMapOptions, "locationName" | "biome" | "features" | "area" | "combatantCount">): MapSize {
  const text = ` ${opts.locationName} ${opts.area || ""} ${(opts.features || []).join(" ")} `.toLowerCase();
  let size: MapSize =
    opts.biome === "forest" || opts.biome === "camp" || opts.biome === "bridge" ? "large" : "medium";
  if (/enorme|inmens|vast|gigant|colosal|campo de batalla|ej[eé]rcito|fortaleza|ciudadela|coliseo|anfiteatro/.test(text)) size = "huge";
  else if (/patio|plaza|sal[oó]n|nave |gran |grande|templo|catedral|explanada|claro|campamento|mercado|puerto|muelle|caverna|ruinas|cementerio|bosque|jard[ií]n|establo|granero|cuartel/.test(text)) size = "large";
  else if (/habitaci[oó]n|cuarto|celda|pasillo|callej[oó]n|choza|caba[nñ]a|despacho|bodega|t[uú]nel|alcoba|camarote/.test(text)) size = "small";
  // Crowds need room to move
  const n = opts.combatantCount ?? 0;
  const atLeast = (min: MapSize) => {
    if (SIZE_ORDER.indexOf(size) < SIZE_ORDER.indexOf(min)) size = min;
  };
  if (n >= 12) atLeast("huge");
  else if (n >= 7) atLeast("large");
  else if (n >= 5) atLeast("medium");
  return size;
}

function transform(b: Builder, mirrorX: boolean, mirrorY: boolean, spawns: { player: Coord[]; enemy: Coord[] }) {
  const mx = (x: number) => (mirrorX ? b.w - 1 - x : x);
  const my = (y: number) => (mirrorY ? b.h - 1 - y : y);
  const rows = b.t.map((r) => [...r]);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) b.t[my(y)][mx(x)] = rows[y][x];
  for (const p of b.props) {
    p.x = mx(p.x);
    p.y = my(p.y);
  }
  for (const list of [spawns.player, spawns.enemy]) for (const s of list) {
    s.x = mx(s.x);
    s.y = my(s.y);
  }
}

export function generateTacticalMap(opts: GenerateMapOptions): BattlemapState {
  const mapKey = buildMapKey(opts.locationName, opts.biome, opts.area);
  const flags = parseMapFeatures(opts.features, `${opts.locationName} ${opts.area || ""}`, opts.legacyPropTypes);
  const size = opts.size ?? chooseMapSize(opts);
  W = MAP_SIZES[size].w;
  H = MAP_SIZES[size].h;
  // Same place and same size: same map
  const baseSeed = hashString(size === "medium" ? mapKey : `${mapKey}|${size}`);
  const enemySpawnCount = Math.round(8 * ((W * H) / (BASE_W * BASE_H)));

  let best: { b: Builder; spawns: { player: Coord[]; enemy: Coord[] }; seed: number } | null = null;

  for (let attempt = 0; attempt < 6; attempt++) {
    const seed = (baseSeed + attempt * 7919) >>> 0;
    const rng = mulberry32(seed);
    const b = new Builder(rng, flags, "#");
    BUILDERS[opts.biome](b);

    let state = asState(b, opts.biome);
    const player = pickSpawns(state, "south", 6);
    const enemy = pickSpawns(state, "north", enemySpawnCount);
    if (player.length < 2 || enemy.length < 2) continue;

    // Every enemy spawn must be reachable on foot from the player's start
    let reach = floodReachable(state, player[0]);
    for (const e of enemy) {
      if (!reach.has(`${e.x},${e.y}`)) {
        repairConnectivity(b, player[0], e, opts.biome);
        state = asState(b, opts.biome);
        reach = floodReachable(state, player[0]);
      }
    }
    const reachableEnemy = enemy.filter((e) => reach.has(`${e.x},${e.y}`));
    const reachablePlayer = player.filter((p) => reach.has(`${p.x},${p.y}`));
    if (reachableEnemy.length < 2 || reachablePlayer.length < 2) continue;

    // Both sides need something to hide behind
    for (const anchor of [reachablePlayer[0], reachableEnemy[0]]) {
      let guard = 0;
      while (coverNear(state, anchor, 4) < 2 && guard++ < 3) {
        b.scatter(COVER_PROP[opts.biome], 1, {
          x0: Math.max(1, anchor.x - 4),
          y0: Math.max(1, anchor.y - 4),
          x1: Math.min(W - 2, anchor.x + 4),
          y1: Math.min(H - 2, anchor.y + 4),
        }, 1, {}, (x, y) => !reachablePlayer.concat(reachableEnemy).some((s) => s.x === x && s.y === y));
        state = asState(b, opts.biome);
      }
    }
    // A prop added for cover must never cut the path between both sides
    reach = floodReachable(state, reachablePlayer[0]);
    if (!reachableEnemy.some((e) => reach.has(`${e.x},${e.y}`))) continue;

    best = { b, spawns: { player: reachablePlayer, enemy: reachableEnemy.filter((e) => reach.has(`${e.x},${e.y}`)) }, seed };
    break;
  }

  if (!best) {
    // Extremely unlikely: fall back to an open room so combat can always start
    const b = new Builder(mulberry32(baseSeed), flags, "#");
    walledRoom(b);
    b.scatter(COVER_PROP[opts.biome], 6, inner(), 2);
    const state = asState(b, opts.biome);
    best = { b, spawns: { player: pickSpawns(state, "south", 6), enemy: pickSpawns(state, "north", enemySpawnCount) }, seed: baseSeed };
  }

  const { b, spawns, seed } = best;
  const trng = mulberry32(seed ^ 0x9e3779b9);
  transform(b, trng() < 0.5, opts.biome !== "throne" && opts.biome !== "crypt" && trng() < 0.25, spawns);

  const basePropIds = b.props.map((p) => p.id);
  const removed = new Set(opts.memory?.removedPropIds || []);
  const props = b.props.filter((p) => !removed.has(p.id));

  const areaLabel = opts.area?.trim();
  return {
    biome: opts.biome,
    cols: b.w,
    rows: b.h,
    tileSizeFt: 5,
    props,
    surfaces: (opts.memory?.surfaces || []).map((s) => ({ ...s })),
    terrain: b.t.map((row) => row.join("")),
    title: opts.title || (areaLabel ? `${opts.locationName} — ${areaLabel}` : opts.locationName),
    mapKey,
    seed,
    areaName: areaLabel || undefined,
    features: opts.features?.length ? [...opts.features] : undefined,
    mapSize: size,
    basePropIds,
    spawns,
  };
}

/** What a place should remember after a fight: destroyed props and lasting marks on the floor. */
export function extractMapMemory(map: BattlemapState, previous?: BattlemapMemory | null): BattlemapMemory {
  const present = new Set(map.props.map((p) => p.id));
  const removed = new Set(previous?.removedPropIds || []);
  for (const id of map.basePropIds || []) if (!present.has(id)) removed.add(id);
  const surfaces = (map.surfaces || [])
    .filter((s) => s.type === "fire" || s.type === "scorch" || s.type === "blood" || s.type === "difficult")
    .map((s) => ({ ...s, type: s.type === "fire" ? ("scorch" as const) : s.type }))
    .slice(-40);
  return { removedPropIds: [...removed], surfaces };
}
