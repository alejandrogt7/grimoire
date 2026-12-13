"use client";

import React, { useState } from "react";
import { Dices, Flame, Heart, Sparkles, X } from "lucide-react";
import { abilityModifier, formatMod, randomDie } from "@/lib/rules";
import { ABILITY_LABELS } from "@/lib/srd5e";
import { sfxAudio } from "@/lib/sfxAudio";
import { AbilityKey, Character, Spell } from "@/types/game";

interface LevelUpModalProps {
  open: boolean;
  character: Character;
  busy: boolean;
  onClose: () => void;
  onConfirmLevelUp: (payload: {
    hpGain: number;
    abilityIncrease?: AbilityKey;
    newSpell?: Omit<Spell, "id">;
  }) => void;
}

const ABILITY_KEYS: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

const LEVEL_UP_SPELLS: Array<Omit<Spell, "id">> = [
  {
    name: "Escudo",
    level: 1,
    school: "Abjuración",
    description: "Reacción: +5 CA hasta el inicio de tu próximo turno.",
    castingTime: "1 reacción",
    range: "Personal",
  },
  {
    name: "Manos Ardientes",
    level: 1,
    school: "Evocación",
    description: "Cono de llamas de 15 pies (3d6 fuego, salvación DES) que incendia el terreno.",
    damageDice: "3d6",
    castingTime: "1 acción",
    range: "Personal (cono 15 pies)",
  },
  {
    name: "Curar Heridas",
    level: 1,
    school: "Evocación",
    description: "Restaura 1d8 + mod. conjuro PG al tacto.",
    damageDice: "1d8",
    castingTime: "1 acción",
    range: "Toque",
  },
  {
    name: "Grasa",
    level: 1,
    school: "Conjuración",
    description: "Cubre un área de 10 pies con aceite resbaladizo (derriba enemigos).",
    damageDice: "1d4",
    castingTime: "1 acción",
    range: "60 pies",
  },
  {
    name: "Paso Brumoso",
    level: 2,
    school: "Conjuración",
    description: "Acción adicional: te teletransportas 30 pies envuelto en niebla plateada.",
    castingTime: "1 acción adicional",
    range: "30 pies",
  },
  {
    name: "Rayo Abrasador",
    level: 2,
    school: "Evocación",
    description: "Lanzas tres rayos de fuego incandescentes (6d6 fuego total).",
    damageDice: "6d6",
    castingTime: "1 acción",
    range: "120 pies",
  },
  {
    name: "Bola de Fuego",
    level: 3,
    school: "Evocación",
    description: "Explosión devastadora en esfera de 20 pies (8d6 fuego, salvación DES).",
    damageDice: "8d6",
    castingTime: "1 acción",
    range: "150 pies",
  },
  {
    name: "Relámpago",
    level: 3,
    school: "Evocación",
    description: "Línea eléctrica de 30 pies que atraviesa enemigos (8d6 rayo, salvación DES).",
    damageDice: "8d6",
    castingTime: "1 acción",
    range: "Personal (línea 30 pies)",
  },
];

