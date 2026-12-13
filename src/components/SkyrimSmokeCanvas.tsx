"use client";

import React, { useEffect, useRef } from "react";

interface SkyrimSmokeCanvasProps {
  /** "epic" = Skyrim-style volumetric smoke + warm embers (Hero Creation); "grounded" = calmer mist (World Setup) */
  mood: "epic" | "grounded";
}

/**
 * Generates an organic soft smoke puff texture offscreen once so 60fps rendering
 * stays ultra-lightweight even at high resolutions.
 */
function createSmokePuffTexture(): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;

  const blobs = [
    { x: 128, y: 128, r: 108, a: 0.22 },
    { x: 96, y: 112, r: 78, a: 0.16 },
    { x: 162, y: 138, r: 84, a: 0.15 },
    { x: 126, y: 92, r: 70, a: 0.13 },
    { x: 112, y: 160, r: 74, a: 0.12 },
  ];

  for (const b of blobs) {
    const g = ctx.createRadialGradient(b.x, b.y, 4, b.x, b.y, b.r);
    g.addColorStop(0, `rgba(210, 214, 224, ${b.a})`);
    g.addColorStop(0.55, `rgba(155, 162, 178, ${b.a * 0.45})`);
    g.addColorStop(1, "rgba(120, 125, 140, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

export function SkyrimSmokeCanvas({ mood }: SkyrimSmokeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const smokeSprite = createSmokePuffTexture();

    let width = window.innerWidth;
    let height = window.innerHeight;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    interface SmokePuff {
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      angle: number;
      vAngle: number;
      baseAlpha: number;
      layer: number; // 0 = far, 1 = mid, 2 = foreground
    }

    interface Ember {
      x: number;
      y: number;
      vx: number;
      vy: number;
      radius: number;
      phase: number;
      speed: number;
      warm: boolean;
    }

    // 32 layered volumetric smoke clouds
    const puffs: SmokePuff[] = Array.from({ length: 32 }, (_, i) => {
      const layer = i % 3;
      const size =
        layer === 0
          ? 520 + Math.random() * 280
          : layer === 1
            ? 380 + Math.random() * 220
            : 280 + Math.random() * 180;
      return {
        x: Math.random() * (width + 400) - 200,
        y: Math.random() * (height + 300) - 100,
        vx: (0.14 + Math.random() * 0.24) * (layer + 0.7),
        vy: -(0.12 + Math.random() * 0.22) * (layer + 0.6),
        size,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 0.0014,
        baseAlpha: layer === 0 ? 0.24 : layer === 1 ? 0.19 : 0.14,
        layer,
      };
    });

    // 48 floating embers & ash motes
    const embers: Ember[] = Array.from({ length: 48 }, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.35) * 0.35,
      vy: -(0.35 + Math.random() * 0.75),
      radius: 1 + Math.random() * 2.1,
      phase: Math.random() * Math.PI * 2,
      speed: 0.8 + Math.random() * 1.8,
      warm: i % 3 !== 0,
    }));

    // Smooth blend factor: 1.0 = epic Skyrim smoke, 0.0 = calm grounded mist
    let epicBlend = moodRef.current === "epic" ? 1 : 0;
    let rafId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;

      const targetBlend = moodRef.current === "epic" ? 1 : 0;
      epicBlend += (targetBlend - epicBlend) * Math.min(1, dt * 2.4);

      // Deep atmospheric backdrop gradient
      const bg = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        40,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78
      );
      if (epicBlend > 0.5) {
        bg.addColorStop(0, "#141219");
        bg.addColorStop(0.55, "#09090d");
        bg.addColorStop(1, "#040406");
      } else {
        bg.addColorStop(0, "#14161c");
        bg.addColorStop(0.55, "#0c0d12");
        bg.addColorStop(1, "#07080b");
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Subtle warm bottom hearth glow in Epic mode
      if (epicBlend > 0.02) {
        const hearth = ctx.createRadialGradient(
          width * 0.5,
          height * 1.08,
          20,
          width * 0.5,
          height * 1.05,
          height * 0.72
        );
        hearth.addColorStop(0, `rgba(212, 140, 58, ${0.15 * epicBlend})`);
        hearth.addColorStop(0.45, `rgba(145, 78, 32, ${0.06 * epicBlend})`);
        hearth.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = hearth;
        ctx.fillRect(0, 0, width, height);
      }

      // Draw drifting volumetric Skyrim smoke layers
      const smokeIntensity = 0.42 + epicBlend * 0.68;
      for (const p of puffs) {
        p.x += p.vx * (dt * 60);
        p.y += p.vy * (dt * 60);
        p.angle += p.vAngle * (dt * 60);

        const margin = p.size * 0.65;
        if (p.x > width + margin) p.x = -margin;
        if (p.x < -margin) p.x = width + margin;
        if (p.y < -margin) {
          p.y = height + margin * 0.8;
          p.x = Math.random() * (width + 200) - 100;
        }

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.globalAlpha = p.baseAlpha * smokeIntensity;
        ctx.drawImage(smokeSprite, -p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      }

      // Draw rising embers & ash motes
      const emberAlphaScale = 0.16 + epicBlend * 0.84;
      for (const e of embers) {
        e.y += e.vy * (dt * 60) * (0.55 + epicBlend * 0.45);
        e.x += (e.vx + Math.sin(t * e.speed + e.phase) * 0.35) * (dt * 60);

        if (e.y < -20) {
          e.y = height + 20;
          e.x = Math.random() * width;
        }
        if (e.x > width + 20) e.x = -20;
        if (e.x < -20) e.x = width + 20;

        const flicker = 0.45 + 0.55 * Math.sin(t * 4.5 * e.speed + e.phase);
        const alpha = flicker * emberAlphaScale;

        ctx.save();
        if (e.warm && epicBlend > 0.15) {
          const glow = ctx.createRadialGradient(e.x, e.y, 0.2, e.x, e.y, e.radius * 4.2);
          glow.addColorStop(0, `rgba(255, 224, 130, ${alpha * 0.95})`);
          glow.addColorStop(0.45, `rgba(245, 148, 52, ${alpha * 0.55})`);
          glow.addColorStop(1, "rgba(245, 110, 30, 0)");
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.radius * 4.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(215, 210, 200, ${alpha * 0.45})`;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.radius * 0.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Cinematic edge vignette
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.28,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.68)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    };

    rafId = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
