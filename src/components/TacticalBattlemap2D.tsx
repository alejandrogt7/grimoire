"use client";

import { EnemyStatCard } from "./EnemyStatCard";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Crosshair,
  Eraser,
  Eye,
  Flame,
  Footprints,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Move,
  Pencil,
  RefreshCw,
  Ruler,
  Sparkles,
  Swords,
  Upload,
  X,
} from "lucide-react";
import {
  BIOME_LABELS,
  computeReachableTiles,
  ensureBattlemapAndPositions,
  evaluateLineOfSightAndCover,
  findGridPath,
  getWeaponRangeInfo,
  TILE_SIZE_FT,
  tileDistanceFt,
} from "@/lib/battlemap";
import { isPlayerTurnActive, normalizeEconomy } from "@/lib/combatEngine";
import { enemySaveBonus, hitChance, saveSuccessChance } from "@/lib/combatExtras";
import { abilityModifier, proficiencyBonus } from "@/lib/rules";
import { getSpellReference } from "@/lib/spellReference";
import {
  getSpellAffectedTiles,
  inferSpellTacticalMeta,
} from "@/lib/spellTemplates";
import {
  BattlemapBiome,
  BattlemapProp,
  BattlemapPropType,
  BattlemapSurfaceType,
  Character,
  Combatant,
  CombatState,
  Spell,
} from "@/types/game";
import {
  drawExtraProp,
  drawLighting,
  drawScorch,
  renderTerrainOffscreen,
  terrainCacheKey,
  TILE_PX,
} from "./battlemapPainter";
import {
  blocksSightAt,
  propTags,
  TAG_LABELS,
  terrainInfoAt,
  unitElevationAt,
} from "@/lib/battlemapCore";

export interface BoardVfxEvent {
  id: string;
  kind: "slash" | "arrow" | "spell" | "heal" | "shove" | "hit" | "miss";
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color?: string;
  text?: string;
  radiusFt?: number;
}

interface TacticalBattlemap2DProps {
  combat: CombatState;
  character: Character;
  locationName: string;
  selectedTargetId: string | null;
  activeSpell: Spell | null;
  shoveMode: boolean;
  disabled: boolean;
  vfxQueue?: BoardVfxEvent[];
  onSelectTarget: (id: string) => void;
  onCancelTargeting: () => void;
  onGridMove: (x: number, y: number) => void;
  onWeaponAttack: (targetId: string) => void;
  onShoveTarget: (targetId: string) => void;
  onCastSpell: (spell: Spell, targetX: number, targetY: number, targetId?: string) => void;
  onSyncCombatants: () => void;
  onEndCombatManual: () => void;
  onRepositionToken: (combatantId: string, x: number, y: number) => void;
  onSetTokenAsset: (
    combatantId: string,
    patch: { tokenModelUrl?: string | null; tokenImageUrl?: string | null }
  ) => void;
  onSetMapBiome: (biome: BattlemapBiome) => void;
  onSetMapFloor: (floorImageUrl: string | null) => void;
  onToggleProp: (x: number, y: number, propType: BattlemapPropType | null) => void;
  onToggleSurface: (x: number, y: number, surfaceType: BattlemapSurfaceType | null) => void;
}

type ToolMode = "tactical" | "ruler" | "editor";
type EditorBrush =
  | { kind: "move_token" }
  | { kind: "erase" }
  | { kind: "prop"; propType: BattlemapPropType }
  | { kind: "surface"; surfaceType: BattlemapSurfaceType };


const PROP_PALETTE: Array<{ type: BattlemapPropType; label: string; icon: string }> = [
  { type: "wall", label: "Muro", icon: "🧱" },
  { type: "pillar", label: "Columna", icon: "🏛️" },
  { type: "table", label: "Mesa", icon: "🪑" },
  { type: "barrel", label: "Barril", icon: "🛢️" },
  { type: "crate", label: "Caja", icon: "📦" },
  { type: "tree", label: "Árbol", icon: "🌲" },
  { type: "rock", label: "Roca", icon: "🪨" },
  { type: "brazier", label: "Brasero", icon: "🔥" },
  { type: "campfire", label: "Hoguera", icon: "🏕️" },
  { type: "water", label: "Agua", icon: "🌊" },
  { type: "balcony", label: "Altillo", icon: "🪜" },
  { type: "cart", label: "Carreta", icon: "🛒" },
  { type: "altar", label: "Altar", icon: "⛪" },
  { type: "counter", label: "Barra", icon: "🍺" },
  { type: "chandelier", label: "Lámpara", icon: "🕯️" },
  { type: "shelf", label: "Estantería", icon: "📚" },
  { type: "statue", label: "Estatua", icon: "🗿" },
  { type: "sarcophagus", label: "Sarcófago", icon: "⚰️" },
  { type: "tent", label: "Tienda", icon: "⛺" },
  { type: "stall", label: "Puesto", icon: "🏪" },
  { type: "bush", label: "Matorral", icon: "🌿" },
  { type: "haystack", label: "Heno", icon: "🌾" },
  { type: "ladder", label: "Escalera", icon: "🪜" },
  { type: "log", label: "Tronco", icon: "🪵" },
  { type: "well", label: "Pozo", icon: "⛲" },
];

const SURFACE_PALETTE: Array<{ type: BattlemapSurfaceType; label: string; icon: string }> = [
  { type: "fire", label: "Fuego", icon: "🔥" },
  { type: "grease", label: "Grasa", icon: "🛢️" },
  { type: "difficult", label: "Difícil", icon: "🪨" },
  { type: "water", label: "Charco", icon: "💧" },
  { type: "blood", label: "Sangre", icon: "🩸" },
];

function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Renders a painterly, high-craft top-down 2D biome floor onto an offscreen canvas
 * so the live 60fps loop only blits it in a single drawImage call.
 */
function renderBiomeFloorOffscreen(
  biome: BattlemapBiome,
  cols: number,
  rows: number
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = cols * TILE_PX;
  canvas.height = rows * TILE_PX;
  const ctx = canvas.getContext("2d")!;

  const palettes: Record<
    BattlemapBiome,
    { base: string; alt: string; dark: string; accent: string; grid: string }
  > = {
    tavern: {
      base: "#3c2718",
      alt: "#462e1d",
      dark: "#25170e",
      accent: "#6b3e22",
      grid: "rgba(230,190,114,0.16)",
    },
    warehouse: {
      base: "#30261f",
      alt: "#3a2e25",
      dark: "#1f1813",
      accent: "#59483a",
      grid: "rgba(230,190,114,0.14)",
    },
    street: {
      base: "#2b2d32",
      alt: "#34373e",
      dark: "#1c1e22",
      accent: "#484c54",
      grid: "rgba(230,190,114,0.13)",
    },
    forest: {
      base: "#21311f",
      alt: "#283b25",
      dark: "#162215",
      accent: "#3d3324",
      grid: "rgba(210,235,175,0.13)",
    },
    dungeon: {
      base: "#24252a",
      alt: "#2c2e35",
      dark: "#17181c",
      accent: "#3f424c",
      grid: "rgba(230,190,114,0.14)",
    },
    crypt: {
      base: "#1e222a",
      alt: "#262b36",
      dark: "#13161c",
      accent: "#3c4657",
      grid: "rgba(175,205,235,0.14)",
    },
    cave: {
      base: "#27211d",
      alt: "#312924",
      dark: "#181411",
      accent: "#4a3e35",
      grid: "rgba(220,185,140,0.12)",
    },
    camp: {
      base: "#2a2b1f",
      alt: "#343425",
      dark: "#1c1c14",
      accent: "#4f412b",
      grid: "rgba(230,190,114,0.14)",
    },
    throne: {
      base: "#2b2429",
      alt: "#362d34",
      dark: "#1c171b",
      accent: "#7a2029",
      grid: "rgba(244,212,140,0.2)",
    },
    bridge: {
      base: "#33312d",
      alt: "#3d3a35",
      dark: "#211f1c",
      accent: "#545049",
      grid: "rgba(230,190,114,0.15)",
    },
  };

  const pal = palettes[biome] || palettes.dungeon;
  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * TILE_PX;
      const py = y * TILE_PX;
      const h = hash2d(x, y);

      // Base tile variation
      ctx.fillStyle = (x + y) % 2 === 0 ? pal.base : pal.alt;
      ctx.fillRect(px, py, TILE_PX, TILE_PX);

      // Subtle organic shade variation per tile
      ctx.fillStyle = h > 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.06)";
      ctx.fillRect(px, py, TILE_PX, TILE_PX);

      if (biome === "tavern" || biome === "warehouse") {
        // Horizontal oak floorboards with plank joints and nail dots
        const planks = 4;
        const ph = TILE_PX / planks;
        for (let p = 0; p < planks; p++) {
          const py0 = py + p * ph;
          ctx.fillStyle =
            hash2d(x * 7 + p, y * 13) > 0.5
              ? "rgba(255,220,170,0.03)"
              : "rgba(0,0,0,0.07)";
          ctx.fillRect(px, py0, TILE_PX, ph);
          ctx.strokeStyle = pal.dark;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(px, py0);
          ctx.lineTo(px + TILE_PX, py0);
          ctx.stroke();

          // Staggered vertical plank joint
          const jointX = px + Math.floor(hash2d(x + p * 3, y + p * 5) * (TILE_PX - 16)) + 8;
          ctx.beginPath();
          ctx.moveTo(jointX, py0);
          ctx.lineTo(jointX, py0 + ph);
          ctx.stroke();

          // Tiny iron nail heads
          ctx.fillStyle = "rgba(15,10,8,0.55)";
          ctx.fillRect(jointX - 3, py0 + ph * 0.3, 2, 2);
          ctx.fillRect(jointX + 2, py0 + ph * 0.65, 2, 2);
        }
      } else if (biome === "forest" || biome === "camp") {
        // Organic dirt path & mossy grass tufts
        const distCenter = Math.abs(x - cols / 2 + 0.5);
        if (distCenter < 1.8) {
          ctx.fillStyle = "rgba(92, 72, 48, 0.28)";
          ctx.fillRect(px, py, TILE_PX, TILE_PX);
        }
        for (let i = 0; i < 6; i++) {
          const gx = px + hash2d(x * 11 + i, y * 17) * TILE_PX;
          const gy = py + hash2d(x * 19, y * 23 + i) * TILE_PX;
          const r = 3 + hash2d(x + i, y + i) * 7;
          ctx.fillStyle =
            i % 2 === 0 ? "rgba(74, 118, 62, 0.22)" : "rgba(20, 35, 18, 0.28)";
          ctx.beginPath();
          ctx.arc(gx, gy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (biome === "street") {
        // Cobblestone courses
        ctx.strokeStyle = pal.dark;
        ctx.lineWidth = 1.1;
        const rowsC = 4;
        const rh = TILE_PX / rowsC;
        for (let r = 0; r < rowsC; r++) {
          const offset = (r % 2) * 12;
          for (let c = -1; c < 4; c++) {
            const cx = px + c * 22 + offset;
            const cy = py + r * rh;
            ctx.fillStyle =
              hash2d(x * 13 + c, y * 17 + r) > 0.55
                ? "rgba(255,255,255,0.035)"
                : "rgba(0,0,0,0.06)";
            ctx.beginPath();
            ctx.roundRect(cx + 1, cy + 1, 19, rh - 2, 4);
            ctx.fill();
            ctx.stroke();
          }
        }
      } else if (biome === "throne") {
        // Royal marble + central crimson carpet runner with gold trim
        const isCarpet = x >= Math.floor(cols / 2) - 1 && x <= Math.floor(cols / 2);
        if (isCarpet) {
          ctx.fillStyle = "#5c1720";
          ctx.fillRect(px, py, TILE_PX, TILE_PX);
          ctx.fillStyle = "rgba(244,212,140,0.12)";
          ctx.fillRect(px + 6, py, TILE_PX - 12, TILE_PX);
          if (x === Math.floor(cols / 2) - 1) {
            ctx.fillStyle = "#d4a353";
            ctx.fillRect(px + 3, py, 3, TILE_PX);
          }
          if (x === Math.floor(cols / 2)) {
            ctx.fillStyle = "#d4a353";
            ctx.fillRect(px + TILE_PX - 6, py, 3, TILE_PX);
          }
        } else {
          // Subtle marble veining
          ctx.strokeStyle = "rgba(255,245,235,0.05)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px + h * 20, py);
          ctx.lineTo(px + TILE_PX - h * 15, py + TILE_PX);
          ctx.stroke();
        }
      } else {
        // Dungeon / Crypt / Cave / Bridge flagstones with bevel & mortar
        ctx.strokeStyle = pal.dark;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(px + 2, py + 2, TILE_PX - 4, TILE_PX - 4);
        // Subtle bevel highlight
        ctx.strokeStyle = "rgba(255,255,255,0.04)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + 3, py + TILE_PX - 3);
        ctx.lineTo(px + 3, py + 3);
        ctx.lineTo(px + TILE_PX - 3, py + 3);
        ctx.stroke();

        // Occasional crack
        if (h > 0.72) {
          ctx.strokeStyle = "rgba(0,0,0,0.35)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px + 12, py + 14);
          ctx.lineTo(px + 30, py + 28);
          ctx.lineTo(px + 24, py + 44);
          ctx.stroke();
        }
      }

      // Crisp 5ft grid line
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, TILE_PX - 1, TILE_PX - 1);
    }
  }

  // Subtle parchment/vignette edge border around the whole battlemap
  const edgeGrad = ctx.createRadialGradient(
    canvas.width / 2,
    canvas.height / 2,
    Math.min(canvas.width, canvas.height) * 0.32,
    canvas.width / 2,
    canvas.height / 2,
    Math.max(canvas.width, canvas.height) * 0.72
  );
  edgeGrad.addColorStop(0, "rgba(0,0,0,0)");
  edgeGrad.addColorStop(1, "rgba(6,5,9,0.42)");
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  return canvas;
}

