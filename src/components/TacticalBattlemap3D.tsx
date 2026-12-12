"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  AlertTriangle,
  Box,
  Compass,
  Crosshair,
  Eye,
  Footprints,
  Image as ImageIcon,
  Layers,
  Move,
  RefreshCw,
  Ruler,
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
import {
  BattlemapBiome,
  BattlemapProp,
  Character,
  Combatant,
  CombatState,
} from "@/types/game";

interface TacticalBattlemap3DProps {
  combat: CombatState;
  character: Character;
  locationName: string;
  selectedTargetId: string | null;
  disabled: boolean;
  onSelectTarget: (id: string) => void;
  onGridMove: (x: number, y: number) => void;
  onWeaponAttack: (targetId: string) => void;
  onSyncCombatants: () => void;
  onEndCombatManual: () => void;
  onRepositionToken: (combatantId: string, x: number, y: number) => void;
  onSetTokenAsset: (
    combatantId: string,
    patch: { tokenModelUrl?: string | null; tokenImageUrl?: string | null }
  ) => void;
  onSetMapBiome: (biome: BattlemapBiome) => void;
  onSetMapFloor: (floorImageUrl: string | null) => void;
}

type ToolMode = "tactical" | "ruler" | "reposition";

const TILE_WORLD = 1.0;

function gridToWorld(x: number, y: number, cols: number, rows: number): { wx: number; wz: number } {
  return {
    wx: (x - (cols - 1) / 2) * TILE_WORLD,
    wz: (y - (rows - 1) / 2) * TILE_WORLD,
  };
}

function worldToGrid(wx: number, wz: number, cols: number, rows: number): { x: number; y: number } | null {
  const x = Math.round(wx / TILE_WORLD + (cols - 1) / 2);
  const y = Math.round(wz / TILE_WORLD + (rows - 1) / 2);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}

function createBiomeFloorTexture(biome: BattlemapBiome, cols: number, rows: number): THREE.CanvasTexture {
  const tilePx = 64;
  const canvas = document.createElement("canvas");
  canvas.width = cols * tilePx;
  canvas.height = rows * tilePx;
  const ctx = canvas.getContext("2d")!;

  const palettes: Record<BattlemapBiome, { base: string; alt: string; accent: string; line: string }> = {
    tavern: { base: "#3a2719", alt: "#46301f", accent: "#2a1b10", line: "rgba(230,190,114,0.22)" },
    warehouse: { base: "#2f2620", alt: "#382d25", accent: "#201914", line: "rgba(230,190,114,0.20)" },
    street: { base: "#2c2d30", alt: "#35373b", accent: "#1e1f22", line: "rgba(230,190,114,0.18)" },
    forest: { base: "#233022", alt: "#2b3b27", accent: "#3c3224", line: "rgba(210,225,170,0.18)" },
    dungeon: { base: "#262529", alt: "#2f2e34", accent: "#1b1a1f", line: "rgba(230,190,114,0.20)" },
    crypt: { base: "#22242a", alt: "#2b2e37", accent: "#17181d", line: "rgba(180,200,225,0.20)" },
    cave: { base: "#282320", alt: "#332c28", accent: "#1a1614", line: "rgba(220,185,140,0.17)" },
    camp: { base: "#2c2b21", alt: "#363326", accent: "#473b29", line: "rgba(230,190,114,0.18)" },
    throne: { base: "#2b2327", alt: "#352a2f", accent: "#5a2428", line: "rgba(244,212,140,0.28)" },
    bridge: { base: "#33312e", alt: "#3c3935", accent: "#22201d", line: "rgba(230,190,114,0.20)" },
  };
  const pal = palettes[biome] || palettes.dungeon;

  ctx.fillStyle = pal.base;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Procedural tile & material texture per biome
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = x * tilePx;
      const py = y * tilePx;
      const hash = ((x * 73856093) ^ (y * 19349663)) & 255;

      ctx.fillStyle = (x + y) % 2 === 0 ? pal.base : pal.alt;
      ctx.fillRect(px, py, tilePx, tilePx);

      if (biome === "tavern" || biome === "warehouse") {
        // Wood plank planks
        ctx.strokeStyle = pal.accent;
        ctx.lineWidth = 1.5;
        for (let p = 1; p < 4; p++) {
          ctx.beginPath();
          ctx.moveTo(px, py + p * (tilePx / 4));
          ctx.lineTo(px + tilePx, py + p * (tilePx / 4));
          ctx.stroke();
        }
      } else if (biome === "throne" && x >= 4 && x <= 7) {
        // Royal crimson runner carpet down center!
        ctx.fillStyle = "#5b1c22";
        ctx.fillRect(px, py, tilePx, tilePx);
        if (x === 4) {
          ctx.fillStyle = "#c99c4a";
          ctx.fillRect(px + 2, py, 4, tilePx);
        }
        if (x === 7) {
          ctx.fillStyle = "#c99c4a";
          ctx.fillRect(px + tilePx - 6, py, 4, tilePx);
        }
      } else if (biome === "forest" || biome === "camp") {
        // Organic dirt path & moss speckles
        if (Math.abs(x - cols / 2) < 1.5) {
          ctx.fillStyle = "rgba(86, 67, 45, 0.45)";
          ctx.fillRect(px, py, tilePx, tilePx);
        }
        ctx.fillStyle = hash % 2 === 0 ? "rgba(18,30,18,0.28)" : "rgba(95,120,70,0.14)";
        ctx.beginPath();
        ctx.arc(px + (hash % 44) + 10, py + ((hash * 3) % 44) + 10, 6 + (hash % 8), 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Chiselled stone speckles
        ctx.fillStyle = hash % 2 === 0 ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.12)";
        ctx.fillRect(px + 4, py + 4, tilePx - 8, tilePx - 8);
      }

      // Crisp 5ft grid lines
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1.25;
      ctx.strokeRect(px + 0.5, py + 0.5, tilePx - 1, tilePx - 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createTokenLabelSprite(unit: Combatant): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 280;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;

  const dead = unit.currentHp <= 0;
  const pct = Math.max(0, Math.min(1, unit.currentHp / Math.max(1, unit.maxHp)));

  // Pill background
  ctx.fillStyle = dead ? "rgba(18,16,15,0.82)" : "rgba(14,12,10,0.88)";
  ctx.strokeStyle =
    unit.kind === "player"
      ? "#f4d48c"
      : unit.kind === "companion"
        ? "#34d399"
        : dead
          ? "#57534e"
          : "#fb7185";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(6, 6, 268, 84, 16);
  ctx.fill();
  ctx.stroke();

  // Name
  ctx.fillStyle = dead ? "#a8a29e" : "#fef3c7";
  ctx.font = "bold 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  const shortName = unit.name.length > 18 ? `${unit.name.slice(0, 17)}…` : unit.name;
  ctx.fillText(shortName, 140, 34);

  // HP Bar
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.beginPath();
  ctx.roundRect(20, 46, 168, 16, 8);
  ctx.fill();

  const barColor =
    unit.kind === "player"
      ? "#eab308"
      : unit.kind === "companion"
        ? "#10b981"
        : "#f43f5e";
  if (pct > 0) {
    ctx.fillStyle = barColor;
    ctx.beginPath();
    ctx.roundRect(20, 46, Math.max(12, Math.round(168 * pct)), 16, 8);
    ctx.fill();
  }

  // HP + AC text
  ctx.fillStyle = "#e7e5e4";
  ctx.font = "bold 17px monospace";
  ctx.textAlign = "right";
  ctx.fillText(`CA ${unit.ac}`, 262, 60);

  ctx.textAlign = "left";
  ctx.font = "bold 15px monospace";
  const statusIcons = [
    unit.surprised ? "⚡" : "",
    unit.dodging ? "🛡️" : "",
    unit.hidden ? "👁️" : "",
    unit.raging ? "🔥" : "",
    unit.morale === "broken" && unit.kind === "enemy" ? "🏳️" : "",
  ]
    .filter(Boolean)
    .join(" ");
  ctx.fillText(
    dead ? "☠ Abatido" : `${unit.currentHp}/${unit.maxHp} PG ${statusIcons}`,
    22,
    80
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.38, 0.47, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function buildProceduralFigurine(unit: Combatant, charClass?: string): THREE.Group {
  const fig = new THREE.Group();
  const isPlayer = unit.kind === "player";
  const isAlly = unit.kind === "companion";
  const bodyColor = isPlayer ? 0x3b4d63 : isAlly ? 0x1f5c4b : 0x5c222a;
  const accentColor = isPlayer ? 0xe6be72 : isAlly ? 0x34d399 : 0x9f1239;
  const skinColor = 0xd6b497;

  const armorMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    roughness: 0.45,
    metalness: 0.42,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.3,
    metalness: 0.72,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.65,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd4d4d8,
    roughness: 0.22,
    metalness: 0.88,
  });

  // Cloak / Lower Tunic
  const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.42, 12), armorMat);
  lower.position.y = 0.21;
  lower.castShadow = true;
  fig.add(lower);

  // Torso & Pauldrons
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.16, 0.34, 12), armorMat);
  torso.position.y = 0.56;
  torso.castShadow = true;
  fig.add(torso);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.06, 12), trimMat);
  belt.position.y = 0.41;
  fig.add(belt);

  const leftPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), trimMat);
  leftPauldron.position.set(-0.22, 0.67, 0);
  leftPauldron.castShadow = true;
  fig.add(leftPauldron);

  const rightPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), trimMat);
  rightPauldron.position.set(0.22, 0.67, 0);
  rightPauldron.castShadow = true;
  fig.add(rightPauldron);

  // Head + Helmet/Hood
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 14), skinMat);
  head.position.y = 0.86;
  head.castShadow = true;
  fig.add(head);

  const cls = (isPlayer ? charClass || "" : unit.notes || unit.name).toLowerCase();
  const isMage = /mago|hechic|brujo|cl[eé]rigo|druida|bardo/.test(cls);
  const isRogue = /p[ií]caro|picaro|explorador|asesin/.test(cls);

  if (isRogue) {
    // Hooded cowl
    const hood = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.24, 10),
      new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.85 })
    );
    hood.position.set(0, 0.93, -0.02);
    hood.rotation.x = -0.18;
    fig.add(hood);
  } else if (isMage) {
    // Wizard hat / circlet
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 14), trimMat);
    brim.position.y = 0.95;
    fig.add(brim);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.30, 12), armorMat);
    cone.position.y = 1.1;
    fig.add(cone);
  } else {
    // Crested helm
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), steelMat);
    helm.position.y = 0.88;
    fig.add(helm);
    if (isPlayer || isAlly) {
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.22), trimMat);
      crest.position.set(0, 1.01, -0.02);
      fig.add(crest);
    }
  }

  // Weapon & Shield
  if (isMage) {
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 1.05, 8),
      new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.7 })
    );
    staff.position.set(0.28, 0.54, 0.12);
    staff.rotation.x = 0.12;
    fig.add(staff);
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.09, 0),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.1,
      })
    );
    orb.position.set(0.28, 1.08, 0.18);
    fig.add(orb);
  } else if (isRogue) {
    // Twin blades
    const blade1 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.42, 0.06), steelMat);
    blade1.position.set(0.26, 0.56, 0.16);
    blade1.rotation.x = 0.65;
    fig.add(blade1);
    const blade2 = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.055), steelMat);
    blade2.position.set(-0.26, 0.52, 0.16);
    blade2.rotation.x = 0.55;
    fig.add(blade2);
  } else {
    // Sword + Kite shield
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.66, 0.075), steelMat);
    blade.position.set(0.29, 0.68, 0.18);
    blade.rotation.x = 0.48;
    blade.castShadow = true;
    fig.add(blade);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.05), trimMat);
    guard.position.set(0.29, 0.42, 0.04);
    fig.add(guard);

    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.30), trimMat);
    shield.position.set(-0.26, 0.54, 0.12);
    shield.rotation.y = 0.25;
    shield.castShadow = true;
    fig.add(shield);
  }

  return fig;
}

