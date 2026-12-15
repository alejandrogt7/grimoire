"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  BookMarked,
  CheckCircle2,
  Flag,
  HeartCrack,
  MapPin,
  ScrollText,
  Star,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { buildDiary, computeHeroStats, DiaryKind } from "@/lib/heroStats";
import { CampaignBundle } from "@/types/game";
import { Medallion } from "./GamePanels";

const KIND_ICON: Record<DiaryKind, React.ReactNode> = {
  start: <Flag className="h-3.5 w-3.5" />,
  chapter: <BookMarked className="h-3.5 w-3.5" />,
  place: <MapPin className="h-3.5 w-3.5" />,
  person: <UserRound className="h-3.5 w-3.5" />,
  quest: <ScrollText className="h-3.5 w-3.5" />,
  step: <CheckCircle2 className="h-3.5 w-3.5" />,
  victory: <Trophy className="h-3.5 w-3.5" />,
  downed: <HeartCrack className="h-3.5 w-3.5" />,
  level: <Star className="h-3.5 w-3.5" />,
};

const KIND_COLOR: Partial<Record<DiaryKind, string>> = {
  victory: "text-[var(--gold-2)] border-[var(--gold-dim)]",
  level: "text-[var(--gold-2)] border-[var(--gold-dim)]",
  downed: "text-rose-300 border-rose-400/40",
  chapter: "text-stone-100 border-[var(--line-2)]",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
}

function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function Tile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-[4px] border border-[var(--line)] bg-white/[0.015] px-3 py-2.5" title={hint}>
      <div className="tabular font-display text-[22px] leading-none text-stone-100">{value}</div>
      <div className="mt-1.5 text-[11.5px] leading-tight text-stone-500">{label}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="label mb-2.5">{title}</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{children}</div>
    </section>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const num = (n: number) => n.toLocaleString("es-ES");

