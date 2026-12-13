import {
  BattlemapBiome,
  BattlemapMemory,
  BattlemapProp,
  BattlemapPropType,
  BattlemapState,
  Combatant,
  CombatState,
  CombatZone,
  InventoryItem,
} from "@/types/game";
import {
  canStepBetween,
  groundElevationAt,
  normalizeMapText,
  PROP_CATALOG,
  propTags,
  TAG_LABELS,
  terrainAt,
  terrainInfoAt,
  tileMoveCost,
  unitElevationAt,
} from "./battlemapCore";
import { floodReachable, generateTacticalMap } from "./mapgen";

export { makeProp, unitElevationAt, groundElevationAt, terrainAt } from "./battlemapCore";

export const TILE_SIZE_FT = 5;

export const BIOME_LABELS: Record<BattlemapBiome, string> = {
  tavern: "Taberna / Posada",
  warehouse: "Almacén / Altillo",
  street: "Callejón / Villa",
  forest: "Claro de Bosque",
  dungeon: "Mazmorra de Piedra",
  crypt: "Cripta / Catacumbas",
  cave: "Caverna Subterránea",
  camp: "Campamento Nocturno",
  throne: "Salón Señorial",
  bridge: "Puente / Río",
};

export interface GridCoord {
  x: number;
  y: number;
}

export interface WeaponRangeInfo {
  meleeFt: number;
  normalFt: number;
  longFt: number;
  isRanged: boolean;
  isThrown: boolean;
  label: string;
}

export function tileDistanceFt(a: GridCoord, b: GridCoord): number {
  const dx = Math.abs(a.x - b.x);
  const dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) * TILE_SIZE_FT;
}

export function getWeaponRangeInfo(item?: InventoryItem): WeaponRangeInfo {
  if (!item) {
    return {
      meleeFt: 5,
      normalFt: 5,
      longFt: 5,
      isRanged: false,
      isThrown: false,
      label: "5 pies (Cuerpo a cuerpo)",
    };
  }
  const text = `${item.name} ${item.description}`.toLowerCase();

  if (/\b(arco largo|longbow)\b/.test(text)) {
    return {
      meleeFt: 0,
      normalFt: 150,
      longFt: 600,
      isRanged: true,
      isThrown: false,
      label: "150/600 pies (Distancia)",
    };
  }
  if (/\b(ballesta pesada|heavy crossbow)\b/.test(text)) {
    return {
      meleeFt: 0,
      normalFt: 100,
      longFt: 400,
      isRanged: true,
      isThrown: false,
      label: "100/400 pies (Distancia)",
    };
  }
  if (/\b(arco|ballesta|bow|crossbow)\b/.test(text)) {
    return {
      meleeFt: 0,
      normalFt: 80,
      longFt: 320,
      isRanged: true,
      isThrown: false,
      label: "80/320 pies (Distancia)",
    };
  }
  if (/\b(honda|sling)\b/.test(text)) {
    return {
      meleeFt: 0,
      normalFt: 30,
      longFt: 120,
      isRanged: true,
      isThrown: false,
      label: "30/120 pies (Distancia)",
    };
  }
  if (/\b(alabarda|guja|pica|látigo|latigo|glaive|halberd|pike|whip)\b/.test(text)) {
    return {
      meleeFt: 10,
      normalFt: 10,
      longFt: 10,
      isRanged: false,
      isThrown: false,
      label: "10 pies (Alcance)",
    };
  }
  if (/\b(jabalina|javelin)\b/.test(text)) {
    return {
      meleeFt: 5,
      normalFt: 30,
      longFt: 120,
      isRanged: false,
      isThrown: true,
      label: "5 pies CaC / 30 pies arrojadiza",
    };
  }
  if (/\b(daga|hacha de mano|lanza|cuchillo|dagger|handaxe|spear|dardo)\b/.test(text)) {
    return {
      meleeFt: 5,
      normalFt: 20,
      longFt: 60,
      isRanged: false,
      isThrown: true,
      label: "5 pies CaC / 20 pies arrojadiza",
    };
  }
  return {
    meleeFt: 5,
    normalFt: 5,
    longFt: 5,
    isRanged: false,
    isThrown: false,
    label: "5 pies (Cuerpo a cuerpo)",
  };
}

