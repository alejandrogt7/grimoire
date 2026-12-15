/**
 * How fast a person warms up (or cools down) to the hero, and what each stage of affection means.
 * Pure: shared by the state update, the narrator's dossier and the relationship meters.
 */

export interface AffectionStage {
  /** 0 = stranger … 7 = devoted */
  level: number;
  label: string;
  /** What the narrator lets them do at this stage, when their personality allows it. */
  openTo: string;
}

const STAGES: Array<{ min: number } & AffectionStage> = [
  { min: 95, level: 7, label: "Devoción", openTo: "entrega total; haría cualquier cosa por el héroe" },
  { min: 85, level: 6, label: "Enamoramiento", openTo: "amor declarado, intimidad plena y deseada, celos, planes de futuro" },
  { min: 72, level: 5, label: "Pasión", openTo: "deseo evidente, intimidad física si su carácter lo permite, confidencias profundas" },
  { min: 58, level: 4, label: "Atracción", openTo: "coqueteo abierto, caricias, besos, buscar estar a solas" },
  { min: 42, level: 3, label: "Cariño", openTo: "complicidad, bromas privadas, contacto amistoso, preocuparse por el héroe" },
  { min: 26, level: 2, label: "Aprecio", openTo: "conversación sincera, pequeños favores, hablar de lo que le gusta" },
  { min: 12, level: 1, label: "Simpatía", openTo: "trato amable, curiosidad, cortesía" },
  { min: 0, level: 0, label: "Indiferencia", openTo: "trato correcto y distante" },
];

export function affectionStage(value: number): AffectionStage {
  const s = STAGES.find((st) => value >= st.min) ?? STAGES[STAGES.length - 1];
  return { level: s.level, label: s.label, openTo: s.openTo };
}

/** The next stage and how far it is, for the meters ("Faltan 9 para Pasión"). */
export function nextAffectionStage(value: number): { label: string; missing: number } | null {
  const higher = [...STAGES].reverse().find((st) => st.min > value);
  return higher ? { label: higher.label, missing: higher.min - value } : null;
}

/** Biggest change one scene can make; the referee tends to hand out +15 for a kind word. */
const MAX_GAIN = 6;
const MAX_LOSS = 12;

/**
 * Turns the referee's delta into the real change: one scene moves a bond a little, and the closer
 * someone already is, the more it takes to bring them closer still. Losses hurt in full (up to a cap).
 * `scale` is the meter's top (100) — trust and respect run from -100, affection and fear from 0.
 */
export function paceDelta(current: number, delta: number | undefined, scale = 100): number {
  if (!delta || !Number.isFinite(delta)) return 0;
  const d = Math.round(delta);
  if (d < 0) return Math.max(-MAX_LOSS, d);
  const capped = Math.min(MAX_GAIN, d);
  const closeness = Math.max(0, current) / scale; // 0 … 1
  const factor = closeness < 0.4 ? 1 : closeness < 0.7 ? 0.6 : closeness < 0.85 ? 0.4 : 0.25;
  return Math.max(1, Math.round(capped * factor));
}

/** A brand-new acquaintance never starts as a soulmate. */
export function paceInitial(value: number | undefined, limit = 15): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return value;
  return Math.max(-limit * 2, Math.min(limit, Math.round(value)));
}
