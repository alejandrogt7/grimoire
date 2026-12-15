"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ClipboardCopy, ClipboardPaste, Expand, ImagePlus, Loader2, Trash2, Wand2, X } from "lucide-react";

/**
 * 3:4 portraits for the chronicle (like a group chat's avatars) and for the sheets.
 * An empty frame shows the initial; hovering offers to upload one. A picture can be uploaded,
 * pasted (Ctrl+V), dragged onto the frame, painted by the AI, or painted in the Gemini app with a copied prompt.
 */

export type PortraitTarget = { kind: "hero" | "npc" | "companion" | "dm"; id?: string };

/** A hooded storyteller, for the DM until there is a picture. */
function HoodedFigure() {
  return (
    <svg viewBox="0 0 60 80" className="h-full w-full" aria-hidden>
      <defs>
        <radialGradient id="hood-glow" cx="50%" cy="78%" r="60%">
          <stop offset="0%" stopColor="#a07a45" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#0d0e10" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="60" height="80" fill="#121316" />
      <rect width="60" height="80" fill="url(#hood-glow)" />
      <path d="M30 12c-11 0-18 10-18 22 0 6 1 11 3 15l-7 31h44l-7-31c2-4 3-9 3-15 0-12-7-22-18-22z" fill="#3b3326" stroke="#8a6f45" strokeWidth="1" />
      <path d="M30 14c-8 4-12 12-12 21M30 14c8 4 12 12 12 21" fill="none" stroke="#5a4a33" strokeWidth="0.8" />
      <path d="M30 22c-6.5 0-10.5 6.5-10.5 14 0 6 3 10.5 10.5 10.5S40.5 42 40.5 36c0-7.5-4-14-10.5-14z" fill="#07080a" />
      <circle cx="26.3" cy="36.5" r="1.1" fill="#f0cf8a" />
      <circle cx="33.7" cy="36.5" r="1.1" fill="#f0cf8a" />
    </svg>
  );
}

export function PortraitFrame({
  src,
  name,
  width = 44,
  tone = "default",
  dm = false,
  className = "",
}: {
  src?: string | null;
  name: string;
  width?: number;
  tone?: "default" | "hero" | "ally";
  dm?: boolean;
  className?: string;
}) {
  const height = Math.round((width * 4) / 3);
  const border = tone === "hero" ? "#8a6f45" : tone === "ally" ? "#3f5634" : "#3a3326";
  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-[3px] ${className}`}
      style={{ width, height, border: `1px solid ${border}`, background: "radial-gradient(circle at 40% 30%,#2c261c,#111214 75%)" }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover object-top" draggable={false} />
      ) : dm ? (
        <HoodedFigure />
      ) : (
        <div
          className="grid h-full w-full place-items-center font-display text-[#d9bf8f]"
          style={{ fontSize: Math.round(width * 0.46) }}
          aria-hidden
        >
          {name.trim().charAt(0).toUpperCase() || "?"}
        </div>
      )}
    </div>
  );
}

/** Upload / paste / paint actions for one person's portrait. */
export function usePortraitActions(opts: {
  campaignId: string;
  target: PortraitTarget;
  onChange: (url: string | undefined) => void;
}) {
  const { campaignId, target, onChange } = opts;
  const [working, setWorking] = useState<null | "upload" | "paint">(null);
  const [error, setError] = useState<string | null>(null);

  const patch = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/campaigns/${campaignId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, portraitTarget: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "No se ha podido guardar el retrato.");
      return data as { dmPortraitUrl?: string | null };
    },
    [campaignId, target]
  );

  const uploadFile = useCallback(
    async (file: File): Promise<boolean> => {
      if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) {
        setError("Usa una imagen .png, .jpg o .webp.");
        return false;
      }
      setWorking("upload");
      setError(null);
      try {
        const ext = file.type === "image/png" ? ".png" : file.type === "image/webp" ? ".webp" : ".jpg";
        const form = new FormData();
        // Pasted images arrive without a file name.
        form.append("file", file.name && /\.\w+$/.test(file.name) ? file : new File([file], `retrato${ext}`, { type: file.type }));
        const res = await fetch("/api/assets/upload", { method: "POST", body: form });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.url || data.kind !== "image") throw new Error(data.error || "No se ha podido subir la imagen.");
        await patch({ action: "set_portrait", portraitUrl: data.url });
        onChange(data.url);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se ha podido subir la imagen.");
        return false;
      } finally {
        setWorking(null);
      }
    },
    [patch, onChange]
  );

  const paint = useCallback(
    async (wish = ""): Promise<boolean> => {
      setWorking("paint");
      setError(null);
      try {
        const res = await fetch(`/api/campaigns/${campaignId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "generate_portrait", portraitPrompt: wish, portraitTarget: target }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) throw new Error(data.error || "No se ha podido pintar el retrato.");
        const url =
          target.kind === "dm"
            ? data.dmPortraitUrl
            : target.kind === "hero"
              ? data.bundle?.character?.tokenImageUrl
              : target.kind === "companion"
                ? data.bundle?.companions?.find((c: { id: string }) => c.id === target.id)?.tokenImageUrl
                : data.bundle?.npcs?.find((n: { id: string }) => n.id === target.id)?.statblock?.tokenImageUrl;
        onChange(url || undefined);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se ha podido pintar el retrato.");
        return false;
      } finally {
        setWorking(null);
      }
    },
    [campaignId, target, onChange]
  );

  const remove = useCallback(async (): Promise<boolean> => {
    setWorking("upload");
    setError(null);
    try {
      await patch({ action: "set_portrait", portraitUrl: null });
      onChange(undefined);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se ha podido quitar el retrato.");
      return false;
    } finally {
      setWorking(null);
    }
  }, [patch, onChange]);

  const pasteFromClipboard = useCallback(async (): Promise<boolean> => {
    setError(null);
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => /^image\/(png|jpe?g|webp)$/.test(t));
        if (type) {
          const blob = await item.getType(type);
          return await uploadFile(new File([blob], "", { type }));
        }
      }
      setError("No hay ninguna imagen copiada. En Gemini: clic derecho en la imagen → Copiar imagen.");
    } catch {
      setError("El navegador no deja leer el portapapeles: pulsa Ctrl+V con este menú abierto.");
    }
    return false;
  }, [uploadFile]);

  return { working, error, setError, uploadFile, paint, remove, pasteFromClipboard };
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

