"use client";

import React, { useMemo } from "react";
import { getSettlementModifiers } from "@/lib/simulation";
import {
  InventoryItem,
  LocationRecord,
  NpcRecord,
  QuestRecord,
  Spell,
} from "@/types/game";

export interface LoreIndex {
  npcs: NpcRecord[];
  locations: LocationRecord[];
  items: InventoryItem[];
  spells: Spell[];
  quests: QuestRecord[];
}

type EntityMatch =
  | { kind: "npc"; name: string; data: NpcRecord }
  | { kind: "location"; name: string; data: LocationRecord }
  | { kind: "item"; name: string; data: InventoryItem }
  | { kind: "spell"; name: string; data: Spell }
  | { kind: "quest"; name: string; data: QuestRecord };

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function EntityInlineLink({
  matchedText,
  entity,
}: {
  matchedText: string;
  entity: EntityMatch;
}) {
  const colorClass =
    entity.kind === "npc"
      ? "text-amber-300 decoration-amber-400/50 hover:text-amber-200"
      : entity.kind === "location"
        ? "text-sky-300 decoration-sky-400/50 hover:text-sky-200"
        : entity.kind === "item"
          ? "text-purple-300 decoration-purple-400/50 hover:text-purple-200"
          : entity.kind === "spell"
            ? "text-fuchsia-300 decoration-fuchsia-400/50 hover:text-fuchsia-200"
            : "text-emerald-300 decoration-emerald-400/50 hover:text-emerald-200";

  return (
    <span className="group/lore relative inline-block">
      <span
        className={`cursor-help underline decoration-dotted underline-offset-4 transition ${colorClass}`}
      >
        {matchedText}
      </span>

      {/* Floating AAA cRPG Hover Tooltip */}
      <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-2 w-64 -translate-x-1/2 rounded-xl border border-amber-400/40 bg-[#120f1a]/98 p-3 text-left font-sans text-xs leading-snug text-stone-200 opacity-0 shadow-[0_14px_38px_rgba(0,0,0,0.9)] transition-all duration-150 group-hover/lore:visible group-hover/lore:opacity-100">
        {entity.kind === "npc" && (
          <>
            <span className="flex items-center justify-between gap-2">
              <strong className="font-display text-xs text-amber-200">
                {entity.data.name}
              </strong>
              <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                CA {entity.data.statblock?.ac ?? 11} · {entity.data.statblock?.currentHp ?? 11} PG
              </span>
            </span>
            <span className="mt-0.5 block text-[10px] text-stone-400">
              {entity.data.title} · {entity.data.status === "dead" ? "Muerto" : "Vivo"}
            </span>
            <span className="mt-1.5 flex gap-2 font-mono text-[10px]">
              <span className="text-emerald-300">Conf {entity.data.trust}</span>
              <span className="text-purple-300">Miedo {entity.data.fear}</span>
              <span className="text-amber-300">Resp {entity.data.respect}</span>
            </span>
            {entity.data.description && (
              <span className="mt-1.5 block text-[11px] text-stone-300">
                {entity.data.description}
              </span>
            )}
            {entity.data.memories?.length > 0 && (
              <span className="mt-1.5 block border-t border-stone-800 pt-1 text-[10px] italic text-purple-200/90">
                Último recuerdo: “{entity.data.memories[entity.data.memories.length - 1].summary}”
              </span>
            )}
          </>
        )}

        {entity.kind === "location" && (() => {
          const mods = getSettlementModifiers(entity.data);
          return (
            <>
              <span className="flex items-center justify-between gap-2">
                <strong className="font-display text-xs text-sky-200">
                  {entity.data.name}
                </strong>
                <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                  {mods.priceLabel}
                </span>
              </span>
              <span className="mt-0.5 block text-[10px] text-stone-400">
                {entity.data.populationSize} · Peligro: {entity.data.dangerLevel}
              </span>
              <span className="mt-1.5 flex gap-2 font-mono text-[10px]">
                <span className="text-amber-300">Rep {entity.data.reputation}</span>
                <span className="text-rose-300">Alerta {entity.data.guardAlert}%</span>
                <span className="text-emerald-300">Prosp {entity.data.prosperity}%</span>
              </span>
              {entity.data.description && (
                <span className="mt-1.5 block text-[11px] text-stone-300">
                  {entity.data.description}
                </span>
              )}
              {entity.data.rumors?.length > 0 && (
                <span className="mt-1.5 block border-t border-stone-800 pt-1 text-[10px] italic text-amber-200/90">
                  Rumor: “{entity.data.rumors[entity.data.rumors.length - 1].text}”
                </span>
              )}
            </>
          );
        })()}

        {entity.kind === "item" && (
          <>
            <strong className="font-display text-xs text-purple-200">
              {entity.data.name}
            </strong>
            <span className="mt-0.5 block text-[10px] text-stone-400">
              {entity.data.type.toUpperCase()}
              {entity.data.damageDice ? ` · Daño ${entity.data.damageDice}` : ""}
              {entity.data.quantity > 1 ? ` · x${entity.data.quantity}` : ""}
            </span>
            {entity.data.description && (
              <span className="mt-1.5 block text-[11px] text-stone-300">
                {entity.data.description}
              </span>
            )}
          </>
        )}

        {entity.kind === "spell" && (
          <>
            <strong className="font-display text-xs text-fuchsia-200">
              {entity.data.name}
            </strong>
            <span className="mt-0.5 block text-[10px] text-stone-400">
              {entity.data.level === 0 ? "Truco" : `Nivel ${entity.data.level}`} ·{" "}
              {entity.data.school} · {entity.data.range}
            </span>
            <span className="mt-1.5 block text-[11px] text-stone-300">
              {entity.data.description}
            </span>
          </>
        )}

        {entity.kind === "quest" && (
          <>
            <strong className="font-display text-xs text-emerald-200">
              {entity.data.title}
            </strong>
            <span className="mt-0.5 block text-[10px] uppercase text-stone-400">
              Misión · {entity.data.status}
            </span>
            {entity.data.description && (
              <span className="mt-1.5 block text-[11px] text-stone-300">
                {entity.data.description}
              </span>
            )}
          </>
        )}
      </span>
    </span>
  );
}

export function RichChronicleText({
  text,
  lore,
}: {
  text: string;
  lore?: LoreIndex;
}) {
  const { regex, lookup } = useMemo(() => {
    if (!lore) return { regex: null, lookup: new Map<string, EntityMatch>() };

    const all: EntityMatch[] = [
      ...lore.npcs.map((d) => ({ kind: "npc" as const, name: d.name, data: d })),
      ...lore.locations.map((d) => ({ kind: "location" as const, name: d.name, data: d })),
      ...lore.items.map((d) => ({ kind: "item" as const, name: d.name, data: d })),
      ...lore.spells.map((d) => ({ kind: "spell" as const, name: d.name, data: d })),
      ...lore.quests.map((d) => ({ kind: "quest" as const, name: d.title, data: d })),
    ].filter((e) => e.name && e.name.trim().length >= 3);

    // Sort longest names first so multi-word names match before substrings
    all.sort((a, b) => b.name.length - a.name.length);

    const map = new Map<string, EntityMatch>();
    const patterns: string[] = [];
    for (const item of all) {
      const key = item.name.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, item);
        patterns.push(escapeRegex(item.name.trim()));
      }
    }

    if (patterns.length === 0) return { regex: null, lookup: map };
    return {
      regex: new RegExp(`(?<![\\p{L}\\p{N}])(${patterns.join("|")})(?![\\p{L}\\p{N}])`, "giu"),
      lookup: map,
    };
  }, [lore]);

  const renderWithEntities = (plain: string, keyPrefix: string): React.ReactNode => {
    if (!regex) return plain;
    const parts = plain.split(regex);
    if (parts.length === 1) return plain;
    return parts.map((part, idx) => {
      const hit = lookup.get(part.toLowerCase());
      if (hit) {
        return (
          <EntityInlineLink
            key={`${keyPrefix}-e-${idx}`}
            matchedText={part}
            entity={hit}
          />
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{part}</React.Fragment>;
    });
  };

  const paragraphs = text.split(/\n\n+/);
  return (
    <>
      {paragraphs.map((p, pIdx) => {
        const tokens = p.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
        return (
          <p key={pIdx} className={pIdx > 0 ? "mt-3" : ""}>
            {tokens.map((tok, tIdx) => {
              if (tok.startsWith("**") && tok.endsWith("**")) {
                return (
                  <strong key={tIdx} className="font-semibold text-amber-100">
                    {renderWithEntities(tok.slice(2, -2), `p${pIdx}-b${tIdx}`)}
                  </strong>
                );
              }
              if (tok.startsWith("*") && tok.endsWith("*")) {
                return (
                  <em key={tIdx} className="italic text-stone-300">
                    {renderWithEntities(tok.slice(1, -1), `p${pIdx}-i${tIdx}`)}
                  </em>
                );
              }
              return (
                <React.Fragment key={tIdx}>
                  {renderWithEntities(tok, `p${pIdx}-n${tIdx}`)}
                </React.Fragment>
              );
            })}
          </p>
        );
      })}
    </>
  );
}
