"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Dices, Skull, Sparkles, X } from "lucide-react";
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

/** Time the result stays on screen before closing by itself (click anywhere closes it earlier). */
const AUTO_DISMISS_MS = 5200;

/**
 * Animates a number from `from` to `to` with an ease-out curve after `delay` ms.
 * Returns the current integer to display.
 */
function useCountUp(from: number, to: number, delay: number, duration: number): number {
  const [value, setValue] = useState(from);
  useEffect(() => {
    setValue(from);
    if (from === to) return;
    let raf = 0;
    const startAt = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startAt) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(from + (to - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to, delay, duration]);
  return value;
}

/** Staged reveal: die value → modifier → total counts up → verdict stamps in → damage. */
function RollReveal({ result, sides }: { result: RollResult; sides: DieSides }) {
  const [stage, setStage] = useState(0);
  const hasMod = result.modifier !== 0;
  const countDelay = hasMod ? 520 : 120;
  const countDuration = hasMod ? 650 : 1;
  const total = useCountUp(result.chosenRoll, result.total, countDelay, countDuration);

  useEffect(() => {
    setStage(0);
    const timers = [
      window.setTimeout(() => setStage(1), 280), // modifier slides in
      window.setTimeout(() => setStage(2), countDelay + countDuration + 60), // verdict
      window.setTimeout(() => setStage(3), countDelay + countDuration + 420), // damage / hint
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [result, countDelay, countDuration]);

  const isCrit = typeof result.dc === "number" && result.critical === "nat20";
  const isFumble = typeof result.dc === "number" && result.critical === "nat1";
  const verdict =
    isCrit ? "crit" : isFumble ? "fumble" : typeof result.success === "boolean" ? (result.success ? "success" : "fail") : null;

  const diceText =
    result.rawRolls.length === 2 && result.advantage !== "normal"
      ? `d20 [${result.rawRolls.join(" · ")}] → ${result.chosenRoll}`
      : result.rawRolls.length > 1
        ? `${result.rawRolls.length}d${sides} [${result.rawRolls.join(" + ")}]`
        : `d${sides} → ${result.chosenRoll}`;

  const numberTone =
    verdict === "crit"
      ? "roll-number-crit"
      : verdict === "fumble"
        ? "text-rose-300 roll-shake"
        : verdict === "success"
          ? "text-emerald-200"
          : verdict === "fail"
            ? "text-rose-200"
            : "text-amber-200";

  return (
    <div className="flex flex-col items-center gap-3 pt-2">
      <div className="font-mono text-xs tracking-wide text-stone-400">{diceText}</div>

      <div className="flex items-center justify-center gap-4">
        <div
          key={`n-${result.total}`}
          className={`roll-number-pop font-display text-7xl font-black leading-none tabular-nums drop-shadow-[0_6px_24px_rgba(0,0,0,0.85)] sm:text-8xl ${
            stage >= 2 ? numberTone : "text-amber-100"
          }`}
        >
          {total}
        </div>
        {hasMod && (
          <div
            className={`font-mono text-lg font-bold text-amber-300/90 transition-all duration-300 ${
              stage >= 1 ? "translate-x-0 opacity-100" : "-translate-x-3 opacity-0"
            }`}
          >
            {result.chosenRoll} {formatMod(result.modifier)}
          </div>
        )}
      </div>

      <div className="h-9">
        {stage >= 2 && verdict && (
          <div
            className={`roll-verdict-stamp inline-flex items-center gap-2 rounded-full border px-5 py-1.5 font-display text-sm font-bold uppercase tracking-[0.16em] ${
              verdict === "crit"
                ? "border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.35)]"
                : verdict === "fumble"
                  ? "border-rose-400/70 bg-rose-500/20 text-rose-100 shadow-[0_0_24px_rgba(244,63,94,0.3)]"
                  : verdict === "success"
                    ? "border-emerald-400/55 bg-emerald-500/15 text-emerald-100"
                    : "border-rose-400/50 bg-rose-500/15 text-rose-100"
            }`}
          >
            {verdict === "crit" && <Sparkles className="h-4 w-4" />}
            {verdict === "fumble" && <Skull className="h-4 w-4" />}
            {verdict === "crit"
              ? "Crítico"
              : verdict === "fumble"
                ? "Pifia"
                : verdict === "success"
                  ? `Éxito · CD ${result.dc}`
                  : `Fallo · CD ${result.dc}`}
          </div>
        )}
      </div>

      {result.damageRoll && (
        <div
          className={`rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-1.5 font-mono text-sm text-rose-100 transition-all duration-300 ${
            stage >= 3 ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
          }`}
        >
          Daño{" "}
          <strong className="text-base text-amber-200">
            {result.damageRoll.total} {result.damageRoll.damageType}
          </strong>{" "}
          <span className="text-rose-200/70">({result.damageRoll.formula})</span>
        </div>
      )}

      <div
        className={`text-[11px] text-stone-500 transition-opacity duration-500 ${stage >= 3 ? "opacity-100" : "opacity-0"}`}
      >
        Clic en cualquier sitio para continuar
      </div>
    </div>
  );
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

  // Auto-dismiss once the reveal has had time to play
  useEffect(() => {
    if (!result || resolving) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [result, resolving, onDismiss]);

  const pool = useMemo<DiePoolItem[]>(() => {
    if (!request) return [];
    const totalDice =
      request.sides === 20 && request.advantage && request.advantage !== "normal"
        ? 2
        : Math.max(1, Math.min(12, request.count || 1));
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[5px] animate-fade-in"
    >
      <div
        onClick={(e) => {
          // While the result is shown, clicking anywhere (also inside) continues
          if (!result) e.stopPropagation();
        }}
        className="gilded-panel roll-panel-in relative mx-3 w-full max-w-3xl rounded-3xl border border-amber-400/45 p-5 text-center shadow-[0_32px_90px_rgba(0,0,0,0.92)] sm:p-6"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-1">
          <div className="flex min-w-0 items-center gap-2.5 text-left">
            <Dices className="h-5 w-5 shrink-0 text-[#e6be72]" />
            <div className="truncate font-display text-base font-bold uppercase tracking-[0.14em] text-amber-200">
              {result?.label || request.label}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {request.advantage && request.advantage !== "normal" && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${
                  request.advantage === "advantage"
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                    : "border-rose-400/50 bg-rose-500/15 text-rose-200"
                }`}
              >
                {request.advantage === "advantage" ? "Ventaja" : "Desventaja"}
              </span>
            )}
            {hasDc && (
              <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-sm font-bold text-amber-200">
                CD {result?.dc ?? request.dc}
              </span>
            )}
            {canClose && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (result) onDismiss();
                  else onCancel?.();
                }}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
                title="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Physics dice tray */}
        <div className="relative my-4 overflow-hidden rounded-2xl border border-amber-500/25 shadow-inner">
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

        {/* Footer: controls while throwing, staged reveal once the result is in */}
        <div className="min-h-[9.5rem]">
          {phase === "ready" && (
            <div className="flex items-center justify-between gap-3 pt-1 text-left">
              <div className="text-xs text-stone-400">
                Arrastra y suelta los dados sobre el tapete
                {typeof request.modifierHint === "number" && request.modifierHint !== 0 && (
                  <span className="ml-1 font-mono text-amber-300/80">({formatMod(request.modifierHint)})</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setThrowTrigger((n) => n + 1)}
                className="brass-pill shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-amber-200 hover:brightness-115 cursor-pointer"
                title="Lanzamiento rápido (Espacio)"
              >
                Lanzar <span className="ml-1 font-mono text-[10px] text-amber-300/60">Espacio</span>
              </button>
            </div>
          )}

          {(phase === "thrown" || phase === "grabbed") && (
            <div className="pt-3 text-xs text-stone-500">Rodando…</div>
          )}

          {phase === "settled" && !result && (
            <div className="flex flex-col items-center gap-2 pt-3">
              <div className="roll-number-pop font-display text-6xl font-black leading-none text-amber-100/90 tabular-nums">
                {rawLanded && rawLanded.length === 1 ? rawLanded[0] : rawLanded?.join(" · ")}
              </div>
              <div className="text-[11px] text-stone-500">Calculando…</div>
            </div>
          )}

          {result && <RollReveal result={result} sides={request.sides} />}
        </div>
      </div>
    </div>
  );
}