/** How long the pointer rests on a portrait before it is shown large. */
const PREVIEW_DELAY_MS = 900;

/**
 * A portrait shown large: beside the small one while the pointer rests on it, or centred over a dark backdrop
 * when asked for from the menu ("Ver en grande", the way to see it on a phone).
 */
export function PortraitPreview({
  src,
  name,
  anchor,
  onClose,
}: {
  src: string;
  name: string;
  /** The small portrait's box when hovering; null for the centred view. */
  anchor: DOMRect | null;
  onClose?: () => void;
}) {
  useEffect(() => {
    if (anchor || !onClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anchor, onClose]);

  if (typeof document === "undefined") return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (!anchor) {
    const width = Math.min(480, vw - 32, Math.round(((vh - 96) * 3) / 4));
    return createPortal(
      <div className="fixed inset-0 z-[60] grid place-items-center bg-black/80 p-4 backdrop-blur-sm animate-fade-in" onClick={onClose}>
        <figure className="relative" style={{ width }} onClick={(e) => e.stopPropagation()}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={`Retrato de ${name}`} className="w-full rounded-[4px] border border-[var(--gold-dim)] shadow-2xl" style={{ aspectRatio: "3 / 4", objectFit: "cover", objectPosition: "top" }} />
          <figcaption className="mt-2 text-center font-display text-[18px] text-[#ead3a6]">{name}</figcaption>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute -right-2 -top-2 grid h-9 w-9 place-items-center rounded-full border border-[var(--line-2)] bg-[#121316] text-stone-300 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </figure>
      </div>,
      document.body
    );
  }

  const width = Math.min(320, vw - 24);
  const height = Math.round((width * 4) / 3) + 34;
  const gap = 14;
  const fitsRight = anchor.right + gap + width <= vw - 12;
  const left = fitsRight ? anchor.right + gap : Math.max(12, anchor.left - gap - width);
  const top = Math.min(Math.max(12, anchor.top + anchor.height / 2 - height / 2), Math.max(12, vh - height - 12));
  return createPortal(
    <figure className="pointer-events-none fixed z-[60] animate-fade-in" style={{ left, top, width }} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="w-full rounded-[4px] border border-[var(--gold-dim)] shadow-[0_18px_50px_rgba(0,0,0,.7)]" style={{ aspectRatio: "3 / 4", objectFit: "cover", objectPosition: "top" }} />
      <figcaption className="mt-1.5 text-center font-display text-[16px] text-[#ead3a6] [text-shadow:0_1px_6px_#000]">{name}</figcaption>
    </figure>,
    document.body
  );
}

/** The menu of ways to give someone a portrait. Ctrl+V while it is open pastes a copied image. */
export function PortraitMenu({
  actions,
  hasPortrait,
  geminiPrompt,
  onClose,
  onView,
  align = "left",
}: {
  actions: ReturnType<typeof usePortraitActions>;
  hasPortrait: boolean;
  geminiPrompt: string;
  onClose?: () => void;
  /** Shows the portrait large (there is no hover on a phone). */
  onView?: () => void;
  align?: "left" | "right";
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [wishOpen, setWishOpen] = useState(false);
  const [wish, setWish] = useState("");
  const { working, error, uploadFile, paint, remove, pasteFromClipboard } = actions;

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
      if (file) {
        e.preventDefault();
        void uploadFile(file).then((ok) => ok && onClose?.());
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadFile, onClose]);

  const item =
    "flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12.5px] text-stone-300 hover:bg-white/[0.05] hover:text-stone-100 disabled:opacity-40 cursor-pointer";

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`panel absolute top-0 z-40 w-64 overflow-hidden rounded-[4px] py-1 text-left shadow-2xl ${align === "right" ? "right-full mr-2" : "left-full ml-2"}`}
      role="menu"
    >
      {hasPortrait && onView && (
        <button type="button" className={item} onClick={onView}>
          <Expand className="h-3.5 w-3.5 text-stone-500" /> Ver en grande
        </button>
      )}
      <button type="button" className={item} disabled={Boolean(working)} onClick={() => fileRef.current?.click()}>
        <ImagePlus className="h-3.5 w-3.5 text-stone-500" /> Subir imagen
      </button>
      <button type="button" className={item} disabled={Boolean(working)} onClick={() => void pasteFromClipboard().then((ok) => ok && onClose?.())}>
        <ClipboardPaste className="h-3.5 w-3.5 text-stone-500" /> Pegar imagen copiada <span className="ml-auto text-[10.5px] text-stone-600">Ctrl+V</span>
      </button>
      <button
        type="button"
        className={item}
        onClick={async () => {
          if (await copyText(geminiPrompt)) {
            setCopied(true);
            window.open("https://gemini.google.com/app", "_blank", "noopener");
            setTimeout(() => setCopied(false), 2500);
          }
        }}
        title="Copia una descripción detallada para pegarla en la app de Gemini; luego copia la imagen y pégala aquí"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-[var(--gold-2)]" /> : <ClipboardCopy className="h-3.5 w-3.5 text-stone-500" />}
        {copied ? "Copiado: pégalo en Gemini" : "Pintar en Gemini (copia el prompt)"}
      </button>
      {wishOpen ? (
        <div className="px-3 py-2">
          <input
            autoFocus
            value={wish}
            onChange={(e) => setWish(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void paint(wish.trim()).then((ok) => ok && onClose?.());
              if (e.key === "Escape") setWishOpen(false);
            }}
            maxLength={300}
            disabled={Boolean(working)}
            placeholder="¿Algún detalle? (opcional) y Enter"
            className="w-full rounded-[3px] border border-[var(--line-2)] bg-[rgba(10,11,13,.6)] px-2 py-1 text-[12px] text-stone-200 placeholder:text-stone-600 focus:border-[var(--gold-dim)] focus:outline-none"
          />
        </div>
      ) : (
        <button type="button" className={item} disabled={Boolean(working)} onClick={() => setWishOpen(true)} title="La IA lo pinta a partir de su ficha">
          <Wand2 className="h-3.5 w-3.5 text-stone-500" /> Pintar con IA
        </button>
      )}
      {hasPortrait && (
        <button type="button" className={item} disabled={Boolean(working)} onClick={() => void remove().then((ok) => ok && onClose?.())}>
          <Trash2 className="h-3.5 w-3.5 text-stone-500" /> Quitar retrato
        </button>
      )}
      {working && (
        <div className="flex items-center gap-2 px-3 py-2 text-[12px] text-stone-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> {working === "paint" ? "Pintando…" : "Guardando…"}
        </div>
      )}
      {error && <p className="px-3 py-2 text-[11.5px] leading-snug text-rose-300">{error}</p>}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void uploadFile(file).then((ok) => ok && onClose?.());
        }}
      />
    </div>
  );
}

