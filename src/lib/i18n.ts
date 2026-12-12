export type UILang = "es" | "en";

export const DICT = {
  es: {
    subtitle: "Mesa de D&D 5e Ágil en solitario · Reglas deterministas + Master IA sin ataduras",
    newCampaign: "Nueva Campaña",
    aiSettings: "Ajustes IA",
    importCampaign: "Importar",
    yourChronicles: "Tus Crónicas",
    continueBtn: "Continuar →",
    hub: "Hub",
    exportBtn: "Exportar",
    undoBtn: "Deshacer",
    modelsBtn: "IA / Modelos",
    actBtn: "Actuar",
    audioOn: "Ambiente ON",
    audioOff: "Ambiente",
    questsTab: "Misiones",
    npcsTab: "PNJs",
    worldTab: "Mundo",
    dmTab: "Master",
    chaptersTitle: "Diario de Capítulos",
    summarizeChapter: "+ Archivar capítulo",
  },
  en: {
    subtitle: "Solo Agile D&D 5e Tabletop · Deterministic rules + Unchained AI Game Master",
    newCampaign: "New Campaign",
    aiSettings: "AI Settings",
    importCampaign: "Import",
    yourChronicles: "Your Chronicles",
    continueBtn: "Continue →",
    hub: "Hub",
    exportBtn: "Export",
    undoBtn: "Undo",
    modelsBtn: "AI / Models",
    actBtn: "Act",
    audioOn: "Ambience ON",
    audioOff: "Ambience",
    questsTab: "Quests",
    npcsTab: "NPCs",
    worldTab: "World",
    dmTab: "DM",
    chaptersTitle: "Chronicle Chapters",
    summarizeChapter: "+ Archive chapter",
  },
} as const;

export function t(lang: UILang | undefined) {
  return DICT[lang === "en" ? "en" : "es"];
}
