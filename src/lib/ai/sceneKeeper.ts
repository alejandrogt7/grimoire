/**
 * Scene keeper: reads what was just narrated (or answered out of character) and keeps the campaign's
 * scene up to date: the exact place, who is around and the details already established.
 * The model only proposes; `applySceneUpdate` checks every name against the world's records.
 */
import { getCampaignBundle, getSettings, updateCampaign } from "@/lib/db";
import { applySceneUpdate, formatScene, matchNpc, norm, sceneNames } from "@/lib/scene";
import { isStoryMessage } from "./directives";
import { CampaignBundle, NpcRecord } from "@/types/game";
import { callLLM, extractJsonObject } from "./providers";

const SCENE_KEEPER_SYSTEM = `Eres el ANOTADOR DE ESCENA de una partida de D&D 5e. Mantienes al día dónde está exactamente el héroe y quién le rodea, para que el Master nunca se contradiga.
Recibes la escena anterior, los habitantes de la zona y un TEXTO NUEVO (una narración del Master o una aclaración suya fuera de personaje). Devuelve SOLO este JSON:
{
  "place": "lugar exacto ahora, p. ej. 'Taberna La Sirena Sedienta, Ciudad Baja'",
  "description": "1 o 2 frases: luz, ruido, cuánta gente, ambiente",
  "present": [{ "label": "cómo lo percibe el héroe (oficio, aspecto)", "name": "nombre propio o vacío", "count": 1, "attitude": "actitud breve o vacío" }],
  "addFacts": ["detalle concreto que el texto nuevo deja establecido"],
  "exits": ["sitios cercanos a los que se puede ir desde aquí"]
}
REGLAS:
- "present" es la lista COMPLETA de quién está AHORA en la escena: conserva a los de la escena anterior que no se hayan ido y añade a quien aparezca en el texto nuevo. Si el héroe se ha ido a otro sitio, la lista es la del sitio nuevo.
- Grupos en una sola entrada con "count" (tres guardias → count 3).
- "label" describe a la persona como la ve el héroe, SIN su nombre si el héroe no lo sabe.
- "name": solo si es alguien de la lista de habitantes o alguien nombrado en el texto. Si el texto deja claro que esa persona es un habitante de la lista (p. ej. el tabernero de este local), pon su nombre aunque el héroe no lo sepa.
- No inventes personas que no estén en la escena anterior ni en el texto nuevo. No incluyas al héroe ni a sus compañeros.
- "addFacts": como mucho 3, solo detalles físicos o hechos que habría que respetar después ("dos guardias vigilan la entrada", "la puerta trasera da a un callejón"). Si una aclaración fuera de personaje deja claro que algo NO hay ("no hay guardias a la vista", "no hay nobles"), anótalo también. Nada que ya esté anotado.
- Si el texto no dice que el héroe cambie de sitio, "place" es el mismo de antes.`;

function sameSettlement(npcLocation: string, settlement: string): boolean {
  const a = norm(npcLocation || "");
  const b = norm(settlement);
  const bBase = norm(settlement.split("(")[0]);
  return Boolean(a) && (a === b || a.includes(bBase) || b.includes(a));
}

/** The people the keeper may link the scene to: everyone in this settlement plus whoever is already in the scene. */
function roster(bundle: CampaignBundle): NpcRecord[] {
  const inScene = new Set(sceneNames(bundle.campaign.scene).map(norm));
  return bundle.npcs
    .filter((n) => n.status !== "dead" && (inScene.has(norm(n.name)) || sameSettlement(n.location, bundle.campaign.currentLocation)))
    .slice(0, 30);
}

async function callKeeper(user: string): Promise<unknown> {
  const settings = getSettings();
  const config = settings.sameModelForBoth ? settings.narrator : settings.referee;
  const resp = await callLLM({
    config: { ...config, maxTokens: 900, temperature: 0.2 },
    settings,
    messages: [
      { role: "system", content: SCENE_KEEPER_SYSTEM },
      { role: "user", content: user },
    ],
    jsonMode: true,
  });
  return extractJsonObject(resp.text);
}

/**
 * Reads `text` and stores the resulting scene. `stillValid` lets background callers drop the result
 * when the turn it belongs to was undone meanwhile.
 */
export async function updateSceneFromText(
  campaignId: string,
  text: string,
  stillValid: () => boolean = () => true
): Promise<void> {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle || !text.trim()) return;
  const people = roster(bundle);
  const companions = bundle.companions.map((c) => c.name).join(", ");

  const raw = await callKeeper(`ZONA: ${bundle.campaign.currentLocation} | MOMENTO: ${bundle.campaign.inWorldTime}
HÉROE: ${bundle.character.name}${companions ? ` (con ${companions})` : ""}

ESCENA ANTERIOR:
${formatScene(bundle.campaign.scene, "dm")}

HABITANTES DE LA ZONA (para enlazar personas con su nombre real):
${
  people.length
    ? people
        .map(
          (n) =>
            `- ${n.name}: ${n.title}${n.location ? `, en ${n.location}` : ""}${n.statblock?.appearance ? `, aspecto: ${n.statblock.appearance}` : ""}${n.statblock?.discovered === false ? " (el héroe aún no sabe su nombre)" : ""}`
        )
        .join("\n")
    : "ninguno registrado"
}

TEXTO NUEVO:
${text.slice(-5000)}`);
  if (!raw || !stillValid()) return;

  // Re-read: the turn may have moved the hero or changed records while the model was writing.
  const fresh = getCampaignBundle(campaignId);
  if (!fresh) return;
  const scene = applySceneUpdate(fresh.campaign.scene ?? null, raw, {
    settlement: fresh.campaign.currentLocation,
    npcs: fresh.npcs.map((n) => ({ name: n.name, discovered: n.statblock?.discovered !== false })),
    sourceText: text,
  });
  updateCampaign(campaignId, { scene });
}

/** Older games (and brand-new ones whose keeper has not run yet) get their scene from the latest story. */
export async function ensureScene(campaignId: string): Promise<void> {
  const bundle = getCampaignBundle(campaignId);
  if (!bundle || bundle.campaign.scene) return;
  const story = bundle.messages
    .filter(isStoryMessage)
    .slice(-5)
    .map((m) => `${m.role === "user" ? "JUGADOR" : "MASTER"}: ${m.content}`)
    .join("\n\n");
  if (!story.trim()) return;
  try {
    await updateSceneFromText(campaignId, story);
  } catch (err) {
    console.warn("[Grimoire] Scene bootstrap failed:", err instanceof Error ? err.message : err);
  }
}

/** Whether a name in the scene is a known world record (used to bring their card into the prompt). */
export function recordForScenePerson(name: string, npcs: NpcRecord[]): NpcRecord | undefined {
  const ref = matchNpc(name, npcs.map((n) => ({ name: n.name, discovered: n.statblock?.discovered !== false })));
  return ref ? npcs.find((n) => n.name === ref.name) : undefined;
}
