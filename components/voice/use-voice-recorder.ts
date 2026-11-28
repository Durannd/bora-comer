"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Teto da gravação (o servidor também recusa áudio grande). */
export const MAX_RECORDING_MS = 60000;
const TICK_MS = 100;
const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export type RecorderState = "idle" | "recording" | "error";

export function canRecord(): boolean {
  return typeof window !== "undefined" && typeof window.MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
}

/**
 * Gravação de voz (MediaRecorder, webm/opus quando o navegador tem): nível do microfone e tempo
 * atualizados por timer (não por quadro), parada automática em 60 s. `onDone` recebe o áudio no fim.
 */
export function useVoiceRecorder(onDone: (blob: Blob) => void) {
  const [state, setState] = useState<RecorderState>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  const cleanup = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audio.current?.close().catch(() => undefined);
    audio.current = null;
    setLevel(0);
  }, []);

  const stop = useCallback(() => {
    const r = recorder.current;
    if (r && r.state !== "inactive") r.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      stream.current = media;
      const mimeType = pickMime();
      const rec = new MediaRecorder(media, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        cleanup();
        setState("idle");
        const blob = new Blob(chunks, { type: rec.mimeType || mimeType || "audio/webm" });
        if (blob.size) done.current(blob);
      };
      recorder.current = rec;

      // Medidor de nível: RMS do sinal a cada 100 ms.
      let analyser: AnalyserNode | null = null;
      try {
        const ctx = new AudioContext();
        audio.current = ctx;
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(media).connect(analyser);
      } catch {
        analyser = null;
      }
      const buf = new Uint8Array(512);
      const began = performance.now();
      timer.current = setInterval(() => {
        const ms = performance.now() - began;
        setElapsed(ms);
        if (analyser) {
          analyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        }
        if (ms >= MAX_RECORDING_MS) stop();
      }, TICK_MS);
      rec.start(1000);
      setElapsed(0);
      setState("recording");
    } catch (e) {
      cleanup();
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setError(denied ? "Permita o microfone no navegador para gravar." : "Não consegui abrir o microfone.");
      setState("error");
    }
  }, [cleanup, stop]);

  // Saiu da tela gravando: solta o microfone.
  useEffect(
    () => () => {
      const r = recorder.current;
      if (r && r.state !== "inactive") {
        r.onstop = null;
        r.stop();
      }
      cleanup();
    },
    [cleanup],
  );

  return { state, elapsed, level, error, start, stop };
}

// ---------- Web Speech API (navegadores sem MediaRecorder) ----------

type SpeechResultEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechCtor = new () => SpeechRecognitionLike;

export function speechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Transcrição ao vivo do próprio navegador (fallback): o texto vai aparecendo no campo. */
export function useLiveDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cb = useRef(onText);
  useEffect(() => {
    cb.current = onText;
  }, [onText]);

  const stop = useCallback(() => {
    if (limit.current) clearTimeout(limit.current);
    limit.current = null;
    rec.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return;
    setError(null);
    const r = new Ctor();
    r.lang = "pt-BR";
    r.continuous = true;
    r.interimResults = true;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += `${res[0].transcript} `;
        else interim += res[0].transcript;
      }
      cb.current(`${finalText}${interim}`.replace(/\s+/g, " ").trim());
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "Permita o microfone no navegador para ditar." : "O ditado parou.");
    r.onend = () => {
      setListening(false);
      rec.current = null;
    };
    rec.current = r;
    r.start();
    setListening(true);
    limit.current = setTimeout(() => r.stop(), MAX_RECORDING_MS);
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { listening, error, start, stop };
}