export function inferBiomeFromLocation(locationName: string): BattlemapBiome {
  const loc = (locationName || "").toLowerCase();
  if (/taberna|posada|cantina|mesón|meson|bar|yunque/.test(loc)) return "tavern";
  if (/almac[eé]n|altillo|muelle|bodega|dep[oó]sito|puerto|hangar/.test(loc)) return "warehouse";
  if (/puente|r[ií]o|vado|arroyo|canal/.test(loc)) return "bridge";
  if (/cripta|tumba|cementerio|catacumba|mausoleo|templo/.test(loc)) return "crypt";
  if (/cueva|caverna|mina|gruta|subterr/.test(loc)) return "cave";
  if (/mazmorra|calabozo|torre|ruina|fortaleza|castillo/.test(loc)) return "dungeon";
  if (/sal[oó]n|trono|palacio|mansion|mansi[oó]n|corte/.test(loc)) return "throne";
  if (/campamento|hoguera|vivac/.test(loc)) return "camp";
  if (/bosque|camino|sendero|selva|monta[nñ]a|claro|pradera/.test(loc)) return "forest";
  if (/calle|callej[oó]n|plaza|mercado|distrito|ciudad|villa|barrio/.test(loc)) return "street";
  return "dungeon";
}

export interface ProceduralMapOptions {
  features?: string[];
  area?: string;
  memory?: BattlemapMemory | null;
  size?: "small" | "medium" | "large" | "huge";
  combatantCount?: number;
}

/**
 * Builds the tactical map for a place. Coordinates from the AI (legacy `customProps`) are no longer
 * trusted for layout: only their types are read as hints of what the place contains.
 */
export function generateProceduralBattlemap(
  locationName: string,
  explicitBiome?: BattlemapBiome,
  customProps?: Array<{
    type: BattlemapPropType;
    x: number;
    y: number;
    label?: string;
  }>,
  options: ProceduralMapOptions = {}
): BattlemapState {
  const biome = explicitBiome || inferBiomeFromLocation(locationName);
  return generateTacticalMap({
    locationName: locationName || BIOME_LABELS[biome],
    biome,
    features: options.features,
    area: options.area,
    memory: options.memory,
    size: options.size,
    combatantCount: options.combatantCount,
    legacyPropTypes: (customProps || []).map((p) => p.type),
  });
}

export function isTileBlocked(
  map: BattlemapState,
  combatants: Combatant[],
  x: number,
  y: number,
  ignoreCombatantId?: string
): boolean {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return true;
  if (!terrainInfoAt(map, x, y).walkable) return true;
  if (map.props.some((p) => p.blocksMovement && p.x === x && p.y === y)) {
    return true;
  }
  if (
    combatants.some(
      (c) =>
        c.id !== ignoreCombatantId &&
        c.currentHp > 0 &&
        c.x === x &&
        c.y === y
    )
  ) {
    return true;
  }
  return false;
}

/** Terrain or a blocking prop (ignores units): used for diagonal corner-cutting checks. */
function isStaticBlocked(map: BattlemapState, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return true;
  if (!terrainInfoAt(map, x, y).walkable) return true;
  return map.props.some((p) => p.blocksMovement && p.x === x && p.y === y);
}

/**
 * A free tile around an anchor ("en corro alrededor del altar"): the closest ring first, and inside
 * a ring the spot farthest from those already standing there, so a group forms a circle instead of
 * a line. Only tiles the player can walk to count.
 */
