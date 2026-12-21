"use client";

// Música do Instagram no Reel (Audio API oficial): a Nina sugere, o dono busca, ouve, troca ou tira.
// A música não entra no MP4: o Instagram mistura na hora de publicar, então trocar não pede vídeo novo.
// A prévia toca junto com o vídeo pronto (mesmo play/pause) e no volume que vai ao ar.
import { useAction, useMutation, useQuery } from "convex/react";
import { Check, ExternalLink, Loader2, Music2, Pause, Play, Search, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { volumesFor, type IgTrack } from "@/convex/lib/music";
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
  const choose = useMutation(api.music.choose);
  const usarDaBusca = useAction(api.music.usarDaBusca);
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

  if (post.format !== "reel" || (!status?.connected && !track)) return null;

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
    <section className="min-w-0 space-y-3 rounded-2xl border p-4 text-base" aria-label="Música">
      <h3 className="flex items-center gap-2 font-medium">
        <Music2 className="size-4" aria-hidden="true" /> Música
      </h3>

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

      {track && audio.voice && <p className="text-muted-foreground text-sm">A música fica baixinha por baixo da voz.</p>}
      {audio.droppedAt && <p className="text-sm text-amber-800">O Instagram não aceitou esta música na publicação, então o vídeo saiu sem ela.</p>}

      {editable && status?.connected && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <Music2 /> {track ? "Trocar a música" : "Escolher música"}
          </Button>
          {track && (
            <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void run(() => choose({ businessId: post.businessId, postId: post._id, audioId: null }), "Pronto, sem música")}>
              <VolumeX /> Tirar a música
            </Button>
          )}
        </div>
      )}

      {open && (
        <BuscaMusica
          post={post}
          sugeridas={options}
          atual={track?.audioId}
          onUsar={(audioId, termo) => {
            // As sugeridas já estão no post: não precisa perguntar de novo ao Instagram.
            const { businessId, _id: postId } = post;
            return options.some((o) => o.audioId === audioId) ? choose({ businessId, postId, audioId }) : usarDaBusca({ businessId, postId, audioId, termo });
          }}
          onPronto={() => setOpen(false)}
        />
      )}
    </section>
  );
}

/**
 * Busca no acervo do Instagram, com as em alta na abertura. Um toque ouve e já escolhe: a última tocada fica no post.
 */
