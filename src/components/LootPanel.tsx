"use client";

import React, { useMemo, useState } from "react";
import { Coins, Gem, Package, Shield, Sparkles, Swords, X } from "lucide-react";
import { CombatLoot, LootEntry } from "@/types/game";

interface LootPanelProps {
  loot: CombatLoot;
  disabled: boolean;
  onTake: (lootIds: string[], takeGold: boolean) => void;
}

function iconFor(entry: LootEntry) {
  switch (entry.item.type) {
    case "weapon":
      return <Swords className="h-4 w-4 text-rose-200" />;
    case "armor":
      return <Shield className="h-4 w-4 text-sky-200" />;
    case "consumable":
      return <Sparkles className="h-4 w-4 text-emerald-200" />;
    default:
      return /anillo|amuleto|colgante|gema/i.test(entry.item.name)
        ? <Gem className="h-4 w-4 text-fuchsia-200" />
        : <Package className="h-4 w-4 text-amber-200" />;
  }
}

function detailOf(entry: LootEntry): string {
  const it = entry.item;
  if (it.type === "weapon" && it.damageDice) return `${it.damageDice} ${it.damageType || ""}`.trim();
  if (it.type === "armor") return it.acBonus ? `+${it.acBonus} CA` : it.acBase ? `CA ${it.acBase}${it.maxDexBonus === 0 ? "" : it.maxDexBonus ? " + DES (máx. 2)" : " + DES"}` : "";
  if (it.type === "consumable") return it.description;
  return "";
}

/**
 * The spoils of the fight just won: everything the fallen carried, merged by name. The player picks
 * what goes into the bag; whatever is left stays on the battlefield.
 */
export function LootPanel({ loot, disabled, onTake }: LootPanelProps) {
  // Valuable gear and consumables start ticked; cheap bulky stuff does not
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(loot.items.filter((e) => e.item.type === "consumable" || (e.valueGp ?? 0) >= 20).map((e) => e.id))
  );
  const [gold, setGold] = useState(true);
  const totalValue = useMemo(
    () => loot.items.filter((e) => picked.has(e.id)).reduce((sum, e) => sum + (e.valueGp ?? 0) * e.item.quantity, 0),
    [loot.items, picked]
  );

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="loot-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="liquid-glass w-full max-w-lg rounded-2xl border-amber-400/40 p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-amber-400/20 pb-2.5">
          <div>
            <p className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300/80">Victoria</p>
            <h2 id="loot-title" className="font-display text-lg font-bold text-amber-100">{loot.title}</h2>
            <p className="text-xs text-stone-400">Elige qué te llevas. Lo demás se queda en el suelo.</p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onTake([], false)}
            aria-label="Dejarlo todo"
            className="rounded-lg p-1 text-stone-400 hover:bg-white/10 hover:text-stone-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="mt-3 max-h-[50vh] space-y-1.5 overflow-y-auto pr-1">
          {loot.gold > 0 && (
            <li>
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 hover:bg-amber-500/15">
                <input type="checkbox" checked={gold} onChange={() => setGold((v) => !v)} className="h-4 w-4 accent-amber-400" />
                <Coins className="h-4 w-4 text-amber-300" />
                <span className="flex-1 text-sm font-semibold text-amber-100">{loot.gold} piezas de oro</span>
                <span className="text-[11px] text-stone-400">Bolsas de los caídos</span>
              </label>
            </li>
          )}
          {loot.items.map((entry) => {
            const on = picked.has(entry.id);
            const detail = detailOf(entry);
            return (
              <li key={entry.id}>
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition ${
                    on ? "border-amber-300/45 bg-white/[0.07]" : "border-white/10 bg-black/25 opacity-75 hover:opacity-100"
                  }`}
                >
                  <input type="checkbox" checked={on} onChange={() => toggle(entry.id)} className="h-4 w-4 accent-amber-400" />
                  {iconFor(entry)}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-100">
                      {entry.item.name}
                      {entry.item.quantity > 1 && <span className="ml-1 text-amber-200">×{entry.item.quantity}</span>}
                    </span>
                    <span className="block truncate text-[11px] text-stone-400">
                      {detail ? `${detail} · ` : ""}de {entry.from}
                    </span>
                  </span>
                  {typeof entry.valueGp === "number" && entry.valueGp > 0 && (
                    <span className="shrink-0 font-mono text-[11px] text-amber-200/80">~{entry.valueGp} po</span>
                  )}
                </label>
              </li>
            );
          })}
          {loot.items.length === 0 && loot.gold === 0 && (
            <li className="text-sm italic text-stone-400">No hay nada de valor.</li>
          )}
        </ul>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-amber-400/20 pt-3">
          <span className="text-xs text-stone-400">
            {picked.size} objeto{picked.size === 1 ? "" : "s"}
            {totalValue > 0 ? ` · ~${totalValue} po` : ""}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onTake(loot.items.map((e) => e.id), true)}
              className="rounded-xl border border-amber-400/35 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/15 cursor-pointer disabled:opacity-40"
            >
              Cogerlo todo
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onTake([...picked], gold)}
              className="brass-button rounded-xl px-3.5 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-40"
            >
              Llevarme lo marcado
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