export function ringTileAround(
  map: BattlemapState,
  combatants: Combatant[],
  centre: GridCoord,
  unit: Combatant,
  reachable: Set<string> | null,
  maxRing = 5
): GridCoord | null {
  const mates = combatants.filter(
    (c) => c.id !== unit.id && c.anchor && unit.anchor && c.anchor === unit.anchor && c.x !== undefined && c.y !== undefined
  );
  let best: GridCoord | null = null;
  let bestScore = Infinity;
  for (let dy = -maxRing; dy <= maxRing; dy++) {
    for (let dx = -maxRing; dx <= maxRing; dx++) {
      const x = centre.x + dx;
      const y = centre.y + dy;
      if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) continue;
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (ring === 0) continue;
      if (isTileBlocked(map, combatants, x, y, unit.id)) continue;
      if (reachable && !reachable.has(`${x},${y}`)) continue;
      const spacing = mates.length
        ? Math.min(...mates.map((m) => Math.max(Math.abs(m.x! - x), Math.abs(m.y! - y))))
        : 3;
      const score = ring * 100 + Math.hypot(dx, dy) - Math.min(spacing, 3) * 20;
      if (score < bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

export function findNearestOpenTile(
  map: BattlemapState,
  combatants: Combatant[],
  prefX: number,
  prefY: number,
  ignoreCombatantId?: string,
  options: { sameElevationAs?: number } = {}
): GridCoord {
  const clampedX = Math.max(0, Math.min(map.cols - 1, Math.round(prefX)));
  const clampedY = Math.max(0, Math.min(map.rows - 1, Math.round(prefY)));
  const ok = (x: number, y: number) =>
    !isTileBlocked(map, combatants, x, y, ignoreCombatantId) &&
    (options.sameElevationAs === undefined || groundElevationAt(map, x, y) === options.sameElevationAs);
  if (ok(clampedX, clampedY)) {
    return { x: clampedX, y: clampedY };
  }
  for (let radius = 1; radius <= Math.max(map.cols, map.rows); radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const nx = clampedX + dx;
        const ny = clampedY + dy;
        if (ok(nx, ny)) {
          return { x: nx, y: ny };
        }
      }
    }
  }
  if (options.sameElevationAs !== undefined) {
    return findNearestOpenTile(map, combatants, prefX, prefY, ignoreCombatantId);
  }
  return { x: clampedX, y: clampedY };
}

export function syncZoneFromGrid(combat: CombatState, unit: Combatant): CombatZone {
  if (typeof unit.x !== "number" || typeof unit.y !== "number") return unit.zone;
  const opposingKind = unit.kind === "enemy" ? ["player", "companion"] : ["enemy"];
  const foes = combat.combatants.filter(
    (c) =>
      opposingKind.includes(c.kind) &&
      c.currentHp > 0 &&
      typeof c.x === "number" &&
      typeof c.y === "number"
  );
  if (foes.length === 0) return unit.zone;
  const minDist = Math.min(
    ...foes.map((f) => tileDistanceFt({ x: unit.x!, y: unit.y! }, { x: f.x!, y: f.y! }))
  );
  if (minDist <= 5) return "melee";
  if (minDist <= 25) return "near";
  return "far";
}

const RANGED_UNIT_RE = /\b(arquer|ballester|tirador|honder|arco|ballesta|honda|francotirador|lanzador)/i;

export function isRangedCombatant(unit: Combatant): boolean {
  return RANGED_UNIT_RE.test(`${unit.name} ${unit.notes || ""}`);
}

/** Recomputes a unit's height from where it stands (terrain + perch). */
export function refreshUnitElevation(map: BattlemapState, unit: Combatant): void {
  if (typeof unit.x === "number" && typeof unit.y === "number") {
    unit.elevation = unitElevationAt(map, unit.x, unit.y);
  }
}

export function ensureBattlemapAndPositions(
  combat: CombatState,
  locationName: string
): CombatState {
  if (!combat.active) return combat;
  const next = structuredClone(combat);
  if (!next.battlemap) {
    next.battlemap = generateProceduralBattlemap(locationName);
  }
  const map = next.battlemap;
  const spawns = map.spawns;

  const player = next.combatants.find((c) => c.kind === "player");
  if (player && (typeof player.x !== "number" || typeof player.y !== "number")) {
    const pref = spawns?.player[0] ?? { x: Math.floor(map.cols / 2), y: map.rows - 3 };
    const pos = findNearestOpenTile(map, next.combatants, pref.x, pref.y, player.id);
    player.x = pos.x;
    player.y = pos.y;
  }

  const px = player?.x ?? Math.floor(map.cols / 2);
  const py = player?.y ?? map.rows - 3;
  const playerGround = groundElevationAt(map, px, py);
  const reachable = map.terrain ? floodReachable(map, { x: px, y: py }) : null;

  let allyIdx = 0;
  let enemyIdx = 0;

  for (const unit of next.combatants) {
    if (unit.kind === "player") continue;
    if (typeof unit.x === "number" && typeof unit.y === "number") continue;

    if (unit.kind === "companion") {
      const pref = spawns?.player[1 + allyIdx] ?? { x: px + (allyIdx % 2 === 0 ? -2 : 2), y: py };
      const pos = findNearestOpenTile(map, next.combatants, pref.x, pref.y, unit.id, { sameElevationAs: playerGround });
      unit.x = pos.x;
      unit.y = pos.y;
      allyIdx++;
      continue;
    }

    let pos: GridCoord | null = null;
    // Units that belong somewhere ("around the altar") gather there, filling the ring around it
    const anchorTiles = unit.anchor ? resolveMapTargetTiles(map, unit.anchor) : [];
    if (anchorTiles.length) {
      const centre = nearestTile(anchorTiles, { x: Math.floor(map.cols / 2), y: Math.floor(map.rows / 2) }) ?? anchorTiles[0];
      pos = ringTileAround(map, next.combatants, centre, unit, reachable);
    }
    if (pos) {
      // placed by its anchor
    } else if (unit.zone === "melee") {
      pos = findNearestOpenTile(map, next.combatants, px, py - 1, unit.id, { sameElevationAs: playerGround });
    } else if (spawns && reachable) {
      // Archers like high ground they can actually reach; everyone else takes the far side
      const high =
        isRangedCombatant(unit) &&
        [...reachable]
          .map((k) => {
            const [x, y] = k.split(",").map(Number);
            return { x, y };
          })
          .filter(
            (c) =>
              groundElevationAt(map, c.x, c.y) > playerGround &&
              tileDistanceFt(c, { x: px, y: py }) >= 20 &&
              !isTileBlocked(map, next.combatants, c.x, c.y, unit.id)
          )
          .sort((a, b) => a.y - b.y || a.x - b.x)[0];
      if (high) {
        pos = high;
      } else if (unit.zone === "near") {
        // "Media distancia" grows with the battlefield: 15-25 ft on a tavern map, ~25-45 ft in a vast cave
        const spread = Math.sqrt((map.cols * map.rows) / 192);
        const nearMin = Math.round((15 * spread) / 5) * 5;
        const nearMax = Math.round((25 * spread) / 5) * 5;
        const ring = [...reachable]
          .map((k) => {
            const [x, y] = k.split(",").map(Number);
            return { x, y, d: tileDistanceFt({ x, y }, { x: px, y: py }) };
          })
          .filter(
            (c) =>
              c.d >= nearMin &&
              c.d <= nearMax &&
              c.y < py &&
              groundElevationAt(map, c.x, c.y) === playerGround &&
              !isTileBlocked(map, next.combatants, c.x, c.y, unit.id)
          )
          .sort((a, b) => a.d - b.d || Math.abs(a.x - px) - Math.abs(b.x - px));
        pos = ring[(enemyIdx * 3) % Math.max(1, ring.length)] ?? null;
      } else {
        const sp = spawns.enemy[enemyIdx % spawns.enemy.length];
        pos = findNearestOpenTile(map, next.combatants, sp.x, sp.y, unit.id);
      }
    }
    if (!pos) {
      const distRows = unit.zone === "melee" ? 1 : unit.zone === "near" ? 3 : 5;
      const spreadX = (enemyIdx % 2 === 0 ? 1 : -1) * Math.ceil(enemyIdx / 2) * 2;
      pos = findNearestOpenTile(
        map,
        next.combatants,
        Math.max(1, Math.min(map.cols - 2, px + spreadX)),
        Math.max(1, py - distRows),
        unit.id
      );
    }
    unit.x = pos.x;
    unit.y = pos.y;
    enemyIdx++;
  }

  for (const unit of next.combatants) {
    refreshUnitElevation(map, unit);
  }

  return next;
}

export function getThreateningEnemiesAt(
  combatants: Combatant[],
  x: number,
  y: number
): Combatant[] {
  return combatants.filter(
    (c) =>
      c.kind === "enemy" &&
      c.currentHp > 0 &&
      !c.surprised &&
      !c.reactionUsed &&
      typeof c.x === "number" &&
      typeof c.y === "number" &&
      tileDistanceFt({ x, y }, { x: c.x, y: c.y }) <= 5
  );
}

export interface GridPathResult {
  reachable: boolean;
  path: GridCoord[];
  steps: number;
  feetCost: number;
  provokesAoO: boolean;
  aooEnemies: Combatant[];
}

const DIRS_8: GridCoord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: -1 },
  { x: 1, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];

