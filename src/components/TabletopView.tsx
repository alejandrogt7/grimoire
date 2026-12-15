"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Backpack,
  BookOpen,
  Box,
  Clock,
  Compass,
  Dices,
  Download,
  LayoutPanelLeft,
  Loader2,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  Settings2,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ambientAudio, detectAmbientScene } from "@/lib/ambientAudio";
import { useDictation } from "./useDictation";
import { DiaryModal } from "./DiaryModal";
import { ChatPortraits, DmPortrait, NarrationMessage, PlayerMessage } from "./ChronicleChat";
import { PortraitTarget } from "./Portrait";
import { buildSpeakers } from "@/lib/speakers";
import { sfxAudio } from "@/lib/sfxAudio";
import { getWeaponRangeInfo } from "@/lib/battlemap";
import { normalizeEconomy } from "@/lib/combatEngine";
import { computeAutoAdvantage, formatMod, xpForNextLevel } from "@/lib/rules";
import { inferSpellTacticalMeta } from "@/lib/spellTemplates";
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
import { PartyPanel, PlacePanel, QuestPanel, RollLine, stripEmoji } from "./GamePanels";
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
  const dictation = useDictation({ value: input, onChange: setInput });
  const [diaryOpen, setDiaryOpen] = useState(false);
  /** Phones and narrow windows: the side panels live in a drawer and the rarer tools in a menu. */
  const [panelsOpen, setPanelsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (!panelsOpen && !moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPanelsOpen(false);
      setMoreOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelsOpen, moreOpen]);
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
  // Portraits in the chronicle: the DM's is shared by every game and lives in the settings.
  const [dmPortraitUrl, setDmPortraitUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => setDmPortraitUrl(d?.settings?.dmPortraitUrl || undefined))
      .catch(() => {});
  }, []);
  const speakers = useMemo(
    () => buildSpeakers(bundle),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bundle.npcs, bundle.companions, bundle.campaign.scene]
  );
  const onPortraitChange = (target: PortraitTarget, url: string | undefined) => {
    if (target.kind === "dm") {
      setDmPortraitUrl(url);
      return;
    }
    setBundle((b) => {
      if (target.kind === "hero") return { ...b, character: { ...b.character, tokenImageUrl: url } };
      if (target.kind === "companion") {
        const comp = b.companions.find((c) => c.id === target.id);
        return {
          ...b,
          companions: b.companions.map((c) => (c.id === target.id ? { ...c, tokenImageUrl: url } : c)),
          npcs: b.npcs.map((n) =>
            comp && n.name.toLowerCase() === comp.name.toLowerCase() ? { ...n, statblock: { ...n.statblock, tokenImageUrl: url } } : n
          ),
        };
      }
      return { ...b, npcs: b.npcs.map((n) => (n.id === target.id ? { ...n, statblock: { ...n.statblock, tokenImageUrl: url } } : n)) };
    });
  };
  const chatPortraits: ChatPortraits = { campaignId: bundle.campaign.id, bundle, dmPortraitUrl, onChange: onPortraitChange };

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
    // Recording for Gemini: stop, wait for the words, and send them.
    if (textToSend === undefined && dictation.mode === "record" && dictation.listening) {
      const spoken = await dictation.finish();
      if (spoken) void sendAction(spoken);
      return;
    }
    const actionText = (textToSend ?? input).trim();
    if (!actionText || busy || rolling || dictation.transcribing) return;
    dictation.stop();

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
          refreshSceneSoon();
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
          refreshSceneSoon();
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
                color: roll.success ? "#ead3a6" : "#a8a29e",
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

  // Games created before personal quests existed get one, forged once from the hero's backstory.
  const personalQuestAsked = useRef(false);
  useEffect(() => {
    if (personalQuestAsked.current || bundle.quests.some((q) => q.personal)) return;
    personalQuestAsked.current = true;
    fetch(`/api/campaigns/${bundle.campaign.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ensure_personal_quest" }),
    })
      .then((r) => r.json())
      .then((data: { bundle?: CampaignBundle }) => {
        const fresh = data.bundle;
        if (!fresh) return;
        // Only take what this request added; a turn may have run meanwhile.
        setBundle((prev) => ({
          ...prev,
          quests: fresh.quests,
          messages: fresh.messages.length >= prev.messages.length ? fresh.messages : prev.messages,
        }));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle.campaign.id]);

  // The scene keeper writes a few seconds after each turn; pick its result up without a reload.
  const sceneTimers = useRef<number[]>([]);
  const refreshSceneSoon = () => {
    sceneTimers.current.forEach((t) => window.clearTimeout(t));
    sceneTimers.current = [5000, 14000].map((ms) =>
      window.setTimeout(async () => {
        try {
          const res = await fetch(`/api/campaigns/${bundle.campaign.id}`);
          const data = (await res.json()) as { bundle?: CampaignBundle };
          // The scene keeper and the archivist finish after the narration: bring in the scene and the people they stored,
          // so whoever just spoke gets their name and portrait frame in the chronicle.
          const fresh = data.bundle;
          if (fresh) {
            setBundle((prev) => ({
              ...prev,
              campaign: { ...prev.campaign, scene: fresh.campaign.scene ?? prev.campaign.scene },
              npcs: fresh.npcs,
              companions: fresh.companions,
            }));
          }
        } catch {
          // Next turn brings it anyway
        }
      }, ms)
    );
  };
  useEffect(() => () => sceneTimers.current.forEach((t) => window.clearTimeout(t)), []);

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
      <div className="panel panel-orn mx-auto mb-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-[4px] px-5 py-3.5">
        <div>
          <div className="font-display text-sm font-bold text-[#ead3a6]">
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
        <div className="panel mx-auto mb-3 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-[4px] border-[rgba(196,70,59,.5)] px-5 py-3.5">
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
    <div className="mx-auto max-w-[44rem] space-y-2">
      {/* Optional Collapsible 3D Dice Tray (kept hidden by default for a clean screen!) */}
      {showDiceBar && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-amber-500/20 bg-black/35 px-3 py-1.5 animate-fade-in">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-[#e2c48f]">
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
              className="brass-pill rounded-md px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#ead3a6] hover:brightness-115 disabled:opacity-40 cursor-pointer"
            >
              d{sides}
            </button>
          ))}
        </div>
      )}

      {dictation.error && (
        <div className="rounded-[4px] border border-rose-400/35 bg-rose-950/40 px-3 py-1.5 text-[12px] text-rose-100">
          {dictation.error}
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
          className={`hidden h-[52px] w-[44px] shrink-0 items-center justify-center rounded-[4px] border transition sm:flex cursor-pointer ${
            showDiceBar
              ? "border-[var(--gold-dim)] text-[var(--gold-2)]"
              : "border-[var(--line-2)] text-stone-500 hover:text-stone-200"
          }`}
        >
          <Dices className="h-5 w-5" />
        </button>
        {dictation.supported && (
          <button
            type="button"
            onClick={dictation.toggle}
            disabled={dictation.transcribing || (!dictation.listening && (busy || rolling || Boolean(bundle.campaign.pendingRoll)))}
            aria-pressed={dictation.listening}
            title={
              dictation.transcribing
                ? "Escribiendo lo que has dicho…"
                : dictation.listening
                ? dictation.mode === "record"
                  ? "Parar y escribir lo que has dicho (Actuar lo envía directamente)"
                  : "Dejar de escuchar"
                : dictation.mode === "record"
                ? "Hablar en vez de escribir: graba y Gemini lo transcribe (empieza con «fuera de personaje» para preguntar al Master)"
                : "Hablar en vez de escribir (empieza con «fuera de personaje» para preguntar al Master)"
            }
            className={`relative flex h-[52px] w-[44px] shrink-0 items-center justify-center rounded-[4px] border transition cursor-pointer disabled:opacity-40 ${
              dictation.listening
                ? "border-rose-400/70 bg-rose-500/15 text-rose-200"
                : "border-[var(--line-2)] text-stone-500 hover:text-stone-200"
            }`}
          >
            {dictation.listening && (
              <span className="absolute inset-0 animate-pulse rounded-[4px] ring-2 ring-rose-400/40" aria-hidden />
            )}
            {dictation.transcribing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : dictation.listening ? (
              <MicOff className="h-5 w-5" />
            ) : (
              <Mic className="h-5 w-5" />
            )}
          </button>
        )}
        <LoreHighlightTextarea
          rows={2}
          lore={loreIndex}
          wrapperClassName="flex-1 min-w-0"
          boxClassName="rounded-[4px] px-4 py-3 font-prose text-[15.5px] leading-relaxed"
          value={input}
          onChange={(e) => {
            if (dictation.listening) dictation.stop();
            setInput(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendAction();
            }
          }}
          disabled={busy || rolling || Boolean(bundle.campaign.pendingRoll)}
          placeholder={
            dictation.transcribing
              ? "Escribiendo lo que has dicho…"
              : dictation.listening
              ? dictation.mode === "record"
                ? "Grabando… habla y pulsa Actuar para enviarlo, o el micro para revisarlo antes"
                : "Te escucho… habla y pulsa Actuar cuando acabes"
              : bundle.campaign.pendingRoll
              ? "Lanza el dado 3D pendiente arriba para continuar..."
              : inCombat
                ? normalizeEconomy(bundle.campaign.combatState.actionEconomy).actionUsed
                  ? "Acción gastada · Habla o provoca gratis, usa Bonus/Mov, o pulsa Terminar Turno"
                  : "Habla gratis en combate o describe una maniobra creativa (usa tu Acción)..."
                : "Describe lo que haces…  (/ooc para hablar con el Master)"
          }
          className="resize-none border border-[var(--line-2)] bg-[rgba(10,11,13,.6)] placeholder:italic placeholder:text-stone-600 focus:border-[var(--gold-dim)] focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={
            busy ||
            rolling ||
            dictation.transcribing ||
            (!input.trim() && !(dictation.listening && dictation.mode === "record")) ||
            Boolean(bundle.campaign.pendingRoll)
          }
          className="brass-button inline-flex h-[52px] items-center gap-1.5 rounded-[4px] px-4 text-[13px] disabled:opacity-40 cursor-pointer"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Actuar</span>
        </button>
      </form>
    </div>
  );

  // Number keys pick one of the DM's suggested choices (outside text fields and combat)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || busy || rolling || inCombat || bundle.campaign.pendingRoll) return;
      const n = Number(e.key);
      if (n >= 1 && n <= Math.min(4, suggestedActions.length)) {
        e.preventDefault();
        void sendAction(suggestedActions[n - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Throwing damage follows the hit straight away, once the attack dice have been shown
  useEffect(() => {
    if (!pendingDamage || diceTrayRequest || busy || rolling) return;
    if (autoDamageTrayRef.current === pendingDamage.id) return;
    autoDamageTrayRef.current = pendingDamage.id;
    openDamageTray();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDamage?.id, diceTrayRequest, busy, rolling]);

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden">
      {/* Top bar: where you are, the initiative in combat, and the tools as quiet icons */}
      <header className="relative z-20 flex h-14 shrink-0 items-center gap-2 border-b border-[var(--line)] bg-[linear-gradient(180deg,rgba(10,11,13,.96),rgba(10,11,13,.7))] px-3 md:h-16 md:gap-4 md:px-5">
        <button
          type="button"
          onClick={onExit}
          title="Volver a tus partidas"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[4px] border border-transparent text-stone-400 hover:border-[var(--line-2)] hover:text-stone-100 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className={`min-w-0 ${inCombat ? "max-w-[260px] shrink" : ""}`}>
          <div className="flex items-baseline gap-2.5">
            <h1 className="truncate font-display text-[16px] leading-none text-stone-100 md:text-[19px]">{bundle.campaign.currentLocation}</h1>
            {!inCombat && <span className="hidden truncate text-[12px] text-stone-600 lg:inline">{bundle.campaign.title}</span>}
          </div>
          <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11.5px] text-stone-500">
            <Clock className="h-3 w-3 shrink-0" /> <span className="truncate">{bundle.campaign.inWorldTime}</span>
          </div>
        </div>

        {inCombat ? (
          <div className="hidden min-w-0 flex-1 justify-center overflow-hidden md:flex">
            <InitiativeRibbon combat={bundle.campaign.combatState} />
          </div>
        ) : (
          <div className="hidden flex-1 md:block" />
        )}

        <div className="ml-auto flex shrink-0 items-center gap-0.5 md:ml-0 md:gap-1">
          {!boardMode && (
            <button
              type="button"
              onClick={() => setPanelsOpen(true)}
              title="Grupo, lugar y misiones"
              aria-label="Grupo, lugar y misiones"
              className="grid h-9 w-9 place-items-center rounded-[4px] text-stone-400 hover:text-stone-100 xl:hidden cursor-pointer"
            >
              <LayoutPanelLeft className="h-4 w-4" />
            </button>
          )}
          {inCombat && (
            <>
              <button
                type="button"
                onClick={() => setCombatViewMode((m) => (m === "board" ? "chronicle" : "board"))}
                title={combatViewMode === "board" ? "Ver solo la crónica" : "Ver el tablero"}
                className={`inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-2.5 text-[12px] cursor-pointer ${
                  combatViewMode === "board" ? "border-[var(--gold-dim)] text-[var(--gold-2)]" : "border-[var(--line-2)] text-stone-400 hover:text-stone-100"
                }`}
              >
                <Box className="h-3.5 w-3.5" /> Tablero
              </button>
              {combatViewMode === "board" && (
                <button
                  type="button"
                  onClick={() => setCombatChatOpen((v) => !v)}
                  title={combatChatOpen ? "Ocultar la crónica" : "Mostrar la crónica"}
                  className={`grid h-8 w-8 place-items-center rounded-[4px] border cursor-pointer ${
                    combatChatOpen ? "border-[var(--line-2)] text-stone-100" : "border-transparent text-stone-500 hover:text-stone-100"
                  }`}
                >
                  <MessageSquare className="h-4 w-4" />
                </button>
              )}
              <span className="mx-1.5 h-5 w-px bg-[var(--line-2)]" />
            </>
          )}
          {[
            { icon: <Search className="h-4 w-4" />, title: "Compendio (Ctrl+K)", onClick: () => openCompendium("all"), secondary: true },
            { icon: <Backpack className="h-4 w-4" />, title: "Ficha y equipo", onClick: () => setCharacterModalOpen(true) },
            { icon: <ScrollText className="h-4 w-4" />, title: "Diario y estadísticas", onClick: () => setDiaryOpen(true) },
            { icon: <Compass className="h-4 w-4" />, title: `Mundo: ${bundle.npcs.filter((n) => n.statblock?.discovered !== false).length} PNJ, ${bundle.locations.filter((l) => l.discovered !== false).length} lugares`, onClick: () => openCompendium("npcs"), secondary: true },
            { icon: audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />, title: audioEnabled ? "Silenciar el ambiente" : "Activar el sonido ambiente", onClick: () => setAudioEnabled((v) => !v), on: audioEnabled, secondary: true },
            { icon: <RotateCcw className="h-4 w-4" />, title: "Deshacer el último turno", onClick: handleUndoTurn, disabled: busy || rolling || bundle.messages.length <= 1, secondary: true },
          ].map((b) => (
            <button
              key={b.title}
              type="button"
              onClick={b.onClick}
              disabled={b.disabled}
              title={b.title}
              aria-label={b.title}
              className={`h-9 w-9 place-items-center rounded-[4px] border border-transparent hover:border-[var(--line-2)] hover:text-stone-100 disabled:opacity-35 md:h-8 md:w-8 cursor-pointer ${
                b.secondary ? "hidden md:grid" : "grid"
              } ${b.on ? "text-[var(--gold-2)]" : "text-stone-400"}`}
            >
              {b.icon}
            </button>
          ))}
          <div className="relative md:hidden">
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              title="Más"
              aria-label="Más herramientas"
              aria-expanded={moreOpen}
              className={`grid h-9 w-9 place-items-center rounded-[4px] cursor-pointer ${moreOpen ? "text-stone-100" : "text-stone-400"}`}
            >
              <Menu className="h-4 w-4" />
            </button>
            {moreOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMoreOpen(false)} aria-hidden />
                <div className="panel absolute right-0 top-11 z-40 w-60 overflow-hidden rounded-[4px] py-1 shadow-2xl" role="menu">
                  {[
                    { icon: <Search className="h-4 w-4" />, label: "Compendio", onClick: () => openCompendium("all") },
                    { icon: <Compass className="h-4 w-4" />, label: "Personas y lugares", onClick: () => openCompendium("npcs") },
                    { icon: <Dices className="h-4 w-4" />, label: showDiceBar ? "Ocultar dados libres" : "Dados libres", onClick: () => setShowDiceBar((v) => !v) },
                    { icon: audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />, label: audioEnabled ? "Silenciar el ambiente" : "Sonido ambiente", onClick: () => setAudioEnabled((v) => !v) },
                    { icon: <RotateCcw className="h-4 w-4" />, label: "Deshacer el último turno", onClick: handleUndoTurn, disabled: busy || rolling || bundle.messages.length <= 1 },
                    { icon: <BookOpen className="h-4 w-4" />, label: "Manual y atlas (PDF)", onClick: () => window.open("/api/manual/pdf", "_blank", "noopener") },
                    { icon: <Download className="h-4 w-4" />, label: "Exportar la partida", onClick: () => { window.location.href = `/api/campaigns/transfer?id=${encodeURIComponent(bundle.campaign.id)}`; } },
                    { icon: <Settings2 className="h-4 w-4" />, label: "Ajustes", onClick: onOpenSettings },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        setMoreOpen(false);
                        void item.onClick();
                      }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13.5px] text-stone-300 hover:bg-white/[0.04] disabled:opacity-40 cursor-pointer"
                    >
                      <span className="text-stone-500">{item.icon}</span>
                      {item.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          <a
            href="/api/manual/pdf"
            target="_blank"
            rel="noopener noreferrer"
            title="Manual del Jugador y atlas (PDF)"
            aria-label="Manual del Jugador y atlas (PDF)"
            className="hidden h-8 w-8 md:grid place-items-center rounded-[4px] border border-transparent text-stone-400 hover:border-[var(--line-2)] hover:text-stone-100"
          >
            <BookOpen className="h-4 w-4" />
          </a>
          <a
            href={`/api/campaigns/transfer?id=${encodeURIComponent(bundle.campaign.id)}`}
            title="Exportar la partida"
            aria-label="Exportar la partida"
            className="hidden h-8 w-8 md:grid place-items-center rounded-[4px] border border-transparent text-stone-400 hover:border-[var(--line-2)] hover:text-stone-100"
          >
            <Download className="h-4 w-4" />
          </a>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Ajustes"
            aria-label="Ajustes"
            className="hidden h-8 w-8 md:grid place-items-center rounded-[4px] border border-transparent text-stone-400 hover:border-[var(--line-2)] hover:text-stone-100 cursor-pointer"
          >
            <Settings2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area: Full-Screen 3D Tactical Tabletop during Combat OR Immersive Chronicle */}
      <div
        className={`grid flex-1 overflow-hidden ${
          inCombat && combatViewMode === "board"
            ? combatChatOpen
              ? "lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]"
              : "grid-cols-1"
            : "grid-cols-1 xl:grid-cols-[296px_minmax(0,1fr)_316px]"
        }`}
      >
        {/* Left column: the party */}
        {!boardMode && (
          <aside className="hidden min-h-0 overflow-y-auto px-5 pb-6 pt-7 xl:block">
            <PartyPanel
              character={bundle.character}
              companions={bundle.companions}
              canLevelUp={bundle.character.xp >= xpForNextLevel(bundle.character.level)}
              onOpenSheet={() => setCharacterModalOpen(true)}
              onLevelUp={() => setLevelUpOpen(true)}
            />
          </aside>
        )}

        {/* DOMINANT 3D TACTICAL TABLETOP STAGE (Active in Combat Board Mode!) */}
        {inCombat && combatViewMode === "board" && (
          <section className="relative flex h-full min-h-0 flex-col overflow-hidden border-r border-[var(--line)]">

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
            <div className="shrink-0 border-t border-[var(--line)] bg-[var(--ink-0)]">
              {!combatChatOpen && (busy || rolling || lastNarration) && (
                <button
                  type="button"
                  onClick={() => setCombatChatOpen(true)}
                  title="Abrir la crónica completa"
                  className="flex w-full items-start gap-2 border-b border-amber-500/10 px-4 py-2 text-left text-xs text-stone-300 hover:bg-white/5 cursor-pointer"
                >
                  {busy || rolling ? (
                    <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[#e2c48f]" />
                  ) : (
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#e2c48f]" />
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

          {/* Chronicle Messages */}
          {boardMode && (
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
              <span className="label">Crónica del combate</span>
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
          <div className={`flex-1 overflow-y-auto ${boardMode ? "chronicle-compact px-4 py-5" : "chronicle-fade px-5 pb-6 pt-10 sm:px-8"}`}>
            <div className={`mx-auto max-w-[44rem] ${boardMode ? "space-y-4" : "space-y-7"}`}>
              {bundle.messages.map((msg) => {
                if (msg.role === "user") {
                  return <PlayerMessage key={msg.id} text={msg.content} portraits={chatPortraits} lore={loreIndex} compact={boardMode} />;
                }

                if (msg.role === "system") {
                  // Hidden Director directives are for the AI only (spoilers: secret clocks, off-screen agendas).
                  if (msg.content.startsWith("[DIRECTOR]")) return null;
                  const isOocMsg = msg.content.startsWith("**[OOC Master]**");
                  return (
                    <div key={msg.id} className="mx-auto max-w-2xl">
                      {msg.metadata?.rollResult ? (
                        <RollLine roll={msg.metadata.rollResult} />
                      ) : isOocMsg ? (
                        <div className="flex items-start gap-3">
                          <DmPortrait portraits={chatPortraits} width={boardMode ? 32 : 44} />
                          <div className="min-w-0 flex-1 rounded-r-[3px] border-l-2 border-[var(--arcane)] bg-[rgba(121,184,201,.05)] px-4 py-3 text-[13px] leading-relaxed text-stone-300">
                            <RichChronicleText text={msg.content} lore={loreIndex} />
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 text-[12px] text-stone-500 before:h-px before:flex-1 before:bg-[var(--line)] after:h-px after:flex-1 after:bg-[var(--line)]">
                          <RichChronicleText text={msg.content} lore={loreIndex} />
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <article key={msg.id} className="group">
                    {msg.metadata?.rollResult && (
                      <RollLine roll={msg.metadata.rollResult} />
                    )}

                    <NarrationMessage
                      text={msg.content.split(/\n\s*-*\s*ACCIONES\s*-{2,}/)[0]}
                      speakers={speakers}
                      portraits={chatPortraits}
                      lore={loreIndex}
                      compact={boardMode}
                    />

                    {msg.metadata?.stateChanges &&
                      msg.metadata.stateChanges.length > 0 && (
                        <div className={`mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-stone-500 ${boardMode ? "pl-[44px]" : "pl-[56px]"}`}>
                          {msg.metadata.stateChanges.map((change, idx) => (
                            <span key={idx} className="inline-flex items-center gap-1.5">
                              <span className="h-[5px] w-[5px] rotate-45 bg-[var(--gold-dim)]" />
                              {stripEmoji(change)}
                            </span>
                          ))}
                        </div>
                      )}

                    {msg.metadata?.modelUsed && (
                      <div className={`mt-1.5 text-[10.5px] text-stone-700 opacity-0 transition group-hover:opacity-100 ${boardMode ? "pl-[44px]" : "pl-[56px]"}`}>
                        {msg.metadata.modelUsed}
                      </div>
                    )}

                    {msg.metadata?.sources && msg.metadata.sources.length > 0 && (
                      <details className={`mt-3 text-[11px] text-stone-400 ${boardMode ? "pl-[44px]" : "pl-[56px]"}`}>
                        <summary className="cursor-pointer select-none text-stone-500 hover:text-stone-300">
                          Consultado en tus libros ({msg.metadata.sources.length})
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
                <PlayerMessage text={optimisticUserMsg} portraits={chatPortraits} lore={loreIndex} compact={boardMode} pending />
              )}

              {/* Live Streaming Narrator Card */}
              {(visibleStreamingProse || streamingRoll) && (
                <article>
                  {streamingRoll && <RollLine roll={streamingRoll} />}

                  {visibleStreamingProse ? (
                    <NarrationMessage
                      text={visibleStreamingProse}
                      speakers={speakers}
                      portraits={chatPortraits}
                      lore={loreIndex}
                      compact={boardMode}
                      trailing={<span className="ml-1 inline-block h-[1.1em] w-[2px] animate-pulse bg-[var(--gold)] align-[-0.15em]" />}
                    />
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-stone-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e2c48f]" />
                      {phaseLabel || "Narrando..."}
                    </div>
                  )}

                  {streamingStateChanges.length > 0 && (
                    <div className={`mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-stone-500 ${boardMode ? "pl-[44px]" : "pl-[56px]"}`}>
                      {streamingStateChanges.map((change, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1.5">
                          <span className="h-[5px] w-[5px] rotate-45 bg-[var(--gold-dim)]" />
                          {stripEmoji(change)}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              )}

              {(busy || rolling) && !visibleStreamingProse && !streamingRoll && (
                <div className="flex items-center gap-2.5 text-[12.5px] text-stone-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--gold)]" />
                  <span>{phaseLabel || "Procesando turno..."}</span>
                </div>
              )}

              {/* What the DM suggests next, as numbered choices (keys 1–4 when the box is empty) */}
              {!busy && !rolling && !inCombat && !bundle.campaign.pendingRoll && suggestedActions.length > 0 && (
                <div className="space-y-0.5 pt-1">
                  {suggestedActions.slice(0, 4).map((a, i) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => void sendAction(a)}
                      className="flex w-full items-baseline gap-3.5 rounded-[3px] px-3 py-2 text-left font-prose text-[15.5px] leading-snug text-stone-400 transition hover:bg-[linear-gradient(90deg,rgba(200,163,107,.09),transparent_80%)] hover:text-stone-100 cursor-pointer"
                    >
                      <span className="tabular min-w-3 font-sans text-[12px] font-medium text-[var(--gold)]">{i + 1}</span>
                      <span>{a}</span>
                    </button>
                  ))}
                </div>
              )}

              <div ref={bottomRef} />
            </div>
          </div>

          {!boardMode && rollPromptsNode}

          {/* Clean Liquid-Glass Floating Action Composer */}
          {!boardMode && (
          <div className="shrink-0 px-5 pb-5 pt-2 sm:px-8">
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

        {/* Right column: where you are and what you are after */}
        {!boardMode && (
          <aside className="hidden min-h-0 space-y-4 overflow-y-auto px-5 pb-6 pt-7 xl:block">
            <PlacePanel
              place={bundle.campaign.currentLocation}
              time={bundle.campaign.inWorldTime}
              region={bundle.locations.find((l) => l.name === bundle.campaign.currentLocation)?.region}
              scene={bundle.campaign.scene}
            />
            <QuestPanel quests={bundle.quests} onOpenJournal={() => openCompendium("all")} />
          </aside>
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
        onSetGender={(gender) => patchCampaign({ action: "set_gender", gender })}
        onInsertAction={(text) => setInput(text)}
        campaignId={bundle.campaign.id}
        setting={bundle.campaign.setting}
        onPortraitChange={(url) =>
          setBundle((b) => (b ? { ...b, character: { ...b.character, tokenImageUrl: url } } : b))
        }
      />

      <DiaryModal open={diaryOpen} bundle={bundle} onClose={() => setDiaryOpen(false)} />

      {/* Phones and narrow windows: the party, the place and the quests in a drawer */}
      {panelsOpen && !boardMode && (
        <div className="fixed inset-0 z-40 flex bg-black/60 backdrop-blur-sm xl:hidden" onClick={() => setPanelsOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-full w-[88vw] max-w-sm space-y-4 overflow-y-auto border-r border-[var(--line)] bg-[#0d0e10] px-4 pb-8 pt-4 animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <span className="label">Tu partida</span>
              <button
                type="button"
                onClick={() => setPanelsOpen(false)}
                aria-label="Cerrar"
                className="grid h-9 w-9 place-items-center rounded-[4px] text-stone-400 hover:text-stone-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <PartyPanel
              character={bundle.character}
              companions={bundle.companions}
              canLevelUp={bundle.character.xp >= xpForNextLevel(bundle.character.level)}
              onOpenSheet={() => {
                setPanelsOpen(false);
                setCharacterModalOpen(true);
              }}
              onLevelUp={() => {
                setPanelsOpen(false);
                setLevelUpOpen(true);
              }}
            />
            <PlacePanel
              place={bundle.campaign.currentLocation}
              time={bundle.campaign.inWorldTime}
              region={bundle.locations.find((l) => l.name === bundle.campaign.currentLocation)?.region}
              scene={bundle.campaign.scene}
            />
            <QuestPanel
              quests={bundle.quests}
              onOpenJournal={() => {
                setPanelsOpen(false);
                openCompendium("all");
              }}
            />
          </div>
        </div>
      )}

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
