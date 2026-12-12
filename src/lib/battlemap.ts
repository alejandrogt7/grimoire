import {
  BattlemapBiome,
  BattlemapProp,
  BattlemapPropType,
  BattlemapState,
  Combatant,
  CombatState,
  CombatZone,
  InventoryItem,
} from "@/types/game";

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

function makeProp(
  type: BattlemapPropType,
  x: number,
  y: number,
  overrides: Partial<BattlemapProp> = {}
): BattlemapProp {
  const defaults: Record<
    BattlemapPropType,
    { blocksMovement: boolean; cover: BattlemapProp["cover"]; elevation?: number; label: string }
  > = {
    table: { blocksMovement: true, cover: "half", label: "Mesa de roble (+2 CA)" },
    barrel: { blocksMovement: true, cover: "half", label: "Barriles (+2 CA)" },
    crate: { blocksMovement: true, cover: "half", label: "Cajas de carga (+2 CA)" },
    pillar: { blocksMovement: true, cover: "three_quarters", label: "Columna (+5 CA)" },
    wall: { blocksMovement: true, cover: "three_quarters", label: "Muro de piedra" },
    tree: { blocksMovement: true, cover: "three_quarters", label: "Árbol antiguo (+5 CA)" },
    rock: { blocksMovement: true, cover: "half", label: "Roca (+2 CA)" },
    campfire: { blocksMovement: true, cover: "none", label: "Hoguera ardiente" },
    brazier: { blocksMovement: true, cover: "half", label: "Brasero encendido" },
    balcony: { blocksMovement: false, cover: "none", elevation: 1, label: "Altillo elevado" },
    water: { blocksMovement: true, cover: "none", label: "Agua profunda" },
    cart: { blocksMovement: true, cover: "half", label: "Carreta (+2 CA)" },
    altar: { blocksMovement: true, cover: "half", label: "Altar antiguo (+2 CA)" },
  };
  const d = defaults[type];
  return {
    id: crypto.randomUUID(),
    type,
    x,
    y,
    elevation: d.elevation ?? 0,
    blocksMovement: d.blocksMovement,
    cover: d.cover,
    label: d.label,
    ...overrides,
  };
}