/** Neighbours a unit can walk to from `cur`, with the movement cost (in squares) of entering each. */
function walkableNeighbours(
  map: BattlemapState,
  combatants: Combatant[],
  moverId: string,
  cur: GridCoord
): Array<GridCoord & { cost: number }> {
  const out: Array<GridCoord & { cost: number }> = [];
  for (const d of DIRS_8) {
    const nx = cur.x + d.x;
    const ny = cur.y + d.y;
    if (isTileBlocked(map, combatants, nx, ny, moverId)) continue;
    // Prevent diagonal corner-cutting through two adjacent blocking walls/props
    if (d.x !== 0 && d.y !== 0) {
      if (isStaticBlocked(map, cur.x + d.x, cur.y) && isStaticBlocked(map, cur.x, cur.y + d.y)) continue;
    }
    if (!canStepBetween(map, cur, { x: nx, y: ny })) continue;
    out.push({ x: nx, y: ny, cost: tileMoveCost(map, nx, ny) });
  }
  return out;
}

export function findGridPath(params: {
  map: BattlemapState;
  combatants: Combatant[];
  moverId: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  maxSteps: number;
  disengaged?: boolean;
  allowStopAdjacent?: boolean;
}): GridPathResult {
  const {
    map,
    combatants,
    moverId,
    startX,
    startY,
    targetX,
    targetY,
    maxSteps,
    disengaged = false,
    allowStopAdjacent = false,
  } = params;

  if (startX === targetX && startY === targetY) {
    return { reachable: true, path: [{ x: startX, y: startY }], steps: 0, feetCost: 0, provokesAoO: false, aooEnemies: [] };
  }

  const targetBlocked = isTileBlocked(map, combatants, targetX, targetY, moverId);
  if (targetBlocked && !allowStopAdjacent) {
    return { reachable: false, path: [], steps: 0, feetCost: 0, provokesAoO: false, aooEnemies: [] };
  }

  // Dijkstra over movement cost (difficult terrain costs double); the grid is tiny so a sorted frontier is enough
  const key = (x: number, y: number) => `${x},${y}`;
  const parent = new Map<string, GridCoord>();
  const cost = new Map<string, number>([[key(startX, startY), 0]]);
  const frontier: Array<GridCoord & { c: number }> = [{ x: startX, y: startY, c: 0 }];
  const done = new Set<string>();

  let foundGoal: GridCoord | null = null;
  let bestClose: { coord: GridCoord; dTarget: number; cost: number } | null = null;

  while (frontier.length > 0) {
    frontier.sort((a, b) => a.c - b.c);
    const cur = frontier.shift()!;
    const ck = key(cur.x, cur.y);
    if (done.has(ck)) continue;
    done.add(ck);

    if (cur.x === targetX && cur.y === targetY) {
      foundGoal = cur;
      break;
    }

    if (allowStopAdjacent) {
      const dTarget = tileDistanceFt(cur, { x: targetX, y: targetY });
      if (
        !bestClose ||
        dTarget < bestClose.dTarget ||
        (dTarget === bestClose.dTarget && cur.c < bestClose.cost)
      ) {
        bestClose = { coord: { x: cur.x, y: cur.y }, dTarget, cost: cur.c };
      }
    }

    for (const n of walkableNeighbours(map, combatants, moverId, cur)) {
      const nc = cur.c + n.cost;
      if (nc > maxSteps) continue;
      const nk = key(n.x, n.y);
      if (done.has(nk)) continue;
      if (nc < (cost.get(nk) ?? Infinity)) {
        cost.set(nk, nc);
        parent.set(nk, { x: cur.x, y: cur.y });
        frontier.push({ x: n.x, y: n.y, c: nc });
      }
    }
  }

  const endNode = foundGoal || (allowStopAdjacent && bestClose ? bestClose.coord : null);
  if (!endNode) {
    return { reachable: false, path: [], steps: 0, feetCost: 0, provokesAoO: false, aooEnemies: [] };
  }

  const path: GridCoord[] = [];
  let trace: GridCoord | undefined = endNode;
  while (trace) {
    path.push(trace);
    trace = parent.get(key(trace.x, trace.y));
  }
  path.reverse();

  const steps = Math.max(0, path.length - 1);
  const feetCost = (cost.get(key(endNode.x, endNode.y)) ?? steps) * TILE_SIZE_FT;

  // Check 5e Opportunity Attacks: leaving a square within 5ft of a living enemy into a square >5ft away
  const aooSet = new Map<string, Combatant>();
  if (!disengaged && steps > 0) {
    for (let i = 0; i < path.length - 1; i++) {
      const prev = path[i];
      const next = path[i + 1];
      const threats = getThreateningEnemiesAt(combatants, prev.x, prev.y);
      for (const foe of threats) {
        if (
          typeof foe.x === "number" &&
          typeof foe.y === "number" &&
          tileDistanceFt(next, { x: foe.x, y: foe.y }) > 5
        ) {
          aooSet.set(foe.id, foe);
        }
      }
    }
  }

  return {
    reachable: Boolean(foundGoal) || (allowStopAdjacent && steps > 0),
    path,
    steps,
    feetCost,
    provokesAoO: aooSet.size > 0,
    aooEnemies: Array.from(aooSet.values()),
  };
}

