"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Backpack, Footprints, Heart, Shield, Skull, Sparkles, Swords } from "lucide-react";
import { buildEnemyStatBlock, statMod } from "@/lib/bestiary";
import { ABILITY_LABELS, CONDITIONS } from "@/lib/srd5e";
import { AbilityKey, Combatant } from "@/types/game";

const ABILITY_ORDER: AbilityKey[] = ["str", "dex", "con", "int", "wis", "cha"];

const MORALE: Record<string, { label: string; cls: string }> = {
  steady: { label: "Firme", cls: "text-emerald-300" },
  shaken: { label: "Vacilante", cls: "text-amber-300" },
  broken: { label: "Quebrado", cls: "text-rose-300" },
};

/** Health as the 5e table usually describes it to players, not the exact number. */
function healthWord(cur: number, max: number) {
  const pct = cur / Math.max(1, max);
  if (cur <= 0) return "Caído";
  if (pct >= 1) return "Ileso";
  if (pct > 0.66) return "Rasguños";
  if (pct > 0.33) return "Herido";
  return "Malherido";
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 border-b border-amber-400/15 pb-0.5 font-display text-[10px] font-bold uppercase tracking-[0.14em] text-[#e6be72]/85">
        {icon}
        {title}
      </div>
      {children}
    </div>
  );
}

function Chips({ label, items, cls }: { label: string; items?: string[]; cls: string }) {
  if (!items?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-stone-400">{label}:</span>
      {items.map((i) => (
        <span key={i} className={`rounded border px-1.5 py-px text-[10px] ${cls}`}>
          {i}
        </span>
      ))}
    </div>
  );
}

