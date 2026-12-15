import fs from "node:fs";
import path from "node:path";
import { getSettings } from "@/lib/db";
import { PortraitSubject, paintPrompt, shortPaintPrompt } from "@/lib/portraitPrompt";

/**
 * Portraits (the hero, the people they meet, the DM), saved next to the other uploaded assets.
 * Painted by Gemini's image model when the Gemini key in Settings allows images (it needs billing on);
 * otherwise by Pollinations, a free service with no key that adds a small watermark in a corner.
 * Only the subject's looks and role are sent (see portraitPrompt.ts), never the chronicle.
 */

const ASSETS_DIR = path.join(process.cwd(), "data", "assets");
/** Tried in order: the first one the key can use paints the portrait. */
const IMAGE_MODELS = ["gemini-2.5-flash-image", "gemini-2.5-flash-image-preview"];

type GeminiImageResponse = {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> };
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
};

const EXT_BY_MIME: Record<string, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };

async function paint(apiKey: string, model: string, prompt: string): Promise<{ data: Buffer; ext: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:4" } },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as GeminiImageResponse;
  if (!res.ok) {
    const err = new Error(json.error?.message || `Gemini respondió ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  if (json.promptFeedback?.blockReason) {
    throw new Error("Gemini ha rechazado pintar este retrato. Prueba a cambiar la descripción de tu personaje.");
  }
  const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) {
    throw new Error("Gemini no ha devuelto ninguna imagen. Vuelve a intentarlo.");
  }
  const mime = part.inlineData.mimeType || "image/png";
  return { data: Buffer.from(part.inlineData.data, "base64"), ext: EXT_BY_MIME[mime] || ".png" };
}

async function paintWithGemini(apiKey: string, prompt: string): Promise<{ data: Buffer; ext: string }> {
  let lastError: unknown = null;
  for (const model of IMAGE_MODELS) {
    try {
      return await paint(apiKey, model, prompt);
    } catch (err) {
      lastError = err;
      // Only an unknown model is worth retrying with the next name.
      if ((err as { status?: number }).status !== 404) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini no ha podido pintar el retrato.");
}

/** The free painter: the prompt goes in the URL, so it is kept short. */
async function paintWithPollinations(prompt: string): Promise<{ data: Buffer; ext: string }> {
  const short = prompt.replace(/\s+/g, " ").slice(0, 900);
  const seed = Math.floor(Math.random() * 1_000_000);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(short)}?width=768&height=1024&nologo=true&model=flux&seed=${seed}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    const type = res.headers.get("content-type") || "";
    if (res.ok && type.startsWith("image/")) {
      return { data: Buffer.from(await res.arrayBuffer()), ext: EXT_BY_MIME[type.split(";")[0]] || ".jpg" };
    }
    // The free tier paints one image every 45 s per network: wait the time it asks for, once.
    const body = await res.text().catch(() => "");
    const wait = Number(body.match(/Retry after (\d+)\s*s/i)?.[1]);
    if (attempt === 0 && res.status === 402 && wait > 0 && wait <= 50) {
      await new Promise((r) => setTimeout(r, (wait + 1) * 1000));
      continue;
    }
    if (res.status === 402) throw new Error("El pintor gratuito solo pinta un retrato cada 45 segundos: espera un momento.");
    throw new Error(`El pintor gratuito ha fallado (${res.status}).`);
  }
  throw new Error("El pintor gratuito no ha respondido.");
}

/** Paints someone and returns the served URL of the new image. */
export async function generatePortrait(subject: PortraitSubject, setting: string, extra = ""): Promise<string> {
  const settings = getSettings();
  const apiKey = settings.geminiApiKey || process.env.GEMINI_API_KEY || "";
  const prompt = paintPrompt(subject, setting, extra);

  let image: { data: Buffer; ext: string } | null = null;
  if (apiKey) {
    try {
      image = await paintWithGemini(apiKey, prompt);
    } catch (err) {
      console.warn("[Grimoire] Gemini could not paint the portrait, using Pollinations:", err instanceof Error ? err.message.slice(0, 160) : err);
    }
  }
  if (!image) {
    try {
      image = await paintWithPollinations(shortPaintPrompt(subject, extra));
    } catch (err) {
      const detail = err instanceof Error && err.name !== "TimeoutError" ? ` ${err.message}` : "";
      throw new Error(`No se ha podido pintar el retrato.${detail} Vuelve a intentarlo o sube tu propia imagen.`);
    }
  }

  if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const filename = `${crypto.randomUUID()}${image.ext}`;
  fs.writeFileSync(path.join(ASSETS_DIR, filename), image.data);
  return `/api/assets/${filename}`;
}
