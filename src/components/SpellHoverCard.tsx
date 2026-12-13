"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { abilityModifier, formatMod, proficiencyBonus } from "@/lib/rules";
import { ABILITY_LABELS } from "@/lib/srd5e";
import { getSpellReference, SCHOOL_LABELS } from "@/lib/spellReference";
import { inferSpellTacticalMeta } from "@/lib/spellTemplates";
import { Character, Spell } from "@/types/game";

const CARD_WIDTH = 320;
const MARGIN = 10;
const GAP = 8;

const SHAPE_LABEL: Record<string, string> = {
  sphere: "Esfera",
  cone: "Cono",
  line: "Línea",
  self: "Sobre ti",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <span className="w-[86px] shrink-0 text-[10px] uppercase tracking-wide text-purple-300/70">{label}</span>
      <span className="text-stone-100">{children}</span>
    </div>
  );
}

/** Everything a 5e player reads on a spell card, computed for this caster. */
export function SpellCardContent({ spell, character }: { spell: Spell; character: Character }) {
  const ref = getSpellReference(spell);
  const meta = inferSpellTacticalMeta(spell);
  const ability =
    character.spellcastingAbility ||
    (character.abilities.int >= character.abilities.wis && character.abilities.int >= character.abilities.cha
      ? "int"
      : character.abilities.wis >= character.abilities.cha
        ? "wis"
        : "cha");
  const mod = abilityModifier(character.abilities[ability]);
  const prof = proficiencyBonus(character.level);
  const saveDc = 8 + prof + mod;
  const attackBonus = prof + mod;
  const slot = spell.level > 0 ? character.spellSlots[String(spell.level)] : null;
  const school = SCHOOL_LABELS[spell.school?.toLowerCase()] || spell.school;
  const saveAbility = ref.save ?? meta.saveAbility;

  const components = [ref.verbal && "V", ref.somatic && "S", ref.material && "M"].filter(Boolean).join(", ");
  const area =
    meta.shape === "sphere"
      ? `${SHAPE_LABEL.sphere} de ${meta.radiusFt} pies de radio`
      : meta.shape === "cone" || meta.shape === "line"
        ? `${SHAPE_LABEL[meta.shape]} de ${meta.lengthFt} pies`
        : null;

  // Cantrips scale with character level
  let dice = spell.damageDice;
  if (dice && spell.level === 0) {
    const tier = character.level >= 17 ? 4 : character.level >= 11 ? 3 : character.level >= 5 ? 2 : 1;
    // 1 die at levels 1-4, 2 at 5, 3 at 11, 4 at 17 (whatever count the sheet stored)
    dice = dice.replace(/^\d*d/, `${tier}d`);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-serif text-sm font-bold text-amber-100">{spell.name}</div>
          <div className="text-[11px] italic text-purple-200/80">
            {spell.level === 0 ? `Truco de ${school.toLowerCase()}` : `${school} de nivel ${spell.level}`}
            {ref.ritual ? " (ritual)" : ""}
          </div>
        </div>
        {slot && (
          <span
            className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${
              slot.current > 0 ? "border-amber-400/40 bg-amber-500/15 text-amber-200" : "border-rose-400/40 bg-rose-500/15 text-rose-200"
            }`}
          >
            Espacios {slot.current}/{slot.max}
          </span>
        )}
      </div>

      <div className="space-y-1 border-y border-purple-400/20 py-2 text-[11px]">
        <Row label="Lanzamiento">{spell.castingTime || "1 acción"}</Row>
        <Row label="Alcance">{spell.range}</Row>
        {area && <Row label="Área">{area}</Row>}
        <Row label="Componentes">
          {components || "—"}
          {ref.material && <span className="text-stone-400"> ({ref.material})</span>}
        </Row>
        <Row label="Duración">
          {ref.concentration && !/concentraci/i.test(ref.duration)
            ? `Concentración, ${ref.duration.charAt(0).toLowerCase()}${ref.duration.slice(1)}`
            : ref.duration}
        </Row>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
        {ref.concentration && <span className="rounded border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-sky-200">◆ Concentración</span>}
        {ref.verbal && <span className="rounded border border-purple-400/30 bg-purple-500/10 px-1.5 py-0.5 text-purple-200">Verbal (cántico)</span>}
        {ref.somatic && <span className="rounded border border-purple-400/30 bg-purple-500/10 px-1.5 py-0.5 text-purple-200">Somático (gestos)</span>}
        {ref.material && <span className="rounded border border-purple-400/30 bg-purple-500/10 px-1.5 py-0.5 text-purple-200">Material</span>}
      </div>

      {(dice || saveAbility || ref.attack || meta.autoHit || meta.isHealing) && (
        <div className="space-y-1 rounded-lg border border-amber-400/20 bg-black/30 p-2 text-[11px]">
          {dice && (
            <Row label={meta.isHealing ? "Curación" : "Daño"}>
              <span className="font-mono font-bold text-amber-200">{dice}</span>
              {ref.damageType && !meta.isHealing && <span className="text-stone-300"> de {ref.damageType}</span>}
              {meta.isHealing && <span className="text-stone-300"> {formatMod(mod)} PG</span>}
            </Row>
          )}
          {meta.autoHit && <Row label="Impacto">Acierta siempre, sin tirada</Row>}
          {ref.attack && (
            <Row label="Ataque">
              <span className="font-mono text-amber-200">{formatMod(attackBonus)}</span> ataque de conjuro {ref.attack === "melee" ? "cuerpo a cuerpo" : "a distancia"}
            </Row>
          )}
          {saveAbility && !ref.attack && (
            <Row label="Salvación">
              {ABILITY_LABELS[saveAbility].name} <span className="font-mono text-amber-200">CD {saveDc}</span>
              {dice && !meta.isHealing && <span className="text-stone-400"> · mitad si la supera</span>}
              {meta.controlCondition && (
                <span className="text-stone-400"> · si falla: {meta.controlCondition === "prone" ? "derribado" : "apresado"}</span>
              )}
            </Row>
          )}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-stone-300">{spell.description}</p>
      {ref.higherLevels && (
        <p className="text-[10.5px] leading-snug text-stone-400">
          <span className="font-semibold text-purple-200/90">{spell.level === 0 ? "Mejora del truco: " : "A niveles superiores: "}</span>
          {ref.higherLevels}
        </p>
      )}
      {meta.narrativeOnly && (
        <p className="rounded border border-purple-400/25 bg-purple-500/10 p-1.5 text-[10.5px] text-purple-100/90">
          No usa el tablero: escribe en el chat «Lanzo {spell.name}…» y el DM aplicará su efecto.
        </p>
      )}
    </div>
  );
}

/** The spell card floating over the hotbar; in a portal so no scrolling container clips it. */
export function SpellHoverCard({ anchor, spell, character }: { anchor: DOMRect; spell: Spell; character: Character }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = el.offsetHeight;
    const w = Math.min(CARD_WIDTH, vw - MARGIN * 2);
    // The hotbar sits at the bottom of the screen, so the card prefers to open above it
    const above = anchor.top - MARGIN >= h + GAP || anchor.top > vh - anchor.bottom;
    let top = above ? anchor.top - h - GAP : anchor.bottom + GAP;
    top = Math.max(MARGIN, Math.min(top, vh - h - MARGIN));
    let left = anchor.left + anchor.width / 2 - w / 2;
    left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    setPos({ top, left });
  }, [anchor, spell.id]);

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
      className={`pointer-events-none z-[200] overflow-y-auto rounded-xl border border-purple-400/45 bg-[#120f1a]/98 p-3 text-left font-sans text-xs leading-snug text-stone-200 shadow-[0_14px_38px_rgba(0,0,0,0.9)] backdrop-blur-md transition-opacity ${
        pos ? "opacity-100" : "opacity-0"
      }`}
    >
      <SpellCardContent spell={spell} character={character} />
    </div>,
    document.body
  );
}
