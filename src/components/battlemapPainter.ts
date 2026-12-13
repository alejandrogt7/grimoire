/**
 * Painterly top-down rendering of the tactical map: terrain (with walls that have volume, raised
 * floors that cast shadows, tiled roofs, water and chasms), the props added with the map generator,
 * and the lighting pass. The static terrain is rendered once to an offscreen canvas.
 */
import { BattlemapBiome, BattlemapProp, BattlemapState, BattlemapTerrainCode, Combatant } from "@/types/game";
import { terrainAt } from "@/lib/battlemapCore";

export const TILE_PX = 76;
const T = TILE_PX;

export function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

interface BiomePalette {
  floor: string;
  floor2: string;
  seam: string;
  wallTop: string;
  wallSide: string;
  path: string;
  raised: string;
  grid: string;
  outdoor: boolean;
  floorStyle: "planks" | "flagstone" | "marble" | "dirt" | "rock" | "cobble";
}

const PALETTES: Record<BattlemapBiome, BiomePalette> = {
  tavern: { floor: "#4a3220", floor2: "#553a25", seam: "#24160c", wallTop: "#3b2a1e", wallSide: "#1d140d", path: "#6e2a22", raised: "#6a4a2e", grid: "rgba(240,200,130,0.10)", outdoor: false, floorStyle: "planks" },
  warehouse: { floor: "#3d3127", floor2: "#46392d", seam: "#1d1712", wallTop: "#3a332d", wallSide: "#1a1613", path: "#54473a", raised: "#5d4a36", grid: "rgba(240,200,130,0.10)", outdoor: false, floorStyle: "planks" },
  throne: { floor: "#3a3238", floor2: "#433a41", seam: "#211b20", wallTop: "#46404a", wallSide: "#1d191f", path: "#6b1622", raised: "#4f4652", grid: "rgba(244,212,140,0.10)", outdoor: false, floorStyle: "marble" },
  crypt: { floor: "#2b3038", floor2: "#313742", seam: "#14171c", wallTop: "#3b4250", wallSide: "#14171d", path: "#38404c", raised: "#3c4452", grid: "rgba(175,205,235,0.10)", outdoor: false, floorStyle: "flagstone" },
  dungeon: { floor: "#33343a", floor2: "#393b42", seam: "#17181c", wallTop: "#45464e", wallSide: "#18191d", path: "#3e4048", raised: "#4a4b53", grid: "rgba(230,190,114,0.10)", outdoor: false, floorStyle: "flagstone" },
  cave: { floor: "#3a312a", floor2: "#41372f", seam: "#1d1814", wallTop: "#4b4038", wallSide: "#1b1612", path: "#463b32", raised: "#54483e", grid: "rgba(220,185,140,0.09)", outdoor: false, floorStyle: "rock" },
  street: { floor: "#3d3e42", floor2: "#45464b", seam: "#1f2023", wallTop: "#4a4b50", wallSide: "#1d1e21", path: "#57575c", raised: "#55565b", grid: "rgba(230,190,114,0.09)", outdoor: true, floorStyle: "flagstone" },
  forest: { floor: "#4a3d2a", floor2: "#52442f", seam: "#2a2216", wallTop: "#4f5a3a", wallSide: "#1c2414", path: "#6a5636", raised: "#56633f", grid: "rgba(210,235,175,0.08)", outdoor: true, floorStyle: "dirt" },
  camp: { floor: "#4d402c", floor2: "#564731", seam: "#2b2317", wallTop: "#4f5a3a", wallSide: "#1c2414", path: "#6a5636", raised: "#56633f", grid: "rgba(230,190,114,0.08)", outdoor: true, floorStyle: "dirt" },
  bridge: { floor: "#4a3d2a", floor2: "#52442f", seam: "#2a2216", wallTop: "#4f5a3a", wallSide: "#1c2414", path: "#6b4f31", raised: "#56633f", grid: "rgba(230,190,114,0.08)", outdoor: true, floorStyle: "dirt" },
};

const GRASS = ["#2f4a26", "#35522a", "#2a4322"];
const ROOF_TONES = [
  { base: "#7a3b2a", dark: "#4e2419", light: "#9a5036" },
  { base: "#4b4f5a", dark: "#2c2f36", light: "#636875" },
  { base: "#6b4a2c", dark: "#3f2a18", light: "#87603a" },
];

function isChasmBiome(biome: BattlemapBiome) {
  return biome === "crypt" || biome === "dungeon" || biome === "cave";
}

function code(map: BattlemapState, x: number, y: number): BattlemapTerrainCode {
  return terrainAt(map, x, y);
}

// ─── Ground textures ────────────────────────────────────────────────────────