export interface ReachableTileInfo {
  x: number;
  y: number;
  steps: number;
  feetCost: number;
  provokesAoO: boolean;
}

export function computeReachableTiles(params: {
  map: BattlemapState;
  combatants: Combatant[];
  moverId: string;
  maxFeet: number;
  disengaged?: boolean;
}): Map<string, ReachableTileInfo> {
  const out = new Map<string, ReachableTileInfo>();
  const mover = params.combatants.find((c) => c.id === params.moverId);
  if (!mover || typeof mover.x !== "number" || typeof mover.y !== "number") return out;
  const maxSteps = Math.floor(Math.max(0, params.maxFeet) / TILE_SIZE_FT);
  if (maxSteps <= 0) return out;

  const key = (x: number, y: number) => `${x},${y}`;
  type Node = { x: number; y: number; c: number; steps: number; provokes: boolean };
  const frontier: Node[] = [{ x: mover.x, y: mover.y, c: 0, steps: 0, provokes: false }];
  const best = new Map<string, { c: number; provokes: boolean }>([
    [key(mover.x, mover.y), { c: 0, provokes: false }],
  ]);

  while (frontier.length > 0) {
    frontier.sort((a, b) => a.c - b.c || Number(a.provokes) - Number(b.provokes));
    const cur = frontier.shift()!;
    const curBest = best.get(key(cur.x, cur.y));
    if (curBest && (curBest.c < cur.c || (curBest.c === cur.c && !curBest.provokes && cur.provokes))) continue;

    for (const n of walkableNeighbours(params.map, params.combatants, mover.id, cur)) {
      const nc = cur.c + n.cost;
      if (nc > maxSteps) continue;

      let stepProvokes = cur.provokes;
      if (!params.disengaged && !stepProvokes) {
        const threats = getThreateningEnemiesAt(params.combatants, cur.x, cur.y);
        if (
          threats.some(
            (foe) =>
              typeof foe.x === "number" &&
              typeof foe.y === "number" &&
              tileDistanceFt({ x: n.x, y: n.y }, { x: foe.x, y: foe.y }) > 5
          )
        ) {
          stepProvokes = true;
        }
      }

      const nk = key(n.x, n.y);
      const prevBest = best.get(nk);
      if (
        !prevBest ||
        nc < prevBest.c ||
        (nc === prevBest.c && !stepProvokes && prevBest.provokes)
      ) {
        best.set(nk, { c: nc, provokes: stepProvokes });
        out.set(nk, {
          x: n.x,
          y: n.y,
          steps: cur.steps + 1,
          feetCost: nc * TILE_SIZE_FT,
          provokesAoO: stepProvokes,
        });
        frontier.push({ x: n.x, y: n.y, c: nc, steps: cur.steps + 1, provokes: stepProvokes });
      }
    }
  }

  return out;
}

