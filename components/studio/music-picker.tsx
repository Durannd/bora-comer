"use client";

// Música do Instagram no Reel (Audio API oficial): a Nina sugere 3, o dono ouve a prévia, troca ou tira.
// A música não entra no MP4: o Instagram mistura na hora de publicar, então trocar não pede vídeo novo.
// A prévia toca junto com o vídeo pronto (mesmo play/pause) e no volume que vai ao ar.
import { useAction, useMutation, useQuery } from "convex/react";
import { ExternalLink, Loader2, Music2, Pause, Play, RefreshCw, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { MUSIC_CONNECT_HINT, volumesFor, type IgTrack } from "@/convex/lib/music";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const PREVIEW_TTL_MS = 20 * 60 * 60 * 1000;

function TrendingBadge() {
  return <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">Em alta</span>;
}

function Cover({ track, size = 44 }: { track: IgTrack; size?: number }) {
  return track.coverUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={track.coverUrl} alt="" width={size} height={size} className="shrink-0 rounded-md object-cover" style={{ width: size, height: size }} />
  ) : (
    <span className="bg-muted grid shrink-0 place-items-center rounded-md" style={{ width: size, height: size }}>
      <Music2 className="text-muted-foreground size-4" aria-hidden="true" />
    </span>
  );
}

function TrackLine({ track }: { track: IgTrack }) {
  return (
    <span className="min-w-0">
      <span className="flex items-center gap-1.5">
        <span className="truncate font-medium">{track.title}</span>
        {track.trending && <TrendingBadge />}
      </span>
      <span className="text-muted-foreground block truncate text-xs">{track.artist}</span>
    </span>
  );
}

export function MusicPicker({ post, canEdit }: { post: Pick<Doc<"posts">, "_id" | "businessId" | "audio" | "format" | "status">; canEdit: boolean }) {
  const status = useQuery(api.music.status, { businessId: post.businessId });
  const say = useRaviVoice();
  const advanced = useFeature("ajustes_avancados");
  const choose = useMutation(api.music.choose);
  const suggestAgain = useMutation(api.music.suggestAgain);
  const refresh = useAction(api.music.refreshPreviews);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const refreshed = useRef(false);

  const { audio } = post;
  const track = audio.off ? undefined : audio.ig;
  const options = audio.options ?? [];
  const editable = canEdit && post.status !== "publicado" && post.status !== "publicando" && post.status !== "rejeitado";
  const vol = volumesFor(Boolean(audio.voice));

  // A prévia do Instagram expira em ~1,5 dia: renova uma vez quando a tela abre um post antigo.
  useEffect(() => {
    if (refreshed.current || !editable || !options.length || !audio.fetchedAt) return;
    if (Date.now() - audio.fetchedAt < PREVIEW_TTL_MS) return;
    refreshed.current = true;
    void refresh({ businessId: post.businessId, postId: post._id }).catch(() => undefined);
  }, [audio.fetchedAt, editable, options.length, post._id, post.businessId, refresh]);

  // Toca junto com o vídeo pronto da prévia (mesmo play, pause e posição).
  useEffect(() => {
    const video = document.querySelector<HTMLVideoElement>(`video[data-reel-video="${post._id}"]`);
    const el = audioRef.current;
    if (!video || !el || !track?.previewUrl) return;
    video.volume = vol.video_volume / 100;
    const onPlay = () => {
      el.currentTime = video.currentTime % (el.duration || Infinity);
      void el.play().catch(() => undefined);
    };
    const onPause = () => el.pause();
    const onSeek = () => {
      el.currentTime = video.currentTime % (el.duration || Infinity);
    };
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onPause);
    video.addEventListener("seeked", onSeek);
    return () => {
      video.volume = 1;
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onPause);
      video.removeEventListener("seeked", onSeek);
    };
  }, [post._id, track?.previewUrl, vol.video_volume]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = vol.audio_volume / 100;
  }, [vol.audio_volume, track?.previewUrl]);

  if (post.format !== "reel") return null;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };

  return (
    <div className="space-y-2 rounded-xl border p-3 text-sm">
      <p className="text-muted-foreground flex items-center gap-1 text-xs">
        <Music2 className="size-3" aria-hidden="true" /> Música
      </p>

      {track ? (
        <div className="flex items-center gap-3">
          <Cover track={track} />
          <TrackLine track={track} />
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {track.previewUrl ? (
              <>
                <audio
                  ref={audioRef}
                  src={track.previewUrl}
                  preload="none"
                  loop
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                />
                <Button size="icon" variant="outline" aria-label={playing ? "Pausar a música" : "Ouvir a música"} onClick={toggle}>
                  {playing ? <Pause /> : <Play />}
                </Button>
              </>
            ) : (
              track.permalink && (
                <Button size="sm" variant="ghost" asChild>
                  <a href={track.permalink} target="_blank" rel="noreferrer">
                    <ExternalLink /> Ouvir no Instagram
                  </a>
                </Button>
              )
            )}
          </div>
        </div>
      ) : (
        <p className="flex items-center gap-2">
          <VolumeX className="text-muted-foreground size-4" aria-hidden="true" />
          {audio.off ? "Sem música: o Reel sai com o som original do vídeo." : "Som original do vídeo"}
        </p>
      )}

      {track && audio.reason && <p className="text-muted-foreground text-xs">{audio.reason}</p>}
      {track && audio.voice && <p className="text-muted-foreground text-xs">Com o personagem falando, a música fica baixinha por baixo da voz.</p>}
      {audio.pickError && !track && (
        <p className="text-xs text-amber-800">Não consegui buscar as músicas no Instagram agora.{advanced && " Confira a conexão da Página em Ajustes."}</p>
      )}
      {audio.droppedAt && <p className="text-xs text-amber-800">O Instagram não aceitou esta música na publicação, então o Reel saiu sem ela.</p>}
      {advanced && !track && !options.length && status && !status.connected && <p className="text-muted-foreground text-xs">{MUSIC_CONNECT_HINT}</p>}
      {!track && !options.length && status?.connected && editable && (
        <p className="text-muted-foreground text-xs">{say("A Nina ainda não escolheu as músicas deste Reel.")}</p>
      )}

      {editable && (options.length > 0 || status?.connected) && (
        <div className="flex flex-wrap gap-2">
          {options.length > 0 && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              <Music2 /> {track ? "Trocar música" : "Escolher música"}
            </Button>
          )}
          {track && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => choose({ businessId: post.businessId, postId: post._id, audioId: null }), "Pronto, sem música")}>
              <VolumeX /> Sem música
            </Button>
          )}
          {status?.connected && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void run(() => suggestAgain({ businessId: post.businessId, postId: post._id }), say("A Nina está procurando outras músicas"))}
            >
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Buscar outras
            </Button>
          )}
        </div>
      )}

      {open && (
        <ul className="space-y-1.5" aria-label="Opções de música">
          {options.map((o) => {
            const current = o.audioId === track?.audioId;
            return (
              <li key={o.audioId}>
                <button
                  type="button"
                  disabled={busy || current}
                  onClick={() => void run(() => choose({ businessId: post.businessId, postId: post._id, audioId: o.audioId }), `Música trocada: ${o.title}`)}
                  className={cn(
                    "hover:bg-muted/60 flex w-full items-center gap-3 rounded-lg border p-2 text-left disabled:opacity-100",
                    current && "border-primary bg-muted/40",
                  )}
                >
                  <Cover track={o} size={36} />
                  <TrackLine track={o} />
                  <span className="text-muted-foreground ml-auto shrink-0 text-xs">{current ? "Escolhida" : "Usar esta"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
