"use client";

import React, { useState } from "react";
import {
  Backpack,
  Coins,
  Dices,
  Flame,
  Heart,
  Moon,
  Shield,
  Sparkles,
  Sun,
  Swords,
} from "lucide-react";
import {
  abilityModifier,
  formatMod,
  getPassivePerception,
  getSaveBonus,
  getSkillBonus,
  proficiencyBonus,
  xpForNextLevel,
} from "@/lib/rules";
import { ABILITY_LABELS, CONDITIONS, SKILLS } from "@/lib/srd5e";
import { AbilityKey, Character, SkillKey } from "@/types/game";

interface CharacterSheetProps {
  character: Character;
  busy: boolean;
  onManualRoll: (payload: {
    kind: "skill" | "ability" | "saving_throw";
    label: string;
    ability?: AbilityKey;
    skill?: SkillKey;
  }) => void;
  onToggleEquip: (itemId: string) => void;
  onUseConsumable: (itemId: string) => void;
  onRest: (type: "short" | "long") => void;
  onInsertAction: (text: string) => void;
}

const ABILITY_KEYS: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

export function CharacterSheet({
  character,
  busy,
  onManualRoll,
  onToggleEquip,
  onUseConsumable,
  onRest,
  onInsertAction,
}: CharacterSheetProps) {
  const [tab, setTab] = useState<"stats" | "gear" | "spells">("stats");

  const hpPct = Math.max(
    0,
    Math.min(100, Math.round((character.currentHp / Math.max(1, character.maxHp)) * 100))
  );
  const nextXp = xpForNextLevel(character.level);
  const xpPct = Math.min(100, Math.round((character.xp / Math.max(1, nextXp)) * 100));
  const prof = proficiencyBonus(character.level);

  return (
    <aside className="flex h-full flex-col overflow-hidden border-r border-amber-500/15 bg-[#100e16]">
      {/* Character Header */}
      <div className="border-b border-amber-500/15 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-amber-200 leading-tight">
              {character.name}
            </h2>
            <p className="mt-0.5 text-xs text-stone-400">
              {character.race} · {character.className} Nv.{character.level}
            </p>
            <p className="text-[11px] text-stone-500">
              {character.alignment} · {character.background}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
            <Coins className="h-3.5 w-3.5" />
            <span>{character.gold}</span>
          </div>
        </div>

        {/* HP Bar */}
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1 font-medium text-rose-300">
              <Heart className="h-3.5 w-3.5 fill-rose-500/30 text-rose-400" />
              Puntos de Golpe
            </span>
            <span className="font-mono font-bold text-stone-100">
              {character.currentHp} / {character.maxHp}
              {character.tempHp > 0 && (
                <span className="ml-1 text-cyan-300">(+{character.tempHp})</span>
              )}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-800">
            <div
              className={`h-full transition-all duration-500 ${
                hpPct > 50
                  ? "bg-gradient-to-r from-emerald-600 to-emerald-400"
                  : hpPct > 25
                    ? "bg-gradient-to-r from-amber-600 to-amber-400"
                    : "bg-gradient-to-r from-rose-700 to-rose-500"
              }`}
              style={{ width: `${hpPct}%` }}
            />
          </div>
        </div>

        {/* Core Vitals Row */}
        <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded-lg border border-stone-800 bg-[#171420] py-1.5">
            <div className="flex items-center justify-center gap-0.5 text-[10px] uppercase text-stone-400">
              <Shield className="h-3 w-3 text-amber-400" /> CA
            </div>
            <div className="font-mono text-sm font-bold text-amber-100">
              {character.ac}
            </div>
          </div>
          <div className="rounded-lg border border-stone-800 bg-[#171420] py-1.5">
            <div className="text-[10px] uppercase text-stone-400">Inic.</div>
            <div className="font-mono text-sm font-bold text-stone-100">
              {formatMod(abilityModifier(character.abilities.dex))}
            </div>
          </div>
          <div className="rounded-lg border border-stone-800 bg-[#171420] py-1.5">
            <div className="text-[10px] uppercase text-stone-400">Comp.</div>
            <div className="font-mono text-sm font-bold text-amber-300">+{prof}</div>
          </div>
          <div
            title="Percepción Pasiva (10 + Percepción): detecta emboscadas y trampas automáticamente"
            className="rounded-lg border border-stone-800 bg-[#171420] py-1.5"
          >
            <div className="text-[10px] uppercase text-stone-400">P.Pas</div>
            <div className="font-mono text-sm font-bold text-emerald-300">
              {getPassivePerception(character)}
            </div>
          </div>
        </div>

        {/* XP Bar + Rests */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex-1">
            <div className="flex justify-between text-[10px] text-stone-500">
              <span>PX {character.xp}/{nextXp}</span>
              <span>DG: {character.hitDiceCurrent}/{character.hitDiceMax} d{character.hitDieType}</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-stone-800">
              <div
                className="h-full bg-amber-500/80 transition-all"
                style={{ width: `${xpPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onRest("short")}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-stone-800 bg-[#171420] px-2 py-1.5 text-[11px] text-stone-300 hover:border-amber-500/40 hover:text-amber-200 disabled:opacity-50 cursor-pointer"
          >
            <Sun className="h-3 w-3 text-amber-400" /> Descanso corto
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRest("long")}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-stone-800 bg-[#171420] px-2 py-1.5 text-[11px] text-stone-300 hover:border-amber-500/40 hover:text-amber-200 disabled:opacity-50 cursor-pointer"
          >
            <Moon className="h-3 w-3 text-indigo-300" /> Descanso largo
          </button>
        </div>

        {/* Active Conditions */}
        {character.conditions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1">
            {character.conditions.map((c) => (
              <span
                key={c}
                title={CONDITIONS[c]?.hint}
                className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-200"
              >
                {CONDITIONS[c]?.name || c}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Sheet Tabs */}
      <div className="grid grid-cols-3 border-b border-amber-500/15 bg-[#0c0a11] text-xs font-medium">
        <button
          type="button"
          onClick={() => setTab("stats")}
          className={`flex items-center justify-center gap-1 py-2.5 transition cursor-pointer ${
            tab === "stats"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <Dices className="h-3.5 w-3.5" /> Rasgos
        </button>
        <button
          type="button"
          onClick={() => setTab("gear")}
          className={`flex items-center justify-center gap-1 py-2.5 transition cursor-pointer ${
            tab === "gear"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <Backpack className="h-3.5 w-3.5" /> Equipo
        </button>
        <button
          type="button"
          onClick={() => setTab("spells")}
          className={`flex items-center justify-center gap-1 py-2.5 transition cursor-pointer ${
            tab === "spells"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" /> Magia
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {tab === "stats" && (
          <>
            <div className="grid grid-cols-3 gap-2">
              {ABILITY_KEYS.map((k) => {
                const score = character.abilities[k];
                const mod = abilityModifier(score);
                const save = getSaveBonus(character, k);
                const isSaveProf = character.savingThrowProficiencies.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      onManualRoll({
                        kind: "ability",
                        ability: k,
                        label: `Prueba de ${ABILITY_LABELS[k].name}`,
                      })
                    }
                    title={`Clic para tirar ${ABILITY_LABELS[k].name} (Salvación: ${formatMod(save)})`}
                    className="group rounded-xl border border-stone-800 bg-[#16131f] p-2 text-center transition hover:border-amber-400/50 cursor-pointer"
                  >
                    <div className="text-[10px] font-bold tracking-wider text-stone-400 group-hover:text-amber-300">
                      {ABILITY_LABELS[k].short}
                    </div>
                    <div className="font-mono text-base font-bold text-amber-100">
                      {formatMod(mod)}
                    </div>
                    <div className="text-[10px] text-stone-500">
                      {score} · Salv{" "}
                      <span className={isSaveProf ? "text-emerald-400 font-semibold" : ""}>
                        {formatMod(save)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                <span>Habilidades (clic para tirar)</span>
                <span className="text-[10px] font-normal text-stone-500">● Comp.</span>
              </div>
              <div className="space-y-1">
                {(Object.keys(SKILLS) as SkillKey[]).map((sk) => {
                  const bonus = getSkillBonus(character, sk);
                  const isExp = character.expertise.includes(sk);
                  const isProf = character.skillProficiencies.includes(sk);
                  return (
                    <button
                      key={sk}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onManualRoll({
                          kind: "skill",
                          skill: sk,
                          label: SKILLS[sk].name,
                        })
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition hover:bg-amber-500/10 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 text-stone-300">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            isExp
                              ? "bg-amber-400"
                              : isProf
                                ? "bg-emerald-400"
                                : "border border-stone-600"
                          }`}
                        />
                        {SKILLS[sk].name}
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          isExp
                            ? "text-amber-300"
                            : isProf
                              ? "text-emerald-300"
                              : "text-stone-400"
                        }`}
                      >
                        {formatMod(bonus)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {tab === "gear" && (
          <div className="space-y-2.5">
            {character.inventory.length === 0 ? (
              <p className="text-xs text-stone-500">Tu mochila está vacía.</p>
            ) : (
              character.inventory.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-2.5 ${
                    item.equipped
                      ? "border-amber-500/35 bg-amber-500/5"
                      : "border-stone-800 bg-[#15121d]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-100">
                        {item.type === "weapon" && (
                          <Swords className="h-3.5 w-3.5 text-amber-400" />
                        )}
                        {item.name}
                        {item.quantity > 1 && (
                          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
                            x{item.quantity}
                          </span>
                        )}
                      </div>
                      {item.damageDice && (
                        <div className="mt-0.5 font-mono text-[11px] text-amber-300/90">
                          Daño: {item.damageDice} {item.damageType || ""}
                        </div>
                      )}
                      {item.description && (
                        <p className="mt-1 text-[11px] text-stone-400">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col gap-1">
                      {(item.type === "weapon" || item.type === "armor") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onToggleEquip(item.id)}
                          className={`rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                            item.equipped
                              ? "bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                              : "bg-stone-800 text-stone-300 hover:bg-stone-700"
                          }`}
                        >
                          {item.equipped ? "Equipado" : "Equipar"}
                        </button>
                      )}
                      {item.type === "consumable" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onUseConsumable(item.id)}
                          className="rounded-md bg-emerald-500/20 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
                        >
                          Usar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "spells" && (
          <div className="space-y-4">
            {Object.keys(character.spellSlots).length > 0 && (
              <div className="rounded-xl border border-purple-500/25 bg-purple-500/10 p-3">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-purple-200">
                  Espacios de Conjuro
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(character.spellSlots).map(([lvl, slot]) => (
                    <div
                      key={lvl}
                      className="rounded-lg border border-purple-400/30 bg-[#141020] px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-stone-400">Nv.{lvl}: </span>
                      <span className="font-mono font-bold text-purple-200">
                        {slot.current}/{slot.max}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {character.spells.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  Conjuros preparados (clic para lanzar)
                </div>
                {character.spells.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() =>
                      onInsertAction(`Lanzo ${sp.name} sobre `)
                    }
                    className="w-full rounded-xl border border-stone-800 bg-[#161321] p-2.5 text-left transition hover:border-purple-400/40 cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-purple-200">
                        <Flame className="h-3.5 w-3.5 text-purple-400" />
                        {sp.name}
                      </span>
                      <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300">
                        {sp.level === 0 ? "Truco" : `Nv.${sp.level}`}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-stone-400">{sp.description}</p>
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                Rasgos de Raza y Clase
              </div>
              {character.features.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="rounded-xl border border-stone-800 bg-[#15121d] p-2.5"
                >
                  <div className="text-xs font-semibold text-amber-200">{f.name}</div>
                  <p className="mt-0.5 text-[11px] text-stone-400">{f.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
