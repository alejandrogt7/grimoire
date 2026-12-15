"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Voice dictation. Two ways, picked on their own:
 * - "live": the browser's speech recognition (Chrome, Edge). Words appear as you speak; the browser's vendor
 *   (Google, Microsoft) transcribes the audio.
 * - "record": the microphone is recorded and Gemini transcribes it when you stop (with your Gemini key). Used when
 *   the browser has no recognition or cannot reach its speech service (Brave, Opera, Firefox, the Claude app…),
 *   which the browser reports as a "network" error even with internet working.
 * Nothing is sent to the story until you send it.
 */

type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; length: number; [index: number]: RecognitionAlternative };
type RecognitionEvent = { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } };
type RecognitionErrorEvent = { error: string };

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERROR_TEXT: Record<string, string> = {
  "not-allowed": "El navegador no tiene permiso para usar el micrófono.",
  "service-not-allowed": "Este navegador no permite el dictado por voz.",
  "audio-capture": "No se encuentra ningún micrófono.",
  network: "El dictado de este navegador no llega a su servicio de voz (pasa en Brave, Opera o Firefox). Prueba en Chrome o Edge.",
};

type Mode = "live" | "record";
const MODE_KEY = "grimoire.dictation";

function canRecord(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

function recordingType(): string {
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

/** Spoken "fuera de personaje" / "OOC" at the start turns into the /ooc command. */
export function applyVoiceShortcuts(text: string): string {
  const m = text.match(/^\s*(?:fuera de personaje|o\.?\s?o\.?\s?c\.?)[\s,.:;-]*/i);
  if (!m) return text;
  const rest = text.slice(m[0].length);
  return `/ooc ${rest.charAt(0).toUpperCase()}${rest.slice(1)}`;
}

function joinText(base: string, spoken: string): string {
  if (!spoken) return base;
  if (!base.trim()) return spoken.charAt(0).toUpperCase() + spoken.slice(1);
  return `${base.replace(/\s+$/, "")} ${spoken}`;
}

export function useDictation(opts: {
  /** Current text of the box, used as the start of what you dictate. */
  value: string;
  /** Called with the box's new text as you speak. */
  onChange: (text: string) => void;
  lang?: string;
}) {
  const { value, onChange, lang = "es-ES" } = opts;
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  /** Gemini is turning the recording into text. */
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef<Mode>("live");
  const [mode, setMode] = useState<Mode>("live");
  const recRef = useRef<Recognition | null>(null);
  const recorderRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; base: string; done: Promise<string | null> } | null>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  valueRef.current = value;
  onChangeRef.current = onChange;

  useEffect(() => {
    // Browsers only open the microphone on secure pages (localhost or https): over the home network the phone keyboard's own dictation does the job.
    const live = recognitionCtor() !== null && window.isSecureContext;
    const remembered = window.localStorage.getItem(MODE_KEY) === "record";
    const initial: Mode = live && !remembered ? "live" : "record";
    modeRef.current = initial;
    setMode(initial);
    setSupported(live || canRecord());
    return () => {
      recRef.current?.abort();
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  /** Record the microphone; Gemini writes it into the box when recording stops. */
  const startRecording = useCallback(async () => {
    if (recorderRef.current) return;
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = (err as { name?: string }).name;
      setError(name === "NotFoundError" ? ERROR_TEXT["audio-capture"] : ERROR_TEXT["not-allowed"]);
      return;
    }
    const type = recordingType();
    const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const base = valueRef.current;
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    const done = new Promise<string | null>((resolve) => {
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        recorderRef.current = null;
        setListening(false);
        const blob = new Blob(chunks, { type: (recorder.mimeType || type || "audio/webm").split(";")[0] });
        if (blob.size < 1500) return resolve(null); // a click, not speech
        setTranscribing(true);
        try {
          const res = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
          const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
          if (!res.ok) {
            setError(data.error || "No se ha podido transcribir lo que has dicho.");
            return resolve(null);
          }
          const spoken = (data.text || "").trim();
          if (!spoken) {
            setError("No se ha entendido nada; prueba a hablar más cerca del micrófono.");
            return resolve(null);
          }
          // Whatever was typed while it transcribed stays; the dictation goes after what was there at the start.
          const now = valueRef.current;
          const text = applyVoiceShortcuts(joinText(now.startsWith(base) ? now : base, spoken));
          onChangeRef.current(text);
          resolve(text);
        } catch {
          setError("No se ha podido contactar con el servidor para transcribir.");
          resolve(null);
        } finally {
          setTranscribing(false);
        }
      };
    });
    recorderRef.current = { recorder, stream, base, done };
    recorder.start();
    setListening(true);
  }, []);

  const stop = useCallback(() => {
    recRef.current?.stop();
    if (recorderRef.current?.recorder.state === "recording") recorderRef.current.recorder.stop();
  }, []);

  /**
   * Stops listening and waits for the words: with a recording, Gemini's text (null if nothing came of it).
   * With live dictation the words are already in the box, so it resolves at once with null.
   */
  const finish = useCallback(async (): Promise<string | null> => {
    const rec = recorderRef.current;
    stop();
    return rec ? rec.done : null;
  }, [stop]);

  const start = useCallback(() => {
    if (modeRef.current === "record") {
      void startRecording();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor || recRef.current) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    const base = valueRef.current;
    let finalText = "";

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0]?.transcript ?? "";
        if (e.results[i].isFinal) finalText = `${finalText} ${piece}`.replace(/\s+/g, " ").trim();
        else interim += piece;
      }
      const spoken = `${finalText} ${interim}`.replace(/\s+/g, " ").trim();
      onChangeRef.current(applyVoiceShortcuts(joinText(base, spoken)));
    };
    let switchToRecording = false;
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      // The browser cannot reach its speech service: from now on record and let Gemini transcribe.
      if ((e.error === "network" || e.error === "service-not-allowed") && canRecord()) {
        switchToRecording = true;
        modeRef.current = "record";
        setMode("record");
        window.localStorage.setItem(MODE_KEY, "record");
        return;
      }
      setError(ERROR_TEXT[e.error] ?? "El dictado por voz ha fallado.");
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      // Nothing was said yet (the error comes right away): keep listening by recording instead.
      if (switchToRecording && !finalText) void startRecording();
    };

    setError(null);
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      setError("No se ha podido empezar a escuchar.");
    }
  }, [lang, startRecording]);

  const toggle = useCallback(() => {
    if (recRef.current || recorderRef.current) stop();
    else start();
  }, [start, stop]);

  return { supported, mode, listening, transcribing, error, start, stop, finish, toggle };
}
