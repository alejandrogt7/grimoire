"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Download, Loader2, Play, Plus, Settings2, Smartphone, Trash2, Upload } from "lucide-react";
import { Medallion } from "@/components/GamePanels";
import { CampaignCreator } from "@/components/CampaignCreator";
import { SettingsModal } from "@/components/SettingsModal";
import { MobileAccessModal } from "@/components/MobileAccessModal";
import { TabletopView } from "@/components/TabletopView";
import { AppSettings, Campaign, CampaignBundle } from "@/types/game";

interface CampaignSummaryItem {
  campaign: Campaign;
  characterName: string;
  characterClass: string;
  characterRace: string;
  characterLevel: number;
  characterPortrait?: string;
  messageCount: number;
}

/** "hace 3 días", from an ISO date. */
function playedAgo(iso?: string): string {
  if (!iso) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 2) return "ahora mismo";
  if (mins < 60) return `hace ${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : d < 30 ? `hace ${d} días` : new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

export default function HomePage() {
  const [view, setView] = useState<"hub" | "create" | "play">("hub");
  const [campaigns, setCampaigns] = useState<CampaignSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeBundle, setActiveBundle] = useState<CampaignBundle | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  /** The phone menu entry only makes sense on the computer that runs Grimoire. */
  const [onThisComputer, setOnThisComputer] = useState(false);
  useEffect(() => {
    setOnThisComputer(/^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname));
  }, []);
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
      <div className="min-h-screen bg-[#0d0f12]">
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

  const sorted = [...campaigns].sort((x, y) => (y.campaign.updatedAt || "").localeCompare(x.campaign.updatedAt || ""));
  const latest = sorted[0];
  const menu: Array<{ label: string; hint?: string; icon: React.ReactNode; onClick: () => void; primary?: boolean; href?: string }> = [
    ...(latest
      ? [{ label: "Continuar", hint: `${latest.characterName} · ${latest.campaign.currentLocation}`, icon: <Play className="h-4 w-4" />, onClick: () => openCampaign(latest.campaign.id), primary: true }]
      : []),
    { label: "Nueva partida", icon: <Plus className="h-4 w-4" />, onClick: () => setView("create"), primary: !latest },
    { label: "Importar partida", icon: <Upload className="h-4 w-4" />, onClick: () => fileInputRef.current?.click() },
    { label: "Manual y atlas", icon: <BookOpen className="h-4 w-4" />, onClick: () => window.open("/api/manual/pdf", "_blank", "noopener") },
    ...(onThisComputer
      ? [{ label: "Jugar en el móvil", icon: <Smartphone className="h-4 w-4" />, onClick: () => setMobileOpen(true) }]
      : []),
    {
      label: "Ajustes",
      hint: settings ? `Narrador: ${settings.narrator.provider.replace("local_", "")}` : undefined,
      icon: <Settings2 className="h-4 w-4" />,
      onClick: () => setSettingsOpen(true),
    },
  ];

  return (
    <div className="min-h-screen">
      <input ref={fileInputRef} type="file" accept=".json,.grimoire.json" onChange={handleImportFile} className="hidden" />
      <div className="mx-auto grid min-h-screen max-w-6xl gap-10 px-5 py-10 sm:gap-14 sm:px-8 sm:py-16 lg:grid-cols-[320px_minmax(0,1fr)] lg:content-center">
        {/* Title and main menu */}
        <aside className="flex flex-col">
          <div>
            <h1 className="font-display text-[46px] leading-none tracking-[0.01em] text-stone-100 sm:text-[56px]">Grimoire</h1>
            <div className="mt-4 flex items-center gap-3">
              <span className="h-px w-10 bg-[var(--gold-dim)]" />
              <span className="h-[7px] w-[7px] rotate-45 border border-[var(--gold-dim)]" />
              <span className="h-px w-10 bg-[var(--gold-dim)]" />
            </div>
            <p className="mt-4 font-prose text-[16px] italic leading-relaxed text-stone-500">
              Partidas de D&amp;D en solitario, con un Master que no se cansa.
            </p>
          </div>

          <nav className="mt-8 flex flex-col gap-1 sm:mt-12" aria-label="Menú principal">
            {menu.map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={m.onClick}
                className={`group flex items-center gap-3.5 rounded-[3px] px-3 py-2.5 text-left transition cursor-pointer ${
                  m.primary
                    ? "bg-[linear-gradient(90deg,rgba(200,163,107,.12),transparent_85%)] text-stone-50"
                    : "text-stone-400 hover:bg-[linear-gradient(90deg,rgba(255,255,255,.04),transparent_85%)] hover:text-stone-100"
                }`}
              >
                <span className={m.primary ? "text-[var(--gold-2)]" : "text-stone-600 group-hover:text-stone-300"}>{m.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[19px] leading-tight">{m.label}</span>
                  {m.hint && <span className="block truncate text-[12px] text-stone-500">{m.hint}</span>}
                </span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Saved games */}
        <section className="min-w-0 lg:pt-3">
          <div className="mb-4 flex items-baseline justify-between border-b border-[var(--line)] pb-3">
            <h2 className="label">Partidas guardadas</h2>
            <span className="tabular text-[12px] text-stone-600">{campaigns.length}</span>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-16 text-[13px] text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--gold)]" /> Cargando…
            </div>
          ) : campaigns.length === 0 ? (
            <div className="py-16">
              <h3 className="font-display text-[24px] text-stone-100">Empieza tu primera historia</h3>
              <p className="mt-2 max-w-md font-prose text-[15.5px] leading-relaxed text-stone-400">
                Elige qué modelo de IA hace de Master en Ajustes y crea tu personaje. La partida se guarda sola.
              </p>
              <div className="mt-6 flex gap-2">
                <button type="button" onClick={() => setView("create")} className="brass-button rounded-[4px] px-5 py-2.5 text-[13px] cursor-pointer">
                  Nueva partida
                </button>
                <button type="button" onClick={() => setSettingsOpen(true)} className="brass-pill rounded-[4px] px-4 py-2.5 text-[13px] text-stone-300 cursor-pointer">
                  Ajustes
                </button>
              </div>
            </div>
          ) : (
            <ul className="space-y-2">
              {sorted.map((item) => (
                <li key={item.campaign.id} className="group panel flex items-center gap-4 rounded-[4px] px-4 py-3.5 transition hover:border-[var(--line-2)]">
                  <button
                    type="button"
                    onClick={() => openCampaign(item.campaign.id)}
                    className="flex min-w-0 flex-1 items-center gap-4 text-left cursor-pointer"
                  >
                    <Medallion name={item.characterName} size={48} src={item.characterPortrait} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[19px] leading-tight text-stone-100">{item.campaign.title}</span>
                      <span className="mt-1 block truncate text-[12.5px] text-stone-400">
                        {item.characterName} · {item.characterRace} {item.characterClass} {item.characterLevel}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-stone-600">
                        {item.campaign.currentLocation} · {item.campaign.inWorldTime}
                      </span>
                    </span>
                    <span className="hidden shrink-0 text-right text-[11.5px] text-stone-600 sm:block">
                      <span className="tabular block">{item.messageCount} entradas</span>
                      <span className="block">{playedAgo(item.campaign.updatedAt)}</span>
                    </span>
                  </button>
                  <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                    <a
                      href={`/api/campaigns/transfer?id=${encodeURIComponent(item.campaign.id)}`}
                      title="Exportar la partida"
                      aria-label={`Exportar ${item.campaign.title}`}
                      className="grid h-8 w-8 place-items-center rounded-[3px] text-stone-500 hover:bg-white/[0.05] hover:text-stone-100"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.campaign.id, item.campaign.title)}
                      title="Borrar la partida"
                      aria-label={`Borrar ${item.campaign.title}`}
                      className="grid h-8 w-8 place-items-center rounded-[3px] text-stone-500 hover:bg-[rgba(196,70,59,.12)] hover:text-[#e0aaa1] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(s) => setSettings(s)}
      />
      <MobileAccessModal open={mobileOpen} onClose={() => setMobileOpen(false)} />
    </div>
  );
}
