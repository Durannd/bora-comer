"use client";

import { Heart, MessageCircle, Pause, Play, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDecimal } from "@/lib/agents";

export type PlayerTake = { url: string | null; kind: "image" | "video"; start: number; end: number; overlay: string };

/**
 * Preview 9:16 montado no navegador a partir da mídia REAL do dono: corta os trechos indicados
 * pela Nina, aplica Ken Burns nas fotos e sobrepõe o texto. Não gera nenhum pixel com IA.
 */
export function ReelPlayer({
  takes,
  hook,
  cta,
  handle,
  audio,
  compact,
  still,
}: {
  takes: PlayerTake[];
  hook: string;
  cta: string;
  /** Perfil do Instagram exibido na moldura, ex.: "@boracomer.cwb". */
  handle?: string;
  /** Nome do áudio exibido no rodapé ("♪ …"). */
  audio?: string;
  compact?: boolean;
  /** Foto (sem som nem duração): esconde o áudio e o contador de segundos. */
  still?: boolean;
}) {
  const valid = takes.filter((t) => t.url);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const take = valid[index % Math.max(valid.length, 1)];
  const duration = take ? Math.max(0.8, take.end - take.start) : 0;
  const isLast = index === valid.length - 1;

  useEffect(() => {
    if (!take || !playing) return;
    const v = videoRef.current;
    if (take.kind === "video" && v) {
      v.currentTime = take.start;
      void v.play().catch(() => undefined);
    }
    const started = performance.now();
    const tick = setInterval(() => setElapsed((performance.now() - started) / 1000), 100);
    const timer = setTimeout(() => {
      setIndex((i) => (i + 1) % valid.length);
      setElapsed(0);
    }, duration * 1000);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [index, playing, take, duration, valid.length]);

  useEffect(() => {
    if (!playing) videoRef.current?.pause();
  }, [playing]);

  if (!valid.length)
    return (
      <div className="mx-auto grid aspect-[9/16] w-full max-w-[300px] place-items-center rounded-2xl bg-black text-xs text-white/70">
        Sem mídia
      </div>
    );
  const profile = handle ? (handle.startsWith("@") ? handle : `@${handle}`) : undefined;
  const total = valid.reduce((s, t) => s + Math.max(0.8, t.end - t.start), 0);
  const before = valid.slice(0, index).reduce((s, t) => s + Math.max(0.8, t.end - t.start), 0);

  return (
    <div className="relative mx-auto aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-2xl bg-black shadow-lg">
      {take.kind === "video" ? (
        <video
          key={`${index}-${take.url}`}
          ref={videoRef}
          src={`${take.url}#t=${take.start}`}
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`${index}-${take.url}`} src={take.url!} alt="" className="ken-burns absolute inset-0 h-full w-full object-cover" />
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="absolute inset-x-0 top-0 flex gap-1 p-2">
        {valid.map((t, i) => (
          <span key={i} className="h-0.5 flex-1 overflow-hidden rounded bg-white/30">
            <span
              className="block h-full bg-white"
              style={{ width: i < index ? "100%" : i === index ? `${Math.min(100, (elapsed / duration) * 100)}%` : "0%" }}
            />
          </span>
        ))}
      </div>
      {profile && !compact && (
        <div className="absolute inset-x-2 top-4 flex items-center gap-1.5 text-white">
          <span className="from-mustard to-ember grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-tr p-[2px]">
            <span className="grid size-full place-items-center rounded-full bg-black text-[10px] font-bold">
              {profile.replace("@", "").charAt(0).toUpperCase()}
            </span>
          </span>
          <span className="truncate text-xs font-semibold drop-shadow">{profile}</span>
        </div>
      )}
      {!compact && (
        <div className="absolute right-2 bottom-20 flex flex-col items-center gap-3 text-white drop-shadow" aria-hidden="true">
          <Heart className="size-5" />
          <MessageCircle className="size-5" />
          <Send className="size-5" />
        </div>
      )}
      {index === 0 && hook && (
        <p className="absolute inset-x-4 top-14 text-center text-lg leading-tight font-bold text-white drop-shadow-[0_2px_6px_rgba(0,0,0,.8)]">
          {hook}
        </p>
      )}
      {take.overlay && (
        <p className="absolute inset-x-9 bottom-24 text-center text-xl leading-tight font-extrabold text-white uppercase drop-shadow-[0_2px_6px_rgba(0,0,0,.9)]">
          {take.overlay}
        </p>
      )}
      {isLast && cta && (
        <p className="bg-ember absolute inset-x-10 bottom-14 rounded-full py-2 text-center text-sm font-semibold text-white">{cta}</p>
      )}
      {audio && !compact && !still && (
        <p className="absolute right-10 bottom-8 left-2 truncate text-[11px] text-white drop-shadow">
          <span aria-hidden="true">♪ </span>
          <span className="sr-only">Áudio: </span>
          {audio}
        </p>
      )}
      <button
        onClick={() => setPlaying((p) => !p)}
        className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-black/50 text-white"
        aria-label={playing ? "Pausar" : "Reproduzir"}
      >
        {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </button>
      {!still && (
        <span className="absolute bottom-2 left-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-white tabular-nums">
          {formatDecimal(before + Math.min(elapsed, duration))} s / {formatDecimal(total)} s
        </span>
      )}
    </div>
  );
}
