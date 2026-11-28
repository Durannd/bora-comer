"use client";

import { useAction, useMutation } from "convex/react";
import { Loader2, Mic, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import {
  canRecord,
  installLocalSpeech,
  localSpeechStatus,
  MAX_RECORDING_MS,
  speechRecognitionCtor,
  useLiveDictation,
  useVoiceRecorder,
  type LocalSpeechStatus,
} from "./use-voice-recorder";

const subscribeNothing = () => () => {};
type Mode = "gravar" | "ditar" | null;
const modeOf = (): Mode => (canRecord() ? "gravar" : speechRecognitionCtor() ? "ditar" : null);

const clock = (ms: number) => {
  const s = Math.min(Math.floor(ms / 1000), MAX_RECORDING_MS / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Botão de microfone do campo do copiloto. Grava até 60 s; o texto volta para o campo (o dono revisa
 * antes de enviar ou anotar no diário).
 * - Com reconhecimento no aparelho (Chrome 139+, pt-BR instalado): transcreve localmente enquanto grava,
 *   sem custo e sem o áudio sair da máquina. Só se vier vazio ou falhar, o áudio vai para o Gemini.
 * - Sem isso: envia o áudio, o servidor transcreve com o Gemini e apaga o arquivo. Se o pacote pt-BR
 *   puder ser baixado, o primeiro clique pede a instalação (vale das próximas vezes).
 * - Sem MediaRecorder: ditado do próprio navegador (Web Speech API).
 */
export function VoiceButton({
  businessId,
  disabled,
  onTranscript,
  onBusyChange,
}: {
  businessId: Id<"businesses">;
  disabled?: boolean;
  onTranscript: (text: string, final: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const mode = useSyncExternalStore(subscribeNothing, modeOf, () => null);
  const uploadUrl = useMutation(api.diary.generateAudioUploadUrl);
  const transcribe = useAction(api.diary.transcribe);
  const [transcribing, setTranscribing] = useState(false);
  const [local, setLocal] = useState<LocalSpeechStatus>("unavailable");
  const localRun = useRef(false);
  const finishLocal = useRef<() => Promise<string>>(async () => "");

  useEffect(() => {
    if (mode !== "gravar") return;
    let alive = true;
    void localSpeechStatus().then((s) => alive && setLocal(s));
    return () => {
      alive = false;
    };
  }, [mode]);

  const onAudio = useCallback(
    async (blob: Blob) => {
      setTranscribing(true);
      onBusyChange?.(true);
      try {
        if (localRun.current) {
          localRun.current = false;
          const text = await finishLocal.current();
          if (text) {
            onTranscript(text, true);
            return;
          }
        }
        const url = await uploadUrl({ businessId });
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": blob.type || "audio/webm" }, body: blob });
        if (!res.ok) throw new Error("upload");
        const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
        const { text } = await transcribe({ businessId, storageId });
        onTranscript(text, true);
      } catch (e) {
        toast.error(errorMessage(e, "Não consegui transcrever o áudio. Tente de novo ou digite."));
      } finally {
        setTranscribing(false);
        onBusyChange?.(false);
      }
    },
    [businessId, onBusyChange, onTranscript, transcribe, uploadUrl],
  );

  const recorder = useVoiceRecorder(onAudio);
  const dictation = useLiveDictation((text) => onTranscript(text, false));
  useEffect(() => {
    finishLocal.current = dictation.finish;
  }, [dictation.finish]);
  const recording = recorder.state === "recording" || (mode === "ditar" && dictation.listening);
  const error = recorder.error ?? dictation.error;
  useEffect(() => {
    if (error) toast.error(error);
  }, [error]);

  if (!mode) return null;

  const toggle = () => {
    if (recording) {
      if (mode === "gravar") recorder.stop();
      else dictation.stop();
      return;
    }
    if (mode !== "gravar") {
      dictation.start();
      return;
    }
    if (local === "downloadable") {
      // Clique do usuário: pede o pacote pt-BR; desta vez ainda vai pelo Gemini.
      setLocal("downloading");
      void installLocalSpeech().then((ok) => setLocal(ok ? "available" : "unavailable"));
    }
    void recorder.start().then((ok) => {
      if (!ok || local !== "available") return;
      localRun.current = true;
      dictation.start(true);
    });
  };

  return (
    <div className="flex shrink-0 items-end gap-1.5">
      {recording && mode === "gravar" && (
        <div className="flex h-11 items-center gap-2 rounded-lg px-1.5 text-xs tabular-nums" role="status" aria-live="polite">
          <span className="size-2 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
          <span aria-label={`Gravando, ${clock(recorder.elapsed)} de 1 minuto`}>
            {clock(recorder.elapsed)}
            <span className="text-muted-foreground">/1:00</span>
          </span>
          <span className="bg-muted relative h-1.5 w-12 overflow-hidden rounded-full" aria-hidden="true">
            <span
              className="bg-ember absolute inset-y-0 left-0 rounded-full transition-[width] duration-100"
              style={{ width: `${Math.round(Math.max(0.06, recorder.level) * 100)}%` }}
            />
          </span>
        </div>
      )}
      {recording && mode === "ditar" && (
        <span className="text-muted-foreground flex h-11 items-center text-xs" role="status">
          Ouvindo…
        </span>
      )}
      <Button
        type="button"
        size="icon"
        variant={recording ? "destructive" : "ghost"}
        disabled={(disabled && !recording) || transcribing}
        onClick={toggle}
        aria-label={transcribing ? "Transcrevendo o áudio" : recording ? "Parar e transcrever" : "Falar em vez de digitar"}
        title={error ?? (recording ? "Parar" : local === "available" ? "Falar (até 1 minuto, transcrito no aparelho)" : "Falar (até 1 minuto)")}
        className={cn("size-11 shrink-0", error && !recording && "text-destructive")}
      >
        {transcribing ? <Loader2 className="animate-spin" /> : recording ? <Square /> : <Mic />}
      </Button>
    </div>
  );
}
