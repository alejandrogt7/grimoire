"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Backpack,
  BookOpen,
  Brain,
  Compass,
  Eye,
  FastForward,
  Flame,
  Heart,
  MapPin,
  MessageSquare,
  MessageSquareQuote,
  Plus,
  ScrollText,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { getSettlementModifiers } from "@/lib/simulation";
import {
  FORGOTTEN_REALMS_CALENDAR,
  FORGOTTEN_REALMS_DEITIES,
  FORGOTTEN_REALMS_ERA,
  FORGOTTEN_REALMS_FACTIONS,
} from "@/lib/forgottenRealms";
import { NpcRelationshipMeters } from "./NpcRelationshipMeters";
import { WorldMapCanvas } from "./WorldMapCanvas";
import { sfxAudio } from "@/lib/sfxAudio";
import {
  CampaignBundle,
  CampaignLethality,
  CampaignTone,
  ChapterRecord,
  ContentRating,
  InventoryItem,
  LocationRecord,
  NpcRecord,
  QuestRecord,
  Spell,
} from "@/types/game";

export type CompendiumCategory =
  | "all"
  | "npcs"
  | "locations"
  | "map"
  | "rumors"
  | "quests"
  | "items"
  | "spells"
  | "chapters"
  | "faerun"
  | "dm";

type WikiEntry =
  | { id: string; kind: "npc"; title: string; subtitle: string; searchBlob: string; data: NpcRecord }
  | { id: string; kind: "location"; title: string; subtitle: string; searchBlob: string; data: LocationRecord }
  | { id: string; kind: "quest"; title: string; subtitle: string; searchBlob: string; data: QuestRecord }
  | { id: string; kind: "item"; title: string; subtitle: string; searchBlob: string; data: InventoryItem }
  | { id: string; kind: "spell"; title: string; subtitle: string; searchBlob: string; data: Spell }
  | { id: string; kind: "chapter"; title: string; subtitle: string; searchBlob: string; data: ChapterRecord };

interface CompendiumModalProps {
  open: boolean;
  initialCategory?: CompendiumCategory;
  bundle: CampaignBundle;
  busy: boolean;
  onClose: () => void;
  onWorldTick: (steps?: number) => void;
  onRecruitNpc: (npcId: string) => void;
  onAttackNpc: (npcId: string) => void;
  onAddNpcMemory: (npcId: string, text: string) => void;
  onCreateChapter: () => void;
  onForgeNextChronicle?: () => void;
  onUpdateMeta: (patch: {
    tone?: CampaignTone;
    lethality?: CampaignLethality;
    contentRating?: ContentRating;
    dmNotes?: string;
  }) => void;
  onInsertAction: (text: string) => void;
  onToggleEquip: (itemId: string) => void;
  onUseConsumable: (itemId: string) => void;
  onBuyItem?: (itemName: string, priceGold: number, note?: string) => void;
  onSellItem?: (itemId: string, priceGold: number) => void;
}

