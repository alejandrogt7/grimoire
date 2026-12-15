"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Brain,
  Clock,
  Compass,
  Eye,
  FastForward,
  Heart,
  MapPin,
  MessageSquare,
  MessageSquareQuote,
  Plus,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Swords,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { getSettlementModifiers } from "@/lib/simulation";
import {
  Campaign,
  CampaignLethality,
  CampaignTone,
  ChapterRecord,
  Companion,
  ContentRating,
  LocationRecord,
  NpcRecord,
  QuestRecord,
  ThreatClock,
} from "@/types/game";

interface WorldCodexProps {
  campaign: Campaign;
  companions: Companion[];
  npcs: NpcRecord[];
  quests: QuestRecord[];
  locations: LocationRecord[];
  clocks: ThreatClock[];
  chapters: ChapterRecord[];
  busy: boolean;
  onUpdateMeta: (patch: {
    tone?: CampaignTone;
    lethality?: CampaignLethality;
    contentRating?: ContentRating;
    dmNotes?: string;
  }) => void;
  onWorldTick: (steps?: number) => void;
  onRecruitNpc: (npcId: string) => void;
  onAttackNpc: (npcId: string) => void;
  onDismissCompanion: (companionId: string) => void;
  onAddNpcMemory: (npcId: string, memoryText: string) => void;
  onCreateChapter: () => void;
  onInsertAction: (text: string) => void;
}

function reputationLabel(rep: number): { text: string; color: string } {
  if (rep >= 50) return { text: "Héroe / Reverenciado", color: "text-emerald-300" };
  if (rep >= 15) return { text: "Bien visto", color: "text-emerald-200" };
  if (rep <= -50) return { text: "Buscado / Temido", color: "text-rose-400" };
  if (rep <= -15) return { text: "Sospechoso / Mal visto", color: "text-rose-300" };
  return { text: "Desconocido / Neutral", color: "text-stone-300" };
}

