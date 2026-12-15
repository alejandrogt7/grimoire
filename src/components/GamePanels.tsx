"use client";

import React from "react";
import { ArrowUpCircle, Backpack, Coins, Shield, Sparkles } from "lucide-react";
import { CONDITIONS } from "@/lib/srd5e";
import { Character, Companion, QuestRecord, RollResult, SceneState } from "@/types/game";

/** Round portrait medallion: the portrait if there is one, else the initial in a ringed coin (bronze for the hero, green for allies). */
export function Medallion({
  name,
  size = 44,
  tone = "hero",
  src,
}: {
  name: string;
  size?: number;
  tone?: "hero" | "ally" | "foe";
  src?: string | null;
}) {
  const palette =
    tone === "ally"
      ? { color: "#c3d6b5", border: "#3f5634", bg: "radial-gradient(circle at 35% 28%,#2b3527,#121510 72%)", ring: "rgba(134,176,111,.15)" }
      : tone === "foe"
        ? { color: "#d9a197", border: "rgba(196,70,59,.45)", bg: "radial-gradient(circle at 35% 30%,#3a2220,#171212 70%)", ring: "rgba(196,70,59,.12)" }
        : { color: "#e2c48f", border: "#6f5a3b", bg: "radial-gradient(circle at 35% 28%,#3a3224,#15130f 72%)", ring: "rgba(200,163,107,.18)" };
  return (
    <div
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-full font-display"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.4),
        color: palette.color,
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        boxShadow: `inset 0 0 0 3px #111316, inset 0 0 0 4px ${palette.ring}`,
        overflow: "hidden",
      }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover object-top" draggable={false} />
      ) : (
        name.trim().charAt(0).toUpperCase() || "?"
      )}
    </div>
  );
}

/** Thin life bar: red for the hero and foes, green for allies. */
export function HpBar({ current, max, tone = "hero", height = 4 }: { current: number; max: number; tone?: "hero" | "ally"; height?: number }) {
  const pct = Math.max(0, Math.min(100, Math.round((current / Math.max(1, max)) * 100)));
  return (
    <div className="relative overflow-hidden rounded-[1px] bg-white/[0.06]" style={{ height }}>
      <div
        className="absolute inset-y-0 left-0 transition-[width] duration-500"
        style={{
          width: `${pct}%`,
          background: tone === "ally" ? "linear-gradient(90deg,#55753f,#86b06f)" : "linear-gradient(90deg,#8f2e27,#c4463b)",
        }}
      />
    </div>
  );
}

