"use client";

import React, { useMemo } from "react";
import { companionSubject, geminiAppPrompt, heroSubject, npcSubject } from "@/lib/portraitPrompt";
import { segmentNarration, Speaker } from "@/lib/speakers";
import { CampaignBundle } from "@/types/game";
import { PortraitSlot, PortraitTarget } from "./Portrait";
import { LoreIndex, RichChronicleText } from "./RichChronicleText";

/**
 * The chronicle as a group chat: your actions on the right with your portrait, the DM's narration on the left with
 * theirs, and every paragraph where someone talks as that person's message, with their portrait (3:4).
 */

const DM_PROMPT = [
  "Retrato de fantasía oscura al óleo, formato vertical 3:4.",
  "Un narrador misterioso, el Máster de una partida de Dungeons & Dragons: figura encapuchada con una capa oscura de lana gruesa, el rostro casi oculto en sombra; solo se adivinan unos ojos que brillan levemente y una barba entrecana.",
  "Sostiene un libro viejo encuadernado en cuero, o unos dados de hueso, a la luz de una vela.",
  "Plano de busto, luz cálida de vela desde abajo, el resto en penumbra. Paleta de bronces, ocres y tinta. Fondo oscuro desenfocado.",
  "Pincelada pictórica visible, realista y sobria. Una sola figura. Sin texto, sin letras, sin marco.",
].join("\n");

export interface ChatPortraits {
  campaignId: string;
  bundle: CampaignBundle;
  dmPortraitUrl?: string;
  /** A portrait changed: the hero, someone in the story or the DM. */
  onChange: (target: PortraitTarget, url: string | undefined) => void;
}

function speakerTarget(s: Speaker): PortraitTarget {
  return { kind: s.kind === "hero" ? "hero" : s.kind, id: s.id };
}

function speakerPrompt(s: Speaker, bundle: CampaignBundle): string {
  if (s.kind === "companion") {
    const c = bundle.companions.find((x) => x.id === s.id);
    const record = bundle.npcs.find((n) => n.name.toLowerCase() === c?.name.toLowerCase());
    return c ? geminiAppPrompt(companionSubject(c, record), bundle.campaign.setting) : "";
  }
  const npc = bundle.npcs.find((n) => n.id === s.id);
  return npc ? geminiAppPrompt(npcSubject(npc, { nameKnown: s.known, label: s.display }), bundle.campaign.setting) : "";
}

export function DmPortrait({ portraits, width }: { portraits: ChatPortraits; width: number }) {
  return (
    <PortraitSlot
      campaignId={portraits.campaignId}
      target={{ kind: "dm" }}
      src={portraits.dmPortraitUrl}
      name="Master"
      dm
      width={width}
      geminiPrompt={DM_PROMPT}
      onChange={(url) => portraits.onChange({ kind: "dm" }, url)}
    />
  );
}

export function HeroPortrait({ portraits, width }: { portraits: ChatPortraits; width: number }) {
  const { character, campaign } = portraits.bundle;
  return (
    <PortraitSlot
      campaignId={portraits.campaignId}
      target={{ kind: "hero" }}
      src={character.tokenImageUrl}
      name={character.name}
      tone="hero"
      width={width}
      menuAlign="right"
      geminiPrompt={geminiAppPrompt(heroSubject(character), campaign.setting)}
      onChange={(url) => portraits.onChange({ kind: "hero" }, url)}
    />
  );
}

/** Your action, on the right with your portrait. */
export function PlayerMessage({
  text,
  portraits,
  lore,
  compact,
  pending = false,
}: {
  text: string;
  portraits: ChatPortraits;
  lore?: LoreIndex;
  compact?: boolean;
  pending?: boolean;
}) {
  const width = compact ? 32 : 44;
  return (
    <div className={`flex items-start justify-end gap-3 ${pending ? "opacity-80" : ""}`}>
      <div className="min-w-0 max-w-[80%] text-right">
        <div className="label mb-1.5">{portraits.bundle.character.name}</div>
        <div className="inline-block whitespace-pre-wrap rounded-[4px] border border-[var(--line)] bg-[rgba(200,163,107,.05)] px-3.5 py-2 text-left font-prose text-[15.5px] italic leading-relaxed text-stone-300">
          <RichChronicleText text={text} lore={lore} />
        </div>
      </div>
      <HeroPortrait portraits={portraits} width={width} />
    </div>
  );
}

/** A narration: the DM's paragraphs beside the DM, and each character's lines beside them. */
export function NarrationMessage({
  text,
  speakers,
  portraits,
  lore,
  compact,
  trailing,
}: {
  text: string;
  speakers: Speaker[];
  portraits: ChatPortraits;
  lore?: LoreIndex;
  compact?: boolean;
  /** Shown after the last paragraph (the typing cursor while it streams). */
  trailing?: React.ReactNode;
}) {
  const segments = useMemo(() => segmentNarration(text, speakers), [text, speakers]);
  const width = compact ? 32 : 44;
  const prose = compact ? "text-[15px] leading-[1.7]" : "text-[17.5px] leading-[1.78]";

  return (
    <div className={compact ? "space-y-3" : "space-y-5"}>
      {segments.map((seg, i) => {
        const last = i === segments.length - 1;
        const s = seg.speaker;
        if (s?.kind === "hero") {
          // The narration has the hero talk: their own lines, on their side.
          return (
            <div key={i} className="flex items-start justify-end gap-3">
              <div className="min-w-0 max-w-[85%]">
                <div className="label mb-1 text-right">{portraits.bundle.character.name}</div>
                <div className={`rounded-[4px] border-r-2 border-[var(--gold-dim)] bg-[rgba(200,163,107,.05)] px-3.5 py-2 font-prose text-[#e4ddcf] ${prose}`}>
                  <RichChronicleText text={seg.paragraphs.join("\n\n")} lore={lore} />
                  {last && trailing}
                </div>
              </div>
              <HeroPortrait portraits={portraits} width={width} />
            </div>
          );
        }
        return (
          <div key={i} className="flex items-start gap-3">
            {s ? (
              <PortraitSlot
                campaignId={portraits.campaignId}
                target={speakerTarget(s)}
                src={s.portrait}
                name={s.display}
                tone={s.kind === "companion" ? "ally" : "default"}
                width={width}
                geminiPrompt={speakerPrompt(s, portraits.bundle)}
                onChange={(url) => portraits.onChange(speakerTarget(s), url)}
              />
            ) : (
              <DmPortrait portraits={portraits} width={width} />
            )}
            <div className="min-w-0 flex-1">
              {s && (
                <div className={`label mb-1 ${s.kind === "companion" ? "text-[#a9c296]" : ""}`}>{s.display}</div>
              )}
              <div
                className={`font-prose text-[#e4ddcf] ${prose} ${
                  s ? "rounded-[4px] border-l-2 border-[var(--gold-dim)] bg-white/[0.025] px-3.5 py-2" : ""
                }`}
              >
                <RichChronicleText text={seg.paragraphs.join("\n\n")} lore={lore} />
                {last && trailing}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
