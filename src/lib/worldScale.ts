export type WorldScale = "small" | "medium" | "large" | "realistic";

export interface WorldScaleProfile {
  id: WorldScale;
  label: string;
  badge: string;
  durationHint: string;
  locationsRange: string;
  npcsRange: string;
  regionsCount: number;
  locationsPerRegion: number;
  majorNpcCount: number;
  npcBatches: number;
  npcsPerBatch: number;
  sideQuestCount: number;
  clockCount: number;
  estimatedTime: string;
  description: string;
}

export const WORLD_SCALE_PROFILES: Record<WorldScale, WorldScaleProfile> = {
  small: {
    id: "small",
    label: "Pequeño",
    badge: "One-Shot",
    durationHint: "3–6 horas",
    locationsRange: "4–5 lugares",
    npcsRange: "8–10 PNJs",
    regionsCount: 1,
    locationsPerRegion: 5,
    majorNpcCount: 4,
    npcBatches: 1,
    npcsPerBatch: 5,
    sideQuestCount: 2,
    clockCount: 2,
    estimatedTime: "~25–40 seg",
    description:
      "Historia concentrada en una comarca o ciudad. Ideal para una aventura rápida de una tarde.",
  },
  medium: {
    id: "medium",
    label: "Mediano",
    badge: "Campaña",
    durationHint: "15–30 horas",
    locationsRange: "12–15 lugares",
    npcsRange: "24–30 PNJs",
    regionsCount: 2,
    locationsPerRegion: 7,
    majorNpcCount: 8,
    npcBatches: 3,
    npcsPerBatch: 7,
    sideQuestCount: 5,
    clockCount: 3,
    estimatedTime: "~1–2 min",
    description:
      "Dos regiones conectadas con facciones rivales, compañeros reclutables y múltiples tramas.",
  },
  large: {
    id: "large",
    label: "Grande",
    badge: "Épica",
    durationHint: "50+ horas",
    locationsRange: "24–28 lugares",
    npcsRange: "50–60 PNJs",
    regionsCount: 4,
    locationsPerRegion: 7,
    majorNpcCount: 10,
    npcBatches: 6,
    npcsPerBatch: 8,
    sideQuestCount: 10,
    clockCount: 5,
    estimatedTime: "~3–4 min",
    description:
      "Cuatro provincias enteras, docenas de tramas regionales y personajes que quizá nunca cruces.",
  },
  realistic: {
    id: "realistic",
    label: "Realista",
    badge: "Continente Vivo",
    durationHint: "100+ horas",
    locationsRange: "42–48 lugares",
    npcsRange: "100–120 PNJs",
    regionsCount: 6,
    locationsPerRegion: 8,
    majorNpcCount: 12,
    npcBatches: 12,
    npcsPerBatch: 8,
    sideQuestCount: 18,
    clockCount: 7,
    estimatedTime: "~6–9 min",
    description:
      "Un continente gigantesco con 6 regiones, +43 ciudades y +100 habitantes con agenda y bolsillos reales.",
  },
};

export const WORLD_SCALE_LIST: WorldScaleProfile[] = [
  WORLD_SCALE_PROFILES.small,
  WORLD_SCALE_PROFILES.medium,
  WORLD_SCALE_PROFILES.large,
  WORLD_SCALE_PROFILES.realistic,
];
