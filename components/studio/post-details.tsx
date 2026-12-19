"use client";

import { ReelLookChips } from "./look-picker";
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CalendarOff,
  CalendarPlus,
  Check,
  Download,
  Film,
  Loader2,
  Music2,
  Send,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useState } from "react";
import { PrincipleChips } from "@/components/app/principle-chips";
import { TrackedLinkButton } from "@/components/app/tracked-link";
import { DiaryBadge } from "@/components/app/ui-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Doc } from "@/convex/_generated/dataModel";
import { hasFeature } from "@/convex/lib/features";
import { plainReason } from "@/convex/lib/postReason";
import { useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { formatDateTime, formatDecimal } from "@/lib/agents";
import { downloadPostIcs, downloadPostText } from "@/lib/export-post";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { ApproveDialog } from "./approve-dialog";
import { MusicPicker } from "./music-picker";
import { ChangeTextButton } from "./change-text-button";
import { EditPostButton } from "./edit-post-button";
import { GuardChips } from "./guard-chips";
import { PostScenesAi } from "./media-ai-actions";
import { CHANNEL_LABEL, FORMAT_LABEL, ObjectiveBadge, ORIGIN_LABEL, rationaleOf, StatusBadge, type PostRow } from "./post-meta";
import { PostPreview } from "./post-media";
import { StoryStatus } from "./story-choice";
import { PostDownloadMenu } from "./post-download-menu";
import { isPromiseBlockedPost, PromiseBlockActions } from "./promise-block-actions";
import type { PostActions } from "./use-post-actions";

// A prévia usa o Player do Remotion: só carrega quando a gaveta de um Reel abre.
const EstiloDoVideo = dynamic(() => import("./estilo-do-video").then((m) => m.EstiloDoVideo), { ssr: false });

/** Texto que passa pelas travas (promessa não cadastrada e clichê). */
export function guardTextOf(post: PostRow, caption: string): string {
  return [caption, post.hook, post.cta.text].join(" ");
}

/**
 * Ações do post. `full` (gaveta) inclui salvar legenda e rejeitar; o card mostra só o essencial.
 * Sem permissão, o botão nem aparece (useCan), igual ao card antigo.
 */
export function PostActionButtons({
  a,
  business,
  full,
  className,
}: {
  a: PostActions;
  business: Doc<"businesses">;
  full?: boolean;
  className?: string;
}) {
  const { post, busy, canPublish, canCreate, isReel, reel, reelReady } = a;
  const pending = post.status === "aprovacao";
  const simple = !hasFeature(business, "nomes_agentes");
  const [approving, setApproving] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  return (
    <div className={cn("flex flex-wrap gap-2 [&_button]:max-md:min-h-11", className)}>
      {pending && canPublish && (
        <>
          {/* P1: aprovar pergunta quando publicar (agora, agendar ou horário sugerido). */}
          <Button className="bg-basil hover:bg-basil/90 text-white max-sm:w-full" disabled={busy} onClick={() => setApproving(true)}>
            {busy ? <Loader2 className="animate-spin" /> : <Check />} Aprovar
          </Button>
          <ApproveDialog a={a} open={approving} onOpenChange={setApproving} />
        </>
      )}
      {/* Aprovado antes de conectar o Instagram: agora que conectou, dá para postar por aqui. */}
      {post.status === "aprovado" && a.ig?.connected && canPublish && (
        <>
          <Button className="bg-basil hover:bg-basil/90 text-white max-sm:w-full" disabled={busy} onClick={() => setApproving(true)}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Postar no Instagram
          </Button>
          <ApproveDialog a={a} open={approving} onOpenChange={setApproving} />
        </>
      )}
      {full && pending && canPublish && a.dirty && (
        <Button variant="outline" disabled={busy} onClick={() => void a.saveCaption()}>
          Salvar legenda
        </Button>
      )}
      {isReel && canCreate && (pending || post.status === "agendado") && (
        <Button variant="outline" disabled={busy || reel.progress !== null} onClick={a.renderVideo}>
          {reel.progress !== null ? <Loader2 className="animate-spin" /> : <Film />}
          {reel.progress !== null ? `Gerando ${Math.round(reel.progress * 100)}%` : reelReady ? "Gerar vídeo de novo" : "Gerar vídeo"}
        </Button>
      )}
      {/* Dono sozinho: corrige o texto com as próprias palavras; o editor de slides fica nos detalhes. */}
      {pending && canCreate && simple && <ChangeTextButton post={post} />}
      {pending && (canPublish || canCreate) && (full || !simple) && <EditPostButton post={post} business={business} />}
      {/* Levar a mídia pronta para Status, TikTok etc. (vídeo/imagens + legenda). */}
      {post.status !== "rejeitado" && <PostDownloadMenu a={a} />}
      {post.status === "agendado" && canPublish && (
        // Publicar é público e não tem volta: um clique perdido no celular não pode ir direto para o Instagram.
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Send />} Publicar agora
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Publicar agora?</AlertDialogTitle>
              <AlertDialogDescription>
                “{post.title}” sai agora no Instagram, em vez de {formatDateTime(post.scheduledFor)}. Depois de publicado, só dá para apagar
                pelo app do Instagram.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction onClick={() => void a.publishNow()}>
                <Send /> Publicar agora
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {post.status === "agendado" && canPublish && (
        // L02: agendado não fica preso. Mudar horário reaproveita o "quando?" do aprovar; desagendar pede confirmação.
        <>
          <Button variant="outline" disabled={busy} onClick={() => setRescheduling(true)}>
            <CalendarClock /> Mudar horário
          </Button>
          <ApproveDialog a={a} open={rescheduling} onOpenChange={setRescheduling} mode="reagendar" />
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" disabled={busy}>
                <CalendarOff /> Desagendar
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Desagendar este post?</AlertDialogTitle>
                <AlertDialogDescription>
                  “{post.title}” não sai mais em {formatDateTime(post.scheduledFor)}. Ele volta para “esperando você”, e você aprova de novo
                  quando quiser.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction onClick={() => void a.unschedule()}>
                  <CalendarOff /> Desagendar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
      {full && pending && canPublish && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" disabled={busy}>
              <X /> Rejeitar
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Rejeitar este post?</AlertDialogTitle>
              <AlertDialogDescription>“{post.title}” sai da fila e não será publicado.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => void a.reject()}>
                <X /> Rejeitar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {full && pending && !canPublish && (
        <p className="text-muted-foreground self-center text-xs">Aprovar e publicar fica com quem tem esse papel na equipe.</p>
      )}
    </div>
  );
}

/** Avisos que impedem ou pedem atenção antes de publicar (bloqueio, alerta da Nina, horário vencido, render). */
export function PostAlerts({ a }: { a: PostActions }) {
  const { post } = a;
  const say = useRaviVoice();
  const advanced = useFeature("ajustes_avancados");
  const { warning, warningText } = rationaleOf(post);
  return (
    <>
      {isPromiseBlockedPost(post) && <PromiseBlockActions post={post} />}
      {post.publishBlock && !isPromiseBlockedPost(post) && (
        <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>{post.publishBlock.reason}</p>
        </div>
      )}
      {warning && (
        <div role="alert" className="flex gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
          <p>{say(warningText)}</p>
        </div>
      )}
      {a.overdueManual && (
        <p className="text-xs text-amber-800">
          {advanced
            ? "O horário chegou e a publicação automática está desligada: clique em “Publicar agora” (ou ligue em Ajustes)."
            : "O horário passou e o post ainda não saiu. Toque em “Publicar agora”."}
        </p>
      )}
      <StoryStatus post={post} canPublish={a.canPublish} />
      {post.render.status !== "preview" && (
        <p className={cn("text-xs", post.render.status === "erro" ? "text-destructive" : "text-muted-foreground")}>
          Vídeo ({post.render.provider}): {post.render.status} {post.render.error}
        </p>
      )}
    </>
  );
}

/** Conteúdo da gaveta lateral: tudo o que não cabe no card compacto. */
export function PostDetails({ a, business, profileText }: { a: PostActions; business: Doc<"businesses">; profileText: string }) {
  const { post, handle, caption } = a;
  const captionId = useId();
  const say = useRaviVoice();
  const { diary, rationale, warning } = rationaleOf(post);
  const reason = hasFeature(business, "nomes_agentes") ? rationale && `“${rationale}”` : plainReason(post);
  const pending = post.status === "aprovacao";
  return (
    <div className="space-y-5">
      {/* Sem tocar sozinho: o destaque da fila já toca, e dois players pesam no celular. */}
      <PostPreview a={a} />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <StatusBadge post={post} />
        {post.formatPlan && <ObjectiveBadge objective={post.formatPlan.objective} />}
        {post.formatPlan?.trialReel && <span className="rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-900">Reel de teste</span>}
        <span className="text-muted-foreground">
          {FORMAT_LABEL[post.format] ?? post.format} · Origem: {ORIGIN_LABEL[post.origin] ?? post.origin}
        </span>
        {diary && <DiaryBadge />}
      </div>

      {!warning && reason && <p className="text-muted-foreground text-sm italic">{reason}</p>}

      <div className="space-y-2">
        <PostAlerts a={a} />
      </div>

      <PostActionButtons a={a} business={business} full />

      <div>
        <label htmlFor={captionId} className="text-muted-foreground block text-xs">
          {pending ? "Legenda (pode editar antes de aprovar)" : "Legenda"}
        </label>
        <textarea
          id={captionId}
          value={caption}
          readOnly={!pending}
          onChange={(e) => a.setCaption(e.target.value)}
          rows={6}
          className="bg-background focus-visible:ring-ring/40 mt-1 w-full rounded-lg border p-2.5 text-sm outline-none read-only:bg-muted/40 focus-visible:ring-2"
        />
        <p className="text-muted-foreground text-xs">{post.hashtags.join(" ")}</p>
        {pending && (
          <div className="mt-2">
            <GuardChips text={guardTextOf(post, caption)} profileText={profileText} />
          </div>
        )}
      </div>

      <div className={cn("grid gap-2 text-sm", post.format === "carrossel" ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        <Info label="Gancho (3s)" value={post.hook} />
        <Info label={`Chamada · ${CHANNEL_LABEL[post.cta.channel.toLowerCase()] ?? post.cta.channel}`} value={post.cta.text} />
        {/* Foto não tem som: áudio só para carrossel aqui; o Reel tem o seletor de música logo abaixo. */}
        {post.format === "carrossel" && (
          <Info
            label="Áudio"
            value={`${post.audio.kind === "em_alta" ? "Em alta" : post.audio.kind === "original" ? "Original" : "Royalty-free"}: ${post.audio.name}`}
            icon={<Music2 className="size-3" />}
          />
        )}
      </div>

      {post.formatPlan && <FormatWhy plan={post.formatPlan} />}
      {post.format === "reel" && <MusicPicker post={post} canEdit={a.canCreate} />}
      {post.format === "reel" && <EstiloDoVideo post={post} reelProps={a.reelProps} canEdit={a.canCreate} />}
      {/* Com direção de arte, o tratamento antigo não vale mais; sem ela, segue como opção. */}
      {post.format === "reel" && !post.direcao && <ReelLookChips post={post} />}
      <PrincipleChips ids={post.principles} />

      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span className="flex items-center gap-1">
          <CalendarClock className="size-3" aria-hidden="true" />
          {post.status === "publicado" && post.publishedAt
            ? `publicado ${formatDateTime(post.publishedAt)}`
            : formatDateTime(post.scheduledFor)}
        </span>
        {post.deadline && <span>prazo da tendência: {formatDateTime(post.deadline)}</span>}
        <span>
          {post.format === "reel"
            ? `${plural(post.takes.length, "corte", "cortes")} da biblioteca · ${formatDecimal(post.takes.reduce((s, t) => s + (t.end - t.start), 0))} s`
            : `${plural(post.takes.length, "foto", "fotos")} da biblioteca`}
        </span>
      </div>

      {post.metrics && <Metrics metrics={post.metrics} realClicks={post.realWhatsappClicks} />}
      {!post.metrics && post.igBasic && (
        // Real, mas parcial: sem a permissão de insights a API só devolve curtidas e comentários.
        <dl className="bg-muted/40 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl p-3 text-sm">
          <dt className="text-muted-foreground">Curtidas</dt>
          <dd className="text-right tabular-nums">{post.igBasic.likes.toLocaleString("pt-BR")}</dd>
          <dt className="text-muted-foreground">Comentários</dt>
          <dd className="text-right tabular-nums">{post.igBasic.comments.toLocaleString("pt-BR")}</dd>
          <dd className="text-muted-foreground col-span-2 text-xs">
            reais, do Instagram · alcance e salvamentos aparecem quando a conexão do Instagram tiver essa permissão
          </dd>
        </dl>
      )}

      {(post.status === "agendado" || post.status === "publicado") && post.cta.channel.toLowerCase() === "whatsapp" && (
        <TrackedLinkButton businessId={post.businessId} postId={post._id} existing={post.trackedLink} />
      )}

      <PostScenesAi post={post} />

      {post.takes.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => downloadPostText(post, handle ?? business.name)}
            aria-label="Baixar legenda e cortes"
          >
            <Download /> Legenda e cortes
          </Button>
          <Button variant="ghost" size="sm" onClick={() => downloadPostIcs(post, handle ?? business.name)} aria-label="Adicionar à agenda">
            <CalendarPlus /> Agenda (.ics)
          </Button>
        </div>
      )}
    </div>
  );
}

function Metrics({ metrics, realClicks }: { metrics: NonNullable<PostRow["metrics"]>; realClicks: number | null }) {
  return (
    <dl className="bg-muted/40 grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl p-3 text-sm">
      <dt className="text-muted-foreground">Alcance</dt>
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
          <dt className="text-basil font-medium">Cliques reais (link)</dt>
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

/** Por que a Nina escolheu este formato (funil do Instagram) e o que fazer fora da API. */
function FormatWhy({ plan }: { plan: { objective: string; reason: string; suggestions: string[]; trialReel: boolean } }) {
  const say = useRaviVoice();
  const reason = say(plan.reason.replace(/^Objetivo:[^→]*→\s*/, ""));
  return (
    <div className="bg-muted/40 rounded-lg px-3 py-2 text-xs">
      <p className="font-medium">Por que este formato</p>
      <p className="text-muted-foreground mt-1">{reason}</p>
      {plan.suggestions.length > 0 && (
        <>
          <p className="mt-2 font-medium">{say("Sugestões da Nina")}</p>
          <ul className="text-muted-foreground mt-1 list-disc pl-4">
            {plan.suggestions.map((s) => (
              <li key={s}>{say(s)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
