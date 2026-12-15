import { getSettings } from "@/lib/db";

/**
 * Turns a short voice recording into text with Gemini, for browsers whose own dictation
 * cannot reach a speech service (Brave, Opera, the Claude app's browser…). Uses the Gemini key from the settings.
 */

// Google's moving aliases first, so new models are picked up without touching this list.
const MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.5-flash"];

const PROMPT =
  "Transcribe literalmente lo que dice esta grabación, en el idioma en que se habla (normalmente español). " +
  "Es una persona jugando a rol que dicta lo que hace su personaje o le habla al Master. " +
  "Escribe solo las palabras dichas, con puntuación natural; sin comillas, sin comentarios ni notas. " +
  "Si no se entiende nada o solo hay silencio, responde con una cadena vacía.";

type GeminiTextResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
};

export class TranscribeError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

export async function transcribeAudio(audio: Buffer, mimeType: string): Promise<string> {
  const apiKey = getSettings().geminiApiKey || process.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new TranscribeError("Para dictar en este navegador hace falta tu clave de Gemini (en Ajustes).", 400);
  }
  let lastError = "Gemini no ha podido transcribir la grabación.";
  for (const model of MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType, data: audio.toString("base64") } }] }],
          generationConfig: { temperature: 0 },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as GeminiTextResponse;
      if (!res.ok) {
        console.warn(`[transcribe] ${model}: ${res.status} ${json.error?.message ?? ""}`);
        lastError = res.status === 429 ? "Gemini está saturado o has agotado la cuota gratuita; espera un momento." : json.error?.message || lastError;
        // A model this key cannot use: try the next one. Anything else will not get better.
        if (res.status === 404 || res.status === 429 || res.status === 400) continue;
        break;
      }
      const text = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
      return text.replace(/^["«“]|["»”]$/g, "").trim();
    } catch {
      lastError = "No se ha podido contactar con Gemini.";
    }
  }
  throw new TranscribeError(lastError);
}