export function generateProceduralBattlemap(
  locationName: string,
  explicitBiome?: BattlemapBiome,
  customProps?: Array<{
    type: BattlemapPropType;
    x: number;
    y: number;
    label?: string;
  }>
): BattlemapState {
  const biome = explicitBiome || inferBiomeFromLocation(locationName);
  const cols = 12;
  const rows = 10;

  if (customProps && customProps.length > 0) {
    const props = customProps
      .filter((p) => p.x >= 0 && p.x < cols && p.y >= 0 && p.y < rows)
      .map((p) => makeProp(p.type, Math.round(p.x), Math.round(p.y), p.label ? { label: p.label } : {}));
    return {
      biome,
      cols,
      rows,
      tileSizeFt: TILE_SIZE_FT,
      props,
      title: locationName || BIOME_LABELS[biome],
    };
  }

  const props: BattlemapProp[] = [];
  switch (biome) {
    case "tavern":
      props.push(
        makeProp("table", 3, 2),
        makeProp("table", 8, 2),
        makeProp("table", 4, 6),
        makeProp("table", 8, 7),
        makeProp("pillar", 5, 4),
        makeProp("pillar", 7, 4),
        makeProp("barrel", 1, 1),
        makeProp("barrel", 1, 2),
        makeProp("brazier", 6, 1, { label: "Chimenea / Brasero" }),
        makeProp("crate", 10, 8)
      );
      break;
    case "warehouse":
      props.push(
        // Raised mezzanine / altillo along top edge
        makeProp("balcony", 4, 1),
        makeProp("balcony", 5, 1),
        makeProp("balcony", 6, 1),
        makeProp("balcony", 7, 1),
        makeProp("crate", 2, 3),
        makeProp("crate", 3, 3),
        makeProp("crate", 9, 3),
        makeProp("barrel", 9, 4),
        makeProp("pillar", 4, 5),
        makeProp("pillar", 8, 5),
        makeProp("crate", 2, 7),
        makeProp("barrel", 3, 7),
        makeProp("cart", 9, 7),
        makeProp("brazier", 6, 5, { label: "Farol de aceite" })
      );
      break;
    case "street":
      props.push(
        makeProp("wall", 0, 1),
        makeProp("wall", 0, 2),
        makeProp("wall", 11, 1),
        makeProp("wall", 11, 2),
        makeProp("cart", 4, 4),
        makeProp("barrel", 3, 4),
        makeProp("crate", 8, 3),
        makeProp("crate", 8, 6),
        makeProp("barrel", 2, 7),
        makeProp("brazier", 6, 2, { label: "Farola del callejón" }),
        makeProp("brazier", 6, 8, { label: "Farola del callejón" })
      );
      break;
    case "forest":
      props.push(
        makeProp("tree", 1, 1),
        makeProp("tree", 3, 2),
        makeProp("tree", 9, 1),
        makeProp("tree", 10, 3),
        makeProp("tree", 1, 7),
        makeProp("tree", 10, 8),
        makeProp("rock", 5, 3),
        makeProp("rock", 7, 6),
        makeProp("campfire", 6, 5),
        makeProp("rock", 3, 8)
      );
      break;
    case "crypt":
      props.push(
        makeProp("altar", 6, 2, { label: "Sarcófago / Altar" }),
        makeProp("pillar", 3, 2),
        makeProp("pillar", 9, 2),
        makeProp("pillar", 3, 6),
        makeProp("pillar", 9, 6),
        makeProp("brazier", 4, 2),
        makeProp("brazier", 8, 2),
        makeProp("brazier", 4, 7),
        makeProp("brazier", 8, 7),
        makeProp("wall", 5, 5),
        makeProp("wall", 7, 5)
      );
      break;
    case "cave":
      props.push(
        makeProp("rock", 2, 2),
        makeProp("rock", 3, 2),
        makeProp("rock", 9, 2),
        makeProp("rock", 5, 4),
        makeProp("rock", 8, 5),
        makeProp("rock", 2, 7),
        makeProp("rock", 9, 7),
        makeProp("water", 0, 4),
        makeProp("water", 0, 5),
        makeProp("water", 1, 5),
        makeProp("campfire", 6, 6)
      );
      break;
    case "camp":
      props.push(
        makeProp("campfire", 6, 5),
        makeProp("crate", 4, 4),
        makeProp("barrel", 8, 4),
        makeProp("cart", 2, 3),
        makeProp("tree", 1, 1),
        makeProp("tree", 10, 1),
        makeProp("tree", 10, 8),
        makeProp("rock", 3, 7),
        makeProp("rock", 8, 7)
      );
      break;
    case "throne":
      props.push(
        makeProp("altar", 6, 1, { label: "Trono señorial" }),
        makeProp("balcony", 5, 1),
        makeProp("balcony", 7, 1),
        makeProp("pillar", 3, 3),
        makeProp("pillar", 9, 3),
        makeProp("pillar", 3, 7),
        makeProp("pillar", 9, 7),
        makeProp("brazier", 4, 2),
        makeProp("brazier", 8, 2),
        makeProp("table", 2, 5),
        makeProp("table", 10, 5)
      );
      break;
    case "bridge":
      for (let y = 0; y < rows; y++) {
        props.push(makeProp("water", 0, y), makeProp("water", 1, y));
        props.push(makeProp("water", 10, y), makeProp("water", 11, y));
      }
      props.push(
        makeProp("pillar", 2, 1),
        makeProp("pillar", 9, 1),
        makeProp("pillar", 2, 8),
        makeProp("pillar", 9, 8),
        makeProp("cart", 5, 4),
        makeProp("barrel", 7, 5),
        makeProp("crate", 4, 6),
        makeProp("brazier", 3, 3),
        makeProp("brazier", 8, 6)
      );
      break;
    case "dungeon":
    default:
      props.push(
        makeProp("pillar", 3, 2),
        makeProp("pillar", 8, 2),
        makeProp("pillar", 3, 7),
        makeProp("pillar", 8, 7),
        makeProp("brazier", 6, 2),
        makeProp("brazier", 6, 7),
        makeProp("crate", 2, 5),
        makeProp("barrel", 9, 5),
        makeProp("wall", 5, 4),
        makeProp("rock", 7, 5)
      );
      break;
  }

  return {
    biome,
    cols,
    rows,
    tileSizeFt: TILE_SIZE_FT,
    props,
    title: locationName || BIOME_LABELS[biome],
  };
}

