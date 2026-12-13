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
}

const DIE_COLORS: Record<DieSides, { base: number; edge: number; text: string }> = {
  4: { base: 0x3b2416, edge: 0xe6be72, text: "#fef08a" },
  6: { base: 0x3c1622, edge: 0xf472b6, text: "#ffe4e6" },
  8: { base: 0x13322b, edge: 0x5eead4, text: "#ccfbf1" },
  10: { base: 0x162442, edge: 0x7dd3fc, text: "#e0f2fe" },
  12: { base: 0x2b1742, edge: 0xd8b4fe, text: "#f3e8ff" },
  20: { base: 0x1b162a, edge: 0xe6be72, text: "#fef08a" },
  100: { base: 0x182338, edge: 0xf4d48c, text: "#fef08a" },
};

// Shared WebAudio context so rapid clacks never leak AudioContexts
let sharedAudioCtx: AudioContext | null = null;
let lastClackTime = 0;

function playPhysicsClack(intensity: number, kind: "felt" | "wood" | "die" | "shake") {
  try {
    const nowMs = performance.now();
    if (nowMs - lastClackTime < 28) return;
    lastClackTime = nowMs;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }

    const ctx = sharedAudioCtx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    const vol = Math.min(0.22, Math.max(0.015, intensity * 0.018));

    if (kind === "wood") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(190 + Math.random() * 85, t);
      osc.frequency.exponentialRampToValueAtTime(68, t + 0.055);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(900, t);
    } else if (kind === "die") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(760 + Math.random() * 240, t);
      osc.frequency.exponentialRampToValueAtTime(280, t + 0.032);
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1400, t);
    } else if (kind === "shake") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520 + Math.random() * 200, t);
      osc.frequency.exponentialRampToValueAtTime(180, t + 0.025);
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1100, t);
    } else {
      // felt thud
      osc.type = "triangle";
      osc.frequency.setValueAtTime(150 + Math.random() * 55, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.048);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(520, t);
    }

    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.06);

    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.065);
  } catch {
    // ignore audio autoplay restrictions
  }
}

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
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${label.length >= 3 ? 44 : label.length === 2 ? 56 : 68}px Georgia, serif`;

  // Deep engraved shadow
  ctx.fillStyle = "rgba(0,0,0,0.85)";
  ctx.fillText(label, 66, 68);

  ctx.fillStyle = color;
  ctx.fillText(label, 64, 65);

  if (label === "6" || label === "9") {
    ctx.fillRect(46, 98, 36, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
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

  const poolKey = pool.map((p) => p.sides).join(",");

  // Apply post-settlement visual highlights (crit glow / dimmed die) without resetting physics
  useEffect(() => {
    if (!settledHighlights || builtDiceRef.current.length === 0) return;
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
    camera.position.set(0, 10.6, 5.2);
    camera.lookAt(0, 0.1, 0.2);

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
      color: 0xd4a353,
      roughness: 0.28,
      metalness: 0.78,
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
    world.gravity.set(0, -34, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.allowSleep = false;

    const floorMat = new CANNON.Material("felt");
    const wallMat = new CANNON.Material("wood");
    const dieMat = new CANNON.Material("die");

    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, floorMat, {
        friction: 0.42,
        restitution: 0.36,
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, wallMat, {
        friction: 0.25,
        restitution: 0.56,
      })
    );
    world.addContactMaterial(
      new CANNON.ContactMaterial(dieMat, dieMat, {
        friction: 0.3,
        restitution: 0.48,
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

    interface PhysicsDie {
      built: BuiltDie;
      body: CANNON.Body;
      handOffset: THREE.Vector3;
    }

    const diceList: PhysicsDie[] = pool.map((spec, idx) => {
      const built = buildPhysicsDie(spec);
      const x = (idx - (count - 1) / 2) * spacing;
      const z = count > 3 ? (idx % 2 === 0 ? -0.85 : 0.85) : 0;

      const body = new CANNON.Body({
        mass: 1.4,
        material: dieMat,
        shape: built.cannonShape,
        linearDamping: 0.14,
        angularDamping: 0.16,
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

      body.addEventListener("collide", (e: { body: CANNON.Body; contact: CANNON.ContactEquation }) => {
        if (phaseRef.current !== "thrown") return;
        const impact = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (impact < 1.1) return;
        if (e.body === floorBody) {
          playPhysicsClack(impact, "felt");
        } else if (e.body.mass > 0) {
          playPhysicsClack(impact, "die");
        } else {
          playPhysicsClack(impact, "wood");
        }
      });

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
    const prevGrabTarget = new THREE.Vector3(0, 2.55, 0);

    interface PointerSample {
      x: number;
      z: number;
      t: number;
    }
    const pointerHistory: PointerSample[] = [];
    let thrownAtMs = 0;
    let calmDuration = 0;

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

      speed = THREE.MathUtils.clamp(speed < 3.2 ? 9.5 + Math.random() * 4.5 : speed, 6.5, 22);

      playPhysicsClack(6, "shake");

      diceList.forEach((d, idx) => {
        d.body.type = CANNON.Body.DYNAMIC;
        d.body.mass = 1.4;
        d.body.updateMassProperties();

        // Slight individual spread so multiple dice collide & scatter organically
        const spreadX = (Math.random() - 0.5) * 2.8;
        const spreadZ = (Math.random() - 0.5) * 2.8;
        const liftY = 1.8 + Math.random() * 2.4 + idx * 0.25;

        d.body.velocity.set(
          dirX * speed + spreadX,
          liftY,
          dirZ * speed + spreadZ
        );

        // Realistic tumbling spin aligned with throw direction + chaotic tumble
        d.body.angularVelocity.set(
          dirZ * speed * 1.15 + (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 16,
          -dirX * speed * 1.15 + (Math.random() - 0.5) * 14
        );
      });

      aimLine.visible = false;
      thrownAtMs = performance.now();
      calmDuration = 0;
      updatePhase("thrown");
    };

    triggerThrowFnRef.current = () => {
      // Natural hand-toss from slightly off-center
      diceList.forEach((d, idx) => {
        d.body.position.set(
          -1.8 + idx * 0.9,
          2.6 + idx * 0.3,
          1.2 - idx * 0.4
        );
      });
      launchDice(11 + Math.random() * 4, -5 + (Math.random() - 0.5) * 6);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== "ready") return;
      e.preventDefault();
      renderer.domElement.setPointerCapture(e.pointerId);
      const pt = projectPointerToTray(e.clientX, e.clientY);
      grabTarget.copy(pt);
      prevGrabTarget.copy(pt);
      pointerHistory.length = 0;
      pointerHistory.push({ x: pt.x, z: pt.z, t: performance.now() });
      playPhysicsClack(4, "shake");
      updatePhase("grabbed");
    };

    const onPointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== "grabbed") return;
      const pt = projectPointerToTray(e.clientX, e.clientY);
      const moveDist = pt.distanceTo(prevGrabTarget);
      if (moveDist > 0.55) {
        playPhysicsClack(Math.min(6, moveDist * 3.5), "shake");
        prevGrabTarget.copy(pt);
      }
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
        world.step(1 / 120, dt, 6);

        let allCalm = true;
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

          const linSpeed = d.body.velocity.length();
          const angSpeed = d.body.angularVelocity.length();
          if (linSpeed > 0.08 || angSpeed > 0.14 || d.body.position.y > 1.45) {
            allCalm = false;
          }
        }

        const elapsedThrow = (now - thrownAtMs) / 1000;
        if (allCalm && elapsedThrow > 0.45) {
          calmDuration += dt;
        } else {
          calmDuration = 0;
        }

        if (calmDuration >= 0.28 || elapsedThrow >= 4.2) {
          // Freeze bodies cleanly & read the REAL physical top faces!
          const results: number[] = [];
          for (const d of diceList) {
            d.body.velocity.setZero();
            d.body.angularVelocity.setZero();
            tmpQuat.set(
              d.body.quaternion.x,
              d.body.quaternion.y,
              d.body.quaternion.z,
              d.body.quaternion.w
            );
            results.push(readRolledFaceValue(d.built, tmpQuat));
          }
          updatePhase("settled");
          onCompleteRef.current?.(results);
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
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
        className={`h-72 w-full select-none overflow-hidden rounded-2xl bg-[#090d0c] transition ${
          phase === "ready"
            ? "cursor-grab"
            : phase === "grabbed"
              ? "cursor-grabbing"
              : "cursor-default"
        }`}
      />
      {phase === "ready" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full border border-amber-400/50 bg-black/75 px-3.5 py-1 text-[11px] font-semibold tracking-wide text-amber-200 shadow-lg backdrop-blur-md">
            ✋ Mantén pulsado, agita y suelta para lanzar
          </span>
        </div>
      )}
      {phase === "grabbed" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full border border-amber-300/70 bg-amber-500/25 px-3.5 py-1 text-[11px] font-bold tracking-wide text-amber-100 shadow-lg backdrop-blur-md">
            ⚡ ¡Suelta con impulso para lanzar!
          </span>
        </div>
      )}
    </div>
  );
}
