"use client";

import { AlertCircle, AlertTriangle, CalendarClock, PanelRightOpen, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Doc } from "@/convex/_generated/dataModel";
import { publicInstagramHandle } from "@/convex/lib/publicPage";
import { plainReason } from "@/convex/lib/postReason";
import { useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { formatDateTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { guardSummary } from "./guard-chips";
import { guardTextOf, PostActionButtons, PostDetails } from "./post-details";
import { FORMAT_LABEL, ObjectiveBadge, rationaleOf, StatusBadge, type IgState, type PostRow } from "./post-meta";
import { PostPreview, PostThumb } from "./post-media";
import { isPromiseBlockedPost, PromiseBlockActions } from "./promise-block-actions";
import { usePostActions, type PostActions } from "./use-post-actions";

type ItemProps = {
  post: PostRow;
  business: Doc<"businesses">;
  ig: IgState;
  profileText: string;
  /** Gaveta controlada pela página (?post=): sobrevive a remontagens e o calendário abre a mesma. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** card: grade da fila · featured: primeiro da fila, com a prévia ao vivo · chip: calendário. */
  variant: "card" | "featured" | "chip";
};

/** Um post do Estúdio: o card (ou o chip do calendário) e a gaveta de detalhes, com o mesmo estado. */
export function PostItem({ post, business, ig, profileText, open, onOpenChange, variant }: ItemProps) {
  const handle = publicInstagramHandle(ig?.latest?.username, business.ctas.instagram) ?? undefined;
  const a = usePostActions(post, { ig, handle, brandKit: business.brandKit });
  return (
    <>
      {variant === "chip" ? (
        <PostChip a={a} onOpen={() => onOpenChange(true)} />
      ) : (
        <PostCardView
          a={a}
          business={business}
          profileText={profileText}
          featured={variant === "featured"}
          onOpen={() => onOpenChange(true)}
        />
      )}
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" showCloseButton={false} className="w-full gap-0 overflow-y-auto sm:max-w-xl">
          <SheetHeader className="bg-background/95 sticky top-0 z-10 flex-row items-start gap-3 border-b backdrop-blur">
            <div className="min-w-0 flex-1">
              <SheetTitle className="font-display text-xl leading-tight">{post.title}</SheetTitle>
              <SheetDescription>
                {post.status === "publicado" && post.publishedAt
                  ? `Publicado ${formatDateTime(post.publishedAt)}`
                  : post.status === "aprovado"
                    ? "Baixe a foto, copie o texto e poste no seu Instagram"
                    : `${post.status === "agendado" ? "Agendado" : "Previsto"} para ${formatDateTime(post.scheduledFor)}`}
              </SheetDescription>
            </div>
            <SheetClose asChild>
              <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Fechar detalhes">
                <X />
              </Button>
            </SheetClose>
          </SheetHeader>
          <div className="p-4 sm:p-5">{open && <PostDetails a={a} business={business} profileText={profileText} />}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** Um aviso por vez, em uma linha: bloqueio de publicação > alerta da Nina > travas da legenda. */
function GuardLine({ a, profileText }: { a: PostActions; profileText: string }) {
  const { post } = a;
  const { warning, warningText } = rationaleOf(post);
  const say = useRaviVoice();
  const guards = post.status === "aprovacao" ? guardSummary(guardTextOf(post, a.caption), profileText) : null;
  // F1: bloqueio da trava anti-promessa tem cartão próprio (motivo + 3 ações) logo abaixo.
  const block = isPromiseBlockedPost(post) ? undefined : post.publishBlock?.reason;
  const review = post.promiseReview?.notes.length ? `Revise: ${post.promiseReview.notes.join("; ")}` : null;
  const text =
    block ?? (warning ? say(warningText) : review ?? (guards ? `Confira: ${guards}` : a.overdueManual ? "Horário passou: publique agora" : null));
  if (!text) return null;
  const danger = Boolean(block);
  const Icon = danger ? AlertCircle : AlertTriangle;
  return (
    <p className={cn("flex items-center gap-1.5 text-xs", danger ? "text-red-800" : "text-amber-900")} title={text}>
      <Icon className={cn("size-3.5 shrink-0", danger ? "text-red-600" : "text-amber-600")} aria-hidden="true" />
      <span className="truncate">{text}</span>
    </p>
  );
}

function PostCardView({
  a,
  business,
  profileText,
  featured,
  onOpen,
}: {
  a: PostActions;
  business: Doc<"businesses">;
  profileText: string;
  featured: boolean;
  onOpen: () => void;
}) {
  const { post } = a;
  const { rationale, warning } = rationaleOf(post);
  const names = useFeature("nomes_agentes");
  // Dono sozinho lê o motivo em uma frase simples (ou nada); a análise completa é de quem usa as telas extras.
  const reason = names ? rationale && `“${rationale}”` : plainReason(post);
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
          // O nome acessível começa pelo texto visível do selo ("Reel", "Foto"…), como pede o WCAG 2.5.3.
          aria-label={`${FORMAT_LABEL[post.format] ?? post.format}: ver detalhes de ${post.title}`}
        >
          <PostThumb a={a} className="w-full sm:max-h-80" />
        </button>
      )}
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge post={post} />
          {post.formatPlan && <ObjectiveBadge objective={post.formatPlan.objective} short />}
        </div>
        <h3 className={cn("font-display leading-tight", featured ? "text-xl" : "line-clamp-2 text-base")}>{post.title}</h3>
        {featured && !warning && reason && <p className="text-muted-foreground line-clamp-3 text-sm italic">{reason}</p>}
        {/* "aprovado" não tem horário: quem posta é o dono. */}
        {post.status !== "aprovado" && (
          <p className="text-muted-foreground flex items-center gap-1 text-xs">
            <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
            {post.status === "publicado" && post.publishedAt
              ? `publicado ${formatDateTime(post.publishedAt)}`
              : formatDateTime(post.scheduledFor)}
          </p>
        )}
        <GuardLine a={a} profileText={profileText} />
        <PromiseBlockActions post={post} compact />
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          <PostActionButtons a={a} business={business} className="w-full" />
          <Button variant="ghost" onClick={onOpen} className="max-md:min-h-11">
            <PanelRightOpen /> Detalhes
          </Button>
        </div>
      </div>
    </article>
  );
}

/** Cartão pequeno do calendário: miniatura, horário, título e status. */
/** O mesmo vocabulário do selo (StatusBadge): agendado, publicado no Instagram ou publicado (simulado). */
function chipStatus(post: PostActions["post"]): string {
  if (post.status !== "publicado") return post.status === "agendado" ? "agendado" : "sugerido, falta seu OK";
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
      aria-label={`${post.title}, ${FORMAT_LABEL[post.format] ?? post.format}, ${chipStatus(post)}. Ver detalhes`}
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
