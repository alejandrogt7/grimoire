"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Skull, Sparkles } from "lucide-react";
import { formatMod } from "@/lib/rules";
import { RollResult } from "@/types/game";
import { Die3DSpec, DieSides, Dice3DCanvas } from "./Dice3DCanvas";

interface DiceRollerOverlayProps {
  rolling: boolean;
  label: string;
  sidesHint?: DieSides;
  dc?: number;
  result: RollResult | null;
  onDismiss: () => void;
}

function parseSidesFromFormula(formula?: string, fallback: DieSides = 20): DieSides {
  if (!formula) return fallback;
  const match = formula.toLowerCase().match(/d(\d+)/);
  if (!match) return fallback;
  const n = parseInt(match[1], 10);
  if (n === 4 || n === 6 || n === 8 || n === 10 || n === 12 || n === 20 || n === 100) {
    return n;
  }
  return fallback;
}

export function DiceRollerOverlay({
  rolling,
  label,
  sidesHint = 20,
  dc,
  result,
  onDismiss,
}: DiceRollerOverlayProps) {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    setSettled(false);
  }, [rolling, result?.rollId]);

  useEffect(() => {
    if (!result || rolling || !settled) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [result, rolling, settled, onDismiss]);

  const diceSpecs = useMemo<Die3DSpec[]>(() => {
    if (!result) {
      return [{ sides: sidesHint, value: sidesHint }];
    }
    const sides = parseSidesFromFormula(result.diceFormula, sidesHint);
    const hasDc = typeof result.dc === "number";

    // Advantage/Disadvantage on d20 (2 raw rolls, one chosen)
    if (sides === 20 && result.rawRolls.length === 2 && result.advantage !== "normal") {
      const chosenIdx = result.rawRolls[0] === result.chosenRoll ? 0 : 1;
      return result.rawRolls.map((r, idx) => ({
        sides: 20,
        value: r,
        dimmed: idx !== chosenIdx,
        crit: hasDc && idx === chosenIdx ? result.critical : null,
      }));
    }

    // Standard single or multi-die roll (e.g., 1d12, 2d6+3, 1d4, 1d100)
    return result.rawRolls.slice(0, 6).map((r) => ({
      sides,
      value: r,
      crit: hasDc && sides === 20 ? result.critical : null,
    }));
  }, [result, sidesHint]);

  if (!rolling && !result) return null;

  const hasDc = typeof (result?.dc ?? dc) === "number";
  const showResultText = Boolean(result && !rolling && settled);

  return (
    <div
      onClick={() => !rolling && onDismiss()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[3px] animate-fade-in cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gilded-panel relative mx-4 w-full max-w-md rounded-3xl border border-amber-400/45 p-5 text-center shadow-[0_25px_75px_rgba(0,0,0,0.9)]"
      >
        <div className="flex items-center justify-between px-1">
          <div className="font-display text-xs font-bold uppercase tracking-[0.18em] text-amber-300/95">
            {result?.label || label || "Tirada 3D"}
          </div>
          {hasDc && (
            <span className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-200">
              CD {result?.dc ?? dc}
            </span>
          )}
        </div>

        {/* Real Three.js 3D Polyhedral Dice Tray */}
        <div className="my-3 overflow-hidden rounded-2xl border border-amber-500/20">
          <Dice3DCanvas
            dice={diceSpecs}
            rolling={rolling}
            onSettled={() => setSettled(true)}
          />
        </div>

        {/* Result Breakdown */}
        {!showResultText ? (
          <div className="py-2 text-xs font-medium tracking-wide text-amber-200/80">
            Lanzando sobre la mesa...
          </div>
        ) : result ? (
          <div className="space-y-2.5 animate-fade-in">
            <div className="font-mono text-sm text-stone-300">
              {result.rawRolls.length > 1 && result.advantage === "normal" ? (
                <span>
                  Dados <strong className="text-amber-100">[{result.rawRolls.join(" + ")}]</strong>
                </span>
              ) : (
                <span>
                  Dado <strong className="text-amber-100">{result.chosenRoll}</strong>
                </span>
              )}
              {result.modifier !== 0 && (
                <span> {formatMod(result.modifier)}</span>
              )}
              {" = "}
              <span className="text-2xl font-extrabold text-amber-300">
                {result.total}
              </span>
            </div>

            {/* ONLY show Success/Fail/Crit verdict when rolling against a real Difficulty Class (DC) */}
            {typeof result.dc === "number" && (
              <div>
                {result.critical === "nat20" ? (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/60 bg-amber-400/20 px-4 py-1 font-display text-xs font-bold uppercase tracking-wider text-amber-200">
                    <Sparkles className="h-3.5 w-3.5" /> ¡Éxito Crítico (20 Natural)!
                  </div>
                ) : result.critical === "nat1" ? (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/20 px-4 py-1 font-display text-xs font-bold uppercase tracking-wider text-rose-200">
                    <Skull className="h-3.5 w-3.5" /> ¡Pifia Crítica (1 Natural)!
                  </div>
                ) : typeof result.success === "boolean" ? (
                  <div
                    className={`inline-flex items-center rounded-full border px-4 py-1 font-display text-xs font-bold uppercase tracking-wider ${
                      result.success
                        ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                        : "border-rose-400/50 bg-rose-500/20 text-rose-200"
                    }`}
                  >
                    {result.success
                      ? `¡Lo consigues! (vs CD ${result.dc})`
                      : `Fallas (vs CD ${result.dc})`}
                  </div>
                ) : null}
              </div>
            )}

            {/* Weapon damage rolled automatically on hit */}
            {result.damageRoll && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 font-mono text-xs text-rose-100">
                Daño del arma:{" "}
                <strong className="text-sm text-amber-200">
                  {result.damageRoll.total} {result.damageRoll.damageType}
                </strong>{" "}
                <span className="text-rose-200/80">({result.damageRoll.formula})</span>
              </div>
            )}

            <div className="text-[10px] text-stone-500">
              Haz clic fuera o espera un instante para continuar
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
