"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Cpu,
  Dices,
  Download,
  Loader2,
  Plus,
  ScrollText,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { CampaignCreator } from "@/components/CampaignCreator";
import { SettingsModal } from "@/components/SettingsModal";
import { TabletopView } from "@/components/TabletopView";
import { AppSettings, Campaign, CampaignBundle } from "@/types/game";

interface CampaignSummaryItem {
  campaign: Campaign;
  characterName: string;
  characterClass: string;
  characterRace: string;
  characterLevel: number;
  messageCount: number;
}

export default function HomePage() {
  const [view, setView] = useState<"hub" | "create" | "play">("hub");
  const [campaigns, setCampaigns] = useState<CampaignSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeBundle, setActiveBundle] = useState<CampaignBundle | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await fetch("/api/campaigns/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: text,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error importando archivo");
      if (data.bundle) {
        setActiveBundle(data.bundle);
        setView("play");
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "No se pudo importar la campaña");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const loadHub = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, sRes] = await Promise.all([
        fetch("/api/campaigns"),
        fetch("/api/settings"),
      ]);
      const cData = await cRes.json();
      const sData = await sRes.json();
      setCampaigns(cData.campaigns || []);
      setSettings(sData.settings || null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const openCampaign = async (id: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/campaigns/${id}`);
      const data = await res.json();
      if (data.bundle) {
        setActiveBundle(data.bundle);
        setView("play");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string, title: string) => {
    if (!confirm(`¿Borrar la campaña "${title}" permanentemente?`)) return;
    await fetch(`/api/campaigns/${id}`, { method: "DELETE" });
    loadHub();
  };

  if (view === "play" && activeBundle) {
    return (
      <>
        <TabletopView
          initialBundle={activeBundle}
          onExit={() => {
            setActiveBundle(null);
            setView("hub");
            loadHub();
          }}
          onOpenSettings={() => setSettingsOpen(true)}
        />
        <SettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          onSaved={(s) => setSettings(s)}
        />
      </>
    );
  }

  if (view === "create") {
    return (
      <div className="min-h-screen bg-[#0b0a0f]">
        <CampaignCreator
          onCancel={() => setView("hub")}
          onCreated={(bundle) => {
            setActiveBundle(bundle);
            setView("play");
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 py-10">
        {/* Hero Header */}
        <header className="liquid-glass mb-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl px-6 py-5">
          <div className="flex items-center gap-3.5">
            <div className="brass-pill flex h-12 w-12 items-center justify-center rounded-2xl text-[#f4d48c] shadow-lg">
              <BookOpen className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-3xl font-bold tracking-wider text-[#f4d48c]">
                GRIMOIRE
              </h1>
              <p className="text-xs text-stone-400">
                Mesa de D&D 5e Ágil en solitario · Reglas deterministas + Master IA sin ataduras
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.grimoire.json"
              onChange={handleImportFile}
              className="hidden"
            />
            <a
              href="/api/manual/pdf"
              target="_blank"
              rel="noopener noreferrer"
              title="Manual del Jugador 5e + Atlas de Los Reinos Olvidados (PDF)"
              className="brass-pill inline-flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium text-amber-200 hover:brightness-110"
            >
              <BookOpen className="h-4 w-4 text-[#e6be72]" /> Manual PDF
            </a>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="brass-pill inline-flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium text-stone-200 hover:text-amber-100 cursor-pointer"
            >
              <Upload className="h-4 w-4 text-[#e6be72]" /> Importar
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="brass-pill inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-[#f4d48c] hover:brightness-110 cursor-pointer"
            >
              <Cpu className="h-4 w-4" />
              Ajustes IA
              {settings && (
                <span className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-[#e6be72]">
                  {settings.narrator.provider.replace("local_", "")}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setView("create")}
              className="brass-button inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Nueva Campaña
            </button>
          </div>
        </header>

        {/* Architecture Highlight Strip */}
        <section className="mb-8 grid gap-3 sm:grid-cols-3">
          <div className="liquid-glass rounded-2xl p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[#f4d48c]">
              <Dices className="h-4 w-4 text-[#e6be72]" /> Motor 5e Ágil + Dados 3D
            </div>
            <p className="mt-1 text-xs leading-relaxed text-stone-400">
              Poliedros 3D reales, Ventaja/Desventaja automática, salvaciones contra muerte y combate turno a turno por iniciativa.
            </p>
          </div>
          <div className="liquid-glass rounded-2xl p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[#f4d48c]">
              <Shield className="h-4 w-4 text-emerald-400" /> Local GPU + Híbrido
            </div>
            <p className="mt-1 text-xs leading-relaxed text-stone-400">
              Usa tu RX 9070 XT en LM Studio/Ollama para narración libre sin censura, y opcionalmente Gemini Flash para el Árbitro JSON.
            </p>
          </div>
          <div className="liquid-glass rounded-2xl p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[#f4d48c]">
              <Sparkles className="h-4 w-4 text-[#e6be72]" /> Wiki Ctrl+K y Mundo Vivo
            </div>
            <p className="mt-1 text-xs leading-relaxed text-stone-400">
              PNJs con ficha y recuerdos, ciudades con reputación y rumores, e hiperenlaces de lore con tooltips en la narración.
            </p>
          </div>
        </section>

        {/* Campaigns List */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-stone-200">
              Tus Crónicas ({campaigns.length})
            </h2>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-stone-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-400" /> Cargando grimorio...
            </div>
          ) : campaigns.length === 0 ? (
            <div className="gilded-panel rounded-2xl p-12 text-center">
              <ScrollText className="mx-auto h-10 w-10 text-amber-400/70" />
              <h3 className="mt-3 font-display text-xl font-bold text-amber-200">
                Tu grimorio está en blanco
              </h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-stone-400">
                Configura tu proveedor de IA (LM Studio / Ollama en tu RX 9070 XT, Gemini u OpenRouter) y forja tu primera campaña de D&D 5e Ágil.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-5 py-2.5 text-sm font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
                >
                  1. Configurar IA
                </button>
                <button
                  type="button"
                  onClick={() => setView("create")}
                  className="rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 px-6 py-2.5 text-sm font-bold text-stone-950 hover:from-amber-500 hover:to-amber-400 cursor-pointer"
                >
                  2. Crear Primera Campaña
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {campaigns.map((item) => (
                <div
                  key={item.campaign.id}
                  className="gilded-panel group flex flex-col justify-between rounded-2xl p-5 transition hover:border-amber-400/45"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-amber-200">
                        {item.campaign.title}
                      </h3>
                      <div className="flex items-center gap-1">
                        <a
                          href={`/api/campaigns/transfer?id=${encodeURIComponent(item.campaign.id)}`}
                          title="Exportar campaña (.grimoire.json)"
                          className="rounded-lg p-1 text-stone-500 opacity-70 hover:bg-amber-500/15 hover:text-amber-200 group-hover:opacity-100"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            handleDelete(item.campaign.id, item.campaign.title)
                          }
                          title="Eliminar campaña"
                          className="rounded-lg p-1 text-stone-500 opacity-70 hover:bg-rose-500/15 hover:text-rose-300 group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs font-medium text-amber-300/80">
                      {item.characterName} · {item.characterRace} {item.characterClass} Nv.
                      {item.characterLevel}
                    </p>
                    <p className="mt-2 line-clamp-2 text-xs text-stone-400">
                      {item.campaign.currentLocation} — {item.campaign.setting}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-stone-800 pt-3">
                    <span className="text-[11px] text-stone-500">
                      {item.messageCount} entradas
                    </span>
                    <button
                      type="button"
                      onClick={() => openCampaign(item.campaign.id)}
                      className="rounded-lg bg-amber-500/20 px-4 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                    >
                      Continuar →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(s) => setSettings(s)}
      />
    </div>
  );
}
