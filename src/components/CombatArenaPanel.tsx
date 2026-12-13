"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  Crosshair,
  Flame,
  Footprints,
  RefreshCw,
  Shield,
  Skull,
  X,
  Zap,
} from "lucide-react";
import { isRangedWeapon, normalizeEconomy } from "@/lib/combatEngine";
import { Character, CombatState, CombatZone } from "@/types/game";

interface CombatArenaPanelProps {
  combat: CombatState;
  character: Character;
  selectedTargetId: string | null;
  onSelectTarget: (id: string) => void;
  disabled: boolean;
  onMoveZone: (zone: CombatZone) => void;
  onTerrainStunt: (actionText: string) => void;
  onSyncCombatants: () => void;
  onEndCombatManual: () => void;
}

const ZONES: Array<{
  key: CombatZone;
  label: string;
  accent: string;
  badge: string;
}> = [
  {
    key: "melee",
    label: "Cuerpo a cuerpo",
    accent: "border-rose-500/30 bg-rose-950/15",
    badge: "text-rose-300",
  },
  {
    key: "near",
    label: "Cercano",
    accent: "border-amber-400/25 bg-amber-950/10",
    badge: "text-[#e2c48f]",
  },
  {
    key: "far",
    label: "Lejano",
    accent: "border-sky-400/25 bg-sky-950/10",
    badge: "text-sky-300",
  },
];

