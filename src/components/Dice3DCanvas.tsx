"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import * as CANNON from "cannon-es";

export type DieSides = 4 | 6 | 8 | 10 | 12 | 20 | 100;

export interface DiePoolItem {
  sides: DieSides;
  /** Optional predetermined visual styling after settlement (e.g. dimmed non-chosen die or crit glow) */
  dimmed?: boolean;
  crit?: "nat20" | "nat1" | null;
}

export type DicePhase = "ready" | "grabbed" | "thrown" | "settled";

interface Dice3DCanvasProps {
  /** Pool of dice resting in the tray (e.g. 1x d20, or 2x d20 for advantage/disadvantage) */
  pool: DiePoolItem[];
  /** Incrementing this counter triggers a physical toss (e.g. Spacebar or fallback button) */
  throwTrigger?: number;
  /** Called whenever the interaction phase changes */
  onPhaseChange?: (phase: DicePhase) => void;
  /** Called once all dice come to a real physical rest, with the exact top-facing values */
  onPhysicalRollComplete?: (values: number[]) => void;
  /** Visual result highlights applied after settlement without moving the dice */
  settledHighlights?: Array<{ dimmed?: boolean; crit?: "nat20" | "nat1" | null }>;
  /** Tailwind height classes for the tray (default: large, responsive). */
  heightClassName?: string;
}

type SettledHighlight = { dimmed?: boolean; crit?: "nat20" | "nat1" | null };

const DIE_COLORS: Record<DieSides, { base: number; edge: number; text: string }> = {
  4: { base: 0x3b2416, edge: 0xe6be72, text: "#fef08a" },
  6: { base: 0x3c1622, edge: 0xf472b6, text: "#ffe4e6" },
  8: { base: 0x13322b, edge: 0x5eead4, text: "#ccfbf1" },
  10: { base: 0x162442, edge: 0x7dd3fc, text: "#e0f2fe" },
  12: { base: 0x2b1742, edge: 0xd8b4fe, text: "#f3e8ff" },
  20: { base: 0x1b162a, edge: 0xe6be72, text: "#fef08a" },
  100: { base: 0x182338, edge: 0xf4d48c, text: "#fef08a" },
};

