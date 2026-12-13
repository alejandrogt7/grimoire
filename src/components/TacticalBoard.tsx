"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Flame,
  Footprints,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Wind,
  X,
} from "lucide-react";
import {
  FRESH_ACTION_ECONOMY,
  getClassTacticalAbilities,
} from "@/lib/combat";
import {
  ActionEconomy,
  Character,
  CombatState,
  CombatZone,
} from "@/types/game";

interface TacticalBoardProps {
  combat: CombatState;
  character: Character;
  disabled: boolean;
  onQuickAction: (action: string) => void;
  onMoveZone: (zone: CombatZone) => void;
  onToggleCover: () => void;
  onTogglePip: (pip: keyof ActionEconomy) => void;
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
    accent: "border-amber-500/30 bg-amber-950/15",
    badge: "text-amber-300",
  },
  {
    key: "far",
    label: "Lejano",
    accent: "border-sky-500/30 bg-sky-950/15",
    badge: "text-sky-300",
  },
];

export function TacticalBoard({
  combat,
  character,
  disabled,
  onQuickAction,
  onMoveZone,
  onToggleCover,
  onTogglePip,
  onEndCombatManual,
}: TacticalBoardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);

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

  const classMoves = useMemo(
    () => getClassTacticalAbilities(character),
    [character]
  );

  if (!combat.active) return null;

  const playerUnit = combat.combatants.find((c) => c.kind === "player");
  const econ = combat.actionEconomy || FRESH_ACTION_ECONOMY;
  const equippedWeapon = character.inventory.find(
    (i) => i.type === "weapon" && i.equipped
  );
  const weaponName = equippedWeapon?.name || "mi arma";
  const anyShakenEnemy = livingEnemies.some(
    (e) => e.morale === "shaken" || e.morale === "broken"
  );

  const pips: Array<{ key: keyof ActionEconomy; label: string; color: string }> = [
    { key: "actionUsed", label: "Acción", color: "emerald" },
    { key: "bonusActionUsed", label: "Bonus", color: "amber" },
    { key: "movementUsed", label: "Mov.", color: "sky" },
    { key: "reactionUsed", label: "Reac.", color: "purple" },
  ];

  return (
    <section className="shrink-0 border-b border-rose-500/35 bg-gradient-to-b from-[#231018] via-[#19101a] to-[#130e17] px-4 py-3">
      {/* Header: Round, Initiative Strip, Action Economy */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/50 bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-rose-200">
            <Swords className="h-3.5 w-3.5" /> Ronda {combat.round}
          </span>

          {/* Initiative Order Chips */}
          <div className="hidden flex-wrap items-center gap-1 text-[10px] md:flex">
            {combat.combatants.map((c) => (
              <span
                key={c.id}
                className={`rounded border px-1.5 py-0.5 font-mono ${
                  c.currentHp <= 0
                    ? "border-stone-800 bg-stone-900/50 text-stone-500 line-through"
                    : c.kind === "player"
                      ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
                      : c.kind === "companion"
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                        : "border-rose-500/40 bg-rose-500/15 text-rose-200"
                }`}
              >
                {c.name} ({c.initiative})
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* 5e Action Economy Pips */}
          <div className="flex items-center gap-1 rounded-lg border border-stone-800 bg-[#0f1114] px-1.5 py-1">
            {pips.map((p) => {
              const used = econ[p.key];
              return (
                <button
                  key={p.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => onTogglePip(p.key)}
                  title={`${p.label}: ${used ? "Gastada" : "Disponible"} (clic para alternar)`}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition cursor-pointer ${
                    used
                      ? "bg-stone-800/80 text-stone-500 line-through"
                      : "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="rounded-lg border border-stone-800 p-1 text-stone-400 hover:text-stone-100 cursor-pointer"
            title={collapsed ? "Expandir tablero" : "Contraer tablero"}
          >
            {collapsed ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronUp className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={onEndCombatManual}
            title="Finalizar combate manualmente"
            className="rounded-lg border border-stone-800 p-1 text-stone-500 hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* 3-Zone Visual Arena */}
          <div className="mt-3 grid gap-2 md:grid-cols-3">
            {ZONES.map((z) => {
              const unitsInZone = combat.combatants.filter((c) => c.zone === z.key);
              const terrainInZone = (combat.terrainFeatures || []).filter(
                (t) => t.zone === z.key
              );
              const playerHere = playerUnit?.zone === z.key;

              return (
                <div
                  key={z.key}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 ${z.accent}`}
                >
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider ${z.badge}`}
                      >
                        {z.label}
                      </span>
                      {!playerHere && (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onMoveZone(z.key)}
                          className="inline-flex items-center gap-1 rounded border border-stone-700 bg-[#100d15] px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-400/50 hover:text-amber-200 disabled:opacity-40 cursor-pointer"
                        >
                          <Footprints className="h-3 w-3" /> Mover
                        </button>
                      )}
                    </div>

                    {/* Unit Tokens */}
                    <div className="space-y-1.5">
                      {unitsInZone.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-stone-800/80 py-2 text-center text-[10px] text-stone-500">
                          Zona despejada
                        </div>
                      ) : (
                        unitsInZone.map((u) => {
                          const dead = u.currentHp <= 0;
                          const pct = Math.max(
                            0,
                            Math.round((u.currentHp / Math.max(1, u.maxHp)) * 100)
                          );
                          const isTargeted = activeTarget?.id === u.id;

                          if (u.kind === "enemy") {
                            return (
                              <button
                                key={u.id}
                                type="button"
                                disabled={dead}
                                onClick={() => setSelectedTargetId(u.id)}
                                className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition cursor-pointer ${
                                  dead
                                    ? "border-stone-800 bg-stone-900/40 opacity-45"
                                    : isTargeted
                                      ? "border-rose-400 bg-rose-500/20 ring-1 ring-rose-400/50"
                                      : "border-rose-500/30 bg-[#140d14] hover:border-rose-400/60"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 text-xs">
                                  <span className="flex items-center gap-1 font-bold text-stone-100">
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
                                  {!dead && u.morale && u.morale !== "steady" && (
                                    <span className="rounded bg-purple-500/25 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-purple-200">
                                      {u.morale === "broken" ? "Quebrado" : "Vacilante"}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-800">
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
                              </button>
                            );
                          }

                          return (
                            <div
                              key={u.id}
                              className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                                u.kind === "player"
                                  ? "border-amber-400/50 bg-amber-500/15"
                                  : "border-emerald-400/40 bg-emerald-500/10"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="font-bold text-amber-100">
                                  {u.name}
                                  {u.kind === "player" && (
                                    <span className="ml-1 text-[10px] font-normal text-amber-300">
                                      (Tú)
                                    </span>
                                  )}
                                </span>
                                <span className="font-mono text-[10px] text-stone-200">
                                  {u.currentHp}/{u.maxHp} PG · CA {u.ac}
                                  {u.cover ? "+2" : ""}
                                </span>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Interactive Terrain Features */}
                  {terrainInZone.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1 border-t border-stone-800/70 pt-1.5">
                      {terrainInZone.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          disabled={disabled}
                          title={t.effect}
                          onClick={() =>
                            onQuickAction(
                              activeTarget
                                ? `Aprovecho el entorno (${t.name}: ${t.effect}) contra ${activeTarget.name}`
                                : `Aprovecho el entorno (${t.name}: ${t.effect})`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded border border-amber-500/25 bg-[#120f18] px-1.5 py-0.5 text-[10px] text-amber-200/90 hover:border-amber-400 hover:bg-amber-500/15 disabled:opacity-40 cursor-pointer"
                        >
                          <Flame className="h-2.5 w-2.5 text-amber-400" />
                          {t.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Tactical Action Deck */}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {activeTarget && (
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onQuickAction(`Ataco a ${activeTarget.name} con ${weaponName}.`)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-xs font-bold text-rose-100 hover:bg-rose-500/30 disabled:opacity-40 cursor-pointer"
              >
                <Swords className="h-3.5 w-3.5" /> Atacar a {activeTarget.name} ({weaponName})
              </button>
            )}

            {classMoves.map((mv) => (
              <button
                key={mv.id}
                type="button"
                disabled={disabled}
                title={mv.hint}
                onClick={() =>
                  onQuickAction(
                    mv.promptTemplate(
                      activeTarget?.name || "el enemigo más cercano",
                      weaponName
                    )
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3 w-3 text-amber-300" />
                {mv.label}
                <span className="rounded bg-black/30 px-1 text-[9px] uppercase text-amber-300/80">
                  {mv.cost === "bonus" ? "Bonus" : mv.cost === "reaction" ? "Reac" : "Acc"}
                </span>
              </button>
            ))}

            <button
              type="button"
              disabled={disabled}
              onClick={onToggleCover}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                playerUnit?.cover
                  ? "border-emerald-400/50 bg-emerald-500/20 font-semibold text-emerald-200"
                  : "border-stone-700 bg-stone-800/80 text-stone-200 hover:border-amber-400/40"
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              {playerUnit?.cover ? "En Cobertura (+2 CA)" : "Tomar Cobertura"}
            </button>

            {anyShakenEnemy && (
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onQuickAction(
                    `Aprovecho que ${activeTarget?.name || "los enemigos"} están vacilando y les exijo que tiren las armas y se rindan.`
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-purple-400/50 bg-purple-500/20 px-2.5 py-1 text-xs font-semibold text-purple-100 hover:bg-purple-500/30 disabled:opacity-40 cursor-pointer"
              >
                Exigir rendición
              </button>
            )}

            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onQuickAction("Intento destrabarme y escapar del combate.")
              }
              className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-800/80 px-2.5 py-1 text-xs text-stone-300 hover:border-amber-400/40 disabled:opacity-40 cursor-pointer"
            >
              <Wind className="h-3.5 w-3.5" /> Retirada
            </button>
          </div>
        </>
      )}
    </section>
  );
}