/** Left column: the hero, the companions, what the hero is holding (concentration) and quick access. */
export function PartyPanel({
  character,
  companions,
  canLevelUp,
  onOpenSheet,
  onLevelUp,
}: {
  character: Character;
  companions: Companion[];
  canLevelUp: boolean;
  onOpenSheet: () => void;
  onLevelUp: () => void;
}) {
  return (
    <div className="panel panel-orn rounded-[4px]">
      <button
        type="button"
        onClick={onOpenSheet}
        title="Abrir ficha y equipo"
        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-white/[0.02] cursor-pointer"
      >
        <Medallion name={character.name} size={46} src={character.tokenImageUrl} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-[16px] leading-tight text-stone-100">{character.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] text-stone-600">
            {character.race} · {character.className} {character.level}
          </div>
          <div className="mt-2">
            <HpBar current={character.currentHp} max={character.maxHp} />
          </div>
          <div className="tabular mt-1.5 flex justify-between text-[11.5px] text-stone-400">
            <span>
              <b className="font-medium text-stone-100">{character.currentHp}</b> / {character.maxHp}
            </span>
            <span className="flex items-center gap-2.5">
              <span className="flex items-center gap-1" title="Clase de armadura"><Shield className="h-3 w-3" />{character.ac}</span>
              <span className="flex items-center gap-1" title="Oro"><Coins className="h-3 w-3" />{character.gold}</span>
            </span>
          </div>
        </div>
      </button>

      {companions.map((c) => (
        <div key={c.id} className="flex items-center gap-3 border-t border-[var(--line)] px-3.5 py-3">
          <Medallion name={c.name} size={40} tone="ally" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-[15px] leading-tight text-stone-100">{c.name}</div>
            <div className="mt-0.5 truncate text-[11.5px] text-stone-600">{c.role}</div>
            <div className="mt-2">
              <HpBar current={c.currentHp} max={c.maxHp} tone="ally" />
            </div>
            <div className="tabular mt-1.5 flex justify-between text-[11.5px] text-stone-400">
              <span>
                <b className="font-medium text-stone-100">{c.currentHp}</b> / {c.maxHp}
              </span>
              <span>CA {c.ac}</span>
            </div>
          </div>
        </div>
      ))}

      {(character.conditions.length > 0 || character.concentration) && (
        <div className="space-y-2 border-t border-[var(--line)] px-3.5 py-3 text-[12px] text-stone-400">
          {character.concentration && (
            <div className="flex items-center gap-2.5">
              <span className="grid h-[22px] w-[22px] place-items-center rounded-[3px] border border-[#1d3b44] bg-[rgba(121,184,201,.06)] text-[var(--arcane)]">
                <Sparkles className="h-3 w-3" />
              </span>
              <span>
                Concentrada en <b className="font-medium text-stone-100">{character.concentration.spellName}</b>
              </span>
            </div>
          )}
          {character.conditions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {character.conditions.map((c) => (
                <span
                  key={c}
                  title={CONDITIONS[c]?.hint}
                  className="rounded-[3px] border border-[rgba(196,70,59,.35)] bg-[rgba(196,70,59,.08)] px-2 py-0.5 text-[11.5px] text-[#e0aaa1]"
                >
                  {CONDITIONS[c]?.name || c}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex gap-1.5 border-t border-[var(--line)] p-2.5">
        <button
          type="button"
          onClick={onOpenSheet}
          className="brass-pill inline-flex flex-1 items-center justify-center gap-1.5 rounded-[3px] px-2 py-1.5 text-[12px] text-stone-300 hover:text-stone-100 cursor-pointer"
        >
          <Backpack className="h-3.5 w-3.5" /> Ficha y equipo
        </button>
        {canLevelUp && (
          <button
            type="button"
            onClick={onLevelUp}
            className="brass-button inline-flex flex-1 items-center justify-center gap-1.5 rounded-[3px] px-2 py-1.5 text-[12px] cursor-pointer"
          >
            <ArrowUpCircle className="h-3.5 w-3.5" /> Subir a {character.level + 1}
          </button>
        )}
      </div>
    </div>
  );
}

/** The active quests with their objectives, as a journal page in the side column. */
export function QuestPanel({ quests, onOpenJournal }: { quests: QuestRecord[]; onOpenJournal: () => void }) {
  // The hero's own quest leads; it is what moves them from the first scene.
  const active = quests
    .filter((q) => q.status === "active")
    .sort((a, b) => Number(Boolean(b.personal)) - Number(Boolean(a.personal)))
    .slice(0, 3);
  return (
    <div className="panel rounded-[4px] p-3.5">
      <div className="flex items-center justify-between">
        <span className="label">Misiones</span>
        <button type="button" onClick={onOpenJournal} className="text-[11.5px] text-stone-500 hover:text-stone-300 cursor-pointer">
          Diario
        </button>
      </div>
      {active.length === 0 ? (
        <p className="mt-3 font-prose text-[14px] italic text-stone-500">Ninguna misión en curso.</p>
      ) : (
        active.map((q, i) => (
          <div key={q.id} className={i ? "mt-4 border-t border-[var(--line)] pt-3" : "mt-2"}>
            {q.personal && <span className="label text-[var(--gold)]">Personal</span>}
            <h4 className="font-display text-[15px] text-stone-100">{q.title}</h4>
            <ul className="mt-1.5 space-y-1">
              {(q.objectives.length ? q.objectives : [{ text: q.description, done: false }]).slice(-4).map((o, j) => (
                <li
                  key={j}
                  className={`flex items-start gap-2.5 text-[12.5px] leading-snug ${
                    o.done ? "text-stone-600 line-through decoration-white/15" : "text-stone-400"
                  }`}
                >
                  <span
                    className={`mt-[5px] h-[7px] w-[7px] shrink-0 rotate-45 border border-[var(--gold-dim)] ${o.done ? "bg-[var(--gold-dim)]" : ""}`}
                  />
                  <span className="line-clamp-2">{o.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

/** Where the hero stands and when. */
export function PlacePanel({
  place,
  time,
  region,
  scene,
}: {
  place: string;
  time: string;
  region?: string;
  scene?: SceneState | null;
}) {
  const spot = scene?.place && scene.place !== place ? scene.place : null;
  return (
    <div className="panel rounded-[4px] p-3.5">
      <span className="label">Lugar</span>
      <div className="mt-2 font-display text-[17px] leading-tight text-stone-100">{spot || place}</div>
      {spot ? (
        <div className="mt-0.5 text-[11.5px] text-stone-600">{place}</div>
      ) : (
        region && <div className="mt-0.5 text-[11.5px] text-stone-600">{region}</div>
      )}
      <div className="mt-2 text-[12px] text-stone-400">{time}</div>
      {scene && scene.present.length > 0 && (
        <>
          <div className="label mt-3.5">Alrededor</div>
          <ul className="mt-1.5 space-y-1">
            {scene.present.slice(0, 8).map((p, i) => (
              <li key={i} className="flex items-start gap-2.5 text-[12.5px] leading-snug text-stone-400">
                <span className="mt-[6px] h-[5px] w-[5px] shrink-0 rounded-full bg-[var(--gold-dim)]" />
                <span>
                  {p.count ? `${p.count} × ` : ""}
                  {p.known && p.name && !p.label.includes(p.name) ? (
                    <>
                      <span className="text-stone-200">{p.name}</span>, {p.label}
                    </>
                  ) : (
                    p.label
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** A roll in the chronicle: the number, what was rolled, and the verdict in one quiet line. */
export function RollLine({ roll }: { roll: RollResult }) {
  const crit20 = roll.critical === "nat20";
  const crit1 = roll.critical === "nat1";
  const verdictColor = crit20 ? "var(--gold-2)" : roll.success === false || crit1 ? "var(--blood)" : roll.success ? "var(--life)" : "var(--text-3)";
  const verdict = crit20
    ? "Crítico"
    : crit1
      ? "Pifia"
      : typeof roll.dc === "number"
        ? roll.success
          ? "Éxito"
          : "Fallo"
        : "";
  return (
    <div
      className="my-3 flex items-center gap-3.5 rounded-r-[3px] border border-l-2 border-[var(--line)] bg-white/[0.015] px-3.5 py-2.5 text-[12.5px] text-stone-400"
      style={{ borderLeftColor: verdictColor }}
    >
      <span className="tabular min-w-[30px] text-center font-display text-[26px] leading-none text-stone-100">{roll.total}</span>
      <span className="min-w-0">
        <b className="block truncate text-[13px] font-medium text-stone-100">{roll.label}</b>
        <span className="tabular">
          {roll.diceFormula} [{roll.rawRolls.join(", ")}]
          {typeof roll.dc === "number" ? ` contra CD ${roll.dc}` : ""}
          {roll.damageRoll ? ` · ${roll.damageRoll.total} de daño ${roll.damageRoll.damageType}` : ""}
        </span>
      </span>
      {verdict && (
        <span className="ml-auto text-[10.5px] font-semibold uppercase tracking-[0.12em]" style={{ color: verdictColor }}>
          {verdict}
        </span>
      )}
    </div>
  );
}

/** Engine messages carry emoji markers (⚔️ 🛡️ ✨); the interface shows the words without them. */
export function stripEmoji(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B06}\u{2194}-\u{21FF}\u{FE0F}\u{200D}]/gu, "")
    .replace(/^[ \t]+/gm, "")
    .replace(/ {2,}/g, " ");
}
