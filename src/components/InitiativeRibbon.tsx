"use client";

import React, { useState } from "react";
import { Flame, Shield, Skull, Swords, Zap } from "lucide-react";
import { tileDistanceFt } from "@/lib/battlemap";
import { Combatant, CombatState } from "@/types/game";
import { EnemyHoverCard } from "./EnemyStatCard";

interface InitiativeRibbonProps {
  combat: CombatState;
}

export function InitiativeRibbon({ combat }: InitiativeRibbonProps) {
  const [examined, setExamined] = useState<{ unit: Combatant; anchor: DOMRect } | null>(null);
  if (!combat.active) return null;
  const player = combat.combatants.find((c) => c.kind === "player");
  const distanceTo = (u: Combatant) =>
    player && typeof player.x === "number" && typeof u.x === "number" && typeof player.y === "number" && typeof u.y === "number"
      ? tileDistanceFt({ x: player.x, y: player.y }, { x: u.x, y: u.y })
      : null;

  const activeIdx =
    ((combat.turnIndex % Math.max(1, combat.combatants.length)) +
      Math.max(1, combat.combatants.length)) %
    Math.max(1, combat.combatants.length);
  const activeUnit = combat.combatants[activeIdx];

  return (
    <div className="liquid-glass z-10 shrink-0 border-x-0 border-t-0 px-4 py-2">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
        {/* Round Badge + Ordered Initiative Cards */}
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-0.5">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-950/50 px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-rose-200">
            <Swords className="h-3.5 w-3.5" /> Ronda {combat.round}
          </span>

          <div className="flex items-center gap-1.5">
            {combat.combatants.map((unit, idx) => {
              const isCurrent = idx === activeIdx;
              const dead = unit.currentHp <= 0;
              const hpPct = Math.max(
                0,
                Math.round((unit.currentHp / Math.max(1, unit.maxHp)) * 100)
              );

              const cardStyle = dead
                ? "border-stone-800 bg-black/40 text-stone-500 opacity-45"
                : isCurrent
                  ? unit.kind === "player"
                    ? "border-[#f4d48c] bg-amber-500/20 text-amber-50 shadow-[0_0_16px_rgba(230,190,114,0.3)]"
                    : unit.kind === "companion"
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                      : "border-rose-400 bg-rose-500/25 text-rose-100"
                  : unit.kind === "player"
                    ? "border-amber-500/30 bg-black/35 text-amber-200/90"
                    : unit.kind === "companion"
                      ? "border-emerald-500/25 bg-black/35 text-emerald-200/85"
                      : "border-rose-500/25 bg-black/35 text-rose-200/85";

              return (
                <div
                  key={unit.id}
                  onPointerEnter={(e) => unit.kind !== "player" && setExamined({ unit, anchor: e.currentTarget.getBoundingClientRect() })}
                  onPointerLeave={() => setExamined((x) => (x?.unit.id === unit.id ? null : x))}
                  className={`flex shrink-0 flex-col rounded-xl border px-2.5 py-1 transition ${cardStyle} ${unit.kind !== "player" ? "cursor-help hover:brightness-125" : ""}`}
                >
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="rounded bg-black/50 px-1 py-0.5 font-mono text-[10px] font-bold">
                      {unit.initiative}
                    </span>
                    <span className={`font-semibold ${dead ? "line-through" : ""}`}>
                      {unit.name}
                    </span>
                    {dead && <Skull className="h-3 w-3 text-stone-500" />}
                    {!dead && unit.surrendered && (
                      <span title="Se ha rendido: fuera del combate" className="rounded bg-stone-200/20 px-1 text-[9px] font-bold text-stone-100">
                        🏳 Rendido
                      </span>
                    )}
                    {!dead && unit.surprised && (
                      <span
                        title="Sorprendido: pierde su primer turno"
                        className="rounded bg-purple-500/30 px-1 text-[9px] font-bold text-purple-200"
                      >
                        <Zap className="inline h-2.5 w-2.5" /> Sorpr.
                      </span>
                    )}
                    {!dead && unit.dodging && (
                      <span title="Esquivando">
                        <Shield className="h-3 w-3 text-sky-300" />
                      </span>
                    )}
                    {!dead && unit.raging && (
                      <span title="En Furia">
                        <Flame className="h-3 w-3 text-orange-400" />
                      </span>
                    )}
                    {!dead && unit.hidden && (
                      <span title="Oculto (Ventaja)" className="text-[10px]">
                        👁️
                      </span>
                    )}
                  </div>
                  {!dead && (
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-black/50">
                      <div
                        className={`h-full transition-all ${
                          unit.kind === "player"
                            ? "bg-[#e6be72]"
                            : unit.kind === "companion"
                              ? "bg-emerald-400"
                              : "bg-rose-500"
                        }`}
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {examined && (
          <EnemyHoverCard
            anchor={examined.anchor}
            unit={combat.combatants.find((c) => c.id === examined.unit.id) ?? examined.unit}
            distanceFt={distanceTo(examined.unit)}
          />
        )}

        {/* Turn Ownership Indicator */}
        <div className="hidden shrink-0 items-center sm:flex">
          <span
            className={`rounded-full border px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider ${
              activeUnit?.kind === "player"
                ? "border-[#f4d48c]/60 bg-amber-500/20 text-[#f4d48c]"
                : "border-rose-400/50 bg-rose-500/20 text-rose-200"
            }`}
          >
            {activeUnit?.kind === "player"
              ? "Tu Turno"
              : `Turno: ${activeUnit?.name || "..."}`}
          </span>
        </div>
      </div>
    </div>
  );
}