export interface CoverEvaluation {
  cover: "none" | "half" | "three_quarters";
  acBonus: 0 | 2 | 5;
  reason?: string;
  /** +2 to hit when the attacker stands higher than the target (BG3-style high ground). */
  highGroundBonus?: 0 | 2;
  /** A wall or a building stands between both sides: no clear shot at all. */
  terrainBlocked?: boolean;
}

export function evaluateLineOfSightAndCover(
  map: BattlemapState,
  from: GridCoord,
  to: GridCoord
): CoverEvaluation {
  const fromElev = unitElevationAt(map, from.x, from.y);
  const toElev = unitElevationAt(map, to.x, to.y);
  const highGroundBonus: 0 | 2 = fromElev > toElev ? 2 : 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
  if (steps <= 2) return { cover: "none", acBonus: 0, highGroundBonus };

  let bestCover: "none" | "half" | "three_quarters" = "none";
  let coverPropLabel: string | undefined;

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const gx = Math.round(from.x + dx * t);
    const gy = Math.round(from.y + dy * t);
    if ((gx === from.x && gy === from.y) || (gx === to.x && gy === to.y)) continue;

    // Walls, rock and buildings between both sides
    const terr = terrainAt(map, gx, gy);
    if (terr === "#" || (terr === "R" && Math.max(fromElev, toElev) < 2)) {
      bestCover = "three_quarters";
      coverPropLabel = terr === "R" ? "edificio" : "muro";
      break;
    }

    const prop = map.props.find((p) => p.x === gx && p.y === gy && p.cover !== "none");
    if (!prop) continue;
    // Shooting down from above ignores low (half) cover
    if (prop.cover === "half" && fromElev > toElev) continue;
    if (prop.cover === "three_quarters") {
      bestCover = "three_quarters";
      coverPropLabel = prop.label || prop.type;
      break;
    }
    if (prop.cover === "half" && bestCover === "none") {
      bestCover = "half";
      coverPropLabel = prop.label || prop.type;
    }
  }

  if (bestCover === "three_quarters") {
    const terrainBlocked = coverPropLabel === "muro" || coverPropLabel === "edificio";
    return { cover: "three_quarters", acBonus: 5, reason: `Cobertura 3/4 (${coverPropLabel}, +5 CA)`, highGroundBonus, terrainBlocked };
  }
  if (bestCover === "half") {
    return { cover: "half", acBonus: 2, reason: `Cobertura media (${coverPropLabel}, +2 CA)`, highGroundBonus };
  }
  return { cover: "none", acBonus: 0, highGroundBonus };
}

