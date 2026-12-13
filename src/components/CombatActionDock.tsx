"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Brain,
  EyeOff,
  FastForward,
  Flame,
  FlaskConical,
  Footprints,
  Hand,
  Heart,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
  Wind,
  X,
} from "lucide-react";
import { evaluateLineOfSightAndCover, getWeaponRangeInfo, tileDistanceFt } from "@/lib/battlemap";
import { combineAdvantage, findReactionSpell, hitChance, reactionPrefs, targetConditionMode } from "@/lib/combatExtras";
import { abilityModifier, getPrimaryAttackAbility, proficiencyBonus } from "@/lib/rules";
import { isPlayerTurnActive, normalizeEconomy } from "@/lib/combatEngine";
import { inferSpellTacticalMeta } from "@/lib/spellTemplates";
import { SpellHoverCard } from "./SpellHoverCard";
import { Character, CombatState, ReactionPrefs, Spell } from "@/types/game";

const REACTION_SPELL_RE = /^(escudo arcano|escudo|shield)$|contra(?:conjuro|hechizo)|counterspell/i;
const SELF_BUFF_RE = /armadura de mago|mage armor/i;

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

interface CombatActionDockProps {
  combat: CombatState;
  character: Character;
  selectedTargetId: string | null;
  activeSpell: Spell | null;
  shoveMode: boolean;
  disabled: boolean;
  onWeaponAttack: (targetId?: string, reckless?: boolean) => void;
  onSwapWeapon: (weaponId: string) => void;
  onToggleShoveMode: () => void;
  onSelectSpell: (spell: Spell | null) => void;
  onCombatMove: (
    move: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion"
  ) => void;
  onToggleCover: () => void;
  onEndTurn: () => void;
  onSetReactionPref?: (prefs: ReactionPrefs) => void;
  onEndConcentration?: () => void;
}