/**
 * Draws an illustrated 2D top-down prop with cast drop shadow & surface detail.
 */
function drawTopDownProp(
  ctx: CanvasRenderingContext2D,
  prop: BattlemapProp,
  timeSec: number
) {
  const cx = prop.x * TILE_PX + TILE_PX / 2;
  const cy = prop.y * TILE_PX + TILE_PX / 2;
  const x0 = prop.x * TILE_PX;
  const y0 = prop.y * TILE_PX;

  ctx.save();

  switch (prop.type) {
    case "water": {
      const shimmer = Math.sin(timeSec * 2.4 + prop.x * 1.1 + prop.y * 0.8) * 0.5 + 0.5;
      ctx.fillStyle = "#12324a";
      ctx.fillRect(x0 + 1, y0 + 1, TILE_PX - 2, TILE_PX - 2);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + shimmer * 0.1})`;
      ctx.fillRect(x0 + 3, y0 + 3, TILE_PX - 6, TILE_PX - 6);
      // Animated ripple arcs
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.22 + shimmer * 0.2})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx - 10 + shimmer * 6, cy - 6, 10, 0.2, 2.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 12 - shimmer * 5, cy + 10, 8, 3.4, 5.4);
      ctx.stroke();
      break;
    }

    case "balcony": {
      // Raised wooden platform with drop shadow & railing highlight
      ctx.fillStyle = "rgba(0,0,0,0.48)";
      ctx.fillRect(x0 + 5, y0 + 8, TILE_PX - 4, TILE_PX - 4);
      ctx.fillStyle = "#5c3f28";
      ctx.fillRect(x0 + 2, y0 + 2, TILE_PX - 4, TILE_PX - 4);
      ctx.strokeStyle = "#8a6240";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 3, y0 + 3, TILE_PX - 6, TILE_PX - 6);
      // Plank seams
      ctx.strokeStyle = "rgba(25,15,8,0.45)";
      ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x0 + 3, y0 + (TILE_PX / 4) * i);
        ctx.lineTo(x0 + TILE_PX - 3, y0 + (TILE_PX / 4) * i);
        ctx.stroke();
      }
      // Elevation badge
      ctx.fillStyle = "rgba(244,212,140,0.8)";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "right";
      ctx.fillText("▲ +5ft", x0 + TILE_PX - 6, y0 + 13);
      break;
    }

    case "wall": {
      // Cast shadow
      ctx.fillStyle = "rgba(0,0,0,0.58)";
      ctx.fillRect(x0 + 7, y0 + 9, TILE_PX - 2, TILE_PX - 2);
      // Heavy architectural stone wall block
      ctx.fillStyle = "#3f3d42";
      ctx.fillRect(x0 + 2, y0 + 2, TILE_PX - 4, TILE_PX - 4);
      // Top bevel cap
      ctx.fillStyle = "#58555c";
      ctx.fillRect(x0 + 7, y0 + 7, TILE_PX - 14, TILE_PX - 14);
      ctx.strokeStyle = "#1c1b1f";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 2, y0 + 2, TILE_PX - 4, TILE_PX - 4);
      // Stone masonry joints
      ctx.strokeStyle = "rgba(18,17,22,0.65)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x0 + 2, cy);
      ctx.lineTo(x0 + TILE_PX - 2, cy);
      ctx.moveTo(cx, y0 + 2);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      break;
    }

    case "pillar": {
      // Cast shadow
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.arc(cx + 6, cy + 7, 25, 0, Math.PI * 2);
      ctx.fill();
      // Carved fluted column
      const grad = ctx.createRadialGradient(cx - 6, cy - 6, 4, cx, cy, 24);
      grad.addColorStop(0, "#7c7772");
      grad.addColorStop(0.7, "#4d4a47");
      grad.addColorStop(1, "#2a2827");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1b1a1c";
      ctx.lineWidth = 2;
      ctx.stroke();
      // Inner brass/stone medallion
      ctx.strokeStyle = "rgba(230,190,114,0.35)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, 13, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "table": {
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.beginPath();
      ctx.roundRect(x0 + 11, y0 + 17, TILE_PX - 16, TILE_PX - 24, 6);
      ctx.fill();
      ctx.fillStyle = "#6c4324";
      ctx.beginPath();
      ctx.roundRect(x0 + 8, y0 + 13, TILE_PX - 16, TILE_PX - 26, 5);
      ctx.fill();
      ctx.strokeStyle = "#2d1a0d";
      ctx.lineWidth = 2;
      ctx.stroke();
      // Plank grain + mug detail
      ctx.strokeStyle = "rgba(30,15,6,0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0 + 9, cy);
      ctx.lineTo(x0 + TILE_PX - 9, cy);
      ctx.stroke();
      ctx.fillStyle = "#d4a353";
      ctx.beginPath();
      ctx.arc(cx + 12, cy - 6, 4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "barrel": {
      ctx.fillStyle = "rgba(0,0,0,0.48)";
      ctx.beginPath();
      ctx.arc(cx + 4, cy + 5, 20, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createRadialGradient(cx - 5, cy - 5, 3, cx, cy, 19);
      g.addColorStop(0, "#85522c");
      g.addColorStop(1, "#452712");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 19, 0, Math.PI * 2);
      ctx.fill();
      // Iron hoop ring
      ctx.strokeStyle = "#252429";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = "rgba(180,185,195,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "crate": {
      ctx.fillStyle = "rgba(0,0,0,0.48)";
      ctx.fillRect(x0 + 16, y0 + 17, TILE_PX - 26, TILE_PX - 26);
      ctx.fillStyle = "#7a5330";
      ctx.fillRect(x0 + 12, y0 + 12, TILE_PX - 24, TILE_PX - 24);
      ctx.strokeStyle = "#36210f";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 12, y0 + 12, TILE_PX - 24, TILE_PX - 24);
      // Cross-brace slat
      ctx.strokeStyle = "#54361d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x0 + 14, y0 + 14);
      ctx.lineTo(x0 + TILE_PX - 14, y0 + TILE_PX - 14);
      ctx.stroke();
      break;
    }

    case "tree": {
      // Soft canopy drop shadow
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.arc(cx + 7, cy + 8, 30, 0, Math.PI * 2);
      ctx.fill();
      // Layered foliage clusters
      const clusters = [
        { ox: -10, oy: -8, r: 17, c: "#1d4224" },
        { ox: 10, oy: -6, r: 16, c: "#234f2a" },
        { ox: -6, oy: 10, r: 16, c: "#19381f" },
        { ox: 8, oy: 9, r: 15, c: "#26572d" },
        { ox: 0, oy: -1, r: 16, c: "#2f6b35" },
      ];
      for (const cl of clusters) {
        ctx.fillStyle = cl.c;
        ctx.beginPath();
        ctx.arc(cx + cl.ox, cy + cl.oy, cl.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(12,26,14,0.6)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 26, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "rock": {
      ctx.fillStyle = "rgba(0,0,0,0.48)";
      ctx.beginPath();
      ctx.ellipse(cx + 5, cy + 6, 25, 20, 0.3, 0, Math.PI * 2);
      ctx.fill();
      const rg = ctx.createRadialGradient(cx - 7, cy - 7, 3, cx, cy, 24);
      rg.addColorStop(0, "#75726d");
      rg.addColorStop(1, "#3b3936");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(cx - 22, cy - 4);
      ctx.lineTo(cx - 8, cy - 21);
      ctx.lineTo(cx + 16, cy - 16);
      ctx.lineTo(cx + 23, cy + 5);
      ctx.lineTo(cx + 6, cy + 20);
      ctx.lineTo(cx - 17, cy + 14);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#1f1e1c";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      break;
    }

    case "campfire":
    case "brazier": {
      const flicker = Math.sin(timeSec * 11 + prop.x * 3) * 0.14 + Math.cos(timeSec * 17 + prop.y) * 0.08;
      // Iron/stone fire bowl
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.beginPath();
      ctx.arc(cx + 3, cy + 4, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = prop.type === "brazier" ? "#2d2a2f" : "#44382e";
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = prop.type === "brazier" ? "#c59648" : "#221b16";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Glowing embers & live flame core
      const fg = ctx.createRadialGradient(cx, cy, 2, cx, cy, 15 + flicker * 8);
      fg.addColorStop(0, "#fff7cc");
      fg.addColorStop(0.45, "#fb923c");
      fg.addColorStop(0.85, "#dc2626");
      fg.addColorStop(1, "rgba(220,38,38,0)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(cx, cy, 16 + flicker * 8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "cart": {
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(x0 + 10, y0 + 16, TILE_PX - 14, TILE_PX - 22);
      ctx.fillStyle = "#6e4727";
      ctx.fillRect(x0 + 7, y0 + 12, TILE_PX - 14, TILE_PX - 24);
      ctx.strokeStyle = "#2b1a0c";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 7, y0 + 12, TILE_PX - 14, TILE_PX - 24);
      // Wheels on sides
      ctx.fillStyle = "#3a2515";
      ctx.fillRect(x0 + 14, y0 + 7, 16, 5);
      ctx.fillRect(x0 + TILE_PX - 30, y0 + 7, 16, 5);
      ctx.fillRect(x0 + 14, y0 + TILE_PX - 12, 16, 5);
      ctx.fillRect(x0 + TILE_PX - 30, y0 + TILE_PX - 12, 16, 5);
      break;
    }

    case "altar": {
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(x0 + 10, y0 + 14, TILE_PX - 14, TILE_PX - 20);
      ctx.fillStyle = "#5a5763";
      ctx.fillRect(x0 + 7, y0 + 10, TILE_PX - 14, TILE_PX - 20);
      ctx.strokeStyle = "#d4a353";
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 10, y0 + 13, TILE_PX - 20, TILE_PX - 26);
      // Crimson cloth runner
      ctx.fillStyle = "#7f1d1d";
      ctx.fillRect(cx - 8, y0 + 10, 16, TILE_PX - 20);
      break;
    }
  }

  ctx.restore();
}

function drawSurfaceTile(
  ctx: CanvasRenderingContext2D,
  type: BattlemapSurfaceType,
  x: number,
  y: number,
  timeSec: number
) {
  const x0 = x * TILE_PX;
  const y0 = y * TILE_PX;
  const cx = x0 + TILE_PX / 2;
  const cy = y0 + TILE_PX / 2;
  ctx.save();

  if (type === "fire") {
    const pulse = 0.25 + Math.sin(timeSec * 9 + x * 2 + y) * 0.1;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, TILE_PX * 0.55);
    g.addColorStop(0, `rgba(253, 224, 71, ${pulse + 0.3})`);
    g.addColorStop(0.55, `rgba(249, 115, 22, ${pulse + 0.2})`);
    g.addColorStop(1, "rgba(220, 38, 38, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, TILE_PX, TILE_PX);
  } else if (type === "grease") {
    ctx.fillStyle = "rgba(22, 20, 18, 0.65)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, TILE_PX * 0.42, TILE_PX * 0.36, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(180, 160, 110, 0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (type === "water") {
    ctx.fillStyle = "rgba(56, 189, 248, 0.22)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, TILE_PX * 0.42, TILE_PX * 0.36, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "blood") {
    ctx.fillStyle = "rgba(153, 27, 27, 0.55)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, TILE_PX * 0.34, TILE_PX * 0.28, 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "difficult") {
    ctx.fillStyle = "rgba(120, 95, 65, 0.28)";
    ctx.fillRect(x0 + 2, y0 + 2, TILE_PX - 4, TILE_PX - 4);
    ctx.strokeStyle = "rgba(230, 190, 114, 0.35)";
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x0 + 5, y0 + 5, TILE_PX - 10, TILE_PX - 10);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

function getTokenMonogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function TacticalBattlemap2D({
  combat,
  character,
  locationName,
  selectedTargetId,
  activeSpell,
  shoveMode,
  disabled,
  vfxQueue = [],
  onSelectTarget,
  onCancelTargeting,
  onGridMove,
  onWeaponAttack,
  onShoveTarget,
  onCastSpell,
  onSyncCombatants,
  onEndCombatManual,
  onRepositionToken,
  onSetTokenAsset,
  onSetMapBiome,
  onSetMapFloor,
  onToggleProp,
  onToggleSurface,
}: TacticalBattlemap2DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [toolMode, setToolMode] = useState<ToolMode>("tactical");
  const [fogEnabled, setFogEnabled] = useState(true);
  const [editorBrush, setEditorBrush] = useState<EditorBrush>({ kind: "move_token" });
  const [studioOpen, setStudioOpen] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [altHeld, setAltHeld] = useState(false);
  const [hoveredTile, setHoveredTile] = useState<{ x: number; y: number } | null>(null);

  const normalizedCombat = useMemo(
    () => ensureBattlemapAndPositions(combat, locationName),
    [combat, locationName]
  );
  const battlemap = normalizedCombat.battlemap!;
  const econ = normalizeEconomy(normalizedCombat.actionEconomy, character.speed || 30);
  const myTurn = isPlayerTurnActive(normalizedCombat);
  const playerUnit = normalizedCombat.combatants.find((c) => c.kind === "player");
  const equippedWeapon = character.inventory.find((i) => i.type === "weapon" && i.equipped);
  const weaponRange = useMemo(() => getWeaponRangeInfo(equippedWeapon), [equippedWeapon]);
  const effectiveMode: ToolMode = altHeld && !activeSpell && !shoveMode ? "ruler" : toolMode;

  const spellMeta = useMemo(
    () => (activeSpell ? inferSpellTacticalMeta(activeSpell) : null),
    [activeSpell]
  );

  // Reachable movement tiles (BFS)
  const reachableMap = useMemo(() => {
    if (!myTurn || !playerUnit || disabled || effectiveMode !== "tactical" || activeSpell || shoveMode) {
      return new Map<string, { x: number; y: number; steps: number; feetCost: number; provokesAoO: boolean }>();
    }
    return computeReachableTiles({
      map: battlemap,
      combatants: normalizedCombat.combatants,
      moverId: playerUnit.id,
      maxFeet: econ.movementFtRemaining,
      disengaged: Boolean(playerUnit.disengaged),
    });
  }, [
    myTurn,
    playerUnit,
    disabled,
    effectiveMode,
    activeSpell,
    shoveMode,
    battlemap,
    normalizedCombat.combatants,
    econ.movementFtRemaining,
  ]);

  // Hover path preview
  const hoveredPath = useMemo(() => {
    if (
      !hoveredTile ||
      !playerUnit ||
      !myTurn ||
      disabled ||
      effectiveMode !== "tactical" ||
      activeSpell ||
      shoveMode
    ) {
      return null;
    }
    if (!reachableMap.has(`${hoveredTile.x},${hoveredTile.y}`)) return null;
    return findGridPath({
      map: battlemap,
      combatants: normalizedCombat.combatants,
      moverId: playerUnit.id,
      startX: playerUnit.x ?? 0,
      startY: playerUnit.y ?? 0,
      targetX: hoveredTile.x,
      targetY: hoveredTile.y,
      maxSteps: Math.floor(econ.movementFtRemaining / TILE_SIZE_FT),
      disengaged: Boolean(playerUnit.disengaged),
    });
  }, [
    hoveredTile,
    playerUnit,
    myTurn,
    disabled,
    effectiveMode,
    activeSpell,
    shoveMode,
    reachableMap,
    battlemap,
    normalizedCombat.combatants,
    econ.movementFtRemaining,
  ]);

  // Spell AoE affected tiles preview
  const spellAffectedTiles = useMemo(() => {
    if (!activeSpell || !spellMeta || !playerUnit || !hoveredTile) return [];
    return getSpellAffectedTiles({
      shape: spellMeta.shape,
      casterX: playerUnit.x ?? 0,
      casterY: playerUnit.y ?? 0,
      targetX: hoveredTile.x,
      targetY: hoveredTile.y,
      radiusFt: spellMeta.radiusFt,
      lengthFt: spellMeta.lengthFt,
      cols: battlemap.cols,
      rows: battlemap.rows,
    });
  }, [activeSpell, spellMeta, playerUnit, hoveredTile, battlemap.cols, battlemap.rows]);

  // What the spell would do where it is aimed: hit chance, or each victim's chance to fail the save
  const spellForecast = useMemo(() => {
    if (!activeSpell || !spellMeta || !playerUnit || !hoveredTile) return null;
    const from = { x: playerUnit.x ?? 0, y: playerUnit.y ?? 0 };
    const distFt = tileDistanceFt(from, hoveredTile);
    const outOfRange = spellMeta.rangeFt > 0 && distFt > spellMeta.rangeFt;
    const blocked =
      spellMeta.rangeFt > 0 && !spellMeta.isHealing && (spellMeta.shape === "single" || spellMeta.shape === "sphere")
        ? Boolean(evaluateLineOfSightAndCover(battlemap, from, hoveredTile).terrainBlocked)
        : false;
    const a = character.abilities;
    const ability = character.spellcastingAbility || (a.int >= a.wis && a.int >= a.cha ? "int" : a.wis >= a.cha ? "wis" : "cha");
    const mod = abilityModifier(a[ability]);
    const prof = proficiencyBonus(character.level);
    const dc = 8 + prof + mod;
    const ref = getSpellReference(activeSpell);
    const perUnit = new Map<string, string>();
    let headline = "";
    const enemies = normalizedCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered);
    if (spellMeta.isHealing) {
      headline = "";
    } else if (spellMeta.shape === "single") {
      const target = enemies.find((e) => e.x === hoveredTile.x && e.y === hoveredTile.y);
      if (target) {
        if (spellMeta.autoHit) {
          headline = `${target.name}: impacto seguro`;
          perUnit.set(target.id, "100%");
        } else {
          const cover = typeof target.x === "number" && typeof target.y === "number"
            ? evaluateLineOfSightAndCover(battlemap, from, { x: target.x, y: target.y }).acBonus
            : 0;
          const pct = Math.round(hitChance(mod + prof, target.ac + cover, target.conditions.includes("restrained") ? "advantage" : "normal") * 100);
          headline = `${target.name}: ${pct}% de impactar${cover ? ` (cobertura +${cover})` : ""}${target.conditions.includes("restrained") ? " · ventaja" : ""}`;
          perUnit.set(target.id, `${pct}%`);
        }
      }
    } else {
      const tiles = new Set(spellAffectedTiles.map((t) => `${t.x},${t.y}`));
      const saveAb = spellMeta.saveAbility || ref.save || "dex";
      const victims = enemies.filter((e) => tiles.has(`${e.x},${e.y}`));
      for (const v of victims) {
        const fail = Math.round((1 - saveSuccessChance(enemySaveBonus(v, saveAb), dc)) * 100);
        perUnit.set(v.id, `${fail}%`);
      }
      const friends = normalizedCombat.combatants.filter(
        (c) => c.kind !== "enemy" && c.currentHp > 0 && tiles.has(`${c.x},${c.y}`)
      );
      const abbr: Record<string, string> = { str: "FUE", dex: "DES", con: "CON", int: "INT", wis: "SAB", cha: "CAR" };
      headline = victims.length
        ? `${victims.length} objetivo${victims.length === 1 ? "" : "s"} · salvación de ${abbr[saveAb]} CD ${dc} · % = probabilidad de que fallen`
        : "Ningún enemigo dentro del área";
      if (friends.length) headline += ` · ⚠ también alcanza a ${friends.map((f) => (f.kind === "player" ? "ti" : f.name)).join(", ")}`;
    }
    return { outOfRange, blocked, headline, perUnit };
  }, [activeSpell, spellMeta, playerUnit, hoveredTile, battlemap, character, normalizedCombat.combatants, spellAffectedTiles]);

  // Camera state (pan + zoom) stored in ref for smooth 60fps interaction
  const cameraRef = useRef({ zoom: 1, panX: 0, panY: 0, initialized: false });
  const dragStateRef = useRef<{
    panning: boolean;
    draggingTokenId: string | null;
    lastClientX: number;
    lastClientY: number;
    dragWorldX: number;
    dragWorldY: number;
  }>({
    panning: false,
    draggingTokenId: null,
    lastClientX: 0,
    lastClientY: 0,
    dragWorldX: 0,
    dragWorldY: 0,
  });

  // Smooth animated token visual positions (lerp toward logical grid x,y!)
  const visualPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  // Image cache for custom floor & circular token portraits
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  // Offscreen cached biome floor canvas
  const floorCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);

  // Active live VFX animations on the canvas
  interface LiveVfx extends BoardVfxEvent {
    startedAt: number;
    durationMs: number;
  }
  const activeVfxRef = useRef<LiveVfx[]>([]);
  const seenVfxIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const now = performance.now();
    for (const ev of vfxQueue) {
      if (seenVfxIdsRef.current.has(ev.id)) continue;
      seenVfxIdsRef.current.add(ev.id);
      activeVfxRef.current.push({
        ...ev,
        startedAt: now,
        durationMs: ev.kind === "spell" ? 950 : ev.kind === "arrow" ? 550 : 750,
      });
    }
  }, [vfxQueue]);

  // Alt key -> instant Ruler tool; Escape -> cancel spell/shove targeting
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(true);
      if (e.key === "Escape") {
        onCancelTargeting();
        setToolMode("tactical");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [onCancelTargeting]);

  const loadCachedImage = (url?: string): HTMLImageElement | null => {
    if (!url) return null;
    const existing = imageCacheRef.current.get(url);
    if (existing) return existing.complete && existing.naturalWidth > 0 ? existing : null;
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    imageCacheRef.current.set(url, img);
    return null;
  };

  const fitCameraToBoard = () => {
    const container = containerRef.current;
    if (!container) return;
    const cw = container.clientWidth || 800;
    const ch = container.clientHeight || 560;
    const mapW = battlemap.cols * TILE_PX;
    const mapH = battlemap.rows * TILE_PX;
    // Big battlefields (up to 30×21) fit whole; the wheel zooms in from there
    const zoom = Math.max(0.3, Math.min((cw - 48) / mapW, (ch - 64) / mapH, 1.35));
    cameraRef.current = {
      zoom,
      panX: (cw - mapW * zoom) / 2,
      panY: (ch - mapH * zoom) / 2 + 10,
      initialized: true,
    };
  };

  useEffect(() => {
    fitCameraToBoard();
    const onResize = () => fitCameraToBoard();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [battlemap.cols, battlemap.rows]);

  // Screen <-> Board coordinate helpers
  const screenToBoard = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { bx: 0, by: 0, gx: -1, gy: -1 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = cameraRef.current;
    const bx = (sx - cam.panX) / cam.zoom;
    const by = (sy - cam.panY) / cam.zoom;
    const gx = Math.floor(bx / TILE_PX);
    const gy = Math.floor(by / TILE_PX);
    return { bx, by, gx, gy };
  };

  // Refs holding latest React state for the 60fps canvas loop
  const latestRef = useRef({
    normalizedCombat,
    battlemap,
    playerUnit,
    selectedTargetId,
    reachableMap,
    hoveredTile,
    hoveredPath,
    effectiveMode,
    activeSpell,
    spellMeta,
    spellAffectedTiles,
    spellForecast,
    shoveMode,
    weaponRange,
    myTurn,
    disabled,
    fogEnabled,
  });
  latestRef.current = {
    normalizedCombat,
    battlemap,
    playerUnit,
    selectedTargetId,
    reachableMap,
    hoveredTile,
    hoveredPath,
    effectiveMode,
    activeSpell,
    spellMeta,
    spellAffectedTiles,
    spellForecast,
    shoveMode,
    weaponRange,
    myTurn,
    disabled,
    fogEnabled,
  };

  // ─── 60FPS CANVAS RENDER LOOP ────────────────────────────────────────────────
  useEffect(() => {
    let rafId = 0;

    const render = (now: number) => {
      rafId = window.requestAnimationFrame(render);
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = container.clientWidth || 800;
      const ch = container.clientHeight || 560;
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
        canvas.style.width = `${cw}px`;
        canvas.style.height = `${ch}px`;
        if (!cameraRef.current.initialized) fitCameraToBoard();
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const st = latestRef.current;
      const { battlemap: map, normalizedCombat: cbt } = st;
      const mapW = map.cols * TILE_PX;
      const mapH = map.rows * TILE_PX;
      const timeSec = now / 1000;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Deep dark-tabletop backdrop outside the battlemap mat
      ctx.fillStyle = "#0b090e";
      ctx.fillRect(0, 0, cw, ch);

      const cam = cameraRef.current;
      ctx.translate(cam.panX, cam.panY);
      ctx.scale(cam.zoom, cam.zoom);

      // Ornate tabletop mat outer shadow & gilded frame
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 32;
      ctx.fillStyle = "#18130e";
      ctx.fillRect(-10, -10, mapW + 20, mapH + 20);
      ctx.restore();
      ctx.strokeStyle = "rgba(230, 190, 114, 0.45)";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(-10, -10, mapW + 20, mapH + 20);

      // 1. FLOOR LAYER (Custom 2D Map Image OR Cached Procedural Biome Floor)
      const customFloorImg = loadCachedImage(map.floorImageUrl);
      if (customFloorImg) {
        ctx.drawImage(customFloorImg, 0, 0, mapW, mapH);
        // Subtle 5ft grid overlay over custom battlemap image
        ctx.strokeStyle = "rgba(244, 212, 140, 0.16)";
        ctx.lineWidth = 1;
        for (let x = 0; x <= map.cols; x++) {
          ctx.beginPath();
          ctx.moveTo(x * TILE_PX, 0);
          ctx.lineTo(x * TILE_PX, mapH);
          ctx.stroke();
        }
        for (let y = 0; y <= map.rows; y++) {
          ctx.beginPath();
          ctx.moveTo(0, y * TILE_PX);
          ctx.lineTo(mapW, y * TILE_PX);
          ctx.stroke();
        }
      } else {
        const floorKey = map.terrain ? terrainCacheKey(map) : `${map.biome}_${map.cols}_${map.rows}`;
        if (!floorCacheRef.current || floorCacheRef.current.key !== floorKey) {
          floorCacheRef.current = {
            key: floorKey,
            canvas: map.terrain
              ? renderTerrainOffscreen(map)
              : renderBiomeFloorOffscreen(map.biome, map.cols, map.rows),
          };
        }
        ctx.drawImage(floorCacheRef.current.canvas, 0, 0);
      }

      // 2. INTERACTIVE SURFACES LAYER (Fire, Grease, Water, Difficult, Blood)
      for (const s of map.surfaces || []) {
        if (s.type === "scorch") drawScorch(ctx, s.x, s.y);
        else drawSurfaceTile(ctx, s.type, s.x, s.y, timeSec);
      }

      // 3. REACHABLE MOVEMENT TILES (BG3 crisp translucent cyan tint; amber/rose if provokes AoO!)
      if (st.reachableMap.size > 0) {
        ctx.save();
        for (const info of st.reachableMap.values()) {
          ctx.fillStyle = info.provokesAoO
            ? "rgba(251, 113, 133, 0.14)"
            : "rgba(56, 189, 248, 0.13)";
          ctx.fillRect(info.x * TILE_PX + 2, info.y * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);
          ctx.strokeStyle = info.provokesAoO
            ? "rgba(251, 113, 133, 0.4)"
            : "rgba(56, 189, 248, 0.34)";
          ctx.lineWidth = 1;
          ctx.strokeRect(info.x * TILE_PX + 2.5, info.y * TILE_PX + 2.5, TILE_PX - 5, TILE_PX - 5);
        }
        ctx.restore();
      }

      // 4. WEAPON RANGE RING around player
      if (st.playerUnit && st.effectiveMode === "tactical" && !st.activeSpell && !st.shoveMode) {
        const pVis = visualPosRef.current.get(st.playerUnit.id) || {
          x: st.playerUnit.x ?? 0,
          y: st.playerUnit.y ?? 0,
        };
        const pcx = pVis.x * TILE_PX + TILE_PX / 2;
        const pcy = pVis.y * TILE_PX + TILE_PX / 2;
        const normalFt = st.weaponRange.isRanged || st.weaponRange.isThrown
          ? st.weaponRange.normalFt
          : st.weaponRange.meleeFt;
        const rPx = (normalFt / 5 + 0.5) * TILE_PX;

        ctx.save();
        ctx.strokeStyle = st.weaponRange.isRanged
          ? "rgba(244, 212, 140, 0.25)"
          : "rgba(251, 113, 133, 0.26)";
        ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(pcx, pcy, rPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 5. TOP-DOWN ILLUSTRATED PROPS LAYER
      for (const prop of map.props) {
        if (!drawExtraProp(ctx, prop, timeSec, map)) drawTopDownProp(ctx, prop, timeSec);
      }

      // 6. LIGHTING: flames glow, dark places stay dark except around lights and the heroes
      drawLighting(ctx, map, cbt.combatants, timeSec);

      // 6B. DYNAMIC 2D LINE-OF-SIGHT FOG OF WAR (Walls, Pillars, Trees cast real tactical shadows!)
      if (st.fogEnabled && st.playerUnit && st.effectiveMode !== "editor") {
        const px = st.playerUnit.x ?? 0;
        const py = st.playerUnit.y ?? 0;
        const viewerElev = unitElevationAt(map, px, py);
        const opaqueSet = new Set<string>();
        for (let oy = 0; oy < map.rows; oy++)
          for (let ox = 0; ox < map.cols; ox++)
            if (blocksSightAt(map, ox, oy, viewerElev)) opaqueSet.add(`${ox},${oy}`);
        if (opaqueSet.size > 0) {
          ctx.save();
          ctx.fillStyle = "rgba(6, 5, 11, 0.56)";
          for (let ty = 0; ty < map.rows; ty++) {
            for (let tx = 0; tx < map.cols; tx++) {
              if (tx === px && ty === py) continue;
              const steps = Math.max(Math.abs(tx - px), Math.abs(ty - py)) * 2;
              let blocked = false;
              for (let s = 1; s < steps; s++) {
                const sx = Math.round(px + ((tx - px) * s) / steps);
                const sy = Math.round(py + ((ty - py) * s) / steps);
                if (sx === tx && sy === ty) break;
                if (sx === px && sy === py) continue;
                if (opaqueSet.has(`${sx},${sy}`)) {
                  blocked = true;
                  break;
                }
              }
              if (blocked) {
                ctx.fillRect(tx * TILE_PX, ty * TILE_PX, TILE_PX, TILE_PX);
              }
            }
          }
          ctx.restore();
        }
      }

      // 7. SPELL AOE TEMPLATE OVERLAY (Sphere / Cone / Line / Single)
      if (st.activeSpell && st.spellMeta && st.spellAffectedTiles.length > 0) {
        ctx.save();
        const col = st.spellMeta.color;
        for (const t of st.spellAffectedTiles) {
          ctx.fillStyle = `${col}38`;
          ctx.fillRect(t.x * TILE_PX + 2, t.y * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);
          ctx.strokeStyle = `${col}cc`;
          ctx.lineWidth = 2;
          ctx.strokeRect(t.x * TILE_PX + 3, t.y * TILE_PX + 3, TILE_PX - 6, TILE_PX - 6);
        }
        // If sphere, also draw crisp glowing blast circle
        if (st.spellMeta.shape === "sphere" && st.hoveredTile) {
          const tx = st.hoveredTile.x * TILE_PX + TILE_PX / 2;
          const ty = st.hoveredTile.y * TILE_PX + TILE_PX / 2;
          ctx.beginPath();
          ctx.arc(tx, ty, (st.spellMeta.radiusFt / 5 + 0.35) * TILE_PX, 0, Math.PI * 2);
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.5;
          ctx.setLineDash([8, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // 8. HOVERED MOVEMENT PATH & OPPORTUNITY ATTACK DANGER ARCS (BG3 signature UX!)
      if (st.hoveredPath && st.hoveredPath.reachable && st.hoveredPath.path.length > 0 && st.playerUnit) {
        ctx.save();
        const pts = [
          { x: st.playerUnit.x ?? 0, y: st.playerUnit.y ?? 0 },
          ...st.hoveredPath.path,
        ];
        const pathColor = st.hoveredPath.provokesAoO ? "#fb7185" : "#f4d48c";
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const px = p.x * TILE_PX + TILE_PX / 2;
          const py = p.y * TILE_PX + TILE_PX / 2;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Destination tile ring
        const dest = pts[pts.length - 1];
        const dcx = dest.x * TILE_PX + TILE_PX / 2;
        const dcy = dest.y * TILE_PX + TILE_PX / 2;
        ctx.beginPath();
        ctx.arc(dcx, dcy, 16, 0, Math.PI * 2);
        ctx.fillStyle = st.hoveredPath.provokesAoO
          ? "rgba(244, 63, 94, 0.3)"
          : "rgba(244, 212, 140, 0.28)";
        ctx.fill();
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // AoO Red Danger Threat Lines from threatening enemies!
        if (st.hoveredPath.provokesAoO) {
          for (const enemy of st.hoveredPath.aooEnemies) {
            if (typeof enemy.x !== "number" || typeof enemy.y !== "number") continue;
            const ex = enemy.x * TILE_PX + TILE_PX / 2;
            const ey = enemy.y * TILE_PX + TILE_PX / 2;
            ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(ex, ey, TILE_PX * 1.15, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Foot cost pill right next to destination
        const label = st.hoveredPath.provokesAoO
          ? `${st.hoveredPath.feetCost} ft · ⚡ AdO!`
          : `${st.hoveredPath.feetCost} ft`;
        ctx.font = "bold 11px monospace";
        const tw = ctx.measureText(label).width + 14;
        ctx.fillStyle = st.hoveredPath.provokesAoO ? "rgba(136,19,55,0.92)" : "rgba(18,15,22,0.9)";
        ctx.beginPath();
        ctx.roundRect(dcx - tw / 2, dcy - 36, tw, 20, 6);
        ctx.fill();
        ctx.strokeStyle = pathColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, dcx, dcy - 26);
        ctx.restore();
      }

      // 9. RULER TOOL / LINE-OF-SIGHT RAY
      if (st.effectiveMode === "ruler" && st.playerUnit && st.hoveredTile) {
        const px = (st.playerUnit.x ?? 0) * TILE_PX + TILE_PX / 2;
        const py = (st.playerUnit.y ?? 0) * TILE_PX + TILE_PX / 2;
        const tx = st.hoveredTile.x * TILE_PX + TILE_PX / 2;
        const ty = st.hoveredTile.y * TILE_PX + TILE_PX / 2;
        const distFt = tileDistanceFt(
          { x: st.playerUnit.x ?? 0, y: st.playerUnit.y ?? 0 },
          st.hoveredTile
        );
        const cover = evaluateLineOfSightAndCover(
          map,
          { x: st.playerUnit.x ?? 0, y: st.playerUnit.y ?? 0 },
          st.hoveredTile
        );

        ctx.save();
        ctx.strokeStyle = "#f4d48c";
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.setLineDash([]);

        const mx = (px + tx) / 2;
        const my = (py + ty) / 2;
        const txt = `${distFt} pies (${Math.round(distFt / 5)} cas.)${cover.acBonus > 0 ? ` · +${cover.acBonus} CA` : ""}`;
        ctx.font = "bold 11px monospace";
        const w = ctx.measureText(txt).width + 16;
        ctx.fillStyle = "rgba(15,12,18,0.92)";
        ctx.beginPath();
        ctx.roundRect(mx - w / 2, my - 12, w, 24, 7);
        ctx.fill();
        ctx.strokeStyle = "#e6be72";
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.fillStyle = "#fef08a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, mx, my);
        ctx.restore();
      }

      // 10. CIRCULAR VTT TOKENS (FICHAS REDONDAS) WITH SMOOTH ANIMATION
      const activeCombatantId =
        cbt.combatants[
          ((cbt.turnIndex % Math.max(1, cbt.combatants.length)) + cbt.combatants.length) %
            Math.max(1, cbt.combatants.length)
        ]?.id;

      // Sort dead tokens first so living tokens always render cleanly on top
      const sortedUnits = [...cbt.combatants].sort((a, b) => {
        if (a.currentHp <= 0 && b.currentHp > 0) return -1;
        if (a.currentHp > 0 && b.currentHp <= 0) return 1;
        return 0;
      });

      for (const unit of sortedUnits) {
        const targetGX = unit.x ?? 0;
        const targetGY = unit.y ?? 0;

        let vis = visualPosRef.current.get(unit.id);
        if (!vis) {
          vis = { x: targetGX, y: targetGY };
          visualPosRef.current.set(unit.id, vis);
        } else {
          // Smooth exponential glide when token moves on the board!
          vis.x += (targetGX - vis.x) * 0.18;
          vis.y += (targetGY - vis.y) * 0.18;
          if (Math.abs(targetGX - vis.x) < 0.01) vis.x = targetGX;
          if (Math.abs(targetGY - vis.y) < 0.01) vis.y = targetGY;
        }

        const isDraggingThis = dragStateRef.current.draggingTokenId === unit.id;
        const cx = isDraggingThis
          ? dragStateRef.current.dragWorldX
          : vis.x * TILE_PX + TILE_PX / 2;
        const cy = isDraggingThis
          ? dragStateRef.current.dragWorldY
          : vis.y * TILE_PX + TILE_PX / 2;

        const dead = unit.currentHp <= 0;
        const yielded = Boolean(unit.surrendered) && !dead;
        const isSelected = unit.id === st.selectedTargetId;
        const isActiveTurn = unit.id === activeCombatantId && !dead;
        const tokenR = dead ? 21 : 27;

        const isInSpellAoe =
          !dead &&
          st.spellAffectedTiles.some((t) => t.x === unit.x && t.y === unit.y);

        ctx.save();

        // Active turn pulsing golden aura
        if (isActiveTurn) {
          const pulse = 3 + Math.sin(timeSec * 5) * 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, tokenR + 6 + pulse, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(244, 212, 140, 0.72)";
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        // Selected enemy / AoE target ring
        if (isSelected || isInSpellAoe) {
          ctx.beginPath();
          ctx.arc(cx, cy, tokenR + 5, 0, Math.PI * 2);
          ctx.strokeStyle = isInSpellAoe ? "#fb923c" : "#fb7185";
          ctx.lineWidth = 3;
          ctx.stroke();
        }

        // Token drop shadow (longer and softer the higher the unit stands)
        const unitElev = unit.elevation ?? 0;
        ctx.fillStyle = unitElev > 0 ? "rgba(0,0,0,0.42)" : "rgba(0,0,0,0.62)";
        ctx.beginPath();
        ctx.arc(cx + 3 + unitElev * 6, cy + 5 + unitElev * 9, tokenR + 1 + unitElev * 2, 0, Math.PI * 2);
        ctx.fill();

        // Token base medallion fill
        const factionColors =
          unit.kind === "player"
            ? { ring: "#e6be72", inner: "#272017", glow: "#f4d48c" }
            : unit.kind === "companion"
              ? { ring: "#34d399", inner: "#122922", glow: "#6ee7b7" }
              : { ring: "#e11d48", inner: "#2b1018", glow: "#fb7185" };

        ctx.beginPath();
        ctx.arc(cx, cy, tokenR, 0, Math.PI * 2);
        ctx.fillStyle = dead ? "#1c1917" : factionColors.inner;
        ctx.fill();

        // Circular Portrait Image (if uploaded) OR Stylized Dark-Fantasy Emblem
        const portrait = loadCachedImage(unit.tokenImageUrl);
        if (portrait) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, tokenR - 3, 0, Math.PI * 2);
          ctx.clip();
          if (dead) ctx.filter = "grayscale(100%) brightness(45%)";
          ctx.drawImage(
            portrait,
            cx - (tokenR - 3),
            cy - (tokenR - 3),
            (tokenR - 3) * 2,
            (tokenR - 3) * 2
          );
          ctx.restore();
        } else {
          // Radial depth sheen inside medallion
          const ig = ctx.createRadialGradient(cx - 7, cy - 8, 3, cx, cy, tokenR);
          ig.addColorStop(0, dead ? "#363331" : "rgba(255,255,255,0.16)");
          ig.addColorStop(1, "rgba(0,0,0,0.35)");
          ctx.fillStyle = ig;
          ctx.beginPath();
          ctx.arc(cx, cy, tokenR - 2, 0, Math.PI * 2);
          ctx.fill();

          // Monogram / Skull for dead
          ctx.fillStyle = dead ? "#78716c" : factionColors.glow;
          ctx.font = dead ? "18px sans-serif" : "bold 15px Georgia, serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(dead ? "☠" : yielded ? "🏳" : getTokenMonogram(unit.name), cx, cy + 1);
        }

        // Ornate metallic outer bezel ring
        ctx.beginPath();
        ctx.arc(cx, cy, tokenR, 0, Math.PI * 2);
        ctx.strokeStyle = dead ? "#57534e" : yielded ? "#e7e5e4" : factionColors.ring;
        ctx.lineWidth = dead ? 2 : 3.5;
        ctx.stroke();

        // Odds of the aimed spell on this creature (hit chance, or chance to fail the save)
        const odds = !dead && st.spellForecast?.perUnit.get(unit.id);
        if (odds) {
          ctx.font = "bold 11px ui-monospace, monospace";
          const w = ctx.measureText(odds).width + 12;
          ctx.fillStyle = "rgba(20,14,10,0.92)";
          ctx.beginPath();
          ctx.roundRect(cx - w / 2, cy - tokenR - 24, w, 17, 6);
          ctx.fill();
          ctx.strokeStyle = "#fb923c";
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = "#fed7aa";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(odds, cx, cy - tokenR - 15.5);
        }

        // Height badge (bottom-left)
        if (!dead && unitElev > 0) {
          ctx.fillStyle = "#141118";
          ctx.beginPath();
          ctx.roundRect(cx - tokenR - 6, cy + tokenR - 13, 30, 15, 5);
          ctx.fill();
          ctx.strokeStyle = "rgba(125,211,252,0.85)";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = "#bae6fd";
          ctx.font = "bold 9px ui-monospace, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`▲${unitElev * 10}`, cx - tokenR + 9, cy + tokenR - 5.5);
        }

        // Radial HP Arc around the outer rim (living units)
        if (!dead) {
          const hpPct = Math.max(0, Math.min(1, unit.currentHp / Math.max(1, unit.maxHp)));
          const hpColor =
            hpPct > 0.55 ? "#34d399" : hpPct > 0.25 ? "#fbbf24" : "#f43f5e";
          ctx.beginPath();
          ctx.arc(
            cx,
            cy,
            tokenR + 2.5,
            -Math.PI / 2,
            -Math.PI / 2 + Math.PI * 2 * hpPct
          );
          ctx.strokeStyle = hpColor;
          ctx.lineWidth = 3;
          ctx.lineCap = "round";
          ctx.stroke();

          // Compact AC Shield Pip (top-right)
          ctx.fillStyle = "#141118";
          ctx.beginPath();
          ctx.arc(cx + tokenR - 4, cy - tokenR + 4, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#c59648";
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.fillStyle = "#fef08a";
          ctx.font = "bold 9px monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`${unit.ac}`, cx + tokenR - 4, cy - tokenR + 4.5);

          // Status badge (Hidden / Dodging / Raging / Prone / Cover)
          const statusIcons: string[] = [];
          if (unit.hidden) statusIcons.push("👁");
          if (unit.dodging) statusIcons.push("🛡");
          if (unit.raging) statusIcons.push("🔥");
          if (unit.conditions.includes("prone")) statusIcons.push("⬇");
          if (unit.cover) statusIcons.push("🧱");
          if (statusIcons.length > 0) {
            ctx.font = "11px sans-serif";
            ctx.textAlign = "left";
            ctx.fillText(statusIcons.join(""), cx - tokenR - 2, cy - tokenR + 4);
          }

          // Clean nameplate pill beneath token
          const shortName =
            unit.name.length > 13 ? `${unit.name.slice(0, 12)}…` : unit.name;
          ctx.font = "bold 10px system-ui, sans-serif";
          const nw = ctx.measureText(shortName).width + 12;
          ctx.fillStyle = "rgba(10, 9, 14, 0.84)";
          ctx.beginPath();
          ctx.roundRect(cx - nw / 2, cy + tokenR + 4, nw, 15, 5);
          ctx.fill();
          ctx.fillStyle = unit.kind === "enemy" ? "#fecdd3" : "#fef3c7";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(shortName, cx, cy + tokenR + 11.5);
        }

        ctx.restore();
      }

      // 11. LIVE CANVAS COMBAT VFX (Slashes, Arrows, Spell Blasts, Floating Damage!)
      const remainingVfx: LiveVfx[] = [];
      for (const v of activeVfxRef.current) {
        const progress = (now - v.startedAt) / v.durationMs;
        if (progress >= 1) continue;
        remainingVfx.push(v);

        const fx = v.fromX * TILE_PX + TILE_PX / 2;
        const fy = v.fromY * TILE_PX + TILE_PX / 2;
        const tx = v.toX * TILE_PX + TILE_PX / 2;
        const ty = v.toY * TILE_PX + TILE_PX / 2;
        const alpha = 1 - progress;

        ctx.save();
        if (v.kind === "slash") {
          const ang = Math.atan2(ty - fy, tx - fx);
          ctx.translate(tx, ty);
          ctx.rotate(ang);
          ctx.strokeStyle = v.color || `rgba(254, 240, 138, ${alpha})`;
          ctx.lineWidth = 6 * alpha + 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.arc(-8, 0, 28, -1.1 + progress * 0.6, 1.1);
          ctx.stroke();
        } else if (v.kind === "arrow") {
          const px = fx + (tx - fx) * Math.min(1, progress * 1.4);
          const py = fy + (ty - fy) * Math.min(1, progress * 1.4);
          const tailX = fx + (tx - fx) * Math.max(0, progress * 1.4 - 0.35);
          const tailY = fy + (ty - fy) * Math.max(0, progress * 1.4 - 0.35);
          ctx.strokeStyle = v.color || "#fde047";
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(px, py);
          ctx.stroke();
        } else if (v.kind === "spell") {
          const maxR = ((v.radiusFt || 10) / 5 + 0.4) * TILE_PX;
          const r = maxR * Math.sin(progress * Math.PI * 0.6);
          const g = ctx.createRadialGradient(tx, ty, 4, tx, ty, Math.max(10, r));
          g.addColorStop(0, `rgba(255, 255, 255, ${alpha * 0.7})`);
          g.addColorStop(0.5, `${v.color || "#f97316"}${Math.round(alpha * 170).toString(16).padStart(2, "0")}`);
          g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(tx, ty, Math.max(10, r), 0, Math.PI * 2);
          ctx.fill();
        }

        // Rising floating combat text
        if (v.text) {
          const riseY = ty - 26 - progress * 34;
          ctx.font = "900 15px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillStyle = `rgba(0,0,0,${alpha * 0.85})`;
          ctx.fillText(v.text, tx + 1.5, riseY + 1.5);
          ctx.fillStyle = v.color || `rgba(254, 240, 138, ${alpha})`;
          ctx.globalAlpha = Math.min(1, alpha * 1.4);
          ctx.fillText(v.text, tx, riseY);
        }
        ctx.restore();
      }
      activeVfxRef.current = remainingVfx;

      ctx.restore();
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // ─── POINTER INTERACTION (Zoom, Pan, Click-to-Move, Attack, Spell, Editor) ──
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = cameraRef.current;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.min(2.2, Math.max(0.3, cam.zoom * factor));
    const scaleRatio = nextZoom / cam.zoom;
    cam.panX = sx - (sx - cam.panX) * scaleRatio;
    cam.panY = sy - (sy - cam.panY) * scaleRatio;
    cam.zoom = nextZoom;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { bx, by, gx, gy } = screenToBoard(e.clientX, e.clientY);

    // Right-click or Middle-click always pans the tactical camera
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      dragStateRef.current.panning = true;
      dragStateRef.current.lastClientX = e.clientX;
      dragStateRef.current.lastClientY = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (gx < 0 || gy < 0 || gx >= battlemap.cols || gy >= battlemap.rows) {
      // Dragging outside the board also pans smoothly
      dragStateRef.current.panning = true;
      dragStateRef.current.lastClientX = e.clientX;
      dragStateRef.current.lastClientY = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // EDITOR MODE
    if (effectiveMode === "editor") {
      if (editorBrush.kind === "move_token") {
        const unitHere = normalizedCombat.combatants.find(
          (c) => c.x === gx && c.y === gy
        );
        if (unitHere) {
          dragStateRef.current.draggingTokenId = unitHere.id;
          dragStateRef.current.dragWorldX = bx;
          dragStateRef.current.dragWorldY = by;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      } else if (editorBrush.kind === "erase") {
        onToggleProp(gx, gy, null);
        onToggleSurface(gx, gy, null);
      } else if (editorBrush.kind === "prop") {
        onToggleProp(gx, gy, editorBrush.propType);
      } else if (editorBrush.kind === "surface") {
        onToggleSurface(gx, gy, editorBrush.surfaceType);
      }
      return;
    }

    if (disabled || effectiveMode === "ruler") return;

    const unitHere = normalizedCombat.combatants.find(
      (c) => c.currentHp > 0 && c.x === gx && c.y === gy
    );

    // SPELL TARGETING MODE
    if (activeSpell && spellMeta) {
      onCastSpell(activeSpell, gx, gy, unitHere?.id);
      return;
    }

    // SHOVE MODE
    if (shoveMode) {
      if (unitHere && unitHere.kind === "enemy") {
        onShoveTarget(unitHere.id);
      }
      return;
    }

    // TACTICAL MODE: Click enemy -> Select (or Attack if already selected!)
    if (unitHere && unitHere.kind === "enemy") {
      if (selectedTargetId === unitHere.id && myTurn && !econ.actionUsed) {
        onWeaponAttack(unitHere.id);
      } else {
        onSelectTarget(unitHere.id);
      }
      return;
    }

    // Click reachable tile -> Move smoothly!
    if (myTurn && reachableMap.has(`${gx},${gy}`)) {
      onGridMove(gx, gy);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragStateRef.current;
    if (ds.panning) {
      const dx = e.clientX - ds.lastClientX;
      const dy = e.clientY - ds.lastClientY;
      ds.lastClientX = e.clientX;
      ds.lastClientY = e.clientY;
      cameraRef.current.panX += dx;
      cameraRef.current.panY += dy;
      return;
    }

    const { bx, by, gx, gy } = screenToBoard(e.clientX, e.clientY);
    if (ds.draggingTokenId) {
      ds.dragWorldX = bx;
      ds.dragWorldY = by;
    }

    if (gx >= 0 && gy >= 0 && gx < battlemap.cols && gy < battlemap.rows) {
      setHoveredTile((prev) => (prev && prev.x === gx && prev.y === gy ? prev : { x: gx, y: gy }));
    } else {
      setHoveredTile(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragStateRef.current;
    if (ds.panning) {
      ds.panning = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      return;
    }
    if (ds.draggingTokenId) {
      const tokenId = ds.draggingTokenId;
      ds.draggingTokenId = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const { gx, gy } = screenToBoard(e.clientX, e.clientY);
      if (gx >= 0 && gy >= 0 && gx < battlemap.cols && gy < battlemap.rows) {
        onRepositionToken(tokenId, gx, gy);
      }
    }
  };

  // Upload custom 2D map or circular portrait PNG
  const handleAssetUpload = async (
    file: File,
    kind: "floor" | "portrait",
    combatantId?: string
  ) => {
    setUploadError(null);
    const key = `${kind}:${combatantId || "map"}`;
    setUploadingKey(key);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/assets/upload", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error subiendo archivo.");
      if (kind === "floor") {
        onSetMapFloor(data.url);
      } else if (combatantId) {
        onSetTokenAsset(combatantId, { tokenImageUrl: data.url });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Error subiendo archivo.");
    } finally {
      setUploadingKey(null);
    }
  };

  // Hover inspection info
  const hoveredUnit = hoveredTile
    ? normalizedCombat.combatants.find(
        (c) => c.currentHp > 0 && c.x === hoveredTile.x && c.y === hoveredTile.y
      )
    : undefined;
  const hoveredProp = hoveredTile
    ? battlemap.props.find((p) => p.x === hoveredTile.x && p.y === hoveredTile.y)
    : undefined;
  const hoveredTerrain = hoveredTile ? terrainInfoAt(battlemap, hoveredTile.x, hoveredTile.y) : null;
  const hoveredHeight = hoveredTile ? unitElevationAt(battlemap, hoveredTile.x, hoveredTile.y) : 0;
  const hoveredDistFt =
    hoveredTile && playerUnit
      ? tileDistanceFt({ x: playerUnit.x ?? 0, y: playerUnit.y ?? 0 }, hoveredTile)
      : null;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#0b090e] select-none">
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
        className={`h-full w-full block ${
          activeSpell
            ? "cursor-crosshair"
            : shoveMode
              ? "cursor-pointer"
              : effectiveMode === "ruler"
                ? "cursor-crosshair"
                : effectiveMode === "editor"
                  ? "cursor-cell"
                  : "cursor-pointer"
        }`}
      />

      {/* TOP-LEFT COMPACT TACTICAL TOOLBAR */}
      <div className="pointer-events-auto absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
        <div className="liquid-glass flex items-center gap-1 rounded-xl border-amber-400/35 px-2.5 py-1.5 text-[11px] font-semibold text-[#f4d48c]">
          <Sparkles className="h-3.5 w-3.5 text-[#e6be72]" />
          <span>{battlemap.title || BIOME_LABELS[battlemap.biome]}</span>
          <span className="ml-1 rounded bg-black/45 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
            5 pies/cas.
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            onCancelTargeting();
            setToolMode("tactical");
          }}
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
            effectiveMode === "tactical" && !activeSpell && !shoveMode
              ? "border-amber-400 bg-amber-500/25 text-amber-100"
              : "border-white/15 bg-black/65 text-stone-300 hover:border-amber-400/50"
          }`}
        >
          <Swords className="h-3.5 w-3.5" /> Táctico
        </button>

        <button
          type="button"
          onClick={() => setToolMode((m) => (m === "ruler" ? "tactical" : "ruler"))}
          title="Regla de distancias y cobertura (o mantén Alt)"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
            effectiveMode === "ruler"
              ? "border-amber-400 bg-amber-500/25 text-amber-100"
              : "border-white/15 bg-black/65 text-stone-300 hover:border-amber-400/50"
          }`}
        >
          <Ruler className="h-3.5 w-3.5" /> Regla
        </button>

        <button
          type="button"
          onClick={() => {
            onCancelTargeting();
            setToolMode((m) => (m === "editor" ? "tactical" : "editor"));
          }}
          title="Editar el mapa, pintar fuego/obstáculos o mover fichas libremente"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
            effectiveMode === "editor"
              ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
              : "border-white/15 bg-black/65 text-stone-300 hover:border-amber-400/50"
          }`}
        >
          <Pencil className="h-3.5 w-3.5" /> Editar Mesa
        </button>

        <button
          type="button"
          onClick={() => setFogEnabled((v) => !v)}
          title="Activar/desactivar Niebla de Guerra por Línea de Visión (sombras detrás de muros y columnas)"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
            fogEnabled
              ? "border-sky-400/60 bg-sky-500/20 text-sky-100"
              : "border-white/15 bg-black/65 text-stone-400 hover:border-amber-400/50"
          }`}
        >
          <Eye className="h-3.5 w-3.5" /> Niebla LoS
        </button>

        <button
          type="button"
          onClick={() => setStudioOpen((v) => !v)}
          title="Cambiar bioma, subir mapa 2D o retratos de fichas"
          className="inline-flex items-center gap-1 rounded-xl border border-amber-400/35 bg-black/65 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5" /> Escenario / Retratos
        </button>
      </div>

      {/* TOP-RIGHT QUICK CONTROLS */}
      <div className="pointer-events-auto absolute top-3 right-3 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={fitCameraToBoard}
          title="Centrar y ajustar cámara"
          className="rounded-xl border border-white/15 bg-black/65 p-1.5 text-stone-300 hover:border-amber-400/50 hover:text-amber-100 cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onSyncCombatants}
          title="Sincronizar enemigos y aliados desde la narración actual"
          className="inline-flex items-center gap-1 rounded-xl border border-amber-400/35 bg-black/65 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Sincronizar
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onEndCombatManual}
          title="Finalizar combate manualmente"
          className="rounded-xl border border-rose-500/35 bg-black/65 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
        >
          Fin Combate
        </button>
      </div>

      {/* ACTIVE SPELL OR SHOVE TARGETING BANNER */}
      {(activeSpell || shoveMode) && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-amber-400/60 bg-black/85 px-4 py-2 text-xs text-amber-100 shadow-2xl backdrop-blur-md">
          {activeSpell ? (
            <>
              <Flame className="h-4 w-4 text-orange-400" />
              <span>
                Apuntando <strong>{activeSpell.name}</strong> ({spellMeta?.shape === "sphere" ? `Esfera ${spellMeta.radiusFt}ft` : spellMeta?.shape === "cone" ? `Cono ${spellMeta.lengthFt}ft` : spellMeta?.shape === "line" ? `Línea ${spellMeta.lengthFt}ft` : `Objetivo ${spellMeta?.rangeFt}ft`}) — Haz clic en el tablero para lanzar
                {spellForecast && (spellForecast.outOfRange || spellForecast.blocked || spellForecast.headline) && (
                  <span
                    className={`mt-0.5 block font-semibold ${
                      spellForecast.outOfRange || spellForecast.blocked ? "text-rose-300" : "text-orange-200"
                    }`}
                  >
                    {spellForecast.outOfRange
                      ? `Fuera de alcance (${spellMeta?.rangeFt} pies)`
                      : spellForecast.blocked
                        ? "Sin línea de visión: un muro se interpone"
                        : spellForecast.headline}
                  </span>
                )}
              </span>
            </>
          ) : (
            <>
              <Crosshair className="h-4 w-4 text-amber-300" />
              <span>
                <strong>Empujar (Acción):</strong> haz clic en un enemigo a 5 pies para empujarlo 5 pies hacia atrás o derribarlo
              </span>
            </>
          )}
          <button
            type="button"
            onClick={onCancelTargeting}
            className="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] hover:bg-white/20 cursor-pointer"
          >
            Cancelar [Esc]
          </button>
        </div>
      )}

      {/* LIVE TABLETOP EDITOR PALETTE */}
      {effectiveMode === "editor" && (
        <div className="pointer-events-auto absolute top-14 left-3 z-20 max-w-md rounded-2xl border border-emerald-400/45 bg-black/85 p-3 text-xs backdrop-blur-xl shadow-2xl">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-emerald-200">
            <span>🛠️ Editor de Mesa en Vivo</span>
            <button
              type="button"
              onClick={() => setToolMode("tactical")}
              className="rounded p-0.5 text-stone-400 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mb-2 flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setEditorBrush({ kind: "move_token" })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                editorBrush.kind === "move_token"
                  ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                  : "border-white/10 bg-white/5 text-stone-300"
              }`}
            >
              <Move className="h-3 w-3" /> Arrastrar Fichas
            </button>
            <button
              type="button"
              onClick={() => setEditorBrush({ kind: "erase" })}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                editorBrush.kind === "erase"
                  ? "border-rose-400 bg-rose-500/25 text-rose-100"
                  : "border-white/10 bg-white/5 text-stone-300"
              }`}
            >
              <Eraser className="h-3 w-3" /> Borrar Casilla
            </button>
          </div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-stone-400">
            Obstáculos / Props
          </div>
          <div className="mb-2 flex flex-wrap gap-1">
            {PROP_PALETTE.map((p) => (
              <button
                key={p.type}
                type="button"
                onClick={() => setEditorBrush({ kind: "prop", propType: p.type })}
                className={`rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                  editorBrush.kind === "prop" && editorBrush.propType === p.type
                    ? "border-amber-400 bg-amber-500/25 text-amber-100"
                    : "border-white/10 bg-white/5 text-stone-300 hover:border-amber-400/40"
                }`}
              >
                {p.icon} {p.label}
              </button>
            ))}
          </div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-stone-400">
            Superficies tácticas (estilo BG3)
          </div>
          <div className="flex flex-wrap gap-1">
            {SURFACE_PALETTE.map((s) => (
              <button
                key={s.type}
                type="button"
                onClick={() => setEditorBrush({ kind: "surface", surfaceType: s.type })}
                className={`rounded-lg border px-2 py-1 text-[11px] cursor-pointer ${
                  editorBrush.kind === "surface" && editorBrush.surfaceType === s.type
                    ? "border-orange-400 bg-orange-500/25 text-orange-100"
                    : "border-white/10 bg-white/5 text-stone-300 hover:border-orange-400/40"
                }`}
              >
                {s.icon} {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Examine sheet of the hovered creature (top-right, over the board) */}
      {hoveredUnit && hoveredUnit.kind !== "player" && (
        <div
          className={`pointer-events-none absolute right-3 top-14 z-20 max-h-[calc(100%-7rem)] w-[300px] overflow-y-auto rounded-xl border bg-[#120f14]/95 p-3 text-xs text-stone-200 shadow-[0_14px_38px_rgba(0,0,0,0.85)] backdrop-blur-md ${
            hoveredUnit.kind === "enemy" ? "border-rose-400/40" : "border-emerald-400/40"
          }`}
        >
          <EnemyStatCard unit={hoveredUnit} distanceFt={hoveredDistFt} />
        </div>
      )}

      {/* BOTTOM-LEFT LIVE TACTICAL INSPECTOR BAR */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2">
        {hoveredUnit ? (
          <div className="liquid-glass flex items-center gap-2.5 rounded-xl border-amber-400/40 px-3 py-1.5 text-xs">
            <span className="font-bold text-amber-100">{hoveredUnit.name}</span>
            <span className="font-mono text-rose-200">
              PG {hoveredUnit.currentHp}/{hoveredUnit.maxHp}
            </span>
            <span className="font-mono text-amber-200">CA {hoveredUnit.ac}</span>
            {hoveredDistFt !== null && (
              <span className="font-mono text-sky-200">{hoveredDistFt} pies</span>
            )}
            {hoveredUnit.kind === "enemy" && (
              <span className="text-[10px] text-amber-300">
                {selectedTargetId === hoveredUnit.id
                  ? "· Clic de nuevo para ATACAR"
                  : "· Clic para seleccionar"}
              </span>
            )}
          </div>
        ) : hoveredProp ? (
          <div className="liquid-glass flex items-center gap-2 rounded-xl border-white/15 px-3 py-1.5 text-xs text-stone-200">
            <span>{(hoveredProp.label || hoveredProp.type).replace(/\s*\([^)]*\)\s*$/, "")}</span>
            {hoveredProp.cover !== "none" && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                {hoveredProp.cover === "three_quarters" ? "Cobertura ¾ (+5 CA)" : "Cobertura ½ (+2 CA)"}
              </span>
            )}
            {propTags(hoveredProp).filter((t) => t !== "fire_source").map((t) => (
              <span key={t} className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200">
                {TAG_LABELS[t]}
              </span>
            ))}
          </div>
        ) : hoveredTerrain && (hoveredTerrain.difficult || hoveredHeight > 0 || !hoveredTerrain.walkable) && !hoveredPath?.provokesAoO ? (
          <div className="liquid-glass flex items-center gap-2 rounded-xl border-white/15 px-3 py-1.5 text-xs text-stone-200">
            <span>{hoveredTerrain.label}</span>
            {hoveredHeight > 0 && (
              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-200">
                Altura {hoveredHeight * 10} pies · +2 al atacar desde arriba
              </span>
            )}
            {hoveredTerrain.difficult && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200">Terreno difícil (×2 movimiento)</span>
            )}
            {!hoveredTerrain.walkable && (
              <span className="text-[10px] text-stone-400">Describe en el chat cómo superarlo</span>
            )}
          </div>
        ) : hoveredPath?.provokesAoO ? (
          <div className="flex items-center gap-1.5 rounded-xl border border-rose-500/55 bg-rose-950/85 px-3 py-1.5 text-xs font-semibold text-rose-200">
            <AlertTriangle className="h-3.5 w-3.5" />
            ¡Moverte aquí provoca Ataque de Oportunidad! (Usa Destrabarse)
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-black/55 px-3 py-1.5 text-[11px] text-stone-400 backdrop-blur-md">
            <Footprints className="mr-1 inline h-3 w-3 text-sky-300" />
            Clic en casilla azul: mover · Clic en enemigo: fijar/atacar · Rueda: zoom · Clic der.: mover cámara
          </div>
        )}
      </div>

      {/* SCENARIO & TOKEN PORTRAIT STUDIO DRAWER */}
      {studioOpen && (
        <div className="pointer-events-auto absolute top-14 right-3 z-20 max-h-[75%] w-80 overflow-y-auto rounded-2xl border border-amber-400/45 bg-[#120f17]/95 p-4 text-xs shadow-2xl backdrop-blur-xl">
          <div className="mb-3 flex items-center justify-between">
            <div className="font-display text-sm font-bold text-[#f4d48c]">
              Escenario 2D y Fichas
            </div>
            <button
              type="button"
              onClick={() => setStudioOpen(false)}
              className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {uploadError && (
            <div className="mb-2 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">
              {uploadError}
            </div>
          )}

          {/* Biome Switcher */}
          <div className="mb-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Bioma del tablero
            </div>
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(BIOME_LABELS) as BattlemapBiome[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onSetMapBiome(b)}
                  className={`rounded-lg border px-2 py-1 text-left text-[11px] transition cursor-pointer ${
                    battlemap.biome === b
                      ? "border-amber-400 bg-amber-500/20 text-amber-100"
                      : "border-white/10 bg-white/[0.03] text-stone-300 hover:border-amber-400/40"
                  }`}
                >
                  {BIOME_LABELS[b]}
                </button>
              ))}
            </div>
          </div>

          {/* Custom 2D Battlemap Image */}
          <div className="mb-3 border-t border-white/10 pt-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Mapa 2D personalizado (PNG/JPG/WEBP)
            </div>
            <div className="flex items-center gap-2">
              <label className="brass-pill inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-amber-200">
                <Upload className="h-3.5 w-3.5" />
                {uploadingKey === "floor:map" ? "Subiendo..." : "Subir mapa 2D"}
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAssetUpload(f, "floor");
                    e.target.value = "";
                  }}
                />
              </label>
              {battlemap.floorImageUrl && (
                <button
                  type="button"
                  onClick={() => onSetMapFloor(null)}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200 cursor-pointer"
                >
                  Quitar
                </button>
              )}
            </div>
          </div>

          {/* Circular Token Portraits */}
          <div className="border-t border-white/10 pt-3">
            <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Retratos de fichas redondas
            </div>
            <div className="space-y-1.5">
              {normalizedCombat.combatants.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-amber-100">{c.name}</div>
                    <div className="text-[10px] text-stone-400">
                      {c.kind === "player" ? "Héroe" : c.kind === "companion" ? "Aliado" : "Enemigo"}
                    </div>
                  </div>
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25">
                    <ImageIcon className="h-3 w-3" />
                    {uploadingKey === `portrait:${c.id}` ? "..." : c.tokenImageUrl ? "Cambiar" : "Retrato"}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleAssetUpload(f, "portrait", c.id);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
