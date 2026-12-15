"use client";

import React, { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Loader2, Smartphone, X } from "lucide-react";

interface MobileState {
  running: boolean;
  urls?: string[];
  pin?: string;
  viaGate?: boolean;
  error?: string;
}

/** "Jugar en el móvil": opens the PIN gate to the home network and shows the address, a QR code and the PIN. */
export function MobileAccessModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, setState] = useState<MobileState | null>(null);
  const [working, setWorking] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const call = useCallback(async (method: "GET" | "POST" | "DELETE", query = "") => {
    setWorking(method !== "GET");
    setError(null);
    try {
      const res = await fetch(`/api/mobile${query}`, { method });
      const data = (await res.json()) as MobileState;
      if (!res.ok || data.error) throw new Error(data.error || "No se ha podido.");
      setState(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se ha podido.");
    } finally {
      setWorking(false);
    }
  }, []);

  useEffect(() => {
    if (open) void call("GET");
  }, [open, call]);

  const url = state?.urls?.[0];
  useEffect(() => {
    if (!url) {
      setQr(null);
      return;
    }
    QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#15130f", light: "#ead3a6" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [url]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md animate-fade-in">
      <div onClick={(e) => e.stopPropagation()} className="liquid-glass-strong w-full max-w-md overflow-hidden rounded-[5px]">
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-5 py-4">
          <Smartphone className="h-5 w-5 text-[var(--gold-2)]" />
          <h2 className="flex-1 font-display text-[20px] text-[#ead3a6]">Jugar en el móvil</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="grid h-9 w-9 place-items-center rounded-[4px] text-stone-400 hover:text-stone-100 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5 text-[13.5px] leading-relaxed text-stone-400">
          {!state ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-stone-500" />
            </div>
          ) : state.viaGate ? (
            <p>Ya estás jugando desde otro dispositivo. El acceso se abre y se cierra desde el ordenador.</p>
          ) : state.running ? (
            <>
              <p>Conecta el móvil a la <b className="text-stone-200">misma wifi</b> que este ordenador y escanea el código, o abre la dirección en su navegador.</p>
              <div className="flex items-center gap-4">
                {qr ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qr} alt={`Código QR de ${url}`} className="h-[150px] w-[150px] shrink-0 rounded-[4px]" />
                ) : (
                  <div className="h-[150px] w-[150px] shrink-0 rounded-[4px] bg-white/5" />
                )}
                <div className="min-w-0 space-y-3">
                  <div>
                    <div className="label mb-1">Dirección</div>
                    {(state.urls || []).length ? (
                      state.urls!.map((u) => (
                        <div key={u} className="break-all font-mono text-[13px] text-stone-100">{u}</div>
                      ))
                    ) : (
                      <div className="text-rose-300">Este ordenador no está conectado a ninguna red.</div>
                    )}
                  </div>
                  <div>
                    <div className="label mb-1">PIN (se pide una vez)</div>
                    <div className="tabular font-mono text-[28px] tracking-[.25em] text-[var(--gold-2)]">{state.pin}</div>
                  </div>
                </div>
              </div>
              <p className="text-[12.5px] text-stone-500">
                Para tenerlo como una app: en el móvil, menú del navegador → <i>Añadir a pantalla de inicio</i>. Para hablar en vez de escribir, usa el micro de tu teclado.
              </p>
              <p className="text-[12.5px] text-stone-500">
                Si el móvil no carga la página, Windows puede estar bloqueándola: acepta el aviso del cortafuegos para Node.js en <i>redes privadas</i>, y comprueba que tu wifi está marcada como red privada.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" disabled={working} onClick={() => void call("DELETE")} className="rounded-[4px] border border-[var(--line-2)] px-3 py-2 text-[13px] text-stone-300 hover:text-stone-100 disabled:opacity-40 cursor-pointer">
                  Cerrar el acceso
                </button>
                <button
                  type="button"
                  disabled={working}
                  onClick={async () => {
                    await call("DELETE", "?reset=1");
                    await call("POST");
                  }}
                  title="Crea un PIN nuevo: los móviles que ya entraron tendrán que escribirlo otra vez"
                  className="rounded-[4px] border border-[var(--line-2)] px-3 py-2 text-[13px] text-stone-300 hover:text-stone-100 disabled:opacity-40 cursor-pointer"
                >
                  Cambiar PIN
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Juega desde el sofá: abre el acceso y tu móvil (o tablet) podrá entrar a Grimoire por la wifi de casa. El ordenador tiene que seguir encendido, porque la partida y la IA siguen funcionando en él.
              </p>
              <p className="text-[12.5px] text-stone-500">Nadie más de tu wifi podrá entrar sin el PIN que verás al abrirlo.</p>
              <button
                type="button"
                disabled={working}
                onClick={() => void call("POST")}
                className="brass-button inline-flex items-center gap-2 rounded-[4px] px-4 py-2.5 text-[13.5px] disabled:opacity-50 cursor-pointer"
              >
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
                Abrir el acceso
              </button>
            </>
          )}
          {error && <p className="text-[12.5px] text-rose-300">{error}</p>}
        </div>
      </div>
    </div>
  );
}