function buildPropMesh(
  prop: BattlemapProp,
  fireLights: THREE.PointLight[],
  flameMeshes: THREE.Mesh[]
): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b472a, roughness: 0.78 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x452b18, roughness: 0.85 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.88 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.45, metalness: 0.72 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc99c4a, roughness: 0.32, metalness: 0.8 });

  switch (prop.type) {
    case "table": {
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.68), woodMat);
      top.position.y = 0.44;
      top.castShadow = true;
      top.receiveShadow = true;
      g.add(top);
      for (const [lx, lz] of [[-0.34, -0.26], [0.34, -0.26], [-0.34, 0.26], [0.34, 0.26]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.44, 0.07), darkWoodMat);
        leg.position.set(lx, 0.22, lz);
        leg.castShadow = true;
        g.add(leg);
      }
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8), brassMat);
      mug.position.set(0.14, 0.53, -0.05);
      g.add(mug);
      break;
    }
    case "barrel": {
      const cask = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.58, 12), woodMat);
      cask.position.set(-0.14, 0.29, 0.08);
      cask.castShadow = true;
      g.add(cask);
      const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 12), ironMat);
      hoop.position.set(-0.14, 0.42, 0.08);
      g.add(hoop);
      const cask2 = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.48, 12), darkWoodMat);
      cask2.position.set(0.2, 0.24, -0.14);
      cask2.castShadow = true;
      g.add(cask2);
      break;
    }
    case "crate": {
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.52, 0.56), woodMat);
      c1.position.set(-0.08, 0.26, 0.04);
      c1.castShadow = true;
      c1.receiveShadow = true;
      g.add(c1);
      const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.38), darkWoodMat);
      c2.position.set(0.16, 0.62, -0.08);
      c2.rotation.y = 0.32;
      c2.castShadow = true;
      g.add(c2);
      break;
    }
    case "pillar": {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.68), stoneMat);
      plinth.position.y = 0.09;
      plinth.castShadow = true;
      g.add(plinth);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 1.55, 12), stoneMat);
      col.position.y = 0.92;
      col.castShadow = true;
      g.add(col);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 0.66), stoneMat);
      cap.position.y = 1.72;
      cap.castShadow = true;
      g.add(cap);
      break;
    }
    case "wall": {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.15, 0.88), stoneMat);
      wall.position.y = 0.575;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
      break;
    }
    case "tree": {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.72, 8), darkWoodMat);
      trunk.position.y = 0.36;
      trunk.castShadow = true;
      g.add(trunk);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x264829, roughness: 0.9 });
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.72, 8), leafMat);
      c1.position.y = 0.92;
      c1.castShadow = true;
      g.add(c1);
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 8), leafMat);
      c2.position.y = 1.32;
      c2.castShadow = true;
      g.add(c2);
      break;
    }
    case "rock": {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), stoneMat);
      rock.position.y = 0.26;
      rock.scale.set(1.15, 0.82, 0.95);
      rock.rotation.set(0.3, 0.8, 0.1);
      rock.castShadow = true;
      g.add(rock);
      break;
    }
    case "campfire":
    case "brazier": {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.18, prop.type === "brazier" ? 0.52 : 0.14, 10),
        prop.type === "brazier" ? ironMat : stoneMat
      );
      bowl.position.y = prop.type === "brazier" ? 0.26 : 0.07;
      bowl.castShadow = true;
      g.add(bowl);
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.42, 7),
        new THREE.MeshStandardMaterial({
          color: 0xff8c1a,
          emissive: 0xff5500,
          emissiveIntensity: 2.2,
          transparent: true,
          opacity: 0.92,
        })
      );
      flame.position.y = prop.type === "brazier" ? 0.66 : 0.28;
      g.add(flame);
      flameMeshes.push(flame);

      const light = new THREE.PointLight(0xff9438, 2.6, 5.5, 1.8);
      light.position.y = prop.type === "brazier" ? 1.05 : 0.75;
      g.add(light);
      fireLights.push(light);
      break;
    }
    case "balcony": {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.56, 0.98), darkWoodMat);
      deck.position.y = 0.28;
      deck.receiveShadow = true;
      deck.castShadow = true;
      g.add(deck);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.06, 0.06), brassMat);
      rail.position.set(0, 0.86, 0.45);
      g.add(rail);
      for (const px of [-0.44, 0.44]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), woodMat);
        post.position.set(px, 0.71, 0.45);
        g.add(post);
      }
      break;
    }
    case "cart": {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.26, 0.62), woodMat);
      bed.position.y = 0.34;
      bed.castShadow = true;
      g.add(bed);
      for (const wz of [-0.34, 0.34]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12), darkWoodMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(0, 0.22, wz);
        g.add(wheel);
      }
      break;
    }
    case "water": {
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, 0.06, 0.98),
        new THREE.MeshStandardMaterial({
          color: 0x0c4a6e,
          roughness: 0.12,
          metalness: 0.45,
          transparent: true,
          opacity: 0.88,
        })
      );
      tile.position.y = 0.01;
      g.add(tile);
      break;
    }
    case "altar": {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.54, 0.56), stoneMat);
      slab.position.y = 0.27;
      slab.castShadow = true;
      g.add(slab);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.07, 0.60), brassMat);
      trim.position.y = 0.56;
      g.add(trim);
      break;
    }
  }
  return g;
}