// ─── Map ↔ AI bridge ────────────────────────────────────────────────────────

const ELEVATION_LABEL = ["suelo", "altura 1 (10 pies)", "altura 2 (20 pies)", "altura 3"];

function componentsOf(map: BattlemapState, codes: string[]): GridCoord[][] {
  const seen = new Set<string>();
  const comps: GridCoord[][] = [];
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      const k = `${x},${y}`;
      if (seen.has(k) || !codes.includes(terrainAt(map, x, y))) continue;
      const comp: GridCoord[] = [];
      const queue = [{ x, y }];
      seen.add(k);
      while (queue.length) {
        const c = queue.shift()!;
        comp.push(c);
        for (const d of DIRS_8.slice(0, 4)) {
          const n = { x: c.x + d.x, y: c.y + d.y };
          const nk = `${n.x},${n.y}`;
          if (n.x < 0 || n.y < 0 || n.x >= map.cols || n.y >= map.rows) continue;
          if (seen.has(nk) || !codes.includes(terrainAt(map, n.x, n.y))) continue;
          seen.add(nk);
          queue.push(n);
        }
      }
      comps.push(comp);
    }
  return comps;
}

function boxLabel(cells: GridCoord[]): string {
  const xs = cells.map((c) => c.x + 1);
  const ys = cells.map((c) => c.y + 1);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  if (x0 === x1 && y0 === y1) return `(${x0},${y0})`;
  return `x${x0 === x1 ? x0 : `${x0}-${x1}`}, y${y0 === y1 ? y0 : `${y0}-${y1}`}`;
}

/**
 * Compact, human-readable description of the battlefield for the Referee: heights, hazards, the
 * interactive objects (with what can be done with them) and where every combatant stands.
 * Coordinates are 1-based, as the player sees them.
 */