/**
 * A portrait in the chronicle: hover says "Subir retrato" (or "Cambiar"), a click opens the menu,
 * and an image dropped on it becomes the portrait.
 */
export function PortraitSlot({
  campaignId,
  target,
  src,
  name,
  width,
  tone,
  dm,
  geminiPrompt,
  onChange,
  menuAlign = "left",
}: {
  campaignId: string;
  target: PortraitTarget;
  src?: string | null;
  name: string;
  width?: number;
  tone?: "default" | "hero" | "ally";
  dm?: boolean;
  geminiPrompt: string;
  onChange: (url: string | undefined) => void;
  menuAlign?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const actions = usePortraitActions({ campaignId, target, onChange });
  const close = useCallback(() => setOpen(false), []);
  // Resting the pointer on a portrait for a moment shows it large; just passing over it does not.
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hoverTimer = useRef<number | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<DOMRect | null>(null);
  const [viewing, setViewing] = useState(false);
  const stopHover = useCallback(() => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = null;
    setHoverAnchor(null);
  }, []);
  useEffect(() => stopHover, [stopHover]);
  // Scrolling the chronicle moves the small portrait away: the large one goes too.
  useEffect(() => {
    if (!hoverAnchor) return;
    window.addEventListener("scroll", stopHover, true);
    return () => window.removeEventListener("scroll", stopHover, true);
  }, [hoverAnchor, stopHover]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          stopHover();
          setOpen((v) => !v);
        }}
        onMouseEnter={() => {
          if (!src || open) return;
          hoverTimer.current = window.setTimeout(() => {
            if (buttonRef.current) setHoverAnchor(buttonRef.current.getBoundingClientRect());
          }, PREVIEW_DELAY_MS);
        }}
        onMouseLeave={stopHover}
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((i) => i.type.startsWith("image/"))) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
          if (file) void actions.uploadFile(file);
        }}
        aria-label={src ? `Retrato de ${name}: clic para cambiarlo` : `Subir retrato de ${name}`}
        className={`group/portrait relative block cursor-pointer rounded-[3px] ${dragOver ? "ring-2 ring-[var(--gold)]" : ""}`}
      >
        <PortraitFrame src={src} name={name} width={width} tone={tone} dm={dm} />
        {src ? (
          // With a picture the hint sits at the bottom, so the face stays visible.
          <span className="pointer-events-none absolute inset-x-0 bottom-0 rounded-b-[3px] bg-black/70 py-0.5 text-center text-[9.5px] font-medium text-stone-100 opacity-0 transition group-hover/portrait:opacity-100">
            Cambiar
          </span>
        ) : (
          <span className="pointer-events-none absolute inset-0 grid place-items-center rounded-[3px] bg-black/65 px-1 text-center text-[10px] font-medium leading-tight text-stone-100 opacity-0 transition group-hover/portrait:opacity-100">
            Subir retrato
          </span>
        )}
        {actions.working && (
          <span className="absolute inset-0 grid place-items-center rounded-[3px] bg-black/60">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--gold-2)]" />
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={close} aria-hidden />
          <PortraitMenu
            actions={actions}
            hasPortrait={Boolean(src)}
            geminiPrompt={geminiPrompt}
            onClose={close}
            onView={() => {
              setOpen(false);
              setViewing(true);
            }}
            align={menuAlign}
          />
        </>
      )}
      {src && hoverAnchor && !open && <PortraitPreview src={src} name={name} anchor={hoverAnchor} />}
      {src && viewing && <PortraitPreview src={src} name={name} anchor={null} onClose={() => setViewing(false)} />}
    </div>
  );
}