/** The "examine" sheet of a combatant: what a 5e stat block tells, laid out to read at a glance. */
export function EnemyStatCard({ unit, distanceFt }: { unit: Combatant; distanceFt?: number | null }) {
  const block = unit.statBlock ?? buildEnemyStatBlock(unit);
  const hpPct = Math.max(0, Math.min(100, Math.round((unit.currentHp / Math.max(1, unit.maxHp)) * 100)));
  const enemy = unit.kind === "enemy";
  const morale = unit.morale ? MORALE[unit.morale] : null;

  return (
    <div className="space-y-2.5">
      {/* Header */}
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className={`font-serif text-[15px] font-bold leading-tight ${enemy ? "text-rose-100" : "text-emerald-100"}`}>{unit.name}</div>
            <div className="text-[11px] italic text-stone-400">
              {[block.creatureType, block.size].filter(Boolean).join(" · ") || "Criatura"}
            </div>
          </div>
          {block.cr && (
            <span className="shrink-0 rounded-md border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200" title="Valor de desafío">
              VD {block.cr}
            </span>
          )}
        </div>

        {/* HP / AC / speed */}
        <div className="mt-2 flex items-center gap-2">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center" title="Clase de Armadura">
            <Shield className="absolute h-9 w-9 text-sky-400/35" strokeWidth={1.5} />
            <span className="relative font-mono text-[13px] font-bold text-sky-100">{unit.ac}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-0.5 flex items-center justify-between text-[10px]">
              <span className="flex items-center gap-1 text-rose-200">
                <Heart className="h-3 w-3" /> {unit.currentHp}/{unit.maxHp} PG
              </span>
              <span className="text-stone-400">{healthWord(unit.currentHp, unit.maxHp)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full border border-black/60 bg-black/60">
              <div
                className={`h-full transition-all ${enemy ? "bg-gradient-to-r from-rose-700 to-rose-500" : "bg-gradient-to-r from-emerald-700 to-emerald-400"}`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-stone-300">
          <span className="flex items-center gap-1">
            <Footprints className="h-3 w-3 text-sky-300" /> {block.speedFt ?? 30} pies
          </span>
          {typeof distanceFt === "number" && <span className="text-sky-200">A {distanceFt} pies de ti</span>}
          {morale && enemy && (
            <span>
              Moral: <span className={morale.cls}>{morale.label}</span>
            </span>
          )}
        </div>
      </div>

      {/* Abilities */}
      {block.abilities && (
        <div className="grid grid-cols-6 gap-1">
          {ABILITY_ORDER.map((k) => (
            <div key={k} className="rounded-md border border-amber-400/15 bg-black/35 py-1 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wide text-[#e6be72]/80">{ABILITY_LABELS[k].short}</div>
              <div className="font-mono text-[13px] font-bold leading-none text-stone-100">{statMod(block.abilities![k])}</div>
              <div className="font-mono text-[9px] text-stone-500">{block.abilities![k]}</div>
            </div>
          ))}
        </div>
      )}

      {/* Active conditions */}
      {(unit.conditions.length > 0 || unit.surprised || unit.dodging || unit.hidden) && (
        <div className="flex flex-wrap gap-1">
          {unit.surprised && <span className="rounded border border-purple-400/40 bg-purple-500/15 px-1.5 py-px text-[10px] text-purple-200">Sorprendido</span>}
          {unit.dodging && <span className="rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-px text-[10px] text-sky-200">Esquivando</span>}
          {unit.hidden && <span className="rounded border border-stone-400/40 bg-stone-500/15 px-1.5 py-px text-[10px] text-stone-200">Oculto</span>}
          {unit.conditions.map((c) => (
            <span key={c} title={CONDITIONS[c]?.hint} className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-px text-[10px] text-amber-200">
              {CONDITIONS[c]?.name ?? c}
            </span>
          ))}
        </div>
      )}

      {/* Defences */}
      {(block.resistances?.length || block.immunities?.length || block.vulnerabilities?.length || block.conditionImmunities?.length || block.senses) && (
        <div className="space-y-1">
          <Chips label="Resistente" items={block.resistances} cls="border-sky-400/35 bg-sky-500/10 text-sky-200" />
          <Chips label="Inmune" items={[...(block.immunities || []), ...(block.conditionImmunities || [])]} cls="border-stone-300/30 bg-white/5 text-stone-200" />
          <Chips label="Vulnerable" items={block.vulnerabilities} cls="border-rose-400/40 bg-rose-500/15 text-rose-200" />
          {block.senses && <div className="text-[10px] text-stone-400">Sentidos: <span className="text-stone-300">{block.senses}</span></div>}
        </div>
      )}

      {/* Equipment */}
      {block.equipment && block.equipment.length > 0 && (
        <Section icon={<Backpack className="h-3 w-3" />} title="Equipo">
          <div className="flex flex-wrap gap-1">
            {block.equipment.map((e) => (
              <span key={e} className="rounded-md border border-amber-400/25 bg-gradient-to-b from-amber-900/25 to-black/40 px-1.5 py-0.5 text-[10.5px] text-amber-100">
                {e}
              </span>
            ))}
          </div>
        </Section>
      )}

      {/* Traits */}
      {block.traits && block.traits.length > 0 && (
        <Section icon={<Sparkles className="h-3 w-3" />} title="Rasgos">
          <ul className="space-y-0.5 text-[10.5px] leading-snug">
            {block.traits.map((t) => (
              <li key={t.name}>
                <span className="font-semibold italic text-stone-100">{t.name}.</span>{" "}
                <span className="text-stone-400">{t.description}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* Actions: what it really hits with in this fight comes first */}
      <Section icon={<Swords className="h-3 w-3" />} title="Acciones">
        <ul className="space-y-0.5 text-[10.5px] leading-snug">
          {typeof unit.attackBonus === "number" && unit.damageDice && (
            <li>
              <span className="font-semibold text-rose-100">Ataque</span>{" "}
              <span className="font-mono text-amber-200">+{unit.attackBonus}</span>
              <span className="text-stone-400"> al impacto · </span>
              <span className="font-mono text-amber-200">{unit.damageDice}</span>
              <span className="text-stone-400"> de daño</span>
            </li>
          )}
          {(block.actions || []).map((a) => (
            <li key={a.name}>
              <span className="font-semibold italic text-stone-100">{a.name}.</span>{" "}
              <span className="text-stone-400">{a.description}</span>
            </li>
          ))}
          {(block.reactions || []).map((a) => (
            <li key={a.name}>
              <span className="font-semibold italic text-purple-200">Reacción · {a.name}.</span>{" "}
              <span className="text-stone-400">{a.description}</span>
            </li>
          ))}
        </ul>
      </Section>

      {unit.notes && <p className="border-t border-white/5 pt-1.5 text-[10.5px] italic leading-snug text-stone-400">{unit.notes}</p>}
      {block.inferred && (
        <p className="text-[9.5px] text-stone-500">Criatura desconocida: ficha estimada por lo que se ve de ella.</p>
      )}
      {unit.surrendered && unit.currentHp > 0 && (
        <p className="text-[10.5px] font-semibold text-stone-200">🏳 Se ha rendido: ya no lucha.</p>
      )}
      {unit.currentHp <= 0 && (
        <p className="flex items-center gap-1 text-[10.5px] text-stone-400">
          <Skull className="h-3 w-3" /> Fuera de combate
        </p>
      )}
    </div>
  );
}

const CARD_WIDTH = 330;
const MARGIN = 10;
const GAP = 8;

/** Examine card floating next to whatever was hovered (initiative portrait, list entry). */
export function EnemyHoverCard({ anchor, unit, distanceFt }: { anchor: DOMRect; unit: Combatant; distanceFt?: number | null }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = el.offsetHeight;
    const w = Math.min(CARD_WIDTH, vw - MARGIN * 2);
    // The initiative ribbon is at the top, so below is preferred
    const below = vh - anchor.bottom - MARGIN >= h + GAP || vh - anchor.bottom > anchor.top;
    let top = below ? anchor.bottom + GAP : anchor.top - h - GAP;
    top = Math.max(MARGIN, Math.min(top, vh - h - MARGIN));
    let left = anchor.left + anchor.width / 2 - w / 2;
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    setPos({ top, left });
  }, [anchor, unit.id]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      style={{
        position: "fixed",
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        width: Math.min(CARD_WIDTH, typeof window === "undefined" ? CARD_WIDTH : window.innerWidth - MARGIN * 2),
        maxHeight: `calc(100vh - ${MARGIN * 2}px)`,
      }}
      className={`pointer-events-none z-[200] overflow-y-auto rounded-xl border bg-[#120f14]/97 p-3 text-left font-sans text-xs text-stone-200 shadow-[0_14px_38px_rgba(0,0,0,0.9)] backdrop-blur-md transition-opacity ${
        unit.kind === "enemy" ? "border-rose-400/40" : "border-emerald-400/40"
      } ${pos ? "opacity-100" : "opacity-0"}`}
    >
      <EnemyStatCard unit={unit} distanceFt={distanceFt} />
    </div>,
    document.body
  );
}