export function CompendiumModal({
  open,
  initialCategory = "all",
  bundle,
  busy,
  onClose,
  onWorldTick,
  onRecruitNpc,
  onAttackNpc,
  onAddNpcMemory,
  onCreateChapter,
  onForgeNextChronicle,
  onUpdateMeta,
  onInsertAction,
  onToggleEquip,
  onUseConsumable,
  onBuyItem,
  onSellItem,
}: CompendiumModalProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CompendiumCategory>(initialCategory);
  const [regionFilter, setRegionFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [dmNotesDraft, setDmNotesDraft] = useState(bundle.campaign.dmNotes);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setCategory(initialCategory);
      setDmNotesDraft(bundle.campaign.dmNotes);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, initialCategory, bundle.campaign.dmNotes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const discoveredNpcs = useMemo(
    () => bundle.npcs.filter((n) => n.statblock?.discovered !== false),
    [bundle.npcs]
  );
  const discoveredLocations = useMemo(
    () => bundle.locations.filter((l) => l.discovered !== false),
    [bundle.locations]
  );
  const hiddenNpcCount = bundle.npcs.length - discoveredNpcs.length;
  const hiddenLocCount = bundle.locations.length - discoveredLocations.length;

  const visibleQuests = useMemo(
    () => bundle.quests.filter((q) => q.status !== "unoffered" && q.status !== "declined"),
    [bundle.quests]
  );

  const allEntries = useMemo<WikiEntry[]>(() => {
    return [
      ...discoveredNpcs.map((n) => ({
        id: `npc:${n.id}`,
        kind: "npc" as const,
        title: n.name,
        subtitle: `${n.title} · ${n.location || "Desconocido"}`,
        searchBlob: `${n.name} ${n.title} ${n.location} ${(n.memories || []).map((m) => m.summary).join(" ")}`.toLowerCase(),
        data: n,
      })),
      ...discoveredLocations.map((l) => ({
        id: `loc:${l.id}`,
        kind: "location" as const,
        title: l.name,
        subtitle: `${l.populationSize} · Rep ${l.reputation}`,
        searchBlob: `${l.name} ${l.region} ${l.description} ${l.governor || ""} ${l.economy || ""} ${(l.factions || []).join(" ")} ${(l.rumors || []).map((r) => r.text).join(" ")}`.toLowerCase(),
        data: l,
      })),
      ...visibleQuests.map((q) => ({
        id: `quest:${q.id}`,
        kind: "quest" as const,
        title: q.title,
        subtitle:
          q.status === "offered"
            ? "Misión ofrecida · decide si aceptas"
            : `Misión · ${q.status}`,
        searchBlob: `${q.title} ${q.description} ${q.status}`.toLowerCase(),
        data: q,
      })),
      ...bundle.character.inventory.map((i) => ({
        id: `item:${i.id}`,
        kind: "item" as const,
        title: i.name,
        subtitle: `${i.type}${i.equipped ? " · Equipado" : ""}${i.quantity > 1 ? ` x${i.quantity}` : ""}`,
        searchBlob: `${i.name} ${i.type} ${i.description} ${i.damageDice || ""}`.toLowerCase(),
        data: i,
      })),
      ...bundle.character.spells.map((s) => ({
        id: `spell:${s.id}`,
        kind: "spell" as const,
        title: s.name,
        subtitle: `${s.level === 0 ? "Truco" : `Nv.${s.level}`} · ${s.school}`,
        searchBlob: `${s.name} ${s.school} ${s.description}`.toLowerCase(),
        data: s,
      })),
      ...(bundle.chapters || []).map((ch) => ({
        id: `chap:${ch.id}`,
        kind: "chapter" as const,
        title: ch.title,
        subtitle: ch.inWorldTime || `Capítulo ${ch.chapterNumber}`,
        searchBlob: `${ch.title} ${ch.summary}`.toLowerCase(),
        data: ch,
      })),
    ];
  }, [bundle]);

  const discoveredRegions = useMemo(() => {
    const set = new Set<string>();
    for (const loc of discoveredLocations) {
      if (loc.region?.trim()) set.add(loc.region.trim());
    }
    return Array.from(set).sort();
  }, [discoveredLocations]);

  const allRumors = useMemo(() => {
    const out: Array<{ location: string; text: string; heat: 1 | 2 | 3 }> = [];
    for (const loc of discoveredLocations) {
      for (const r of loc.rumors || []) {
        out.push({ location: loc.name, text: r.text, heat: r.heat || 1 });
      }
    }
    return out;
  }, [discoveredLocations]);

  const locRegionByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const loc of discoveredLocations) {
      if (loc.region?.trim()) map.set(loc.name.toLowerCase(), loc.region.trim());
    }
    return map;
  }, [discoveredLocations]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allEntries.filter((e) => {
      if (category !== "all" && category !== "dm") {
        if (category === "npcs" && e.kind !== "npc") return false;
        if (category === "locations" && e.kind !== "location") return false;
        if (category === "quests" && e.kind !== "quest") return false;
        if (category === "items" && e.kind !== "item") return false;
        if (category === "spells" && e.kind !== "spell") return false;
        if (category === "chapters" && e.kind !== "chapter") return false;
      }
      if (regionFilter !== "all" && (category === "locations" || category === "npcs")) {
        if (e.kind === "location" && (e.data.region?.trim() || "") !== regionFilter) {
          return false;
        }
        if (e.kind === "npc") {
          const npcReg = locRegionByName.get((e.data.location || "").toLowerCase()) || "";
          if (npcReg !== regionFilter) return false;
        }
      }
      if (!q) return true;
      return e.searchBlob.includes(q);
    });
  }, [allEntries, category, query, regionFilter, locRegionByName]);

  const selectedEntry = useMemo(() => {
    if (selectedId) {
      const found = filteredEntries.find((e) => e.id === selectedId);
      if (found) return found;
    }
    return filteredEntries[0] || null;
  }, [filteredEntries, selectedId]);

  if (!open) return null;

  const isForgottenRealms =
    bundle.campaign.setting.toLowerCase().includes("reinos olvidados") ||
    bundle.campaign.setting.toLowerCase().includes("faer");

  const tabs: Array<{ key: CompendiumCategory; label: string; icon: React.ReactNode }> = [
    { key: "all", label: "Todo", icon: <Sparkles className="h-3.5 w-3.5" /> },
    { key: "npcs", label: `PNJs (${discoveredNpcs.length})`, icon: <Users className="h-3.5 w-3.5" /> },
    { key: "locations", label: `Ciudades (${discoveredLocations.length})`, icon: <Compass className="h-3.5 w-3.5" /> },
    { key: "map", label: "Mapa", icon: <MapPin className="h-3.5 w-3.5" /> },
    { key: "rumors", label: `Rumores (${allRumors.length})`, icon: <MessageSquareQuote className="h-3.5 w-3.5" /> },
    { key: "quests", label: `Misiones (${visibleQuests.length})`, icon: <ScrollText className="h-3.5 w-3.5" /> },
    { key: "items", label: `Equipo (${bundle.character.inventory.length})`, icon: <Backpack className="h-3.5 w-3.5" /> },
    { key: "spells", label: `Magia (${bundle.character.spells.length})`, icon: <Flame className="h-3.5 w-3.5" /> },
    { key: "chapters", label: `Crónica (${bundle.chapters?.length || 0})`, icon: <BookOpen className="h-3.5 w-3.5" /> },
    ...(isForgottenRealms
      ? [{ key: "faerun" as const, label: "Atlas Faerûn", icon: <MapPin className="h-3.5 w-3.5" /> }]
      : []),
    { key: "dm", label: "Master", icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
  ];

  const badgeForKind = (kind: WikiEntry["kind"]) => {
    switch (kind) {
      case "npc":
        return "text-amber-300 bg-amber-500/15 border-amber-400/30";
      case "location":
        return "text-sky-300 bg-sky-500/15 border-sky-400/30";
      case "quest":
        return "text-emerald-300 bg-emerald-500/15 border-emerald-400/30";
      case "item":
        return "text-purple-300 bg-purple-500/15 border-purple-400/30";
      case "spell":
        return "text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-400/30";
      case "chapter":
        return "text-orange-200 bg-orange-500/15 border-orange-400/30";
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-strong flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-[5px] border-t-[var(--gold-dim)]"
      >
        {/* Top Search Bar */}
        <div className="flex items-center gap-3 border-b border-amber-400/20 px-5 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[#e2c48f]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (category === "dm") setCategory("all");
            }}
            placeholder="Buscar PNJs, ciudades, rumores, objetos, conjuros, misiones..."
            className="flex-1 bg-transparent text-base text-amber-50 placeholder:text-stone-500 focus:outline-none"
          />
          <kbd className="hidden rounded-md border border-amber-500/30 bg-black/40 px-2 py-0.5 font-mono text-[11px] text-amber-200/80 sm:inline">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-white/10 hover:text-amber-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/15 bg-black/25 px-5 py-2.5">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tb) => (
              <button
                key={tb.key}
                type="button"
                onClick={() => setCategory(tb.key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  category === tb.key
                    ? "brass-button font-bold"
                    : "border border-amber-500/20 bg-white/[0.03] text-stone-300 hover:border-amber-400/45 hover:text-amber-100"
                }`}
              >
                {tb.icon}
                {tb.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => onWorldTick(2)}
              className="brass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-amber-200 hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              <FastForward className="h-3.5 w-3.5" /> Simular mundo
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onCreateChapter}
              className="brass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-amber-200 hover:brightness-110 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Archivar capítulo
            </button>
            {onForgeNextChronicle && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onClose();
                  onForgeNextChronicle();
                }}
                title="Archiva este arco y forja una nueva Crónica (Arco II, III...) conservando tu personaje, nivel, equipo y compañeros"
                className="brass-button inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" /> Siguiente Crónica
              </button>
            )}
            {(hiddenLocCount > 0 || hiddenNpcCount > 0) && (
              <span
                title="El mundo tiene regiones y personajes ya existentes que descubrirás al explorar"
                className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] text-stone-400"
              >
                Sin explorar: {hiddenLocCount} lug. · {hiddenNpcCount} PNJs
              </span>
            )}
          </div>
        </div>

        {/* Region Filter Strip (for Large / Realistic multi-region worlds) */}
        {(category === "locations" || category === "npcs") && discoveredRegions.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-amber-400/10 bg-black/35 px-5 py-2 text-[11px]">
            <span className="mr-1 font-semibold uppercase tracking-wider text-stone-400">
              Región:
            </span>
            <button
              type="button"
              onClick={() => setRegionFilter("all")}
              className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                regionFilter === "all"
                  ? "bg-amber-400/25 font-bold text-amber-100 border border-amber-400/45"
                  : "border border-white/10 bg-white/[0.03] text-stone-400 hover:text-amber-100"
              }`}
            >
              Todas ({discoveredRegions.length})
            </button>
            {discoveredRegions.map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                  regionFilter === reg
                    ? "bg-amber-400/25 font-bold text-amber-100 border border-amber-400/45"
                    : "border border-white/10 bg-white/[0.03] text-stone-400 hover:text-amber-100"
                }`}
              >
                {reg}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        {category === "map" ? (
          <div className="flex-1 overflow-y-auto p-6">
            <WorldMapCanvas
              locations={discoveredLocations}
              hiddenCount={hiddenLocCount}
              currentLocation={bundle.campaign.currentLocation}
              onTravelTo={(dest) => {
                onInsertAction(`Emprendo viaje por el camino hacia ${dest}.`);
                onClose();
              }}
            />
          </div>
        ) : category === "rumors" ? (
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className="border-b border-amber-500/20 pb-3">
              <h2 className="font-display text-xl font-bold text-[#ead3a6]">
                Diario de Rumores y Pistas
              </h2>
              <p className="mt-0.5 text-xs text-stone-400">
                Susurros escuchados en tabernas, mercados y caminos. Tú decides si tirar del hilo o ignorarlos.
              </p>
            </div>
            {allRumors.length === 0 ? (
              <p className="text-xs text-stone-500">
                Aún no has recogido rumores. Pregunta en tabernas o escucha conversaciones locales.
              </p>
            ) : (
              <div className="space-y-2.5">
                {allRumors.map((r, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/20 bg-black/35 p-4 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-amber-300">{r.location}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            r.heat === 3
                              ? "bg-rose-500/20 text-rose-200"
                              : r.heat === 2
                                ? "bg-amber-500/20 text-amber-200"
                                : "bg-white/10 text-stone-300"
                          }`}
                        >
                          {r.heat === 3
                            ? "Notoriedad regional"
                            : r.heat === 2
                              ? "En boca de todos"
                              : "Susurro local"}
                        </span>
                      </div>
                      <p className="italic text-stone-200">“{r.text}”</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onInsertAction(`Investigo el rumor que escuché en ${r.location}: "${r.text}"`);
                        onClose();
                      }}
                      className="brass-pill shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:brightness-110 cursor-pointer"
                    >
                      Investigar pista
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : category === "faerun" ? (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="border-b border-amber-500/20 pb-4">
              <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-amber-300">
                Enciclopedia Oficial de Faerûn · 5e
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#ead3a6]">
                Los Reinos Olvidados
              </h2>
              <p className="mt-1 text-xs text-stone-300">{FORGOTTEN_REALMS_ERA}</p>
            </div>

            <div>
              <h3 className="mb-2.5 font-display text-sm font-bold uppercase tracking-wider text-amber-300">
                Facciones Canónicas de la Costa de la Espada ({FORGOTTEN_REALMS_FACTIONS.length})
              </h3>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {FORGOTTEN_REALMS_FACTIONS.map((f) => (
                  <div key={f.name} className="rounded-2xl border border-white/10 bg-black/35 p-3.5 text-xs">
                    <div className="font-display font-bold text-amber-100">{f.name}</div>
                    <div className="mt-0.5 text-[10px] text-amber-300/80">{f.alignment} · {f.symbol}</div>
                    <p className="mt-1.5 text-stone-300">{f.goal}</p>
                    <div className="mt-1.5 text-[10px] text-stone-400">Sede: {f.headquarters}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2.5 font-display text-sm font-bold uppercase tracking-wider text-amber-300">
                Panteón de Faerûn ({FORGOTTEN_REALMS_DEITIES.length} Deidades)
              </h3>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {FORGOTTEN_REALMS_DEITIES.map((d) => (
                  <div key={d.name} className="rounded-xl border border-white/10 bg-black/35 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-amber-200">{d.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] text-stone-300">{d.alignment}</span>
                    </div>
                    <div className="text-[10px] italic text-stone-400">{d.title}</div>
                    <p className="mt-1 text-[11px] text-stone-300">{d.portfolio}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/20 bg-black/35 p-4 text-xs">
              <div className="mb-2 font-display text-xs font-bold uppercase tracking-wider text-amber-300">
                Calendario de Harptos (12 meses de 30 días + 5 fiestas)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FORGOTTEN_REALMS_CALENDAR.map((m, idx) => (
                  <span key={m} className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-stone-200">
                    {idx + 1}. {m}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : category === "dm" ? (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#f2d08b]">
                <Eye className="h-5 w-5" /> Pantalla del Master y Relojes del Mundo
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-stone-400">Tono</label>
                  <select
                    value={bundle.campaign.tone}
                    onChange={(e) =>
                      onUpdateMeta({ tone: e.target.value as CampaignTone })
                    }
                    className="w-full rounded-xl border border-amber-500/25 bg-black/50 px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="grimdark">Grimdark</option>
                    <option value="villain_conquest">Villano / Conquista</option>
                    <option value="classic_fantasy">Fantasía Clásica</option>
                    <option value="political_intrigue">Intriga Política</option>
                    <option value="dark_comedy">Humor Negro</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-stone-400">Letalidad</label>
                  <select
                    value={bundle.campaign.lethality}
                    onChange={(e) =>
                      onUpdateMeta({ lethality: e.target.value as CampaignLethality })
                    }
                    className="w-full rounded-xl border border-amber-500/25 bg-black/50 px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="heroic">Heroica</option>
                    <option value="balanced">Equilibrada</option>
                    <option value="brutal">Mortal</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-stone-400">Crudeza</label>
                  <select
                    value={bundle.campaign.contentRating}
                    onChange={(e) =>
                      onUpdateMeta({ contentRating: e.target.value as ContentRating })
                    }
                    className="w-full rounded-xl border border-amber-500/25 bg-black/50 px-3 py-2 text-xs text-stone-100"
                  >
                    <option value="unfiltered_fade">Pudorosa: sexo con fundido a negro</option>
                    <option value="standard">Estándar: sexo sensual, sin detalle gráfico</option>
                    <option value="mature_dark">Madura (PEGI 18): carnal y visceral</option>
                    <option value="unfiltered">Sin filtros (+18): sexo y gore explícitos</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-stone-400">
                  Directrices y memoria privada del DM
                </label>
                <textarea
                  rows={6}
                  value={dmNotesDraft}
                  onChange={(e) => setDmNotesDraft(e.target.value)}
                  className="w-full rounded-xl border border-amber-500/25 bg-black/45 p-3 text-xs text-stone-200 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onUpdateMeta({ dmNotes: dmNotesDraft })}
                  className="brass-button mt-2 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Guardar directrices
                </button>
              </div>

              {bundle.clocks.filter((c) => !c.hidden).length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-rose-300">
                    Relojes de Amenaza Activos
                  </div>
                  {bundle.clocks
                    .filter((c) => !c.hidden)
                    .map((cl) => (
                      <div
                        key={cl.id}
                        className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3"
                      >
                        <div className="flex justify-between text-xs font-bold text-rose-200">
                          <span>{cl.title}</span>
                          <span className="font-mono">
                            {cl.filled}/{cl.segments}
                          </span>
                        </div>
                        <div className="mt-1.5 flex gap-1">
                          {Array.from({ length: cl.segments }).map((_, i) => (
                            <div
                              key={i}
                              className={`h-2 flex-1 rounded-sm ${
                                i < cl.filled ? "bg-rose-500" : "bg-stone-800"
                              }`}
                            />
                          ))}
                        </div>
                        {cl.description && (
                          <p className="mt-1 text-xs text-stone-400">{cl.description}</p>
                        )}
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid flex-1 overflow-hidden md:grid-cols-[310px_1fr]">
            {/* Left Results List */}
            <div className="overflow-y-auto border-r border-amber-400/15 bg-black/20 p-3 space-y-1.5">
              {filteredEntries.length === 0 ? (
                <div className="py-12 text-center text-xs text-stone-500">
                  No se encontró ninguna entrada en tu compendio.
                </div>
              ) : (
                filteredEntries.map((entry) => {
                  const active = selectedEntry?.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setSelectedId(entry.id)}
                      className={`w-full rounded-xl border p-2.5 text-left transition cursor-pointer ${
                        active
                          ? "border-amber-400/55 bg-amber-500/15"
                          : "border-transparent bg-white/[0.02] hover:border-amber-500/25 hover:bg-white/[0.05]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-amber-100">
                          {entry.title}
                        </span>
                        <span
                          className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${badgeForKind(entry.kind)}`}
                        >
                          {entry.kind}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-stone-400">
                        {entry.subtitle}
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Wiki Article Inspector */}
            <div className="overflow-y-auto p-6">
              {!selectedEntry ? (
                <div className="flex h-full items-center justify-center text-sm text-stone-500">
                  Selecciona una entrada del compendio para ver su ficha completa.
                </div>
              ) : selectedEntry.kind === "npc" ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-500/20 pb-4">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-[#ead3a6]">
                        {selectedEntry.data.name}
                      </h2>
                      <p className="text-sm text-stone-400">
                        {selectedEntry.data.title} ·{" "}
                        <span
                          className={
                            selectedEntry.data.status === "dead"
                              ? "text-rose-400 font-semibold"
                              : "text-emerald-300"
                          }
                        >
                          {selectedEntry.data.status === "dead" ? "Muerto" : "Vivo"}
                        </span>{" "}
                        · {selectedEntry.data.location || "Ubicación desconocida"}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onInsertAction(`Me acerco a hablar con ${selectedEntry.data.name}: `);
                          onClose();
                        }}
                        className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5" /> Hablar
                      </button>
                      {selectedEntry.data.status === "alive" && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              onRecruitNpc(selectedEntry.data.id);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Reclutar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              onAttackNpc(selectedEntry.data.id);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 cursor-pointer"
                          >
                            <Swords className="h-3.5 w-3.5" /> Atacar
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Visual 4-Axis Relationship Meters (❤️ Amor, 🛡️ Lealtad, 👑 Respeto, 💀 Miedo) */}
                  <NpcRelationshipMeters npc={selectedEntry.data} />

                  {/* Progressive Knowledge: Combat Stats ONLY revealed after fighting or recruiting! */}
                  {(() => {
                    const npc = selectedEntry.data;
                    const isCompanion = bundle.companions.some(
                      (c) => c.name.toLowerCase() === npc.name.toLowerCase()
                    );
                    const knowsCombat =
                      npc.statblock?.combatStatsRevealed ||
                      npc.status === "dead" ||
                      isCompanion;
                    const knowsDeep =
                      npc.statblock?.insightsRevealed ||
                      isCompanion ||
                      npc.trust >= 25 ||
                      (npc.affection ?? 0) >= 25 ||
                      (npc.memories?.length ?? 0) >= 3;

                    return (
                      <>
                        {knowsCombat ? (
                          <div className="rounded-2xl border border-amber-500/20 bg-black/30 p-4">
                            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                              Capacidad de Combate Observada ({npc.statblock?.role || "PNJ"})
                            </div>
                            <div className="flex flex-wrap gap-4 font-mono text-xs text-stone-200">
                              <span className="flex items-center gap-1 text-rose-300">
                                <Heart className="h-3.5 w-3.5" />{" "}
                                {npc.statblock?.currentHp ?? 11}/
                                {npc.statblock?.maxHp ?? 11} PG
                              </span>
                              <span className="flex items-center gap-1 text-amber-300">
                                <Shield className="h-3.5 w-3.5" /> CA{" "}
                                {npc.statblock?.ac ?? 11}
                              </span>
                              <span className="flex items-center gap-1">
                                <Swords className="h-3.5 w-3.5 text-amber-400" /> +
                                {npc.statblock?.attackBonus ?? 2} (
                                {npc.statblock?.damageDice ?? "1d6"})
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-stone-400">
                            <strong className="text-stone-300">Capacidad de combate desconocida:</strong>{" "}
                            solo conocerás su fuerza real si luchas a su lado o contra él.
                          </div>
                        )}

                        {npc.statblock?.appearance && (
                          <div className="rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                              Aspecto que has observado
                            </div>
                            <p className="mt-1 text-stone-200">{npc.statblock.appearance}</p>
                          </div>
                        )}

                        {knowsDeep ? (
                          <div className="space-y-3">
                            {(npc.statblock?.personality ||
                              npc.statblock?.likes?.length ||
                              npc.statblock?.topics?.length ||
                              npc.statblock?.dislikes?.length) && (
                              <div className="grid gap-2.5 rounded-2xl border border-white/10 bg-black/30 p-4 text-xs sm:grid-cols-2">
                                {npc.statblock?.personality && (
                                  <div className="sm:col-span-2">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                      Carácter descubierto
                                    </div>
                                    <p className="mt-1 text-stone-200">
                                      {npc.statblock.personality}
                                    </p>
                                  </div>
                                )}
                                {npc.statblock?.likes?.length ? (
                                  <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                                      Sabes que valora
                                    </div>
                                    <p className="mt-1 text-stone-300">
                                      {npc.statblock.likes.join(" · ")}
                                    </p>
                                  </div>
                                ) : null}
                                {npc.statblock?.dislikes?.length ? (
                                  <div>
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                                      Sabes que detesta
                                    </div>
                                    <p className="mt-1 text-stone-300">
                                      {npc.statblock.dislikes.join(" · ")}
                                    </p>
                                  </div>
                                ) : null}
                                {npc.statblock?.topics?.length && ((npc.affection ?? 0) >= 26 || isCompanion) ? (
                                  <div className="sm:col-span-2">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                                      Disfruta hablando de
                                    </div>
                                    <p className="mt-1 text-stone-300">{npc.statblock.topics.join(" · ")}</p>
                                  </div>
                                ) : null}
                                {npc.statblock?.intimacy && (npc.affection ?? 0) >= 58 ? (
                                  <div className="sm:col-span-2">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                                      En la intimidad
                                    </div>
                                    <p className="mt-1 text-stone-300">{npc.statblock.intimacy}</p>
                                  </div>
                                ) : null}
                              </div>
                            )}
                            {npc.agenda && (
                              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-stone-200">
                                <strong className="text-amber-300">Intenciones descubiertas: </strong>
                                {npc.agenda}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-2.5 text-xs text-stone-400">
                            <strong className="text-stone-300">Motivos y carácter ocultos:</strong>{" "}
                            trata más con {npc.name}, gana su confianza o usa Perspicacia para descubrir qué busca realmente.
                          </div>
                        )}
                      </>
                    );
                  })()}

                  {/* Individual Memories */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-purple-300">
                      <Brain className="h-4 w-4" /> Recuerdos individuales (Niebla de información)
                    </div>
                    {!selectedEntry.data.memories?.length ? (
                      <p className="text-xs text-stone-500">
                        Todavía no hay recuerdos registrados para este PNJ.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {selectedEntry.data.memories.map((m, i) => (
                          <li
                            key={i}
                            className="rounded-xl border border-white/5 bg-black/30 px-3 py-2 text-xs text-stone-200"
                          >
                            <span className="text-[10px] text-stone-500">{m.date} · </span>
                            {m.summary}
                          </li>
                        ))}
                      </ul>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!memoryDraft.trim()) return;
                        onAddNpcMemory(selectedEntry.data.id, memoryDraft.trim());
                        setMemoryDraft("");
                      }}
                      className="flex gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={memoryDraft}
                        onChange={(e) => setMemoryDraft(e.target.value)}
                        placeholder="Añadir recuerdo manual a este PNJ..."
                        className="flex-1 rounded-xl border border-amber-500/25 bg-black/40 px-3 py-2 text-xs text-stone-100 focus:border-amber-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busy || !memoryDraft.trim()}
                        className="brass-button rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Añadir
                      </button>
                    </form>
                  </div>
                </div>
              ) : selectedEntry.kind === "location" ? (
                (() => {
                  const loc = selectedEntry.data;
                  const mods = getSettlementModifiers(loc);
                  return (
                    <div className="space-y-4">
                      <div className="border-b border-amber-500/20 pb-4">
                        <div className="flex items-center gap-2 text-xs text-sky-300">
                          <MapPin className="h-4 w-4" /> {loc.region || bundle.campaign.setting}
                        </div>
                        <h2 className="mt-1 font-display text-2xl font-bold text-[#ead3a6]">
                          {loc.name}
                        </h2>
                        <p className="text-xs text-stone-400">
                          {loc.populationSize} · {mods.priceLabel} · Peligro: {loc.dangerLevel}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3 text-center">
                          <div className="text-[10px] text-stone-400">Reputación</div>
                          <div className="font-mono text-lg font-bold text-amber-300">
                            {loc.reputation > 0 ? `+${loc.reputation}` : loc.reputation}
                          </div>
                        </div>
                        <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3 text-center">
                          <div className="text-[10px] text-stone-400">Alerta Guardia</div>
                          <div className="font-mono text-lg font-bold text-rose-300">
                            {loc.guardAlert}%
                          </div>
                        </div>
                        <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3 text-center">
                          <div className="text-[10px] text-stone-400">Orden</div>
                          <div className="font-mono text-lg font-bold text-sky-300">
                            {loc.orderLevel}%
                          </div>
                        </div>
                        <div className="rounded-xl border border-amber-500/20 bg-black/30 p-3 text-center">
                          <div className="text-[10px] text-stone-400">Prosperidad</div>
                          <div className="font-mono text-lg font-bold text-emerald-300">
                            {loc.prosperity}%
                          </div>
                        </div>
                      </div>

                      {mods.mechanicalHints.length > 0 && (
                        <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                          {mods.mechanicalHints.join(" · ")}
                        </div>
                      )}

                      {loc.description && (
                        <p className="font-prose text-sm leading-relaxed text-stone-200">
                          {loc.description}
                        </p>
                      )}

                      {(loc.governor || loc.economy || loc.connectedTo?.length) && (
                        <div className="grid gap-2.5 rounded-2xl border border-white/10 bg-black/30 p-4 text-xs sm:grid-cols-2">
                          {loc.governor && (
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                                Gobernador / Autoridad
                              </div>
                              <p className="mt-1 text-stone-200">{loc.governor}</p>
                            </div>
                          )}
                          {loc.economy && (
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                                Economía local
                              </div>
                              <p className="mt-1 text-stone-200">{loc.economy}</p>
                            </div>
                          )}
                          {loc.connectedTo?.length ? (
                            <div className="sm:col-span-2">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                                Rutas cercanas
                              </div>
                              <p className="mt-1 text-stone-300">
                                {loc.connectedTo.join(" · ")}
                              </p>
                            </div>
                          ) : null}
                        </div>
                      )}

                      {loc.shopItems?.length ? (
                        <div className="space-y-2.5 rounded-2xl border border-amber-500/25 bg-black/35 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                              Mercado Local ({mods.priceLabel})
                            </div>
                            <span className="font-mono text-xs text-amber-200">
                              Tu oro: <strong>{bundle.character.gold} po</strong>
                            </span>
                          </div>
                          {loc.name.toLowerCase() !== bundle.campaign.currentLocation.toLowerCase() && (
                            <p className="text-[11px] text-stone-400">
                              Debes viajar a {loc.name} para comprar o vender en este mercado.
                            </p>
                          )}
                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {loc.shopItems.map((item, idx) => {
                              const adjPrice = Math.max(1, Math.round(item.priceGold * mods.priceMultiplier));
                              const isHere =
                                loc.name.toLowerCase() === bundle.campaign.currentLocation.toLowerCase();
                              const canAfford = bundle.character.gold >= adjPrice;
                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-stone-100">{item.name}</div>
                                    {item.note && (
                                      <div className="truncate text-[10px] text-stone-400">{item.note}</div>
                                    )}
                                  </div>
                                  {isHere && onBuyItem ? (
                                    <button
                                      type="button"
                                      disabled={busy || !canAfford}
                                      onClick={() => {
                                        sfxAudio.playCoins();
                                        onBuyItem(item.name, adjPrice, item.note);
                                      }}
                                      className="shrink-0 rounded-lg border border-amber-400/45 bg-amber-500/20 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-35 cursor-pointer"
                                    >
                                      {adjPrice} po
                                    </button>
                                  ) : (
                                    <span className="shrink-0 font-mono font-bold text-amber-300">
                                      {adjPrice} po
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Sell from Backpack when at this city */}
                          {loc.name.toLowerCase() === bundle.campaign.currentLocation.toLowerCase() &&
                            onSellItem &&
                            bundle.character.inventory.some((i) => !i.equipped && i.type !== "quest") && (
                              <div className="border-t border-white/10 pt-2.5">
                                <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                                  Vender de tu mochila (objetos no equipados)
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {bundle.character.inventory
                                    .filter((i) => !i.equipped && i.type !== "quest")
                                    .map((i) => {
                                      const sellVal = Math.max(
                                        2,
                                        Math.round(
                                          (i.type === "armor" ? 20 : i.type === "weapon" ? 12 : i.type === "consumable" ? 18 : 6) /
                                            Math.max(0.7, mods.priceMultiplier)
                                        )
                                      );
                                      return (
                                        <button
                                          key={i.id}
                                          type="button"
                                          disabled={busy}
                                          onClick={() => {
                                            sfxAudio.playCoins();
                                            onSellItem(i.id, sellVal);
                                          }}
                                          className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
                                        >
                                          Vender {i.name} (+{sellVal} po)
                                        </button>
                                      );
                                    })}
                                </div>
                              </div>
                            )}
                        </div>
                      ) : null}

                      {loc.rumors?.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                            <MessageSquareQuote className="h-4 w-4" /> Rumores circulando
                          </div>
                          {loc.rumors.map((r, i) => (
                            <div
                              key={i}
                              className="rounded-xl border border-white/5 bg-black/30 px-3 py-2 text-xs italic text-stone-200"
                            >
                              “{r.text}”
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : selectedEntry.kind === "item" ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-amber-500/20 pb-4">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-[#ead3a6]">
                        {selectedEntry.data.name}
                      </h2>
                      <p className="text-xs uppercase text-purple-300">
                        {selectedEntry.data.type} · Cantidad: {selectedEntry.data.quantity}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {(selectedEntry.data.type === "weapon" ||
                        selectedEntry.data.type === "armor") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onToggleEquip(selectedEntry.data.id)}
                          className="brass-button rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
                        >
                          {selectedEntry.data.equipped ? "Desequipar" : "Equipar"}
                        </button>
                      )}
                      {selectedEntry.data.type === "consumable" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            onUseConsumable(selectedEntry.data.id);
                            onClose();
                          }}
                          className="rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 cursor-pointer"
                        >
                          Usar ahora
                        </button>
                      )}
                    </div>
                  </div>
                  {selectedEntry.data.damageDice && (
                    <div className="font-mono text-sm text-amber-300">
                      Daño: {selectedEntry.data.damageDice} {selectedEntry.data.damageType || ""}
                    </div>
                  )}
                  <p className="font-prose text-sm leading-relaxed text-stone-200">
                    {selectedEntry.data.description || "Sin descripción adicional."}
                  </p>
                </div>
              ) : selectedEntry.kind === "spell" ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-amber-500/20 pb-4">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-fuchsia-200">
                        {selectedEntry.data.name}
                      </h2>
                      <p className="text-xs text-stone-400">
                        {selectedEntry.data.level === 0
                          ? "Truco"
                          : `Nivel ${selectedEntry.data.level}`}{" "}
                        · {selectedEntry.data.school} · {selectedEntry.data.castingTime} · Alcance:{" "}
                        {selectedEntry.data.range}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onInsertAction(`Lanzo ${selectedEntry.data.name} sobre `);
                        onClose();
                      }}
                      className="brass-button rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
                    >
                      Preparar lanzamiento
                    </button>
                  </div>
                  <p className="font-prose text-sm leading-relaxed text-stone-200">
                    {selectedEntry.data.description}
                  </p>
                </div>
              ) : selectedEntry.kind === "quest" ? (
                <div className="space-y-4">
                  <div className="border-b border-amber-500/20 pb-4">
                    <h2 className="font-display text-2xl font-bold text-emerald-200">
                      {selectedEntry.data.title}
                    </h2>
                    <p className="text-xs uppercase text-stone-400">
                      Estado: {selectedEntry.data.status}
                    </p>
                  </div>
                  <p className="font-prose text-sm leading-relaxed text-stone-200">
                    {selectedEntry.data.description}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="border-b border-amber-500/20 pb-3">
                    <h2 className="font-display text-2xl font-bold text-[#ead3a6]">
                      {selectedEntry.data.title}
                    </h2>
                    <p className="text-xs text-stone-400">{selectedEntry.data.inWorldTime}</p>
                  </div>
                  <p className="font-prose text-sm leading-relaxed text-stone-200">
                    {selectedEntry.data.summary}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
