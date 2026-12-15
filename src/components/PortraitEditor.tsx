"use client";

import React from "react";
import { geminiAppPrompt, heroSubject } from "@/lib/portraitPrompt";
import { Character } from "@/types/game";
import { PortraitSlot } from "./Portrait";

/**
 * The hero's portrait on the character sheet: click it to upload, paste, paint with the AI or copy a prompt for
 * the Gemini app; or drop an image on it. The same picture is the hero's face in the chronicle and token in combat.
 */
export function PortraitEditor({
  campaignId,
  character,
  setting,
  onChange,
  children,
}: {
  campaignId: string;
  character: Character;
  setting: string;
  onChange: (url: string | undefined) => void;
  /** Shown beside the picture (the name and class line). */
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-4">
      <PortraitSlot
        campaignId={campaignId}
        target={{ kind: "hero" }}
        src={character.tokenImageUrl}
        name={character.name}
        width={96}
        tone="hero"
        geminiPrompt={geminiAppPrompt(heroSubject(character), setting)}
        onChange={onChange}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        {children}
        <p className="mt-1 text-[11.5px] text-stone-600">
          Haz clic en el retrato para subir, pegar o pintar uno, o arrastra una imagen encima.
        </p>
      </div>
    </div>
  );
}