export function LevelUpModal({
  open,
  character,
  busy,
  onClose,
  onConfirmLevelUp,
}: LevelUpModalProps) {
  const nextLevel = character.level + 1;
  const conMod = abilityModifier(character.abilities.con);
  const avgGain = Math.max(1, Math.ceil(character.hitDieType / 2) + 1 + conMod);

  const [rolledDie, setRolledDie] = useState<number | null>(null);
  const [abilityChoice, setAbilityChoice] = useState<AbilityKey>("str");
  const [selectedSpellName, setSelectedSpellName] = useState<string>("");

  if (!open) return null;

  const isAsiLevel = [4, 8, 12, 16, 19].includes(nextLevel);
  const isCaster =
    Boolean(character.spellcastingAbility) ||
    Object.keys(character.spellSlots || {}).length > 0;
  const maxSpellLevel = nextLevel >= 5 ? 3 : nextLevel >= 3 ? 2 : 1;
  const availableSpells = LEVEL_UP_SPELLS.filter(
    (sp) =>
      sp.level <= maxSpellLevel &&
      !character.spells.some((known) => known.name.toLowerCase() === sp.name.toLowerCase())
  );

  const hpGain =
    rolledDie !== null ? Math.max(1, rolledDie + conMod) : avgGain;

  const handleConfirm = () => {
    sfxAudio.playLevelUp();
    const chosenSpell = availableSpells.find((s) => s.name === selectedSpellName);
    onConfirmLevelUp({
      hpGain,
      abilityIncrease: isAsiLevel ? abilityChoice : undefined,
      newSpell: chosenSpell,
    });
    setRolledDie(null);
    setSelectedSpellName("");
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="gilded-panel w-full max-w-xl rounded-3xl border border-amber-400/50 p-6 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">
              Ascensión de Nivel · D&D 5e
            </div>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#f4d48c]">
              {character.name} → Nivel {nextLevel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 1. Hit Die / Max HP */}
        <div className="rounded-2xl border border-rose-500/25 bg-black/40 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-bold text-rose-200">
              <Heart className="h-4 w-4 text-rose-400" /> Puntos de Golpe (Dado d{character.hitDieType} {formatMod(conMod)} CON)
            </span>
            <span className="font-mono text-base font-extrabold text-emerald-300">
              +{hpGain} PG Máx
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRolledDie(randomDie(character.hitDieType))}
              className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-200 hover:brightness-115 cursor-pointer"
            >
              <Dices className="h-3.5 w-3.5" />
              {rolledDie !== null
                ? `Tirado: ${rolledDie} (d${character.hitDieType}) · Volver a tirar`
                : `Tirar 1d${character.hitDieType}`}
            </button>
            <button
              type="button"
              onClick={() => setRolledDie(null)}
              className={`rounded-xl border px-3 py-1.5 text-xs cursor-pointer ${
                rolledDie === null
                  ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                  : "border-white/10 bg-black/30 text-stone-400"
              }`}
            >
              Media segura (+{avgGain} PG)
            </button>
          </div>
        </div>

        {/* 2. Ability Score Improvement (Levels 4, 8, 12, 16, 19) */}
        {isAsiLevel && (
          <div className="rounded-2xl border border-amber-400/30 bg-black/40 p-4 space-y-2">
            <div className="text-xs font-bold text-amber-200">
              ✨ Mejora de Característica (+2 a un atributo)
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {ABILITY_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAbilityChoice(k)}
                  className={`rounded-xl border py-2 text-center text-xs transition cursor-pointer ${
                    abilityChoice === k
                      ? "border-amber-400 bg-amber-500/20 text-amber-100 font-bold"
                      : "border-white/10 bg-white/[0.03] text-stone-300"
                  }`}
                >
                  <div>{ABILITY_LABELS[k].short}</div>
                  <div className="font-mono text-[10px] text-emerald-300">
                    {character.abilities[k]} → {Math.min(20, character.abilities[k] + 2)}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 3. New Spell Picker (for spellcasters) */}
        {isCaster && availableSpells.length > 0 && (
          <div className="rounded-2xl border border-purple-400/30 bg-black/40 p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-purple-200">
              <Sparkles className="h-3.5 w-3.5" /> Aprende un nuevo conjuro (opcional)
            </div>
            <div className="grid max-h-40 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {availableSpells.map((sp) => (
                <button
                  key={sp.name}
                  type="button"
                  onClick={() =>
                    setSelectedSpellName((prev) => (prev === sp.name ? "" : sp.name))
                  }
                  className={`rounded-xl border p-2 text-left text-xs transition cursor-pointer ${
                    selectedSpellName === sp.name
                      ? "border-purple-400 bg-purple-500/25 text-purple-100"
                      : "border-white/10 bg-white/[0.03] text-stone-300 hover:border-purple-400/40"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="flex items-center gap-1">
                      <Flame className="h-3 w-3 text-purple-300" /> {sp.name}
                    </span>
                    <span className="font-mono text-[9px] text-amber-200">Nv.{sp.level}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[10px] text-stone-400">
                    {sp.description}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 bg-black/40 px-4 py-2 text-xs text-stone-300 cursor-pointer"
          >
            Más tarde
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="brass-button rounded-xl px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-45"
          >
            Confirmar Nivel {nextLevel}
          </button>
        </div>
      </div>
    </div>
  );
}
