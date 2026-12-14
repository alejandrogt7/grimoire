import { Character } from "@/types/game";
import { genderRule } from "@/lib/gender";
import { fallbackPersonalQuest, normalizePersonalQuest, PersonalQuestDraft } from "@/lib/personalQuest";
import { callForgeJson } from "./worldForge";

/**
 * Turns the hero's backstory into their own quest: a goal they hold from turn one, a truth only the DM knows,
 * and an opening scene that puts the first lead in front of them. Falls back to a generic one if the model fails.
 */
export async function forgePersonalQuest(
  character: Character,
  world: { setting: string; worldSummary: string; startingLocation: string; tone: string; openingHook: string }
): Promise<PersonalQuestDraft> {
  const raw = await callForgeJson<unknown>(
    `Eres el Master de una partida de D&D 5e en solitario. Responde SIEMPRE en ESPAÑOL y SOLO con JSON válido.
A partir de la historia del héroe, crea SU MISIÓN PERSONAL: lo que le mueve desde el primer minuto.
- "title": nombre evocador y corto (sin corchetes).
- "description": lo que el héroe SABE y QUIERE, en segunda persona ("Quieres saber..."). Nada de lo que aún no sabe.
- "firstObjective": un único paso concreto y alcanzable desde el lugar inicial.
- "hiddenTruth": la verdad completa que el héroe ignora (quién, por qué, dónde están las pruebas). Coherente con su historia; puede añadir un giro.
- "clues": 3 o 4 pistas en orden, cada una lleva a la siguiente; la primera debe poder aparecer en la escena inicial.
- "openingScene": 2 o 3 párrafos en segunda persona y presente. Sitúa al héroe en UN sitio concreto y con nombre dentro del lugar inicial (una taberna, un muelle, una plaza) y di quién hay alrededor; si el ambiente de partida menciona un sitio, usa ese. Deben terminar con la PRIMERA PISTA delante del héroe (una persona, un objeto, un rumor). No resuelvas nada ni hables por el héroe. Sin listas ni opciones.
No uses nombres, personajes ni tramas de obras existentes salvo el canon del mundo elegido.
Devuelve SOLO: { "title", "description", "firstObjective", "hiddenTruth", "clues": [], "openingScene" }`,
    `HÉROE: ${character.name}, ${character.race} ${character.className}, ${character.alignment}, trasfondo ${character.background}. ${genderRule(character.gender)}
Apariencia: ${character.appearance || "sin especificar"}
Historia: ${character.backstory || "sin historia escrita: invéntale un asunto pendiente que encaje con su trasfondo"}

MUNDO: ${world.setting}. ${world.worldSummary}
Tono: ${world.tone}
Lugar inicial: ${world.startingLocation}
Ambiente de partida: ${world.openingHook}`,
    1800
  );
  return normalizePersonalQuest(raw) ?? fallbackPersonalQuest(character, world.openingHook);
}
