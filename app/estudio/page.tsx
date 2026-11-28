"use client";

import { useMutation, useQuery } from "convex/react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Check,
  Film,
  ImageIcon,
  Loader2,
  Music2,
  RotateCw,
  Send,
  Trash2,
  Upload,
  X,
  CalendarPlus,
  Download,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { LearningsCard } from "@/components/app/learnings-card";
import { PrincipleChips } from "@/components/app/principle-chips";
import { ReelPlayer } from "@/components/app/reel-player";
import { EditPostButton } from "@/components/studio/edit-post-button";
import { renderAndUploadSlides } from "@/components/studio/publish-slides";
import { reelTakes, useReelRender } from "@/components/studio/reel/use-reel-render";
import type { MediaSource } from "@/components/studio/render-slide";
import { SlideThumb } from "@/components/studio/slide-canvas";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime, formatDecimal } from "@/lib/agents";
import { downloadPostIcs, downloadPostText } from "@/lib/export-post";
import { TrackedLinkButton } from "@/components/app/tracked-link";
import { cn } from "@/lib/utils";
import { errorMessage, UserError } from "@/lib/errors";
import { plural } from "@/lib/plural";
import { DiaryBadge } from "@/components/app/ui-bits";
import { isDemoMediaPath } from "@/convex/lib/demoMedia";
import { useCan } from "@/hooks/use-business";
import { isFoodNiche } from "@/convex/lib/niche";

const DIARY_PREFIX = /^\s*📓\s*Baseado no diário de hoje\.?\s*/u;

// Remotion só no navegador (Player usa APIs do DOM); o bundle pesado não entra no SSR.
const ReelPreview = dynamic(() => import("@/components/studio/reel/reel-preview"), {
  ssr: false,
  loading: () => <div className="mx-auto aspect-[9/16] w-full max-w-[300px] animate-pulse rounded-2xl bg-black/80" />,
});

export default function EstudioPage() {
  return (
    <AppShell
      title="Estúdio"
      subtitle="Nada gerado por IA. Você sobe fotos e vídeos reais da casa; a Nina assiste, cataloga, escolhe os melhores trechos, roteiriza, legenda e agenda. Nada sai sem a sua aprovação."
    >
      {(business) => <Studio business={business} />}
    </AppShell>
  );
}