export function DiaryModal({
  open,
  bundle,
  onClose,
}: {
  open: boolean;
  bundle: CampaignBundle;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"diary" | "stats">("diary");
  const stats = useMemo(() => (open ? computeHeroStats(bundle) : null), [open, bundle]);
  const diary = useMemo(() => (open ? buildDiary(bundle) : []), [open, bundle]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !stats) return null;
  const { character } = bundle;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/70 backdrop-blur-md animate-fade-in sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-strong flex w-full max-w-4xl flex-col overflow-hidden border-t-[var(--gold-dim)] sm:max-h-[88vh] sm:rounded-[5px]"
      >
        <div className="flex items-center gap-3.5 border-b border-[var(--line)] px-5 py-4">
          <Medallion name={character.name} size={52} src={character.tokenImageUrl} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-[22px] leading-tight text-[#ead3a6]">Diario de {character.name}</h2>
            <p className="truncate text-[12px] text-stone-500">
              {character.race} · {character.className} {character.level}
              {stats.world.day ? ` · Día ${stats.world.day} en el mundo` : ""} · {stats.play.sessions}{" "}
              {stats.play.sessions === 1 ? "sesión" : "sesiones"} · {formatMinutes(stats.play.minutes)} jugadas
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[4px] text-stone-400 hover:bg-white/5 hover:text-stone-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-1 border-b border-[var(--line)] px-5" role="tablist">
          {(
            [
              ["diary", "Crónica"],
              ["stats", "Estadísticas"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`-mb-px border-b-2 px-3 py-2.5 text-[13px] transition cursor-pointer ${
                tab === id ? "border-[var(--gold)] text-[var(--gold-2)]" : "border-transparent text-stone-500 hover:text-stone-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {tab === "diary" ? (
            diary.length === 0 ? (
              <p className="py-10 text-center text-[13px] italic text-stone-500">Tu historia aún no ha empezado.</p>
            ) : (
              <ol className="space-y-7">
                {diary.map((s) => (
                  <li key={s.number}>
                    <div className="mb-3 flex items-baseline gap-2">
                      <span className="font-display text-[16px] text-stone-100">Sesión {s.number}</span>
                      <span className="text-[11.5px] text-stone-600">{formatDate(s.startedAt)}</span>
                    </div>
                    <ol className="relative ml-[13px] space-y-3 border-l border-[var(--line-2)] pl-5">
                      {s.entries.map((e, i) => (
                        <li key={`${e.at}-${i}`} className="relative">
                          <span
                            className={`absolute -left-[33px] top-0 grid h-[26px] w-[26px] place-items-center rounded-full border bg-[#121316] ${
                              KIND_COLOR[e.kind] || "text-stone-400 border-[var(--line-2)]"
                            }`}
                          >
                            {KIND_ICON[e.kind]}
                          </span>
                          <div className={`text-[14px] leading-snug ${e.kind === "chapter" ? "font-display text-[15.5px]" : ""} text-stone-200`}>
                            {e.title}
                          </div>
                          {e.text && (
                            <p className={`mt-0.5 text-[12.5px] leading-relaxed text-stone-500 ${e.kind === "chapter" ? "font-prose text-[13.5px] text-stone-400" : ""}`}>
                              {e.text}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ol>
            )
          ) : (
            <>
              <Section title="Aventura">
                <Tile label="Sesiones de juego" value={stats.play.sessions} />
                <Tile label="Tiempo jugado" value={formatMinutes(stats.play.minutes)} hint="Calculado por los mensajes: una pausa de más de 40 minutos empieza otra sesión" />
                <Tile label="Acciones tuyas" value={num(stats.play.actions)} />
                <Tile label="Preguntas al Master" value={num(stats.play.oocQuestions)} />
                <Tile label="Palabras narradas" value={num(stats.play.wordsNarrated)} />
                {stats.world.day !== null && <Tile label="Días en el mundo" value={stats.world.day} />}
                <Tile label="Nivel" value={stats.hero.level} />
                <Tile label="Oro" value={`${num(stats.hero.gold)} po`} />
              </Section>

              <Section title="Mundo">
                <Tile label="Lugares conocidos" value={stats.world.placesKnown} />
                <Tile label="Personas conocidas" value={stats.world.peopleKnown} />
                <Tile label="Te aprecian" value={stats.world.friends} hint="Personas con confianza o buena disposición alta" />
                <Tile label="Te quieren mal" value={stats.world.foes} />
                <Tile label="Misiones cumplidas" value={stats.world.questsCompleted} />
                <Tile label="Misiones en curso" value={stats.world.questsActive} />
                <Tile label="Misiones fallidas" value={stats.world.questsFailed} />
                <Tile label="Capítulos" value={stats.world.chapters} />
              </Section>

              <Section title="Combate">
                <Tile label="Combates" value={stats.combat.fights} />
                <Tile label="Victorias" value={stats.combat.victories} />
                <Tile label="Enemigos abatidos" value={stats.combat.kills} hint="Los que cayeron por tus golpes y conjuros" />
                <Tile label="Veces que caíste" value={stats.combat.timesDowned} />
                <Tile label="Daño causado" value={num(stats.combat.damageDealt)} />
                <Tile label="Daño recibido" value={num(stats.combat.damageTaken)} />
              </Section>
              {stats.combat.bestHit && (
                <div className="-mt-3 mb-6 rounded-[4px] border border-[var(--gold-dim)] bg-[rgba(200,163,107,.06)] px-3 py-2.5">
                  <div className="label mb-1">Tu mejor golpe · {stats.combat.bestHit.amount} de daño</div>
                  <div className="text-[13px] text-stone-300">{stats.combat.bestHit.text}</div>
                </div>
              )}
              {stats.combat.foesDefeated.length > 0 && (
                <div className="-mt-3 mb-6 flex flex-wrap gap-1.5">
                  {stats.combat.foesDefeated.map((f) => (
                    <span key={f.name} className="rounded-[3px] border border-[var(--line)] px-2 py-0.5 text-[12px] text-stone-400">
                      {f.name}
                      {f.count > 1 && <b className="ml-1 font-medium text-stone-200">×{f.count}</b>}
                    </span>
                  ))}
                </div>
              )}

              <Section title="Dados">
                <Tile label="Tiradas de d20" value={stats.dice.d20Rolls} />
                <Tile label="20 naturales" value={stats.dice.nat20} />
                <Tile label="1 naturales" value={stats.dice.nat1} />
                <Tile label="Media del d20" value={stats.dice.average?.toLocaleString("es-ES") ?? "—"} hint="Lo normal ronda 10,5" />
                <Tile
                  label="Pruebas superadas"
                  value={pct(stats.dice.checksPassed, stats.dice.checks)}
                  hint={`${stats.dice.checksPassed} de ${stats.dice.checks} tiradas contra una CD`}
                />
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
