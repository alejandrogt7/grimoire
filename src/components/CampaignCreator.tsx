"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  Dices,
  Flame,
  Loader2,
  Shield,
  Skull,
  Sparkles,
  Swords,
} from "lucide-react";
import { abilityModifier, formatMod, randomDie } from "@/lib/rules";
import {
  ABILITY_LABELS,
  ALIGNMENTS,
  BACKGROUNDS,
  CLASSES,
  RACES,
  SETTING_PRESETS,
} from "@/lib/srd5e";
import {
  AbilityKey,
  CampaignBundle,
  CampaignLethality,
  CampaignTone,
  ContentRating,
} from "@/types/game";

interface CampaignCreatorProps {
  onCancel: () => void;
  onCreated: (bundle: CampaignBundle) => void;
}

const ABILITY_KEYS: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

function roll4d6DropLowest(): number {
  const rolls = [randomDie(6), randomDie(6), randomDie(6), randomDie(6)].sort(
    (a, b) => a - b
  );
  return rolls[1] + rolls[2] + rolls[3];
}

export function CampaignCreator({ onCancel, onCreated }: CampaignCreatorProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Campaign state
  const [settingPresetId, setSettingPresetId] = useState<string>(SETTING_PRESETS[0].id);
  const [title, setTitle] = useState("Crónica de Sangre y Ceniza");
  const [customSetting, setCustomSetting] = useState("");
  const [customWorldSummary, setCustomWorldSummary] = useState("");
  const [customStartingLocation, setCustomStartingLocation] = useState("");
  const [customOpeningHook, setCustomOpeningHook] = useState("");
  const [tone, setTone] = useState<CampaignTone>("grimdark");
  const [lethality, setLethality] = useState<CampaignLethality>("balanced");
  const [contentRating, setContentRating] = useState<ContentRating>("mature_dark");

  // Character state
  const [name, setName] = useState("Kaelen Vane");
  const [raceId, setRaceId] = useState("human");
  const [classId, setClassId] = useState("rogue");
  const [backgroundId, setBackgroundId] = useState("criminal");
  const [alignment, setAlignment] = useState("Caótico Neutral");
  const [abilities, setAbilities] = useState<Record<AbilityKey, number>>({
    ...CLASSES.find((c) => c.id === "rogue")!.defaultArray,
  });
  const [backstory, setBackstory] = useState("");
  const [appearance, setAppearance] = useState("");

  const selectedRace = useMemo(
    () => RACES.find((r) => r.id === raceId) || RACES[0],
    [raceId]
  );
  const selectedClass = useMemo(
    () => CLASSES.find((c) => c.id === classId) || CLASSES[0],
    [classId]
  );
  const selectedBg = useMemo(
    () => BACKGROUNDS.find((b) => b.id === backgroundId) || BACKGROUNDS[0],
    [backgroundId]
  );

  const finalAbilities = useMemo(() => {
    const out = { ...abilities };
    for (const k of ABILITY_KEYS) {
      out[k] = abilities[k] + (selectedRace.bonuses[k] || 0);
    }
    return out;
  }, [abilities, selectedRace]);

  const previewHp = Math.max(
    4,
    selectedClass.hitDie + abilityModifier(finalAbilities.con)
  );

  const handleClassSelect = (id: string) => {
    setClassId(id);
    const cls = CLASSES.find((c) => c.id === id);
    if (cls) {
      setAbilities({ ...cls.defaultArray });
    }
  };

  const handlePresetSelect = (id: string) => {
    setSettingPresetId(id);
    const preset = SETTING_PRESETS.find((p) => p.id === id);
    if (preset) {
      setTone(preset.tone);
    }
  };

  const handleRollStats = () => {
    setAbilities({
      str: roll4d6DropLowest(),
      dex: roll4d6DropLowest(),
      con: roll4d6DropLowest(),
      int: roll4d6DropLowest(),
      wis: roll4d6DropLowest(),
      cha: roll4d6DropLowest(),
    });
  };

  const handleCreate = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          settingPresetId: settingPresetId === "custom" ? undefined : settingPresetId,
          customSetting: settingPresetId === "custom" ? customSetting : undefined,
          customWorldSummary:
            settingPresetId === "custom" ? customWorldSummary : undefined,
          customStartingLocation:
            settingPresetId === "custom" ? customStartingLocation : undefined,
          customOpeningHook:
            settingPresetId === "custom" ? customOpeningHook : undefined,
          tone,
          lethality,
          contentRating,
          character: {
            name,
            raceId,
            classId,
            backgroundId,
            alignment,
            abilities,
            backstory,
            appearance,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo crear la campaña");
      onCreated(data.bundle);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 text-sm text-stone-400 hover:text-amber-200 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" /> Volver a tus campañas
        </button>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              step === 1
                ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                : "bg-stone-800 text-stone-400"
            }`}
          >
            1. Mundo y Reglas
          </span>
          <span className="text-stone-600">→</span>
          <span
            className={`rounded-full px-3 py-1 font-medium ${
              step === 2
                ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                : "bg-stone-800 text-stone-400"
            }`}
          >
            2. Personaje 5e Ágil
          </span>
        </div>
      </div>

      {step === 1 ? (
        <div className="gilded-panel rounded-2xl p-6 space-y-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-amber-200">
              Forja una Nueva Campaña
            </h1>
            <p className="mt-1 text-sm text-stone-400">
              Elige la ambientación, el nivel de letalidad y el tono narrativo del Master.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-stone-400">
              Título de la campaña
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-4 py-2.5 text-base text-stone-100 focus:border-amber-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-stone-400">
              Ambientación
            </label>
            <div className="grid gap-3 md:grid-cols-2">
              {SETTING_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetSelect(preset.id)}
                  className={`rounded-xl border p-4 text-left transition cursor-pointer ${
                    settingPresetId === preset.id
                      ? "border-amber-400 bg-amber-500/10"
                      : "border-stone-800 bg-[#110f17] hover:border-stone-600"
                  }`}
                >
                  <div className="font-display text-sm font-bold text-amber-200">
                    {preset.name}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-stone-400">
                    {preset.summary}
                  </p>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSettingPresetId("custom")}
                className={`rounded-xl border border-dashed p-4 text-left transition md:col-span-2 cursor-pointer ${
                  settingPresetId === "custom"
                    ? "border-amber-400 bg-amber-500/10"
                    : "border-stone-700 bg-[#110f17] hover:border-stone-500"
                }`}
              >
                <div className="font-display text-sm font-bold text-amber-200">
                  + Mundo Personalizado
                </div>
                <p className="mt-1 text-xs text-stone-400">
                  Describe tu propio escenario (cyberpunk, horror cósmico, fantasía medieval histórica, tu mundo homebrew...).
                </p>
              </button>
            </div>
          </div>

          {settingPresetId === "custom" && (
            <div className="grid gap-4 rounded-xl border border-amber-500/25 bg-[#0e0c14] p-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-stone-400">Nombre del mundo</label>
                <input
                  type="text"
                  value={customSetting}
                  onChange={(e) => setCustomSetting(e.target.value)}
                  placeholder="Ej: Reino de Oakhaven"
                  className="w-full rounded-lg border border-stone-700 bg-[#0a090e] px-3 py-2 text-sm text-stone-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-stone-400">Lugar inicial</label>
                <input
                  type="text"
                  value={customStartingLocation}
                  onChange={(e) => setCustomStartingLocation(e.target.value)}
                  placeholder="Ej: Mazmorras de la Fortaleza Negra"
                  className="w-full rounded-lg border border-stone-700 bg-[#0a090e] px-3 py-2 text-sm text-stone-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-stone-400">Premisa del mundo</label>
                <textarea
                  rows={2}
                  value={customWorldSummary}
                  onChange={(e) => setCustomWorldSummary(e.target.value)}
                  placeholder="Resume las facciones, el ambiente y el conflicto principal..."
                  className="w-full rounded-lg border border-stone-700 bg-[#0a090e] px-3 py-2 text-sm text-stone-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-stone-400">Escena de apertura</label>
                <textarea
                  rows={2}
                  value={customOpeningHook}
                  onChange={(e) => setCustomOpeningHook(e.target.value)}
                  placeholder="¿Dónde empieza tu personaje exactamente?"
                  className="w-full rounded-lg border border-stone-700 bg-[#0a090e] px-3 py-2 text-sm text-stone-100"
                />
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
                <Flame className="h-3.5 w-3.5 text-amber-400" /> Tono narrativo
              </label>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as CampaignTone)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2.5 text-sm text-stone-100"
              >
                <option value="grimdark">Grimdark (Oscuro y crudo)</option>
                <option value="villain_conquest">Villano / Conquista oscura</option>
                <option value="classic_fantasy">Fantasía Clásica D&D</option>
                <option value="political_intrigue">Intriga y Conspiración</option>
                <option value="dark_comedy">Humor Negro / Irreverente</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
                <Skull className="h-3.5 w-3.5 text-rose-400" /> Letalidad
              </label>
              <select
                value={lethality}
                onChange={(e) => setLethality(e.target.value as CampaignLethality)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2.5 text-sm text-stone-100"
              >
                <option value="heroic">Heroica (más indulgente)</option>
                <option value="balanced">Equilibrada (5e clásica)</option>
                <option value="brutal">Mortal (los errores matan)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-400">
                <Sparkles className="h-3.5 w-3.5 text-purple-400" /> Nivel de crudeza
              </label>
              <select
                value={contentRating}
                onChange={(e) => setContentRating(e.target.value as ContentRating)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2.5 text-sm text-stone-100"
              >
                <option value="mature_dark">Maduro / Oscuro (PEGI 18)</option>
                <option value="unfiltered_fade">Sin sermones + Fundido a negro</option>
                <option value="unfiltered">Sin filtros narrativos (ideal GPU local)</option>
                <option value="standard">Estándar</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 px-6 py-2.5 text-sm font-semibold text-stone-950 hover:from-amber-500 hover:to-amber-400 cursor-pointer"
            >
              Siguiente: Crear Personaje →
            </button>
          </div>
        </div>
      ) : (
        <div className="gilded-panel rounded-2xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl font-bold text-amber-200">
                Crea tu Personaje (D&D 5e Ágil)
              </h1>
              <p className="mt-1 text-sm text-stone-400">
                Los bonificadores, PG, equipo y conjuros se calculan automáticamente.
              </p>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs">
              <div className="flex items-center gap-1.5 text-rose-300">
                <Swords className="h-4 w-4" />
                <span>PG Nv.1: <strong>{previewHp}</strong></span>
              </div>
              <span className="text-stone-600">|</span>
              <div className="flex items-center gap-1.5 text-amber-200">
                <Shield className="h-4 w-4" />
                <span>Dado Golpe: <strong>d{selectedClass.hitDie}</strong></span>
              </div>
              <span className="text-stone-600">|</span>
              <span className="text-amber-300">Oro: <strong>{selectedBg.gold} po</strong></span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-stone-400">Nombre del personaje</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-4 py-2 text-base font-medium text-stone-100 focus:border-amber-400 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-stone-400">Alineamiento</label>
              <select
                value={alignment}
                onChange={(e) => setAlignment(e.target.value)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2.5 text-sm text-stone-100"
              >
                {ALIGNMENTS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Race & Class */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-stone-400">
                Raza
              </label>
              <div className="grid grid-cols-2 gap-2">
                {RACES.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRaceId(r.id)}
                    className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      raceId === r.id
                        ? "border-amber-400 bg-amber-500/15"
                        : "border-stone-800 bg-[#110f17] hover:border-stone-600"
                    }`}
                  >
                    <div className="text-xs font-semibold text-amber-100">{r.name}</div>
                    <div className="mt-0.5 text-[10px] text-amber-300/80">
                      {Object.entries(r.bonuses)
                        .map(([k, v]) => `${ABILITY_LABELS[k as AbilityKey].short} +${v}`)
                        .join(" · ")}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-stone-400">{selectedRace.description}</p>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-stone-400">
                Clase
              </label>
              <div className="grid grid-cols-3 gap-2">
                {CLASSES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleClassSelect(c.id)}
                    className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      classId === c.id
                        ? "border-amber-400 bg-amber-500/15"
                        : "border-stone-800 bg-[#110f17] hover:border-stone-600"
                    }`}
                  >
                    <div className="text-xs font-semibold text-amber-100">{c.name}</div>
                    <div className="mt-0.5 text-[10px] text-stone-400">
                      d{c.hitDie} · {ABILITY_LABELS[c.primaryAbility].short}
                    </div>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-stone-400">{selectedClass.description}</p>
            </div>
          </div>

          {/* Abilities */}
          <div className="rounded-xl border border-stone-800 bg-[#100e16] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Atributos Base (+ bonos raciales aplicados automáticamente)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAbilities({ ...selectedClass.defaultArray })}
                  className="rounded-lg border border-stone-700 px-2.5 py-1 text-xs text-stone-300 hover:border-amber-500/40 cursor-pointer"
                >
                  Recomendado ({selectedClass.name})
                </button>
                <button
                  type="button"
                  onClick={handleRollStats}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                >
                  <Dices className="h-3.5 w-3.5" /> Tirar 4d6
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {ABILITY_KEYS.map((k) => {
                const racial = selectedRace.bonuses[k] || 0;
                const total = finalAbilities[k];
                const mod = abilityModifier(total);
                return (
                  <div
                    key={k}
                    className="rounded-xl border border-stone-800 bg-[#161320] p-2.5 text-center"
                  >
                    <div className="text-[11px] font-bold text-stone-400">
                      {ABILITY_LABELS[k].short}
                    </div>
                    <div className="my-1 flex items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAbilities((prev) => ({
                            ...prev,
                            [k]: Math.max(6, prev[k] - 1),
                          }))
                        }
                        className="h-6 w-6 rounded bg-stone-800 text-xs text-stone-300 hover:bg-stone-700 cursor-pointer"
                      >
                        -
                      </button>
                      <span className="w-7 font-mono text-base font-bold text-amber-100">
                        {total}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAbilities((prev) => ({
                            ...prev,
                            [k]: Math.min(18, prev[k] + 1),
                          }))
                        }
                        className="h-6 w-6 rounded bg-stone-800 text-xs text-stone-300 hover:bg-stone-700 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    <div className="text-xs font-semibold text-amber-400">
                      {formatMod(mod)}
                    </div>
                    {racial > 0 && (
                      <div className="text-[10px] text-emerald-400">
                        (+{racial} raza)
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Background & Backstory */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-stone-400">Trasfondo</label>
              <select
                value={backgroundId}
                onChange={(e) => setBackgroundId(e.target.value)}
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2 text-sm text-stone-100"
              >
                {BACKGROUNDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (+{b.gold} po)
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-stone-400">{selectedBg.description}</p>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs text-stone-400">
                Historia / Motivación (opcional — el DM lo usará en la trama)
              </label>
              <textarea
                rows={2}
                value={backstory}
                onChange={(e) => setBackstory(e.target.value)}
                placeholder="Ej: Traicionado por su antigua orden, busca poder y venganza sin importar el precio..."
                className="w-full rounded-xl border border-stone-700 bg-[#0d0b12] px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-xl border border-stone-700 px-4 py-2.5 text-sm text-stone-300 hover:bg-stone-800 cursor-pointer"
            >
              ← Volver al Mundo
            </button>
            <button
              type="button"
              onClick={handleCreate}
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 px-6 py-2.5 text-sm font-bold text-stone-950 shadow-lg hover:from-amber-500 hover:to-amber-400 disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Comenzar Aventura
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
