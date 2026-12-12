"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";

export type DieSides = 4 | 6 | 8 | 10 | 12 | 20 | 100;

export interface Die3DSpec {
  sides: DieSides;
  value: number;
  dimmed?: boolean;
  crit?: "nat20" | "nat1" | null;
}

interface Dice3DCanvasProps {
  dice: Die3DSpec[];
  rolling: boolean;
  onSettled?: () => void;
}

const DIE_COLORS: Record<DieSides, { base: number; edge: number; text: string }> = {
  4: { base: 0x2c1f16, edge: 0xe2a856, text: "#fde68a" },
  6: { base: 0x2c131b, edge: 0xe06c75, text: "#fecdd3" },
  8: { base: 0x112722, edge: 0x4fd1a5, text: "#a7f3d0" },
  10: { base: 0x131d33, edge: 0x6ea8fe, text: "#bfdbfe" },
  12: { base: 0x231433, edge: 0xc084fc, text: "#e9d5ff" },
  20: { base: 0x181424, edge: 0xd4a353, text: "#fef08a" },
  100: { base: 0x151e30, edge: 0xf0c475, text: "#fde68a" },
};

function createPentagonalTrapezohedron(radius: number): THREE.BufferGeometry {
  // Classic 10-sided D&D d10 geometry (10 kite faces split into 20 triangles)
  const h = radius * 1.02;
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
    // Upper kite: top -> upperRing[i] -> lowerRing[i] -> upperRing[next]
    pushTri(top, upperRing[next], lowerRing[i]);
    pushTri(top, lowerRing[i], upperRing[i]);
    // Lower kite: bottom -> lowerRing[i] -> upperRing[next] -> lowerRing[next]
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
}

function extractLogicalFaces(geometry: THREE.BufferGeometry): LogicalFace[] {
  const nonIdx = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = nonIdx.getAttribute("position");
  const groups: Array<{ normal: THREE.Vector3; centers: THREE.Vector3[] }> = [];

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
    const center = new THREE.Vector3().add(a).add(b).add(c).divideScalar(3);

    // Ensure outward normal
    if (normal.dot(center) < 0) normal.negate();

    const existing = groups.find((g) => g.normal.dot(normal) > 0.96);
    if (existing) {
      existing.centers.push(center);
    } else {
      groups.push({ normal, centers: [center] });
    }
  }

  return groups.map((g) => {
    const avg = new THREE.Vector3();
    for (const p of g.centers) avg.add(p);
    avg.divideScalar(g.centers.length);
    return { center: avg, normal: g.normal.clone().normalize() };
  });
}