function Studio({ business }: { business: Doc<"businesses"> }) {
  const posts = useQuery(api.posts.list, { businessId: business._id });
  const ig = useQuery(api.instagram.latest, { businessId: business._id });
  const pending = posts?.filter((p) => p.status === "aprovacao") ?? [];
  const others = posts?.filter((p) => (p.status === "agendado" || p.status === "publicado") && p.takes.length > 0) ?? [];
  const mediaCount = useQuery(api.media.count, { businessId: business._id });
  // Biblioteca vazia: ela vem primeiro (sem mídia real a Nina não roteiriza nada). A ordem é decidida
  // uma vez, na primeira leitura: mudar no meio do envio remontaria a biblioteca e perderia o progresso.
  const [libraryFirst, setLibraryFirst] = useState<boolean | null>(null);
  if (libraryFirst === null && mediaCount !== undefined) setLibraryFirst(mediaCount.total === 0);
  return (
    <div className="space-y-6">
      {libraryFirst === true && <Library business={business} />}
      <Section
        title="Aguardando sua aprovação"
        hint="Roteiros da Nina a partir de tendências e insights"
        action={<CreatePostButton businessId={business._id} label="Novo post livre" />}
      >
        {pending.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Nenhum post esperando. Escolha uma tendência em Tendências ou uma ação de conteúdo no Plano.
          </p>
        ) : (
          <div className="space-y-6">
            {pending.map((p, i) => (
              // key com a legenda: depois de salvar no editor, o card remonta e não reverte a legenda ao aprovar.
              <PostCard
                key={`${p._id}:${p.caption}`}
                post={p}
                handle={business.ctas.instagram}
                business={business}
                ig={ig}
                autoPlay={i === 0}
              />
            ))}
          </div>
        )}
      </Section>
      <LearningsCard businessId={business._id} />
      {libraryFirst === false && <Library business={business} />}
      {others.length > 0 && (
        <Section title="Calendário" hint="Agendados e publicados">
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {others.map((p) => (
              <PostCard key={p._id} post={p} handle={business.ctas.instagram} compact ig={ig} />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

/** O que filmar primeiro: o mínimo para a Nina montar Reels e carrosséis da semana. */
// Comida ganha a lista de cozinha (burger, chapa, batata); os demais comércios, a lista geral.
const FOOD_SHOT_LIST = [
  { label: "Close do burger", hint: "foto, luz natural", icon: ImageIcon },
  { label: "Chapa", hint: "vídeo de 10 s, com som", icon: Film },
  { label: "Batata", hint: "foto saindo da fritura", icon: ImageIcon },
  { label: "Bastidor", hint: "vídeo de 10 s da montagem", icon: Film },
  { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
  { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
] as const;
const GENERAL_SHOT_LIST = [
  { label: "Produto em close", hint: "foto, luz natural", icon: ImageIcon },
  { label: "Serviço em ação", hint: "vídeo de 10 s, com som", icon: Film },
  { label: "Antes e depois", hint: "2 fotos do mesmo ângulo", icon: ImageIcon },
  { label: "Bastidor", hint: "vídeo de 10 s do preparo", icon: Film },
  { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
  { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
] as const;

async function videoDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      resolve(Number.isFinite(el.duration) ? el.duration : undefined);
      URL.revokeObjectURL(el.src);
    };
    el.onerror = () => resolve(undefined);
    el.src = URL.createObjectURL(file);
  });
}

function Library({ business }: { business: Doc<"businesses"> }) {
  const food = isFoodNiche(business.niche);
  const media = useQuery(api.media.list, { businessId: business._id });
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const create = useMutation(api.media.create);
  const remove = useMutation(api.media.remove);
  const reanalyze = useMutation(api.media.reanalyze);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files];
    setUploading(list.length);
    for (const file of list) {
      try {
        if (file.size > 18 * 1024 * 1024) throw new Error(`${file.name}: acima de 18 MB`);
        const url = await generateUploadUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        const { storageId } = await res.json();
        const durationSec = file.type.startsWith("video/") ? await videoDuration(file) : undefined;
        await create({ businessId: business._id, storageId, filename: file.name, contentType: file.type, durationSec });
      } catch (error) {
        toast.error(errorMessage(error, "Não deu para enviar o arquivo agora. Tente de novo."));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  return (
    <Section
      title="Biblioteca da casa"
      hint={`Fotos e vídeos reais. A Nina assiste cada arquivo e marca ${food ? "pratos" : "produtos"}, cenas e qualidade.`}
      action={
        <>
          <input
            ref={input}
            type="file"
            accept="image/*,video/*"
            multiple
            className="hidden"
            onChange={(e) => upload(e.target.files)}
            data-testid="media-input"
          />
          <Button variant="outline" size="sm" onClick={() => input.current?.click()} disabled={uploading > 0}>
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploading > 0 ? `Enviando ${uploading}…` : "Subir mídia"}
          </Button>
        </>
      }
    >
      {media === undefined ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-busy="true" aria-label="Carregando biblioteca">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-xl" />
          ))}
        </div>
      ) : media.length === 0 ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void upload(e.dataTransfer.files);
          }}
          className="rounded-xl border-2 border-dashed p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start gap-4">
            <span className="bg-ember-soft text-ember grid size-11 shrink-0 place-items-center rounded-full" aria-hidden="true">
              <Upload className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg leading-tight">Comece com 6 fotos e 2 vídeos curtos</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                Gravado no celular, na vertical, já serve. A Nina só usa mídia real da casa: nada {food ? "de comida feita" : "gerado"} por IA.
              </p>
            </div>
            <Button
              className="bg-ember hover:bg-ember/90 w-full text-white max-md:min-h-11 sm:w-auto"
              onClick={() => input.current?.click()}
              disabled={uploading > 0}
            >
              {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />}{" "}
              {uploading > 0 ? `Enviando ${uploading}…` : "Escolher fotos e vídeos"}
            </Button>
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {(food ? FOOD_SHOT_LIST : GENERAL_SHOT_LIST).map(({ label, hint, icon: Icon }) => (
              <li key={label} className="bg-muted/50 flex items-start gap-2 rounded-lg px-3 py-2">
                <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted-foreground block text-xs">{hint}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-3 text-xs">Ou arraste os arquivos para cá · até 18 MB por arquivo.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {media?.map((m) => (
            <figure key={m._id} className="group bg-card relative overflow-hidden rounded-xl border">
              <div className="relative aspect-[4/5] bg-stone-900">
                {m.url &&
                  (m.kind === "video" ? (
                    <video src={`${m.url}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.url} alt={m.description ?? m.filename} className="h-full w-full object-cover" />
                  ))}
                <span className="absolute top-1.5 left-1.5 rounded bg-black/55 p-1 text-white">
                  {m.kind === "video" ? <Film className="size-3" /> : <ImageIcon className="size-3" />}
                </span>
                {m.quality !== undefined && (
                  <span className="absolute top-1.5 right-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                    {m.quality.toFixed(0)}/10
                  </span>
                )}
                {isDemoMediaPath(m.publicPath) && (
                  <span
                    className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
                    title="Foto real de banco de imagens aberto (não é do negócio). Créditos em /demo-media/CREDITS.md"
                  >
                    Banco de imagens
                  </span>
                )}
                {(m.status === "pendente" || m.status === "analisando") && (
                  <div className="absolute inset-0 grid place-items-center bg-black/50 text-xs text-white">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="size-3.5 animate-spin" /> Nina assistindo…
                    </span>
                  </div>
                )}
                <div className="absolute right-1.5 bottom-1.5 flex gap-1 group-focus-within:flex sm:hidden sm:group-hover:flex">
                  <button
                    className="rounded bg-black/60 p-1.5 text-white"
                    title="Reanalisar"
                    aria-label={`Pedir para a Nina reanalisar ${m.filename}`}
                    onClick={() => reanalyze({ mediaId: m._id })}
                  >
                    <RotateCw className="size-3" />
                  </button>
                  <button
                    className="rounded bg-black/60 p-1.5 text-white"
                    title="Remover"
                    aria-label={`Remover ${m.filename}`}
                    onClick={() => remove({ mediaId: m._id })}
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>
              <figcaption className="p-2 text-[11px]">
                {m.status === "erro" ? (
                  <span className="text-destructive flex gap-1">
                    <AlertCircle className="size-3 shrink-0" /> {m.error}
                  </span>
                ) : (
                  <>
                    <p className="line-clamp-2">{m.description ?? m.filename}</p>
                    <p className="text-muted-foreground mt-1 line-clamp-2">{m.tags?.join(" · ")}</p>
                  </>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </Section>
  );
}

type PostRow = NonNullable<ReturnType<typeof useQuery<typeof api.posts.list>>>[number];

const STATUS_LABEL: Record<string, string> = {
  aprovacao: "Aguardando aprovação",
  agendado: "Agendado",
  publicado: "Publicado",
  rejeitado: "Rejeitado",
  rascunho: "Rascunho",
};

const ORIGIN_LABEL: Record<string, string> = { tendencia: "Tendência", insight: "Insight", manual: "Livre" };
const FORMAT_LABEL: Record<string, string> = { reel: "Reel", carrossel: "Carrossel", foto: "Foto" };
const CHANNEL_LABEL: Record<string, string> = { whatsapp: "WhatsApp", ifood: "iFood", instagram: "Instagram" };

type IgState = { connected: boolean; autoPublish: boolean } | undefined;

function PostCard({
  post,
  compact,
  handle,
  business,
  ig,
  autoPlay,
}: {
  post: PostRow;
  /** Só o primeiro Reel da fila toca sozinho (vários players ao mesmo tempo pesam no aparelho). */
  autoPlay?: boolean;
  compact?: boolean;
  handle?: string;
  business?: Doc<"businesses">;
  ig?: IgState;
}) {
  const approve = useMutation(api.posts.approve);
  const setSlideImages = useMutation(api.posts.setSlideImages);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const media = useQuery(api.media.list, post.slides?.length ? { businessId: post.businessId } : "skip");
  // Feed (foto/carrossel) com slides do editor: publica as imagens dos slides; Reel segue no vídeo.
  const feedSlides = post.format !== "reel" && post.slides?.length ? post.slides : null;
  const sources = useMemo(() => {
    const map = new Map<string, MediaSource>();
    for (const t of post.takes) map.set(t.mediaId, { url: t.url, kind: t.kind });
    for (const m of media ?? []) map.set(m._id, { url: m.url, kind: m.kind });
    return map;
  }, [media, post.takes]);
  const reject = useMutation(api.posts.reject);
  const reelProps = useMemo(
    () => ({ takes: reelTakes(post.takes), hook: post.hook, cta: post.cta.text, handle }),
    [post.takes, post.hook, post.cta.text, handle],
  );
  const reel = useReelRender(post._id, reelProps);
  const isReel = post.format === "reel";
  const canPublish = useCan("conteudo_publicar");
  const canCreate = useCan("conteudo_criar");
  const reelReady = isReel && post.render.status === "pronto" && Boolean(post.render.url);
  const publishNow = useMutation(api.posts.publishNow);
  const updateDraft = useMutation(api.posts.updateDraft);
  const [caption, setCaption] = useState(post.caption);
  const dirty = caption !== post.caption;
  const [busy, setBusy] = useState(false);
  const [mountedAt] = useState(() => Date.now());
  const captionId = useId();
  // B prefixa o motivo com "📓 Baseado no diário de hoje." quando o roteiro usou o diário: vira selo, não texto.
  const diary = Boolean(post.usedDiary) || DIARY_PREFIX.test(post.rationale);
  const rationale = post.rationale.replace(DIARY_PREFIX, "").trim();
  const warning = rationale.startsWith("⚠️");

  async function run(task: () => Promise<unknown>, success?: string) {
    setBusy(true);
    try {
      await task();
      if (success) toast.success(success);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={cn("grid min-w-0 gap-5", compact ? "grid-cols-[110px_1fr] sm:grid-cols-[140px_1fr]" : "md:grid-cols-[240px_1fr]")}>
      <div>
        {feedSlides ? (
          <div className="relative mx-auto w-full max-w-[300px]">
            <SlideThumb
              slide={feedSlides[0]}
              aspect={post.aspect ?? "4:5"}
              media={feedSlides[0].mediaId ? sources.get(feedSlides[0].mediaId) : undefined}
              className="rounded-2xl"
            />
            {feedSlides.length > 1 && (
              <span className="absolute top-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white tabular-nums">
                1/{feedSlides.length}
              </span>
            )}
          </div>
        ) : post.render.status === "pronto" && post.render.url ? (
          <video src={post.render.url} controls className="mx-auto aspect-[9/16] w-full max-w-[300px] rounded-2xl bg-black" />
        ) : isReel ? (
          <ReelPreview {...reelProps} compact={compact} autoPlay={autoPlay} />
        ) : (
          <ReelPlayer
            takes={post.takes}
            hook={compact ? "" : post.hook}
            cta={post.cta.text}
            handle={handle}
            audio={post.audio.name}
            compact={compact}
            still={post.format === "foto"}
          />
        )}
      </div>
      <div className="min-w-0">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 font-medium",
              post.status === "publicado"
                ? "bg-emerald-50 text-emerald-800"
                : post.status === "agendado"
                  ? "bg-sky-50 text-sky-800"
                  : post.status === "rejeitado"
                    ? "bg-stone-100"
                    : "bg-amber-50 text-amber-900",
            )}
          >
            {STATUS_LABEL[post.status]}
            {post.status === "publicado" && post.publishMode === "simulado" && " (simulado)"}
            {post.status === "publicado" && post.publishMode === "instagram" && " no Instagram"}
          </span>
          <span className="text-muted-foreground">{FORMAT_LABEL[post.format] ?? post.format}</span>
          <span className="text-muted-foreground">· Origem: {ORIGIN_LABEL[post.origin] ?? post.origin}</span>
          {diary && <DiaryBadge />}
        </div>
        <h3 className="font-display text-xl leading-tight">{post.title}</h3>
        {!compact && (
          <>
            {!warning && rationale && <p className="text-muted-foreground mt-1 text-sm italic">“{rationale}”</p>}
            {post.formatPlan && <FormatWhy plan={post.formatPlan} />}
            <PrincipleChips ids={post.principles} />
            <div className={cn("mt-3 grid gap-2 text-sm", post.format === "foto" ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
              <Info label="Gancho (3s)" value={post.hook} />
              <Info label={`Chamada · ${CHANNEL_LABEL[post.cta.channel.toLowerCase()] ?? post.cta.channel}`} value={post.cta.text} />
              {/* Foto não tem som: áudio só para Reel e carrossel. */}
              {post.format !== "foto" && (
                <Info
                  label="Áudio"
                  value={`${post.audio.kind === "em_alta" ? "Em alta" : post.audio.kind === "original" ? "Original" : "Royalty-free"}: ${post.audio.name}`}
                  icon={<Music2 className="size-3" />}
                />
              )}
            </div>
            <label htmlFor={captionId} className="text-muted-foreground mt-3 block text-xs">
              Legenda (pode editar antes de aprovar)
            </label>
            <textarea
              id={captionId}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={5}
              className="bg-background focus-visible:ring-ring/40 mt-1 w-full rounded-lg border p-2.5 text-sm outline-none focus-visible:ring-2"
            />
            <p className="text-muted-foreground text-xs">{post.hashtags.join(" ")}</p>
            <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span className="flex items-center gap-1">
                <CalendarClock className="size-3" /> {formatDateTime(post.scheduledFor)}
              </span>
              {post.deadline && <span>prazo da tendência: {formatDateTime(post.deadline)}</span>}
              <span>
                {post.format === "reel"
                  ? `${plural(post.takes.length, "corte", "cortes")} da biblioteca · ${formatDecimal(post.takes.reduce((s, t) => s + (t.end - t.start), 0))} s`
                  : `${plural(post.takes.length, "foto", "fotos")} da biblioteca`}
              </span>
            </div>
          </>
        )}
        {compact && (
          <p className="text-muted-foreground mt-1 text-xs">
            {post.status === "publicado" && post.publishedAt
              ? `publicado ${formatDateTime(post.publishedAt)}`
              : formatDateTime(post.scheduledFor)}
          </p>
        )}
        {compact && post.metrics && (
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-muted-foreground">Alcance</dt>
            <dd className="text-right tabular-nums">{post.metrics.reach.toLocaleString("pt-BR")}</dd>
            <dt className="text-muted-foreground">Curtidas</dt>
            <dd className="text-right tabular-nums">{post.metrics.likes.toLocaleString("pt-BR")}</dd>
            <dt className="text-muted-foreground">Salvamentos</dt>
            <dd className="text-right tabular-nums">{post.metrics.saves.toLocaleString("pt-BR")}</dd>
            <dt className="text-muted-foreground">Cliques no WhatsApp{post.metrics.source === "simulado" ? " (simulado)" : ""}</dt>
            <dd className="text-right tabular-nums">{post.metrics.whatsappClicks.toLocaleString("pt-BR")}</dd>
            {post.realWhatsappClicks !== null && (
              <>
                <dt className="text-basil font-medium">Cliques reais (link)</dt>
                <dd className="text-basil text-right font-medium tabular-nums">{post.realWhatsappClicks.toLocaleString("pt-BR")}</dd>
              </>
            )}
            {post.metrics.source === "simulado" && (
              <dd className="text-muted-foreground col-span-2 text-[10px]">métricas simuladas · Instagram não conectado</dd>
            )}
          </dl>
        )}
        {post.render.status !== "preview" && (
          <p className={cn("mt-2 text-xs", post.render.status === "erro" ? "text-destructive" : "text-muted-foreground")}>
            Render {post.render.provider}: {post.render.status} {post.render.error}
          </p>
        )}
        {(post.status === "agendado" || post.status === "publicado") && post.cta.channel.toLowerCase() === "whatsapp" && (
          <div className="mt-3">
            <TrackedLinkButton businessId={post.businessId} postId={post._id} existing={post.trackedLink} />
          </div>
        )}
        {post.publishBlock && (
          <div role="alert" className="mt-3 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>{post.publishBlock.reason}</p>
          </div>
        )}
        {post.status === "agendado" && ig?.connected && !ig.autoPublish && post.scheduledFor < mountedAt && (
          <p className="mt-2 text-xs text-amber-800">
            O horário chegou e a publicação automática está desligada: clique em “Publicar agora” (ou ligue em Negócio).
          </p>
        )}
        {warning && !compact && (
          <div role="alert" className="mt-4 flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p>{rationale.replace(/^⚠️\s*/, "")}</p>
          </div>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {post.status === "aprovacao" && canPublish && (
            <>
              <Button
                className="bg-basil hover:bg-basil/90 text-white"
                disabled={busy}
                onClick={() =>
                  run(
                    async () => {
                      if (dirty) await updateDraft({ postId: post._id, caption });
                      // Reel: gera o MP4 no navegador antes de aprovar (com Instagram conectado é obrigatório).
                      if (isReel && !reelReady) {
                        const ok = await reel.render();
                        if (!ok && ig?.connected) throw new UserError("Sem o vídeo gerado o Reel não publica. Tente de novo ou use o Chrome do computador.");
                      }
                      // Gera os JPEGs dos slides ANTES de aprovar: a publicação nunca roda sem as imagens.
                      if (feedSlides) {
                        try {
                          const ids = await renderAndUploadSlides(
                            feedSlides,
                            post.aspect ?? "4:5",
                            (s) => (s.mediaId ? sources.get(s.mediaId) : undefined),
                            () => generateUploadUrl(),
                          );
                          await setSlideImages({ postId: post._id, storageIds: ids });
                        } catch {
                          if (ig?.connected) throw new UserError("Não consegui gerar as imagens dos slides. Tente aprovar de novo.");
                          toast.warning("Imagens dos slides não geradas (só importa ao publicar no Instagram real).");
                        }
                      }
                      await approve({ postId: post._id });
                    },
                    `Aprovado e agendado para ${formatDateTime(post.scheduledFor)}`,
                  )
                }
              >
                {busy ? <Loader2 className="animate-spin" /> : <Check />} Aprovar e agendar
              </Button>
              {dirty && (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => run(() => updateDraft({ postId: post._id, caption }), "Legenda salva")}
                >
                  Salvar legenda
                </Button>
              )}
              <Button variant="ghost" disabled={busy} onClick={() => run(() => reject({ postId: post._id }), "Post rejeitado")}>
                <X /> Rejeitar
              </Button>
              {business && <EditPostButton post={post} business={business} />}
            </>
          )}
          {post.status === "aprovacao" && !canPublish && canCreate && business && <EditPostButton post={post} business={business} />}
          {post.status === "aprovacao" && !canPublish && (
            <p className="text-muted-foreground self-center text-xs">Aprovar e publicar fica com quem tem esse papel na equipe.</p>
          )}
          {isReel && canCreate && (post.status === "aprovacao" || post.status === "agendado") && (
            <Button size="sm" variant="outline" disabled={busy || reel.progress !== null} onClick={() => void reel.render()}>
              {reel.progress !== null ? <Loader2 className="animate-spin" /> : <Film />}
              {reel.progress !== null ? `Gerando ${Math.round(reel.progress * 100)}%` : reelReady ? "Gerar vídeo de novo" : "Gerar vídeo"}
            </Button>
          )}
          {post.status === "agendado" && canPublish && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => run(() => publishNow({ postId: post._id }), "Publicação enviada")}
            >
              {busy ? <Loader2 className="animate-spin" /> : <Send />} Publicar agora
            </Button>
          )}
          {post.takes.length > 0 && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => downloadPostText(post, handle ?? "Bora Comer")}
                aria-label="Baixar legenda e cortes"
              >
                <Download /> Legenda e cortes
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => downloadPostIcs(post, handle ?? "Bora Comer")}
                aria-label="Adicionar à agenda"
              >
                <CalendarPlus /> Agenda (.ics)
              </Button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

function Info({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div className="bg-muted/60 rounded-lg p-2.5">
      <p className="text-muted-foreground flex items-center gap-1 text-[11px]">
        {icon}
        {label}
      </p>
      <p className="mt-0.5 text-sm">{value}</p>
    </div>
  );
}

const OBJECTIVE_BADGE: Record<string, { label: string; cls: string }> = {
  alcance: { label: "Alcançar gente nova", cls: "bg-orange-50 text-orange-900" },
  engajamento: { label: "Engajar quem já segue", cls: "bg-fuchsia-50 text-fuchsia-900" },
  venda: { label: "Vender hoje", cls: "bg-emerald-50 text-emerald-900" },
};

/** Por que a Nina escolheu este formato (funil do Instagram) e o que fazer fora da API. */
function FormatWhy({ plan }: { plan: { objective: string; reason: string; suggestions: string[]; trialReel: boolean } }) {
  const badge = OBJECTIVE_BADGE[plan.objective];
  const reason = plan.reason.replace(/^Objetivo:[^→]*→\s*/, "");
  return (
    <div className="bg-muted/40 mt-2 rounded-lg px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {badge && <span className={cn("rounded-full px-2 py-0.5 font-medium", badge.cls)}>🎯 {badge.label}</span>}
        {plan.trialReel && <span className="rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-900">Reel de teste</span>}
      </div>
      <p className="text-muted-foreground mt-1">Formato: {reason}</p>
      {plan.suggestions.length > 0 && (
        <ul className="text-muted-foreground mt-1 list-disc pl-4">
          {plan.suggestions.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