// Damping while airborne vs. while touching the felt (rolling resistance, so dice rock to a stop
// instead of spinning forever like tops).
const AIR_LINEAR_DAMPING = 0.08;
const AIR_ANGULAR_DAMPING = 0.1;
const FLOOR_LINEAR_DAMPING = 0.32;
const FLOOR_ANGULAR_DAMPING = 0.42;
/** A die whose top face normal is less upright than this is leaning ("cocked") and gets nudged. */
const COCKED_DOT = 0.92;

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function createPentagonalTrapezohedron(radius: number): THREE.BufferGeometry {
  const h = radius * 1.04;
  const r = radius * 0.96;
  const k = radius * 0.14;

  const top = new THREE.Vector3(0, h, 0);
  const bottom = new THREE.Vector3(0, -h, 0);
  const upperRing: THREE.Vector3[] = [];
  const lowerRing: THREE.Vector3[] = [];

  for (let i = 0; i < 5; i++) {
    const aUpper = (i * 2 * Math.PI) / 5;
    const aLower = ((i + 0.5) * 2 * Math.PI) / 5;
    upperRing.push(new THREE.Vector3(r * Math.cos(aUpper), k, r * Math.sin(aUpper)));
    lowerRing.push(new THREE.Vector3(r * Math.cos(aLower), -k, r * Math.sin(aLower)));
  }

  const positions: number[] = [];
  const pushTri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5;
    pushTri(top, upperRing[next], lowerRing[i]);
    pushTri(top, lowerRing[i], upperRing[i]);
    pushTri(bottom, lowerRing[i], upperRing[next]);
    pushTri(bottom, upperRing[next], lowerRing[next]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

interface LogicalFace {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  vertexIndices: number[];
}

/**
 * Extracts unique vertices, coplanar logical faces (CCW wound), and builds
 * an exact CANNON.ConvexPolyhedron so the die rolls on its true geometric edges & faces!
 */
function extractPolyhedronData(geometry: THREE.BufferGeometry): {
  faces: LogicalFace[];
  cannonShape: CANNON.ConvexPolyhedron;
} {
  const nonIdx = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIdx.getAttribute("position");

  const uniqueVerts: THREE.Vector3[] = [];
  const vertMap = new Map<string, number>();

  const getVertIndex = (v: THREE.Vector3): number => {
    const key = `${Math.round(v.x * 1000)}_${Math.round(v.y * 1000)}_${Math.round(v.z * 1000)}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const idx = uniqueVerts.length;
    uniqueVerts.push(v.clone());
    vertMap.set(key, idx);
    return idx;
  };

  const groups: Array<{
    normal: THREE.Vector3;
    vertSet: Set<number>;
  }> = [];

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();

  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const normal = new THREE.Vector3().crossVectors(ab, ac).normalize();
    const triCenter = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);
    if (normal.dot(triCenter) < 0) normal.negate();

    const ia = getVertIndex(a);
    const ib = getVertIndex(b);
    const ic = getVertIndex(c);

    const existing = groups.find((g) => g.normal.dot(normal) > 0.96);
    if (existing) {
      existing.vertSet.add(ia);
      existing.vertSet.add(ib);
      existing.vertSet.add(ic);
    } else {
      groups.push({
        normal,
        vertSet: new Set([ia, ib, ic]),
      });
    }
  }

  const logicalFaces: LogicalFace[] = groups.map((g) => {
    const indices = Array.from(g.vertSet);
    const center = new THREE.Vector3();
    for (const idx of indices) center.add(uniqueVerts[idx]);
    center.divideScalar(indices.length);

    // Sort vertices CCW around the outward normal
    const refAxis =
      Math.abs(g.normal.y) < 0.9
        ? new THREE.Vector3(0, 1, 0)
        : new THREE.Vector3(1, 0, 0);
    const tangent = new THREE.Vector3().crossVectors(refAxis, g.normal).normalize();
    const bitangent = new THREE.Vector3().crossVectors(g.normal, tangent).normalize();

    indices.sort((i1, i2) => {
      const d1 = new THREE.Vector3().subVectors(uniqueVerts[i1], center);
      const d2 = new THREE.Vector3().subVectors(uniqueVerts[i2], center);
      const ang1 = Math.atan2(d1.dot(bitangent), d1.dot(tangent));
      const ang2 = Math.atan2(d2.dot(bitangent), d2.dot(tangent));
      return ang1 - ang2;
    });

    return {
      center,
      normal: g.normal.clone().normalize(),
      vertexIndices: indices,
    };
  });

  const cannonVerts = uniqueVerts.map((v) => new CANNON.Vec3(v.x, v.y, v.z));
  const cannonFaces = logicalFaces.map((f) => f.vertexIndices);
  const cannonShape = new CANNON.ConvexPolyhedron({
    vertices: cannonVerts,
    faces: cannonFaces,
  });

  return { faces: logicalFaces, cannonShape };
}

function createNumberTexture(label: string, color: string): THREE.CanvasTexture {
  // 256px so numbers stay crisp in the larger tray and during the close-up reveal.
  const S = 256;
  const canvas = document.createElement("canvas");
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, S, S);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${label.length >= 3 ? 88 : label.length === 2 ? 112 : 136}px Georgia, serif`;

  // Engraved look: dark inner shadow + soft light edge
  ctx.fillStyle = "rgba(0,0,0,0.8)";
  ctx.fillText(label, S / 2 + 3, S / 2 + 5);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.fillText(label, S / 2 - 1, S / 2);

  ctx.fillStyle = color;
  ctx.fillText(label, S / 2, S / 2 + 2);

  if (label === "6" || label === "9") {
    ctx.fillRect(S * 0.36, S * 0.77, S * 0.28, 7);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createFeltTrayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;

  // Rich obsidian-emerald velvet radial gradient
  const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 340);
  grad.addColorStop(0, "#1c2824");
  grad.addColorStop(0.55, "#121a18");
  grad.addColorStop(1, "#090d0c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven velvet noise
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle =
      Math.random() > 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(x, y, 2, 2);
  }

  // Ornate brass inlay border & subtle arcane compass ring
  ctx.strokeStyle = "rgba(230, 190, 114, 0.24)";
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 468, 468);
  ctx.strokeStyle = "rgba(230, 190, 114, 0.12)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 32, 448, 448);

  // Subtle central arcane circle
  ctx.beginPath();
  ctx.arc(256, 256, 118, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(230, 190, 114, 0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(256, 256, 106, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(230, 190, 114, 0.08)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Compass ticks
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI * 2) / 12;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(ang) * 106, 256 + Math.sin(ang) * 106);
    ctx.lineTo(256 + Math.cos(ang) * 118, 256 + Math.sin(ang) * 118);
    ctx.strokeStyle = "rgba(230, 190, 114, 0.22)";
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface BuiltDie {
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  lineMat: THREE.LineBasicMaterial;
  cannonShape: CANNON.ConvexPolyhedron;
  faceValues: Array<{ value: number; normal: THREE.Vector3 }>;
  sides: DieSides;
  restHeight: number;
}

function buildPhysicsDie(spec: DiePoolItem): BuiltDie {
  const effectiveSides = spec.sides === 100 ? 10 : spec.sides;
  let geo: THREE.BufferGeometry;
  let decalScale = 0.56;
  let restHeight = 0.85;

  switch (effectiveSides) {
    case 4:
      geo = new THREE.TetrahedronGeometry(1.06);
      decalScale = 0.62;
      restHeight = 0.72;
      break;
    case 6:
      geo = new THREE.BoxGeometry(1.22, 1.22, 1.22);
      decalScale = 0.84;
      restHeight = 0.62;
      break;
    case 8:
      geo = new THREE.OctahedronGeometry(1.04);
      decalScale = 0.56;
      restHeight = 0.76;
      break;
    case 10:
      geo = createPentagonalTrapezohedron(1.02);
      decalScale = 0.46;
      restHeight = 0.82;
      break;
    case 12:
      geo = new THREE.DodecahedronGeometry(1.0);
      decalScale = 0.58;
      restHeight = 0.82;
      break;
    case 20:
    default:
      geo = new THREE.IcosahedronGeometry(1.04);
      decalScale = 0.48;
      restHeight = 0.84;
      break;
  }

  const palette = DIE_COLORS[spec.sides] || DIE_COLORS[20];
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: palette.base,
    metalness: 0.48,
    roughness: 0.24,
    flatShading: true,
  });
  const bodyMesh = new THREE.Mesh(geo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const edges = new THREE.EdgesGeometry(geo, 12);
  const lineMat = new THREE.LineBasicMaterial({
    color: palette.edge,
    transparent: true,
    opacity: 0.9,
  });
  group.add(new THREE.LineSegments(edges, lineMat));

  const { faces, cannonShape } = extractPolyhedronData(geo);
  const faceValues: Array<{ value: number; normal: THREE.Vector3 }> = [];
  const zAxis = new THREE.Vector3(0, 0, 1);

  faces.forEach((face, idx) => {
    const faceNum = idx + 1;
    const displayLabel =
      spec.sides === 100
        ? faceNum === 10
          ? "00"
          : `${faceNum * 10}`
        : `${faceNum}`;
    const mappedValue = spec.sides === 100 ? faceNum * 10 : faceNum;

    faceValues.push({ value: mappedValue, normal: face.normal.clone() });

    const tex = createNumberTexture(displayLabel, palette.text);
    const decalMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(decalScale, decalScale),
      decalMat
    );
    plane.position.copy(face.center).addScaledVector(face.normal, 0.016);
    const q = new THREE.Quaternion().setFromUnitVectors(zAxis, face.normal);
    plane.quaternion.copy(q);
    group.add(plane);
  });

  return {
    group,
    bodyMat,
    lineMat,
    cannonShape,
    faceValues,
    sides: spec.sides,
    restHeight,
  };
}

/** How flat the die rests: 1 = a face is perfectly up (or down, for the d4), lower = leaning. */
function restingUprightness(built: BuiltDie, quat: THREE.Quaternion): number {
  const n = new THREE.Vector3();
  let best = -Infinity;
  for (const f of built.faceValues) {
    n.copy(f.normal).applyQuaternion(quat);
    const v = built.sides === 4 ? -n.y : n.y;
    if (v > best) best = v;
  }
  return best;
}

function readRolledFaceValue(built: BuiltDie, quat: THREE.Quaternion): number {
  const worldNormal = new THREE.Vector3();
  let bestVal = 1;

  if (built.sides === 4) {
    // A tetrahedron rests flat on one face; read the face pointing straight DOWN (-Y)
    let lowestY = Infinity;
    for (const f of built.faceValues) {
      worldNormal.copy(f.normal).applyQuaternion(quat);
      if (worldNormal.y < lowestY) {
        lowestY = worldNormal.y;
        bestVal = f.value;
      }
    }
    return bestVal;
  }

  // Standard polyhedra (d6, d8, d10, d12, d20, d100): face pointing straight UP (+Y)
  let highestY = -Infinity;
  for (const f of built.faceValues) {
    worldNormal.copy(f.normal).applyQuaternion(quat);
    if (worldNormal.y > highestY) {
      highestY = worldNormal.y;
      bestVal = f.value;
    }
  }
  return bestVal;
}

export function Dice3DCanvas({
  pool,
  throwTrigger = 0,
  onPhaseChange,
  onPhysicalRollComplete,
  settledHighlights,
  heightClassName = "h-[clamp(18rem,52vh,30rem)]",
}: Dice3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<DicePhase>("ready");

  const onPhaseChangeRef = useRef(onPhaseChange);
  onPhaseChangeRef.current = onPhaseChange;
  const onCompleteRef = useRef(onPhysicalRollComplete);
  onCompleteRef.current = onPhysicalRollComplete;

  // Imperative refs to communicate with the physics loop without tearing down WebGL
  const phaseRef = useRef<DicePhase>("ready");
  const triggerThrowFnRef = useRef<(() => void) | null>(null);
  const builtDiceRef = useRef<BuiltDie[]>([]);
  // Verdict highlights + the moment they arrived, read by the render loop for the reveal animation
  const highlightsRef = useRef<{ list: SettledHighlight[]; at: number } | null>(null);

  const poolKey = pool.map((p) => p.sides).join(",");

  // Apply post-settlement visual highlights (crit glow / dimmed die) without resetting physics
  useEffect(() => {
    if (!settledHighlights || builtDiceRef.current.length === 0) return;
    highlightsRef.current = { list: settledHighlights, at: performance.now() };
    builtDiceRef.current.forEach((b, i) => {
      const h = settledHighlights[i];
      if (!h) return;
      if (h.crit === "nat20") {
        b.bodyMat.color.setHex(0x6b3e0a);
        b.bodyMat.emissive.setHex(0x4a2800);
        b.lineMat.color.setHex(0xfde047);
      } else if (h.crit === "nat1") {
        b.bodyMat.color.setHex(0x520b1a);
        b.bodyMat.emissive.setHex(0x3a050f);
        b.lineMat.color.setHex(0xfb7185);
      } else if (h.dimmed) {
        b.bodyMat.transparent = true;
        b.bodyMat.opacity = 0.42;
        b.lineMat.opacity = 0.3;
      }
    });
  }, [settledHighlights]);

  // Respond to external Spacebar / "Tirar" button trigger
  useEffect(() => {
    if (throwTrigger > 0 && phaseRef.current === "ready") {
      triggerThrowFnRef.current?.();
    }
  }, [throwTrigger]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || pool.length === 0) return;

    const updatePhase = (next: DicePhase) => {
      phaseRef.current = next;
      setPhase(next);
      onPhaseChangeRef.current?.(next);
    };
    updatePhase("ready");

    const width = container.clientWidth || 440;
    const height = container.clientHeight || 300;

    // ─── THREE.JS SCENE ────────────────────────────────────────────────────────
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    // Overview framing of the whole tray; pulled back on narrow/tall boxes so the walls stay in view.
    const overviewLook = new THREE.Vector3(0, 0.1, 0.2);
    const overviewPos = new THREE.Vector3();
    const frameOverview = (aspect: number) => {
      const fit = Math.max(1, 1.45 / Math.max(0.5, aspect));
      overviewPos.set(0, 10.6 * fit, 5.2 * fit);
    };
    frameOverview(width / height);
    camera.position.copy(overviewPos);
    camera.lookAt(overviewLook);
    const camLook = overviewLook.clone();

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Warm candlelight + cool arcane rim lighting
    scene.add(new THREE.AmbientLight(0xdccbb4, 0.85));

    const keyLight = new THREE.DirectionalLight(0xffe2b5, 2.3);
    keyLight.position.set(4.5, 12, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    const sc = 6.5;
    keyLight.shadow.camera.left = -sc;
    keyLight.shadow.camera.right = sc;
    keyLight.shadow.camera.top = sc;
    keyLight.shadow.camera.bottom = -sc;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0x9b82f3, 1.8, 22);
    rimLight.position.set(-5.5, 5, -4);
    scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xe6be72, 1.3, 18);
    warmFill.position.set(3.5, 4, 4);
    scene.add(warmFill);

    // Reveal spotlight: fades in over the dice once they settle.
    const revealLight = new THREE.SpotLight(0xffe7b8, 0, 14, Math.PI / 7, 0.55, 1.2);
    revealLight.position.set(0, 7, 1.5);
    scene.add(revealLight);
    scene.add(revealLight.target);
    const ambient = scene.children.find((c) => c instanceof THREE.AmbientLight) as THREE.AmbientLight;

    // ─── DICE TRAY GEOMETRY (Felt + Walnut/Brass Walls) ────────────────────────
    const TRAY_HALF_W = 4.3;
    const TRAY_HALF_D = 3.1;
    const WALL_H = 1.15;
    const WALL_T = 0.42;

    const feltTex = createFeltTrayTexture();
    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(TRAY_HALF_W * 2, TRAY_HALF_D * 2),
      new THREE.MeshStandardMaterial({
        map: feltTex,
        roughness: 0.92,
        metalness: 0.04,
      })
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Walnut wood & brass walls
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x2c1b12,
      roughness: 0.55,
      metalness: 0.15,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0x9c7436, // aged brass: catches light without dominating the tray
      roughness: 0.38,
      metalness: 0.82,
    });

    const addVisualWall = (x: number, z: number, w: number, d: number) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, WALL_H, d), woodMat);
      wall.position.set(x, WALL_H / 2, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      scene.add(wall);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.02, 0.07, d + 0.02),
        brassMat
      );
      trim.position.set(x, WALL_H + 0.02, z);
      scene.add(trim);
    };

    addVisualWall(0, -TRAY_HALF_D - WALL_T / 2, TRAY_HALF_W * 2 + WALL_T * 2, WALL_T);
    addVisualWall(0, TRAY_HALF_D + WALL_T / 2, TRAY_HALF_W * 2 + WALL_T * 2, WALL_T);
    addVisualWall(-TRAY_HALF_W - WALL_T / 2, 0, WALL_T, TRAY_HALF_D * 2);
    addVisualWall(TRAY_HALF_W + WALL_T / 2, 0, WALL_T, TRAY_HALF_D * 2);

    // Subtle pulsing golden ready ring on the felt
    const readyRingGeo = new THREE.RingGeometry(1.15, 1.32, 48);
    const readyRingMat = new THREE.MeshBasicMaterial({
      color: 0xe6be72,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    const readyRing = new THREE.Mesh(readyRingGeo, readyRingMat);
    readyRing.rotation.x = -Math.PI / 2;
    readyRing.position.set(0, 0.015, 0);
    scene.add(readyRing);

    // Dynamic throw aim line when holding dice
    const aimLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.04, 0),
      new THREE.Vector3(0, 0.04, 0),
    ]);
    const aimLineMat = new THREE.LineBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.75,
    });
    const aimLine = new THREE.Line(aimLineGeo, aimLineMat);
    aimLine.visible = false;
    scene.add(aimLine);

    // ─── CANNON-ES RIGID BODY PHYSICS WORLD ───────────────────────────────────
    const world = new CANNON.World();
    // Heavier gravity + softer bounces: short arcs, 2-3 hops, then a roll and a rock to rest,
    // instead of the floaty wall-to-wall ping-pong of a low-gravity world.
    world.gravity.set(0, -62, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.allowSleep = false;
    (world.solver as CANNON.GSSolver).iterations = 14;

    const floorMat = new CANNON.Material("felt");
    const wallMat = new CANNON.Material("wood");
    const dieMat = new CANNON.Material("die");

    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, floorMat, {
        friction: 0.6, // felt grips: dice roll instead of sliding on ice
        restitution: 0.26,
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, wallMat, {
        friction: 0.2,
        restitution: 0.42,
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, dieMat, {
        friction: 0.25,
        restitution: 0.38,
      })
    );

    // Floor plane
    const floorBody = new CANNON.Body({
      mass: 0,
      material: floorMat,
      shape: new CANNON.Plane(),
    });
    floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(floorBody);

    // Invisible high ceiling so dice stay inside the tray
    const ceilBody = new CANNON.Body({
      mass: 0,
      material: wallMat,
      shape: new CANNON.Plane(),
    });
    ceilBody.position.set(0, 6.2, 0);
    ceilBody.quaternion.setFromEuler(Math.PI / 2, 0, 0);
    world.addBody(ceilBody);

    // 4 Physics Walls (tall invisible collision bounds matching the wooden rims)
    const addPhysicsWall = (x: number, z: number, hx: number, hz: number) => {
      const b = new CANNON.Body({
        mass: 0,
        material: wallMat,
        shape: new CANNON.Box(new CANNON.Vec3(hx, 5.0, hz)),
      });
      b.position.set(x, 3.0, z);
      world.addBody(b);
    };
    addPhysicsWall(0, -TRAY_HALF_D - 0.5, TRAY_HALF_W + 1, 0.5);
    addPhysicsWall(0, TRAY_HALF_D + 0.5, TRAY_HALF_W + 1, 0.5);
    addPhysicsWall(-TRAY_HALF_W - 0.5, 0, 0.5, TRAY_HALF_D + 1);
    addPhysicsWall(TRAY_HALF_W + 0.5, 0, 0.5, TRAY_HALF_D + 1);

    // ─── BUILD DICE BODIES (STATIC RESTING INITIALLY) ─────────────────────────
    const count = pool.length;
    const spacing = count > 2 ? 1.85 : 2.1;
    // Big damage pools (Fireball 8d6) sit in rows of up to five so they fit inside the tray
    const rows = count > 5 ? Math.ceil(count / 5) : 1;
    const perRow = Math.ceil(count / rows);

    interface PhysicsDie {
      built: BuiltDie;
      body: CANNON.Body;
      handOffset: THREE.Vector3;
    }

    const diceList: PhysicsDie[] = pool.map((spec, idx) => {
      const built = buildPhysicsDie(spec);
      const row = Math.floor(idx / perRow);
      const col = idx % perRow;
      const inRow = Math.min(perRow, count - row * perRow);
      const x = (col - (inRow - 1) / 2) * spacing;
      const z =
        rows > 1
          ? (row - (rows - 1) / 2) * 1.7
          : count > 3
            ? idx % 2 === 0
              ? -0.85
              : 0.85
            : 0;

      const body = new CANNON.Body({
        mass: 1.4,
        material: dieMat,
        shape: built.cannonShape,
        linearDamping: AIR_LINEAR_DAMPING,
        angularDamping: AIR_ANGULAR_DAMPING,
      });

      // Start completely static on the felt, tilted cleanly to show a crisp face
      body.position.set(x, built.restHeight, z);
      body.quaternion.setFromEuler(
        0.35 + idx * 0.4,
        0.5 + idx * 0.8,
        0.2
      );
      body.type = CANNON.Body.KINEMATIC; // Static until thrown!
      body.updateMassProperties();

      world.addBody(body);
      scene.add(built.group);

      const angle = (idx / Math.max(1, count)) * Math.PI * 2;
      const spread = count === 1 ? 0 : 0.85;
      return {
        built,
        body,
        handOffset: new THREE.Vector3(
          Math.cos(angle) * spread,
          0,
          Math.sin(angle) * spread
        ),
      };
    });

    builtDiceRef.current = diceList.map((d) => d.built);

    // ─── POINTER GRAB / SHAKE / FLING INTERACTION ─────────────────────────────
    const raycaster = new THREE.Raycaster();
    const pointerNDC = new THREE.Vector2();
    const grabPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -2.55);
    const grabTarget = new THREE.Vector3(0, 2.55, 0);

    interface PointerSample {
      x: number;
      z: number;
      t: number;
    }
    const pointerHistory: PointerSample[] = [];
    let thrownAtMs = 0;
    let calmDuration = 0;
    let nudgesLeft = 3;
    let settledAtMs = 0;
    const revealFromPos = new THREE.Vector3();
    const revealFromLook = new THREE.Vector3();
    const revealToPos = new THREE.Vector3();
    const revealToLook = new THREE.Vector3();

    const projectPointerToTray = (clientX: number, clientY: number): THREE.Vector3 => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
      const hit = new THREE.Vector3();
      raycaster.ray.intersectPlane(grabPlane, hit);
      hit.x = THREE.MathUtils.clamp(hit.x, -TRAY_HALF_W + 0.9, TRAY_HALF_W - 0.9);
      hit.z = THREE.MathUtils.clamp(hit.z, -TRAY_HALF_D + 0.9, TRAY_HALF_D - 0.9);
      hit.y = 2.55;
      return hit;
    };

    const launchDice = (vx: number, vz: number) => {
      if (phaseRef.current === "thrown" || phaseRef.current === "settled") return;

      // Ensure a juicy minimum throw speed even on a short flick or quick release
      let speed = Math.hypot(vx, vz);
      let dirX = speed > 0.4 ? vx / speed : (Math.random() > 0.5 ? 1 : -1) * 0.7;
      let dirZ = speed > 0.4 ? vz / speed : (Math.random() - 0.5) * 0.7;
      const norm = Math.hypot(dirX, dirZ) || 1;
      dirX /= norm;
      dirZ /= norm;

      speed = THREE.MathUtils.clamp(speed < 3.2 ? 12 + Math.random() * 4 : speed, 9, 20);

      diceList.forEach((d, idx) => {
        d.body.type = CANNON.Body.DYNAMIC;
        d.body.mass = 1.4;
        d.body.updateMassProperties();

        // Each die leaves the hand slightly differently (angle ±10°, speed ±12%)
        const jitterAngle = (Math.random() - 0.5) * 0.35;
        const cos = Math.cos(jitterAngle);
        const sin = Math.sin(jitterAngle);
        const jx = dirX * cos - dirZ * sin;
        const jz = dirX * sin + dirZ * cos;
        const dieSpeed = speed * (0.88 + Math.random() * 0.24);
        const liftY = 2.5 + Math.random() * 2 + idx * 0.2;

        d.body.velocity.set(jx * dieSpeed, liftY, jz * dieSpeed);

        // Real dice tumble forward along the throw (axis perpendicular to motion), with a little
        // wobble — not the random-axis top spin that reads as fake.
        const roll = dieSpeed * (0.75 + Math.random() * 0.3);
        d.body.angularVelocity.set(
          jz * roll + (Math.random() - 0.5) * 5,
          (Math.random() - 0.5) * 6,
          -jx * roll + (Math.random() - 0.5) * 5
        );
        d.body.linearDamping = AIR_LINEAR_DAMPING;
        d.body.angularDamping = AIR_ANGULAR_DAMPING;
      });

      aimLine.visible = false;
      thrownAtMs = performance.now();
      calmDuration = 0;
      nudgesLeft = 3;
      updatePhase("thrown");
    };

    triggerThrowFnRef.current = () => {
      // Quick toss from a random side of the tray towards the middle, like a hand at the table edge
      const side = Math.random() > 0.5 ? 1 : -1;
      const startX = -side * (TRAY_HALF_W - 1.3);
      const startZ = (Math.random() - 0.3) * 1.6;
      diceList.forEach((d, idx) => {
        d.body.position.set(startX + idx * 0.25 * side, 2.4 + idx * 0.35, startZ - idx * 0.6);
      });
      launchDice(side * (12 + Math.random() * 4), (Math.random() - 0.5) * 7);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== "ready") return;
      e.preventDefault();
      renderer.domElement.setPointerCapture(e.pointerId);
      const pt = projectPointerToTray(e.clientX, e.clientY);
      grabTarget.copy(pt);
      pointerHistory.length = 0;
      pointerHistory.push({ x: pt.x, z: pt.z, t: performance.now() });
      updatePhase("grabbed");
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== "grabbed") return;
      const pt = projectPointerToTray(e.clientX, e.clientY);
      grabTarget.copy(pt);
      const now = performance.now();
      pointerHistory.push({ x: pt.x, z: pt.z, t: now });
      while (pointerHistory.length > 10 && now - pointerHistory[0].t > 95) {
        pointerHistory.shift();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (phaseRef.current !== "grabbed") return;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const now = performance.now();
      const recent = pointerHistory.filter((s) => now - s.t <= 95);
      let vx = 0;
      let vz = 0;
      if (recent.length >= 2) {
        const first = recent[0];
        const last = recent[recent.length - 1];
        const dtSec = Math.max(0.016, (last.t - first.t) / 1000);
        vx = ((last.x - first.x) / dtSec) * 1.15;
        vz = ((last.z - first.z) / dtSec) * 1.15;
      }
      launchDice(vx, vz);
    };

    const dom = renderer.domElement;
    dom.style.touchAction = "none";
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);

    // ─── SETTLE + REVEAL HELPERS ─────────────────────────────────────────────
    const emissiveReady: boolean[] = diceList.map(() => false);
    let particlesSpawned = false;

    const settleDice = (now: number) => {
      const results: number[] = [];
      const centroid = new THREE.Vector3();
      for (const d of diceList) {
        d.body.velocity.setZero();
        d.body.angularVelocity.setZero();
        d.body.type = CANNON.Body.KINEMATIC;
        d.built.group.position.set(d.body.position.x, d.body.position.y, d.body.position.z);
        d.built.group.quaternion.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
        tmpQuat.copy(d.built.group.quaternion);
        results.push(readRolledFaceValue(d.built, tmpQuat));
        centroid.add(d.built.group.position);
      }
      centroid.divideScalar(diceList.length);
      const spread = Math.max(0, ...diceList.map((d) => d.built.group.position.distanceTo(centroid)));
      const dist = 1 + spread * 0.28;

      revealFromPos.copy(camera.position);
      revealFromLook.copy(camLook);
      revealToLook.set(centroid.x, 0.4, centroid.z);
      // Close enough to read the faces, but biased towards the tray centre so a die in a corner
      // never ends up framed against a wall.
      revealToPos.set(centroid.x * 0.55, 7.2 * dist, centroid.z * 0.55 + 4.1 * dist);
      settledAtMs = now;
      updatePhase("settled");
      onCompleteRef.current?.(results);
    };

    interface Particle {
      v: THREE.Vector3;
      life: number;
    }
    const PARTICLE_COUNT = 90;
    const particleGeo = new THREE.BufferGeometry();
    const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
    particleGeo.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleMat = new THREE.PointsMaterial({
      size: 0.13,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xfde68a,
    });
    const particlePoints = new THREE.Points(particleGeo, particleMat);
    particlePoints.visible = false;
    scene.add(particlePoints);
    const particles: Particle[] = [];
    let particleGravity = -2;

    const spawnBurst = (origin: THREE.Vector3, kind: "nat20" | "nat1") => {
      particles.length = 0;
      particleMat.color.setHex(kind === "nat20" ? 0xfde68a : 0xfb7185);
      particleGravity = kind === "nat20" ? -1.2 : -7; // gold sparks float, red embers drop
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const a = Math.random() * Math.PI * 2;
        const up = kind === "nat20" ? 2.5 + Math.random() * 3.5 : 1 + Math.random() * 2;
        const out = 1.2 + Math.random() * 2.4;
        particles.push({ v: new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out), life: 1 });
        particlePositions[i * 3] = origin.x;
        particlePositions[i * 3 + 1] = origin.y + 0.3;
        particlePositions[i * 3 + 2] = origin.z;
      }
      particleGeo.attributes.position.needsUpdate = true;
      particlePoints.visible = true;
      particleMat.opacity = 1;
    };

    const updateParticles = (dt: number) => {
      if (!particlePoints.visible) return;
      let alive = 0;
      particles.forEach((pt, i) => {
        pt.life -= dt / 1.6;
        if (pt.life <= 0) return;
        alive++;
        pt.v.y += particleGravity * dt;
        pt.v.multiplyScalar(1 - dt * 1.4);
        particlePositions[i * 3] += pt.v.x * dt;
        particlePositions[i * 3 + 1] = Math.max(0.05, particlePositions[i * 3 + 1] + pt.v.y * dt);
        particlePositions[i * 3 + 2] += pt.v.z * dt;
      });
      particleGeo.attributes.position.needsUpdate = true;
      particleMat.opacity = Math.max(0, Math.max(...particles.map((p) => p.life)));
      if (!alive) particlePoints.visible = false;
    };

    // Keep the canvas sharp and correctly framed when the overlay resizes
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      frameOverview(w / h);
      if (phaseRef.current !== "settled") {
        camera.position.copy(overviewPos);
        camLook.copy(overviewLook);
        camera.lookAt(camLook);
      }
      camera.updateProjectionMatrix();
    });
    resizeObserver.observe(container);

    // ─── MAIN ANIMATION & PHYSICS LOOP ────────────────────────────────────────
    let rafId = 0;
    let lastTime = performance.now();
    const tmpQuat = new THREE.Quaternion();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.04, (now - lastTime) / 1000);
      lastTime = now;

      const curPhase = phaseRef.current;

      if (curPhase === "ready") {
        // Static resting dice + gentle pulsing golden ring inviting the player to grab
        readyRing.visible = true;
        readyRingMat.opacity = 0.28 + Math.sin(now * 0.004) * 0.16;
        const ringScale = 1 + Math.sin(now * 0.004) * 0.04;
        readyRing.scale.set(ringScale, ringScale, 1);

        for (const d of diceList) {
          d.built.group.position.set(
            d.body.position.x,
            d.body.position.y,
            d.body.position.z
          );
          d.built.group.quaternion.set(
            d.body.quaternion.x,
            d.body.quaternion.y,
            d.body.quaternion.z,
            d.body.quaternion.w
          );
        }
      } else if (curPhase === "grabbed") {
        readyRing.visible = false;

        // Compute recent velocity for tilt + aim arrow
        let vx = 0;
        let vz = 0;
        if (pointerHistory.length >= 2) {
          const f = pointerHistory[0];
          const l = pointerHistory[pointerHistory.length - 1];
          const dtSec = Math.max(0.018, (l.t - f.t) / 1000);
          vx = (l.x - f.x) / dtSec;
          vz = (l.z - f.z) / dtSec;
        }

        // Aim arrow on felt
        const speed = Math.hypot(vx, vz);
        if (speed > 0.8) {
          aimLine.visible = true;
          const len = Math.min(2.6, speed * 0.14);
          const nx = vx / speed;
          const nz = vz / speed;
          const posAttr = aimLineGeo.getAttribute("position") as THREE.BufferAttribute;
          posAttr.setXYZ(0, grabTarget.x, 0.05, grabTarget.z);
          posAttr.setXYZ(1, grabTarget.x + nx * len, 0.05, grabTarget.z + nz * len);
          posAttr.needsUpdate = true;
        } else {
          aimLine.visible = false;
        }

        // Smooth spring follow toward cursor + lively hand-shake rotation
        const lerpAlpha = Math.min(1, dt * 18);
        diceList.forEach((d, idx) => {
          const tx = grabTarget.x + d.handOffset.x;
          const ty = grabTarget.y + Math.sin(now * 0.014 + idx * 1.7) * 0.12;
          const tz = grabTarget.z + d.handOffset.z;

          d.body.position.x += (tx - d.body.position.x) * lerpAlpha;
          d.body.position.y += (ty - d.body.position.y) * lerpAlpha;
          d.body.position.z += (tz - d.body.position.z) * lerpAlpha;

          // Spin slightly as the player shakes them in hand
          const spinScale = 1.6 + Math.min(8, speed * 0.45);
          tmpQuat.set(
            d.body.quaternion.x,
            d.body.quaternion.y,
            d.body.quaternion.z,
            d.body.quaternion.w
          );
          const deltaQ = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              dt * spinScale * (idx % 2 === 0 ? 1 : -1),
              dt * spinScale * 1.2,
              dt * spinScale * 0.7
            )
          );
          tmpQuat.multiply(deltaQ);
          d.body.quaternion.set(tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w);

          d.built.group.position.set(
            d.body.position.x,
            d.body.position.y,
            d.body.position.z
          );
          d.built.group.quaternion.copy(tmpQuat);
        });
      } else if (curPhase === "thrown") {
        readyRing.visible = false;
        aimLine.visible = false;

        // Fixed-timestep sub-stepping for rock-solid convex polyhedron collisions
        world.step(1 / 120, dt, 8);

        let allCalm = true;
        for (const d of diceList) {
          // Interpolated pose: smooth motion at any refresh rate (no stutter between physics steps)
          const ip = d.body.interpolatedPosition;
          const iq = d.body.interpolatedQuaternion;
          d.built.group.position.set(ip.x, ip.y, ip.z);
          d.built.group.quaternion.set(iq.x, iq.y, iq.z, iq.w);

          // Rolling resistance only while touching the felt
          const onFelt = d.body.position.y < d.built.restHeight + 0.3;
          d.body.linearDamping = onFelt ? FLOOR_LINEAR_DAMPING : AIR_LINEAR_DAMPING;
          d.body.angularDamping = onFelt ? FLOOR_ANGULAR_DAMPING : AIR_ANGULAR_DAMPING;

          const linSpeed = d.body.velocity.length();
          const angSpeed = d.body.angularVelocity.length();
          if (linSpeed > 0.12 || angSpeed > 0.2 || d.body.position.y > d.built.restHeight + 0.6) {
            allCalm = false;
          }
        }

        const elapsedThrow = (now - thrownAtMs) / 1000;

        // A die rattling in a corner loses energy progressively instead of being frozen mid-air.
        if (elapsedThrow > 4) {
          const drain = Math.min(0.95, (elapsedThrow - 4) * 0.4);
          for (const d of diceList) {
            d.body.linearDamping = Math.max(d.body.linearDamping, drain);
            d.body.angularDamping = Math.max(d.body.angularDamping, drain);
          }
        }

        if (allCalm && elapsedThrow > 0.5) {
          calmDuration += dt;
        } else {
          calmDuration = 0;
        }

        if (calmDuration >= 0.22) {
          // A die leaning on a wall or another die has no clear top face: tip it over like a
          // player tapping the table, instead of reading an ambiguous value.
          const cocked = diceList.filter((d) => {
            tmpQuat.set(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
            return restingUprightness(d.built, tmpQuat) < COCKED_DOT;
          });
          if (cocked.length && nudgesLeft > 0) {
            nudgesLeft -= 1;
            calmDuration = 0;
            for (const d of cocked) {
              // Tap it away from walls/corners towards the middle of the felt
              d.body.velocity.set(-d.body.position.x * 0.7, 3.6, -d.body.position.z * 0.7);
              d.body.angularVelocity.set((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 7);
            }
          } else {
            settleDice(now);
          }
        } else if (elapsedThrow >= 9) {
          settleDice(now); // safety net only; the energy drain normally settles them long before
        }
      } else if (curPhase === "settled") {
        // ── Reveal: camera glides to the dice, a warm spotlight fades in, the result die pulses ──
        const t = Math.min(1, (now - settledAtMs) / 950);
        const e = easeInOutCubic(t);
        camera.position.lerpVectors(revealFromPos, revealToPos, e);
        camLook.lerpVectors(revealFromLook, revealToLook, e);
        camera.lookAt(camLook);
        revealLight.intensity = 38 * easeOutCubic(t);
        revealLight.position.set(revealToLook.x, 6.5, revealToLook.z + 1.2);
        revealLight.target.position.copy(revealToLook);
        if (ambient) ambient.intensity = 0.85 - 0.3 * e;

        const hl = highlightsRef.current;
        const age = hl ? (now - hl.at) / 1000 : 0;
        diceList.forEach((d, i) => {
          const h = hl?.list[i];
          const mat = d.built.bodyMat;
          if (h?.dimmed) {
            mat.emissiveIntensity = 0;
            d.built.group.scale.setScalar(1);
            return;
          }
          if (!h?.crit && !emissiveReady[i]) {
            mat.emissive.setHex(DIE_COLORS[d.built.sides]?.edge ?? 0xe6be72);
            emissiveReady[i] = true;
          }
          if (!hl) {
            // Waiting for the verdict: a calm breathing glow
            mat.emissiveIntensity = 0.06 + 0.06 * Math.sin(now * 0.004) * e;
            return;
          }
          const strength = h?.crit ? 0.95 : 0.32;
          const fade = Math.max(0.35, 1 - age / 3.5);
          mat.emissiveIntensity = strength * fade * (0.6 + 0.4 * Math.sin(age * 4.4));
          // Small "pop" when the verdict lands (rises and settles back within ~0.45s)
          const pop = age < 0.45 ? Math.sin((age / 0.45) * Math.PI) * (h?.crit ? 0.16 : 0.09) : 0;
          d.built.group.scale.setScalar(1 + pop);
        });

        if (hl && !particlesSpawned) {
          particlesSpawned = true;
          hl.list.forEach((h, i) => {
            if (h?.crit && diceList[i]) spawnBurst(diceList[i].built.group.position, h.crit);
          });
        }
        updateParticles(dt);
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
    };
  }, [poolKey]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className={`${heightClassName} w-full select-none overflow-hidden rounded-2xl bg-[#090d0c] transition ${
          phase === "ready"
            ? "cursor-grab"
            : phase === "grabbed"
              ? "cursor-grabbing"
              : "cursor-default"
        }`}
      />
      {phase === "ready" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full border border-amber-400/30 bg-black/60 px-3.5 py-1 text-[11px] font-medium tracking-wide text-amber-100/80 shadow-lg backdrop-blur-md">
            Arrastra los dados y suéltalos para lanzar
          </span>
        </div>
      )}
      {phase === "grabbed" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full border border-amber-300/40 bg-black/60 px-3.5 py-1 text-[11px] font-medium tracking-wide text-amber-100/90 shadow-lg backdrop-blur-md">
            Suelta con un gesto para lanzar
          </span>
        </div>
      )}
    </div>
  );
}
