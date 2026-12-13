"use client";

import React, { useEffect, useRef, useState } from "react";
import { BookMarked, Loader2, Search, Trash2, Upload } from "lucide-react";

interface LibraryDoc {
  id: string;
  title: string;
  kind: "rules" | "lore";
  pages: number;
  chunks: number;
}

interface Hit {
  cite: string;
  kind: "rules" | "lore";
  excerpt: string;
}

/**
 * The reference library in Settings: upload the PDFs you own (Player's Handbook, Faerûn books, the
 * free SRD). The referee reads the rules ones and the narrator the lore ones, a few passages per turn.
 */
export function LibraryManager() {
  const [docs, setDocs] = useState<LibraryDoc[]>([]);
  const [kind, setKind] = useState<"rules" | "lore">("rules");
  const [title, setTitle] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch("/api/library")
      .then((r) => r.json())
      .then((d) => setDocs(d.docs || []))
      .catch(() => {});
  }, []);

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);
      form.append("title", title.trim() || file.name.replace(/\.pdf$/i, ""));
      const res = await fetch("/api/library", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo importar el PDF.");
      setDocs(data.docs || []);
      setTitle("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo importar el PDF.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const remove = async (id: string) => {
    const res = await fetch(`/api/library?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    const data = await res.json();
    setDocs(data.docs || []);
  };

  const search = async () => {
    if (!query.trim()) return;
    const res = await fetch(`/api/library?q=${encodeURIComponent(query)}`);
    const data = await res.json();
    setHits(data.hits || []);
  };

  return (
    <div className="rounded-xl border border-amber-500/20 bg-black/25 p-4">
      <h3 className="mb-1 flex items-center gap-2 font-display text-sm font-semibold text-amber-300">
        <BookMarked className="h-4 w-4" /> Biblioteca de referencia
      </h3>
      <p className="mb-3 text-[11px] leading-relaxed text-stone-400">
        Sube los PDF que tengas (Manual del Jugador, libros de Faerûn o el SRD gratuito). En cada turno el Árbitro lee
        los fragmentos de reglas que vienen al caso y el Narrador los de historia. Solo se guarda el texto, en tu
        ordenador.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value === "lore" ? "lore" : "rules")}
          aria-label="Tipo de libro"
          className="rounded-lg border border-stone-700 bg-[#0b0a0f] px-2.5 py-1.5 text-xs text-stone-200"
        >
          <option value="rules">Reglas (para el Árbitro)</option>
          <option value="lore">Historia / lore (para el Narrador)</option>
        </select>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Título (opcional)"
          aria-label="Título del libro"
          className="min-w-[10rem] flex-1 rounded-lg border border-stone-700 bg-[#0b0a0f] px-2.5 py-1.5 text-xs text-stone-200"
        />
        <input
          ref={fileRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {uploading ? "Leyendo el PDF…" : "Subir PDF"}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}

      <ul className="mt-3 space-y-1.5">
        {docs.length === 0 && <li className="text-xs italic text-stone-500">Aún no hay libros.</li>}
        {docs.map((d) => (
          <li key={d.id} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs">
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                d.kind === "rules" ? "bg-sky-500/20 text-sky-200" : "bg-fuchsia-500/20 text-fuchsia-200"
              }`}
            >
              {d.kind === "rules" ? "Reglas" : "Lore"}
            </span>
            <span className="flex-1 truncate font-semibold text-stone-200">{d.title}</span>
            <span className="text-stone-500">
              {d.pages} págs · {d.chunks} fragmentos
            </span>
            <button
              type="button"
              onClick={() => void remove(d.id)}
              aria-label={`Quitar ${d.title}`}
              className="rounded p-1 text-stone-500 hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>

      {docs.length > 0 && (
        <div className="mt-3">
          <div className="flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void search()}
              placeholder="Prueba qué leería la IA: «presa», «Aguas Profundas»…"
              aria-label="Buscar en la biblioteca"
              className="flex-1 rounded-lg border border-stone-700 bg-[#0b0a0f] px-2.5 py-1.5 text-xs text-stone-200"
            />
            <button
              type="button"
              onClick={() => void search()}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-600 px-2.5 py-1.5 text-xs text-stone-200 hover:bg-white/10 cursor-pointer"
            >
              <Search className="h-3.5 w-3.5" /> Buscar
            </button>
          </div>
          {hits && (
            <ul className="mt-2 max-h-60 space-y-2 overflow-y-auto">
              {hits.length === 0 && <li className="text-xs italic text-stone-500">Nada coincide.</li>}
              {hits.map((h, i) => (
                <li key={i} className="rounded-lg border border-white/10 bg-black/30 p-2 text-[11px]">
                  <p className="font-semibold text-amber-200">📖 {h.cite}</p>
                  <p className="mt-0.5 text-stone-400">{h.excerpt}…</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