export function describeBattlemapForAI(map: BattlemapState, combatants: Combatant[]): string {
  const lines: string[] = [];
  lines.push(
    `MAPA TÁCTICO "${map.title || BIOME_LABELS[map.biome]}" (${BIOME_LABELS[map.biome]}; ${map.cols}×${map.rows} casillas de 5 pies; x de 1 a ${map.cols} hacia la derecha, y de 1 a ${map.rows} hacia abajo).`
  );

  if (map.terrain) {
    const terrainLines: string[] = [];
    const groups: Array<[string[], string]> = [
      [["^"], "Zona elevada (altura 1 = 10 pies, se sube por escaleras o trepando)"],
      [["R"], "Tejados (altura 2 = 20 pies, se sube por escaleras de mano o trepando)"],
      [["="], "Escaleras / rampa"],
      [["w"], "Agua profunda o abismo (no se cruza andando)"],
      [["~"], "Agua poco profunda (terreno difícil)"],
      [[":"], "Escombros (terreno difícil)"],
    ];
    for (const [codes, label] of groups) {
      const comps = componentsOf(map, codes).filter((c) => c.length > 0).slice(0, 5);
      if (comps.length) terrainLines.push(`- ${label}: ${comps.map(boxLabel).join("; ")}`);
    }
    if (terrainLines.length) lines.push(`Terreno:\n${terrainLines.join("\n")}`);
  }

  const groupsByLabel = new Map<string, { prop: BattlemapProp; cells: GridCoord[] }>();
  for (const p of map.props) {
    const name = (p.label || PROP_CATALOG[p.type]?.label || p.type).replace(/\s*\([^)]*\)\s*$/, "");
    const g = groupsByLabel.get(name);
    if (g) g.cells.push({ x: p.x, y: p.y });
    else groupsByLabel.set(name, { prop: p, cells: [{ x: p.x, y: p.y }] });
  }
  if (groupsByLabel.size) {
    const objLines = [...groupsByLabel.entries()].map(([name, g]) => {
      const tags = propTags(g.prop).map((t) => TAG_LABELS[t]);
      const cover = g.prop.cover === "half" ? "cobertura media" : g.prop.cover === "three_quarters" ? "cobertura 3/4" : "";
      const extra = [cover, ...tags].filter(Boolean).join(", ");
      const where = g.cells.length > 6 ? `${g.cells.length} repartidos` : g.cells.map((c) => `(${c.x + 1},${c.y + 1})`).join(" ");
      return `- ${name}${g.cells.length > 1 ? ` ×${g.cells.length}` : ""} ${where}${extra ? ` [${extra}]` : ""}`;
    });
    lines.push(`Objetos:\n${objLines.join("\n")}`);
  }

  const hazards = (map.surfaces || []).filter((s) => s.type !== "scorch" && s.type !== "blood");
  if (hazards.length) {
    lines.push(
      `Superficies: ${hazards
        .slice(0, 12)
        .map((s) => `${s.type === "fire" ? "fuego" : s.type === "grease" ? "grasa" : s.type === "water" ? "charco" : "difícil"} (${s.x + 1},${s.y + 1})`)
        .join(", ")}`
    );
  }

  const units = combatants
    .filter((c) => c.currentHp > 0 && typeof c.x === "number" && typeof c.y === "number")
    .map((c) => {
      const elev = unitElevationAt(map, c.x!, c.y!);
      const who = c.kind === "player" ? `${c.name} (JUGADOR)` : c.name;
      return `- ${who} en (${c.x! + 1},${c.y! + 1}), ${ELEVATION_LABEL[Math.min(3, elev)]}`;
    });
  if (units.length) lines.push(`Posiciones:\n${units.join("\n")}`);

  return lines.join("\n");
}

/** Every tile a free-text reference ("el tejado", "la lámpara", "la barra") could mean. */
export function resolveMapTargetTiles(map: BattlemapState, query: string): Array<GridCoord & { prop?: BattlemapProp }> {
  const q = normalizeMapText(query);
  if (!q) return [];
  const out: Array<GridCoord & { prop?: BattlemapProp }> = [];
  for (const p of map.props) {
    const def = PROP_CATALOG[p.type];
    const names = [...(def?.names || []), normalizeMapText(p.label || ""), p.type];
    if (names.some((n) => n && (q.includes(normalizeMapText(n)) || normalizeMapText(n).includes(q)))) {
      out.push({ x: p.x, y: p.y, prop: p });
    }
  }
  if (out.length) return out;
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      const info = terrainInfoAt(map, x, y);
      if (info.names.some((n) => q.includes(normalizeMapText(n)))) out.push({ x, y });
    }
  return out;
}

export function nearestTile<T extends GridCoord>(tiles: T[], from: GridCoord): T | undefined {
  return [...tiles].sort(
    (a, b) => tileDistanceFt(a, from) - tileDistanceFt(b, from) || Math.abs(a.y - from.y) - Math.abs(b.y - from.y)
  )[0];
}
