"use client";

import { AlertCircle, AlertTriangle } from "lucide-react";
import { useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { cn } from "@/lib/utils";
import { avisoDo, type PostRow } from "./post-meta";
import { isPromiseBlockedPost, PromiseBlockActions } from "./promise-block-actions";
import { StoryStatus } from "./story-choice";
import type { PostActions } from "./use-post-actions";

/** Texto que passa pelas travas (promessa não cadastrada e clichê). */
export function guardTextOf(post: PostRow): string {
  return [post.caption, post.hook, post.cta.text].join(" ");
}

/** Avisos que impedem ou pedem atenção antes de publicar (bloqueio, alerta da Nina, horário vencido, render). */
export function PostAlerts({ a }: { a: PostActions }) {
  const { post } = a;
  const say = useRaviVoice();
  const advanced = useFeature("ajustes_avancados");
  const aviso = avisoDo(post);
  return (
    <>
      {isPromiseBlockedPost(post) && <PromiseBlockActions post={post} />}
      {post.publishBlock && !isPromiseBlockedPost(post) && (
        <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{post.publishBlock.reason}</p>
        </div>
      )}
      {aviso && post.status === "aprovacao" && (
        <div role="alert" className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
          <p>{say(aviso)}</p>
        </div>
      )}
      {a.overdueManual && (
        <p className="text-base text-amber-800">
          {advanced
            ? "O horário chegou e a publicação automática está desligada: clique em “Postar agora” (ou ligue em Ajustes)."
            : "O horário passou e o post ainda não saiu. Toque em “Postar agora”."}
        </p>
      )}
      <StoryStatus post={post} canPublish={a.canPublish} />
      {post.render.status === "erro" && post.status !== "publicado" && <p className="text-destructive text-base">Não consegui montar o vídeo. Toque em Postar que eu tento de novo.</p>}
    </>
  );
}

/** Como o post foi, com números reais do Instagram (ou os da demonstração). */
export function Desempenho({ post }: { post: PostRow }) {
  if (post.metrics) return <Metrics metrics={post.metrics} realClicks={post.realWhatsappClicks} />;
  if (!post.igBasic) return null;
  return (
    <dl className="bg-muted/40 grid grid-cols-2 gap-x-3 gap-y-1 rounded-2xl p-4 text-base">
      <dt className="text-muted-foreground">Curtidas</dt>
      <dd className="text-right tabular-nums">{post.igBasic.likes.toLocaleString("pt-BR")}</dd>
      <dt className="text-muted-foreground">Comentários</dt>
      <dd className="text-right tabular-nums">{post.igBasic.comments.toLocaleString("pt-BR")}</dd>
    </dl>
  );
}

function Metrics({ metrics, realClicks }: { metrics: NonNullable<PostRow["metrics"]>; realClicks: number | null }) {
  return (
    <dl className="bg-muted/40 grid grid-cols-2 gap-x-3 gap-y-1 rounded-2xl p-4 text-base">
      <dt className="text-muted-foreground">Pessoas que viram</dt>
      <dd className="text-right tabular-nums">{metrics.reach.toLocaleString("pt-BR")}</dd>
      <dt className="text-muted-foreground">Curtidas</dt>
      <dd className="text-right tabular-nums">{metrics.likes.toLocaleString("pt-BR")}</dd>
      <dt className="text-muted-foreground">Salvamentos</dt>
      <dd className="text-right tabular-nums">{metrics.saves.toLocaleString("pt-BR")}</dd>
      {/* O Instagram não mede cliques no WhatsApp: no post real vale só o link rastreado (abaixo). */}
      {metrics.source === "simulado" && (
        <>
          <dt className="text-muted-foreground">Cliques no WhatsApp (simulado)</dt>
          <dd className="text-right tabular-nums">{metrics.whatsappClicks.toLocaleString("pt-BR")}</dd>
        </>
      )}
      {realClicks !== null && (
        <>
          <dt className="text-basil font-medium">Cliques no WhatsApp</dt>
          <dd className="text-basil text-right font-medium tabular-nums">{realClicks.toLocaleString("pt-BR")}</dd>
        </>
      )}
      {metrics.views !== undefined && metrics.source === "instagram" && (
        <>
          <dt className="text-muted-foreground">Visualizações</dt>
          <dd className="text-right tabular-nums">{metrics.views.toLocaleString("pt-BR")}</dd>
        </>
      )}
      <dd className="text-muted-foreground col-span-2 text-xs">
        {metrics.source === "simulado" ? "métricas simuladas · post de demonstração, não foi ao Instagram" : "métricas reais do Instagram"}
      </dd>
    </dl>
  );
}
