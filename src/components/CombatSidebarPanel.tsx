"use client";

import React, { useMemo } from "react";
import {
  AlertTriangle,
  Crosshair,
  EyeOff,
  Flame,
  Footprints,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { getClassTacticalAbilities } from "@/lib/combat";
import { Character, CombatState, CombatZone } from "@/types/game";

interface CombatSidebarPanelProps {
  combat: CombatState;
  character: Character;
  selectedTargetId: string | null;
  onSelectTarget: (id: string) => void;
  disabled: boolean;
  onQuickAction: (action: string) => void;
  onMoveZone: (zone: CombatZone) => void;
  onToggleCover: () => void;
  onStance: (stance: "dodge" | "disengage" | "hide") => void;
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

export function CombatSidebarPanel({
  combat,
  character,
  selectedTargetId,
  onSelectTarget,
  disabled,
  onQuickAction,
  onMoveZone,
  onToggleCover,
  onStance,
  onEndCombatManual,
}: CombatSidebarPanelProps) {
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

  const playerUnit = combat.combatants.find((c) => c.kind === "player");
  const equippedWeapon = character.inventory.find(
    (i) => i.type === "weapon" && i.equipped
  );
  const weaponName = equippedWeapon?.name || "mi arma";
  const hasMeleeThreat = livingEnemies.some((e) => e.zone === "melee" && !e.surprised);
  const leavingMeleeRisky =
    playerUnit?.zone === "melee" && hasMeleeThreat && !playerUnit.disengaged;
  const anyShakenEnemy = livingEnemies.some(
    (e) => e.morale === "shaken" || e.morale === "broken"
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Scrollable Vertical 3-Zone Tactical Battlefield */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-display text-xs font-bold uppercase tracking-wider text-rose-300">
            Campo de Batalla (3 Zonas)
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={onEndCombatManual}
            title="Cerrar combate manualmente"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-stone-500 hover:bg-rose-500/15 hover:text-rose-300 cursor-pointer"
          >
            <X className="h-3 w-3" /> Cerrar
          </button>
        </div>

        {ZONES.map((z) => {
          const units = combat.combatants.filter((c) => c.zone === z.key);
          const terrain = (combat.terrainFeatures || []).filter(
            (t) => t.zone === z.key
          );
          const playerHere = playerUnit?.zone === z.key;
          const triggersOa = !playerHere && z.key !== "melee" && leavingMeleeRisky;

          return (
            <div key={z.key} className={`rounded-xl border p-2.5 ${z.accent}`}>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className={`text-[11px] font-bold uppercase tracking-wider ${z.badge}`}>
                  {z.label}
                </span>
                {!playerHere && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onMoveZone(z.key)}
                    title={
                      triggersOa
                        ? "¡Cuidado! Salir de cuerpo a cuerpo sin Destrabarte provoca Ataque de Oportunidad"
                        : `Mover a ${z.label}`
                    }
                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium disabled:opacity-40 cursor-pointer ${
                      triggersOa
                        ? "border-rose-400/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                        : "border-stone-700 bg-[#100d16] text-stone-300 hover:border-amber-400/50 hover:text-amber-200"
                    }`}
                  >
                    {triggersOa ? (
                      <AlertTriangle className="h-2.5 w-2.5 text-rose-300" />
                    ) : (
                      <Footprints className="h-2.5 w-2.5" />
                    )}
                    {triggersOa ? "Mover (¡Atq. Oport.!)" : "Mover"}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {units.length === 0 ? (
                  <div className="rounded border border-dashed border-stone-800/80 py-1.5 text-center text-[10px] text-stone-500">
                    Despejado
                  </div>
                ) : (
                  units.map((u) => {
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
                          onClick={() => onSelectTarget(u.id)}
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
                              <span className={dead ? "line-through" : ""}>{u.name}</span>
                            </span>
                            <div className="flex items-center gap-1">
                              {!dead && u.surprised && (
                                <span className="rounded bg-purple-500/30 px-1 text-[9px] font-bold text-purple-200">
                                  <Zap className="inline h-2.5 w-2.5" /> Sorpr.
                                </span>
                              )}
                              {!dead && u.morale && u.morale !== "steady" && (
                                <span className="rounded bg-amber-500/20 px-1 text-[9px] font-semibold text-amber-200">
                                  {u.morale === "broken" ? "Quebrado" : "Vacila"}
                                </span>
                              )}
                            </div>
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
                            {u.currentHp}/{u.maxHp} · CA {u.ac}
                            {u.cover ? "+2" : ""}
                          </span>
                        </div>
                        {u.kind === "player" && (u.dodging || u.disengaged || u.hidden || u.cover) && (
                          <div className="mt-1 flex flex-wrap gap-1 text-[9px]">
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
                            {u.cover && (
                              <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-semibold text-amber-200">
                                🧱 Cobertura +2 CA
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {terrain.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1 border-t border-stone-800/70 pt-1.5">
                  {terrain.map((t) => (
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

        {/* 5e Tactical Actions & Stances */}
        <div className="space-y-2 border-t border-amber-500/15 pt-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
            Acciones Tácticas 5e
          </div>

          {activeTarget && (
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onQuickAction(`Ataco a ${activeTarget.name} con ${weaponName}.`)
              }
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-500/20 px-3 py-2 text-xs font-bold text-rose-100 hover:bg-rose-500/30 disabled:opacity-40 cursor-pointer"
            >
              <Swords className="h-3.5 w-3.5" /> Atacar a {activeTarget.name} ({weaponName})
            </button>
          )}

          {/* Class Abilities */}
          <div className="grid grid-cols-1 gap-1.5">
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
                className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-left text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  {mv.label}
                </span>
                <span className="rounded bg-black/35 px-1.5 py-0.5 text-[9px] uppercase text-amber-300/80">
                  {mv.cost === "bonus" ? "Bonus" : mv.cost === "reaction" ? "Reac" : "Acc"}
                </span>
              </button>
            ))}
          </div>

          {/* Real Mechanical 5e Stances (Zero AI latency!) */}
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onStance("dodge")}
              title="Acción: ataques enemigos contra ti tienen Desventaja hasta tu próximo turno"
              className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                playerUnit?.dodging
                  ? "border-sky-400 bg-sky-500/25 text-sky-100"
                  : "border-stone-700 bg-[#16191d] text-stone-200 hover:border-sky-400/50"
              }`}
            >
              <Shield className="h-3 w-3 text-sky-300" /> Esquivar
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onStance("disengage")}
              title="Acción: evita Ataques de Oportunidad al moverte"
              className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                playerUnit?.disengaged
                  ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                  : "border-stone-700 bg-[#16191d] text-stone-200 hover:border-emerald-400/50"
              }`}
            >
              <Wind className="h-3 w-3 text-emerald-300" /> Destrabarse
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onStance("hide")}
              title="Acción Bonus: ganas Oculto (Ventaja automática en tu próximo ataque)"
              className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                playerUnit?.hidden
                  ? "border-purple-400 bg-purple-500/25 text-purple-100"
                  : "border-stone-700 bg-[#16191d] text-stone-200 hover:border-purple-400/50"
              }`}
            >
              <EyeOff className="h-3 w-3 text-purple-300" /> Ocultarse
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={onToggleCover}
              title="Alternar Cobertura media (+2 CA)"
              className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                playerUnit?.cover
                  ? "border-amber-400 bg-amber-500/25 text-amber-100"
                  : "border-stone-700 bg-[#16191d] text-stone-200 hover:border-amber-400/50"
              }`}
            >
              <Shield className="h-3 w-3 text-amber-300" /> Cobertura
            </button>
          </div>

          {anyShakenEnemy && (
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onQuickAction(
                  `Aprovecho que ${activeTarget?.name || "los enemigos"} están vacilando y les exijo que tiren las armas y se rindan.`
                )
              }
              className="w-full rounded-lg border border-purple-400/50 bg-purple-500/20 px-3 py-1.5 text-xs font-semibold text-purple-100 hover:bg-purple-500/30 disabled:opacity-40 cursor-pointer"
            >
              🏳️ Exigir rendición
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
