"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  Dices,
  Flame,
  Loader2,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Wand2,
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
import { WORLD_SCALE_LIST, WORLD_SCALE_PROFILES, WorldScale } from "@/lib/worldScale";
import { GENDER_OPTIONS } from "@/lib/gender";
import {
  AbilityKey,
  CampaignBundle,
  CharacterGender,
  CampaignLethality,
  CampaignTone,
  ContentRating,
} from "@/types/game";
import { SkyrimSmokeCanvas } from "./SkyrimSmokeCanvas";

interface CampaignCreatorProps {
  onCancel: () => void;
  onCreated: (bundle: CampaignBundle) => void;
}

const ABILITY_KEYS: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

const NAMES_FEMALE = ["Seraphina Ashwood", "Lyra Cuervo", "Isolde Nocturna", "Elowen Brasa", "Maren Vientohondo", "Ysolde de Valen"];
const NAMES_MALE = ["Kaelen Vane", "Draven Thorne", "Vaelor Ceniza", "Morgath el Silencioso", "Alaric de Valen", "Cassian Hierrofrío"];
const NAMES_ANY = ["Nyx Sombragris", "Ash Velarren", "Rook Ceniza", "Sable Hierrofrío"];

const APPEARANCE_CHIPS = [
  "Cicatriz cruzando la ceja",
  "Capa oscura raída por la lluvia",
  "Mirada fría como el acero",
  "Ojos con un tenue brillo arcano",
  "Manos curtidas llenas de anillos de latón",
  "Armadura abollada por viejas batallas",
];

const BACKSTORY_CHIPS = [
  "Huyo de una deuda de sangre que nadie perdona.",
  "Fui traicionado por mi propia compañía y busco respuestas.",
  "Cargo con una reliquia robada que susurra en la oscuridad.",
  "Solo busco oro, acero y sobrevivir una noche más.",
];

const STEP_META = [
  { roman: "I", act: "character" as const, label: "Nombre" },
  { roman: "II", act: "character" as const, label: "Linaje y Senda" },
  { roman: "III", act: "character" as const, label: "Presencia" },
  { roman: "IV", act: "character" as const, label: "Trasfondo" },
  { roman: "V", act: "character" as const, label: "Atributos" },
  { roman: "VI", act: "world" as const, label: "El Mundo" },
  { roman: "VII", act: "world" as const, label: "La Campaña" },
];

function roll4d6DropLowest(): number {
  const rolls = [randomDie(6), randomDie(6), randomDie(6), randomDie(6)].sort(
    (a, b) => a - b
  );
  return rolls[1] + rolls[2] + rolls[3];
}

