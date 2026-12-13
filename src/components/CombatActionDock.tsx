"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Ban,
  Brain,
  BrickWall,
  Crosshair,
  Droplet,
  Eye,
  EyeOff,
  Flame,
  FlaskRound,
  Footprints,
  Hand,
  HeartPulse,
  Hourglass,
  Moon,
  Network,
  ScrollText,
  Shield,
  Skull,
  Snowflake,
  Sparkles,
  Sun,
  Sword,
  Wind,
  X,
  Zap,
} from "lucide-react";
import { evaluateLineOfSightAndCover, getWeaponRangeInfo, tileDistanceFt } from "@/lib/battlemap";
import { combineAdvantage, findReactionSpell, hitChance, reactionPrefs, targetConditionMode } from "@/lib/combatExtras";
import { abilityModifier, getPrimaryAttackAbility, proficiencyBonus } from "@/lib/rules";
import { isPlayerTurnActive, normalizeEconomy } from "@/lib/combatEngine";
import { inferSpellTacticalMeta } from "@/lib/spellTemplates";
import { SpellHoverCard } from "./SpellHoverCard";
import { stripEmoji } from "./GamePanels";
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

  // One hotbar: every action is a square slot with its key, its icon and a mark of what it costs
  type Cost = "action" | "bonus" | "spell" | "free";
  interface HotSlot {
    id: string;
    icon: React.ReactNode;
    label: string;
    title: string;
    cost: Cost;
    disabled: boolean;
    active?: boolean;
    badge?: string;
    onClick: () => void;
    spell?: Spell;
  }
  const onTarget = activeTarget ? ` contra ${activeTarget.name}` : "";
  const actionSlots: HotSlot[] = [
    ...(activeTarget
      ? [
          {
            id: "attack",
            icon: <Sword />,
            label: `Atacar con ${weaponName}`,
            title: econ.actionUsed
              ? "Acción ya gastada este turno"
              : !targetInRange && targetDistFt !== null
                ? `${activeTarget.name} está a ${targetDistFt} pies y tu ${weaponName} alcanza ${maxWeaponFt}. Acércate en el tablero.`
                : `Atacar con ${weaponName}${onTarget} (CA ${activeTarget.ac + coverBonus}${coverLabel ? `, ${coverLabel}` : ""}): ${attackOdds}% de acertar${attackMode === "advantage" ? " con ventaja" : attackMode === "disadvantage" ? " con desventaja" : ""}`,
            cost: "action" as Cost,
            disabled: locked || econ.actionUsed || !targetInRange,
            badge: targetInRange ? `${attackOdds}%` : undefined,
            onClick: () => onWeaponAttack(activeTarget.id, false),
          },
        ]
      : []),
    ...(isBarbarian && activeTarget
      ? [{ id: "reckless", icon: <Flame />, label: "Ataque temerario", title: "Ataque temerario: atacas con ventaja, pero te atacan con ventaja", cost: "action" as Cost, disabled: locked || econ.actionUsed || !targetInRange, onClick: () => onWeaponAttack(activeTarget.id, true) }]
      : []),
    { id: "shove", icon: <Hand />, label: "Empujar", title: "Empujar (Atletismo): 5 pies atrás, o al suelo si no hay sitio", cost: "action", disabled: locked || econ.actionUsed, active: shoveMode, onClick: onToggleShoveMode },
    { id: "dodge", icon: <Shield />, label: "Esquivar", title: "Esquivar: te atacan con desventaja hasta tu próximo turno", cost: "action", disabled: locked || econ.actionUsed, onClick: () => onCombatMove("dodge") },
    { id: "disengage", icon: <Wind />, label: "Destrabarse", title: "Destrabarse: moverte no provoca ataques de oportunidad", cost: isRogue ? "bonus" : "action", disabled: locked || (isRogue ? econ.bonusActionUsed && econ.actionUsed : econ.actionUsed), onClick: () => onCombatMove("disengage") },
    { id: "dash", icon: <Footprints />, label: "Correr", title: "Correr: el doble de movimiento este turno", cost: isRogue ? "bonus" : "action", disabled: locked || (isRogue ? econ.bonusActionUsed && econ.actionUsed : econ.actionUsed), onClick: () => onCombatMove("dash") },
    { id: "hide", icon: <EyeOff />, label: "Ocultarse", title: "Ocultarse (Sigilo contra CD 12): ventaja en tu próximo ataque", cost: isRogue ? "bonus" : "action", disabled: locked || (isRogue ? econ.bonusActionUsed : econ.actionUsed), onClick: () => onCombatMove("hide") },
  ];
  const spellSlotsBar: HotSlot[] = character.spells.map((sp) => {
    const castLevels = sp.level > 0 ? slotLevels.filter((s) => s.level >= sp.level && s.current > 0).map((s) => s.level) : [];
    const outOfSlots = sp.level > 0 && castLevels.length === 0;
    const isReaction = REACTION_SPELL_RE.test(sp.name.trim());
    const isBonus = /adicional|bonus/i.test(sp.castingTime || "");
    const narrative = !isReaction && !SELF_BUFF_RE.test(sp.name) && inferSpellTacticalMeta(sp).narrativeOnly;
    return {
      id: `spell-${sp.id}`,
      icon: spellIcon(sp),
      label: sp.name,
      title: isReaction ? `${sp.name}: se lanza sola como reacción` : narrative ? `${sp.name}: úsalo describiéndolo en el chat` : sp.name,
      cost: isBonus ? "bonus" : "spell",
      disabled: locked || (isBonus ? econ.bonusActionUsed : econ.actionUsed) || outOfSlots || narrative || isReaction,
      active: activeSpell?.id === sp.id,
      badge: sp.level === 0 ? undefined : ROMAN[sp.level],
      onClick: () => onSelectSpell(activeSpell?.id === sp.id ? null : sp),
      spell: sp,
    };
  });
  const extraSlots: HotSlot[] = [
    ...(isFighter ? [{ id: "second_wind", icon: <HeartPulse />, label: "Tomar aliento", title: "Tomar aliento: recuperas 1d10 + nivel PG", cost: "bonus" as Cost, disabled: locked || econ.bonusActionUsed, onClick: () => onCombatMove("second_wind") }] : []),
    ...(isBarbarian ? [{ id: "rage", icon: <Flame />, label: "Furia", title: "Furia: +2 al daño cuerpo a cuerpo y mitad de daño físico", cost: "bonus" as Cost, disabled: locked || econ.bonusActionUsed || Boolean(playerUnit?.raging), active: Boolean(playerUnit?.raging), onClick: () => onCombatMove("rage") }] : []),
    ...(hasPotion ? [{ id: "potion", icon: <FlaskRound />, label: "Poción", title: "Beber una poción de curación", cost: "bonus" as Cost, disabled: locked || econ.bonusActionUsed, onClick: () => onCombatMove("potion") }] : []),
    { id: "cover", icon: <BrickWall />, label: "Cobertura", title: "Ponerte a cubierto (+2 CA)", cost: "free", disabled: locked, active: Boolean(playerUnit?.cover), onClick: onToggleCover },
  ];
  const groups = [actionSlots, spellSlotsBar, extraSlots].filter((g) => g.length);
  const ordered = groups.flat();
  const keyOf = (slot: HotSlot) => {
    const i = ordered.indexOf(slot);
    return i < 9 ? String(i + 1) : i === 9 ? "0" : "";
  };
  const activeSpellLevels =
    activeSpell && activeSpell.level > 0
      ? slotLevels.filter((s) => s.level >= activeSpell.level && s.current > 0).map((s) => s.level)
      : [];

  return (
    <div className="mx-auto mb-2 flex w-full max-w-5xl items-end gap-3">
      <HotkeyBinder slots={ordered} keyOf={keyOf} />
      <div className="panel panel-orn min-w-0 flex-1 rounded-[4px] px-3 pb-3 pt-2.5">
        {/* Resources: action economy, movement, spell slots and the log */}
        <div className="flex items-center gap-4 overflow-x-auto whitespace-nowrap pb-2 text-[11.5px] text-stone-400">
          <span className={`inline-flex items-center gap-1.5 ${econ.actionUsed ? "text-stone-600" : ""}`} title="Acción">
            <span className={`inline-block h-[11px] w-[11px] rounded-full ${econ.actionUsed ? "border border-stone-600" : "bg-[var(--life)] shadow-[0_0_0_2px_var(--ink-2),0_0_0_3px_rgba(134,176,111,.35)]"}`} />
            Acción
          </span>
          <span className={`inline-flex items-center gap-1.5 ${econ.bonusActionUsed ? "text-stone-600" : ""}`} title="Acción adicional">
            <span
              className="inline-block h-[11px] w-[11px]"
              style={{ clipPath: "polygon(50% 0,100% 100%,0 100%)", background: econ.bonusActionUsed ? "#4a4740" : "#d39448" }}
            />
            Adicional
          </span>
          <span className={`inline-flex items-center gap-1.5 ${econ.reactionUsed ? "text-stone-600" : ""}`} title="Reacción">
            <span className={`inline-block h-[9px] w-[9px] rotate-45 ${econ.reactionUsed ? "border border-stone-600" : "bg-[#9c84cf]"}`} />
            Reacción
          </span>
          <span className="inline-flex items-center gap-2" title={`${econ.movementFtRemaining} pies de movimiento (${Math.floor(econ.movementFtRemaining / 5)} casillas)`}>
            <Footprints className="h-3.5 w-3.5" />
            <span className="h-[3px] w-16 bg-white/[0.08]">
              <span className="block h-full bg-stone-400" style={{ width: `${Math.min(100, (econ.movementFtRemaining / Math.max(5, Math.max(character.speed || 30, econ.movementFtRemaining))) * 100)}%` }} />
            </span>
            <span className="tabular">{econ.movementFtRemaining} pies</span>
          </span>
          {weapons.length > 1 && (
            <button
              type="button"
              disabled={locked}
              onClick={cycleWeapon}
              title="Cambiar de arma (gratis)"
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-[var(--line-2)] px-2 py-0.5 text-stone-300 hover:text-stone-100 disabled:opacity-35 cursor-pointer"
            >
              <ArrowLeftRight className="h-3 w-3" /> {weaponName}
            </button>
          )}
          <span className="ml-auto flex items-center gap-3">
            {slotLevels.map(({ level, max, current }) => (
              <span key={level} className="flex items-center gap-[5px]" title={`Nivel ${level}: ${current} de ${max} espacios`}>
                <em className="mr-0.5 font-display text-[12.5px] not-italic text-stone-400">{ROMAN[level]}</em>
                {Array.from({ length: max }, (_, i) => (
                  <span
                    key={i}
                    className={`block h-[7px] w-[7px] rotate-45 border ${i < current ? "border-[var(--arcane)] bg-[var(--arcane)]" : "border-[rgba(121,184,201,.4)]"}`}
                  />
                ))}
              </span>
            ))}
            <button
              type="button"
              onClick={() => setLogOpen((v) => !v)}
              aria-expanded={logOpen}
              title="Todas las tiradas y sucesos del combate"
              className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 cursor-pointer ${logOpen ? "border-[var(--gold-dim)] text-[var(--gold-2)]" : "border-[var(--line-2)] text-stone-400 hover:text-stone-100"}`}
            >
              <ScrollText className="h-3 w-3" /> Registro
            </button>
          </span>
        </div>

        {/* Holding a spell, effects on you, and which reactions fire on their own */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-[var(--line)] py-2 text-[11.5px] text-stone-400">
          {character.concentration && (
            <span className="inline-flex items-center gap-1.5" title="Si te dañan, salvación de Constitución (CD 10 o la mitad del daño) para mantenerla">
              <Brain className="h-3.5 w-3.5 text-[var(--arcane)]" />
              Concentrada en <b className="font-medium text-stone-100">{character.concentration.spellName}</b>
              {onEndConcentration && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onEndConcentration}
                  aria-label={`Dejar de concentrarte en ${character.concentration.spellName}`}
                  className="rounded-[2px] p-0.5 text-stone-500 hover:bg-white/10 hover:text-stone-100 cursor-pointer"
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
              className="inline-flex items-center gap-1.5"
            >
              <Shield className="h-3.5 w-3.5 text-[var(--arcane)]" />
              <b className="font-medium text-stone-200">{e.name}</b>
              {e.acBonus ? ` +${e.acBonus} CA` : e.acBase ? ` CA ${character.ac}` : ""}
            </span>
          ))}
          <span className="ml-auto inline-flex items-center gap-1.5">
            <span className="label mr-1">Reacciones</span>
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
                  className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 transition cursor-pointer ${
                    on ? "border-[rgba(156,132,207,.45)] text-stone-100" : "border-[var(--line)] text-stone-600"
                  }`}
                >
                  <span className={`block h-[6px] w-[6px] rotate-45 ${on ? "bg-[#9c84cf]" : "border border-stone-600"}`} />
                  {r.label}
                </button>
              );
            })}
          </span>
        </div>

        {logOpen && (
          <div className="mb-2 max-h-48 overflow-y-auto rounded-[3px] border border-[var(--line)] bg-black/30 px-3 py-2 text-[12px] leading-relaxed text-stone-400">
            {log.length === 0 ? (
              <p className="italic text-stone-600">Aún no ha pasado nada.</p>
            ) : (
              [...log].reverse().map((line, i) => (
                <p key={`${log.length - i}`} className={line.startsWith("—") ? "mt-1.5 font-medium text-[var(--gold-2)]" : i === 0 ? "text-stone-100" : undefined}>
                  {stripEmoji(line)}
                </p>
              ))
            )}
          </div>
        )}

        {/* The hotbar */}
        <div className="flex items-end gap-0 overflow-x-auto border-t border-[var(--line)] pt-2.5">
          {groups.map((g, gi) => (
            <div key={gi} className={`flex gap-[5px] ${gi ? "ml-2.5 border-l border-[var(--line)] pl-2.5" : ""}`}>
              {g.map((slot) => (
                <span
                  key={slot.id}
                  className="relative"
                  onPointerEnter={(e) => slot.spell && setHoveredSpell({ spell: slot.spell, anchor: e.currentTarget.getBoundingClientRect() })}
                  onPointerLeave={() => slot.spell && setHoveredSpell((h) => (h?.spell.id === slot.spell!.id ? null : h))}
                >
                  {slot.active && slot.spell && activeSpellLevels.length > 1 && (
                    <span className="absolute bottom-full left-1/2 z-10 mb-2 flex -translate-x-1/2 items-center gap-0.5 rounded-[3px] border border-[var(--gold-dim)] bg-[var(--ink-1)] p-0.5" role="group" aria-label="Nivel del espacio">
                      {activeSpellLevels.map((lvl) => {
                        const chosen = (activeSpell?.castAtLevel ?? activeSpellLevels[0]) === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => onSelectSpell({ ...slot.spell!, castAtLevel: lvl })}
                            title={`Lanzar con un espacio de nivel ${lvl}${lvl > slot.spell!.level ? ` (+${lvl - slot.spell!.level}: más daño)` : ""}`}
                            aria-pressed={chosen}
                            className={`min-w-6 rounded-[2px] px-1.5 py-0.5 font-display text-[13px] cursor-pointer ${chosen ? "bg-[var(--gold-dim)] text-stone-50" : "text-stone-400 hover:bg-white/10"}`}
                          >
                            {ROMAN[lvl]}
                          </button>
                        );
                      })}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={slot.disabled}
                    onClick={slot.onClick}
                    title={slot.title}
                    aria-label={slot.label}
                    aria-pressed={slot.active}
                    className={`slot grid h-[46px] w-[46px] place-items-center rounded-[3px] transition disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer [&_svg]:h-[20px] [&_svg]:w-[20px] [&_svg]:stroke-[1.4] ${
                      slot.active ? "slot-on text-[var(--gold-2)]" : slot.spell ? "text-[#b7dbe6] hover:border-[#3a4149]" : "text-[#d6cab3] hover:border-[#3a4149]"
                    }`}
                  >
                    {slot.icon}
                    <span className="absolute left-1 top-0.5 text-[9.5px] font-medium text-stone-600">{keyOf(slot)}</span>
                    {slot.badge && <span className="tabular absolute right-1 top-0.5 text-[9.5px] font-medium text-stone-400">{slot.badge}</span>}
                    <CostMark cost={slot.cost} />
                  </button>
                </span>
              ))}
            </div>
          ))}
        </div>
        {hoveredSpell && <SpellHoverCard anchor={hoveredSpell.anchor} spell={hoveredSpell.spell} character={character} />}
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={onEndTurn}
        title="Terminar el turno"
        className={`inline-flex h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-[3px] px-5 font-display text-[15px] transition disabled:opacity-45 cursor-pointer ${
          turnCompleteHint || econ.actionUsed ? "brass-button border-[var(--gold)]" : "brass-button"
        }`}
      >
        <Hourglass className="h-4 w-4" /> Terminar turno
      </button>
    </div>
  );
}

