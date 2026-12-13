"use client";

import React, { useState } from "react";
import { EyeOff, Flag, Flame, Shield, Zap } from "lucide-react";
import { tileDistanceFt } from "@/lib/battlemap";
import { Combatant, CombatState } from "@/types/game";
import { EnemyHoverCard } from "./EnemyStatCard";

interface InitiativeRibbonProps {
  combat: CombatState;
}

/**
 * Turn order as a row of portrait coins: the one acting is larger with a bronze ring, foes are red,
 * allies green, the fallen fade. A thin bar under each coin is its life. Hover a foe for its sheet.
 */
export function InitiativeRibbon({ combat }: InitiativeRibbonProps) {
  const [examined, setExamined] = useState<{ unit: Combatant; anchor: DOMRect } | null>(null);
  if (!combat.active) return null;
  const player = combat.combatants.find((c) => c.kind === "player");
  const distanceTo = (u: Combatant) =>
    player && typeof player.x === "number" && typeof u.x === "number" && typeof player.y === "number" && typeof u.y === "number"
      ? tileDistanceFt({ x: player.x, y: player.y }, { x: u.x, y: u.y })
      : null;

  const n = Math.max(1, combat.combatants.length);
  const activeIdx = ((combat.turnIndex % n) + n) % n;
  const activeUnit = combat.combatants[activeIdx];

  return (
    <div className="flex items-center gap-1.5">
      <span className="label mr-2.5 whitespace-nowrap">Ronda {combat.round}</span>
      {combat.combatants.map((unit, idx) => {
        // The fallen leave the order (their tokens stay on the board)
        if (unit.currentHp <= 0 && idx !== activeIdx) return null;
        const now = idx === activeIdx;
        const dead = unit.currentHp <= 0;
        const out = dead || unit.surrendered;
        const pct = Math.max(0, Math.round((unit.currentHp / Math.max(1, unit.maxHp)) * 100));
        const tone =
          unit.kind === "player"
            ? { color: "#e2c48f", border: "rgba(200,163,107,.5)", bg: "radial-gradient(circle at 35% 28%,#3a3224,#15130f 72%)", bar: "#c4463b" }
            : unit.kind === "companion"
              ? { color: "#b9d1aa", border: "rgba(134,176,111,.4)", bg: "radial-gradient(circle at 35% 30%,#2a2e34,#14171a 70%)", bar: "#86b06f" }
              : { color: "#d9a197", border: "rgba(196,70,59,.45)", bg: "radial-gradient(circle at 35% 30%,#3a2220,#171212 70%)", bar: "#c4463b" };
        const size = now ? 46 : 36;
        const marks = [
          unit.surprised && <Zap key="s" className="h-2.5 w-2.5 text-[#9c84cf]" />,
          unit.dodging && <Shield key="d" className="h-2.5 w-2.5 text-[var(--arcane)]" />,
          unit.raging && <Flame key="r" className="h-2.5 w-2.5 text-[#d39448]" />,
          unit.hidden && <EyeOff key="h" className="h-2.5 w-2.5 text-stone-300" />,
          unit.surrendered && <Flag key="f" className="h-2.5 w-2.5 text-stone-300" />,
        ].filter(Boolean);
        return (
          <div
            key={unit.id}
            onPointerEnter={(e) => unit.kind !== "player" && setExamined({ unit, anchor: e.currentTarget.getBoundingClientRect() })}
            onPointerLeave={() => setExamined((x) => (x?.unit.id === unit.id ? null : x))}
            title={`${unit.name} · iniciativa ${unit.initiative}${unit.surrendered ? " · se ha rendido" : dead ? " · caído" : ` · ${unit.currentHp}/${unit.maxHp} PG`}`}
            className={`relative flex flex-col items-center ${unit.kind !== "player" ? "cursor-help" : ""} ${out ? "opacity-30" : ""}`}
            style={{ width: size }}
          >
            <div
              className="grid place-items-center rounded-full font-display transition-all"
              style={{
                width: size,
                height: size,
                fontSize: Math.round(size * 0.38),
                color: tone.color,
                background: tone.bg,
                border: `1px solid ${now ? "var(--gold)" : tone.border}`,
                boxShadow: now ? "0 0 0 3px var(--ink-0), 0 0 0 4px var(--gold-dim)" : undefined,
              }}
            >
              {unit.name.trim().charAt(0).toUpperCase()}
            </div>
            {marks.length > 0 && (
              <span className="absolute -right-1 -top-1 flex gap-0.5 rounded-full bg-[var(--ink-0)] px-0.5 py-px">{marks}</span>
            )}
            {!dead && (
              <span className="mt-1 h-[2px] w-[70%] bg-white/[0.08]">
                <span className="block h-full" style={{ width: `${pct}%`, background: tone.bar }} />
              </span>
            )}
          </div>
        );
      })}
      <span className="ml-3 whitespace-nowrap text-[12px] text-stone-400">
        {activeUnit?.kind === "player" ? <b className="font-medium text-[var(--gold-2)]">Tu turno</b> : `Turno de ${activeUnit?.name || "…"}`}
      </span>

      {examined && (
        <EnemyHoverCard
          anchor={examined.anchor}
          unit={combat.combatants.find((c) => c.id === examined.unit.id) ?? examined.unit}
          distanceFt={distanceTo(examined.unit)}
        />
      )}
    </div>
  );
}