export function isTileBlocked(
  map: BattlemapState,
  combatants: Combatant[],
  x: number,
  y: number,
  ignoreCombatantId?: string
): boolean {
  if (x < 0 || y < 0 || x >= map.cols || y >= map.rows) return true;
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

export function findNearestOpenTile(
  map: BattlemapState,
  combatants: Combatant[],
  prefX: number,
  prefY: number,
  ignoreCombatantId?: string
): GridCoord {
  const clampedX = Math.max(0, Math.min(map.cols - 1, Math.round(prefX)));
  const clampedY = Math.max(0, Math.min(map.rows - 1, Math.round(prefY)));
  if (!isTileBlocked(map, combatants, clampedX, clampedY, ignoreCombatantId)) {
    return { x: clampedX, y: clampedY };
  }
  for (let radius = 1; radius <= Math.max(map.cols, map.rows); radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const nx = clampedX + dx;
        const ny = clampedY + dy;
        if (!isTileBlocked(map, combatants, nx, ny, ignoreCombatantId)) {
          return { x: nx, y: ny };
        }
      }
    }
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

  const player = next.combatants.find((c) => c.kind === "player");
  if (player && (typeof player.x !== "number" || typeof player.y !== "number")) {
    const pos = findNearestOpenTile(map, next.combatants, Math.floor(map.cols / 2), map.rows - 3, player.id);
    player.x = pos.x;
    player.y = pos.y;
  }

  const px = player?.x ?? Math.floor(map.cols / 2);
  const py = player?.y ?? map.rows - 3;

  let allyIdx = 0;
  let enemyIdx = 0;

  for (const unit of next.combatants) {
    if (unit.kind === "player") continue;
    if (typeof unit.x === "number" && typeof unit.y === "number") continue;

    if (unit.kind === "companion") {
      const offsetX = allyIdx % 2 === 0 ? -2 : 2;
      const pos = findNearestOpenTile(map, next.combatants, px + offsetX, py, unit.id);
      unit.x = pos.x;
      unit.y = pos.y;
      allyIdx++;
    } else {
      // Place enemy according to its initial zone relative to player!
      const distRows = unit.zone === "melee" ? 1 : unit.zone === "near" ? 3 : 5;
      const spreadX = (enemyIdx % 2 === 0 ? 1 : -1) * Math.ceil(enemyIdx / 2) * 2;
      const targetX = Math.max(1, Math.min(map.cols - 2, px + spreadX));
      const targetY = Math.max(1, py - distRows);
      const pos = findNearestOpenTile(map, next.combatants, targetX, targetY, unit.id);
      unit.x = pos.x;
      unit.y = pos.y;
      enemyIdx++;
    }
  }

  for (const unit of next.combatants) {
    const propHere = map.props.find((p) => p.x === unit.x && p.y === unit.y && !p.blocksMovement);
    unit.elevation = propHere?.elevation ?? 0;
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

  const key = (x: number, y: number) => `${x},${y}`;
  const visited = new Set<string>([key(startX, startY)]);
  const parent = new Map<string, GridCoord>();
  const dist = new Map<string, number>([[key(startX, startY), 0]]);
  const queue: GridCoord[] = [{ x: startX, y: startY }];

  let foundGoal: GridCoord | null = null;
  let bestClose: { coord: GridCoord; dTarget: number; steps: number } | null = null;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curSteps = dist.get(key(cur.x, cur.y)) ?? 0;

    if (cur.x === targetX && cur.y === targetY) {
      foundGoal = cur;
      break;
    }

    if (allowStopAdjacent) {
      const dTarget = tileDistanceFt(cur, { x: targetX, y: targetY });
      if (
        !bestClose ||
        dTarget < bestClose.dTarget ||
        (dTarget === bestClose.dTarget && curSteps < bestClose.steps)
      ) {
        bestClose = { coord: cur, dTarget, steps: curSteps };
      }
    }

    if (curSteps >= maxSteps) continue;

    for (const d of DIRS_8) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      const nk = key(nx, ny);
      if (visited.has(nk)) continue;
      if (isTileBlocked(map, combatants, nx, ny, moverId)) continue;

      // Prevent diagonal corner-cutting through two adjacent blocking walls/props
      if (d.x !== 0 && d.y !== 0) {
        const b1 = map.props.some((p) => p.blocksMovement && p.x === cur.x + d.x && p.y === cur.y);
        const b2 = map.props.some((p) => p.blocksMovement && p.x === cur.x && p.y === cur.y + d.y);
        if (b1 && b2) continue;
      }

      visited.add(nk);
      parent.set(nk, cur);
      dist.set(nk, curSteps + 1);
      queue.push({ x: nx, y: ny });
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
  const feetCost = steps * TILE_SIZE_FT;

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
  const queue: Array<{ x: number; y: number; steps: number; provokes: boolean }> = [
    { x: mover.x, y: mover.y, steps: 0, provokes: false },
  ];
  const best = new Map<string, { steps: number; provokes: boolean }>([
    [key(mover.x, mover.y), { steps: 0, provokes: false }],
  ]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.steps >= maxSteps) continue;

    for (const d of DIRS_8) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (isTileBlocked(params.map, params.combatants, nx, ny, mover.id)) continue;

      if (d.x !== 0 && d.y !== 0) {
        const b1 = params.map.props.some((p) => p.blocksMovement && p.x === cur.x + d.x && p.y === cur.y);
        const b2 = params.map.props.some((p) => p.blocksMovement && p.x === cur.x && p.y === cur.y + d.y);
        if (b1 && b2) continue;
      }

      let stepProvokes = cur.provokes;
      if (!params.disengaged && !stepProvokes) {
        const threats = getThreateningEnemiesAt(params.combatants, cur.x, cur.y);
        if (
          threats.some(
            (foe) =>
              typeof foe.x === "number" &&
              typeof foe.y === "number" &&
              tileDistanceFt({ x: nx, y: ny }, { x: foe.x, y: foe.y }) > 5
          )
        ) {
          stepProvokes = true;
        }
      }

      const nk = key(nx, ny);
      const nextSteps = cur.steps + 1;
      const prevBest = best.get(nk);
      if (
        !prevBest ||
        nextSteps < prevBest.steps ||
        (nextSteps === prevBest.steps && !stepProvokes && prevBest.provokes)
      ) {
        best.set(nk, { steps: nextSteps, provokes: stepProvokes });
        out.set(nk, {
          x: nx,
          y: ny,
          steps: nextSteps,
          feetCost: nextSteps * TILE_SIZE_FT,
          provokesAoO: stepProvokes,
        });
        queue.push({ x: nx, y: ny, steps: nextSteps, provokes: stepProvokes });
      }
    }
  }

  return out;
}

export interface CoverEvaluation {
  cover: "none" | "half" | "three_quarters";
  acBonus: 0 | 2 | 5;
  reason?: string;
}

export function evaluateLineOfSightAndCover(
  map: BattlemapState,
  from: GridCoord,
  to: GridCoord
): CoverEvaluation {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
  if (steps <= 2) return { cover: "none", acBonus: 0 };

  let bestCover: "none" | "half" | "three_quarters" = "none";
  let coverPropLabel: string | undefined;

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const gx = Math.round(from.x + dx * t);
    const gy = Math.round(from.y + dy * t);
    if ((gx === from.x && gy === from.y) || (gx === to.x && gy === to.y)) continue;

    const prop = map.props.find((p) => p.x === gx && p.y === gy && p.cover !== "none");
    if (!prop) continue;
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
    return { cover: "three_quarters", acBonus: 5, reason: `Cobertura 3/4 (${coverPropLabel}, +5 CA)` };
  }
  if (bestCover === "half") {
    return { cover: "half", acBonus: 2, reason: `Cobertura media (${coverPropLabel}, +2 CA)` };
  }
  return { cover: "none", acBonus: 0 };
}