function BuscaMusica({
  post,
  sugeridas,
  atual,
  onUsar,
  onPronto,
}: {
  post: Pick<Doc<"posts">, "_id" | "businessId">;
  sugeridas: IgTrack[];
  atual?: string;
  onUsar: (audioId: string, termo: string) => Promise<unknown>;
  onPronto: () => void;
}) {
  const buscar = useAction(api.music.buscar);
  const [termo, setTermo] = useState("");
  const [lista, setLista] = useState<IgTrack[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tocando, setTocando] = useState<string | null>(null);
  // A ordem fica parada: a escolhida subindo para o topo trocaria a música debaixo do dedo.
  const [sugeridasNaAbertura] = useState(sugeridas);
  /** Escolha ainda sendo guardada; depois vale a do post. */
  const [guardando, setGuardando] = useState<string | null>(null);
  const querida = useRef<string | null>(null);
  const buscaDaEscolha = useRef("");
  const salvando = useRef(false);
  const escolhida = guardando ?? atual;
  const som = useRef<HTMLAudioElement>(null);
  const pedido = useRef(0);

  useEffect(() => {
    const n = ++pedido.current;
    const espera = setTimeout(
      () => {
        buscar({ businessId: post.businessId, postId: post._id, termo }).then(
          (r) => {
            if (n !== pedido.current) return;
            setErro(null);
            setLista(r);
          },
          (e: unknown) => {
            if (n !== pedido.current) return;
            setErro(errorMessage(e, "Não consegui buscar agora. Tente de novo."));
            setLista([]);
          },
        );
      },
      termo ? 450 : 0,
    );
    return () => clearTimeout(espera);
  }, [buscar, post._id, post.businessId, termo]);

  /** Um pedido por vez, sempre com a última tocada: resposta atrasada não troca a escolha. */
  const guardar = async (audioId: string) => {
    buscaDaEscolha.current = termo;
    querida.current = audioId;
    setGuardando(audioId);
    setErro(null);
    if (salvando.current) return;
    salvando.current = true;
    let feita: string | null = null;
    try {
      while (querida.current !== feita) {
        const vez: string | null = querida.current;
        if (!vez) break;
        try {
          await onUsar(vez, buscaDaEscolha.current);
        } catch (e) {
          // Trocou de música no meio: o erro da anterior não importa mais.
          if (querida.current === vez) {
            som.current?.pause();
            setErro(errorMessage(e, "Não consegui guardar essa música. Toque de novo."));
          }
        }
        feita = vez;
      }
    } finally {
      salvando.current = false;
      setGuardando(null);
    }
  };
  const tocar = (m: IgTrack) => {
    const el = som.current;
    const jaToca = tocando === m.audioId;
    if (m.audioId !== escolhida) void guardar(m.audioId);
    else if (jaToca) return el?.pause();
    if (!el || jaToca) return;
    if (!m.previewUrl) return el.pause();
    el.src = m.previewUrl;
    setTocando(m.audioId);
    void el.play().catch(() => setTocando((t) => (t === m.audioId ? null : t)));
  };
  const faixas = termo.trim() ? (lista ?? []) : [...sugeridasNaAbertura, ...(lista ?? []).filter((m) => !sugeridasNaAbertura.some((s) => s.audioId === m.audioId))];

  return (
    <div className="space-y-3">
      {/* Trocar de música também pausa a anterior: só some o "tocando" se nada voltou a tocar. */}
      <audio ref={som} onPause={(e) => e.currentTarget.paused && setTocando(null)} onEnded={() => setTocando(null)} />
      <p>Toque para ouvir. A última que você tocar fica no post.</p>
      <label className="relative block">
        <span className="sr-only">Buscar música ou artista</span>
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2" aria-hidden="true" />
        <Input
          type="search"
          value={termo}
          maxLength={80}
          placeholder="Buscar música ou artista"
          onChange={(e) => {
            setTermo(e.target.value);
            setLista(null);
          }}
          className="min-h-12 rounded-full pl-10 text-base md:text-base"
        />
      </label>
      {erro && (
        <p role="alert" className="text-destructive text-sm">
          {erro}
        </p>
      )}
      <ul className="max-h-96 space-y-1 overflow-y-auto" aria-label={termo.trim() ? "Músicas encontradas" : "Sugestões e músicas em alta"} aria-busy={lista === null}>
        {faixas.map((m) => (
          <li key={m.audioId}>
            <button
              type="button"
              aria-pressed={m.audioId === escolhida}
              className={cn(
                "focus-visible:ring-ring/60 flex min-h-14 w-full min-w-0 items-center gap-3 rounded-xl border-2 border-transparent p-2 text-left outline-none focus-visible:ring-2",
                m.audioId === escolhida && "border-basil bg-basil/10",
              )}
              aria-label={`${m.title}, ${m.artist}`}
              onClick={() => tocar(m)}
            >
              <span className="relative shrink-0">
                <Cover track={m} />
                {m.previewUrl && (
                  <span className="absolute inset-0 grid place-items-center rounded-md bg-black/35 text-white" aria-hidden="true">
                    {tocando === m.audioId ? <Pause className="size-5" /> : <Play className="size-5" />}
                  </span>
                )}
              </span>
              <TrackLine track={m} />
              {m.audioId === escolhida && (
                <span className="text-basil ml-auto flex shrink-0 items-center gap-1 text-sm font-medium">
                  <Check className="size-5" aria-hidden="true" /> Escolhida
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {lista === null && (
        <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Buscando…
        </p>
      )}
      {lista?.length === 0 && !erro && termo.trim() && <p className="text-muted-foreground text-sm">Não achei essa. Tente o nome do artista.</p>}
      <Button className="min-h-12 w-full text-base" disabled={guardando !== null} onClick={onPronto}>
        {guardando !== null && <Loader2 className="animate-spin" aria-hidden="true" />} {guardando !== null ? "Guardando…" : escolhida ? "Pronto, usar esta" : "Fechar"}
      </Button>
    </div>
  );
}
