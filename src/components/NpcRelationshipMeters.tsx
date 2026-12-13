"use client";

import React from "react";
import { Crown, Heart, Shield, Skull } from "lucide-react";
import { NpcRecord } from "@/types/game";

interface NpcRelationshipMetersProps {
  npc: NpcRecord;
  compact?: boolean;
}

function getAffectionLabel(val: number): string {
  if (val >= 80) return "Devoción / Enamorado";
  if (val >= 60) return "Atracción profunda";
  if (val >= 40) return "Cariño sincero";
  if (val >= 15) return "Simpatía";
  return "Sin afecto (Desconocido)";
}

function getLoyaltyLabel(val: number): string {
  if (val >= 75) return "Lealtad incondicional";
  if (val >= 40) return "Aliado de confianza";
  if (val >= 15) return "Te tiene aprecio";
  if (val > -15) return "Desconocido / Neutral";
  if (val > -55) return "Desconfiado / Hostil";
  return "Enemigo jurado";
}

function getRespectLabel(val: number): string {
  if (val >= 75) return "Leyenda admirable";
  if (val >= 40) return "Te respeta mucho";
  if (val >= 15) return "Te reconoce";
  if (val > -15) return "Sin opinión todavía";
  if (val > -55) return "Te subestima";
  return "Te desprecia";
}

function getFearLabel(val: number): string {
  if (val >= 75) return "Sometido por terror";
  if (val >= 50) return "Aterrado";
  if (val >= 25) return "Intimidado";
  if (val >= 10) return "Inquieto";
  return "Sin temor";
}

function summarizeOpinion(npc: NpcRecord): string {
  const aff = npc.affection ?? 0;
  if (npc.status === "dead") return "Fallecido. Su historia contigo ya forma parte del pasado.";
  if (npc.trust <= -50) {
    return "Te considera un enemigo: intentará sabotearte, delatarte o atacarte si ve oportunidad.";
  }
  if (npc.trust < -15) {
    return "Desconfía abiertamente de ti: no te hará favores y vigila cada movimiento que haces.";
  }
  if (aff >= 65 && npc.trust >= 30) {
    return "Siente un profundo amor y confianza hacia ti: arriesgará su vida por protegerte.";
  }
  if (npc.fear >= 60) {
    return "Te teme profundamente: obedecerá tus amenazas, aunque podría traicionarte si te ve débil.";
  }
  if (npc.trust >= 35 || npc.respect >= 40) {
    return "Te tiene en alta estima: te ofrecerá mejor trato, información valiosa y respaldo.";
  }
  if (aff >= 20) {
    return "Le caes especialmente bien y muestra cercanía contigo.";
  }
  return "Apenas te conoce. Cómo lo trates, tus actos y tus palabras irán moldeando lo que siente hacia ti.";
}

function positiveScaleToFive(val: number): number {
  if (val <= 0) return 0;
  return Math.min(5, Math.ceil((val / 100) * 5));
}

function IconTrack({
  filledCount,
  total = 5,
  activeClass,
  inactiveClass,
  renderIcon,
}: {
  filledCount: number;
  total?: number;
  activeClass: string;
  inactiveClass: string;
  renderIcon: (filled: boolean, idx: number) => React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1">
      {Array.from({ length: total }, (_, idx) => {
        const filled = idx < filledCount;
        return (
          <span key={idx} className={filled ? activeClass : inactiveClass}>
            {renderIcon(filled, idx)}
          </span>
        );
      })}
    </div>
  );
}