export function CombatArenaPanel({
  combat,
  character,
  selectedTargetId,
  onSelectTarget,
  disabled,
  onMoveZone,
  onTerrainStunt,
  onSyncCombatants,
  onEndCombatManual,
}: CombatArenaPanelProps) {
  const livingEnemies = useMemo(
    () => combat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered),
    [combat.combatants]
  );

  const activeTarget = useMemo(() => {
    if (selectedTargetId) {
      const found = livingEnemies.find((e) => e.id === selectedTargetId);
      if (found) return found;
    }
    return livingEnemies[0] || null;
  }, [livingEnemies, selectedTargetId]);

  const playerUnit = combat.combatants.find((c) => c.kind === "player");
  const econ = normalizeEconomy(combat.actionEconomy);
  const weapon = character.inventory.find((i) => i.type === "weapon" && i.equipped);
  const ranged = isRangedWeapon(weapon);

  const hasMeleeThreat = livingEnemies.some((e) => e.zone === "melee" && !e.surprised);
  const leavingMeleeRisky =
    playerUnit?.zone === "melee" && hasMeleeThreat && !playerUnit.disengaged;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-amber-400/20 px-4 py-3">
        <div>
          <h2 className="font-display text-xs font-bold uppercase tracking-widest text-[#ead3a6]">
            Campo de Batalla
          </h2>
          <p className="text-[10px] text-stone-400">
            Haz clic en un enemigo para fijar objetivo · Mov: {econ.movementRemaining}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={onSyncCombatants}
            title="Sincronizar enemigos y aliados desde la escena"
            className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-1.5 text-[#ead3a6] hover:border-amber-400/60 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onEndCombatManual}
            title="Finalizar combate manualmente"
            className="rounded-lg border border-white/10 p-1.5 text-stone-400 hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 3 Spatial Zones */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {livingEnemies.length === 0 && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-950/35 p-3 text-xs">
            <div className="font-bold text-[#ead3a6]">
              Faltan combatientes en la arena
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-300">
              No hay enemigos registrados en el tablero táctico. Sincroniza la escena para detectar automáticamente enemigos y aliados (como compañeros PNJ) o cierra el combate.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={onSyncCombatants}
                className="brass-button inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Sincronizar enemigos y aliados
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={onEndCombatManual}
                className="rounded-xl border border-white/15 bg-black/40 px-2.5 py-1.5 text-[11px] font-semibold text-stone-300 hover:border-rose-400/50 hover:text-rose-200 disabled:opacity-40 cursor-pointer"
              >
                Cerrar combate
              </button>
            </div>
          </div>
        )}
        {ZONES.map((z) => {
          const units = combat.combatants.filter((c) => c.zone === z.key);
          const terrain = (combat.terrainFeatures || []).filter(
            (t) => t.zone === z.key
          );
          const playerHere = playerUnit?.zone === z.key;
          const canMoveHere = !playerHere && econ.movementRemaining > 0 && !disabled;
          const triggersOa = !playerHere && z.key !== "melee" && leavingMeleeRisky;

          return (
            <div key={z.key} className={`rounded-2xl border p-3 ${z.accent}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className={`font-display text-[11px] font-bold uppercase tracking-wider ${z.badge}`}>
                  {z.label}
                </span>
                {!playerHere && (
                  <button
                    type="button"
                    disabled={!canMoveHere}
                    onClick={() => onMoveZone(z.key)}
                    title={
                      econ.movementRemaining <= 0
                        ? "Sin Movimiento restante (usa Correr para ganar +1)"
                        : triggersOa
                          ? "¡Salir de Cuerpo a cuerpo sin Destrabarte provoca Ataque de Oportunidad!"
                          : `Desplazarte a ${z.label} (cuesta 1 Mov)`
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition disabled:opacity-35 cursor-pointer ${
                      triggersOa
                        ? "border-rose-400/55 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                        : "border-amber-500/30 bg-black/40 text-amber-200 hover:border-amber-400"
                    }`}
                  >
                    {triggersOa ? (
                      <AlertTriangle className="h-3 w-3 text-rose-300" />
                    ) : (
                      <Footprints className="h-3 w-3" />
                    )}
                    {triggersOa ? "Mover (¡Atq. Oport.!)" : "Mover"}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {units.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/10 py-2 text-center text-[10px] text-stone-500">
                    Zona despejada
                  </div>
                ) : (
                  units.map((u) => {
                    const dead = u.currentHp <= 0;
                    const pct = Math.max(
                      0,
                      Math.round((u.currentHp / Math.max(1, u.maxHp)) * 100)
                    );
                    const isTargeted = activeTarget?.id === u.id;
                    const inWeaponRange =
                      ranged || playerUnit?.zone === u.zone;

                    if (u.kind === "enemy") {
                      return (
                        <button
                          key={u.id}
                          type="button"
                          disabled={dead}
                          onClick={() => onSelectTarget(u.id)}
                          className={`w-full rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                            dead
                              ? "border-stone-800 bg-black/30 opacity-45"
                              : isTargeted
                                ? "border-rose-400 bg-rose-500/20 ring-1 ring-rose-400/50"
                                : "border-rose-500/25 bg-black/40 hover:border-rose-400/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-xs">
                            <span className="flex items-center gap-1.5 font-bold text-stone-100">
                              {dead ? (
                                <Skull className="h-3.5 w-3.5 text-stone-500" />
                              ) : (
                                <Crosshair
                                  className={`h-3.5 w-3.5 ${
                                    isTargeted ? "text-rose-300" : "text-rose-500/60"
                                  }`}
                                />
                              )}
                              <span className={dead ? "line-through" : ""}>
                                {u.name}
                              </span>
                            </span>
                            <div className="flex items-center gap-1">
                              {!dead && (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                    inWeaponRange
                                      ? "bg-emerald-500/20 text-emerald-300"
                                      : "bg-amber-500/15 text-amber-300"
                                  }`}
                                >
                                  {inWeaponRange ? "En alcance" : "A distancia"}
                                </span>
                              )}
                              {!dead && u.surprised && (
                                <span className="rounded bg-purple-500/30 px-1 text-[9px] font-bold text-purple-200">
                                  <Zap className="inline h-2.5 w-2.5" />
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="mt-1.5 flex items-center gap-2 text-[10px]">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/60">
                              <div
                                className="h-full bg-rose-500 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono text-stone-300">
                              {u.currentHp}/{u.maxHp}
                            </span>
                            <span className="flex items-center gap-0.5 text-stone-400">
                              <Shield className="h-2.5 w-2.5" />
                              {u.ac}
                            </span>
                          </div>

                          {!dead && u.morale && u.morale !== "steady" && (
                            <div className="mt-1 text-[9px] font-semibold uppercase text-amber-300/90">
                              Moral: {u.morale === "broken" ? "Quebrada (puede huir/rendirse)" : "Vacilante"}
                            </div>
                          )}
                        </button>
                      );
                    }

                    return (
                      <div
                        key={u.id}
                        className={`rounded-xl border px-3 py-2 text-xs ${
                          u.kind === "player"
                            ? "border-[#e2c48f]/55 bg-amber-500/15"
                            : "border-emerald-400/40 bg-emerald-500/10"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-[#ead3a6]">
                            {u.name}
                            {u.kind === "player" && (
                              <span className="ml-1 text-[10px] font-normal text-amber-200/80">
                                (Tú)
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[10px] text-stone-200">
                            {u.currentHp}/{u.maxHp} · CA {u.ac}
                            {u.cover ? "+2" : ""}
                          </span>
                        </div>
                        {u.kind === "player" &&
                          (u.dodging || u.disengaged || u.hidden || u.cover || u.raging) && (
                            <div className="mt-1.5 flex flex-wrap gap-1 text-[9px]">
                              {u.dodging && (
                                <span className="rounded bg-sky-500/25 px-1.5 py-0.5 font-semibold text-sky-200">
                                  🛡️ Esquivando
                                </span>
                              )}
                              {u.disengaged && (
                                <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-semibold text-emerald-200">
                                  💨 Destrabado
                                </span>
                              )}
                              {u.hidden && (
                                <span className="rounded bg-purple-500/25 px-1.5 py-0.5 font-semibold text-purple-200">
                                  👁️ Oculto (Ventaja)
                                </span>
                              )}
                              {u.raging && (
                                <span className="rounded bg-orange-500/25 px-1.5 py-0.5 font-semibold text-orange-200">
                                  🔥 Furia
                                </span>
                              )}
                              {u.cover && (
                                <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-200">
                                  🧱 Cobertura +2
                                </span>
                              )}
                            </div>
                          )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Interactive Terrain Stunts (uses Action!) */}
              {terrain.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1 border-t border-white/10 pt-2">
                  {terrain.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={disabled || econ.actionUsed}
                      title={
                        econ.actionUsed
                          ? "Ya gastaste tu Acción este turno"
                          : `Maniobra creativa (Acción): ${t.effect}`
                      }
                      onClick={() =>
                        onTerrainStunt(
                          activeTarget
                            ? `Aprovecho el entorno (${t.name}: ${t.effect}) contra ${activeTarget.name}`
                            : `Aprovecho el entorno (${t.name}: ${t.effect})`
                        )
                      }
                      className="brass-pill inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] text-amber-200 hover:brightness-115 disabled:opacity-35 cursor-pointer"
                    >
                      <Flame className="h-2.5 w-2.5 text-[#e2c48f]" />
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
