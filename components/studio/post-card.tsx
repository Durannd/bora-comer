"use client";

import { AlertCircle, AlertTriangle, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Doc } from "@/convex/_generated/dataModel";
import { publicInstagramHandle } from "@/convex/lib/publicPage";
import { plainReason } from "@/convex/lib/postReason";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { formatDateTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { ApagarPost } from "./apagar-post";
import { avisoDo, FORMAT_LABEL, StatusBadge, type IgState, type PostRow } from "./post-meta";
import { PostPreview, PostThumb } from "./post-media";
import { isPromiseBlockedPost } from "./promise-block-actions";
import { usePostActions, type PostActions } from "./use-post-actions";

type ItemProps = {
  post: PostRow;
  business: Doc<"businesses">;
  ig: IgState;
  /** Abre a janela do post (?post=). */
  onOpen: () => void;
  /** card: grade da fila · featured: primeiro da fila, com a prévia ao vivo · chip: calendário. */
  variant: "card" | "featured" | "chip";
};

export function PostItem({ post, business, ig, onOpen, variant }: ItemProps) {
  const handle = publicInstagramHandle(ig?.latest?.username, business.ctas.instagram) ?? undefined;
  const a = usePostActions(post, { ig, handle, brandKit: business.brandKit });
  return variant === "chip" ? <PostChip a={a} onOpen={onOpen} /> : <PostCardView a={a} featured={variant === "featured"} onOpen={onOpen} />;
}

/** Um aviso por vez: o que impede de postar vem antes do que só pede atenção. */
function Aviso({ a }: { a: PostActions }) {
  const { post } = a;
  const say = useRaviVoice();
  const block = isPromiseBlockedPost(post) ? "Tem uma informação para você confirmar." : post.publishBlock?.reason;
  const aviso = post.status === "aprovacao" ? avisoDo(post) : null;
  const text = block ?? (aviso ? say(aviso) : a.overdueManual ? "O horário passou e ele ainda não saiu." : null);
  if (!text) return null;
  const Icon = block ? AlertCircle : AlertTriangle;
  return (
    <p className={cn("flex items-start gap-1.5 text-sm", block ? "text-red-800" : "text-amber-900")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", block ? "text-red-600" : "text-amber-600")} aria-hidden="true" />
      <span className="line-clamp-3">{text}</span>
    </p>
  );
}

const BOTAO: Partial<Record<PostRow["status"], string>> = { aprovacao: "Ver e postar", agendado: "Ver ou mudar", aprovado: "Pegar a foto e o texto" };

function PostCardView({ a, featured, onOpen }: { a: PostActions; featured: boolean; onOpen: () => void }) {
  const { post } = a;
  const canPublish = useCan("conteudo_publicar");
  const reason = plainReason(post);
  const esperando = post.status === "aprovacao";
  return (
    <article
      className={cn(
        "bg-card grid min-w-0 gap-3 rounded-2xl border p-3",
        featured ? "sm:col-span-2 sm:grid-cols-[minmax(0,220px)_1fr] sm:gap-5 sm:p-4" : "grid-cols-[6.5rem_1fr] sm:grid-cols-1",
      )}
    >
      {featured ? (
        // Só o destaque monta a prévia ao vivo (e só ele toca sozinho); os demais são imagem estática.
        <div className="mx-auto w-full max-w-[220px]">
          <PostPreview a={a} autoPlay />
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          className="focus-visible:ring-ring/60 self-start overflow-hidden rounded-xl outline-none focus-visible:ring-2"
          // O nome acessível começa pelo texto visível do selo, como pede o WCAG 2.5.3.
          aria-label={`${FORMAT_LABEL[post.format] ?? post.format}: abrir ${post.title}`}
        >
          <PostThumb a={a} className="w-full sm:max-h-80" />
        </button>
      )}
      <div className="flex min-w-0 flex-col gap-2">
        {!esperando && <StatusBadge post={post} className="self-start" />}
        <h3 className={cn("font-display leading-tight", featured ? "text-xl" : "line-clamp-2 text-base")}>{post.title}</h3>
        {featured && reason && <p className="text-muted-foreground line-clamp-3 text-base">{reason}</p>}
        {(post.status === "agendado" || post.status === "publicado") && (
          <p className="text-muted-foreground flex items-center gap-1 text-sm">
            <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
            {post.status === "agendado" ? `sai ${formatDateTime(post.scheduledFor)}` : formatDateTime(post.publishedAt ?? post.scheduledFor)}
          </p>
        )}
        {featured && esperando && <p className="text-muted-foreground text-sm">Só sai quando você mandar.</p>}
        <Aviso a={a} />
        <div className="mt-auto flex items-center gap-1 pt-1">
          <Button className={cn("min-h-11 flex-1 text-base", (esperando || post.status === "aprovado") && "bg-ember hover:bg-ember/90 text-white")} variant={esperando || post.status === "aprovado" ? "default" : "outline"} onClick={onOpen}>
            {BOTAO[post.status] ?? "Ver"}
          </Button>
          {canPublish && post.status !== "publicando" && <ApagarPost post={post} compact />}
        </div>
      </div>
    </article>
  );
}

/** O mesmo vocabulário do selo (StatusBadge): agendado, publicado no Instagram ou publicado (simulado). */
function chipStatus(post: PostActions["post"]): string {
  if (post.status !== "publicado") return post.status === "agendado" ? "agendado" : "esperando você";
  if (post.publishMode === "simulado") return "publicado (simulado)";
  return post.publishMode === "instagram" ? "publicado no Instagram" : "publicado";
}

function PostChip({ a, onOpen }: { a: PostActions; onOpen: () => void }) {
  const { post } = a;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "bg-card hover:bg-muted/60 focus-visible:ring-ring/60 flex w-full min-w-0 items-center gap-2 rounded-xl border p-1.5 text-left outline-none focus-visible:ring-2",
        post.status === "publicado"
          ? post.publishMode === "simulado"
            ? "border-l-4 border-dashed border-l-amber-400"
            : "border-l-4 border-l-emerald-500"
          : post.status === "aprovacao"
            ? "border-l-4 border-l-amber-400"
            : "border-l-4 border-l-sky-500",
      )}
      title={post.title}
      aria-label={`${post.title}, ${FORMAT_LABEL[post.format] ?? post.format}, ${chipStatus(post)}. Abrir`}
    >
      {/* F5: títulos parecidos de posts diferentes se distinguem pela capa, pelo formato e pelo status. */}
      <PostThumb a={a} badge={false} className="w-10 shrink-0 rounded-md" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-xs leading-snug font-medium break-words md:line-clamp-3">{post.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1">
          <span className="bg-muted rounded-full px-1.5 py-0.5 text-[10px] font-medium">{FORMAT_LABEL[post.format] ?? post.format}</span>
          <StatusBadge post={post} className="inline-block px-1.5 text-[10px]" />
        </span>
      </span>
    </button>
  );
}
