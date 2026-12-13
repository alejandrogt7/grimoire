/**
 * Finds who the player is fighting when the Referee starts a combat without listing the enemies
 * (small local models forget `spawnEnemies`). First a focused LLM call over the scene, then a plain
 * text reading of the narration ("seis cultistas", "un ogro") so a fight never starts against a
 * generic "Enemigo".
 */
import { callLLM, extractJsonObject, LLMMessage } from "./providers";
import { AppSettings, CampaignBundle, CombatZone } from "@/types/game";
import { BESTIARY } from "../bestiary";

export interface SceneEnemySpec {
  name: string;
  count?: number;
  maxHp: number;
  ac: number;
  zone: CombatZone;
  attackBonus: number;
  damageDice: string;
  near?: string;
  notes?: string;
}

// Common foes with SRD stats, shared with the examine card
const CREATURES = BESTIARY.map((b) => ({ ...b, re: b.match }));

const NUMBER_WORDS: Record<string, number> = {
  un: 1, una: 1, uno: 1, el: 1, la: 1, otro: 1, otra: 1,
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, varios: 3, varias: 3, unos: 3, unas: 3, "media docena": 6, "una docena": 12,
};

const PLACE_HINT =
  /(?:alrededor|en torno|junto|cerca|delante|detr[aá]s|encima|sobre|tras|frente)\s+(?:a|de|del)?\s*(?:la|el|los|las|una|un)?\s*([a-záéíóúñü]+(?:\s+(?:de|del)\s+[a-záéíóúñü]+)?)/;

function sentenceAround(text: string, index: number): string {
  const start = Math.max(text.lastIndexOf(".", index), text.lastIndexOf("\n", index)) + 1;
  const endDot = text.indexOf(".", index);
  return text.slice(start, endDot < 0 ? text.length : endDot);
}

/** Plain reading of a narration: "seis cultistas… alrededor de un altar", "un ogro encadenado". */
export function parseEnemiesFromText(text: string): SceneEnemySpec[] {
  const lower = text.toLowerCase();
  const found = new Map<string, SceneEnemySpec>();
  const numberAlt = Object.keys(NUMBER_WORDS)
    .sort((a, b) => b.length - a.length)
    .join("|");
  for (const c of CREATURES) {
    const re = new RegExp(`(?:\\b(\\d{1,2}|${numberAlt})\\s+(?:[a-záéíóúñü]+\\s+){0,2})?\\b(${c.re.source})\\b`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower))) {
      const qty = m[1] ? (/^\d+$/.test(m[1]) ? parseInt(m[1], 10) : NUMBER_WORDS[m[1]] ?? 1) : 1;
      // "los cultistas" without a number: a small group
      const plural = /s$/.test(m[2]);
      const count = !m[1] && plural ? 3 : qty;
      const hint = sentenceAround(lower, m.index).match(PLACE_HINT)?.[1];
      const prev = found.get(c.name);
      // The same creature mentioned twice is the same group: keep the largest number seen
      if (!prev || (count ?? 1) > (prev.count ?? 1)) {
        found.set(c.name, {
          name: c.name,
          count: Math.min(20, count),
          maxHp: c.maxHp,
          ac: c.ac,
          zone: c.zone ?? "near",
          attackBonus: c.attackBonus,
          damageDice: c.damageDice,
          near: hint ?? prev?.near,
        });
      }
    }
  }
  return [...found.values()];
}

/**
 * Asks the Referee model, with a short focused prompt, who is in the fight. Falls back to reading the
 * narration. Returns an empty list only if nothing hostile is described anywhere.
 */
export async function detectSceneEnemies(params: {
  bundle: CampaignBundle;
  settings: AppSettings;
  actionText?: string;
}): Promise<SceneEnemySpec[]> {
  const { bundle, settings } = params;
  const recent = bundle.messages
    .filter((m) => !m.content.startsWith("[DIRECTOR]"))
    .slice(-6)
    .map((m) => `${m.role === "user" ? "JUGADOR" : m.role === "system" ? "SISTEMA" : "DM"}: ${m.content}`)
    .join("\n\n");
  const notes = (bundle.campaign.dmNotes || "").slice(-1800);
  const sceneText = `${recent}\n\n${params.actionText ? `JUGADOR: ${params.actionText}` : ""}`;

  try {
    const config = settings.sameModelForBoth ? settings.narrator : settings.referee;
    const messages: LLMMessage[] = [
      {
        role: "system",
        content: `Eres el Árbitro mecánico de D&D 5e. Empieza un combate. Lee la escena y devuelve SOLO un JSON con TODOS los enemigos presentes que van a luchar contra el jugador.
- Agrupa enemigos iguales en una entrada con "count" (seis cultistas → "count": 6).
- "near": dónde están, con un elemento del lugar tal como lo dice la escena ("altar", "escalinata", "barra", "puerta").
- "zone": "melee" solo si ya están pegados al jugador; "near" a media distancia; "far" lejos (arqueros, magos al fondo).
- Usa estadísticas 5e realistas para cada criatura.
Formato exacto:
{ "enemies": [ { "name": "Cultista", "count": 6, "maxHp": 9, "ac": 12, "zone": "near", "near": "altar", "attackBonus": 3, "damageDice": "1d4+1" } ] }`,
      },
      {
        role: "user",
        content: `LUGAR: ${bundle.campaign.currentLocation}\nJUGADOR: ${bundle.character.name}\n\nNOTAS DEL DM:\n${notes || "(ninguna)"}\n\nESCENA:\n${sceneText}`,
      },
    ];
    const resp = await callLLM({ config, settings, messages, jsonMode: true });
    const raw = extractJsonObject(resp.text) as { enemies?: Array<Record<string, unknown>> } | null;
    const list = (Array.isArray(raw?.enemies) ? raw!.enemies : [])
      .filter((e) => typeof e?.name === "string" && (e.name as string).trim())
      .map<SceneEnemySpec>((e) => ({
        name: String(e.name).trim(),
        count: typeof e.count === "number" ? Math.max(1, Math.min(20, Math.round(e.count))) : undefined,
        maxHp: typeof e.maxHp === "number" ? Math.max(1, Math.min(500, Math.round(e.maxHp))) : 12,
        ac: typeof e.ac === "number" ? Math.max(8, Math.min(25, Math.round(e.ac))) : 12,
        zone: e.zone === "melee" || e.zone === "far" ? e.zone : "near",
        attackBonus: typeof e.attackBonus === "number" ? Math.round(e.attackBonus) : 3,
        damageDice: typeof e.damageDice === "string" ? e.damageDice : "1d6+1",
        near: typeof e.near === "string" && e.near.trim() ? e.near.trim() : undefined,
      }));
    if (list.length) return list;
  } catch {
    // The text reading below still works without the model
  }
  return parseEnemiesFromText(`${notes}\n\n${sceneText}`);
}
