"use client";

import { stripEmoji } from "./GamePanels";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getSettlementModifiers } from "@/lib/simulation";
import {
  buildLoreMatcher,
  EntityMatch,
  LoreIndex,
  LoreMatcher,
  segmentLoreText,
} from "@/lib/loreMatcher";

export type { LoreIndex } from "@/lib/loreMatcher";

const KIND_STYLES: Record<EntityMatch["kind"], { text: string; mark: string; border: string }> = {
  npc: {
    text: "text-amber-300 decoration-amber-400/50 hover:text-amber-200",
    mark: "bg-amber-400/15 text-amber-200 decoration-amber-300/70",
    border: "border-amber-400/45",
  },
  location: {
    text: "text-sky-300 decoration-sky-400/50 hover:text-sky-200",
    mark: "bg-sky-400/15 text-sky-200 decoration-sky-300/70",
    border: "border-sky-400/45",
  },
  item: {
    text: "text-purple-300 decoration-purple-400/50 hover:text-purple-200",
    mark: "bg-purple-400/15 text-purple-200 decoration-purple-300/70",
    border: "border-purple-400/45",
  },
  spell: {
    text: "text-fuchsia-300 decoration-fuchsia-400/50 hover:text-fuchsia-200",
    mark: "bg-fuchsia-400/15 text-fuchsia-200 decoration-fuchsia-300/70",
    border: "border-fuchsia-400/45",
  },
  quest: {
    text: "text-emerald-300 decoration-emerald-400/50 hover:text-emerald-200",
    mark: "bg-emerald-400/15 text-emerald-200 decoration-emerald-300/70",
    border: "border-emerald-400/45",
  },
};

const TOOLTIP_WIDTH = 288;
const VIEWPORT_MARGIN = 10;
const ANCHOR_GAP = 8;

/**
 * Hover card rendered in a portal with fixed positioning, so scrolling containers
 * (overflow-hidden/auto) can never clip it. It opens above the word when there is room,
 * otherwise below, and is clamped horizontally inside the viewport.
 */
function FloatingLoreCard({
  anchor,
  entity,
  onPointerEnter,
  onPointerLeave,
}: {
  anchor: DOMRect;
  entity: EntityMatch;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; placement: "top" | "bottom" } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const h = el.offsetHeight;
    const w = Math.min(TOOLTIP_WIDTH, vw - VIEWPORT_MARGIN * 2);
    const spaceAbove = anchor.top - VIEWPORT_MARGIN;
    const spaceBelow = vh - anchor.bottom - VIEWPORT_MARGIN;
    const placement: "top" | "bottom" =
      spaceAbove >= h + ANCHOR_GAP || spaceAbove > spaceBelow ? "top" : "bottom";
    let top = placement === "top" ? anchor.top - h - ANCHOR_GAP : anchor.bottom + ANCHOR_GAP;
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - h - VIEWPORT_MARGIN));
    let left = anchor.left + anchor.width / 2 - w / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - w - VIEWPORT_MARGIN));
    setPos({ top, left, placement });
  }, [anchor]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      style={{
        position: "fixed",
        top: pos?.top ?? -9999,
        left: pos?.left ?? -9999,
        width: Math.min(TOOLTIP_WIDTH, typeof window === "undefined" ? TOOLTIP_WIDTH : window.innerWidth - VIEWPORT_MARGIN * 2),
        maxHeight: `calc(100vh - ${VIEWPORT_MARGIN * 2}px)`,
      }}
      className={`lore-card z-[200] overflow-y-auto rounded-xl border bg-[#120f1a]/98 p-3 text-left font-sans text-xs leading-snug text-stone-200 shadow-[0_14px_38px_rgba(0,0,0,0.9)] backdrop-blur-md ${KIND_STYLES[entity.kind].border} ${
        pos ? (pos.placement === "top" ? "lore-card-top" : "lore-card-bottom") : "opacity-0"
      }`}
    >
      <LoreCardContent entity={entity} />
    </div>,
    document.body
  );
}