export function CombatActionDock({
  combat,
  character,
  selectedTargetId,
  activeSpell,
  shoveMode,
  disabled,
  onWeaponAttack,
  onSwapWeapon,
  onToggleShoveMode,
  onSelectSpell,
  onCombatMove,
  onToggleCover,
  onEndTurn,
  onSetReactionPref,
  onEndConcentration,
}: CombatActionDockProps) {
  const [spellsOpen, setSpellsOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [hoveredSpell, setHoveredSpell] = useState<{ spell: Spell; anchor: DOMRect } | null>(null);

  const livingEnemies = useMemo(
    () => combat.combatants.filter((c) => c.kind === "enemy" && c.currentHp > 0 && !c.surrendered),
    [combat.combatants]
  );

  const activeTarget = useMemo(() => {
    if (selectedTargetId) {
      const found = livingEnemies.find((e) => e.id === selectedTargetId);
      if (found) return found;
    }
    return livingEnemies[0] || null;
  }, [livingEnemies, selectedTargetId]);

  const weapons = useMemo(
    () => character.inventory.filter((i) => i.type === "weapon"),
    [character.inventory]
  );

  if (!combat.active) return null;

  const econ = normalizeEconomy(combat.actionEconomy, character.speed || 30);
  const myTurn = isPlayerTurnActive(combat);
  const locked = disabled || !myTurn;

  const playerUnit = combat.combatants.find((c) => c.kind === "player");
  const weapon = weapons.find((i) => i.equipped) || weapons[0];
  const weaponName = weapon?.name || "Arma";
  const weaponRange = getWeaponRangeInfo(weapon);
  const hasGridCoords =
    playerUnit &&
    activeTarget &&
    typeof playerUnit.x === "number" &&
    typeof playerUnit.y === "number" &&
    typeof activeTarget.x === "number" &&
    typeof activeTarget.y === "number";
  const targetDistFt = hasGridCoords
    ? tileDistanceFt(
        { x: playerUnit.x!, y: playerUnit.y! },
        { x: activeTarget.x!, y: activeTarget.y! }
      )
    : null;
  const maxWeaponFt =
    weaponRange.isRanged || weaponRange.isThrown
      ? weaponRange.longFt
      : weaponRange.meleeFt;
  const targetInRange = targetDistFt === null ? true : targetDistFt <= maxWeaponFt;

  // Odds of the weapon attack, as the engine will roll it (cover, high ground, advantage)
  const attackAbility = weapon?.attackAbility ?? getPrimaryAttackAbility(character);
  const coverEval =
    hasGridCoords && combat.battlemap
      ? evaluateLineOfSightAndCover(combat.battlemap, { x: playerUnit.x!, y: playerUnit.y! }, { x: activeTarget.x!, y: activeTarget.y! })
      : undefined;
  const coverBonus = Math.max(activeTarget?.cover ? 2 : 0, coverEval?.acBonus ?? 0);
  const attackBonus =
    abilityModifier(character.abilities[attackAbility]) + proficiencyBonus(character.level) + (coverEval?.highGroundBonus ?? 0);
  const rangedShot = weaponRange.isRanged || (weaponRange.isThrown && (targetDistFt ?? 5) > 5);
  const enemyAdjacent =
    hasGridCoords &&
    livingEnemies.some(
      (e) => typeof e.x === "number" && typeof e.y === "number" && tileDistanceFt({ x: playerUnit.x!, y: playerUnit.y! }, { x: e.x, y: e.y }) <= 5
    );
  const condMode = activeTarget ? targetConditionMode(activeTarget, targetDistFt ?? 5) : { advantage: false, disadvantage: false };
  const attackMode = combineAdvantage(
    Boolean(playerUnit?.hidden) || condMode.advantage,
    (rangedShot && Boolean(enemyAdjacent)) ||
      (rangedShot && targetDistFt !== null && targetDistFt > weaponRange.normalFt) ||
      condMode.disadvantage ||
      Boolean(playerUnit?.conditions.includes("prone") || playerUnit?.conditions.includes("restrained"))
  );
  const attackOdds = activeTarget ? Math.round(hitChance(attackBonus, activeTarget.ac + coverBonus, attackMode) * 100) : 0;
  const coverLabel = coverBonus >= 5 ? "cobertura ¾ (+5)" : coverBonus >= 2 ? "cobertura media (+2)" : "";

  const prefs = reactionPrefs(character);
  const reactionToggles: Array<{ key: keyof ReactionPrefs; label: string; hint: string }> = [
    ...(findReactionSpell(character, "shield")
      ? [{ key: "shield" as const, label: "Escudo", hint: "Lanza Escudo (+5 CA) solo cuando un golpe te acertaría y así fallaría." }]
      : []),
    ...(findReactionSpell(character, "counterspell")
      ? [{ key: "counterspell" as const, label: "Contraconjuro", hint: "Deshace el conjuro de un enemigo a 60 pies o menos (gasta un espacio de nivel 3+)." }]
      : []),
    { key: "opportunity", label: "Oportunidad", hint: "Golpea con tu arma cuerpo a cuerpo a quien huya de tu alcance." },
  ];
  const effects = character.activeEffects || [];
  const log = combat.log || combat.recentEvents || [];
  const hasPotion = character.inventory.some((i) => i.type === "consumable");
  const cls = character.className.toLowerCase();
  const isRogue = cls.includes("pícaro") || cls.includes("picaro");
  const isFighter = cls.includes("guerrero");
  const isBarbarian = cls.includes("bárbaro") || cls.includes("barbaro");
  const hasSpells = character.spells.length > 0;
  const slotLevels = Object.entries(character.spellSlots || {})
    .map(([lvl, s]) => ({ level: Number(lvl), max: s?.max ?? 0, current: Math.max(0, s?.current ?? 0) }))
    .filter((s) => s.level >= 1 && s.level <= 9 && s.max > 0)
    .sort((a, b) => a.level - b.level);

  const turnCompleteHint =
    econ.actionUsed &&
    (econ.bonusActionUsed || (!isRogue && !isFighter && !isBarbarian && !hasPotion));

  const cycleWeapon = () => {
    if (weapons.length <= 1) return;
    const curIdx = weapons.findIndex((w) => w.id === weapon?.id);
    const next = weapons[(curIdx + 1) % weapons.length];
    if (next) onSwapWeapon(next.id);
  };

  return (
    <div className="liquid-glass mx-auto mb-2.5 w-full max-w-4xl rounded-2xl border-amber-400/35 px-3.5 py-2.5">
      {/* Row 1: Strict Enforced 5e Action Economy Orbs + Weapon Quick-Swap + End Turn */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/15 pb-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono font-bold ${
              econ.actionUsed
                ? "border-stone-800 bg-black/30 text-stone-500 line-through"
                : "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
            }`}
          >
            ● Acción {econ.actionUsed ? "0" : "1"}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono font-bold ${
              econ.bonusActionUsed
                ? "border-stone-800 bg-black/30 text-stone-500 line-through"
                : "border-[#e6be72]/50 bg-amber-500/15 text-[#f4d48c]"
            }`}
          >
            ▲ Bonus {econ.bonusActionUsed ? "0" : "1"}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono font-bold ${
              econ.movementFtRemaining < 5
                ? "border-stone-800 bg-black/30 text-stone-500 line-through"
                : "border-sky-400/45 bg-sky-500/15 text-sky-200"
            }`}
          >
            👣 {econ.movementFtRemaining} pies ({Math.floor(econ.movementFtRemaining / 5)} cas.)
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono font-bold ${
              econ.reactionUsed
                ? "border-stone-800 bg-black/30 text-stone-500 line-through"
                : "border-purple-400/40 bg-purple-500/15 text-purple-200"
            }`}
          >
            ⚡ Reac {econ.reactionUsed ? "0" : "1"}
          </span>

          {weapons.length > 1 && (
            <button
              type="button"
              disabled={locked}
              onClick={cycleWeapon}
              title="Cambiar de arma rápido (acción gratuita)"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3" />
              {weaponName}
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={onEndTurn}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer disabled:opacity-45 ${
            turnCompleteHint || econ.actionUsed
              ? "brass-button animate-pulse"
              : "brass-pill text-[#f4d48c] hover:brightness-115"
          }`}
        >
          <FastForward className="h-3.5 w-3.5" />
          Terminar Turno
        </button>
      </div>

      {/* Spell slots, always in sight: one gem per slot, lit while it is available */}
      {slotLevels.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-400/15 py-1.5">
          <span className="font-display text-[10px] font-bold uppercase tracking-[0.14em] text-purple-200/80">Espacios</span>
          {slotLevels.map(({ level, max, current }) => (
            <div
              key={level}
              title={`Nivel ${level}: ${current} de ${max} espacios disponibles`}
              className={`flex items-center gap-1 rounded-lg border px-1.5 py-0.5 ${
                current > 0 ? "border-purple-400/30 bg-purple-500/10" : "border-stone-700/60 bg-black/30 opacity-60"
              }`}
            >
              <span className={`font-serif text-[11px] font-bold ${current > 0 ? "text-amber-200" : "text-stone-500"}`}>
                {ROMAN[level]}
              </span>
              <span className="flex items-center gap-[3px]">
                {Array.from({ length: max }, (_, i) => (
                  <span
                    key={i}
                    className={`block h-2.5 w-2.5 rotate-45 rounded-[2px] border ${
                      i < current
                        ? "border-purple-200/80 bg-gradient-to-br from-fuchsia-300 to-purple-600 shadow-[0_0_6px_rgba(192,132,252,0.75)]"
                        : "border-stone-500/50 bg-black/50"
                    }`}
                  />
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Concentration, active effects, automatic reactions and the combat log */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-amber-400/15 py-1.5 text-[11px]">
        {character.concentration && (
          <span
            title="Si recibes daño haces una salvación de Constitución (CD 10 o la mitad del daño) para mantenerla"
            className="inline-flex items-center gap-1 rounded-lg border border-sky-300/45 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-100"
          >
            <Brain className="h-3 w-3" />
            Concentración: {character.concentration.spellName}
            {onEndConcentration && (
              <button
                type="button"
                disabled={disabled}
                onClick={onEndConcentration}
                aria-label={`Dejar de concentrarte en ${character.concentration.spellName}`}
                className="ml-0.5 rounded p-0.5 text-sky-200/80 hover:bg-sky-400/25 hover:text-white cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        )}
        {effects.map((e) => (
          <span
            key={e.id}
            title={e.key === "shield" ? "Hasta el inicio de tu próximo turno" : e.key === "mage_armor" ? "CA base 13 + DES sin armadura, hasta tu próximo descanso largo" : undefined}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-300/40 bg-indigo-500/15 px-2 py-0.5 font-semibold text-indigo-100"
          >
            <Shield className="h-3 w-3" />
            {e.name}
            {e.acBonus ? ` +${e.acBonus} CA` : e.acBase ? ` (CA ${character.ac})` : ""}
          </span>
        ))}
        <span className="ml-auto inline-flex flex-wrap items-center gap-1">
          <span className="font-display text-[10px] font-bold uppercase tracking-[0.14em] text-purple-200/80">Reacciones</span>
          {reactionToggles.map((r) => {
            const on = prefs[r.key];
            return (
              <button
                key={r.key}
                type="button"
                role="switch"
                aria-checked={on}
                disabled={!onSetReactionPref}
                onClick={() => onSetReactionPref?.({ [r.key]: !on })}
                title={`${r.hint} ${on ? "Activada: se usa sola." : "Desactivada."}`}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-semibold transition cursor-pointer ${
                  on ? "border-purple-300/50 bg-purple-500/20 text-purple-100" : "border-stone-700/70 bg-black/30 text-stone-500"
                }`}
              >
                <span className={`block h-1.5 w-1.5 rounded-full ${on ? "bg-fuchsia-300 shadow-[0_0_5px_rgba(232,121,249,0.9)]" : "bg-stone-600"}`} />
                {r.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setLogOpen((v) => !v)}
            aria-expanded={logOpen}
            title="Todas las tiradas y sucesos de este combate"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-semibold cursor-pointer ${
              logOpen ? "border-amber-300/60 bg-amber-500/20 text-amber-100" : "border-amber-400/30 bg-white/[0.04] text-amber-200 hover:bg-amber-500/15"
            }`}
          >
            <ScrollText className="h-3 w-3" /> Registro
          </button>
        </span>
      </div>

      {logOpen && (
        <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-amber-400/20 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-stone-300">
          {log.length === 0 ? (
            <p className="italic text-stone-500">Aún no ha pasado nada.</p>
          ) : (
            [...log].reverse().map((line, i) => (
              <p
                key={`${log.length - i}`}
                className={line.startsWith("—") ? "mt-1 font-bold text-amber-200/90" : i === 0 ? "text-stone-100" : undefined}
              >
                {line}
              </p>
            ))
          )}
        </div>
      )}

      {/* Optional Expandable BG3 Spell Hotbar */}
      {hasSpells && spellsOpen && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-purple-400/30 bg-purple-950/25 p-2">
          {character.spells.map((sp) => {
            const slot = sp.level > 0 ? character.spellSlots[String(sp.level)] : null;
            // A leveled spell can always go up a slot (Fireball with a 4th-level slot)
            const castLevels = sp.level > 0 ? slotLevels.filter((s) => s.level >= sp.level && s.current > 0).map((s) => s.level) : [];
            const outOfSlots = sp.level > 0 && castLevels.length === 0;
            const isActive = activeSpell?.id === sp.id;
            const isReaction = REACTION_SPELL_RE.test(sp.name.trim());
            const isBonus = /adicional|bonus/i.test(sp.castingTime || "");
            const narrative = !isReaction && !SELF_BUFF_RE.test(sp.name) && inferSpellTacticalMeta(sp).narrativeOnly;
            const showCard = (el: HTMLElement) => setHoveredSpell({ spell: sp, anchor: el.getBoundingClientRect() });
            return (
              <span
                key={sp.id}
                className="inline-flex"
                onPointerEnter={(e) => showCard(e.currentTarget)}
                onPointerLeave={() => setHoveredSpell((h) => (h?.spell.id === sp.id ? null : h))}
                onFocus={(e) => showCard(e.currentTarget)}
                onBlur={() => setHoveredSpell(null)}
              >
              <button
                type="button"
                disabled={locked || (isBonus ? econ.bonusActionUsed : econ.actionUsed) || outOfSlots || narrative || isReaction}
                onClick={() => onSelectSpell(isActive ? null : sp)}
                aria-label={`${sp.name}, nivel ${sp.level}`}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition cursor-pointer disabled:opacity-30 ${
                  isActive
                    ? "border-orange-400 bg-orange-500/30 text-amber-100 shadow-lg"
                    : "border-purple-400/40 bg-purple-500/15 text-purple-100 hover:bg-purple-500/25"
                }`}
              >
                <Sparkles className="h-3 w-3 text-purple-300" />
                <span>{sp.name}</span>
                {narrative && <span className="text-[9px] font-normal italic text-purple-200/70">(chat)</span>}
                {isReaction && <span className="text-[9px] font-normal italic text-purple-200/70">(reacción)</span>}
                {isBonus && <span className="rounded bg-amber-500/25 px-1 font-mono text-[9px] text-amber-100">BON</span>}
                <span className="rounded bg-black/45 px-1 font-mono text-[9px] text-amber-200">
                  {sp.level === 0 ? "Truco" : `Nv.${sp.level} (${slot?.current ?? 0})`}
                </span>
              </button>
              {isActive && castLevels.length > 1 && (
                <span className="ml-1 inline-flex items-center gap-0.5 rounded-xl border border-orange-400/40 bg-black/40 px-1 py-0.5" role="group" aria-label="Nivel del espacio">
                  {castLevels.map((lvl) => {
                    const chosen = (activeSpell?.castAtLevel ?? castLevels[0]) === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onSelectSpell({ ...sp, castAtLevel: lvl })}
                        title={`Lanzar con un espacio de nivel ${lvl}${lvl > sp.level ? ` (+${lvl - sp.level} nivel${lvl - sp.level > 1 ? "es" : ""}: más daño)` : ""}`}
                        aria-pressed={chosen}
                        className={`rounded-lg px-1.5 font-serif text-[11px] font-bold cursor-pointer ${
                          chosen ? "bg-orange-500/40 text-amber-50" : "text-amber-200/70 hover:bg-white/10"
                        }`}
                      >
                        {ROMAN[lvl]}
                      </button>
                    );
                  })}
                </span>
              )}
              </span>
            );
          })}
        </div>
      )}
      {hasSpells && spellsOpen && hoveredSpell && (
        <SpellHoverCard anchor={hoveredSpell.anchor} spell={hoveredSpell.spell} character={character} />
      )}

      {/* Row 2: BG3 Action & Bonus Buttons */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {activeTarget && (
          <button
            type="button"
            disabled={locked || econ.actionUsed || !targetInRange}
            onClick={() => onWeaponAttack(activeTarget.id, false)}
            title={
              econ.actionUsed
                ? "Acción ya gastada este turno"
                : !targetInRange && targetDistFt !== null
                  ? `${activeTarget.name} está a ${targetDistFt} pies (tu ${weaponName} alcanza ${maxWeaponFt} pies). Haz clic en una casilla azul del tablero para acercarte.`
                  : `Atacar con ${weaponName} contra ${activeTarget.name} (CA ${activeTarget.ac + coverBonus}${coverLabel ? `, ${coverLabel}` : ""}${targetDistFt !== null ? ` · ${targetDistFt} pies` : ""}): ${attackOdds}% de acertar${attackMode === "advantage" ? " con ventaja" : attackMode === "disadvantage" ? " con desventaja" : ""}`
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer ${
              targetInRange
                ? "border-rose-400/55 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
                : "border-amber-500/30 bg-amber-950/30 text-amber-200/80"
            }`}
          >
            <Swords className="h-3.5 w-3.5" />
            Atacar → {activeTarget.name} ({weaponName})
            {targetDistFt !== null && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${
                  targetInRange
                    ? "bg-emerald-500/25 text-emerald-200"
                    : "bg-amber-500/25 text-amber-200"
                }`}
              >
                {targetDistFt} ft{!targetInRange ? " · Lejos" : ""}
              </span>
            )}
            {targetInRange && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  attackOdds >= 65 ? "bg-emerald-500/25 text-emerald-100" : attackOdds >= 40 ? "bg-amber-500/25 text-amber-100" : "bg-rose-600/30 text-rose-100"
                }`}
              >
                {attackOdds}%{attackMode === "advantage" ? " ▲" : attackMode === "disadvantage" ? " ▼" : ""}
              </span>
            )}
            {targetInRange && coverLabel && (
              <span className="rounded bg-stone-700/60 px-1 font-mono text-[9px] text-stone-200">🧱 {coverLabel}</span>
            )}
            <span className="rounded bg-black/40 px-1 font-mono text-[9px] text-rose-200">
              ACC
            </span>
          </button>
        )}

        {hasSpells && (
          <button
            type="button"
            disabled={locked || (econ.actionUsed && econ.bonusActionUsed)}
            onClick={() => setSpellsOpen((v) => !v)}
            title="Lanzar conjuros con plantilla táctica en el tablero 2D"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer disabled:opacity-30 ${
              spellsOpen || activeSpell
                ? "border-purple-400 bg-purple-500/30 text-purple-100"
                : "border-purple-400/40 bg-purple-500/15 text-purple-200 hover:bg-purple-500/25"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> Conjuros ({character.spells.length})
          </button>
        )}

        <button
          type="button"
          disabled={locked || econ.actionUsed}
          onClick={onToggleShoveMode}
          title="Empujar (Atletismo): empuja a un enemigo adyacente 5 pies hacia atrás (¡o hacia fuego/obstáculos!)"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer disabled:opacity-30 ${
            shoveMode
              ? "border-amber-400 bg-amber-500/30 text-amber-100"
              : "border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
          }`}
        >
          <Hand className="h-3.5 w-3.5" /> Empujar
          <span className="rounded bg-black/40 px-1 font-mono text-[9px]">ACC</span>
        </button>

        {isBarbarian && activeTarget && (
          <button
            type="button"
            disabled={locked || econ.actionUsed || !targetInRange}
            onClick={() => onWeaponAttack(activeTarget.id, true)}
            title="Ataque Temerario (Acción): atacas con Ventaja"
            className="inline-flex items-center gap-1 rounded-xl border border-orange-400/50 bg-orange-500/20 px-2.5 py-1.5 text-xs font-semibold text-orange-100 hover:bg-orange-500/30 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
          >
            <Flame className="h-3.5 w-3.5" /> Temerario
            <span className="rounded bg-black/40 px-1 font-mono text-[9px]">ACC</span>
          </button>
        )}

        <button
          type="button"
          disabled={locked || econ.actionUsed}
          onClick={() => onCombatMove("dodge")}
          title="Esquivar (Acción): enemigos atacan con Desventaja hasta tu próximo turno"
          className="inline-flex items-center gap-1 rounded-xl border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
        >
          <Shield className="h-3.5 w-3.5" /> Esquivar
          <span className="rounded bg-black/40 px-1 font-mono text-[9px]">ACC</span>
        </button>

        <button
          type="button"
          disabled={locked || (isRogue ? econ.bonusActionUsed && econ.actionUsed : econ.actionUsed)}
          onClick={() => onCombatMove("disengage")}
          title="Destrabarse: evita Ataques de Oportunidad al moverte"
          className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
        >
          <Wind className="h-3.5 w-3.5" /> Destrabarse
          <span className="rounded bg-black/40 px-1 font-mono text-[9px]">
            {isRogue ? "BON" : "ACC"}
          </span>
        </button>

        <button
          type="button"
          disabled={locked || (isRogue ? econ.bonusActionUsed && econ.actionUsed : econ.actionUsed)}
          onClick={() => onCombatMove("dash")}
          title="Correr (Dash): ganas +1 Movimiento este turno"
          className="inline-flex items-center gap-1 rounded-xl border border-amber-400/30 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/15 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
        >
          <Footprints className="h-3.5 w-3.5" /> Correr
          <span className="rounded bg-black/40 px-1 font-mono text-[9px]">
            {isRogue ? "BON" : "ACC"}
          </span>
        </button>

        <button
          type="button"
          disabled={locked || (isRogue ? econ.bonusActionUsed : econ.actionUsed)}
          onClick={() => onCombatMove("hide")}
          title="Ocultarse (Sigilo): si superas CD 12 ganas Oculto (Ventaja en tu próximo ataque)"
          className="inline-flex items-center gap-1 rounded-xl border border-purple-400/40 bg-purple-500/15 px-2.5 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/25 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" /> Ocultarse
          <span className="rounded bg-black/40 px-1 font-mono text-[9px]">
            {isRogue ? "BON" : "ACC"}
          </span>
        </button>

        {isFighter && (
          <button
            type="button"
            disabled={locked || econ.bonusActionUsed}
            onClick={() => onCombatMove("second_wind")}
            title="Tomar Aliento (Bonus): recuperas 1d10 + nivel PG"
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
          >
            <Heart className="h-3.5 w-3.5" /> Aliento
            <span className="rounded bg-black/40 px-1 font-mono text-[9px]">BON</span>
          </button>
        )}

        {isBarbarian && (
          <button
            type="button"
            disabled={locked || econ.bonusActionUsed || Boolean(playerUnit?.raging)}
            onClick={() => onCombatMove("rage")}
            title="Furia (Bonus): +2 daño cuerpo a cuerpo y mitad de daño físico"
            className="inline-flex items-center gap-1 rounded-xl border border-orange-400/45 bg-orange-500/15 px-2.5 py-1.5 text-xs font-medium text-orange-200 hover:bg-orange-500/25 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
          >
            <Flame className="h-3.5 w-3.5" /> Furia
            <span className="rounded bg-black/40 px-1 font-mono text-[9px]">BON</span>
          </button>
        )}

        {hasPotion && (
          <button
            type="button"
            disabled={locked || econ.bonusActionUsed}
            onClick={() => onCombatMove("potion")}
            title="Poción rápida (Bonus): bebe una poción de curación de tu mochila"
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer"
          >
            <FlaskConical className="h-3.5 w-3.5" /> Poción
            <span className="rounded bg-black/40 px-1 font-mono text-[9px]">BON</span>
          </button>
        )}

        <button
          type="button"
          disabled={locked}
          onClick={onToggleCover}
          title="Alternar Cobertura (+2 CA)"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-30 ${
            playerUnit?.cover
              ? "border-[#e6be72] bg-amber-500/20 text-[#f4d48c]"
              : "border-white/15 bg-black/30 text-stone-300 hover:border-amber-400/40"
          }`}
        >
          🧱 Cobertura {playerUnit?.cover ? "✓" : ""}
        </button>
      </div>
    </div>
  );
}