export function TacticalBattlemap3D({
  combat,
  character,
  locationName,
  selectedTargetId,
  disabled,
  onSelectTarget,
  onGridMove,
  onWeaponAttack,
  onSyncCombatants,
  onEndCombatManual,
  onRepositionToken,
  onSetTokenAsset,
  onSetMapBiome,
  onSetMapFloor,
}: TacticalBattlemap3DProps) {
  const normalizedCombat = useMemo(
    () => ensureBattlemapAndPositions(combat, locationName),
    [combat, locationName]
  );
  const map = normalizedCombat.battlemap!;

  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const floorMeshRef = useRef<THREE.Mesh | null>(null);
  const propGroupRef = useRef<THREE.Group | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const hoverGroupRef = useRef<THREE.Group | null>(null);
  const tokenMapRef = useRef<
    Map<
      string,
      {
        root: THREE.Group;
        modelSlot: THREE.Group;
        ring: THREE.Mesh;
        sprite: THREE.Sprite;
        targetPos: THREE.Vector3;
        targetFacing: number;
        signature: string;
        dead: boolean;
      }
    >
  >(new Map());
  const fireLightsRef = useRef<THREE.PointLight[]>([]);
  const flameMeshesRef = useRef<THREE.Mesh[]>([]);
  const gltfLoaderRef = useRef<GLTFLoader | null>(null);
  const gltfCacheRef = useRef<Map<string, THREE.Group>>(new Map());

  const [toolMode, setToolMode] = useState<ToolMode>("tactical");
  const [altPressed, setAltPressed] = useState(false);
  const [showRangeOverlay, setShowRangeOverlay] = useState(true);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTargetId, setStudioTargetId] = useState<string>(character.id);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [repositionPickedId, setRepositionPickedId] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    distFt: number;
    label: string;
    detail: string;
    warning?: string;
  } | null>(null);

  const effectiveMode: ToolMode = altPressed ? "ruler" : toolMode;

  const playerUnit = useMemo(
    () => normalizedCombat.combatants.find((c) => c.kind === "player"),
    [normalizedCombat.combatants]
  );
  const livingEnemies = useMemo(
    () => normalizedCombat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0),
    [normalizedCombat.combatants]
  );
  const activeTarget = useMemo(() => {
    if (selectedTargetId) {
      const found = livingEnemies.find((e) => e.id === selectedTargetId);
      if (found) return found;
    }
    return livingEnemies[0] || null;
  }, [livingEnemies, selectedTargetId]);

  const weapon = useMemo(
    () => character.inventory.find((i) => i.type === "weapon" && i.equipped),
    [character.inventory]
  );
  const weaponRange = useMemo(() => getWeaponRangeInfo(weapon), [weapon]);
  const econ = normalizeEconomy(normalizedCombat.actionEconomy, character.speed || 30);
  const myTurn = isPlayerTurnActive(normalizedCombat);

  const reachableTiles = useMemo(() => {
    if (!playerUnit || !myTurn || disabled || effectiveMode !== "tactical") {
      return new Map();
    }
    return computeReachableTiles({
      map,
      combatants: normalizedCombat.combatants,
      moverId: playerUnit.id,
      maxFeet: econ.movementFtRemaining,
      disengaged: Boolean(playerUnit.disengaged),
    });
  }, [
    playerUnit,
    myTurn,
    disabled,
    effectiveMode,
    map,
    normalizedCombat.combatants,
    econ.movementFtRemaining,
  ]);

  // Keep fresh refs for pointer handlers without rebuilding WebGL scene
  const stateRef = useRef({
    normalizedCombat,
    map,
    playerUnit,
    activeTarget,
    reachableTiles,
    weaponRange,
    effectiveMode,
    myTurn,
    disabled,
    repositionPickedId,
    econ,
    onSelectTarget,
    onGridMove,
    onWeaponAttack,
    onRepositionToken,
  });
  stateRef.current = {
    normalizedCombat,
    map,
    playerUnit,
    activeTarget,
    reachableTiles,
    weaponRange,
    effectiveMode,
    myTurn,
    disabled,
    repositionPickedId,
    econ,
    onSelectTarget,
    onGridMove,
    onWeaponAttack,
    onRepositionToken,
  };

  // Alt key temporary ruler shortcut
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltPressed(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltPressed(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // 1. Initialize Three.js WebGL tabletop scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0908);
    scene.fog = new THREE.FogExp2(0x0b0908, 0.022);
    sceneRef.current = scene;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 540;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 10.5, 9.8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.18;
    controls.minPolarAngle = 0.18;
    controls.minDistance = 4.5;
    controls.maxDistance = 22;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    controlsRef.current = controls;

    // Warm tabletop studio lighting
    const hemi = new THREE.HemisphereLight(0xfde6c4, 0x1b1922, 0.72);
    scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xfff1d6, 1.35);
    dirLight.position.set(7, 14, 8);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.set(2048, 2048);
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 34;
    dirLight.shadow.camera.left = -10;
    dirLight.shadow.camera.right = 10;
    dirLight.shadow.camera.top = 10;
    dirLight.shadow.camera.bottom = -10;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.38);
    rimLight.position.set(-9, 8, -7);
    scene.add(rimLight);

    // Outer luxury mahogany & brass tabletop frame
    const boardW = map.cols * TILE_WORLD;
    const boardH = map.rows * TILE_WORLD;

    const tableBase = new THREE.Mesh(
      new THREE.BoxGeometry(boardW + 1.1, 0.45, boardH + 1.1),
      new THREE.MeshStandardMaterial({ color: 0x1a120d, roughness: 0.75, metalness: 0.1 })
    );
    tableBase.position.y = -0.25;
    tableBase.receiveShadow = true;
    scene.add(tableBase);

    const brassTrimMat = new THREE.MeshStandardMaterial({
      color: 0xc99c4a,
      roughness: 0.28,
      metalness: 0.82,
    });
    const trimTop = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.36, 0.1, 0.16), brassTrimMat);
    trimTop.position.set(0, 0.02, -boardH / 2 - 0.08);
    scene.add(trimTop);
    const trimBot = trimTop.clone();
    trimBot.position.z = boardH / 2 + 0.08;
    scene.add(trimBot);
    const trimLeft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, boardH + 0.36), brassTrimMat);
    trimLeft.position.set(-boardW / 2 - 0.08, 0.02, 0);
    scene.add(trimLeft);
    const trimRight = trimLeft.clone();
    trimRight.position.x = boardW / 2 + 0.08;
    scene.add(trimRight);

    // Floor board plane (raycast target)
    const floorGeo = new THREE.PlaneGeometry(boardW, boardH);
    const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.08 });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    floorMeshRef.current = floorMesh;

    const propGroup = new THREE.Group();
    scene.add(propGroup);
    propGroupRef.current = propGroup;

    const overlayGroup = new THREE.Group();
    scene.add(overlayGroup);
    overlayGroupRef.current = overlayGroup;

    const hoverGroup = new THREE.Group();
    scene.add(hoverGroup);
    hoverGroupRef.current = hoverGroup;

    gltfLoaderRef.current = new GLTFLoader();

    // Pointer raycasting (distinguish clean clicks from camera orbit drags!)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;
    let lastClickedEnemy: { id: string; time: number } | null = null;

    const getPointerIntersection = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObject(floorMesh, false);
      if (hits.length === 0) return null;
      const pt = hits[0].point;
      const cur = stateRef.current;
      const cell = worldToGrid(pt.x, pt.z, cur.map.cols, cur.map.rows);
      return cell ? { ...cell, point: pt } : null;
    };

    const clearHoverVisuals = () => {
      while (hoverGroup.children.length > 0) {
        const ch = hoverGroup.children[0];
        hoverGroup.remove(ch);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const hit = getPointerIntersection(e);
      clearHoverVisuals();
      if (!hit) {
        setHoverInfo(null);
        return;
      }

      const cur = stateRef.current;
      const { wx, wz } = gridToWorld(hit.x, hit.y, cur.map.cols, cur.map.rows);

      // Subtle hovered cell cursor frame
      const cursorMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.36, 0.46, 4),
        new THREE.MeshBasicMaterial({
          color: cur.effectiveMode === "ruler" ? 0xf4d48c : 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      cursorMesh.rotation.x = -Math.PI / 2;
      cursorMesh.rotation.z = Math.PI / 4;
      cursorMesh.position.set(wx, 0.04, wz);
      hoverGroup.add(cursorMesh);

      const unitHere = cur.normalizedCombat.combatants.find(
        (c) => c.currentHp > 0 && c.x === hit.x && c.y === hit.y
      );
      const propHere = cur.map.props.find((p) => p.x === hit.x && p.y === hit.y);
      const px = cur.playerUnit?.x ?? 0;
      const py = cur.playerUnit?.y ?? 0;
      const distFt = tileDistanceFt({ x: px, y: py }, { x: hit.x, y: hit.y });
      const coverEval = evaluateLineOfSightAndCover(cur.map, { x: px, y: py }, { x: hit.x, y: hit.y });

      if (cur.effectiveMode === "ruler" && cur.playerUnit) {
        const pWorld = gridToWorld(px, py, cur.map.cols, cur.map.rows);
        const start = new THREE.Vector3(pWorld.wx, 0.45, pWorld.wz);
        const end = new THREE.Vector3(wx, 0.45, wz);
        const mid = start.clone().lerp(end, 0.5);
        mid.y += Math.min(2.2, 0.4 + distFt * 0.03);
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const pts = curve.getPoints(24);
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const inRange =
          distFt <=
          (cur.weaponRange.isRanged || cur.weaponRange.isThrown
            ? cur.weaponRange.longFt
            : cur.weaponRange.meleeFt);
        const lineMat = new THREE.LineBasicMaterial({
          color: inRange ? 0xf4d48c : 0xf43f5e,
        });
        hoverGroup.add(new THREE.Line(lineGeo, lineMat));

        setHoverInfo({
          x: hit.x,
          y: hit.y,
          distFt,
          label: unitHere ? `Regla → ${unitHere.name}` : `Casilla (${hit.x + 1}, ${hit.y + 1})`,
          detail: `${distFt} pies (${Math.round(distFt / TILE_SIZE_FT)} casillas) · ${
            inRange ? "En alcance de arma" : "Fuera de alcance"
          }${coverEval.reason ? ` · ${coverEval.reason}` : ""}`,
        });
        return;
      }

      if (cur.effectiveMode === "reposition") {
        setHoverInfo({
          x: hit.x,
          y: hit.y,
          distFt,
          label: cur.repositionPickedId
            ? "Haz clic para soltar la ficha aquí"
            : unitHere
              ? `Clic para mover a ${unitHere.name}`
              : `Casilla (${hit.x + 1}, ${hit.y + 1})`,
          detail: "Modo Edición DM (sin coste de movimiento)",
        });
        return;
      }

      // Tactical mode: draw path preview if tile is reachable!
      const reachInfo = cur.reachableTiles.get(`${hit.x},${hit.y}`);
      if (reachInfo && cur.playerUnit) {
        const pathRes = findGridPath({
          map: cur.map,
          combatants: cur.normalizedCombat.combatants,
          moverId: cur.playerUnit.id,
          startX: px,
          startY: py,
          targetX: hit.x,
          targetY: hit.y,
          maxSteps: Math.floor(cur.econ.movementFtRemaining / TILE_SIZE_FT),
          disengaged: Boolean(cur.playerUnit.disengaged),
        });
        if (pathRes.path.length > 1) {
          const pts = pathRes.path.map((p) => {
            const w = gridToWorld(p.x, p.y, cur.map.cols, cur.map.rows);
            return new THREE.Vector3(w.wx, 0.08, w.wz);
          });
          const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
          const lineMat = new THREE.LineBasicMaterial({
            color: pathRes.provokesAoO ? 0xfb7185 : 0xf4d48c,
          });
          hoverGroup.add(new THREE.Line(lineGeo, lineMat));
        }

        setHoverInfo({
          x: hit.x,
          y: hit.y,
          distFt: reachInfo.feetCost,
          label: `Mover a (${hit.x + 1}, ${hit.y + 1})`,
          detail: `Cuesta ${reachInfo.feetCost} pies (${reachInfo.steps} casillas) · Quedarán ${Math.max(
            0,
            cur.econ.movementFtRemaining - reachInfo.feetCost
          )} pies`,
          warning: reachInfo.provokesAoO
            ? "¡Atención! Salir de cuerpo a cuerpo provoca Ataque de Oportunidad (usa Destrabarse primero)"
            : undefined,
        });
        return;
      }

      if (unitHere) {
        const inReach =
          distFt <=
          (cur.weaponRange.isRanged || cur.weaponRange.isThrown
            ? cur.weaponRange.longFt
            : cur.weaponRange.meleeFt);
        setHoverInfo({
          x: hit.x,
          y: hit.y,
          distFt,
          label: `${unitHere.name} (PG ${unitHere.currentHp}/${unitHere.maxHp} · CA ${unitHere.ac})`,
          detail:
            unitHere.kind === "enemy"
              ? `A ${distFt} pies · ${
                  inReach
                    ? "En alcance (clic para fijar, doble clic para atacar)"
                    : `Fuera de alcance (${cur.weaponRange.label})`
                }${coverEval.reason ? ` · ${coverEval.reason}` : ""}`
              : unitHere.kind === "companion"
                ? `Aliado a ${distFt} pies`
                : "Tu personaje",
        });
        return;
      }

      setHoverInfo({
        x: hit.x,
        y: hit.y,
        distFt,
        label: propHere?.label || `Casilla (${hit.x + 1}, ${hit.y + 1})`,
        detail: `${distFt} pies desde tu posición${coverEval.reason ? ` · ${coverEval.reason}` : ""}`,
      });
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        pointerDownPos = { x: e.clientX, y: e.clientY };
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !pointerDownPos) return;
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moveDist > 6) return; // Was an orbit drag, not a click!

      const hit = getPointerIntersection(e);
      if (!hit) return;

      const cur = stateRef.current;
      if (cur.disabled) return;

      const unitHere = cur.normalizedCombat.combatants.find(
        (c) => c.currentHp > 0 && c.x === hit.x && c.y === hit.y
      );

      if (cur.effectiveMode === "reposition") {
        if (!cur.repositionPickedId) {
          if (unitHere) setRepositionPickedId(unitHere.id);
        } else {
          cur.onRepositionToken(cur.repositionPickedId, hit.x, hit.y);
          setRepositionPickedId(null);
        }
        return;
      }

      if (cur.effectiveMode === "ruler") {
        if (unitHere && unitHere.kind === "enemy") {
          cur.onSelectTarget(unitHere.id);
        }
        return;
      }

      // Tactical mode click:
      if (unitHere && unitHere.kind === "enemy") {
        cur.onSelectTarget(unitHere.id);
        const now = Date.now();
        if (
          lastClickedEnemy &&
          lastClickedEnemy.id === unitHere.id &&
          now - lastClickedEnemy.time < 420 &&
          cur.myTurn &&
          !cur.econ.actionUsed
        ) {
          cur.onWeaponAttack(unitHere.id);
          lastClickedEnemy = null;
        } else {
          lastClickedEnemy = { id: unitHere.id, time: now };
        }
        return;
      }

      if (cur.reachableTiles.has(`${hit.x},${hit.y}`)) {
        cur.onGridMove(hit.x, hit.y);
      }
    };

    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 540;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Animation loop (60 FPS smooth token walk + fire flicker + target reticle pulse)
    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      controls.update();

      // Flickering campfires & braziers
      for (let i = 0; i < fireLightsRef.current.length; i++) {
        fireLightsRef.current[i].intensity = 2.3 + Math.sin(t * 9.5 + i * 2.1) * 0.45 + Math.cos(t * 15 + i) * 0.2;
      }
      for (let i = 0; i < flameMeshesRef.current.length; i++) {
        const s = 0.92 + Math.sin(t * 12 + i * 1.7) * 0.14;
        flameMeshesRef.current[i].scale.set(1, s, 1);
      }

      // Smooth miniature sliding & facing interpolation
      tokenMapRef.current.forEach((entry) => {
        const dist = entry.root.position.distanceTo(entry.targetPos);
        if (dist > 0.005) {
          entry.root.position.lerp(entry.targetPos, 0.18);
          entry.root.position.y =
            entry.targetPos.y + Math.min(0.28, dist * 0.25) * Math.abs(Math.sin(t * 14));
        } else {
          entry.root.position.copy(entry.targetPos);
        }

        // Smooth rotation
        const diff = entry.targetFacing - entry.modelSlot.rotation.y;
        entry.modelSlot.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * 0.18;

        // Subtle pulse on selected target ring
        entry.ring.rotation.z = t * 0.8;
      });

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      controls.dispose();
      renderer.dispose();
      tokenMapRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Sync Biome Floor Texture & 3D Modular Props whenever battlemap changes
  useEffect(() => {
    const floorMesh = floorMeshRef.current;
    const propGroup = propGroupRef.current;
    if (!floorMesh || !propGroup) return;

    const mat = floorMesh.material as THREE.MeshStandardMaterial;
    if (map.floorImageUrl) {
      const loader = new THREE.TextureLoader();
      loader.load(map.floorImageUrl, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        mat.map = tex;
        mat.needsUpdate = true;
      });
    } else {
      const tex = createBiomeFloorTexture(map.biome, map.cols, map.rows);
      mat.map = tex;
      mat.needsUpdate = true;
    }

    // Rebuild 3D modular props
    while (propGroup.children.length > 0) {
      propGroup.remove(propGroup.children[0]);
    }
    fireLightsRef.current = [];
    flameMeshesRef.current = [];

    for (const prop of map.props) {
      const mesh = buildPropMesh(prop, fireLightsRef.current, flameMeshesRef.current);
      const { wx, wz } = gridToWorld(prop.x, prop.y, map.cols, map.rows);
      mesh.position.set(wx, 0, wz);
      propGroup.add(mesh);
    }

    // Subtle crisp grid lines overlay when using custom battlemap image
    if (map.floorImageUrl) {
      const gridLines = new THREE.Group();
      const lineMat = new THREE.LineBasicMaterial({
        color: 0xe6be72,
        transparent: true,
        opacity: 0.32,
      });
      const halfW = (map.cols * TILE_WORLD) / 2;
      const halfH = (map.rows * TILE_WORLD) / 2;
      for (let c = 0; c <= map.cols; c++) {
        const x = -halfW + c * TILE_WORLD;
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, 0.02, -halfH),
          new THREE.Vector3(x, 0.02, halfH),
        ]);
        gridLines.add(new THREE.Line(g, lineMat));
      }
      for (let r = 0; r <= map.rows; r++) {
        const z = -halfH + r * TILE_WORLD;
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-halfW, 0.02, z),
          new THREE.Vector3(halfW, 0.02, z),
        ]);
        gridLines.add(new THREE.Line(g, lineMat));
      }
      propGroup.add(gridLines);
    }
  }, [map.biome, map.cols, map.rows, map.floorImageUrl, map.props]);

  // 3. Sync 3D Miniatures (Procedural, PNG Standee, or Imported .glb!)
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const activeIds = new Set(normalizedCombat.combatants.map((c) => c.id));
    // Remove deleted combatants
    tokenMapRef.current.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        scene.remove(entry.root);
        tokenMapRef.current.delete(id);
      }
    });

    for (const unit of normalizedCombat.combatants) {
      const { wx, wz } = gridToWorld(
        unit.x ?? Math.floor(map.cols / 2),
        unit.y ?? Math.floor(map.rows / 2),
        map.cols,
        map.rows
      );
      const baseY = (unit.elevation ?? 0) * 0.56;
      const dead = unit.currentHp <= 0;
      const isSelected = activeTarget?.id === unit.id || repositionPickedId === unit.id;
      const signature = `${unit.name}|${unit.currentHp}|${unit.maxHp}|${unit.ac}|${unit.tokenModelUrl || ""}|${unit.tokenImageUrl || ""}|${Boolean(unit.surprised)}|${Boolean(unit.dodging)}|${Boolean(unit.hidden)}|${Boolean(unit.raging)}|${unit.morale || ""}|${isSelected}`;

      let entry = tokenMapRef.current.get(unit.id);
      if (!entry) {
        const root = new THREE.Group();
        root.position.set(wx, baseY, wz);

        // Sculpted metallic pedestal base
        const rimColor =
          unit.kind === "player"
            ? 0xf4d48c
            : unit.kind === "companion"
              ? 0x34d399
              : 0xf43f5e;
        const ped = new THREE.Mesh(
          new THREE.CylinderGeometry(0.36, 0.41, 0.11, 20),
          new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.45, metalness: 0.5 })
        );
        ped.position.y = 0.055;
        ped.castShadow = true;
        ped.receiveShadow = true;
        root.add(ped);

        const pedRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.38, 0.032, 8, 24),
          new THREE.MeshStandardMaterial({
            color: rimColor,
            roughness: 0.28,
            metalness: 0.85,
          })
        );
        pedRing.rotation.x = Math.PI / 2;
        pedRing.position.y = 0.095;
        root.add(pedRing);

        // Selection / Target glowing reticle under base
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.44, 0.54, 24),
          new THREE.MeshBasicMaterial({
            color: unit.kind === "enemy" ? 0xfb7185 : 0xf4d48c,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.03;
        ring.visible = isSelected;
        root.add(ring);

        const modelSlot = new THREE.Group();
        modelSlot.position.y = 0.11;
        root.add(modelSlot);

        const sprite = createTokenLabelSprite(unit);
        sprite.position.set(0, 1.52, 0);
        root.add(sprite);

        scene.add(root);
        entry = {
          root,
          modelSlot,
          ring,
          sprite,
          targetPos: new THREE.Vector3(wx, baseY, wz),
          targetFacing: unit.facing ?? (unit.kind === "enemy" ? 0 : Math.PI),
          signature: "",
          dead,
        };
        tokenMapRef.current.set(unit.id, entry);
      }

      entry.targetPos.set(wx, baseY, wz);
      entry.targetFacing = unit.facing ?? entry.targetFacing;
      entry.ring.visible = isSelected;
      entry.modelSlot.rotation.x = dead ? -Math.PI / 2.3 : 0;

      if (entry.signature !== signature) {
        const assetChanged =
          !entry.signature ||
          entry.signature.split("|")[4] !== (unit.tokenModelUrl || "") ||
          entry.signature.split("|")[5] !== (unit.tokenImageUrl || "");

        // Refresh nameplate sprite
        entry.root.remove(entry.sprite);
        const newSprite = createTokenLabelSprite(unit);
        newSprite.position.set(0, dead ? 0.8 : 1.52, 0);
        entry.root.add(newSprite);
        entry.sprite = newSprite;

        if (assetChanged) {
          while (entry.modelSlot.children.length > 0) {
            entry.modelSlot.remove(entry.modelSlot.children[0]);
          }

          if (unit.tokenModelUrl && gltfLoaderRef.current) {
            const url = unit.tokenModelUrl;
            const slotRef = entry.modelSlot;
            const attachGltf = (source: THREE.Group) => {
              const clone = source.clone(true);
              const box = new THREE.Box3().setFromObject(clone);
              const size = box.getSize(new THREE.Vector3());
              const maxDim = Math.max(size.x, size.y, size.z, 0.01);
              const scale = 1.12 / maxDim;
              clone.scale.setScalar(scale);
              const box2 = new THREE.Box3().setFromObject(clone);
              const center = box2.getCenter(new THREE.Vector3());
              clone.position.set(-center.x, -box2.min.y, -center.z);
              clone.traverse((obj) => {
                if ((obj as THREE.Mesh).isMesh) {
                  obj.castShadow = true;
                  obj.receiveShadow = true;
                }
              });
              while (slotRef.children.length > 0) slotRef.remove(slotRef.children[0]);
              slotRef.add(clone);
            };

            const cached = gltfCacheRef.current.get(url);
            if (cached) {
              attachGltf(cached);
            } else {
              // Show default figurine while loading .glb
              slotRef.add(buildProceduralFigurine(unit, character.className));
              gltfLoaderRef.current.load(
                url,
                (gltf) => {
                  gltfCacheRef.current.set(url, gltf.scene);
                  attachGltf(gltf.scene);
                },
                undefined,
                () => {
                  // Fallback stays as procedural figurine if .glb fails to load
                }
              );
            }
          } else if (unit.tokenImageUrl) {
            // Acrylic PNG/JPG Standee card!
            const loader = new THREE.TextureLoader();
            const slotRef = entry.modelSlot;
            loader.load(unit.tokenImageUrl, (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              const card = new THREE.Mesh(
                new THREE.PlaneGeometry(0.76, 1.05),
                new THREE.MeshStandardMaterial({
                  map: tex,
                  transparent: true,
                  alphaTest: 0.15,
                  side: THREE.DoubleSide,
                  roughness: 0.4,
                })
              );
              card.position.y = 0.54;
              card.castShadow = true;
              while (slotRef.children.length > 0) slotRef.remove(slotRef.children[0]);
              slotRef.add(card);
            });
          } else {
            entry.modelSlot.add(buildProceduralFigurine(unit, character.className));
          }
        }
        entry.signature = signature;
      }
    }
  }, [normalizedCombat.combatants, map.cols, map.rows, activeTarget, repositionPickedId, character.className]);

  // 4. Sync Tactical Overlays (Reachable Movement Tiles + Weapon Range Ring)
  useEffect(() => {
    const overlayGroup = overlayGroupRef.current;
    if (!overlayGroup) return;

    while (overlayGroup.children.length > 0) {
      overlayGroup.remove(overlayGroup.children[0]);
    }

    // Reachable movement squares
    const safeTileMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    });
    const aooTileMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    const tileGeo = new THREE.PlaneGeometry(TILE_WORLD * 0.88, TILE_WORLD * 0.88);

    reachableTiles.forEach((info) => {
      const { wx, wz } = gridToWorld(info.x, info.y, map.cols, map.rows);
      const mesh = new THREE.Mesh(tileGeo, info.provokesAoO ? aooTileMat : safeTileMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(wx, 0.025, wz);
      overlayGroup.add(mesh);
    });

    // Weapon Attack Range visual boundary around Player
    if (showRangeOverlay && playerUnit && typeof playerUnit.x === "number" && typeof playerUnit.y === "number") {
      const { wx, wz } = gridToWorld(playerUnit.x, playerUnit.y, map.cols, map.rows);
      const normalCells = Math.min(
        Math.max(map.cols, map.rows),
        Math.max(1, Math.round((weaponRange.isRanged || weaponRange.isThrown ? weaponRange.normalFt : weaponRange.meleeFt) / TILE_SIZE_FT))
      );

      if (normalCells <= 2) {
        // Highlight exact melee reach squares in crisp crimson/gold
        const reachMat = new THREE.MeshBasicMaterial({
          color: 0xf43f5e,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
        });
        for (let dy = -normalCells; dy <= normalCells; dy++) {
          for (let dx = -normalCells; dx <= normalCells; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = playerUnit.x + dx;
            const ny = playerUnit.y + dy;
            if (nx < 0 || ny < 0 || nx >= map.cols || ny >= map.rows) continue;
            const pos = gridToWorld(nx, ny, map.cols, map.rows);
            const sq = new THREE.Mesh(tileGeo, reachMat);
            sq.rotation.x = -Math.PI / 2;
            sq.position.set(pos.wx, 0.03, pos.wz);
            overlayGroup.add(sq);
          }
        }
      } else {
        // Crisp circular ranged radius ring
        const r = Math.min(8.5, normalCells * TILE_WORLD);
        const rangeRing = new THREE.Mesh(
          new THREE.RingGeometry(r - 0.06, r + 0.06, 48),
          new THREE.MeshBasicMaterial({
            color: 0xe6be72,
            transparent: true,
            opacity: 0.45,
            side: THREE.DoubleSide,
          })
        );
        rangeRing.rotation.x = -Math.PI / 2;
        rangeRing.position.set(wx, 0.035, wz);
        overlayGroup.add(rangeRing);
      }
    }
  }, [reachableTiles, showRangeOverlay, playerUnit, weaponRange, map.cols, map.rows]);

  // Camera Presets
  const setCameraPreset = (preset: "iso" | "top" | "center") => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === "top") {
      cam.position.set(0, 14.5, 0.01);
      ctrl.target.set(0, 0, 0);
    } else if (preset === "center" && playerUnit && typeof playerUnit.x === "number" && typeof playerUnit.y === "number") {
      const { wx, wz } = gridToWorld(playerUnit.x, playerUnit.y, map.cols, map.rows);
      ctrl.target.set(wx, 0.3, wz);
      cam.position.set(wx, 7.8, wz + 6.5);
    } else {
      cam.position.set(0, 10.5, 9.8);
      ctrl.target.set(0, 0, 0);
    }
    ctrl.update();
  };

  // Upload handler for .glb / .gltf / PNG / JPG (Token or Custom Map Floor)
  const handleAssetUpload = async (
    file: File,
    purpose: "token" | "floor"
  ) => {
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/assets/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error subiendo archivo");

      if (purpose === "floor") {
        if (data.kind !== "image") {
          throw new Error("El tapete del mapa debe ser una imagen (.png, .jpg o .webp).");
        }
        onSetMapFloor(data.url);
      } else {
        if (data.kind === "glb") {
          onSetTokenAsset(studioTargetId, { tokenModelUrl: data.url, tokenImageUrl: null });
        } else {
          onSetTokenAsset(studioTargetId, { tokenImageUrl: data.url, tokenModelUrl: null });
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Error subiendo archivo");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0908]">
      {/* Live 3D WebGL Canvas */}
      <div ref={mountRef} className="h-full w-full cursor-crosshair select-none" />

      {/* Top-Left Floating Tabletop HUD */}
      <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
        <div className="pointer-events-auto liquid-glass flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-[11px]">
          <Layers className="h-3.5 w-3.5 text-[#f4d48c]" />
          <span className="font-display font-bold text-[#f4d48c]">
            {BIOME_LABELS[map.biome]}
          </span>
          <span className="text-stone-500">·</span>
          <span className="font-mono text-stone-300">
            {weapon?.name || "Desarmado"}: {weaponRange.label}
          </span>
        </div>

        {/* Tactical Tool Switcher */}
        <div className="pointer-events-auto liquid-glass flex items-center gap-1 rounded-xl p-1 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setToolMode("tactical");
              setRepositionPickedId(null);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition cursor-pointer ${
              effectiveMode === "tactical"
                ? "brass-button"
                : "text-stone-300 hover:bg-white/10"
            }`}
            title="Clic en casilla azul para moverte · Clic en enemigo para fijar objetivo (doble clic para atacar)"
          >
            <Footprints className="h-3 w-3" />
            Táctico
          </button>
          <button
            type="button"
            onClick={() => setToolMode((m) => (m === "ruler" ? "tactical" : "ruler"))}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition cursor-pointer ${
              effectiveMode === "ruler"
                ? "brass-button"
                : "text-stone-300 hover:bg-white/10"
            }`}
            title="Medir distancias en pies y comprobar cobertura (atajo: mantén Alt)"
          >
            <Ruler className="h-3 w-3" />
            Regla
          </button>
          <button
            type="button"
            onClick={() => setShowRangeOverlay((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition cursor-pointer ${
              showRangeOverlay
                ? "border border-rose-400/40 bg-rose-500/20 text-rose-200"
                : "text-stone-400 hover:bg-white/10"
            }`}
            title="Mostrar/ocultar área de alcance de tu arma"
          >
            <Crosshair className="h-3 w-3" />
            Alcance
          </button>
          <button
            type="button"
            onClick={() => {
              setToolMode((m) => (m === "reposition" ? "tactical" : "reposition"));
              setRepositionPickedId(null);
            }}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition cursor-pointer ${
              effectiveMode === "reposition"
                ? "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                : "text-stone-300 hover:bg-white/10"
            }`}
            title="Modo Mesa Libre (DM): mueve cualquier ficha de posición sin gastar turno"
          >
            <Move className="h-3 w-3" />
            Mover fichas
          </button>
        </div>
      </div>

      {/* Top-Right Floating Camera & Tabletop Studio Bar */}
      <div className="pointer-events-none absolute right-3 top-3 z-20 flex flex-wrap items-center justify-end gap-1.5">
        <div className="pointer-events-auto liquid-glass flex items-center gap-1 rounded-xl p-1 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => setCameraPreset("iso")}
            className="rounded-lg px-2 py-1 text-stone-300 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
          >
            3D Iso
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset("top")}
            className="rounded-lg px-2 py-1 text-stone-300 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
          >
            Cenital
          </button>
          <button
            type="button"
            onClick={() => setCameraPreset("center")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[#f4d48c] hover:bg-white/10 cursor-pointer"
            title="Centrar cámara en tu ficha"
          >
            <Compass className="h-3 w-3" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setStudioTargetId(activeTarget?.id || character.id);
            setStudioOpen((v) => !v);
          }}
          className="pointer-events-auto brass-pill inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-[#f4d48c] hover:brightness-115 cursor-pointer"
          title="Importar miniaturas 3D (.glb), retratos PNG, cambiar bioma o cargar mapa 2D"
        >
          <Box className="h-3.5 w-3.5" />
          Fichas 3D / Mapa
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onSyncCombatants}
          title="Sincronizar enemigos y aliados de la escena"
          className="pointer-events-auto liquid-glass rounded-xl p-1.5 text-[#f4d48c] hover:border-amber-400/60 disabled:opacity-40 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onEndCombatManual}
          title="Finalizar combate manualmente"
          className="pointer-events-auto liquid-glass rounded-xl p-1.5 text-stone-400 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tabletop Studio Popover (Import .glb / PNG Standees / Biomes / Floor Mat) */}
      {studioOpen && (
        <div className="liquid-glass-strong absolute right-3 top-14 z-30 w-80 rounded-2xl p-4 text-xs shadow-2xl">
          <div className="mb-3 flex items-center justify-between border-b border-amber-400/20 pb-2">
            <span className="font-display font-bold uppercase tracking-wider text-[#f4d48c]">
              Estudio de Mesa 3D
            </span>
            <button
              type="button"
              onClick={() => setStudioOpen(false)}
              className="text-stone-400 hover:text-amber-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 1. Token 3D GLB / PNG Importer */}
          <div className="space-y-2">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Ficha 3D (.glb/.gltf) o Standee (PNG/JPG)
            </label>
            <select
              value={studioTargetId}
              onChange={(e) => setStudioTargetId(e.target.value)}
              className="w-full rounded-xl border border-amber-500/25 bg-black/60 px-2.5 py-1.5 text-xs text-amber-100 focus:outline-none"
            >
              {normalizedCombat.combatants.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.kind === "player" ? "★ " : c.kind === "companion" ? "🤝 " : "⚔ "}
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2">
              <label className="brass-button flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                {uploading ? "Subiendo..." : "Importar .GLB / PNG"}
                <input
                  type="file"
                  accept=".glb,.gltf,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAssetUpload(f, "token");
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  onSetTokenAsset(studioTargetId, { tokenModelUrl: null, tokenImageUrl: null })
                }
                className="rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 text-[11px] text-stone-300 hover:text-amber-200 cursor-pointer"
              >
                Defecto
              </button>
            </div>
          </div>

          {/* 2. Biome Switcher */}
          <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Escenario 3D Procedural
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {(Object.keys(BIOME_LABELS) as BattlemapBiome[]).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onSetMapBiome(b)}
                  className={`rounded-lg border px-2 py-1 text-left text-[10px] font-semibold transition cursor-pointer ${
                    map.biome === b
                      ? "border-[#e6be72] bg-amber-500/20 text-[#f4d48c]"
                      : "border-white/10 bg-black/35 text-stone-300 hover:border-amber-400/40"
                  }`}
                >
                  {BIOME_LABELS[b]}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Custom 2D Battlemap Floor Texture */}
          <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
            <label className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Tapete de Mapa 2D personalizado (PNG/JPG)
            </label>
            <div className="flex items-center gap-2">
              <label className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/20 cursor-pointer">
                <ImageIcon className="h-3.5 w-3.5" />
                Cargar Battlemap
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAssetUpload(f, "floor");
                    e.target.value = "";
                  }}
                />
              </label>
              {map.floorImageUrl && (
                <button
                  type="button"
                  onClick={() => onSetMapFloor(null)}
                  className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200 cursor-pointer"
                >
                  Quitar
                </button>
              )}
            </div>
          </div>

          {uploadError && (
            <p className="mt-2 rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200">
              {uploadError}
            </p>
          )}
        </div>
      )}

      {/* Empty Enemy Roster Recovery Card */}
      {livingEnemies.length === 0 && (
        <div className="liquid-glass-strong absolute left-1/2 top-1/2 z-20 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border-amber-400/40 p-5 text-center">
          <div className="font-display text-sm font-bold text-[#f4d48c]">
            No hay enemigos en el tablero 3D
          </div>
          <p className="mt-1.5 text-xs text-stone-300">
            Pulsa sincronizar para detectar automáticamente los enemigos y aliados activos de la escena y colocarlos sobre la cuadrícula de 5 pies.
          </p>
          <div className="mt-3.5 flex items-center justify-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={onSyncCombatants}
              className="brass-button inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sincronizar enemigos y aliados
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onEndCombatManual}
              className="rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs font-semibold text-stone-300 hover:text-rose-200 cursor-pointer"
            >
              Cerrar combate
            </button>
          </div>
        </div>
      )}

      {/* Bottom Hover Tactical Readout Pill */}
      {hoverInfo && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
          <div className="liquid-glass-strong flex flex-col items-center rounded-xl px-3.5 py-1.5 text-center shadow-xl">
            <div className="flex items-center gap-2 text-xs font-bold text-[#f4d48c]">
              <Eye className="h-3.5 w-3.5" />
              <span>{hoverInfo.label}</span>
              <span className="font-mono text-[11px] font-normal text-stone-300">
                {hoverInfo.detail}
              </span>
            </div>
            {hoverInfo.warning && (
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-rose-300">
                <AlertTriangle className="h-3 w-3" />
                {hoverInfo.warning}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
