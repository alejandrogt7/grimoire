"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Backpack,
  BookOpen,
  Box,
  Clock,
  Coins,
  Compass,
  Cpu,
  Dices,
  Download,
  Heart,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Shield,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ambientAudio, detectAmbientScene } from "@/lib/ambientAudio";
import { sfxAudio } from "@/lib/sfxAudio";
import { getWeaponRangeInfo } from "@/lib/battlemap";
import { normalizeEconomy } from "@/lib/combatEngine";
import { computeAutoAdvantage, formatMod, getPassivePerception, xpForNextLevel } from "@/lib/rules";
import { inferSpellTacticalMeta } from "@/lib/spellTemplates";
import { CONDITIONS } from "@/lib/srd5e";
import {
  AbilityKey,
  BattlemapBiome,
  BattlemapPropType,
  BattlemapSurfaceType,
  CampaignBundle,
  CampaignLethality,
  CampaignTone,
  CombatZone,
  ContentRating,
  ReactionPrefs,
  RollResult,
  SkillKey,
  Spell,
} from "@/types/game";
import { CharacterModal } from "./CharacterModal";
import { CombatActionDock } from "./CombatActionDock";
import { LootPanel } from "./LootPanel";
import { effectiveSpellDice } from "@/lib/combatExtras";
import { CompendiumCategory, CompendiumModal } from "./CompendiumModal";
import { DieSides } from "./Dice3DCanvas";
import { DiceRollerOverlay, DiceTrayRequest } from "./DiceRollerOverlay";
import { InitiativeRibbon } from "./InitiativeRibbon";
import { LevelUpModal } from "./LevelUpModal";
import { PendingRollCard } from "./PendingRollCard";
import { LoreHighlightTextarea, LoreIndex, RichChronicleText } from "./RichChronicleText";
import { BoardVfxEvent, TacticalBattlemap2D } from "./TacticalBattlemap2D";

interface TabletopViewProps {
  initialBundle: CampaignBundle;
  onExit: () => void;
  onOpenSettings: () => void;
}

function RollBadge({ roll }: { roll: RollResult }) {
  const isCrit20 = roll.critical === "nat20";
  const isCrit1 = roll.critical === "nat1";
  const borderClass = isCrit20
    ? "border-amber-400/70 bg-amber-500/15"
    : isCrit1
      ? "border-rose-500/70 bg-rose-500/15"
      : roll.success === true
        ? "border-emerald-500/40 bg-emerald-500/10"
        : roll.success === false
          ? "border-rose-500/40 bg-rose-500/10"
          : "border-amber-500/20 bg-black/35";

  return (
    <div
      className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs backdrop-blur-md ${borderClass}`}
    >
      <div className="flex items-center gap-2">
        <Dices className="h-4 w-4 text-[#e6be72]" />
        <span className="font-semibold text-amber-50">{roll.label}</span>
        <span className="font-mono text-stone-400">
          [{roll.rawRolls.join(", ")}] ({roll.diceFormula})
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-base font-bold text-[#f4d48c]">
          = {roll.total}
        </span>
        {typeof roll.dc === "number" && (
          <span
            className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
              roll.success
                ? "bg-emerald-500/25 text-emerald-200"
                : "bg-rose-500/25 text-rose-200"
            }`}
          >
            {isCrit20
              ? "¡CRÍTICO 20!"
              : isCrit1
                ? "¡PIFIA 1!"
                : roll.success
                  ? `ÉXITO (CD ${roll.dc})`
                  : `FALLO (CD ${roll.dc})`}
          </span>
        )}
        {roll.damageRoll && (
          <span className="rounded-md border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-200">
            ⚔️ {roll.damageRoll.total} {roll.damageRoll.damageType} ({roll.damageRoll.formula})
          </span>
        )}
      </div>
    </div>
  );
}

async function consumeSSEStream(
  res: Response,
  handlers: {
    onPhase?: (phase: string) => void;
    onRoll?: (roll: RollResult) => void;
    onState?: (changes: string[]) => void;
    onToken?: (delta: string) => void;
    onDone?: (payload: { bundle?: CampaignBundle }) => void;
    onError?: (msg: string) => void;
  }
) {
  if (!res.body) throw new Error("Respuesta vacía del servidor.");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const block of events) {
      let eventName = "message";
      let dataStr = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventName = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const parsed = JSON.parse(dataStr);
        if (eventName === "phase") handlers.onPhase?.(parsed.phase);
        else if (eventName === "roll") handlers.onRoll?.(parsed.roll);
        else if (eventName === "state") handlers.onState?.(parsed.changes);
        else if (eventName === "token") handlers.onToken?.(parsed.delta);
        else if (eventName === "done") handlers.onDone?.(parsed);
        else if (eventName === "error") handlers.onError?.(parsed.error);
      } catch {
        // ignore malformed chunk
      }
    }
  }
}

