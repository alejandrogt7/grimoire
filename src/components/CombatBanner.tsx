"use client";

import React from "react";
import { Crosshair, Shield, Skull, Swords } from "lucide-react";
import { Character, CombatState, CombatZone } from "@/types/game";

interface CombatBannerProps {
  combat: CombatState;
  character: Character;
  disabled: boolean;
  onQuickAction: (action: string) => void;
}

const ZONE_LABELS: Record<CombatZone, { label: string; color: string }> = {
  melee: {
    label: "Cuerpo a cuerpo",
    color: "border-rose-500/40 bg-rose-500/15 text-rose-200",
  },
  near: {
    label: "Cercano",
    color: "border-amber-500/40 bg-amber-500/15 text-amber-200",
  },
  far: {
    label: "Lejano",
    color: "border-sky-500/40 bg-sky-500/15 text-sky-200",
  },
};

export function CombatBanner({
  combat,
  character,
  disabled,
  onQuickAction,
}: CombatBannerProps) {
  if (!combat.active) return null;

  const equippedWeapon = character.inventory.find(
    (i) => i.type === "weapon" && i.equipped
  );
  const enemies = combat.combatants.filter((c) => c.kind === "enemy");
  const firstLivingEnemy = enemies.find((e) => e.currentHp > 0);

  return (
    <div className="border-b border-rose-500/35 bg-gradient-to-r from-[#241016] via-[#1c1018] to-[#1a1118] px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/50 bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-rose-200">
            <Swords className="h-3.5 w-3.5" /> Combate · Ronda {combat.round}
          </span>
          <span className="text-[11px] text-stone-400">
            Orden de iniciativa:{" "}
            {combat.combatants.map((c) => `${c.name} (${c.initiative})`).join(" → ")}
          </span>
        </div>
      </div>

      {/* Enemy Cards */}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {enemies.map((enemy) => {
          const dead = enemy.currentHp <= 0;
          const pct = Math.max(
            0,
            Math.round((enemy.currentHp / Math.max(1, enemy.maxHp)) * 100)
          );
          const z = ZONE_LABELS[enemy.zone] || ZONE_LABELS.near;
          return (
            <div
              key={enemy.id}
              className={`rounded-xl border px-3 py-2 ${
                dead
                  ? "border-stone-800 bg-stone-900/50 opacity-50"
                  : "border-rose-500/30 bg-[#140d13]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-stone-100">
                  {dead ? (
                    <Skull className="h-3.5 w-3.5 text-stone-500" />
                  ) : (
                    <Crosshair className="h-3.5 w-3.5 text-rose-400" />
                  )}
                  <span className={dead ? "line-through text-stone-400" : ""}>
                    {enemy.name}
                  </span>
                </span>
                <span className={`rounded border px-1.5 py-0.5 text-[10px] ${z.color}`}>
                  {z.label}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-800">
                  <div
                    className="h-full bg-rose-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="font-mono text-stone-300">
                  {enemy.currentHp}/{enemy.maxHp}
                </span>
                <span className="flex items-center gap-0.5 text-stone-400">
                  <Shield className="h-3 w-3" />
                  {enemy.ac}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Tactical Actions */}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {firstLivingEnemy && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onQuickAction(
                `Ataco a ${firstLivingEnemy.name} con ${equippedWeapon?.name || "mi arma"}`
              )
            }
            className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 disabled:opacity-50 cursor-pointer"
          >
            ⚔️ Atacar ({equippedWeapon?.name || "Arma"})
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickAction("Adopto postura defensiva (Esquivar) y busco cobertura")
          }
          className="rounded-lg border border-stone-700 bg-stone-800/80 px-2.5 py-1 text-xs text-stone-200 hover:border-amber-400/40 disabled:opacity-50 cursor-pointer"
        >
          🛡️ Esquivar
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickAction("Me reposiciono para ganar ventaja táctica en otra zona")
          }
          className="rounded-lg border border-stone-700 bg-stone-800/80 px-2.5 py-1 text-xs text-stone-200 hover:border-amber-400/40 disabled:opacity-50 cursor-pointer"
        >
          🏃 Cambiar zona
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onQuickAction("Intento destrabarme y escapar del combate")
          }
          className="rounded-lg border border-stone-700 bg-stone-800/80 px-2.5 py-1 text-xs text-stone-200 hover:border-amber-400/40 disabled:opacity-50 cursor-pointer"
        >
          💨 Retirada
        </button>
      </div>
    </div>
  );
}