export function CampaignCreator({ onCancel, onCreated }: CampaignCreatorProps) {
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [deepForge, setDeepForge] = useState(true);
  const [worldScale, setWorldScale] = useState<WorldScale>("medium");
  const [forgeProgress, setForgeProgress] = useState<{
    phase: number;
    totalPhases: number;
    title: string;
    detail: string;
    counts: { locations: number; npcs: number; quests: number; clocks: number };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Character state (Act I — Epic)
  const [name, setName] = useState("");
  const [raceId, setRaceId] = useState("human");
  const [classId, setClassId] = useState("rogue");
  const [backgroundId, setBackgroundId] = useState("criminal");
  const [alignment, setAlignment] = useState("Caótico Neutral");
  const [gender, setGender] = useState<CharacterGender | null>(null);
  const [abilities, setAbilities] = useState<Record<AbilityKey, number>>({
    ...CLASSES.find((c) => c.id === "rogue")!.defaultArray,
  });
  const [appearance, setAppearance] = useState("");
  const [backstory, setBackstory] = useState("");

  // World & Campaign state (Act II — Grounded)
  const [settingPresetId, setSettingPresetId] = useState<string>(SETTING_PRESETS[0].id);
  const [title, setTitle] = useState("Crónica de Sangre y Ceniza");
  const [customSetting, setCustomSetting] = useState("");
  const [customWorldSummary, setCustomWorldSummary] = useState("");
  const [customStartingLocation, setCustomStartingLocation] = useState("");
  const [customOpeningHook, setCustomOpeningHook] = useState("");
  const [tone, setTone] = useState<CampaignTone>("grimdark");
  const [lethality, setLethality] = useState<CampaignLethality>("balanced");
  const [contentRating, setContentRating] = useState<ContentRating>("mature_dark");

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

  const isEpicAct = STEP_META[step].act === "character";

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

  const handleRandomName = () => {
    const pool = gender === "female" ? NAMES_FEMALE : gender === "male" ? NAMES_MALE : [...NAMES_FEMALE, ...NAMES_MALE, ...NAMES_ANY];
    const choices = pool.filter((n) => n !== name);
    setName(choices[Math.floor(Math.random() * choices.length)] || "Kaelen Vane");
  };

  const appendChip = (current: string, chip: string, setter: (v: string) => void) => {
    const trimmed = current.trim();
    if (trimmed.toLowerCase().includes(chip.toLowerCase())) return;
    setter(trimmed ? `${trimmed} ${chip}` : chip);
  };

  const goNext = () => {
    if (step === 0 && !name.trim()) {
      setName("Kaelen Vane");
    }
    if (step < STEP_META.length - 1) {
      setStep((s) => s + 1);
    }
  };

  const goBack = () => {
    if (step > 0) setStep((s) => s - 1);
    else onCancel();
  };

  const handleCreate = async () => {
    setSubmitting(true);
    setError(null);
    if (deepForge) {
      setForgeProgress({
        phase: 1,
        totalPhases: 5,
        title: "Despertando al Arquitecto del Mundo...",
        detail: "Iniciando la forja profunda de ciudades, facciones, personajes y destinos...",
        counts: { locations: 1, npcs: 0, quests: 0, clocks: 0 },
      });
    }
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "Crónica sin Nombre",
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
          deepForge,
          worldScale,
          character: {
            name: name.trim() || "Kaelen Vane",
            raceId,
            classId,
            backgroundId,
            alignment,
            gender: gender ?? undefined,
            abilities,
            backstory,
            appearance,
          },
        }),
      });

      if (!deepForge) {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "No se pudo crear la campaña");
        onCreated(data.bundle);
        return;
      }

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "No se pudo iniciar la forja del mundo");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let createdBundle: CampaignBundle | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          let ev = "message";
          let dataStr = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (ev === "progress") {
              setForgeProgress(parsed);
            } else if (ev === "done" && parsed.bundle) {
              createdBundle = parsed.bundle;
            } else if (ev === "error") {
              if (parsed.bundle) {
                createdBundle = parsed.bundle;
              } else {
                throw new Error(parsed.error || "Error durante la forja del mundo");
              }
            }
          } catch (e) {
            if (e instanceof Error && ev === "error") throw e;
          }
        }
      }

      if (createdBundle) {
        onCreated(createdBundle);
      } else {
        throw new Error("La forja terminó sin devolver la campaña.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado");
      setForgeProgress(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden text-stone-100">
      {/* Full-Screen Skyrim-Style Volumetric Smoke & Embers Canvas */}
      <SkyrimSmokeCanvas mood={forgeProgress || isEpicAct ? "epic" : "grounded"} />

      {/* LIVE CINEMATIC WORLD FORGE RITUAL SCREEN */}
      {forgeProgress ? (
        <div className="relative z-20 flex flex-1 flex-col items-center justify-center px-6 text-center animate-fade-in">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.35em] text-[#e2c48f]">
            Forja del Mundo · Fase {forgeProgress.phase} de {forgeProgress.totalPhases}
          </div>
          <h1 className="max-w-2xl font-display text-3xl font-bold text-amber-50 sm:text-4xl">
            {forgeProgress.title}
          </h1>
          <p className="mt-3 max-w-xl text-sm text-stone-300">
            {forgeProgress.detail}
          </p>

          {/* Progress bar */}
          <div className="mt-8 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#b88635] via-[#ead3a6] to-[#e2c48f] transition-all duration-700"
              style={{
                width: `${Math.round((forgeProgress.phase / forgeProgress.totalPhases) * 100)}%`,
              }}
            />
          </div>

          {/* Live World Counters */}
          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-amber-400/25 bg-black/50 px-5 py-3 backdrop-blur-md">
              <div className="font-display text-2xl font-bold text-amber-200">
                {forgeProgress.counts.locations}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                Ciudades / Lugares
              </div>
            </div>
            <div className="rounded-2xl border border-amber-400/25 bg-black/50 px-5 py-3 backdrop-blur-md">
              <div className="font-display text-2xl font-bold text-amber-200">
                {forgeProgress.counts.npcs}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                PNJs con Ficha
              </div>
            </div>
            <div className="rounded-2xl border border-amber-400/25 bg-black/50 px-5 py-3 backdrop-blur-md">
              <div className="font-display text-2xl font-bold text-amber-200">
                {forgeProgress.counts.quests}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                Misiones
              </div>
            </div>
            <div className="rounded-2xl border border-amber-400/25 bg-black/50 px-5 py-3 backdrop-blur-md">
              <div className="font-display text-2xl font-bold text-amber-200">
                {forgeProgress.counts.clocks}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-stone-400">
                Relojes Ocultos
              </div>
            </div>
          </div>

          <div className="mt-8 inline-flex items-center gap-2 text-xs text-stone-400">
            <Loader2 className="h-4 w-4 animate-spin text-[#e2c48f]" />
            <span>
              La IA está construyendo un mundo único y persistente (puede tardar 1–3 minutos en local)...
            </span>
          </div>
        </div>
      ) : (
      <>

      {/* Minimal Floating Top Bar */}
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-10">
        <button
          type="button"
          onClick={goBack}
          className="inline-flex items-center gap-2 text-xs font-medium tracking-wider text-stone-400 uppercase transition hover:text-amber-200 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {step === 0 ? "Volver" : "Anterior"}
        </button>

        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em]">
          <span className={isEpicAct ? "text-[#e2c48f]" : "text-stone-400"}>
            {isEpicAct ? "Acto I · El Viajero" : "Acto II · El Mundo"}
          </span>
          <span className="text-stone-600">/</span>
          <span className="font-mono text-stone-400">
            {STEP_META[step].roman} · {STEP_META[step].label}
          </span>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-stone-500 transition hover:text-stone-200 cursor-pointer"
        >
          Cancelar
        </button>
      </header>

      {/* Centered Immersive Question Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-6">
        {/* ─── STEP 0: NAME (Pure Skyrim Opening Question) ─── */}
        {step === 0 && (
          <div key="step-0" className="w-full max-w-2xl text-center animate-fade-in">
            <div className="mb-4 text-[11px] font-semibold uppercase tracking-[0.35em] text-[#e2c48f]/80">
              Antes de cruzar el umbral
            </div>
            <h1 className="font-display text-4xl font-bold tracking-wide text-amber-50 sm:text-5xl">
              ¿Cuál es tu nombre?
            </h1>
            <p className="mt-3 text-sm text-stone-400">
              Así te llamarán en tabernas, contratos de sangre y canciones olvidadas.
            </p>

            <div className="mt-10 flex flex-col items-center gap-5">
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    goNext();
                  }
                }}
                placeholder="Escribe tu nombre..."
                className="w-full max-w-md border-b-2 border-[#e2c48f]/50 bg-transparent pb-3 text-center font-display text-3xl font-bold tracking-wider text-amber-100 placeholder:text-stone-600 focus:border-[#ead3a6] focus:outline-none sm:text-4xl"
              />

              <div className="mt-1 flex items-center gap-1" role="radiogroup" aria-label="Cómo te tratan">
                {GENDER_OPTIONS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={gender === g.id}
                    onClick={() => setGender(g.id)}
                    className={`rounded-[3px] border px-4 py-1.5 font-display text-[16px] transition cursor-pointer ${
                      gender === g.id
                        ? "border-[var(--gold)] bg-[rgba(200,163,107,.12)] text-[var(--gold-2)]"
                        : "border-[var(--line-2)] text-stone-400 hover:text-stone-100"
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleRandomName}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-xs text-stone-300 transition hover:border-amber-400/45 hover:text-amber-200 cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5 text-[#e2c48f]" /> Inspirar un nombre
              </button>
            </div>

            <div className="mt-12">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase transition hover:scale-[1.02] cursor-pointer"
              >
                Continuar <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 1: RACE & CLASS ─── */}
        {step === 1 && (
          <div key="step-1" className="w-full space-y-7 text-center animate-fade-in">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#e2c48f]/80">
                {name || "Viajero"}
              </div>
              <h1 className="font-display text-3xl font-bold text-amber-50 sm:text-4xl">
                ¿Qué sangre corre por tus venas y qué senda empuñas?
              </h1>
            </div>

            <div className="grid gap-6 text-left md:grid-cols-2">
              {/* Race */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-stone-400">
                  Tu Linaje ({RACES.length} Razas 5e)
                </div>
                <div className="grid max-h-[38vh] grid-cols-2 gap-2 overflow-y-auto pr-1">
                  {RACES.map((r) => {
                    const active = r.id === raceId;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRaceId(r.id)}
                        className={`rounded-xl border px-3.5 py-2.5 text-left transition backdrop-blur-md cursor-pointer ${
                          active
                            ? "border-[#e2c48f] bg-amber-500/15 text-amber-100"
                            : "border-white/10 bg-black/40 text-stone-300 hover:border-white/25"
                        }`}
                      >
                        <div className="font-display text-sm font-bold">{r.name}</div>
                        <div className="mt-0.5 text-[10px] text-stone-400">
                          {Object.entries(r.bonuses)
                            .map(([k, v]) => `+${v} ${ABILITY_LABELS[k as AbilityKey]?.short || k}`)
                            .join(" · ")}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="pt-1 text-xs leading-relaxed text-stone-400">
                  {selectedRace.description}
                </p>
              </div>

              {/* Class */}
              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.22em] text-stone-400">
                  Tu Vocación ({CLASSES.length} Clases 5e)
                </div>
                <div className="grid max-h-[38vh] grid-cols-2 gap-2 overflow-y-auto pr-1">
                  {CLASSES.map((c) => {
                    const active = c.id === classId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleClassSelect(c.id)}
                        className={`rounded-xl border px-3.5 py-2.5 text-left transition backdrop-blur-md cursor-pointer ${
                          active
                            ? "border-[#e2c48f] bg-amber-500/15 text-amber-100"
                            : "border-white/10 bg-black/40 text-stone-300 hover:border-white/25"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold">{c.name}</span>
                          <span className="font-mono text-[10px] text-amber-300/80">
                            d{c.hitDie}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-stone-400">
                          {c.startingSpells.length > 0 ? "Magia y conjuros" : "Acero y técnica"}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="pt-1 text-xs leading-relaxed text-stone-400">
                  {selectedClass.description}
                </p>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase cursor-pointer"
              >
                Siguiente <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 2: APPEARANCE & ALIGNMENT ─── */}
        {step === 2 && (
          <div key="step-2" className="w-full max-w-2xl space-y-6 text-center animate-fade-in">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#e2c48f]/80">
                Tu Presencia
              </div>
              <h1 className="font-display text-3xl font-bold text-amber-50 sm:text-4xl">
                ¿Cómo eres ante los ojos del mundo?
              </h1>
              <p className="mt-2 text-sm text-stone-400">
                Describe tu aspecto, tus cicatrices o tu porte — o elige rasgos rápidos.
              </p>
            </div>

            <textarea
              rows={3}
              autoFocus
              value={appearance}
              onChange={(e) => setAppearance(e.target.value)}
              placeholder="Ej: Alto y enjuto, capa gris manchada de ceniza, ojos claros y una cicatriz vieja en la mandíbula..."
              className="w-full rounded-2xl border border-white/15 bg-black/45 px-5 py-4 text-center text-base text-amber-50 placeholder:text-stone-600 backdrop-blur-md focus:border-[#e2c48f] focus:outline-none"
            />

            <div className="flex flex-wrap justify-center gap-1.5">
              {APPEARANCE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => appendChip(appearance, chip, setAppearance)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-stone-300 transition hover:border-amber-400/45 hover:text-amber-200 cursor-pointer"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <div className="pt-2">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-stone-400">
                Brújula moral (Alineamiento)
              </div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {ALIGNMENTS.map((al) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => setAlignment(al)}
                    className={`rounded-full border px-3 py-1 text-xs transition cursor-pointer ${
                      alignment === al
                        ? "border-[#e2c48f] bg-amber-500/20 text-amber-100"
                        : "border-white/10 bg-black/35 text-stone-400 hover:border-white/25"
                    }`}
                  >
                    {al}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-3">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase cursor-pointer"
              >
                Siguiente <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 3: BACKGROUND & BACKSTORY ─── */}
        {step === 3 && (
          <div key="step-3" className="w-full max-w-3xl space-y-6 text-center animate-fade-in">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#e2c48f]/80">
                Tu Pasado
              </div>
              <h1 className="font-display text-3xl font-bold text-amber-50 sm:text-4xl">
                ¿Cuál es tu trasfondo?
              </h1>
              <p className="mt-2 text-sm text-stone-400">
                Lo que fuiste antes define tus contactos, tus habilidades y los secretos que el Master usará contra ti.
              </p>
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              {BACKGROUNDS.map((bg) => {
                const active = bg.id === backgroundId;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() => setBackgroundId(bg.id)}
                    className={`rounded-xl border px-3.5 py-2 text-left transition backdrop-blur-md cursor-pointer ${
                      active
                        ? "border-[#e2c48f] bg-amber-500/20 text-amber-100"
                        : "border-white/10 bg-black/40 text-stone-300 hover:border-white/25"
                    }`}
                  >
                    <div className="font-display text-xs font-bold">{bg.name}</div>
                    <div className="text-[10px] text-stone-400">{bg.gold} po iniciales</div>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-stone-400">{selectedBg.description}</p>

            <textarea
              rows={3}
              value={backstory}
              onChange={(e) => setBackstory(e.target.value)}
              placeholder="Cuenta brevemente qué dejaste atrás, a quién le debes lealtad o venganza (opcional)..."
              className="w-full rounded-2xl border border-white/15 bg-black/45 px-5 py-4 text-center text-sm text-amber-50 placeholder:text-stone-600 backdrop-blur-md focus:border-[#e2c48f] focus:outline-none"
            />

            <div className="flex flex-wrap justify-center gap-1.5">
              {BACKSTORY_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => appendChip(backstory, chip, setBackstory)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-stone-300 transition hover:border-amber-400/45 hover:text-amber-200 cursor-pointer"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase cursor-pointer"
              >
                Siguiente <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 4: ABILITY SCORES (5e Medallions) ─── */}
        {step === 4 && (
          <div key="step-4" className="w-full max-w-3xl space-y-7 text-center animate-fade-in">
            <div>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-[#e2c48f]/80">
                Forja de Atributos
              </div>
              <h1 className="font-display text-3xl font-bold text-amber-50 sm:text-4xl">
                ¿Dónde reside tu verdadera fuerza?
              </h1>
              <p className="mt-2 text-sm text-stone-400">
                {selectedRace.name} {selectedClass.name} ·{" "}
                <span className="font-mono text-emerald-300">{previewHp} PG iniciales</span>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
              {ABILITY_KEYS.map((k) => {
                const base = abilities[k];
                const bonus = selectedRace.bonuses[k] || 0;
                const total = finalAbilities[k];
                const mod = abilityModifier(total);
                return (
                  <div
                    key={k}
                    className="flex flex-col items-center rounded-2xl border border-[#e2c48f]/30 bg-black/50 px-3 py-4 backdrop-blur-md"
                  >
                    <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#e2c48f]">
                      {ABILITY_LABELS[k].short}
                    </div>
                    <div className="mt-1 font-display text-3xl font-bold text-amber-50">
                      {total}
                    </div>
                    <div className="font-mono text-xs font-semibold text-emerald-300">
                      {formatMod(mod)}
                    </div>
                    {bonus > 0 && (
                      <div className="mt-0.5 text-[10px] text-amber-300/75">
                        ({base} +{bonus})
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAbilities((prev) => ({
                            ...prev,
                            [k]: Math.max(6, prev[k] - 1),
                          }))
                        }
                        className="h-6 w-6 rounded-full border border-white/15 bg-white/5 text-xs text-stone-300 hover:border-amber-400 hover:text-white cursor-pointer"
                      >
                        -
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAbilities((prev) => ({
                            ...prev,
                            [k]: Math.min(18, prev[k] + 1),
                          }))
                        }
                        className="h-6 w-6 rounded-full border border-white/15 bg-white/5 text-xs text-stone-300 hover:border-amber-400 hover:text-white cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={handleRollStats}
                className="brass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-amber-200 hover:brightness-115 cursor-pointer"
              >
                <Dices className="h-3.5 w-3.5" /> Tirar dados (4d6)
              </button>
              <button
                type="button"
                onClick={() => setAbilities({ ...selectedClass.defaultArray })}
                className="rounded-full border border-white/15 bg-black/40 px-4 py-2 text-xs text-stone-300 hover:border-amber-400/40 hover:text-amber-100 cursor-pointer"
              >
                Reparto estándar de {selectedClass.name}
              </button>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase cursor-pointer"
              >
                Ahora define el mundo <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 5: THE WORLD (Act II — Grounded & Sober) ─── */}
        {step === 5 && (
          <div key="step-5" className="w-full max-w-3xl space-y-6 animate-fade-in">
            <div className="text-center">
              <div className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.25em] text-stone-400">
                <Compass className="h-3.5 w-3.5 text-[#c8a36b]" /> El Escenario
              </div>
              <h1 className="font-display text-2xl font-bold text-stone-100 sm:text-3xl">
                ¿En qué mundo comienza tu historia?
              </h1>
              <p className="mt-1.5 text-sm text-stone-400">
                Elige una ambientación lista para jugar o detalla tu propio mundo desde cero.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {SETTING_PRESETS.map((preset) => {
                const active = settingPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetSelect(preset.id)}
                    className={`rounded-xl border p-4 text-left transition backdrop-blur-md cursor-pointer ${
                      active
                        ? "border-amber-400/70 bg-amber-500/10"
                        : "border-white/10 bg-black/45 hover:border-white/25"
                    }`}
                  >
                    <div className="font-display text-sm font-bold text-amber-100">
                      {preset.name}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-stone-400">
                      {preset.summary}
                    </p>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setSettingPresetId("custom")}
                className={`rounded-xl border border-dashed p-4 text-left transition sm:col-span-2 backdrop-blur-md cursor-pointer ${
                  settingPresetId === "custom"
                    ? "border-amber-400/75 bg-amber-500/10"
                    : "border-white/20 bg-black/40 hover:border-white/35"
                }`}
              >
                <div className="font-display text-sm font-bold text-amber-200">
                  + Mundo Personalizado
                </div>
                <p className="mt-1 text-xs text-stone-400">
                  Detalla el nombre de tu mundo, el lugar exacto donde empiezas, facciones y escena inicial.
                </p>
              </button>
            </div>

            {settingPresetId === "custom" && (
              <div className="grid gap-3 rounded-2xl border border-white/12 bg-black/55 p-4 backdrop-blur-md sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">
                    Nombre del mundo
                  </label>
                  <input
                    type="text"
                    value={customSetting}
                    onChange={(e) => setCustomSetting(e.target.value)}
                    placeholder="Ej: Tierras de Ceniza / Reino de Valen"
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">
                    Lugar exacto donde empiezas
                  </label>
                  <input
                    type="text"
                    value={customStartingLocation}
                    onChange={(e) => setCustomStartingLocation(e.target.value)}
                    placeholder="Ej: Puerto Neblina, Taberna del Ancla Rota"
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-stone-400">
                    Detalles del mundo (facciones, ambiente, conflictos)
                  </label>
                  <textarea
                    rows={2}
                    value={customWorldSummary}
                    onChange={(e) => setCustomWorldSummary(e.target.value)}
                    placeholder="Cómo es el mundo, quién manda, qué peligro acecha..."
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] text-stone-400">
                    Escena de apertura
                  </label>
                  <textarea
                    rows={2}
                    value={customOpeningHook}
                    onChange={(e) => setCustomOpeningHook(e.target.value)}
                    placeholder="¿Qué está pasando en el primer minuto de tu campaña?"
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-2 text-sm text-stone-100 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={goNext}
                className="brass-button inline-flex items-center gap-2 rounded-full px-8 py-3 font-display text-sm font-bold tracking-widest uppercase cursor-pointer"
              >
                Último paso <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ─── STEP 6: CAMPAIGN TITLE, TONE & LAUNCH ─── */}
        {step === 6 && (
          <div key="step-6" className="w-full max-w-2xl space-y-6 animate-fade-in">
            <div className="text-center">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.25em] text-stone-400">
                La Crónica
              </div>
              <h1 className="font-display text-2xl font-bold text-stone-100 sm:text-3xl">
                Bautiza tu campaña y ajusta las reglas
              </h1>
            </div>

            <div className="space-y-4 rounded-2xl border border-white/12 bg-black/50 p-6 backdrop-blur-md">
              <div>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  Nombre de la campaña
                </label>
                <input
                  type="text"
                  autoFocus
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !submitting) {
                      e.preventDefault();
                      void handleCreate();
                    }
                  }}
                  placeholder="Ej: Crónica de Sangre y Ceniza"
                  className="w-full rounded-xl border border-white/15 bg-black/50 px-4 py-3 font-display text-lg font-bold text-amber-100 focus:border-[#e2c48f] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] text-stone-400">
                    <Flame className="h-3.5 w-3.5 text-amber-400" /> Tono
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as CampaignTone)}
                    className="w-full rounded-xl border border-white/15 bg-[#0f1114] px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="grimdark">Grimdark (Oscuro)</option>
                    <option value="villain_conquest">Villano / Conquista</option>
                    <option value="classic_fantasy">Fantasía Clásica</option>
                    <option value="political_intrigue">Intriga Política</option>
                    <option value="dark_comedy">Humor Negro</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] text-stone-400">
                    <Skull className="h-3.5 w-3.5 text-rose-400" /> Letalidad
                  </label>
                  <select
                    value={lethality}
                    onChange={(e) => setLethality(e.target.value as CampaignLethality)}
                    className="w-full rounded-xl border border-white/15 bg-[#0f1114] px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="heroic">Heroica</option>
                    <option value="balanced">Equilibrada (5e)</option>
                    <option value="brutal">Mortal</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] text-stone-400">
                    <Sparkles className="h-3.5 w-3.5 text-purple-400" /> Crudeza
                  </label>
                  <select
                    value={contentRating}
                    onChange={(e) => setContentRating(e.target.value as ContentRating)}
                    className="w-full rounded-xl border border-white/15 bg-[#0f1114] px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="unfiltered_fade">Pudorosa: sexo con fundido a negro</option>
                    <option value="standard">Estándar: sexo sensual, sin detalle gráfico</option>
                    <option value="mature_dark">Madura (PEGI 18): carnal y visceral</option>
                    <option value="unfiltered">Sin filtros (+18): sexo y gore explícitos</option>
                  </select>
                </div>
              </div>

              {/* Compact Hero Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Swords className="h-4 w-4 text-[#e2c48f]" />
                  <span className="font-display font-bold text-amber-100">
                    {name.trim() || "Kaelen Vane"}
                  </span>
                  <span className="text-stone-400">
                    · {selectedRace.name} {selectedClass.name} ({selectedBg.name})
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="text-emerald-300">{previewHp} PG</span>
                  <span className="flex items-center gap-0.5 text-amber-200">
                    <Shield className="h-3 w-3" /> {alignment}
                  </span>
                </div>
              </div>

              {/* Deep World Forge & World Scale Selector */}
              <div className="space-y-3 rounded-xl border border-amber-400/25 bg-black/40 p-4 text-xs">
                <label className="flex cursor-pointer items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-amber-200">
                      Forja Profunda del Mundo (Recomendado)
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-400">
                      Pre-genera ciudades con gobernadores y mercados fijos, PNJs con fichas y bolsillos reales, compañeros, misiones ocultas y relojes vivos antes de empezar.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={deepForge}
                    onChange={(e) => setDeepForge(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-amber-400"
                  />
                </label>

                {deepForge && (
                  <div className="space-y-2 border-t border-amber-500/15 pt-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold uppercase tracking-wider text-stone-300">
                        Tamaño del Mundo
                      </span>
                      <span className="font-mono text-[10px] text-amber-300/90">
                        Forjado estimado: {WORLD_SCALE_PROFILES[worldScale].estimatedTime}
                      </span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {WORLD_SCALE_LIST.map((sc) => {
                        const active = worldScale === sc.id;
                        return (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => setWorldScale(sc.id)}
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              active
                                ? "border-[#e2c48f] bg-amber-500/15"
                                : "border-white/10 bg-black/35 hover:border-amber-400/35 hover:bg-white/[0.04]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display text-xs font-bold text-amber-100">
                                {sc.label}
                              </span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  sc.id === "realistic"
                                    ? "bg-rose-500/20 text-rose-200 border border-rose-500/30"
                                    : active
                                      ? "bg-amber-400/25 text-amber-100"
                                      : "bg-white/10 text-stone-300"
                                }`}
                              >
                                {sc.badge} · {sc.durationHint}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1.5 font-mono text-[10px] text-amber-200/85">
                              <span>{sc.locationsRange}</span>
                              <span>·</span>
                              <span>{sc.npcsRange}</span>
                            </div>
                            <p className="mt-1 text-[10px] leading-snug text-stone-400">
                              {sc.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/45 bg-rose-500/15 px-4 py-2.5 text-center text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="text-center">
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreate}
                className="brass-button inline-flex items-center gap-2 rounded-full px-9 py-3.5 font-display text-sm font-bold tracking-widest uppercase transition hover:scale-[1.02] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Forjando crónica...
                  </>
                ) : (
                  <>
                    Comenzar la Crónica <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Subtle Cinematic Progress Thread at the Bottom */}
      <footer className="relative z-10 flex items-center justify-center gap-2 px-6 py-5">
        {STEP_META.map((m, idx) => (
          <button
            key={m.roman}
            type="button"
            onClick={() => setStep(idx)}
            title={`${m.roman}. ${m.label}`}
            className="group flex items-center gap-2 py-1 cursor-pointer"
          >
            <span
              className={`block h-1.5 rounded-full transition-all duration-300 ${
                idx === step
                  ? "w-9 bg-[#e2c48f]"
                  : idx < step
                    ? "w-4 bg-[#e2c48f]/45 group-hover:bg-[#e2c48f]/70"
                    : "w-3 bg-white/15 group-hover:bg-white/30"
              }`}
            />
          </button>
        ))}
      </footer>
      </>
      )}
    </div>
  );
}