export function WorldCodex({
  campaign,
  companions,
  npcs,
  quests,
  locations,
  clocks,
  chapters,
  busy,
  onUpdateMeta,
  onWorldTick,
  onRecruitNpc,
  onAttackNpc,
  onDismissCompanion,
  onAddNpcMemory,
  onCreateChapter,
  onInsertAction,
}: WorldCodexProps) {
  const [tab, setTab] = useState<"quests" | "npcs" | "world" | "dm">("quests");
  const [dmNotesDraft, setDmNotesDraft] = useState(campaign.dmNotes);
  const [expandedNpcId, setExpandedNpcId] = useState<string | null>(null);
  const [memoryDraft, setMemoryDraft] = useState("");

  const visibleClocks = clocks.filter((c) => !c.hidden);

  return (
    <aside className="flex h-full flex-col overflow-hidden border-l border-amber-500/15 bg-[#100e16]">
      {/* Current Location Banner */}
      <div className="border-b border-amber-500/15 p-4">
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="text-xs font-bold text-amber-100">
              {campaign.currentLocation}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-stone-400">
              <Clock className="h-3 w-3" /> {campaign.inWorldTime}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-amber-500/15 bg-[#0c0a11] text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setTab("quests")}
          className={`flex flex-col items-center gap-1 py-2 transition cursor-pointer ${
            tab === "quests"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <ScrollText className="h-3.5 w-3.5" />
          <span>Misiones</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("npcs")}
          className={`flex flex-col items-center gap-1 py-2 transition cursor-pointer ${
            tab === "npcs"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>PNJs ({npcs.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("world")}
          className={`flex flex-col items-center gap-1 py-2 transition cursor-pointer ${
            tab === "world"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          <span>Mundo</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setDmNotesDraft(campaign.dmNotes);
            setTab("dm");
          }}
          className={`flex flex-col items-center gap-1 py-2 transition cursor-pointer ${
            tab === "dm"
              ? "border-b-2 border-amber-400 text-amber-200"
              : "text-stone-400 hover:text-stone-200"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Master</span>
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {tab === "quests" && (
          <>
            {quests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-800 p-4 text-center text-xs text-stone-500">
                Las misiones, contratos y tramas que descubras se registrarán aquí automáticamente.
              </div>
            ) : (
              quests.map((q) => (
                <div
                  key={q.id}
                  className="rounded-xl border border-stone-800 bg-[#171a1e] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-amber-200">{q.title}</div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        q.status === "completed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : q.status === "failed"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {q.status === "completed"
                        ? "Completa"
                        : q.status === "failed"
                          ? "Fallida"
                          : "Activa"}
                    </span>
                  </div>
                  {q.description && (
                    <p className="mt-1 text-[11px] leading-relaxed text-stone-400">
                      {q.description}
                    </p>
                  )}
                </div>
              ))
            )}

            {visibleClocks.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                  Relojes de Amenaza
                </div>
                {visibleClocks.map((cl) => (
                  <div
                    key={cl.id}
                    className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-2.5"
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-rose-200">
                      <span>{cl.title}</span>
                      <span className="font-mono text-[11px]">
                        {cl.filled}/{cl.segments}
                      </span>
                    </div>
                    <div className="mt-1.5 flex gap-1">
                      {Array.from({ length: cl.segments }).map((_, idx) => (
                        <div
                          key={idx}
                          className={`h-2 flex-1 rounded-sm ${
                            idx < cl.filled ? "bg-rose-500" : "bg-stone-800"
                          }`}
                        />
                      ))}
                    </div>
                    {cl.description && (
                      <p className="mt-1 text-[11px] text-stone-400">
                        {cl.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Episodic Chronicle Chapters */}
            <div className="space-y-2 border-t border-stone-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  Capítulos ({chapters?.length || 0})
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCreateChapter}
                  className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40 cursor-pointer"
                >
                  + Archivar
                </button>
              </div>
              {!chapters?.length ? (
                <p className="text-[10px] text-stone-500">
                  Se archivan automáticamente cada 16 turnos (o manualmente aquí) para mantener memoria infinita.
                </p>
              ) : (
                chapters.map((ch) => (
                  <div
                    key={ch.id}
                    className="rounded-xl border border-stone-800 bg-[#14111c] p-2.5"
                  >
                    <div className="text-[11px] font-bold text-amber-200">
                      {ch.title}
                    </div>
                    <div className="text-[9px] text-stone-500">{ch.inWorldTime}</div>
                    <p className="mt-1 text-[10px] leading-relaxed text-stone-300">
                      {ch.summary}
                    </p>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {tab === "npcs" && (
          <>
            {companions.length > 0 && (
              <div className="space-y-2 pb-1">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  Tu Grupo / Compañeros ({companions.length})
                </div>
                {companions.map((comp) => (
                  <div
                    key={comp.id}
                    className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-emerald-200">
                          {comp.name}
                        </div>
                        <div className="text-[10px] text-stone-400">
                          {comp.role} · Lealtad {comp.loyalty}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onDismissCompanion(comp.id)}
                        title="Despedir del grupo"
                        className="rounded p-1 text-stone-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] text-stone-300">
                      <span className="text-rose-300">
                        PG {comp.currentHp}/{comp.maxHp}
                      </span>
                      <span className="text-amber-300">CA {comp.ac}</span>
                      <span>
                        Atq +{comp.attackBonus} ({comp.damageDice})
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {npcs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-800 p-4 text-center text-xs text-stone-500">
                Cada PNJ relevante tendrá aquí su ficha 5e, confianza/miedo/respeto y sus recuerdos individuales.
              </div>
            ) : (
              npcs.map((n) => {
                const isOpen = expandedNpcId === n.id;
                return (
                  <div
                    key={n.id}
                    className="rounded-xl border border-stone-800 bg-[#171a1e] p-3 transition hover:border-amber-500/30"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedNpcId(isOpen ? null : n.id)}
                      className="w-full text-left cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-stone-100">
                            {n.name}
                            {n.status === "dead" && (
                              <span className="ml-1.5 text-[10px] text-rose-400">
                                (Muerto)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-stone-400">{n.title}</div>
                        </div>
                        <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                          CA {n.statblock?.ac ?? 11} · {n.statblock?.currentHp ?? 11} PG
                        </span>
                      </div>

                      {/* 3-Axis Relationship Strip */}
                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px]">
                        <div className="rounded bg-[#111316] px-1.5 py-1 text-center">
                          <span className="text-stone-500">Conf. </span>
                          <span
                            className={`font-mono font-bold ${
                              n.trust >= 15
                                ? "text-emerald-300"
                                : n.trust <= -15
                                  ? "text-rose-300"
                                  : "text-stone-300"
                            }`}
                          >
                            {n.trust > 0 ? `+${n.trust}` : n.trust}
                          </span>
                        </div>
                        <div className="rounded bg-[#111316] px-1.5 py-1 text-center">
                          <span className="text-stone-500">Miedo </span>
                          <span className="font-mono font-bold text-purple-300">
                            {n.fear}
                          </span>
                        </div>
                        <div className="rounded bg-[#111316] px-1.5 py-1 text-center">
                          <span className="text-stone-500">Resp. </span>
                          <span className="font-mono font-bold text-amber-300">
                            {n.respect > 0 ? `+${n.respect}` : n.respect}
                          </span>
                        </div>
                      </div>
                    </button>

                    {n.description && (
                      <p className="mt-2 text-[11px] text-stone-400">
                        {n.description}
                      </p>
                    )}

                    {isOpen && (
                      <div className="mt-2.5 space-y-2 border-t border-stone-800 pt-2.5 text-[11px]">
                        {/* Statblock */}
                        {n.statblock && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#100d17] px-2.5 py-1.5 font-mono text-[10px] text-stone-300">
                            <span className="flex items-center gap-1 text-rose-300">
                              <Heart className="h-3 w-3" /> {n.statblock.currentHp}/{n.statblock.maxHp}
                            </span>
                            <span className="flex items-center gap-1 text-amber-300">
                              <Shield className="h-3 w-3" /> CA {n.statblock.ac}
                            </span>
                            <span className="flex items-center gap-1 text-stone-200">
                              <Swords className="h-3 w-3" /> +{n.statblock.attackBonus} ({n.statblock.damageDice})
                            </span>
                          </div>
                        )}

                        {n.agenda && (
                          <div className="text-stone-300">
                            <span className="font-semibold text-amber-300">Agenda: </span>
                            {n.agenda}
                          </div>
                        )}

                        {/* Individual Memories */}
                        <div>
                          <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-purple-300">
                            <Brain className="h-3 w-3" /> Recuerdos propios ({n.memories?.length || 0})
                          </div>
                          {!n.memories?.length ? (
                            <p className="text-[10px] text-stone-500">
                              Sin recuerdos registrados todavía.
                            </p>
                          ) : (
                            <ul className="space-y-1">
                              {n.memories.slice(-5).map((m, idx) => (
                                <li
                                  key={idx}
                                  className="rounded bg-[#0e0c14] px-2 py-1 text-[10px] text-stone-300"
                                >
                                  <span
                                    className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${
                                      m.impact === "positive"
                                        ? "bg-emerald-400"
                                        : m.impact === "negative"
                                          ? "bg-rose-400"
                                          : m.impact === "fear"
                                            ? "bg-purple-400"
                                            : "bg-stone-400"
                                    }`}
                                  />
                                  {m.summary}
                                </li>
                              ))}
                            </ul>
                          )}
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!memoryDraft.trim()) return;
                              onAddNpcMemory(n.id, memoryDraft.trim());
                              setMemoryDraft("");
                            }}
                            className="mt-1.5 flex gap-1"
                          >
                            <input
                              type="text"
                              value={memoryDraft}
                              onChange={(e) => setMemoryDraft(e.target.value)}
                              placeholder="Añadir recuerdo..."
                              className="flex-1 rounded border border-stone-700 bg-[#0b0a10] px-2 py-1 text-[10px] text-stone-200 focus:border-amber-400 focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={busy || !memoryDraft.trim()}
                              className="rounded bg-amber-500/20 px-2 py-1 text-[10px] text-amber-200 hover:bg-amber-500/30 disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </form>
                        </div>

                        {/* Quick NPC Interaction Actions */}
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => onInsertAction(`Me acerco a hablar con ${n.name}: `)}
                            className="inline-flex items-center gap-1 rounded-md border border-stone-700 bg-[#12101a] px-2 py-1 text-[10px] text-stone-200 hover:border-amber-400/50 cursor-pointer"
                          >
                            <MessageSquare className="h-3 w-3 text-amber-400" /> Hablar
                          </button>
                          {n.status === "alive" &&
                            !companions.some(
                              (c) => c.name.toLowerCase() === n.name.toLowerCase()
                            ) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onRecruitNpc(n.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
                              >
                                <UserPlus className="h-3 w-3" /> Reclutar
                              </button>
                            )}
                          {n.status === "alive" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onAttackNpc(n.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 cursor-pointer"
                            >
                              <Swords className="h-3 w-3" /> Atacar
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-stone-500">
                      <span>{n.location || "Ubicación desconocida"}</span>
                      <button
                        type="button"
                        onClick={() => setExpandedNpcId(isOpen ? null : n.id)}
                        className="text-amber-300/80 hover:text-amber-200 cursor-pointer"
                      >
                        {isOpen ? "Ocultar ficha ▲" : "Ficha y recuerdos ▼"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === "world" && (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-500/20 bg-[#16191d] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  {campaign.setting}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onWorldTick(2)}
                  title="Avanzar el tiempo y simular propagación de rumores y alertas"
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40 cursor-pointer"
                >
                  <FastForward className="h-3 w-3" /> Simular mundo
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-stone-300">
                {campaign.worldSummary}
              </p>
            </div>

            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Poblaciones y Lugares ({locations.length})
            </div>
            {locations.map((loc) => {
              const rep = reputationLabel(loc.reputation ?? 0);
              const mods = getSettlementModifiers(loc);
              return (
                <div
                  key={loc.id}
                  className="rounded-xl border border-stone-800 bg-[#171a1e] p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-stone-100">{loc.name}</div>
                      <div className="text-[10px] text-stone-400">
                        {loc.populationSize} ·{" "}
                        <span className={rep.color}>
                          {rep.text} ({loc.reputation > 0 ? `+${loc.reputation}` : loc.reputation})
                        </span>
                      </div>
                    </div>
                    <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] uppercase text-stone-400">
                      {mods.priceLabel}
                    </span>
                  </div>

                  {mods.mechanicalHints.length > 0 && (
                    <div className="rounded-lg border border-amber-500/20 bg-[#100e17] px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-200/90">
                      {mods.mechanicalHints.join(" · ")}
                    </div>
                  )}

                  {/* Settlement Metrics */}
                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <div className="rounded bg-[#111316] p-1.5">
                      <div className="flex items-center justify-between text-stone-400">
                        <span>Alerta</span>
                        <span
                          className={`font-mono font-bold ${
                            loc.guardAlert >= 60 ? "text-rose-400" : "text-amber-300"
                          }`}
                        >
                          {loc.guardAlert}%
                        </span>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-stone-800">
                        <div
                          className={`h-full rounded-full ${
                            loc.guardAlert >= 60 ? "bg-rose-500" : "bg-amber-400"
                          }`}
                          style={{ width: `${loc.guardAlert}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded bg-[#111316] p-1.5">
                      <div className="flex items-center justify-between text-stone-400">
                        <span>Orden</span>
                        <span className="font-mono font-bold text-sky-300">
                          {loc.orderLevel}%
                        </span>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-stone-800">
                        <div
                          className="h-full rounded-full bg-sky-400"
                          style={{ width: `${loc.orderLevel}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded bg-[#111316] p-1.5">
                      <div className="flex items-center justify-between text-stone-400">
                        <span>Prosp.</span>
                        <span className="font-mono font-bold text-emerald-300">
                          {loc.prosperity}%
                        </span>
                      </div>
                      <div className="mt-1 h-1 rounded-full bg-stone-800">
                        <div
                          className="h-full rounded-full bg-emerald-400"
                          style={{ width: `${loc.prosperity}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {loc.factions?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {loc.factions.map((f, i) => (
                        <span
                          key={i}
                          className="rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-200"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  )}

                  {loc.rumors?.length > 0 && (
                    <div className="space-y-1 border-t border-stone-800 pt-2">
                      <div className="flex items-center gap-1 text-[10px] font-semibold text-amber-300">
                        <MessageSquareQuote className="h-3 w-3" /> Rumores en la calle
                      </div>
                      {loc.rumors.slice(-3).map((r, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-1.5 text-[10px] text-stone-300"
                        >
                          {r.heat >= 3 && (
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />
                          )}
                          <span>“{r.text}”</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {loc.description && (
                    <p className="text-[11px] text-stone-400">{loc.description}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === "dm" && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Eye className="h-3.5 w-3.5" /> Pantalla del Master (en vivo)
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-stone-400">Tono</label>
              <select
                value={campaign.tone}
                onChange={(e) =>
                  onUpdateMeta({ tone: e.target.value as CampaignTone })
                }
                className="w-full rounded-lg border border-stone-700 bg-[#0f1114] px-2.5 py-1.5 text-xs text-stone-100"
              >
                <option value="grimdark">Grimdark</option>
                <option value="villain_conquest">Villano / Conquista</option>
                <option value="classic_fantasy">Fantasía Clásica</option>
                <option value="political_intrigue">Intriga Política</option>
                <option value="dark_comedy">Humor Negro</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-stone-400">Letalidad</label>
              <select
                value={campaign.lethality}
                onChange={(e) =>
                  onUpdateMeta({ lethality: e.target.value as CampaignLethality })
                }
                className="w-full rounded-lg border border-stone-700 bg-[#0f1114] px-2.5 py-1.5 text-xs text-stone-100"
              >
                <option value="heroic">Heroica</option>
                <option value="balanced">Equilibrada</option>
                <option value="brutal">Mortal</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-stone-400">
                Nivel de crudeza / enfoque
              </label>
              <select
                value={campaign.contentRating}
                onChange={(e) =>
                  onUpdateMeta({
                    contentRating: e.target.value as ContentRating,
                  })
                }
                className="w-full rounded-lg border border-stone-700 bg-[#0f1114] px-2.5 py-1.5 text-xs text-stone-100"
              >
                <option value="unfiltered_fade">Pudorosa: sexo con fundido a negro</option>
                <option value="standard">Estándar: sexo sensual, sin detalle gráfico</option>
                <option value="mature_dark">Madura (PEGI 18): carnal y visceral</option>
                <option value="unfiltered">Sin filtros (+18): sexo y gore explícitos</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-stone-400">
                Memoria / Directrices del DM (editable)
              </label>
              <textarea
                rows={6}
                value={dmNotesDraft}
                onChange={(e) => setDmNotesDraft(e.target.value)}
                className="w-full rounded-lg border border-stone-700 bg-[#0f1114] p-2 text-xs text-stone-200 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onUpdateMeta({ dmNotes: dmNotesDraft })}
                className="mt-1.5 w-full rounded-lg bg-amber-500/20 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
              >
                Guardar directrices del DM
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