function drawFloorTile(ctx: CanvasRenderingContext2D, pal: BiomePalette, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  const h = hash2d(x, y);
  ctx.fillStyle = (x + y) % 2 === 0 ? pal.floor : pal.floor2;
  ctx.fillRect(x0, y0, T, T);
  ctx.fillStyle = h > 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.05)";
  ctx.fillRect(x0, y0, T, T);

  switch (pal.floorStyle) {
    case "planks": {
      const planks = 4;
      const ph = T / planks;
      for (let p = 0; p < planks; p++) {
        const py = y0 + p * ph;
        ctx.fillStyle = hash2d(x * 7 + p, y * 13) > 0.5 ? "rgba(255,220,170,0.04)" : "rgba(0,0,0,0.08)";
        ctx.fillRect(x0, py, T, ph);
        ctx.strokeStyle = pal.seam;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x0, py);
        ctx.lineTo(x0 + T, py);
        const jx = x0 + Math.floor(hash2d(x + p * 3, y + p * 5) * (T - 16)) + 8;
        ctx.moveTo(jx, py);
        ctx.lineTo(jx, py + ph);
        ctx.stroke();
        // wood grain
        ctx.strokeStyle = "rgba(0,0,0,0.12)";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x0 + 4, py + ph * 0.5 + (hash2d(x, p) - 0.5) * 3);
        ctx.quadraticCurveTo(x0 + T / 2, py + ph * (0.3 + hash2d(p, y) * 0.4), x0 + T - 4, py + ph * 0.55);
        ctx.stroke();
      }
      break;
    }
    case "marble": {
      ctx.strokeStyle = "rgba(255,245,235,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + h * 24, y0);
      ctx.bezierCurveTo(x0 + 30, y0 + 20, x0 + 40, y0 + 50, x0 + T - h * 18, y0 + T);
      ctx.stroke();
      ctx.strokeStyle = pal.seam;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x0 + 0.7, y0 + 0.7, T - 1.4, T - 1.4);
      break;
    }
    case "flagstone": {
      // Irregular flagstones: split some tiles in two slabs
      ctx.strokeStyle = pal.seam;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 1.5, y0 + 1.5, T - 3, T - 3);
      if (h > 0.55) {
        ctx.beginPath();
        const split = y0 + T * (0.35 + hash2d(y, x) * 0.3);
        ctx.moveTo(x0 + 2, split);
        ctx.lineTo(x0 + T - 2, split);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + 3, y0 + T - 3);
      ctx.lineTo(x0 + 3, y0 + 3);
      ctx.lineTo(x0 + T - 3, y0 + 3);
      ctx.stroke();
      if (h > 0.8) {
        ctx.strokeStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.moveTo(x0 + 12, y0 + 14);
        ctx.lineTo(x0 + 28, y0 + 26);
        ctx.lineTo(x0 + 22, y0 + 42);
        ctx.stroke();
      }
      break;
    }
    case "rock": {
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i % 2 ? "rgba(0,0,0,0.12)" : "rgba(255,240,220,0.04)";
        ctx.beginPath();
        ctx.ellipse(
          x0 + hash2d(x * 5 + i, y) * T,
          y0 + hash2d(x, y * 5 + i) * T,
          6 + hash2d(i, x + y) * 12,
          4 + hash2d(y + i, x) * 8,
          hash2d(x + i, y + i) * Math.PI,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      break;
    }
    case "dirt": {
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 ? "rgba(30,22,12,0.18)" : "rgba(140,110,70,0.10)";
        ctx.beginPath();
        ctx.arc(x0 + hash2d(x * 11 + i, y * 17) * T, y0 + hash2d(x * 19, y * 23 + i) * T, 3 + hash2d(x + i, y + i) * 6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "cobble":
      break;
  }
}

function drawGrassTile(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  ctx.fillStyle = GRASS[Math.floor(hash2d(x, y) * GRASS.length)];
  ctx.fillRect(x0, y0, T, T);
  for (let i = 0; i < 14; i++) {
    const gx = x0 + hash2d(x * 13 + i, y * 7) * T;
    const gy = y0 + hash2d(x * 3, y * 17 + i) * T;
    ctx.strokeStyle = i % 3 === 0 ? "rgba(120,170,80,0.35)" : "rgba(15,30,10,0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + (hash2d(i, x) - 0.5) * 5, gy - 5 - hash2d(y, i) * 5);
    ctx.stroke();
  }
  if (hash2d(y * 3, x * 5) > 0.86) {
    // tiny flowers
    ctx.fillStyle = hash2d(x, y * 9) > 0.5 ? "rgba(250,230,140,0.7)" : "rgba(230,170,210,0.6)";
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(x0 + 20 + i * 12, y0 + 30 + hash2d(i, y) * 20, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCobbles(ctx: CanvasRenderingContext2D, x: number, y: number, base: string) {
  const x0 = x * T;
  const y0 = y * T;
  ctx.fillStyle = base;
  ctx.fillRect(x0, y0, T, T);
  const rowsC = 5;
  const rh = T / rowsC;
  for (let r = 0; r < rowsC; r++) {
    const off = (r % 2) * 9;
    for (let c = -1; c < 5; c++) {
      const cx = x0 + c * 18 + off;
      const cy = y0 + r * rh;
      ctx.fillStyle = hash2d(x * 13 + c, y * 17 + r) > 0.55 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.10)";
      ctx.strokeStyle = "rgba(15,15,18,0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(Math.max(x0, cx + 1), cy + 1, Math.min(16, x0 + T - Math.max(x0, cx + 1) - 1), rh - 2, 4);
      ctx.fill();
      ctx.stroke();
    }
  }
}

function drawPath(ctx: CanvasRenderingContext2D, map: BattlemapState, pal: BiomePalette, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  const overWater = ["w", "~"].includes(code(map, x - 1, y)) || ["w", "~"].includes(code(map, x + 1, y));
  const nearWaterV = ["w", "~"].includes(code(map, x, y - 1)) || ["w", "~"].includes(code(map, x, y + 1));
  if (map.biome === "street" || map.biome === "warehouse") {
    drawCobbles(ctx, x, y, pal.path);
    return;
  }
  if (overWater || (nearWaterV && pal.outdoor)) {
    // Wooden bridge planks across the water
    ctx.fillStyle = "#14324a";
    ctx.fillRect(x0, y0, T, T);
    const vertical = overWater;
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? "#6b4c2e" : "#795736";
      if (vertical) ctx.fillRect(x0, y0 + i * (T / 6) + 1, T, T / 6 - 2);
      else ctx.fillRect(x0 + i * (T / 6) + 1, y0, T / 6 - 2, T);
    }
    ctx.strokeStyle = "rgba(20,12,6,0.6)";
    ctx.lineWidth = 3;
    if (vertical) {
      ctx.beginPath();
      ctx.moveTo(x0, y0 + 2);
      ctx.lineTo(x0, y0 + T - 2);
      ctx.moveTo(x0 + T, y0 + 2);
      ctx.lineTo(x0 + T, y0 + T - 2);
      ctx.stroke();
    }
    return;
  }
  if (map.biome === "tavern" || map.biome === "throne") {
    // Woven rug / royal carpet
    drawFloorTile(ctx, pal, x, y);
    ctx.fillStyle = pal.path;
    const inset = 3;
    ctx.fillRect(x0 + inset, y0 + inset, T - inset * 2, T - inset * 2);
    ctx.strokeStyle = "rgba(230,190,114,0.45)";
    ctx.lineWidth = 2;
    const edgeL = code(map, x - 1, y) !== ",";
    const edgeR = code(map, x + 1, y) !== ",";
    const edgeT = code(map, x, y - 1) !== ",";
    const edgeB = code(map, x, y + 1) !== ",";
    ctx.beginPath();
    if (edgeL) { ctx.moveTo(x0 + 7, y0 + 3); ctx.lineTo(x0 + 7, y0 + T - 3); }
    if (edgeR) { ctx.moveTo(x0 + T - 7, y0 + 3); ctx.lineTo(x0 + T - 7, y0 + T - 3); }
    if (edgeT) { ctx.moveTo(x0 + 3, y0 + 7); ctx.lineTo(x0 + T - 3, y0 + 7); }
    if (edgeB) { ctx.moveTo(x0 + 3, y0 + T - 7); ctx.lineTo(x0 + T - 3, y0 + T - 7); }
    ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    for (let i = 0; i < 4; i++) ctx.fillRect(x0 + 12 + i * 15, y0 + 12, 6, T - 24);
    return;
  }
  // Dirt trail or worn stone path
  drawFloorTile(ctx, pal, x, y);
  ctx.fillStyle = pal.path;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.roundRect(x0 - 2, y0 - 2, T + 4, T + 4, 18);
  ctx.fill();
  ctx.globalAlpha = 1;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = "rgba(25,18,10,0.25)";
    ctx.beginPath();
    ctx.arc(x0 + hash2d(x + i, y * 3) * T, y0 + hash2d(x * 3, y + i) * T, 2 + hash2d(i, x) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWater(ctx: CanvasRenderingContext2D, map: BattlemapState, x: number, y: number, deep: boolean) {
  const x0 = x * T;
  const y0 = y * T;
  if (deep && isChasmBiome(map.biome) && map.biome !== "cave") {
    // Bottomless chasm
    const g = ctx.createRadialGradient(x0 + T / 2, y0 + T / 2, 4, x0 + T / 2, y0 + T / 2, T * 0.8);
    g.addColorStop(0, "#020203");
    g.addColorStop(1, "#0d0d12");
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, T, T);
    return;
  }
  ctx.fillStyle = deep ? "#0f2d44" : "#1f4f5e";
  ctx.fillRect(x0, y0, T, T);
  const g = ctx.createLinearGradient(x0, y0, x0 + T, y0 + T);
  g.addColorStop(0, deep ? "rgba(20,70,110,0.55)" : "rgba(80,160,170,0.35)");
  g.addColorStop(1, "rgba(5,20,35,0.35)");
  ctx.fillStyle = g;
  ctx.fillRect(x0, y0, T, T);
  if (!deep) {
    // pebbles seen through shallow water
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = "rgba(160,150,120,0.22)";
      ctx.beginPath();
      ctx.ellipse(x0 + hash2d(x + i, y) * T, y0 + hash2d(x, y + i) * T, 4, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawRubble(ctx: CanvasRenderingContext2D, pal: BiomePalette, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  for (let i = 0; i < 9; i++) {
    const sx = x0 + 8 + hash2d(x * 7 + i, y * 3) * (T - 16);
    const sy = y0 + 8 + hash2d(x * 3, y * 7 + i) * (T - 16);
    const r = 3 + hash2d(i, x + y) * 7;
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(sx + 2, sy + 2.5, r, r * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i % 3 === 0 ? pal.wallTop : "#5b5650";
    ctx.beginPath();
    ctx.moveTo(sx - r, sy);
    ctx.lineTo(sx - r * 0.3, sy - r * 0.8);
    ctx.lineTo(sx + r * 0.8, sy - r * 0.5);
    ctx.lineTo(sx + r, sy + r * 0.4);
    ctx.lineTo(sx - r * 0.2, sy + r * 0.8);
    ctx.closePath();
    ctx.fill();
  }
}

function drawStairs(ctx: CanvasRenderingContext2D, map: BattlemapState, pal: BiomePalette, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  // Steps run towards the higher neighbour
  const up =
    [[0, -1], [0, 1], [-1, 0], [1, 0]].find(([dx, dy]) => ["^", "R"].includes(code(map, x + dx, y + dy))) || [0, -1];
  const vertical = up[0] === 0;
  ctx.fillStyle = pal.raised;
  ctx.fillRect(x0, y0, T, T);
  const steps = 5;
  for (let i = 0; i < steps; i++) {
    const t = (i + 1) / steps;
    const shade = vertical ? (up[1] < 0 ? 1 - t : t) : up[0] < 0 ? 1 - t : t;
    ctx.fillStyle = `rgba(255,240,215,${0.03 + shade * 0.12})`;
    if (vertical) ctx.fillRect(x0 + 4, y0 + (i * T) / steps, T - 8, T / steps - 2);
    else ctx.fillRect(x0 + (i * T) / steps, y0 + 4, T / steps - 2, T - 8);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    if (vertical) ctx.fillRect(x0 + 4, y0 + ((i + 1) * T) / steps - 2, T - 8, 2);
    else ctx.fillRect(x0 + ((i + 1) * T) / steps - 2, y0 + 4, 2, T - 8);
  }
  ctx.strokeStyle = "rgba(0,0,0,0.45)";
  ctx.lineWidth = 3;
  ctx.strokeRect(x0 + 2, y0 + 2, T - 4, T - 4);
}

function drawRaised(ctx: CanvasRenderingContext2D, map: BattlemapState, pal: BiomePalette, x: number, y: number) {
  const x0 = x * T;
  const y0 = y * T;
  if (pal.outdoor || map.biome === "cave") {
    // Rocky outcrop with a grassy or stony top
    ctx.fillStyle = map.biome === "cave" ? pal.raised : "#4b5a37";
    ctx.fillRect(x0, y0, T, T);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? "rgba(0,0,0,0.12)" : "rgba(255,255,230,0.05)";
      ctx.beginPath();
      ctx.arc(x0 + hash2d(x * 9 + i, y) * T, y0 + hash2d(x, y * 9 + i) * T, 5 + hash2d(i, y) * 9, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    drawFloorTile(ctx, { ...pal, floor: pal.raised, floor2: pal.raised }, x, y);
    ctx.fillStyle = "rgba(255,230,190,0.06)";
    ctx.fillRect(x0, y0, T, T);
  }
}

/** Shadows and lips around raised floors, drawn after every ground tile. */
function drawRaisedEdges(ctx: CanvasRenderingContext2D, map: BattlemapState, x: number, y: number, lip: string) {
  const x0 = x * T;
  const y0 = y * T;
  const lower = (dx: number, dy: number) => {
    const c = code(map, x + dx, y + dy);
    return c !== "^" && c !== "R" && c !== "#" && c !== "=";
  };
  ctx.save();
  // cast shadow to the south and east (light from the north-west)
  if (lower(0, 1)) {
    const g = ctx.createLinearGradient(0, y0 + T, 0, y0 + T + 26);
    g.addColorStop(0, "rgba(0,0,0,0.55)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0 + T, T, 26);
  }
  if (lower(1, 0)) {
    const g = ctx.createLinearGradient(x0 + T, 0, x0 + T + 18, 0);
    g.addColorStop(0, "rgba(0,0,0,0.45)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x0 + T, y0, 18, T);
  }
  // edge lip: front face of the platform
  ctx.fillStyle = lip;
  if (lower(0, 1)) ctx.fillRect(x0, y0 + T - 7, T, 7);
  if (lower(1, 0)) ctx.fillRect(x0 + T - 5, y0, 5, T);
  ctx.fillStyle = "rgba(255,240,210,0.18)";
  if (lower(0, -1)) ctx.fillRect(x0, y0, T, 2);
  if (lower(-1, 0)) ctx.fillRect(x0, y0, 2, T);
  ctx.restore();
}

function roofComponents(map: BattlemapState): Array<{ x0: number; y0: number; x1: number; y1: number; tone: number }> {
  const seen = new Set<string>();
  const out: Array<{ x0: number; y0: number; x1: number; y1: number; tone: number }> = [];
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      if (seen.has(`${x},${y}`) || code(map, x, y) !== "R") continue;
      // grow a rectangle (buildings are rectangles in the generator)
      let x1 = x;
      while (code(map, x1 + 1, y) === "R" && !seen.has(`${x1 + 1},${y}`)) x1++;
      let y1 = y;
      const rowFull = (yy: number) => {
        for (let xx = x; xx <= x1; xx++) if (code(map, xx, yy) !== "R" || seen.has(`${xx},${yy}`)) return false;
        return true;
      };
      while (y1 + 1 < map.rows && rowFull(y1 + 1)) y1++;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(`${xx},${yy}`);
      out.push({ x0: x, y0: y, x1, y1, tone: Math.floor(hash2d(x * 31, y * 17) * ROOF_TONES.length) });
    }
  return out;
}

function drawRoof(ctx: CanvasRenderingContext2D, r: { x0: number; y0: number; x1: number; y1: number; tone: number }) {
  const tone = ROOF_TONES[r.tone];
  const px0 = r.x0 * T;
  const py0 = r.y0 * T;
  const w = (r.x1 - r.x0 + 1) * T;
  const h = (r.y1 - r.y0 + 1) * T;
  const ridgeHorizontal = w >= h;
  ctx.save();
  // drop shadow on the street
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.fillRect(px0 + 10, py0 + 14, w, h);
  ctx.beginPath();
  ctx.rect(px0, py0, w, h);
  ctx.clip();
  // two slopes: the one facing the light (north/west) brighter
  if (ridgeHorizontal) {
    ctx.fillStyle = tone.light;
    ctx.fillRect(px0, py0, w, h / 2);
    ctx.fillStyle = tone.base;
    ctx.fillRect(px0, py0 + h / 2, w, h / 2);
  } else {
    ctx.fillStyle = tone.light;
    ctx.fillRect(px0, py0, w / 2, h);
    ctx.fillStyle = tone.base;
    ctx.fillRect(px0 + w / 2, py0, w / 2, h);
  }
  // shingle courses parallel to the ridge
  ctx.strokeStyle = tone.dark;
  ctx.lineWidth = 1.4;
  const step = 11;
  if (ridgeHorizontal) {
    for (let yy = py0 + step; yy < py0 + h; yy += step) {
      ctx.beginPath();
      ctx.moveTo(px0, yy);
      ctx.lineTo(px0 + w, yy);
      ctx.stroke();
      const off = ((yy - py0) / step) % 2 ? 7 : 0;
      for (let xx = px0 + off; xx < px0 + w; xx += 14) {
        ctx.beginPath();
        ctx.moveTo(xx, yy - step);
        ctx.lineTo(xx, yy);
        ctx.stroke();
      }
    }
  } else {
    for (let xx = px0 + step; xx < px0 + w; xx += step) {
      ctx.beginPath();
      ctx.moveTo(xx, py0);
      ctx.lineTo(xx, py0 + h);
      ctx.stroke();
      const off = ((xx - px0) / step) % 2 ? 7 : 0;
      for (let yy = py0 + off; yy < py0 + h; yy += 14) {
        ctx.beginPath();
        ctx.moveTo(xx - step, yy);
        ctx.lineTo(xx, yy);
        ctx.stroke();
      }
    }
  }
  // ridge beam
  ctx.fillStyle = tone.dark;
  if (ridgeHorizontal) ctx.fillRect(px0, py0 + h / 2 - 3, w, 6);
  else ctx.fillRect(px0 + w / 2 - 3, py0, 6, h);
  // occasional chimney
  if (hash2d(r.x0, r.y1) > 0.45) {
    const cx = px0 + w * (0.25 + hash2d(r.y0, r.x1) * 0.5);
    const cy = py0 + h * 0.3;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(cx + 4, cy + 5, 16, 16);
    ctx.fillStyle = "#5a514b";
    ctx.fillRect(cx, cy, 16, 16);
    ctx.fillStyle = "#1a1715";
    ctx.fillRect(cx + 4, cy + 4, 8, 8);
  }
  ctx.restore();
  ctx.strokeStyle = "rgba(10,8,6,0.85)";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(px0 + 1, py0 + 1, w - 2, h - 2);
}

function drawWalls(ctx: CanvasRenderingContext2D, map: BattlemapState, pal: BiomePalette) {
  const isWall = (x: number, y: number) => code(map, x, y) === "#";
  const organic = map.biome === "cave" || pal.outdoor;
  // Ambient occlusion on floor tiles next to walls
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      if (isWall(x, y)) continue;
      const x0 = x * T;
      const y0 = y * T;
      const dirs: Array<[number, number, number, number, number, number]> = [
        [0, -1, x0, y0, T, 22],
        [-1, 0, x0, y0, 18, T],
        [1, 0, x0 + T - 12, y0, 12, T],
      ];
      for (const [dx, dy, rx, ry, rw, rh] of dirs) {
        if (!isWall(x + dx, y + dy) || x + dx < 0 || y + dy < 0 || x + dx >= map.cols) continue;
        const g =
          dy === -1
            ? ctx.createLinearGradient(0, ry, 0, ry + rh)
            : dx === -1
              ? ctx.createLinearGradient(rx, 0, rx + rw, 0)
              : ctx.createLinearGradient(rx + rw, 0, rx, 0);
        g.addColorStop(0, "rgba(0,0,0,0.55)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      }
    }
  // Wall masses
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      if (!isWall(x, y)) continue;
      const x0 = x * T;
      const y0 = y * T;
      if (organic) {
        ctx.fillStyle = "#120e0b";
        ctx.fillRect(x0, y0, T, T);
        for (let i = 0; i < 4; i++) {
          ctx.fillStyle = i % 2 ? "rgba(0,0,0,0.35)" : "rgba(120,100,80,0.10)";
          ctx.beginPath();
          ctx.arc(x0 + 10 + hash2d(x * 3 + i, y) * (T - 20), y0 + 10 + hash2d(x, y * 3 + i) * (T - 20), 14 + hash2d(i, x * y) * 12, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = "rgba(150,125,95,0.22)";
        if (!isWall(x, y + 1) && y + 1 < map.rows) ctx.fillRect(x0, y0 + T - 5, T, 5);
        if (!isWall(x, y - 1) && y > 0) ctx.fillRect(x0, y0, T, 3);
        if (!isWall(x - 1, y) && x > 0) ctx.fillRect(x0, y0, 3, T);
        if (!isWall(x + 1, y) && x + 1 < map.cols) ctx.fillRect(x0 + T - 3, y0, 3, T);
        continue;
      }
      // Built wall: dark top face with a masonry pattern, lighter rim where it meets the floor
      ctx.fillStyle = pal.wallTop;
      ctx.fillRect(x0, y0, T, T);
      ctx.strokeStyle = pal.wallSide;
      ctx.lineWidth = 1.5;
      const courses = 3;
      for (let r = 0; r < courses; r++) {
        const yy = y0 + (r * T) / courses;
        ctx.beginPath();
        ctx.moveTo(x0, yy);
        ctx.lineTo(x0 + T, yy);
        const off = r % 2 ? T / 4 : 0;
        for (let xx = x0 + off; xx < x0 + T; xx += T / 2) {
          ctx.moveTo(xx, yy);
          ctx.lineTo(xx, yy + T / courses);
        }
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(x0, y0, T, T);
      ctx.fillStyle = "rgba(255,235,200,0.14)";
      if (!isWall(x, y + 1) && y + 1 < map.rows) ctx.fillRect(x0, y0 + T - 4, T, 4);
      if (!isWall(x + 1, y) && x + 1 < map.cols) ctx.fillRect(x0 + T - 3, y0, 3, T);
      if (!isWall(x - 1, y) && x > 0) ctx.fillRect(x0, y0, 3, T);
      if (!isWall(x, y - 1) && y > 0) ctx.fillRect(x0, y0, T, 3);
    }
}

/** Static terrain layer, rendered once per map into an offscreen canvas. */
export function renderTerrainOffscreen(map: BattlemapState): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = map.cols * T;
  canvas.height = map.rows * T;
  const ctx = canvas.getContext("2d")!;
  const pal = PALETTES[map.biome] || PALETTES.dungeon;

  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      const c = code(map, x, y);
      switch (c) {
        case "g":
          drawGrassTile(ctx, x, y);
          break;
        case ",":
          drawPath(ctx, map, pal, x, y);
          break;
        case "~":
          drawWater(ctx, map, x, y, false);
          break;
        case "w":
          drawWater(ctx, map, x, y, true);
          break;
        case "^":
          drawRaised(ctx, map, pal, x, y);
          break;
        case ":":
          drawFloorTile(ctx, pal, x, y);
          drawRubble(ctx, pal, x, y);
          break;
        case "=":
          drawStairs(ctx, map, pal, x, y);
          break;
        case "R":
        case "#":
          ctx.fillStyle = pal.wallSide;
          ctx.fillRect(x * T, y * T, T, T);
          break;
        default:
          if (map.biome === "street") drawCobbles(ctx, x, y, pal.floor);
          else drawFloorTile(ctx, pal, x, y);
      }
    }

  // Soft shorelines: shallow water bleeding over its banks
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      const c = code(map, x, y);
      if (c !== "~" && c !== "w") continue;
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
        const n = code(map, x + dx, y + dy);
        if (n === "~" || n === "w" || n === "#") continue;
        ctx.fillStyle = "rgba(170,200,190,0.18)";
        const x0 = x * T + (dx === 1 ? T - 4 : 0);
        const y0 = y * T + (dy === 1 ? T - 4 : 0);
        ctx.fillRect(x0, y0, dx ? 4 : T, dy ? 4 : T);
      }
    }

  // Subtle grid on walkable tiles only
  ctx.strokeStyle = pal.grid;
  ctx.lineWidth = 1;
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) {
      const c = code(map, x, y);
      if (c === "#" || c === "R" || c === "w") continue;
      ctx.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
    }

  const lip = map.biome === "cave" || pal.outdoor ? "#2b2a1f" : "#2a1c12";
  for (let y = 0; y < map.rows; y++)
    for (let x = 0; x < map.cols; x++) if (code(map, x, y) === "^") drawRaisedEdges(ctx, map, x, y, lip);

  drawWalls(ctx, map, pal);
  for (const r of roofComponents(map)) drawRoof(ctx, r);

  // Vignette
  const edgeGrad = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    Math.min(canvas.width, canvas.height) * 0.35,
    canvas.width / 2,
    canvas.height / 2,
    Math.max(canvas.width, canvas.height) * 0.75
  );
  edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(1, "rgba(6,5,9,0.4)");
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  return canvas;
}

export function terrainCacheKey(map: BattlemapState): string {
  return `${map.biome}_${map.cols}_${map.rows}_${map.mapKey || ""}_${(map.terrain || []).join("/")}`;
}

// ─── Props added with the generator ─────────────────────────────────────────

function shadow(ctx: CanvasRenderingContext2D, draw: () => void, dx = 5, dy = 7, alpha = 0.45) {
  ctx.save();
  ctx.translate(dx, dy);
  ctx.fillStyle = `rgba(0,0,0,${alpha})`;
  ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
  draw();
  ctx.restore();
}

/** Draws the prop types this module introduced. Returns false for types it does not handle. */
export function drawExtraProp(
  ctx: CanvasRenderingContext2D,
  prop: BattlemapProp,
  timeSec: number,
  map?: BattlemapState
): boolean {
  const x0 = prop.x * T;
  const y0 = prop.y * T;
  const cx = x0 + T / 2;
  const cy = y0 + T / 2;
  const vertical = prop.orient === 1;
  ctx.save();

  switch (prop.type) {
    case "counter": {
      const joinL = map?.props.some((p) => p.type === "counter" && p.y === prop.y && p.x === prop.x - 1);
      const joinR = map?.props.some((p) => p.type === "counter" && p.y === prop.y && p.x === prop.x + 1);
      const l = x0 + (joinL ? 0 : 4);
      const r = x0 + T - (joinR ? 0 : 4);
      shadow(ctx, () => ctx.fillRect(l, y0 + 14, r - l, T - 26));
      ctx.fillStyle = "#5a3a22";
      ctx.fillRect(l, y0 + 14, r - l, T - 26);
      ctx.fillStyle = "#7b5332";
      ctx.fillRect(l, y0 + 14, r - l, 12);
      ctx.fillStyle = "#3a2414";
      ctx.fillRect(l, y0 + T - 18, r - l, 6);
      // mugs and bottles
      if (hash2d(prop.x, prop.y) > 0.4) {
        ctx.fillStyle = "#c9a35a";
        ctx.beginPath();
        ctx.arc(x0 + 22 + hash2d(prop.y, prop.x) * 30, y0 + 20, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (hash2d(prop.x * 3, prop.y) > 0.55) {
        ctx.fillStyle = "#2f6b4f";
        ctx.beginPath();
        ctx.arc(x0 + 50, y0 + 21, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "chandelier": {
      // Hangs high: wide, soft shadow far from the object
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.arc(cx + 14, cy + 20, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#3b2c1c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "#8a6a3a";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 21, cy);
      ctx.lineTo(cx + 21, cy);
      ctx.moveTo(cx, cy - 21);
      ctx.lineTo(cx, cy + 21);
      ctx.strokeStyle = "#3b2c1c";
      ctx.lineWidth = 2;
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const fx = cx + Math.cos(a) * 21;
        const fy = cy + Math.sin(a) * 21;
        const flick = 0.75 + Math.sin(timeSec * 9 + i * 1.7) * 0.25;
        ctx.fillStyle = `rgba(255,214,120,${flick})`;
        ctx.beginPath();
        ctx.arc(fx, fy, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "shelf": {
      const w = vertical ? 26 : T - 8;
      const h = vertical ? T - 8 : 26;
      const sx = cx - w / 2;
      const sy = cy - h / 2;
      shadow(ctx, () => ctx.fillRect(sx, sy, w, h));
      ctx.fillStyle = "#3e2a1a";
      ctx.fillRect(sx, sy, w, h);
      const colors = ["#7a2e2e", "#2e4f7a", "#6b5a2a", "#3f6b3a", "#5a3a6b"];
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = colors[Math.floor(hash2d(prop.x + i, prop.y) * colors.length)];
        if (vertical) ctx.fillRect(sx + 4, sy + 4 + i * ((h - 8) / 8), w - 8, (h - 8) / 8 - 1.5);
        else ctx.fillRect(sx + 4 + i * ((w - 8) / 8), sy + 4, (w - 8) / 8 - 1.5, h - 8);
      }
      ctx.strokeStyle = "#1c120a";
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, sy, w, h);
      break;
    }
    case "statue": {
      shadow(ctx, () => {
        ctx.beginPath();
        ctx.arc(cx, cy, 25, 0, Math.PI * 2);
        ctx.fill();
      }, 8, 10);
      ctx.fillStyle = "#56575c";
      ctx.fillRect(cx - 25, cy - 25, 50, 50);
      ctx.strokeStyle = "#2b2c30";
      ctx.lineWidth = 2;
      ctx.strokeRect(cx - 25, cy - 25, 50, 50);
      ctx.fillStyle = "#8a8b90";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 4, 17, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#a3a4a9";
      ctx.beginPath();
      ctx.arc(cx, cy - 6, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath();
      ctx.arc(cx + 3, cy - 4, 7, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "sarcophagus": {
      const w = vertical ? 34 : T - 10;
      const h = vertical ? T - 10 : 34;
      shadow(ctx, () => {
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 9);
        ctx.fill();
      });
      ctx.fillStyle = "#6a6b70";
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 9);
      ctx.fill();
      ctx.fillStyle = "#7e8085";
      ctx.beginPath();
      ctx.roundRect(cx - w / 2 + 5, cy - h / 2 + 5, w - 10, h - 10, 6);
      ctx.fill();
      ctx.strokeStyle = "#3b3c40";
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(cx, cy - h / 2 + 12);
        ctx.lineTo(cx, cy + h / 2 - 12);
        ctx.moveTo(cx - 8, cy - h / 2 + 22);
        ctx.lineTo(cx + 8, cy - h / 2 + 22);
      } else {
        ctx.moveTo(cx - w / 2 + 12, cy);
        ctx.lineTo(cx + w / 2 - 12, cy);
        ctx.moveTo(cx - w / 2 + 22, cy - 8);
        ctx.lineTo(cx - w / 2 + 22, cy + 8);
      }
      ctx.stroke();
      break;
    }
    case "tent": {
      shadow(ctx, () => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 32);
        ctx.lineTo(cx + 32, cy);
        ctx.lineTo(cx, cy + 32);
        ctx.lineTo(cx - 32, cy);
        ctx.closePath();
        ctx.fill();
      }, 8, 10);
      const tones = ["#8a7356", "#6c5a7a", "#7a5a40"];
      const base = tones[Math.floor(hash2d(prop.x, prop.y) * tones.length)];
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 32);
      ctx.lineTo(cx + 32, cy);
      ctx.lineTo(cx, cy + 32);
      ctx.lineTo(cx - 32, cy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath();
      ctx.moveTo(cx, cy - 32);
      ctx.lineTo(cx + 32, cy);
      ctx.lineTo(cx, cy + 32);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(30,20,12,0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 32);
      ctx.lineTo(cx, cy + 32);
      ctx.stroke();
      break;
    }
    case "throne": {
      shadow(ctx, () => ctx.fillRect(cx - 22, cy - 26, 44, 50));
      ctx.fillStyle = "#b08a3e";
      ctx.fillRect(cx - 22, cy - 26, 44, 16);
      ctx.fillStyle = "#7a1d28";
      ctx.fillRect(cx - 17, cy - 10, 34, 30);
      ctx.fillStyle = "#d8b25c";
      ctx.fillRect(cx - 22, cy - 10, 6, 32);
      ctx.fillRect(cx + 16, cy - 10, 6, 32);
      ctx.strokeStyle = "#4a3410";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cx - 22, cy - 26, 44, 48);
      break;
    }
    case "well": {
      shadow(ctx, () => {
        ctx.beginPath();
        ctx.arc(cx, cy, 26, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = "#6a6560";
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0e2536";
      ctx.beginPath();
      ctx.arc(cx, cy, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#3a3632";
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * 16, cy + Math.sin(a) * 16);
        ctx.lineTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26);
        ctx.stroke();
      }
      ctx.fillStyle = "#5c3f28";
      ctx.fillRect(cx - 30, cy - 3, 60, 6);
      break;
    }
    case "stall": {
      const stripes = ["#8c2f2a", "#d9c9a3"];
      shadow(ctx, () => ctx.fillRect(x0 + 6, y0 + 8, T - 12, T - 18), 8, 10);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = stripes[i % 2];
        ctx.fillRect(x0 + 6 + i * ((T - 12) / 6), y0 + 8, (T - 12) / 6, T - 18);
      }
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.fillRect(x0 + 6, y0 + T - 22, T - 12, 12);
      ctx.strokeStyle = "#3a2414";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 6, y0 + 8, T - 12, T - 18);
      break;
    }
    case "bush": {
      for (let i = 0; i < 6; i++) {
        const bx = cx + (hash2d(prop.x + i, prop.y) - 0.5) * 34;
        const by = cy + (hash2d(prop.x, prop.y + i) - 0.5) * 30;
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.arc(bx + 3, by + 4, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = i % 2 ? "#3d6b2e" : "#4c7d37";
        ctx.beginPath();
        ctx.arc(bx, by, 13, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(160,200,110,0.25)";
      ctx.beginPath();
      ctx.arc(cx - 6, cy - 8, 6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "haystack": {
      shadow(ctx, () => {
        ctx.beginPath();
        ctx.ellipse(cx, cy, 30, 25, 0, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = "#b8923e";
      ctx.beginPath();
      ctx.ellipse(cx, cy, 30, 25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(90,65,20,0.6)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 16; i++) {
        const a = hash2d(prop.x + i, prop.y) * Math.PI * 2;
        const rr = hash2d(prop.y + i, prop.x) * 22;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8);
        ctx.lineTo(cx + Math.cos(a) * rr + 6, cy + Math.sin(a) * rr * 0.8 - 3);
        ctx.stroke();
      }
      break;
    }
    case "ladder": {
      // Leans towards the nearest higher tile
      const dirs: Array<[number, number]> = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      const up = map ? dirs.find(([dx, dy]) => ["^", "R"].includes(terrainAt(map, prop.x + dx, prop.y + dy))) : undefined;
      const horizontal = up ? up[1] === 0 : false;
      ctx.translate(cx, cy);
      if (horizontal) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(-12 + 4, -34 + 5, 28, 68);
      ctx.fillStyle = "#8a6440";
      ctx.fillRect(-14, -34, 5, 68);
      ctx.fillRect(9, -34, 5, 68);
      for (let i = 0; i < 6; i++) ctx.fillRect(-12, -28 + i * 11, 24, 3.5);
      break;
    }
    case "door": {
      const wallLR = map ? terrainAt(map, prop.x - 1, prop.y) === "#" || terrainAt(map, prop.x + 1, prop.y) === "#" : true;
      ctx.translate(cx, cy);
      if (!wallLR) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "#3a2414";
      ctx.fillRect(-T / 2, -9, T, 18);
      ctx.fillStyle = "#6b4527";
      ctx.fillRect(-T / 2 + 6, -6, T - 12, 12);
      ctx.strokeStyle = "#2a190c";
      ctx.lineWidth = 1.2;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-T / 2 + 6 + i * ((T - 12) / 4), -6);
        ctx.lineTo(-T / 2 + 6 + i * ((T - 12) / 4), 6);
        ctx.stroke();
      }
      ctx.fillStyle = "#c9a35a";
      ctx.beginPath();
      ctx.arc(T / 2 - 14, 0, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "log": {
      ctx.translate(cx, cy);
      if (vertical) ctx.rotate(Math.PI / 2);
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.beginPath();
      ctx.roundRect(-34 + 4, -12 + 6, 68, 24, 12);
      ctx.fill();
      ctx.fillStyle = "#5e4128";
      ctx.beginPath();
      ctx.roundRect(-34, -12, 68, 24, 12);
      ctx.fill();
      ctx.strokeStyle = "rgba(30,18,8,0.6)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-26 + i * 14, -9);
        ctx.lineTo(-20 + i * 14, 9);
        ctx.stroke();
      }
      ctx.fillStyle = "#a07a50";
      ctx.beginPath();
      ctx.ellipse(31, 0, 5, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#6b4c2e";
      ctx.beginPath();
      ctx.ellipse(31, 0, 2.5, 6, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    default:
      ctx.restore();
      return false;
  }
  ctx.restore();
  return true;
}

/** Charred floor left by old fires: decorative, remembered by the place. */
export function drawScorch(ctx: CanvasRenderingContext2D, x: number, y: number) {
  const cx = x * T + T / 2;
  const cy = y * T + T / 2;
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, T * 0.55);
  g.addColorStop(0, "rgba(10,8,6,0.65)");
  g.addColorStop(0.7, "rgba(20,14,10,0.35)");
  g.addColorStop(1, "rgba(20,14,10,0)");
  ctx.fillStyle = g;
  ctx.fillRect(x * T, y * T, T, T);
}

// ─── Lighting ───────────────────────────────────────────────────────────────

const DARKNESS: Partial<Record<BattlemapBiome, number>> = {
  cave: 0.42,
  crypt: 0.42,
  dungeon: 0.36,
  warehouse: 0.3,
  tavern: 0.22,
  throne: 0.18,
};

export function lightSources(map: BattlemapState): Array<{ x: number; y: number; r: number; warm: boolean }> {
  const out: Array<{ x: number; y: number; r: number; warm: boolean }> = [];
  for (const p of map.props) {
    if (p.type === "campfire") out.push({ x: p.x, y: p.y, r: 3.6, warm: true });
    else if (p.type === "brazier") out.push({ x: p.x, y: p.y, r: 3, warm: true });
    else if (p.type === "chandelier") out.push({ x: p.x, y: p.y, r: 4.2, warm: true });
  }
  for (const s of map.surfaces || []) if (s.type === "fire") out.push({ x: s.x, y: s.y, r: 1.6, warm: true });
  return out;
}

let darkCanvas: HTMLCanvasElement | null = null;

/**
 * Darkness with holes around light sources and the heroes' torches. Drawn over terrain and props,
 * under the tokens, so units stay readable.
 */
export function drawLighting(
  ctx: CanvasRenderingContext2D,
  map: BattlemapState,
  combatants: Combatant[],
  timeSec: number
) {
  const lights = lightSources(map);
  // Warm glow on everything near a flame
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const l of lights) {
    const lx = l.x * T + T / 2;
    const ly = l.y * T + T / 2;
    const flick = Math.sin(timeSec * 7.3 + l.x * 2.1 + l.y) * 6 + Math.sin(timeSec * 13 + l.y) * 3;
    const radius = T * l.r * 0.75 + flick;
    const g = ctx.createRadialGradient(lx, ly, 6, lx, ly, radius);
    g.addColorStop(0, "rgba(255,170,70,0.26)");
    g.addColorStop(0.45, "rgba(240,120,40,0.10)");
    g.addColorStop(1, "rgba(240,120,40,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, ly, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const darkness = DARKNESS[map.biome];
  if (!darkness) return;
  const w = map.cols * T;
  const h = map.rows * T;
  if (!darkCanvas) darkCanvas = document.createElement("canvas");
  if (darkCanvas.width !== w || darkCanvas.height !== h) {
    darkCanvas.width = w;
    darkCanvas.height = h;
  }
  const dctx = darkCanvas.getContext("2d")!;
  dctx.globalCompositeOperation = "source-over";
  dctx.clearRect(0, 0, w, h);
  dctx.fillStyle = `rgba(6,5,12,${darkness})`;
  dctx.fillRect(0, 0, w, h);
  dctx.globalCompositeOperation = "destination-out";
  const holes = [
    ...lights.map((l) => ({ x: l.x, y: l.y, r: l.r })),
    ...combatants
      .filter((c) => c.kind !== "enemy" && c.currentHp > 0 && typeof c.x === "number")
      .map((c) => ({ x: c.x!, y: c.y!, r: 2.6 })),
  ];
  for (const hole of holes) {
    const hx = hole.x * T + T / 2;
    const hy = hole.y * T + T / 2;
    const flick = Math.sin(timeSec * 6 + hole.x) * 4;
    const rad = hole.r * T + flick;
    const g = dctx.createRadialGradient(hx, hy, rad * 0.15, hx, hy, rad);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    dctx.fillStyle = g;
    dctx.beginPath();
    dctx.arc(hx, hy, rad, 0, Math.PI * 2);
    dctx.fill();
  }
  ctx.drawImage(darkCanvas, 0, 0);
}
