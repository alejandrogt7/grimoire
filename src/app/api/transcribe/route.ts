import { NextResponse } from "next/server";
import { TranscribeError, transcribeAudio } from "@/lib/ai/transcribe";

export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024;
const AUDIO_TYPES = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac|mp3)$/;

/** POST the raw recording (Content-Type audio/…), get back { text }. */
export async function POST(request: Request) {
  const mime = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.test(mime)) {
    return NextResponse.json({ error: "Formato de audio no admitido." }, { status: 415 });
  }
  const audio = Buffer.from(await request.arrayBuffer());
  if (audio.length === 0) return NextResponse.json({ text: "" });
  if (audio.length > MAX_BYTES) {
    return NextResponse.json({ error: "La grabación es demasiado larga." }, { status: 413 });
  }
  try {
    return NextResponse.json({ text: await transcribeAudio(audio, mime) });
  } catch (err) {
    const status = err instanceof TranscribeError ? err.status : 502;
    return NextResponse.json({ error: err instanceof Error ? err.message : "No se ha podido transcribir." }, { status });
  }
}