function CostMark({ cost }: { cost: "action" | "bonus" | "spell" | "free" }) {
  if (cost === "free") return null;
  const style: React.CSSProperties =
    cost === "action"
      ? { background: "var(--life)", borderRadius: "50%" }
      : cost === "bonus"
        ? { background: "#d39448", clipPath: "polygon(50% 0,100% 100%,0 100%)" }
        : { background: "var(--arcane)", transform: "rotate(45deg)" };
  return <span className="absolute bottom-1 right-1 h-[6px] w-[6px]" style={style} />;
}

/** Number keys fire the hotbar slots (never while typing). */
function HotkeyBinder({
  slots,
  keyOf,
}: {
  slots: Array<{ disabled: boolean; onClick: () => void }>;
  keyOf: (slot: never) => string;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const slot = slots.find((s) => keyOf(s as never) === e.key);
      if (slot && !slot.disabled) {
        e.preventDefault();
        slot.onClick();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return null;
}

/** A recognisable glyph for a spell, from its name or what it does. */
function spellIcon(sp: Spell): React.ReactNode {
  const t = `${sp.name} ${sp.description || ""}`.toLowerCase();
  if (/fuego|llama|ígne|igne|ardiente|fire/.test(sp.name.toLowerCase())) return <Flame />;
  if (/rayo|relámpago|relampago|trueno|eléctric|electric/.test(t)) return <Zap />;
  if (/escarcha|hielo|fr[ií]o|helad/.test(t)) return <Snowflake />;
  if (/cura|sana|curación|curacion/.test(sp.name.toLowerCase())) return <HeartPulse />;
  if (/escudo|armadura|protecci/.test(sp.name.toLowerCase())) return <Shield />;
  if (/telaraña|telarana|enred|presa/.test(sp.name.toLowerCase())) return <Network />;
  if (/sueño|sueno|dormir/.test(sp.name.toLowerCase())) return <Moon />;
  if (/paso|brumoso|teletransport|puerta dimensional/.test(sp.name.toLowerCase())) return <Wind />;
  if (/contraconjuro|disipar/.test(sp.name.toLowerCase())) return <Ban />;
  if (/luz|llama sagrada|radiante/.test(t)) return <Sun />;
  if (/veneno|ácido|acido/.test(t)) return <Droplet />;
  if (/necr|muert|toque helado/.test(t)) return <Skull />;
  if (/invisib|ilusi|disfraz/.test(t)) return <Eye />;
  if (/proyectil|misil|dardo/.test(t)) return <Crosshair />;
  return <Sparkles />;
}
