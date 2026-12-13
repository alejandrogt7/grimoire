"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Dices, Hand, Skull, Sparkles, X } from "lucide-react";
import { formatMod } from "@/lib/rules";
import { AdvantageMode, RollResult } from "@/types/game";
import { Dice3DCanvas, DicePhase, DiePoolItem, DieSides } from "./Dice3DCanvas";

export interface DiceTrayRequest {
  id: string;
  label: string;
  sides: DieSides;
  count: number;
  advantage?: AdvantageMode;
  dc?: number;
  modifierHint?: number;
  /** Called once the physical 3D dice come to rest with their exact top-facing values */
  onThrowComplete: (rawRolls: number[]) => void;
}

interface DiceRollerOverlayProps {
  request: DiceTrayRequest | null;
  result: RollResult | null;
  resolving?: boolean;
  onDismiss: () => void;
  onCancel?: () => void;
}

export function DiceRollerOverlay({
  request,
  result,
  resolving = false,
  onDismiss,
  onCancel,
}: DiceRollerOverlayProps) {
  const [phase, setPhase] = useState<DicePhase>("ready");
  const [throwTrigger, setThrowTrigger] = useState(0);
  const [rawLanded, setRawLanded] = useState<number[] | null>(null);

  useEffect(() => {
    setPhase("ready");
    setThrowTrigger(0);
    setRawLanded(null);
  }, [request?.id]);

  // Spacebar shortcut for throwing when dice are waiting in the tray
  useEffect(() => {
    if (!request || phase !== "ready") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        setThrowTrigger((n) => n + 1);
      } else if (e.code === "Escape" && onCancel) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [request, phase, onCancel]);

  // Auto-dismiss shortly after the server result is displayed
  useEffect(() => {
    if (!result || resolving) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [result, resolving, onDismiss]);

  const pool = useMemo<DiePoolItem[]>(() => {
    if (!request) return [];
    const totalDice =
      request.sides === 20 && request.advantage && request.advantage !== "normal"
        ? 2
        : Math.max(1, Math.min(6, request.count || 1));
    return Array.from({ length: totalDice }, () => ({ sides: request.sides }));
  }, [request]);

  const settledHighlights = useMemo(() => {
    if (!result) return undefined;
    const hasDc = typeof result.dc === "number";
    if (
      request?.sides === 20 &&
      result.rawRolls.length === 2 &&
      result.advantage !== "normal"
    ) {
      const chosenIdx = result.rawRolls[0] === result.chosenRoll ? 0 : 1;
      return result.rawRolls.map((_, idx) => ({
        dimmed: idx !== chosenIdx,
        crit: hasDc && idx === chosenIdx ? result.critical : null,
      }));
    }
    return result.rawRolls.map(() => ({
      crit: hasDc && request?.sides === 20 ? result.critical : null,
    }));
  }, [result, request?.sides]);

  if (!request) return null;

  const hasDc = typeof (result?.dc ?? request.dc) === "number";
  const canClose = phase === "ready" || Boolean(result);

  return (
    <div
      onClick={() => {
        if (result) onDismiss();
        else if (phase === "ready" && onCancel) onCancel();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[4px] animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gilded-panel relative mx-4 w-full max-w-lg rounded-3xl border border-amber-400/50 p-5 text-center shadow-[0_28px_80px_rgba(0,0,0,0.92)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-left">
            <Dices className="h-4 w-4 text-[#e6be72]" />
            <div className="font-display text-sm font-bold uppercase tracking-[0.14em] text-amber-200">
              {result?.label || request.label}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {request.advantage && request.advantage !== "normal" && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${
                  request.advantage === "advantage"
                    ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                    : "border-rose-400/50 bg-rose-500/20 text-rose-200"
                }`}
              >
                {request.advantage === "advantage" ? "Ventaja (2d20↑)" : "Desventaja (2d20↓)"}
              </span>
            )}
            {hasDc && (
              <span className="rounded-md border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-200">
                CD {result?.dc ?? request.dc}
              </span>
            )}
            {canClose && (
              <button
                type="button"
                onClick={() => (result ? onDismiss() : onCancel?.())}
                className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
                title="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Real Cannon-es + Three.js Interactive Grab-and-Throw Dice Tray */}
        <div className="my-3 overflow-hidden rounded-2xl border border-amber-500/30 shadow-inner">
          <Dice3DCanvas
            key={request.id}
            pool={pool}
            throwTrigger={throwTrigger}
            onPhaseChange={setPhase}
            settledHighlights={settledHighlights}
            onPhysicalRollComplete={(vals) => {
              setRawLanded(vals);
              request.onThrowComplete(vals);
            }}
          />
        </div>

        {/* Bottom Status / Controls / Result Breakdown */}
        {phase === "ready" && (
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5 text-xs text-stone-300">
              <Hand className="h-3.5 w-3.5 text-amber-300" />
              <span>
                Coge el dado con el ratón y lánzalo sobre el tapete
                {typeof request.modifierHint === "number" && request.modifierHint !== 0
                  ? ` (${formatMod(request.modifierHint)})`
                  : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setThrowTrigger((n) => n + 1)}
              className="brass-pill shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:brightness-115 cursor-pointer"
              title="Lanzamiento rápido (Espacio)"
            >
              Lanzar [Espacio]
            </button>
          </div>
        )}

        {phase === "grabbed" && (
          <div className="py-1.5 text-xs font-semibold text-amber-200">
            Agita y suelta hacia cualquier dirección para lanzar...
          </div>
        )}

        {phase === "thrown" && (
          <div className="py-1.5 text-xs font-medium text-amber-200/80">
            Rodando con físicas reales sobre el tapete...
          </div>
        )}

        {phase === "settled" && !result && (
          <div className="py-1.5 font-mono text-xs text-amber-200">
            Dado físico: <strong>[{rawLanded?.join(", ")}]</strong> — Calculando resultado...
          </div>
        )}

        {result && (
          <div className="space-y-2.5 pt-1 animate-fade-in">
            <div className="font-mono text-sm text-stone-300">
              {result.rawRolls.length > 1 && result.advantage === "normal" ? (
                <span>
                  Dados{" "}
                  <strong className="text-amber-100">
                    [{result.rawRolls.join(" + ")}]
                  </strong>
                </span>
              ) : result.rawRolls.length === 2 && result.advantage !== "normal" ? (
                <span>
                  Dados{" "}
                  <strong className="text-amber-100">
                    [{result.rawRolls.join(", ")}] → {result.chosenRoll}
                  </strong>
                </span>
              ) : (
                <span>
                  Dado <strong className="text-amber-100">{result.chosenRoll}</strong>
                </span>
              )}
              {result.modifier !== 0 && <span> {formatMod(result.modifier)}</span>}
              {" = "}
              <span className="text-2xl font-extrabold text-amber-300">
                {result.total}
              </span>
            </div>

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

            {result.damageRoll && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 font-mono text-xs text-rose-100">
                Daño del arma:{" "}
                <strong className="text-sm text-amber-200">
                  {result.damageRoll.total} {result.damageRoll.damageType}
                </strong>{" "}
                <span className="text-rose-200/80">({result.damageRoll.formula})</span>
              </div>
            )}

            <div className="text-[10px] text-stone-400">
              Haz clic fuera para continuar al instante
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
