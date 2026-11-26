"use client";

import { useMutation, useQuery } from "convex/react";
import { AlertCircle, CalendarClock, Check, Film, ImageIcon, Loader2, Music2, RotateCw, Send, Trash2, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { ReelPlayer } from "@/components/app/reel-player";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/agents";
import { cn } from "@/lib/utils";

export default function EstudioPage() {
  return (
    <AppShell
      title="Estúdio"
      subtitle="Sem comida feita por IA. Você sobe fotos e vídeos reais da casa; a Nina assiste, cataloga, escolhe os melhores trechos, roteiriza, legenda e agenda. Nada sai sem a sua aprovação."
    >
      {(business) => <Studio business={business} />}
    </AppShell>
  );
}

function Studio({ business }: { business: Doc<"businesses"> }) {
  const posts = useQuery(api.posts.list, { businessId: business._id });
  const pending = posts?.filter((p) => p.status === "aprovacao") ?? [];
  const others = posts?.filter((p) => p.status === "agendado" || p.status === "publicado") ?? [];
  return (
    <div className="space-y-6">
      <Library business={business} />
      <Section
        title="Aguardando sua aprovação"
        hint="Roteiros da Nina a partir de tendências e insights"
        action={<CreatePostButton businessId={business._id} label="Novo post livre" />}
      >
        {pending.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Nenhum post esperando. Escolha uma tendência no Radar ou uma ação de conteúdo no Plano.
          </p>
        ) : (
          <div className="space-y-6">
            {pending.map((p) => (
              <PostCard key={p._id} post={p} />
            ))}
          </div>
        )}
      </Section>
      {others.length > 0 && (
        <Section title="Calendário" hint="Agendados e publicados">
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {others.map((p) => (
              <PostCard key={p._id} post={p} compact />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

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
        toast.error((error as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  return (
    <Section
      title="Biblioteca da casa"
      hint="Fotos e vídeos reais. A Nina (Gemini) assiste cada arquivo e marca pratos, cenas e qualidade."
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
      {media?.length === 0 ? (
        <button
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void upload(e.dataTransfer.files);
          }}
          className="hover:bg-muted/50 grid w-full place-items-center rounded-xl border-2 border-dashed py-12 text-center text-sm"
        >
          <Upload className="text-muted-foreground mb-2 size-6" />
          Arraste fotos e vídeos da cozinha, do salão e dos pratos
          <span className="text-muted-foreground text-xs">Vertical, até 18 MB por arquivo · gravações de celular são perfeitas</span>
        </button>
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
                {(m.status === "pendente" || m.status === "analisando") && (
                  <div className="absolute inset-0 grid place-items-center bg-black/50 text-xs text-white">
                    <span className="flex items-center gap-1.5">
                      <Loader2 className="size-3.5 animate-spin" /> Nina assistindo…
                    </span>
                  </div>
                )}
                <div className="absolute right-1.5 bottom-1.5 hidden gap-1 group-hover:flex">
                  <button className="rounded bg-black/60 p-1 text-white" title="Reanalisar" onClick={() => reanalyze({ mediaId: m._id })}>
                    <RotateCw className="size-3" />
                  </button>
                  <button className="rounded bg-black/60 p-1 text-white" title="Remover" onClick={() => remove({ mediaId: m._id })}>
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

function PostCard({ post, compact }: { post: PostRow; compact?: boolean }) {
  const approve = useMutation(api.posts.approve);
  const reject = useMutation(api.posts.reject);
  const publishNow = useMutation(api.posts.publishNow);
  const updateDraft = useMutation(api.posts.updateDraft);
  const [caption, setCaption] = useState(post.caption);
  const dirty = caption !== post.caption;

  return (
    <article className={cn("grid gap-5", compact ? "grid-cols-[140px_1fr]" : "md:grid-cols-[240px_1fr]")}>
      <div>
        {post.render.status === "pronto" && post.render.url ? (
          <video src={post.render.url} controls className="aspect-[9/16] w-full rounded-2xl bg-black" />
        ) : (
          <ReelPlayer takes={post.takes} hook={compact ? "" : post.hook} cta={post.cta.text} />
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
          </span>
          <span className="text-muted-foreground uppercase">{post.format}</span>
          <span className="text-muted-foreground">· origem: {post.origin}</span>
        </div>
        <h3 className="font-display text-xl leading-tight">{post.title}</h3>
        {!compact && (
          <>
            <p className="text-muted-foreground mt-1 text-sm italic">“{post.rationale}”</p>
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <Info label="Gancho (3s)" value={post.hook} />
              <Info label={`CTA · ${post.cta.channel}`} value={post.cta.text} />
              <Info
                label="Áudio"
                value={`${post.audio.kind === "em_alta" ? "Em alta" : post.audio.kind === "original" ? "Original" : "Royalty-free"}: ${post.audio.name}`}
                icon={<Music2 className="size-3" />}
              />
            </div>
            <label className="text-muted-foreground mt-3 block text-xs">Legenda</label>
            <textarea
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
                {post.takes.length} cortes da biblioteca · {post.takes.reduce((s, t) => s + (t.end - t.start), 0).toFixed(1)}s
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
        {post.render.status !== "preview" && (
          <p className={cn("mt-2 text-xs", post.render.status === "erro" ? "text-destructive" : "text-muted-foreground")}>
            Render {post.render.provider}: {post.render.status} {post.render.error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {post.status === "aprovacao" && (
            <>
              <Button
                className="bg-basil hover:bg-basil/90 text-white"
                onClick={async () => {
                  if (dirty) await updateDraft({ postId: post._id, caption });
                  await approve({ postId: post._id });
                  toast.success(`Aprovado e agendado para ${formatDateTime(post.scheduledFor)}`);
                }}
              >
                <Check /> Aprovar e agendar
              </Button>
              {dirty && (
                <Button variant="outline" onClick={() => updateDraft({ postId: post._id, caption })}>
                  Salvar legenda
                </Button>
              )}
              <Button variant="ghost" onClick={() => reject({ postId: post._id })}>
                <X /> Rejeitar
              </Button>
            </>
          )}
          {post.status === "agendado" && (
            <Button size="sm" variant="outline" onClick={() => publishNow({ postId: post._id })}>
              <Send /> Publicar agora
            </Button>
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