function createNumberTexture(label: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${label.length >= 3 ? 44 : label.length === 2 ? 56 : 66}px Georgia, serif`;

  // Subtle dark engraved shadow
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillText(label, 66, 68);

  ctx.fillStyle = color;
  ctx.fillText(label, 64, 65);

  if (label === "6" || label === "9") {
    ctx.fillRect(48, 96, 32, 4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildPolyhedronDie(spec: Die3DSpec): {
  group: THREE.Group;
  faceNormalsByValue: Map<number, THREE.Vector3>;
  radius: number;
} {
  const effectiveSides = spec.sides === 100 ? 10 : spec.sides;
  let geo: THREE.BufferGeometry;
  let decalScale = 0.62;
  let radius = 1.15;

  switch (effectiveSides) {
    case 4:
      geo = new THREE.TetrahedronGeometry(1.22);
      decalScale = 0.72;
      radius = 1.05;
      break;
    case 6:
      geo = new THREE.BoxGeometry(1.42, 1.42, 1.42);
      decalScale = 0.92;
      radius = 0.95;
      break;
    case 8:
      geo = new THREE.OctahedronGeometry(1.2);
      decalScale = 0.64;
      radius = 1.05;
      break;
    case 10:
      geo = createPentagonalTrapezohedron(1.18);
      decalScale = 0.52;
      radius = 1.02;
      break;
    case 12:
      geo = new THREE.DodecahedronGeometry(1.15);
      decalScale = 0.66;
      radius = 1.08;
      break;
    case 20:
    default:
      geo = new THREE.IcosahedronGeometry(1.2);
      decalScale = 0.56;
      radius = 1.1;
      break;
  }

  const palette = DIE_COLORS[spec.sides] || DIE_COLORS[20];
  let baseHex = palette.base;
  let edgeHex = palette.edge;
  let textColor = palette.text;

  if (spec.crit === "nat20") {
    baseHex = 0x5c3608;
    edgeHex = 0xfde047;
    textColor = "#fef9c3";
  } else if (spec.crit === "nat1") {
    baseHex = 0x4c0917;
    edgeHex = 0xfb7185;
    textColor = "#ffe4e6";
  } else if (spec.dimmed) {
    baseHex = 0x16141a;
    edgeHex = 0x57534e;
    textColor = "#78716c";
  }

  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: baseHex,
    metalness: 0.45,
    roughness: 0.28,
    flatShading: true,
    transparent: Boolean(spec.dimmed),
    opacity: spec.dimmed ? 0.55 : 1,
  });
  const bodyMesh = new THREE.Mesh(geo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Gilded edge bevel wireframe
  const edges = new THREE.EdgesGeometry(geo, 12);
  const lineMat = new THREE.LineBasicMaterial({
    color: edgeHex,
    transparent: true,
    opacity: spec.dimmed ? 0.35 : 0.85,
  });
  group.add(new THREE.LineSegments(edges, lineMat));

  // Mount crisp number decals onto every logical face
  const faces = extractLogicalFaces(geo);
  const faceNormalsByValue = new Map<number, THREE.Vector3>();
  const zAxis = new THREE.Vector3(0, 0, 1);

  faces.forEach((face, idx) => {
    const faceNum = idx + 1;
    const displayLabel =
      spec.sides === 100
        ? faceNum === 10
          ? "00"
          : `${faceNum * 10}`
        : `${faceNum}`;
    const mappedValue =
      spec.sides === 100
        ? faceNum * 10
        : faceNum;

    faceNormalsByValue.set(mappedValue, face.normal.clone());

    const tex = createNumberTexture(displayLabel, textColor);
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
    plane.position.copy(face.center).addScaledVector(face.normal, 0.015);
    const q = new THREE.Quaternion().setFromUnitVectors(zAxis, face.normal);
    plane.quaternion.copy(q);
    group.add(plane);
  });

  return { group, faceNormalsByValue, radius };
}

function playBounceClack(intensity: number) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(220 + Math.random() * 140, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(75, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(Math.min(0.12, intensity * 0.02), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.055);
    window.setTimeout(() => ctx.close().catch(() => {}), 90);
  } catch {
    // ignore audio autoplay restrictions
  }
}

export function Dice3DCanvas({ dice, rolling, onSettled }: Dice3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || dice.length === 0) return;

    const width = container.clientWidth || 380;
    const height = container.clientHeight || 240;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 7.6, 3.6);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // Dramatic dark-fantasy lighting
    const ambient = new THREE.AmbientLight(0xd8c8b4, 0.9);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffdfb0, 2.2);
    keyLight.position.set(4, 10, 5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 512;
    keyLight.shadow.mapSize.height = 512;
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(0xa78bfa, 2.0, 20);
    rimLight.position.set(-5, 4, -4);
    scene.add(rimLight);

    // Subtle dark felt shadow receiver plane
    const floorGeo = new THREE.PlaneGeometry(18, 12);
    const floorMat = new THREE.ShadowMaterial({ opacity: 0.45 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.05;
    floor.receiveShadow = true;
    scene.add(floor);

    const viewDir = camera.position.clone().normalize();
    const count = dice.length;
    const spacing = count > 2 ? 2.25 : 2.7;

    interface DieBody {
      group: THREE.Group;
      pos: THREE.Vector3;
      vel: THREE.Vector3;
      angVel: THREE.Vector3;
      targetX: number;
      targetQuat: THREE.Quaternion;
      radius: number;
      bounces: number;
    }

    const bodies: DieBody[] = dice.map((spec, idx) => {
      const built = buildPolyhedronDie(spec);
      const targetX = (idx - (count - 1) / 2) * spacing;

      // Determine exact quaternion that aligns the rolled face normal with the camera
      const lookupVal =
        spec.sides === 100
          ? Math.max(10, Math.min(100, Math.ceil(spec.value / 10) * 10))
          : Math.max(1, Math.min(spec.sides, spec.value));

      const faceNormal =
        built.faceNormalsByValue.get(lookupVal) ||
        Array.from(built.faceNormalsByValue.values())[0] ||
        new THREE.Vector3(0, 1, 0);

      const targetQuat = new THREE.Quaternion().setFromUnitVectors(
        faceNormal,
        viewDir
      );

      // Launch from left/top with realistic throw impulse
      const startPos = new THREE.Vector3(
        targetX - 3.2 - idx * 0.4,
        3.0 + idx * 0.45,
        (idx % 2 === 0 ? -1.1 : 1.1)
      );
      built.group.position.copy(startPos);
      built.group.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2
      );
      scene.add(built.group);

      return {
        group: built.group,
        pos: startPos,
        vel: new THREE.Vector3(
          4.1 + Math.random() * 0.9,
          1.2 + Math.random() * 1.1,
          (idx % 2 === 0 ? 1.2 : -1.2) + (Math.random() - 0.5) * 0.6
        ),
        angVel: new THREE.Vector3(
          (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 6),
          (Math.random() > 0.5 ? 1 : -1) * (8 + Math.random() * 5),
          (Math.random() > 0.5 ? 1 : -1) * (9 + Math.random() * 6)
        ),
        targetX,
        targetQuat,
        radius: built.radius,
        bounces: 0,
      };
    });

    let rafId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;
    let settledNotified = false;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.04, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      // While waiting on server (rolling=true), keep dice tumbling energetically
      const settleStart = rolling ? 999 : 0.85;

      for (const b of bodies) {
        if (elapsed < settleStart) {
          // Physics simulation: gravity + floor bounce + wall bounce
          b.vel.y -= 24 * dt;
          b.pos.addScaledVector(b.vel, dt);

          // Floor bounce
          if (b.pos.y < b.radius) {
            b.pos.y = b.radius;
            if (Math.abs(b.vel.y) > 1.2) {
              if (b.bounces < 3) playBounceClack(Math.abs(b.vel.y));
              b.bounces += 1;
              b.vel.y = -b.vel.y * 0.46;
              b.vel.x *= 0.8;
              b.vel.z *= 0.8;
              b.angVel.multiplyScalar(0.84);
            } else {
              b.vel.y = 0;
              b.vel.x *= 0.9;
              b.vel.z *= 0.9;
              if (rolling) {
                // Keep a gentle hop/spin while waiting on API
                b.vel.y = 3.2;
                b.angVel.set(7, 6, 8);
              }
            }
          }

          // Soft tray bounds
          const boundX = Math.max(3.6, count * 1.4);
          if (b.pos.x > boundX) {
            b.pos.x = boundX;
            b.vel.x = -Math.abs(b.vel.x) * 0.65;
          } else if (b.pos.x < -boundX) {
            b.pos.x = -boundX;
            b.vel.x = Math.abs(b.vel.x) * 0.65;
          }
          if (b.pos.z > 1.8) {
            b.pos.z = 1.8;
            b.vel.z = -Math.abs(b.vel.z) * 0.65;
          } else if (b.pos.z < -1.8) {
            b.pos.z = -1.8;
            b.vel.z = Math.abs(b.vel.z) * 0.65;
          }

          b.group.position.copy(b.pos);
          b.group.rotation.x += b.angVel.x * dt;
          b.group.rotation.y += b.angVel.y * dt;
          b.group.rotation.z += b.angVel.z * dt;
        } else {
          // Smoothly settle onto final tray position and exact rolled face
          const t = Math.min(1, (elapsed - settleStart) / 0.55);
          const ease = 1 - Math.pow(1 - t, 3);
          b.group.position.lerp(
            new THREE.Vector3(b.targetX, b.radius, 0),
            Math.min(1, dt * 10 + ease * 0.2)
          );
          b.group.quaternion.slerp(b.targetQuat, Math.min(1, dt * 11 + ease * 0.25));

          if (t >= 1 && !settledNotified) {
            settledNotified = true;
            onSettledRef.current?.();
          }
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [dice, rolling]);

  return (
    <div
      ref={containerRef}
      className="h-56 w-full select-none overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_center,_rgba(212,163,83,0.12),_rgba(9,8,13,0.85)_72%)]"
    />
  );
}
