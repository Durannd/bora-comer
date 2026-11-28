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

  const start = useCallback(async (): Promise<boolean> => {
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
      return true;
    } catch (e) {
      cleanup();
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setError(denied ? "Permita o microfone no navegador para gravar." : "Não consegui abrir o microfone.");
      setState("error");
      return false;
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

// ---------- Web Speech API ----------
// Dois usos: (1) transcrição LOCAL (Chrome 139+, `processLocally`): o áudio não sai do aparelho e não
// custa nada — vira o caminho principal quando o idioma está instalado, com o Gemini de reserva;
// (2) ditado do navegador quando não há MediaRecorder (pode usar o servidor do navegador).

type SpeechResultEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type LocalOptions = { langs: string[]; processLocally: true };
export type LocalSpeechStatus = "available" | "downloadable" | "downloading" | "unavailable";
type SpeechCtor = (new () => SpeechRecognitionLike) & {
  available?: (o: LocalOptions) => Promise<LocalSpeechStatus>;
  install?: (o: LocalOptions) => Promise<boolean>;
};

const LANG = "pt-BR";
const LOCAL: LocalOptions = { langs: [LANG], processLocally: true };
/** Depois de parar, espera no máximo isto pelo resultado final do reconhecimento local. */
const FINISH_TIMEOUT_MS = 2500;

export function speechRecognitionCtor(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** O reconhecimento no aparelho está pronto para pt-BR? ("downloadable": dá para instalar o idioma.) */
export async function localSpeechStatus(): Promise<LocalSpeechStatus> {
  const Ctor = speechRecognitionCtor();
  if (!Ctor?.available) return "unavailable";
  try {
    return await Ctor.available(LOCAL);
  } catch {
    return "unavailable";
  }
}

/** Pede ao navegador para baixar o pacote de pt-BR (precisa de um clique do usuário). */
export async function installLocalSpeech(): Promise<boolean> {
  const Ctor = speechRecognitionCtor();
  if (!Ctor?.install) return false;
  try {
    return await Ctor.install(LOCAL);
  } catch {
    return false;
  }
}

/**
 * Transcrição ao vivo do navegador: o texto vai aparecendo no campo. Com `local`, só no aparelho e em
 * silêncio (sem toast: se falhar, o áudio gravado vai para o Gemini). `finish()` para e devolve o texto final.
 */
export function useLiveDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const text = useRef("");
  const ended = useRef<Promise<void>>(Promise.resolve());
  const cb = useRef(onText);
  useEffect(() => {
    cb.current = onText;
  }, [onText]);

  const stop = useCallback(() => {
    if (limit.current) clearTimeout(limit.current);
    limit.current = null;
    rec.current?.stop();
  }, []);

  const finish = useCallback(async (): Promise<string> => {
    stop();
    await Promise.race([ended.current, new Promise((r) => setTimeout(r, FINISH_TIMEOUT_MS))]);
    return text.current.trim();
  }, [stop]);

  const start = useCallback((local = false) => {
    const Ctor = speechRecognitionCtor();
    if (!Ctor) return;
    setError(null);
    const r = new Ctor();
    r.lang = LANG;
    r.continuous = true;
    r.interimResults = true;
    if (local) r.processLocally = true;
    let finalText = "";
    text.current = "";
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += `${res[0].transcript} `;
        else interim += res[0].transcript;
      }
      text.current = `${finalText}${interim}`.replace(/\s+/g, " ").trim();
      cb.current(text.current);
    };
    r.onerror = (e) => {
      if (local) return;
      setError(e.error === "not-allowed" ? "Permita o microfone no navegador para ditar." : "O ditado parou.");
    };
    ended.current = new Promise<void>((resolve) => {
      r.onend = () => {
        setListening(false);
        if (rec.current === r) rec.current = null;
        resolve();
      };
    });
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
      ended.current = Promise.resolve();
      return;
    }
    setListening(true);
    limit.current = setTimeout(() => r.stop(), MAX_RECORDING_MS);
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { listening, error, start, stop, finish };
}
