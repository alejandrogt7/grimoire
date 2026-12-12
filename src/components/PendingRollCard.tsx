"use client";

import React from "react";
import { Dices, Loader2, X } from "lucide-react";
import {
  abilityModifier,
  computeAutoAdvantage,
  formatMod,
  getPrimaryAttackAbility,
  getSaveBonus,
  getSkillBonus,
  proficiencyBonus,
} from "@/lib/rules";
import { Character, PendingRoll } from "@/types/game";

interface PendingRollCardProps {
  pendingRoll: PendingRoll;
  character: Character;
  rolling: boolean;
  onRoll: () => void;
  onCancel: () => void;
}

export function PendingRollCard({
  pendingRoll,
  character,
  rolling,
  onRoll,
  onCancel,
}: PendingRollCardProps) {
  const autoAdv = computeAutoAdvantage(character, pendingRoll);

  let mod = 0;
  if (pendingRoll.kind === "skill" && pendingRoll.skill) {
    mod = getSkillBonus(character, pendingRoll.skill);
  } else if (pendingRoll.kind === "saving_throw" && pendingRoll.ability) {
    mod = getSaveBonus(character, pendingRoll.ability);
  } else if (pendingRoll.kind === "ability" && pendingRoll.ability) {
    mod = abilityModifier(character.abilities[pendingRoll.ability]);
  } else if (pendingRoll.kind === "attack") {
    const ab = pendingRoll.ability ?? getPrimaryAttackAbility(character);
    mod = abilityModifier(character.abilities[ab]) + proficiencyBonus(character.level);
  } else if (pendingRoll.kind === "initiative") {
    mod = abilityModifier(character.abilities.dex);
  }

  return (
    <div className="mx-4 mb-3 rounded-2xl border border-amber-400/50 bg-gradient-to-r from-[#211912] via-[#1a1520] to-[#1d1713] p-4 shadow-xl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/20 text-amber-300 ${
              rolling ? "animate-dice" : ""
            }`}
          >
            <Dices className="h-6 w-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-bold text-amber-200">
                Tirada Requerida: {pendingRoll.label}
              </span>
              {typeof pendingRoll.dc === "number" && (
                <span className="rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                  CD {pendingRoll.dc}
                </span>
              )}
              <span className="rounded-md bg-stone-800 px-2 py-0.5 font-mono text-xs text-emerald-300">
                {pendingRoll.kind === "damage" && pendingRoll.formula
                  ? pendingRoll.formula
                  : `1d20 ${formatMod(mod)}`}
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-300">{pendingRoll.reason}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          disabled={rolling}
          title="Cancelar tirada pendiente"
          className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-stone-200 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {/* Automatic 5e Advantage / Disadvantage indicator (non-manual) */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={`rounded-lg border px-2.5 py-1 font-semibold ${
              autoAdv.mode === "advantage"
                ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                : autoAdv.mode === "disadvantage"
                  ? "border-rose-400/45 bg-rose-500/15 text-rose-200"
                  : "border-stone-700 bg-[#0f0d15] text-stone-300"
            }`}
          >
            {autoAdv.mode === "advantage"
              ? "Ventaja automática (2d20↑)"
              : autoAdv.mode === "disadvantage"
                ? "Desventaja automática (2d20↓)"
                : "Tirada Normal (1d20)"}
          </span>
          {autoAdv.reasons.map((r, i) => (
            <span
              key={i}
              className="rounded-md bg-stone-800/80 px-2 py-1 text-[11px] text-stone-300"
            >
              {r}
            </span>
          ))}
        </div>

        <button
          type="button"
          disabled={rolling}
          onClick={onRoll}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-5 py-2 text-sm font-bold text-stone-950 shadow-lg hover:from-amber-400 hover:to-amber-300 disabled:opacity-60 cursor-pointer"
        >
          {rolling ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Resolviendo escena...
            </>
          ) : (
            <>
              <Dices className="h-4 w-4" /> Lanzar Dado 3D
            </>
          )}
        </button>
      </div>
    </div>
  );
}
