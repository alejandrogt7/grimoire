"use client";

import React, { useEffect } from "react";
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
  UserMinus,
  Users,
  X,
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
import { AbilityKey, Character, Companion, SkillKey } from "@/types/game";

interface CharacterModalProps {
  open: boolean;
  character: Character;
  companions: Companion[];
  busy: boolean;
  onClose: () => void;
  onManualRoll: (payload: {
    kind: "skill" | "ability" | "saving_throw";
    label: string;
    ability?: AbilityKey;
    skill?: SkillKey;
  }) => void;
  onToggleEquip: (itemId: string) => void;
  onUseConsumable: (itemId: string) => void;
  onRest: (type: "short" | "long") => void;
  onDismissCompanion: (companionId: string) => void;
  onInsertAction: (text: string) => void;
}

const ABILITY_KEYS: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

export function CharacterModal({
  open,
  character,
  companions,
  busy,
  onClose,
  onManualRoll,
  onToggleEquip,
  onUseConsumable,
  onRest,
  onDismissCompanion,
  onInsertAction,
}: CharacterModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const prof = proficiencyBonus(character.level);
  const nextXp = xpForNextLevel(character.level);
  const xpPct = Math.min(100, Math.round((character.xp / Math.max(1, nextXp)) * 100));
  const hpPct = Math.max(
    0,
    Math.min(100, Math.round((character.currentHp / Math.max(1, character.maxHp)) * 100))
  );

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-strong flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-400/20 px-6 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-2xl font-bold text-[#f4d48c]">
                {character.name}
              </h2>
              <span className="brass-pill rounded-full px-2.5 py-0.5 font-mono text-xs font-bold text-amber-200">
                Nv.{character.level}
              </span>
            </div>
            <p className="text-xs text-stone-400">
              {character.race} · {character.className} · {character.alignment} ·{" "}
              {character.background}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold text-amber-200">
              <Coins className="h-4 w-4 text-[#e6be72]" /> {character.gold} po
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRest("short")}
              className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-amber-100 hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              <Sun className="h-3.5 w-3.5 text-amber-300" /> Descanso corto
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onRest("long")}
              className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-amber-100 hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              <Moon className="h-3.5 w-3.5 text-indigo-300" /> Descanso largo
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-stone-400 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Two-Column Spacious Body */}
        <div className="grid flex-1 overflow-y-auto md:grid-cols-[1.05fr_1fr]">
          {/* Left: Vitals, 6 Abilities, 18 Skills */}
          <div className="border-b border-amber-400/15 p-6 space-y-5 md:border-r md:border-b-0">
            {/* HP + Core Vitals */}
            <div className="space-y-3 rounded-2xl border border-amber-400/20 bg-black/30 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-rose-300">
                  <Heart className="h-4 w-4 fill-rose-500/30 text-rose-400" /> Puntos de Golpe
                </span>
                <span className="font-mono text-sm font-bold text-amber-50">
                  {character.currentHp} / {character.maxHp}
                  {character.tempHp > 0 && (
                    <span className="ml-1 text-cyan-300">(+{character.tempHp})</span>
                  )}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-stone-900">
                <div
                  className={`h-full transition-all ${
                    hpPct > 50
                      ? "bg-gradient-to-r from-emerald-600 to-emerald-400"
                      : hpPct > 25
                        ? "bg-gradient-to-r from-amber-600 to-amber-400"
                        : "bg-gradient-to-r from-rose-700 to-rose-500"
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1 text-center">
                <div className="rounded-xl border border-white/5 bg-white/[0.03] py-2">
                  <div className="text-[10px] uppercase text-stone-400">CA</div>
                  <div className="font-mono text-base font-bold text-[#f4d48c]">
                    {character.ac}
                  </div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.03] py-2">
                  <div className="text-[10px] uppercase text-stone-400">Inic.</div>
                  <div className="font-mono text-base font-bold text-stone-100">
                    {formatMod(abilityModifier(character.abilities.dex))}
                  </div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.03] py-2">
                  <div className="text-[10px] uppercase text-stone-400">Comp.</div>
                  <div className="font-mono text-base font-bold text-amber-300">
                    +{prof}
                  </div>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.03] py-2">
                  <div className="text-[10px] uppercase text-stone-400">P.Pas</div>
                  <div className="font-mono text-base font-bold text-emerald-300">
                    {getPassivePerception(character)}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <div className="flex justify-between text-[10px] text-stone-400">
                  <span>PX {character.xp}/{nextXp}</span>
                  <span>Dados de Golpe: {character.hitDiceCurrent}/{character.hitDiceMax} d{character.hitDieType}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-900">
                  <div className="h-full bg-[#d4a353]" style={{ width: `${xpPct}%` }} />
                </div>
              </div>

              {character.conditions.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {character.conditions.map((c) => (
                    <span
                      key={c}
                      title={CONDITIONS[c]?.hint}
                      className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200"
                    >
                      {CONDITIONS[c]?.name || c}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* 6 Ability Cards */}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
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
                    onClick={() => {
                      onManualRoll({
                        kind: "ability",
                        ability: k,
                        label: `Prueba de ${ABILITY_LABELS[k].name}`,
                      });
                      onClose();
                    }}
                    className="rounded-xl border border-amber-500/20 bg-black/30 p-2 text-center transition hover:border-amber-400/60 hover:bg-amber-500/10 cursor-pointer"
                  >
                    <div className="text-[10px] font-bold text-stone-400">
                      {ABILITY_LABELS[k].short}
                    </div>
                    <div className="font-mono text-base font-bold text-[#f4d48c]">
                      {formatMod(mod)}
                    </div>
                    <div className="text-[10px] text-stone-500">
                      {score} · S
                      <span className={isSaveProf ? "text-emerald-300 font-bold" : ""}>
                        {formatMod(save)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 18 Skills Grid */}
            <div>
              <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#e6be72]">
                <span className="flex items-center gap-1.5">
                  <Dices className="h-3.5 w-3.5" /> Habilidades (clic para lanzar d20 3D)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                {(Object.keys(SKILLS) as SkillKey[]).map((sk) => {
                  const bonus = getSkillBonus(character, sk);
                  const isExp = character.expertise.includes(sk);
                  const isProf = character.skillProficiencies.includes(sk);
                  return (
                    <button
                      key={sk}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        onManualRoll({
                          kind: "skill",
                          skill: sk,
                          label: SKILLS[sk].name,
                        });
                        onClose();
                      }}
                      className="flex items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition hover:bg-amber-500/15 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 truncate text-stone-300">
                        <span
                          className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                            isExp
                              ? "bg-[#e6be72]"
                              : isProf
                                ? "bg-emerald-400"
                                : "border border-stone-600"
                          }`}
                        />
                        <span className="truncate">{SKILLS[sk].name}</span>
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          isExp
                            ? "text-[#f4d48c]"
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
          </div>

          {/* Right: Equipment, Spells, Features, Companions */}
          <div className="p-6 space-y-5">
            {/* Inventory & Equipment */}
            <div>
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#e6be72]">
                <Backpack className="h-4 w-4" /> Equipamiento y Mochila ({character.inventory.length})
              </div>
              <div className="space-y-2">
                {character.inventory.map((item) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3 transition ${
                      item.equipped
                        ? "border-amber-400/40 bg-amber-500/10"
                        : "border-white/10 bg-black/25"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-50">
                          {item.type === "weapon" && (
                            <Swords className="h-3.5 w-3.5 text-[#e6be72]" />
                          )}
                          {item.type === "armor" && (
                            <Shield className="h-3.5 w-3.5 text-[#e6be72]" />
                          )}
                          {item.name}
                          {item.quantity > 1 && (
                            <span className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                              x{item.quantity}
                            </span>
                          )}
                        </div>
                        {item.damageDice && (
                          <div className="mt-0.5 font-mono text-[11px] text-amber-300/90">
                            {item.damageDice} {item.damageType || ""}
                          </div>
                        )}
                        {item.description && (
                          <p className="mt-0.5 text-[11px] text-stone-400">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 gap-1">
                        {(item.type === "weapon" || item.type === "armor") && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onToggleEquip(item.id)}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold cursor-pointer ${
                              item.equipped
                                ? "brass-button"
                                : "border border-amber-500/25 bg-black/40 text-stone-300 hover:border-amber-400/50"
                            }`}
                          >
                            {item.equipped ? "Equipado" : "Equipar"}
                          </button>
                        )}
                        {item.type === "consumable" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              onUseConsumable(item.id);
                              onClose();
                            }}
                            className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
                          >
                            Usar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Spells */}
            {character.spells.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-fuchsia-300">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4" /> Conjuros y Espacios
                  </span>
                  <div className="flex gap-1.5 font-mono text-[10px]">
                    {Object.entries(character.spellSlots).map(([lvl, s]) => (
                      <span
                        key={lvl}
                        className="rounded border border-fuchsia-400/35 bg-fuchsia-500/15 px-2 py-0.5 text-fuchsia-200"
                      >
                        Nv.{lvl}: {s.current}/{s.max}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {character.spells.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        onInsertAction(`Lanzo ${sp.name} sobre `);
                        onClose();
                      }}
                      className="w-full rounded-xl border border-white/10 bg-black/25 p-2.5 text-left transition hover:border-fuchsia-400/45 cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-fuchsia-200">
                          <Flame className="h-3.5 w-3.5 text-fuchsia-400" />
                          {sp.name}
                        </span>
                        <span className="text-[10px] text-stone-400">
                          {sp.level === 0 ? "Truco" : `Nv.${sp.level}`}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-stone-400">
                        {sp.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Active Companions */}
            {companions.length > 0 && (
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  <Users className="h-4 w-4" /> Compañeros en tu grupo ({companions.length})
                </div>
                <div className="space-y-2">
                  {companions.map((comp) => (
                    <div
                      key={comp.id}
                      className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-emerald-200">{comp.name}</div>
                        <div className="font-mono text-[10px] text-stone-300">
                          {comp.role} · PG {comp.currentHp}/{comp.maxHp} · CA {comp.ac} · Atq +
                          {comp.attackBonus} ({comp.damageDice})
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDismissCompanion(comp.id)}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                      >
                        <UserMinus className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Features */}
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-stone-400">
                Rasgos y Trasfondo
              </div>
              {character.backstory && (
                <p className="mb-2.5 rounded-xl border border-amber-500/20 bg-black/30 p-3 font-prose text-xs italic leading-relaxed text-stone-300">
                  {character.backstory}
                </p>
              )}
              <div className="space-y-1.5">
                {character.features.map((f, idx) => (
                  <div
                    key={`${f.name}-${idx}`}
                    className="rounded-xl border border-white/5 bg-black/25 px-3 py-2"
                  >
                    <div className="text-xs font-semibold text-[#e6be72]">{f.name}</div>
                    <p className="text-[11px] text-stone-400">{f.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