export function TabletopView({
  initialBundle,
  onExit,
  onOpenSettings,
}: TabletopViewProps) {
  const [bundle, setBundle] = useState<CampaignBundle>(initialBundle);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string | null>(null);
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState("");
  const [streamingRoll, setStreamingRoll] = useState<RollResult | null>(null);
  const [streamingStateChanges, setStreamingStateChanges] = useState<string[]>([]);
  const [diceTrayRequest, setDiceTrayRequest] = useState<DiceTrayRequest | null>(null);
  const [diceTrayResult, setDiceTrayResult] = useState<RollResult | null>(null);
  const [diceTrayResolving, setDiceTrayResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(false);

  // De-cluttered modal & spotlight state
  const [compendiumOpen, setCompendiumOpen] = useState(false);
  const [compendiumCategory, setCompendiumCategory] = useState<CompendiumCategory>("all");
  const [characterModalOpen, setCharacterModalOpen] = useState(false);
  const [levelUpOpen, setLevelUpOpen] = useState(false);
  const [showDiceBar, setShowDiceBar] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [activeSpell, setActiveSpell] = useState<Spell | null>(null);
  const [shoveMode, setShoveMode] = useState(false);
  const [vfxQueue, setVfxQueue] = useState<BoardVfxEvent[]>([]);
  const [combatViewMode, setCombatViewMode] = useState<"board" | "chronicle">("board");
  const [combatChatOpen, setCombatChatOpen] = useState(true);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const autoDamageTrayRef = useRef<string | null>(null);

  const pushBoardVfx = (ev: Omit<BoardVfxEvent, "id">) => {
    setVfxQueue((prev) => [...prev.slice(-10), { ...ev, id: crypto.randomUUID() }]);
  };

  const closeDiceTray = () => {
    setDiceTrayRequest(null);
    setDiceTrayResult(null);
    setDiceTrayResolving(false);
  };

  // Global Ctrl+K / Cmd+K shortcut for the Compendium Wiki!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCompendiumCategory("all");
        setCompendiumOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!audioEnabled) {
      ambientAudio.stop();
      return;
    }
    const scene = detectAmbientScene(
      bundle.campaign.currentLocation,
      bundle.campaign.combatState.active
    );
    ambientAudio.start(scene);
  }, [audioEnabled, bundle.campaign.currentLocation, bundle.campaign.combatState.active]);

  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [bundle.messages.length, bundle.campaign.pendingRoll, streamingText, optimisticUserMsg]);

  const resetStreamState = () => {
    setPhaseLabel(null);
    setOptimisticUserMsg(null);
    setStreamingText("");
    setStreamingRoll(null);
    setStreamingStateChanges([]);
  };

  // Memoized: every keystroke re-renders this view, and each chronicle message builds its matcher from it.
  const loreIndex: LoreIndex = useMemo(
    () => ({
      npcs: bundle.npcs.filter((n) => n.statblock?.discovered !== false),
      locations: bundle.locations.filter((l) => l.discovered !== false),
      items: bundle.character.inventory,
      spells: bundle.character.spells,
      quests: bundle.quests.filter((q) => q.status !== "unoffered" && q.status !== "declined"),
    }),
    [bundle.npcs, bundle.locations, bundle.character.inventory, bundle.character.spells, bundle.quests]
  );

  const openCompendium = (cat: CompendiumCategory = "all") => {
    setCompendiumCategory(cat);
    setCompendiumOpen(true);
  };

  const sendAction = async (textToSend?: string) => {
    const actionText = (textToSend ?? input).trim();
    if (!actionText || busy || rolling) return;

    // Silent Meta-Command 1: /roll <formula> or /tirar <formula>
    const rollMatch = actionText.match(/^\/(?:roll|tirar)\s+(.+)$/i);
    if (rollMatch) {
      const formula = rollMatch[1].trim();
      const sidesMatch = formula.toLowerCase().match(/d(\d+)/);
      const parsedSides = sidesMatch ? parseInt(sidesMatch[1], 10) : 20;
      const sidesHint: DieSides =
        parsedSides === 4 ||
        parsedSides === 6 ||
        parsedSides === 8 ||
        parsedSides === 10 ||
        parsedSides === 12 ||
        parsedSides === 20 ||
        parsedSides === 100
          ? parsedSides
          : 20;
      if (!textToSend) setInput("");
      await handleManualRoll({
        kind: "damage",
        formula,
        label: `Tirada ${formula}`,
        sidesHint,
      });
      return;
    }

    // Silent Meta-Command 2: /nota <text>
    const noteMatch = actionText.match(/^\/(?:nota|note)\s+(.+)$/i);
    if (noteMatch) {
      const noteText = noteMatch[1].trim();
      if (!textToSend) setInput("");
      const nextNotes = bundle.campaign.dmNotes?.trim()
        ? `${bundle.campaign.dmNotes.trim()}\n• [Jugador] ${noteText}`
        : `• [Jugador] ${noteText}`;
      await patchCampaign({ action: "update_campaign_meta", dmNotes: nextNotes });
      return;
    }

    // Silent Meta-Command 3: /ooc <question or direction>
    const oocMatch = actionText.match(/^\/ooc\s+(.+)$/i);
    const isOoc = Boolean(oocMatch);
    const payloadText = oocMatch ? oocMatch[1].trim() : actionText;

    setBusy(true);
    setError(null);
    setOptimisticUserMsg(actionText);
    setStreamingText("");
    setStreamingRoll(null);
    setStreamingStateChanges([]);
    setPhaseLabel(
      isOoc
        ? "El Master responde fuera de personaje (OOC)..."
        : "El Árbitro evalúa tu acción..."
    );
    if (!textToSend) setInput("");

    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}/turn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionText: payloadText, stream: true, isOoc }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Error enviando acción");
      }

      await consumeSSEStream(res, {
        onPhase: (p) => setPhaseLabel(p),
        onState: (changes) => setStreamingStateChanges(changes),
        onToken: (delta) => setStreamingText((prev) => prev + delta),
        onDone: (payload) => {
          if (payload.bundle) setBundle(payload.bundle);
          resetStreamState();
        },
        onError: (msg) => {
          setError(msg);
          resetStreamState();
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de conexión con la IA");
      resetStreamState();
    } finally {
      setBusy(false);
    }
  };

  const parseFormulaDice = (
    formula?: string,
    fallbackSides: DieSides = 20
  ): { count: number; sides: DieSides } => {
    if (!formula) return { count: 1, sides: fallbackSides };
    const m = formula.toLowerCase().replace(/\s+/g, "").match(/^(\d*)d(\d+)/);
    if (!m) return { count: 1, sides: fallbackSides };
    const count = Math.max(1, Math.min(12, parseInt(m[1] || "1", 10)));
    const s = parseInt(m[2], 10);
    const sides: DieSides =
      s === 4 || s === 6 || s === 8 || s === 10 || s === 12 || s === 20 || s === 100
        ? s
        : fallbackSides;
    return { count, sides };
  };

  const executePendingRollWithRaw = async (clientRawRolls: number[]) => {
    setRolling(true);
    setDiceTrayResolving(true);
    setError(null);
    setStreamingText("");
    setStreamingRoll(null);
    setStreamingStateChanges([]);
    setPhaseLabel("Calculando consecuencias del dado físico...");

    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}/roll`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stream: true, clientRawRolls }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Error resolviendo tirada");
      }

      await consumeSSEStream(res, {
        onRoll: (roll) => {
          setStreamingRoll(roll);
          setDiceTrayResult(roll);
          setDiceTrayResolving(false);
        },
        onPhase: (p) => setPhaseLabel(p),
        onState: (changes) => setStreamingStateChanges(changes),
        onToken: (delta) => setStreamingText((prev) => prev + delta),
        onDone: (payload) => {
          if (payload.bundle) setBundle(payload.bundle);
          resetStreamState();
        },
        onError: (msg) => {
          setError(msg);
          closeDiceTray();
          resetStreamState();
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error resolviendo tirada");
      closeDiceTray();
      resetStreamState();
    } finally {
      setRolling(false);
      setDiceTrayResolving(false);
    }
  };

  const handleResolvePendingRoll = () => {
    const pendingMeta = bundle.campaign.pendingRoll;
    if (!pendingMeta || busy || rolling) return;
    const autoAdv = computeAutoAdvantage(bundle.character, pendingMeta);
    const { count, sides } =
      pendingMeta.kind === "damage" && pendingMeta.formula
        ? parseFormulaDice(pendingMeta.formula, 6)
        : { count: 1, sides: 20 as DieSides };

    setDiceTrayResult(null);
    setDiceTrayResolving(false);
    setDiceTrayRequest({
      id: crypto.randomUUID(),
      label: pendingMeta.label || "Tirada d20",
      sides,
      count,
      advantage: sides === 20 ? autoAdv.mode : "normal",
      dc: pendingMeta.dc,
      onThrowComplete: (rawRolls) => {
        void executePendingRollWithRaw(rawRolls);
      },
    });
  };

  const handleManualRoll = (payload: {
    kind: "skill" | "ability" | "saving_throw" | "damage";
    label: string;
    ability?: AbilityKey;
    skill?: SkillKey;
    formula?: string;
    sidesHint?: DieSides;
  }) => {
    if (busy || rolling) return;
    const { count, sides } = payload.formula
      ? parseFormulaDice(payload.formula, payload.sidesHint ?? 20)
      : { count: 1, sides: payload.sidesHint ?? (20 as DieSides) };

    setDiceTrayResult(null);
    setDiceTrayResolving(false);
    setDiceTrayRequest({
      id: crypto.randomUUID(),
      label: payload.label,
      sides,
      count,
      advantage: "normal",
      onThrowComplete: async (clientRawRolls) => {
        setBusy(true);
        setDiceTrayResolving(true);
        setError(null);
        try {
          const res = await fetch(`/api/campaigns/${bundle.campaign.id}/roll`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              clientRawRolls,
              manualRoll: {
                kind: payload.kind,
                label: payload.label,
                ability: payload.ability,
                skill: payload.skill,
                formula: payload.formula,
              },
            }),
          });
          const data = await res.json();
          if (data.rollResult) {
            setDiceTrayResult(data.rollResult);
          } else {
            closeDiceTray();
          }
          if (data.bundle) setBundle(data.bundle);
        } catch (err) {
          closeDiceTray();
          setError(err instanceof Error ? err.message : "Error en tirada manual");
        } finally {
          setBusy(false);
          setDiceTrayResolving(false);
        }
      },
    });
  };

  const handleDeathSave = () => {
    if (busy || rolling) return;
    setDiceTrayResult(null);
    setDiceTrayResolving(false);
    setDiceTrayRequest({
      id: crypto.randomUUID(),
      label: "Salvación contra Muerte",
      sides: 20,
      count: 1,
      dc: 10,
      advantage: "normal",
      onThrowComplete: async (clientRawRolls) => {
        setBusy(true);
        setDiceTrayResolving(true);
        setError(null);
        try {
          const res = await fetch(`/api/campaigns/${bundle.campaign.id}/roll`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deathSave: true, clientRawRolls }),
          });
          const data = await res.json();
          if (data.rollResult) setDiceTrayResult(data.rollResult);
          if (data.bundle) setBundle(data.bundle);
        } catch (err) {
          closeDiceTray();
          setError(err instanceof Error ? err.message : "Error en salvación contra muerte");
        } finally {
          setBusy(false);
          setDiceTrayResolving(false);
        }
      },
    });
  };

  const dispatchCombatAction = async (payload: {
    type:
      | "weapon_attack"
      | "shove"
      | "cast_spell"
      | "swap_weapon"
      | "move"
      | "grid_move"
      | "move_ability"
      | "toggle_cover"
      | "end_turn"
      | "end_manual"
      | "sync_combatants"
      | "reposition_token"
      | "set_token_asset"
      | "set_map_biome"
      | "set_map_floor"
      | "toggle_prop"
      | "toggle_surface"
      | "roll_damage"
      | "take_loot"
      | "set_reaction_pref"
      | "end_concentration";
    lootIds?: string[];
    takeGold?: boolean;
    slotLevel?: number;
    reactionPrefs?: ReactionPrefs;
    targetId?: string;
    combatantId?: string;
    spellId?: string;
    weaponId?: string;
    reckless?: boolean;
    zone?: CombatZone;
    x?: number;
    y?: number;
    biome?: BattlemapBiome;
    floorImageUrl?: string | null;
    tokenModelUrl?: string | null;
    tokenImageUrl?: string | null;
    propType?: BattlemapPropType | null;
    surfaceType?: BattlemapSurfaceType | null;
    clientRawRolls?: number[];
    move?: "dodge" | "disengage" | "dash" | "hide" | "second_wind" | "rage" | "potion";
  }) => {
    setBusy(true);
    setError(null);
    setStreamingText("");
    setStreamingRoll(null);
    setStreamingStateChanges([]);

    const playerBefore = bundle.campaign.combatState.combatants.find((c) => c.kind === "player");
    const targetBefore = payload.targetId
      ? bundle.campaign.combatState.combatants.find((c) => c.id === payload.targetId)
      : undefined;

    setPhaseLabel(
      payload.type === "end_turn"
        ? "Resolviendo turnos por orden de iniciativa..."
        : payload.type === "sync_combatants"
          ? "Detectando enemigos y aliados de la escena..."
          : payload.type === "grid_move"
            ? "Desplazando ficha en el tablero 2D..."
            : payload.type === "weapon_attack"
              ? "Resolviendo impacto de combate..."
              : payload.type === "roll_damage"
                ? "Aplicando el daño..."
              : payload.type === "cast_spell"
                ? "Canalizando conjuro..."
                : "Aplicando maniobra táctica..."
    );

    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}/combat/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, stream: true }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "No se pudo ejecutar la acción de combate.");
      }

      await consumeSSEStream(res, {
        onRoll: (roll) => {
          setStreamingRoll(roll);
          setDiceTrayResult(roll);
          setDiceTrayResolving(false);

          // Spawn juicy 2D Canvas VFX on attacks, shoves, and spells!
          if (playerBefore && typeof playerBefore.x === "number" && typeof playerBefore.y === "number") {
            const tx =
              typeof payload.x === "number"
                ? payload.x
                : (targetBefore?.x ?? playerBefore.x);
            const ty =
              typeof payload.y === "number"
                ? payload.y
                : (targetBefore?.y ?? playerBefore.y);

            if (payload.type === "weapon_attack") {
              const weapon = bundle.character.inventory.find((i) => i.type === "weapon" && i.equipped);
              const ranged = getWeaponRangeInfo(weapon).isRanged;
              if (ranged) sfxAudio.playArrow();
              else sfxAudio.playSlash(roll.critical === "nat20");
              const hitText = roll.success
                ? roll.damageRoll
                  ? `${roll.critical === "nat20" ? "¡CRÍTICO! " : ""}-${roll.damageRoll.total}`
                  : roll.critical === "nat20"
                    ? "¡CRÍTICO!"
                    : "¡IMPACTO!"
                : "FALLO";
              pushBoardVfx({
                kind: ranged ? "arrow" : "slash",
                fromX: playerBefore.x,
                fromY: playerBefore.y,
                toX: tx,
                toY: ty,
                color: roll.success ? (roll.critical === "nat20" ? "#fde047" : "#fb7185") : "#a8a29e",
                text: hitText,
              });
            } else if (payload.type === "roll_damage") {
              const pd = bundle.campaign.combatState.pendingDamage;
              const victim = pd ? bundle.campaign.combatState.combatants.find((c) => c.id === pd.targetId) : undefined;
              if (victim && typeof victim.x === "number" && typeof victim.y === "number") {
                sfxAudio.playSlash(roll.critical === "nat20");
                pushBoardVfx({
                  kind: pd?.source === "spell" ? "spell" : "slash",
                  fromX: playerBefore.x,
                  fromY: playerBefore.y,
                  toX: victim.x,
                  toY: victim.y,
                  color: roll.critical === "nat20" ? "#fde047" : "#fb7185",
                  radiusFt: 5,
                  text: `-${roll.total}`,
                });
              }
            } else if (payload.type === "shove") {
              sfxAudio.playSlash(false);
              pushBoardVfx({
                kind: "shove",
                fromX: playerBefore.x,
                fromY: playerBefore.y,
                toX: tx,
                toY: ty,
                color: roll.success ? "#f4d48c" : "#a8a29e",
                text: roll.success ? "¡EMPUJADO!" : "RESISTE",
              });
            } else if (payload.type === "cast_spell") {
              sfxAudio.playSpell();
              const sp = bundle.character.spells.find((s) => s.id === payload.spellId);
              const meta = sp ? inferSpellTacticalMeta(sp) : null;
              pushBoardVfx({
                kind: "spell",
                fromX: playerBefore.x,
                fromY: playerBefore.y,
                toX: tx,
                toY: ty,
                color: meta?.color || "#a78bfa",
                radiusFt: meta?.radiusFt || 10,
                text: meta?.isHealing
                  ? `+${roll.total} PG`
                  : roll.success === false
                    ? "FALLO"
                    : `-${roll.damageRoll?.total ?? roll.total}`,
              });
            }
          }
        },
        onPhase: (p) => setPhaseLabel(p),
        onState: (changes) => setStreamingStateChanges(changes),
        onToken: (delta) => setStreamingText((prev) => prev + delta),
        onDone: (donePayload) => {
          if (donePayload.bundle) setBundle(donePayload.bundle);
          resetStreamState();
        },
        onError: (msg) => {
          setError(msg);
          closeDiceTray();
          resetStreamState();
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error de combate");
      closeDiceTray();
      resetStreamState();
    } finally {
      setBusy(false);
      setDiceTrayResolving(false);
    }
  };

  /** Spells cast on yourself (Mage Armor) need no target on the board. */
  const castSelfBuff = (spell: Spell): boolean => {
    if (!/armadura de mago|mage armor/i.test(spell.name)) return false;
    const me = bundle.campaign.combatState.combatants.find((c) => c.kind === "player");
    runCombatAction({ type: "cast_spell", spellId: spell.id, x: me?.x ?? 0, y: me?.y ?? 0, targetId: me?.id });
    return true;
  };

  const runCombatAction = (payload: Parameters<typeof dispatchCombatAction>[0]) => {
    if (busy || rolling) return;

    // Clear active targeting modes on action
    setActiveSpell(null);
    setShoveMode(false);

    // If this action involves a die roll, open the STATIC Grab-and-Throw 3D Dice Tray FIRST!
    if (payload.type === "weapon_attack") {
      const target = bundle.campaign.combatState.combatants.find((c) => c.id === payload.targetId);
      const playerUnit = bundle.campaign.combatState.combatants.find((c) => c.kind === "player");
      const adv =
        playerUnit?.hidden || payload.reckless || target?.conditions.includes("prone") || target?.conditions.includes("restrained")
          ? "advantage"
          : "normal";
      setDiceTrayResult(null);
      setDiceTrayResolving(false);
      setDiceTrayRequest({
        id: crypto.randomUUID(),
        label: `Ataque → ${target?.name || "Enemigo"}`,
        sides: 20,
        count: 1,
        advantage: adv,
        dc: target?.ac,
        onThrowComplete: (rawRolls) => {
          setDiceTrayResolving(true);
          void dispatchCombatAction({ ...payload, clientRawRolls: rawRolls });
        },
      });
      return;
    }

    if (payload.type === "shove") {
      const target = bundle.campaign.combatState.combatants.find((c) => c.id === payload.targetId);
      setDiceTrayResult(null);
      setDiceTrayResolving(false);
      setDiceTrayRequest({
        id: crypto.randomUUID(),
        label: `Empujar (Atletismo) → ${target?.name || "Enemigo"}`,
        sides: 20,
        count: 1,
        advantage: "normal",
        onThrowComplete: (rawRolls) => {
          setDiceTrayResolving(true);
          void dispatchCombatAction({ ...payload, clientRawRolls: rawRolls });
        },
      });
      return;
    }

    if (payload.type === "cast_spell" && payload.spellId) {
      const sp = bundle.character.spells.find((s) => s.id === payload.spellId);
      const meta = sp ? inferSpellTacticalMeta(sp) : null;
      if (meta?.controlCondition || (sp && /armadura de mago|mage armor/i.test(sp.name))) {
        void dispatchCombatAction(payload);
        return;
      }
      const isSingleAttack = meta && !meta.isHealing && meta.shape === "single" && !meta.autoHit;
      const { count, sides } = isSingleAttack
        ? { count: 1, sides: 20 as DieSides }
        : parseFormulaDice(sp ? effectiveSpellDice(sp, bundle.character.level, payload.slotLevel) : "2d6", 6);
      setDiceTrayResult(null);
      setDiceTrayResolving(false);
      setDiceTrayRequest({
        id: crypto.randomUUID(),
        label: sp ? `Conjuro: ${sp.name}` : "Conjuro",
        sides,
        count,
        advantage:
          isSingleAttack &&
          bundle.campaign.combatState.combatants.find((c) => c.id === payload.targetId)?.conditions.includes("restrained")
            ? "advantage"
            : "normal",
        onThrowComplete: (rawRolls) => {
          setDiceTrayResolving(true);
          void dispatchCombatAction({ ...payload, clientRawRolls: rawRolls });
        },
      });
      return;
    }

    if (payload.type === "move_ability" && payload.move === "hide") {
      setDiceTrayResult(null);
      setDiceTrayResolving(false);
      setDiceTrayRequest({
        id: crypto.randomUUID(),
        label: "Ocultarse (Sigilo)",
        sides: 20,
        count: 1,
        dc: 12,
        advantage: "normal",
        onThrowComplete: (rawRolls) => {
          setDiceTrayResolving(true);
          void dispatchCombatAction({ ...payload, clientRawRolls: rawRolls });
        },
      });
      return;
    }

    void dispatchCombatAction(payload);
  };

  const patchCampaign = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.bundle) setBundle(data.bundle);
    } finally {
      setBusy(false);
    }
  };

  const handleUndoTurn = async () => {
    if (busy || rolling) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}/turn`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.bundle) setBundle(data.bundle);
    } finally {
      setBusy(false);
    }
  };

  const handleForgeNextChronicle = async () => {
    if (busy || rolling) return;
    setBusy(true);
    setError(null);
    setPhaseLabel("Forjando la siguiente Crónica (Arco siguiente)...");
    try {
      const res = await fetch(`/api/campaigns/${bundle.campaign.id}/next-chronicle`, {
        method: "POST",
      });
      if (!res.ok || !res.body) {
        throw new Error("No se pudo iniciar la siguiente crónica.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";
        for (const block of blocks) {
          let ev = "message";
          let dataStr = "";
          for (const line of block.split("\n")) {
            if (line.startsWith("event:")) ev = line.slice(6).trim();
            else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (ev === "progress") {
              setPhaseLabel(`Crónica (${parsed.phase}/${parsed.totalPhases}): ${parsed.title}`);
            } else if (ev === "done" && parsed.bundle) {
              setBundle(parsed.bundle);
            } else if (ev === "error") {
              setError(parsed.error || "Error forjando la siguiente crónica.");
            }
          } catch {
            // ignore
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error forjando la siguiente crónica.");
    } finally {
      setPhaseLabel(null);
      setBusy(false);
    }
  };

  const lastAssistantMsg = [...bundle.messages]
    .reverse()
    .find((m) => m.role === "assistant");
  const suggestedActions = lastAssistantMsg?.metadata?.suggestedActions || [];

  const visibleStreamingProse = streamingText.includes("---ACCIONES")
    ? streamingText.split("---ACCIONES")[0].trim()
    : streamingText;

  const hpPct = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (bundle.character.currentHp / Math.max(1, bundle.character.maxHp)) * 100
      )
    )
  );
  const inCombat = bundle.campaign.combatState.active;
  const boardMode = inCombat && combatViewMode === "board";
  const lastNarration = (() => {
    const last = [...bundle.messages].reverse().find((m) => m.role === "assistant");
    return last ? last.content.replace(/[*_#>]+/g, "").replace(/\s+/g, " ").trim() : "";
  })();
  const pendingDeathSave =
    bundle.character.currentHp === 0 &&
    !bundle.character.deathSaves?.stabilized &&
    (bundle.character.deathSaves?.failures ?? 0) < 3;

  const pendingDamage = bundle.campaign.combatState.active
    ? bundle.campaign.combatState.pendingDamage
    : undefined;
  const pendingDamageDice = (() => {
    if (!pendingDamage) return null;
    const main = parseFormulaDice(pendingDamage.dice, 8);
    const extra = pendingDamage.extraDice ? parseFormulaDice(pendingDamage.extraDice, 6) : null;
    // Extra dice of the same type (Sneak Attack with a d6 weapon) are thrown together
    const together = extra && extra.sides === main.sides;
    return {
      count: Math.min(12, main.count + (together ? extra.count : 0)),
      sides: main.sides,
      label: `${pendingDamage.dice}${together ? ` + ${pendingDamage.extraDice}` : ""}${pendingDamage.modifier ? formatMod(pendingDamage.modifier) : ""}${pendingDamage.extraDice && !together ? ` (+${pendingDamage.extraDice} ${pendingDamage.extraLabel || ""})` : ""}`,
    };
  })();

  const openDamageTray = () => {
    if (!pendingDamage || !pendingDamageDice || busy || rolling) return;
    setDiceTrayResult(null);
    setDiceTrayResolving(false);
    setDiceTrayRequest({
      id: crypto.randomUUID(),
      label: `Daño${pendingDamage.critical ? " CRÍTICO" : ""}: ${pendingDamage.sourceName} → ${pendingDamage.targetName}`,
      sides: pendingDamageDice.sides,
      count: pendingDamageDice.count,
      advantage: "normal",
      modifierHint: pendingDamage.modifier,
      onThrowComplete: (rawRolls) => {
        setDiceTrayResolving(true);
        void dispatchCombatAction({ type: "roll_damage", clientRawRolls: rawRolls });
      },
    });
  };

  const rollPromptsNode = (
    <>
    {/* A hit waiting for its damage dice */}
    {pendingDamage && pendingDamageDice && !diceTrayRequest && (
      <div className="mx-auto mb-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/60 bg-gradient-to-r from-[#2a1a08]/95 to-[#15100a]/95 px-5 py-3.5 shadow-xl backdrop-blur-md">
        <div>
          <div className="font-display text-sm font-bold text-[#f4d48c]">
            {pendingDamage.critical ? "¡Crítico! " : "¡Impacto! "}
            {pendingDamage.sourceName} → {pendingDamage.targetName}
          </div>
          <div className="mt-1 text-xs text-stone-300">
            {pendingDamage.attackTotal} contra CA {pendingDamage.targetAc} · Tira el daño:{" "}
            <span className="font-mono text-amber-200">{pendingDamageDice.label}</span>
            {pendingDamage.critical && <span className="text-amber-300"> (dados doblados)</span>}
          </div>
        </div>
        <button
          type="button"
          disabled={busy || rolling}
          onClick={openDamageTray}
          className="brass-button inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer"
        >
          <Dices className="h-4 w-4" /> Tirar daño
        </button>
      </div>
    )}
    {/* Death Saving Throw Banner at 0 HP */}
    {bundle.character.currentHp === 0 &&
      !bundle.character.deathSaves?.stabilized &&
      (bundle.character.deathSaves?.failures ?? 0) < 3 && (
        <div className="mx-auto mb-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/60 bg-gradient-to-r from-[#2c0a12]/95 to-[#1a0b12]/95 px-5 py-3.5 shadow-xl backdrop-blur-md">
          <div>
            <div className="font-display text-sm font-bold text-rose-200">
              ¡Inconsciente (0 PG) — Salvación contra Muerte!
            </div>
            <div className="mt-1 flex items-center gap-3 text-xs text-stone-300">
              <span>
                Éxitos:{" "}
                <strong className="text-emerald-300">
                  {bundle.character.deathSaves?.successes ?? 0}/3
                </strong>
              </span>
              <span>
                Fallos:{" "}
                <strong className="text-rose-400">
                  {bundle.character.deathSaves?.failures ?? 0}/3
                </strong>
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || rolling}
            onClick={handleDeathSave}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
          >
            <Dices className="h-4 w-4" /> Tirar Salvación (CD 10)
          </button>
        </div>
      )}

    {/* Pending Roll Card */}
    {bundle.campaign.pendingRoll && !rolling && (
      <div className="mx-auto w-full max-w-3xl">
        <PendingRollCard
          pendingRoll={bundle.campaign.pendingRoll}
          character={bundle.character}
          rolling={rolling}
          onRoll={handleResolvePendingRoll}
          onCancel={() => patchCampaign({ action: "clear_pending_roll" })}
        />
      </div>
    )}

    {/* Error Banner */}
    {error && (
      <div className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-200 backdrop-blur-md">
        <span>{error}</span>
        <button
          type="button"
          onClick={onOpenSettings}
          className="shrink-0 rounded-md bg-rose-500/25 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/35 cursor-pointer"
        >
          Ajustes IA
        </button>
      </div>
    )}
    </>
  );

  const composerNode = (
    <div className="mx-auto max-w-3xl space-y-2">
      {/* Optional Collapsible 3D Dice Tray (kept hidden by default for a clean screen!) */}
      {showDiceBar && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/20 bg-black/35 px-3 py-1.5 animate-fade-in">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-[#e6be72]">
            Dados 3D:
          </span>
          {([4, 6, 8, 10, 12, 20, 100] as DieSides[]).map((sides) => (
            <button
              key={sides}
              type="button"
              disabled={busy || rolling}
              onClick={() =>
                handleManualRoll({
                  kind: "damage",
                  formula: `1d${sides}`,
                  label: `Tirada libre d${sides}`,
                  sidesHint: sides,
                })
              }
              className="brass-pill rounded-md px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#f4d48c] hover:brightness-115 disabled:opacity-40 cursor-pointer"
            >
              d{sides}
            </button>
          ))}
        </div>
      )}

      {/* Slash Meta-Command Hint Bar */}
      {input.startsWith("/") && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-indigo-400/35 bg-indigo-950/40 px-3 py-2 text-[11px] text-indigo-100 backdrop-blur-md">
          <span className="font-semibold text-indigo-300">Meta-comandos:</span>
          <button
            type="button"
            onClick={() => setInput("/ooc ")}
            className="rounded bg-indigo-500/25 px-2 py-0.5 font-mono hover:bg-indigo-500/40 cursor-pointer"
          >
            /ooc &lt;hablar al DM&gt;
          </button>
          <button
            type="button"
            onClick={() => setInput("/roll 2d6+3")}
            className="rounded bg-indigo-500/25 px-2 py-0.5 font-mono hover:bg-indigo-500/40 cursor-pointer"
          >
            /roll &lt;fórmula 3D&gt;
          </button>
          <button
            type="button"
            onClick={() => setInput("/nota ")}
            className="rounded bg-indigo-500/25 px-2 py-0.5 font-mono hover:bg-indigo-500/40 cursor-pointer"
          >
            /nota &lt;directriz DM&gt;
          </button>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendAction();
        }}
        className="flex items-end gap-2"
      >
        <button
          type="button"
          onClick={() => setShowDiceBar((v) => !v)}
          title="Mostrar / ocultar dados 3D libres (d4–d100)"
          className={`flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
            showDiceBar
              ? "border-amber-400/60 bg-amber-500/20 text-[#f4d48c]"
              : "border-amber-500/20 bg-black/40 text-stone-400 hover:border-amber-400/50 hover:text-amber-200"
          }`}
        >
          <Dices className="h-5 w-5" />
        </button>
        <LoreHighlightTextarea
          rows={2}
          lore={loreIndex}
          wrapperClassName="flex-1 min-w-0"
          boxClassName="rounded-2xl px-4 py-2.5 text-sm leading-relaxed"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendAction();
            }
          }}
          disabled={busy || rolling || Boolean(bundle.campaign.pendingRoll)}
          placeholder={
            bundle.campaign.pendingRoll
              ? "Lanza el dado 3D pendiente arriba para continuar..."
              : inCombat
                ? normalizeEconomy(bundle.campaign.combatState.actionEconomy).actionUsed
                  ? "Acción gastada · Habla o provoca gratis, usa Bonus/Mov, o pulsa Terminar Turno"
                  : "Habla gratis en combate o describe una maniobra creativa (usa tu Acción)..."
                : "¿Qué haces? (Enter para actuar · /ooc, /roll, /nota · Ctrl+K Compendio)"
          }
          className="resize-none border border-amber-500/25 bg-black/50 placeholder:text-stone-500 focus:border-[#e6be72] focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={
            busy ||
            rolling ||
            !input.trim() ||
            Boolean(bundle.campaign.pendingRoll)
          }
          className="brass-button inline-flex h-[48px] items-center gap-1.5 rounded-2xl px-5 text-sm font-bold disabled:opacity-40 cursor-pointer"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Actuar</span>
        </button>
      </form>
    </div>
  );

  // Throwing damage follows the hit straight away, once the attack dice have been shown
  useEffect(() => {
    if (!pendingDamage || diceTrayRequest || busy || rolling) return;
    if (autoDamageTrayRef.current === pendingDamage.id) return;
    autoDamageTrayRef.current = pendingDamage.id;
    openDamageTray();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDamage?.id, diceTrayRequest, busy, rolling]);

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      {/* Slim Floating Liquid-Glass Top Bar */}
      <header className="liquid-glass z-20 flex shrink-0 items-center justify-between gap-3 border-x-0 border-t-0 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="brass-pill inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-amber-100 hover:brightness-110 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Hub
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-display text-sm font-bold text-[#f4d48c] sm:text-base">
              {bundle.campaign.title}
            </h1>
            <p className="hidden items-center gap-2 truncate text-[11px] text-stone-400 sm:flex">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3 text-[#c59648]" />
                {bundle.campaign.currentLocation}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-[#c59648]" />
                {bundle.campaign.inWorldTime}
              </span>
            </p>
          </div>
        </div>

        {/* Center Spotlight Search Trigger (Ctrl + K) */}
        <button
          type="button"
          onClick={() => openCompendium("all")}
          className="brass-pill hidden max-w-sm flex-1 items-center justify-between gap-3 rounded-2xl px-3.5 py-1.5 text-xs text-stone-300 transition hover:border-amber-400/55 hover:text-amber-100 md:flex cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-[#e6be72]" />
            <span>Compendio: PNJs, ciudades, equipo, lore...</span>
          </span>
          <kbd className="rounded border border-amber-500/30 bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-[#f4d48c]">
            Ctrl+K
          </kbd>
        </button>

        {/* Compact Right Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => openCompendium("all")}
            title="Abrir Compendio / Wiki (Ctrl+K)"
            className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs text-amber-200 md:hidden cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setAudioEnabled((v) => !v)}
            title="Audio ambiental reactivo"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition cursor-pointer ${
              audioEnabled
                ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                : "border-amber-500/20 bg-white/[0.03] text-stone-400 hover:border-amber-400/45 hover:text-amber-200"
            }`}
          >
            {audioEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>

          <a
            href={`/api/campaigns/transfer?id=${encodeURIComponent(bundle.campaign.id)}`}
            title="Exportar campaña (.grimoire.json)"
            className="inline-flex items-center rounded-xl border border-amber-500/20 bg-white/[0.03] p-1.5 text-stone-400 hover:border-amber-400/45 hover:text-amber-200"
          >
            <Download className="h-3.5 w-3.5" />
          </a>

          <button
            type="button"
            onClick={handleUndoTurn}
            disabled={busy || rolling || bundle.messages.length <= 1}
            title="Deshacer último turno"
            className="inline-flex items-center rounded-xl border border-amber-500/20 bg-white/[0.03] p-1.5 text-stone-400 hover:border-amber-400/45 hover:text-amber-200 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#f4d48c] hover:brightness-110 cursor-pointer"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">IA</span>
          </button>
        </div>
      </header>

      {/* Minimal Floating Hero HUD Bar (Replaces bulky permanent left & right sidebars!) */}
      <div className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/15 bg-black/30 px-4 py-2 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-3">
          {/* Clickable Hero Pill -> Opens Spacious Character & Equipment Modal */}
          <button
            type="button"
            onClick={() => setCharacterModalOpen(true)}
            className="group flex items-center gap-2.5 rounded-xl border border-amber-400/25 bg-white/[0.04] px-3 py-1 text-left transition hover:border-amber-400/60 hover:bg-amber-500/10 cursor-pointer"
          >
            <div>
              <div className="font-display text-xs font-bold text-[#f4d48c] group-hover:text-amber-100">
                {bundle.character.name}
              </div>
              <div className="text-[10px] text-stone-400">
                {bundle.character.className} Nv.{bundle.character.level}
              </div>
            </div>

            {/* Compact HP Bar */}
            <div className="w-24">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="flex items-center gap-0.5 text-rose-300">
                  <Heart className="h-2.5 w-2.5 fill-rose-500/40" /> PG
                </span>
                <span className="font-bold text-stone-100">
                  {bundle.character.currentHp}/{bundle.character.maxHp}
                </span>
              </div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-stone-800">
                <div
                  className={`h-full transition-all ${
                    hpPct > 50
                      ? "bg-emerald-400"
                      : hpPct > 25
                        ? "bg-amber-400"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>

            <div className="hidden items-center gap-2 border-l border-amber-500/20 pl-2.5 font-mono text-[11px] sm:flex">
              <span className="flex items-center gap-0.5 text-[#f4d48c]" title="Clase de Armadura">
                <Shield className="h-3 w-3" /> {bundle.character.ac}
              </span>
              <span className="flex items-center gap-0.5 text-amber-300" title="Oro">
                <Coins className="h-3 w-3" /> {bundle.character.gold}
              </span>
              <span className="text-emerald-300" title="Percepción Pasiva">
                PP {getPassivePerception(bundle.character)}
              </span>
            </div>
          </button>

          {bundle.character.conditions.map((c) => (
            <span
              key={c}
              title={CONDITIONS[c]?.hint}
              className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200"
            >
              {CONDITIONS[c]?.name || c}
            </span>
          ))}
        </div>

        {/* Clean Modal Quick Launchers (+ Combat 3D Tabletop View Switchers!) */}
        <div className="flex flex-wrap items-center gap-1.5">
          {inCombat && (
            <>
              <button
                type="button"
                onClick={() =>
                  setCombatViewMode((m) => (m === "board" ? "chronicle" : "board"))
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  combatViewMode === "board"
                    ? "brass-button"
                    : "brass-pill text-[#f4d48c]"
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                {combatViewMode === "board" ? "Tablero 2D" : "Ver Tablero 2D"}
              </button>
              {combatViewMode === "board" && (
                <button
                  type="button"
                  onClick={() => setCombatChatOpen((v) => !v)}
                  className={`brass-pill inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    combatChatOpen ? "text-[#f4d48c]" : "text-stone-400"
                  }`}
                  title="Mostrar / ocultar panel lateral de crónica y chat"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {combatChatOpen ? "Ocultar Chat" : "Abrir Chat"}
                </button>
              )}
            </>
          )}
          {bundle.character.xp >= xpForNextLevel(bundle.character.level) && (
            <button
              type="button"
              onClick={() => setLevelUpOpen(true)}
              className="brass-button inline-flex animate-pulse items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" /> ¡Subir a Nv.{bundle.character.level + 1}!
            </button>
          )}
          <button
            type="button"
            onClick={() => setCharacterModalOpen(true)}
            className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-100 hover:brightness-110 cursor-pointer"
          >
            <Backpack className="h-3.5 w-3.5 text-[#e6be72]" /> Ficha y Equipo
          </button>
          <button
            type="button"
            onClick={() => openCompendium("npcs")}
            className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-stone-200 hover:text-amber-100 cursor-pointer"
          >
            <Compass className="h-3.5 w-3.5 text-[#e6be72]" /> Wiki (
            {bundle.npcs.filter((n) => n.statblock?.discovered !== false).length} PNJ ·{" "}
            {bundle.locations.filter((l) => l.discovered !== false).length} Lug.)
          </button>
          <a
            href="/api/manual/pdf"
            target="_blank"
            rel="noopener noreferrer"
            title="Abrir el Manual del Jugador D&D 5e y Atlas de Faerûn en PDF"
            className="brass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-amber-200 hover:brightness-110"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#e6be72]" /> Manual PDF
          </a>
        </div>
      </div>

      {/* Main Content Area: Full-Screen 3D Tactical Tabletop during Combat OR Immersive Chronicle */}
      <div
        className={`grid flex-1 overflow-hidden ${
          inCombat && combatViewMode === "board"
            ? combatChatOpen
              ? "lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]"
              : "grid-cols-1"
            : "grid-cols-1"
        }`}
      >
        {/* DOMINANT 3D TACTICAL TABLETOP STAGE (Active in Combat Board Mode!) */}
        {inCombat && combatViewMode === "board" && (
          <section className="relative flex h-full min-h-0 flex-col overflow-hidden border-r border-amber-500/20">
            <InitiativeRibbon combat={bundle.campaign.combatState} />

            <div className="relative min-h-0 flex-1">
              <TacticalBattlemap2D
                combat={bundle.campaign.combatState}
                character={bundle.character}
                locationName={bundle.campaign.currentLocation}
                selectedTargetId={selectedTargetId}
                activeSpell={activeSpell}
                shoveMode={shoveMode}
                disabled={busy || rolling || Boolean(bundle.campaign.pendingRoll)}
                vfxQueue={vfxQueue}
                onSelectTarget={setSelectedTargetId}
                onCancelTargeting={() => {
                  setActiveSpell(null);
                  setShoveMode(false);
                }}
                onGridMove={(x, y) => runCombatAction({ type: "grid_move", x, y })}
                onWeaponAttack={(targetId) =>
                  runCombatAction({ type: "weapon_attack", targetId })
                }
                onShoveTarget={(targetId) =>
                  runCombatAction({ type: "shove", targetId })
                }
                onCastSpell={(spell, x, y, targetId) =>
                  runCombatAction({
                    type: "cast_spell",
                    spellId: spell.id,
                    x,
                    y,
                    targetId,
                    slotLevel: spell.castAtLevel,
                  })
                }
                onSyncCombatants={() => runCombatAction({ type: "sync_combatants" })}
                onEndCombatManual={() => runCombatAction({ type: "end_manual" })}
                onRepositionToken={(combatantId, x, y) =>
                  runCombatAction({ type: "reposition_token", combatantId, x, y })
                }
                onSetTokenAsset={(combatantId, patch) =>
                  runCombatAction({
                    type: "set_token_asset",
                    combatantId,
                    tokenModelUrl: patch.tokenModelUrl,
                    tokenImageUrl: patch.tokenImageUrl,
                  })
                }
                onSetMapBiome={(biome) =>
                  runCombatAction({ type: "set_map_biome", biome })
                }
                onSetMapFloor={(floorImageUrl) =>
                  runCombatAction({ type: "set_map_floor", floorImageUrl })
                }
                onToggleProp={(x, y, propType) =>
                  runCombatAction({ type: "toggle_prop", x, y, propType })
                }
                onToggleSurface={(x, y, surfaceType) =>
                  runCombatAction({ type: "toggle_surface", x, y, surfaceType })
                }
              />

              {/* Rolls the DM asks for and death saves float over the board, never hidden */}
              {((bundle.campaign.pendingRoll && !rolling) || pendingDeathSave || error || (pendingDamage && !diceTrayRequest)) && (
                <div className="pointer-events-none absolute inset-x-0 bottom-12 z-30 flex justify-center px-4">
                  <div className="pointer-events-auto w-full max-w-2xl drop-shadow-2xl">{rollPromptsNode}</div>
                </div>
              )}
            </div>

            {/* Command console under the board: last narration, actions and the improvisation box */}
            <div className="shrink-0 border-t border-amber-500/20 bg-black/60 backdrop-blur-xl">
              {!combatChatOpen && (busy || rolling || lastNarration) && (
                <button
                  type="button"
                  onClick={() => setCombatChatOpen(true)}
                  title="Abrir la crónica completa"
                  className="flex w-full items-start gap-2 border-b border-amber-500/10 px-4 py-2 text-left text-xs text-stone-300 hover:bg-white/5 cursor-pointer"
                >
                  {busy || rolling ? (
                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#e6be72]" />
                  ) : (
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#e6be72]" />
                  )}
                  <span className="line-clamp-2 font-prose leading-relaxed">
                    {busy || rolling
                      ? visibleStreamingProse || phaseLabel || "El DM está narrando..."
                      : lastNarration}
                  </span>
                </button>
              )}
            {!bundle.campaign.pendingRoll && (
              <div className="px-3 pt-2.5">
                <CombatActionDock
                  combat={bundle.campaign.combatState}
                  character={bundle.character}
                  selectedTargetId={selectedTargetId}
                  activeSpell={activeSpell}
                  shoveMode={shoveMode}
                  disabled={busy || rolling || Boolean(bundle.campaign.pendingRoll)}
                  onWeaponAttack={(targetId, reckless) =>
                    runCombatAction({ type: "weapon_attack", targetId, reckless })
                  }
                  onSwapWeapon={(weaponId) =>
                    runCombatAction({ type: "swap_weapon", weaponId })
                  }
                  onToggleShoveMode={() => {
                    setActiveSpell(null);
                    setShoveMode((v) => !v);
                  }}
                  onSelectSpell={(spell) => {
                    setShoveMode(false);
                    if (spell && castSelfBuff(spell)) return;
                    setActiveSpell(spell);
                  }}
                  onCombatMove={(move) =>
                    runCombatAction({ type: "move_ability", move })
                  }
                  onToggleCover={() => runCombatAction({ type: "toggle_cover" })}
                  onEndTurn={() => runCombatAction({ type: "end_turn" })}
                  onSetReactionPref={(reactionPrefs) => runCombatAction({ type: "set_reaction_pref", reactionPrefs })}
                  onEndConcentration={() => runCombatAction({ type: "end_concentration" })}
                />
              </div>
            )}
              <div className="px-3 pb-3 pt-1.5">{composerNode}</div>
            </div>
          </section>
        )}

        {/* Chronicle & Roleplay Composer (Full-width outside combat, or sleek right drawer in 3D Combat Mode!) */}
        {(!inCombat || combatViewMode === "chronicle" || combatChatOpen) && (
        <main className="flex h-full min-h-0 flex-col overflow-hidden">
          {inCombat && combatViewMode === "chronicle" && (
            <InitiativeRibbon combat={bundle.campaign.combatState} />
          )}

          {/* Chronicle Messages */}
          {boardMode && (
            <div className="flex shrink-0 items-center justify-between border-b border-amber-500/15 bg-black/30 px-4 py-2">
              <span className="flex items-center gap-1.5 font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-[#e6be72]">
                <BookOpen className="h-3.5 w-3.5" /> Crónica del combate
              </span>
              <button
                type="button"
                onClick={() => setCombatChatOpen(false)}
                title="Ocultar crónica (el cuadro de acciones sigue bajo el tablero)"
                className="rounded-md p-1 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className={`flex-1 overflow-y-auto ${boardMode ? "chronicle-compact px-3 py-4" : "px-4 py-6 sm:px-10"}`}>
            <div className={`mx-auto max-w-3xl ${boardMode ? "space-y-3" : "space-y-5"}`}>
              {bundle.messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="liquid-glass max-w-[82%] rounded-2xl rounded-tr-sm border-amber-400/35 bg-amber-500/10 px-4 py-3 text-sm text-amber-50">
                        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#e6be72]">
                          <User className="h-3 w-3" /> {bundle.character.name}
                        </div>
                        <div className="whitespace-pre-wrap leading-relaxed">
                          <RichChronicleText text={msg.content} lore={loreIndex} />
                        </div>
                      </div>
                    </div>
                  );
                }

                if (msg.role === "system") {
                  // Hidden Director directives are for the AI only (spoilers: secret clocks, off-screen agendas).
                  if (msg.content.startsWith("[DIRECTOR]")) return null;
                  const isOocMsg = msg.content.startsWith("**[OOC Master]**");
                  return (
                    <div key={msg.id} className="mx-auto max-w-2xl">
                      {msg.metadata?.rollResult ? (
                        <RollBadge roll={msg.metadata.rollResult} />
                      ) : isOocMsg ? (
                        <div className="liquid-glass rounded-2xl border-indigo-400/35 bg-indigo-950/35 px-4 py-3 text-xs leading-relaxed text-indigo-100">
                          <RichChronicleText text={msg.content} lore={loreIndex} />
                        </div>
                      ) : (
                        <div className="rounded-xl border border-amber-500/15 bg-black/35 px-4 py-2 text-center text-xs text-stone-300 backdrop-blur-sm">
                          <RichChronicleText text={msg.content} lore={loreIndex} />
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <article
                    key={msg.id}
                    className="liquid-glass rounded-3xl p-6 transition"
                  >
                    <div className="mb-3 flex items-center justify-between text-[11px] text-stone-400">
                      <span className="flex items-center gap-1.5 font-display font-semibold uppercase tracking-[0.14em] text-[#e6be72]">
                        <BookOpen className="h-3.5 w-3.5" /> Dungeon Master
                      </span>
                      {msg.metadata?.modelUsed && (
                        <span className="font-mono text-[10px] text-stone-500">
                          {msg.metadata.modelUsed}
                        </span>
                      )}
                    </div>

                    {msg.metadata?.rollResult && (
                      <RollBadge roll={msg.metadata.rollResult} />
                    )}

                    <div className="font-prose text-[16px] leading-[1.85] text-[#f0e8d8]">
                      <RichChronicleText text={msg.content} lore={loreIndex} />
                    </div>

                    {msg.metadata?.stateChanges &&
                      msg.metadata.stateChanges.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-1.5 border-t border-amber-500/15 pt-3">
                          {msg.metadata.stateChanges.map((change, idx) => (
                            <span
                              key={idx}
                              className="brass-pill rounded-md px-2 py-0.5 font-mono text-[11px] text-amber-200/90"
                            >
                              {change}
                            </span>
                          ))}
                        </div>
                      )}

                    {msg.metadata?.sources && msg.metadata.sources.length > 0 && (
                      <details className="mt-3 text-[11px] text-stone-400">
                        <summary className="cursor-pointer select-none text-stone-500 hover:text-stone-300">
                          📖 Consultado en tus libros ({msg.metadata.sources.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5 pl-4">
                          {msg.metadata.sources.map((s) => (
                            <li key={s} className="list-disc">{s}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </article>
                );
              })}

              {/* Optimistic User Action */}
              {optimisticUserMsg && (
                <div className="flex justify-end">
                  <div className="liquid-glass max-w-[82%] rounded-2xl rounded-tr-sm border-amber-400/35 px-4 py-3 text-sm text-amber-50 opacity-90">
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#e6be72]">
                      <User className="h-3 w-3" /> {bundle.character.name}
                    </div>
                    <div className="whitespace-pre-wrap leading-relaxed">
                      <RichChronicleText text={optimisticUserMsg} lore={loreIndex} />
                    </div>
                  </div>
                </div>
              )}

              {/* Live Streaming Narrator Card */}
              {(visibleStreamingProse || streamingRoll) && (
                <article className="liquid-glass-strong rounded-3xl p-6">
                  <div className="mb-3 flex items-center justify-between text-[11px] text-[#e6be72]">
                    <span className="flex items-center gap-1.5 font-display font-semibold uppercase tracking-[0.14em]">
                      <BookOpen className="h-3.5 w-3.5" /> Dungeon Master
                    </span>
                    <span className="flex items-center gap-1 text-[10px]">
                      <Loader2 className="h-3 w-3 animate-spin" /> En vivo
                    </span>
                  </div>

                  {streamingRoll && <RollBadge roll={streamingRoll} />}

                  {visibleStreamingProse ? (
                    <div className="font-prose text-[16px] leading-[1.85] text-[#f0e8d8]">
                      <RichChronicleText
                        text={visibleStreamingProse}
                        lore={loreIndex}
                      />
                      <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-[#e6be72] align-middle" />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-stone-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e6be72]" />
                      {phaseLabel || "Narrando..."}
                    </div>
                  )}

                  {streamingStateChanges.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-1.5 border-t border-amber-500/15 pt-3">
                      {streamingStateChanges.map((change, idx) => (
                        <span
                          key={idx}
                          className="brass-pill rounded-md px-2 py-0.5 font-mono text-[11px] text-amber-200/90"
                        >
                          {change}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              )}

              {(busy || rolling) && !visibleStreamingProse && !streamingRoll && (
                <div className="liquid-glass flex items-center gap-2.5 rounded-2xl px-4 py-3 text-xs text-[#f4d48c]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#e6be72]" />
                  <span>{phaseLabel || "Procesando turno..."}</span>
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          </div>

          {!boardMode && rollPromptsNode}

          {/* Clean Liquid-Glass Floating Action Composer */}
          {!boardMode && (
          <div className="shrink-0 border-t border-amber-500/15 bg-black/35 px-4 py-3 backdrop-blur-xl">
            {inCombat && combatViewMode === "chronicle" && !bundle.campaign.pendingRoll && (
              <CombatActionDock
                combat={bundle.campaign.combatState}
                character={bundle.character}
                selectedTargetId={selectedTargetId}
                activeSpell={activeSpell}
                shoveMode={shoveMode}
                disabled={busy || rolling || Boolean(bundle.campaign.pendingRoll)}
                onWeaponAttack={(targetId, reckless) =>
                  runCombatAction({ type: "weapon_attack", targetId, reckless })
                }
                onSwapWeapon={(weaponId) =>
                  runCombatAction({ type: "swap_weapon", weaponId })
                }
                onToggleShoveMode={() => {
                  setActiveSpell(null);
                  setShoveMode((v) => !v);
                  setCombatViewMode("board");
                }}
                onSelectSpell={(spell) => {
                  setShoveMode(false);
                  if (spell && castSelfBuff(spell)) return;
                  setActiveSpell(spell);
                  if (spell) setCombatViewMode("board");
                }}
                onCombatMove={(move) =>
                  runCombatAction({ type: "move_ability", move })
                }
                onToggleCover={() => runCombatAction({ type: "toggle_cover" })}
                onEndTurn={() => runCombatAction({ type: "end_turn" })}
                onSetReactionPref={(reactionPrefs) => runCombatAction({ type: "set_reaction_pref", reactionPrefs })}
                onEndConcentration={() => runCombatAction({ type: "end_concentration" })}
              />
            )}

            {composerNode}
          </div>
          )}
        </main>
        )}
      </div>

      {/* Spoils of the fight just won: shown once the victory narration has finished */}
      {bundle.campaign.combatState.pendingLoot && !bundle.campaign.combatState.active && !busy && !rolling && (
        <LootPanel
          key={bundle.campaign.combatState.pendingLoot.id}
          loot={bundle.campaign.combatState.pendingLoot}
          disabled={busy}
          onTake={(lootIds, takeGold) => runCombatAction({ type: "take_loot", lootIds, takeGold })}
        />
      )}

      {/* Global Ctrl+K Compendium / Wiki Spotlight Modal */}
      <CompendiumModal
        open={compendiumOpen}
        initialCategory={compendiumCategory}
        bundle={bundle}
        busy={busy || rolling}
        onClose={() => setCompendiumOpen(false)}
        onWorldTick={(timeSteps) =>
          patchCampaign({ action: "world_tick", timeSteps })
        }
        onRecruitNpc={(npcId) =>
          patchCampaign({ action: "recruit_npc", npcId })
        }
        onAttackNpc={(npcId) =>
          patchCampaign({ action: "attack_npc", npcId })
        }
        onAddNpcMemory={(npcId, memoryText) =>
          patchCampaign({ action: "add_npc_memory", npcId, memoryText })
        }
        onCreateChapter={() =>
          patchCampaign({ action: "create_chapter_summary" })
        }
        onForgeNextChronicle={handleForgeNextChronicle}
        onUpdateMeta={(patch: {
          tone?: CampaignTone;
          lethality?: CampaignLethality;
          contentRating?: ContentRating;
          dmNotes?: string;
        }) => patchCampaign({ action: "update_campaign_meta", ...patch })}
        onInsertAction={(text) => setInput(text)}
        onToggleEquip={(itemId) =>
          patchCampaign({ action: "toggle_equip", itemId })
        }
        onUseConsumable={(itemId) =>
          patchCampaign({ action: "use_consumable", itemId })
        }
        onBuyItem={(itemName, priceGold, note) =>
          patchCampaign({ action: "buy_item", itemName, priceGold, note })
        }
        onSellItem={(itemId, priceGold) =>
          patchCampaign({ action: "sell_item", itemId, priceGold })
        }
      />

      {/* Interactive D&D 5e Level Up Wizard */}
      <LevelUpModal
        open={levelUpOpen}
        character={bundle.character}
        busy={busy || rolling}
        onClose={() => setLevelUpOpen(false)}
        onConfirmLevelUp={(payload) =>
          patchCampaign({ action: "level_up", ...payload })
        }
      />

      {/* Liquid-Glass Character Sheet & Equipment Modal */}
      <CharacterModal
        open={characterModalOpen}
        character={bundle.character}
        companions={bundle.companions}
        busy={busy || rolling}
        onClose={() => setCharacterModalOpen(false)}
        onManualRoll={handleManualRoll}
        onToggleEquip={(itemId) =>
          patchCampaign({ action: "toggle_equip", itemId })
        }
        onUseConsumable={(itemId) =>
          patchCampaign({ action: "use_consumable", itemId })
        }
        onRest={(restType) => patchCampaign({ action: "rest", restType })}
        onDismissCompanion={(companionId) =>
          patchCampaign({ action: "dismiss_companion", companionId })
        }
        onInsertAction={(text) => setInput(text)}
      />

      {/* 3D Polyhedral Interactive Physics Dice Tray */}
      <DiceRollerOverlay
        request={diceTrayRequest}
        result={diceTrayResult}
        resolving={diceTrayResolving}
        onDismiss={closeDiceTray}
        onCancel={closeDiceTray}
      />
    </div>
  );
}