export function NpcRelationshipMeters({
  npc,
  compact = false,
}: NpcRelationshipMetersProps) {
  const affection = Math.max(0, Math.min(100, npc.affection ?? 0));
  const trust = Math.max(-100, Math.min(100, npc.trust ?? 0));
  const respect = Math.max(-100, Math.min(100, npc.respect ?? 0));
  const fear = Math.max(0, Math.min(100, npc.fear ?? 0));

  // Strangers (0) ALWAYS start at 0/5 empty icons — NEVER 3/5!
  const hearts = positiveScaleToFive(affection);
  const shields = positiveScaleToFive(trust);
  const crowns = positiveScaleToFive(respect);
  const skulls = positiveScaleToFive(fear);

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2.5 text-[10px]">
        <span className="inline-flex items-center gap-0.5 text-rose-400" title={`Amor/Afecto hacia ti: ${affection}/100`}>
          <Heart className={`h-3 w-3 ${hearts > 0 ? "fill-rose-500/70" : ""}`} /> {hearts}/5
        </span>
        <span
          className={`inline-flex items-center gap-0.5 ${trust < 0 ? "text-rose-400" : "text-emerald-400"}`}
          title={`Lealtad hacia ti: ${trust}`}
        >
          <Shield className={`h-3 w-3 ${shields > 0 ? "fill-emerald-500/40" : ""}`} />{" "}
          {trust < 0 ? `${trust}` : `${shields}/5`}
        </span>
        <span
          className={`inline-flex items-center gap-0.5 ${respect < 0 ? "text-rose-400" : "text-amber-300"}`}
          title={`Respeto hacia ti: ${respect}`}
        >
          <Crown className={`h-3 w-3 ${crowns > 0 ? "fill-amber-400/40" : ""}`} />{" "}
          {respect < 0 ? `${respect}` : `${crowns}/5`}
        </span>
        <span className="inline-flex items-center gap-0.5 text-purple-400" title={`Miedo hacia ti: ${fear}/100`}>
          <Skull className="h-3 w-3" /> {skulls}/5
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-amber-500/25 bg-black/35 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
          Cómo te ve a ti (relación viva)
        </span>
        <span className="text-[10px] text-stone-400">
          Evoluciona con tus actos
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {/* Amor / Afecto (Corazoncitos) */}
        <div
          title="Cuánto cariño, aprecio o amor siente hacia ti (0 = no te conoce o le eres indiferente)."
          className="rounded-xl border border-rose-500/20 bg-rose-950/15 px-3 py-2"
        >
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-rose-200">Amor / Aprecio</span>
            <span className="font-mono text-[10px] text-rose-300">{affection}/100</span>
          </div>
          <IconTrack
            filledCount={hearts}
            activeClass="text-rose-400"
            inactiveClass="text-stone-700"
            renderIcon={(filled) => (
              <Heart className={`h-4 w-4 ${filled ? "fill-rose-500 text-rose-400" : ""}`} />
            )}
          />
          <div className="mt-1 text-[10px] text-stone-400">{getAffectionLabel(affection)}</div>
        </div>

        {/* Lealtad / Confianza (Escudos) */}
        <div
          title="Cuánta lealtad y confianza deposita en ti (0 = desconocido; negativo = hostilidad/rencor)."
          className={`rounded-xl border px-3 py-2 ${
            trust < 0
              ? "border-rose-500/35 bg-rose-950/25"
              : "border-emerald-500/20 bg-emerald-950/15"
          }`}
        >
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className={`font-semibold ${trust < 0 ? "text-rose-200" : "text-emerald-200"}`}>
              {trust < 0 ? "Rencor / Hostilidad" : "Lealtad / Confianza"}
            </span>
            <span className={`font-mono text-[10px] ${trust < 0 ? "text-rose-300" : "text-emerald-300"}`}>
              {trust > 0 ? `+${trust}` : trust}
            </span>
          </div>
          {trust < 0 ? (
            <div className="h-4 flex items-center">
              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-900">
                <div
                  className="h-full bg-rose-500"
                  style={{ width: `${Math.min(100, Math.abs(trust))}%` }}
                />
              </div>
            </div>
          ) : (
            <IconTrack
              filledCount={shields}
              activeClass="text-emerald-400"
              inactiveClass="text-stone-700"
              renderIcon={(filled) => (
                <Shield
                  className={`h-4 w-4 ${filled ? "fill-emerald-500/60 text-emerald-300" : ""}`}
                />
              )}
            />
          )}
          <div className="mt-1 text-[10px] text-stone-400">{getLoyaltyLabel(trust)}</div>
        </div>

        {/* Respeto (Coronas) */}
        <div
          title="Cuánto te respeta o admira por tus hazañas y porte (0 = aún no te juzga)."
          className={`rounded-xl border px-3 py-2 ${
            respect < 0
              ? "border-rose-500/30 bg-rose-950/20"
              : "border-amber-500/20 bg-amber-950/15"
          }`}
        >
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className={`font-semibold ${respect < 0 ? "text-rose-200" : "text-amber-200"}`}>
              {respect < 0 ? "Desprecio" : "Respeto"}
            </span>
            <span className={`font-mono text-[10px] ${respect < 0 ? "text-rose-300" : "text-amber-300"}`}>
              {respect > 0 ? `+${respect}` : respect}
            </span>
          </div>
          {respect < 0 ? (
            <div className="h-4 flex items-center">
              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-900">
                <div
                  className="h-full bg-rose-500"
                  style={{ width: `${Math.min(100, Math.abs(respect))}%` }}
                />
              </div>
            </div>
          ) : (
            <IconTrack
              filledCount={crowns}
              activeClass="text-amber-300"
              inactiveClass="text-stone-700"
              renderIcon={(filled) => (
                <Crown
                  className={`h-4 w-4 ${filled ? "fill-amber-400/70 text-amber-200" : ""}`}
                />
              )}
            />
          )}
          <div className="mt-1 text-[10px] text-stone-400">{getRespectLabel(respect)}</div>
        </div>

        {/* Miedo (Calaveras) */}
        <div
          title="Cuánto miedo te tiene (0 = ningún temor; sube con amenazas o demostraciones de poder)."
          className="rounded-xl border border-purple-500/20 bg-purple-950/15 px-3 py-2"
        >
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-purple-200">Miedo</span>
            <span className="font-mono text-[10px] text-purple-300">{fear}/100</span>
          </div>
          <IconTrack
            filledCount={skulls}
            activeClass="text-purple-400"
            inactiveClass="text-stone-700"
            renderIcon={(filled) => (
              <Skull
                className={`h-4 w-4 ${filled ? "text-purple-300 drop-shadow-[0_0_6px_rgba(192,132,252,0.5)]" : ""}`}
              />
            )}
          />
          <div className="mt-1 text-[10px] text-stone-400">{getFearLabel(fear)}</div>
        </div>
      </div>

      {/* Explanatory World Opinion Verdict */}
      <p className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-stone-300">
        {summarizeOpinion(npc)}
      </p>
    </div>
  );
}