/** Shared hover/focus state: small delays avoid flicker when moving between word and card. */
function useLoreHover() {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const closeTimer = useRef<number | null>(null);
  const openTimer = useRef<number | null>(null);

  const clearTimers = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (openTimer.current) window.clearTimeout(openTimer.current);
    closeTimer.current = null;
    openTimer.current = null;
  };

  const open = useCallback((el: HTMLElement, immediate = false) => {
    clearTimers();
    const show = () => setAnchor(el.getBoundingClientRect());
    if (immediate) show();
    else openTimer.current = window.setTimeout(show, 90);
  }, []);

  const scheduleClose = useCallback(() => {
    clearTimers();
    closeTimer.current = window.setTimeout(() => setAnchor(null), 120);
  }, []);

  const keepOpen = useCallback(() => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);

  // A fixed card would drift away from its word on scroll/resize: close it instead.
  useEffect(() => {
    if (!anchor) return;
    const close = () => setAnchor(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);

  useEffect(() => clearTimers, []);

  return { anchor, open, scheduleClose, keepOpen, close: () => setAnchor(null) };
}

function EntityInlineLink({
  matchedText,
  entity,
  variant = "inline",
}: {
  matchedText: string;
  entity: EntityMatch;
  variant?: "inline" | "chip";
}) {
  const hover = useLoreHover();
  const style = KIND_STYLES[entity.kind];

  return (
    <>
      <span
        tabIndex={0}
        onPointerEnter={(e) => hover.open(e.currentTarget)}
        onPointerLeave={hover.scheduleClose}
        onFocus={(e) => hover.open(e.currentTarget, true)}
        onBlur={hover.close}
        className={
          variant === "chip"
            ? `shrink-0 cursor-help whitespace-nowrap rounded-md border bg-black/40 px-2 py-0.5 text-[11px] font-semibold transition focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-300/60 ${style.border} ${style.text}`
            : `cursor-help rounded-sm underline decoration-dotted underline-offset-4 transition focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-300/60 ${style.text}`
        }
      >
        {matchedText}
      </span>
      {hover.anchor && (
        <FloatingLoreCard
          anchor={hover.anchor}
          entity={entity}
          onPointerEnter={hover.keepOpen}
          onPointerLeave={hover.scheduleClose}
        />
      )}
    </>
  );
}

function LoreCardContent({ entity }: { entity: EntityMatch }) {
  return (
    <>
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
    </>
  );
}

function useMatcher(lore?: LoreIndex): LoreMatcher {
  return useMemo(() => buildLoreMatcher(lore), [lore]);
}

export function RichChronicleText({
  text,
  lore,
}: {
  text: string;
  lore?: LoreIndex;
}) {
  const matcher = useMatcher(lore);

  const renderWithEntities = (plain: string, keyPrefix: string): React.ReactNode =>
    segmentLoreText(plain, matcher).map((seg, idx) =>
      seg.entity ? (
        <EntityInlineLink key={`${keyPrefix}-e-${idx}`} matchedText={seg.text} entity={seg.entity} />
      ) : (
        <React.Fragment key={`${keyPrefix}-t-${idx}`}>{seg.text}</React.Fragment>
      )
    );

  const renderInline = (line: string, pIdx: number | string) =>
    line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((tok, tIdx) => {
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
      return <React.Fragment key={tIdx}>{renderWithEntities(tok, `p${pIdx}-n${tIdx}`)}</React.Fragment>;
    });

  const LIST_ITEM = /^\s*(?:[-•*]|\d+[.)])\s+/;
  const paragraphs = stripEmoji(text).split(/\n\n+/);
  return (
    <>
      {paragraphs.map((p, pIdx) => {
        // A paragraph with list lines ("- 4 marineros", "1. Balthazar") keeps them as a list.
        const lines = p.split(/\n/).filter((l) => l.trim());
        if (lines.length > 1 && lines.some((l) => LIST_ITEM.test(l))) {
          const lead = lines.filter((l) => !LIST_ITEM.test(l));
          const items = lines.filter((l) => LIST_ITEM.test(l));
          return (
            <div key={pIdx} className={pIdx > 0 ? "mt-3" : ""}>
              {lead.map((l, i) => (
                <p key={`l${i}`}>{renderInline(l, `${pIdx}l${i}`)}</p>
              ))}
              <ul className="mt-1 space-y-0.5">
                {items.map((l, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-stone-500">·</span>
                    <span>{renderInline(l.replace(LIST_ITEM, ""), `${pIdx}i${i}`)}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        }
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

/**
 * Text area with live highlighting of compendium terms while typing. A mirror layer behind a
 * transparent-text textarea draws the same text with coloured marks (only colours/underlines, never
 * anything that changes glyph widths, so the caret always lines up). Detected terms are listed as
 * hoverable chips under the box.
 */
export const LoreHighlightTextarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
    value: string;
    lore?: LoreIndex;
    /** Classes shared by the textarea and its mirror: padding, font size, line height, radius. */
    boxClassName: string;
    wrapperClassName?: string;
  }
>(function LoreHighlightTextarea({ value, lore, boxClassName, wrapperClassName = "", className = "", onScroll, ...rest }, ref) {
  const matcher = useMatcher(lore);
  const segments = useMemo(() => segmentLoreText(value, matcher), [value, matcher]);
  const mirrorRef = useRef<HTMLDivElement | null>(null);

  const mentions = useMemo(() => {
    const seen = new Set<unknown>();
    const out: Array<{ text: string; entity: EntityMatch }> = [];
    for (const s of segments) {
      if (s.entity && !seen.has(s.entity.data)) {
        seen.add(s.entity.data);
        out.push({ text: s.entity.name, entity: s.entity });
      }
    }
    return out;
  }, [segments]);

  return (
    <div className={`relative ${wrapperClassName}`}>
      <div
        ref={mirrorRef}
        aria-hidden
        className={`pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words border border-transparent text-amber-50 ${boxClassName}`}
      >
        {segments.map((s, i) =>
          s.entity ? (
            <mark
              key={i}
              className={`rounded-[3px] underline decoration-dotted decoration-1 underline-offset-[3px] ${KIND_STYLES[s.entity.kind].mark}`}
            >
              {s.text}
            </mark>
          ) : (
            <React.Fragment key={i}>{s.text}</React.Fragment>
          )
        )}
        {/* Keeps a trailing newline's height in sync with the textarea */}
        {"​"}
      </div>
      <textarea
        ref={ref}
        value={value}
        spellCheck={false}
        onScroll={(e) => {
          if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
          onScroll?.(e);
        }}
        className={`relative block w-full bg-transparent text-transparent caret-amber-100 selection:bg-amber-400/30 selection:text-amber-50 ${boxClassName} ${className}`}
        {...rest}
      />
      {mentions.length > 0 && (
        <div className="absolute bottom-full left-0 mb-2 flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-amber-500/15 bg-black/70 px-2 py-1 text-[10px] text-stone-400 backdrop-blur-md animate-fade-in">
          <span className="shrink-0 uppercase tracking-wider">Compendio:</span>
          {mentions.map((m) => (
            <EntityInlineLink key={m.text} matchedText={m.text} entity={m.entity} variant="chip" />
          ))}
        </div>
      )}
    </div>
  );
});
