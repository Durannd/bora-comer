"use client";

import { useQuery } from "convex/react";
import { ArrowRight, ChevronDown, Clapperboard, Clock, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ActivityFeed } from "@/components/app/agent-office";
import { InstagramIndicator } from "@/components/app/instagram-panel";
import { CountUp } from "@/components/app/count-up";
import { Indicator } from "@/components/app/indicator";
import { WhatsappClicksIndicator } from "@/components/app/whatsapp-clicks-card";
import { WorkSaved } from "@/components/app/work-saved";
import { PlanSection } from "@/components/sections/plano";
import { UrgentAlertCard } from "@/components/app/urgent-alert";
import { AppShell } from "@/components/app/app-shell";
import { FirstSteps } from "@/components/app/first-steps";
import { ChatConnectCard } from "@/components/app/chat-connect-card";
import { Landing } from "@/components/app/landing";
import { KindBadge, Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { useCounters } from "@/hooks/use-counters";
import { formatDateTime, formatDecimal, SOURCE_LABEL } from "@/lib/agents";
import { pendingCount, plural, SIGNALS_BASIS } from "@/lib/counters";
import { plainText } from "@/lib/plain-text";
import { cn } from "@/lib/utils";
import { isFoodNiche } from "@/convex/lib/niche";
import { GuardBadge } from "@/components/app/guard-badge";
import { Button } from "@/components/ui/button";
import { guardSummary, useProfileText } from "@/components/studio/guard-chips";
import { guardTextOf } from "@/components/studio/post-details";
import { rationaleOf, type PostRow } from "@/components/studio/post-meta";

export default function DashboardPage() {
  return (
    <AppShell
      title="Hoje"
      subtitle="O que precisa de você, o plano da semana e o que a plataforma já fez sozinha."
      signedOut={<Landing />}
    >
      {(business) => <Dashboard business={business} />}
    </AppShell>
  );
}

/**
 * Hoje: a tela única. Em ordem: o que fazer agora (com a fila de aprovação), o plano da semana (a antiga
 * /plano redireciona para cá, em #plano), o que a plataforma fez sozinha, os números e o que está acontecendo.
 */
function Dashboard({ business }: { business: Doc<"businesses"> }) {
  // Ordem da revisão da Hanna: o que espera o dono, o plano, como ele está, o que está acontecendo e,
  // por último, o que a plataforma já fez sozinha.
  return (
    <div className="space-y-8">
      <UrgentAlertCard business={business} />
      <ChatConnectCard business={business} />
      <FirstSteps business={business} />
      <NeedsYou business={business} />
      <section id="plano" aria-labelledby="plano-titulo" className="scroll-mt-6">
        <h2 id="plano-titulo" className="font-display mb-1 text-xl tracking-tight">
          Plano da semana
        </h2>
        <p className="text-muted-foreground mb-3 text-sm">
          Poucas ações por semana, da mais importante para a menos. As de operação são com você; os posts, a Nina prepara.
        </p>
        <PlanSection business={business} />
      </section>
      <Indicators business={business} />
      <Happening business={business} />
      <section aria-labelledby="sozinha-titulo" className="space-y-4">
        <h2 id="sozinha-titulo" className="font-display text-xl tracking-tight">
          O que a plataforma fez sozinha
        </h2>
        <WorkSaved businessId={business._id} />
        <Section
          title="Últimas tarefas dos agentes de IA"
          hint="Cada agente cuida de uma parte do seu negócio"
          action={<MoreLink href="/configuracoes?aba=agentes">Ver histórico completo</MoreLink>}
        >
          <ActivityFeed businessId={business._id} limit={5} />
        </Section>
      </section>
    </div>
  );
}

function MoreLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-ember focus-visible:ring-ember/50 -my-2 flex min-h-11 shrink-0 items-center gap-1 rounded-md text-xs font-medium outline-none focus-visible:ring-2 md:min-h-8"
    >
      {children} <ArrowRight className="size-3" aria-hidden="true" />
    </Link>
  );
}

function Indicators({ business }: { business: Doc<"businesses"> }) {
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  const competitors = useQuery(api.competitors.list, { businessId: business._id });
  const instagram = useQuery(api.instagram.latest, { businessId: business._id });
  const best = competitors?.filter((c) => c.rating > 0)[0];
  // Fonte única (convex/lib/stats.withOfficialRatings): nota oficial do canal, a mesma do Assistente.
  const rated = stats?.bySource.filter((s) => s.rating !== null) ?? [];
  const mainRating = rated.find((s) => s.source === stats?.headline?.source) ?? rated[0];
  const otherRatings = rated.filter((s) => s !== mainRating);
  const loading = stats === undefined;

  return (
    <section aria-labelledby="numeros-titulo">
      <h2 id="numeros-titulo" className="font-display mb-3 text-xl tracking-tight">
        Como você está
      </h2>
      {/* Quatro números que importam (revisão da Hanna). Altura mínima igual: chegam sem empurrar o resto. */}
      <div
        className={cn(
          "stagger grid grid-cols-2 gap-3 [&>*]:min-h-40",
          instagram?.connected ? "md:grid-cols-3 xl:grid-cols-5" : "xl:grid-cols-4",
        )}
      >
        <Indicator
          label="Nota geral do negócio"
          loading={loading}
          value={stats ? <CountUp value={stats.score} /> : "—"}
          hint={stats && `de 0 a 100 · ${plural(stats.total, "avaliação e comentário", "avaliações e comentários")}`}
        />
        <Indicator
          label={mainRating ? `Sua nota no ${SOURCE_LABEL[mainRating.source] ?? mainRating.source}` : "Sua nota"}
          loading={loading}
          value={mainRating ? <CountUp value={mainRating.rating!} format={formatDecimal} /> : "—"}
          hint={
            <>
              {otherRatings.length > 0 && (
                <span className="block">
                  {otherRatings.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${formatDecimal(s.rating!)}`).join(" · ")}
                </span>
              )}
              {best && (
                <span className={cn("block", mainRating && best.rating > mainRating.rating! ? "text-destructive" : "text-basil")}>
                  {best.name}: {formatDecimal(best.rating)}
                  {best.origin === "seed" && (
                    <span className="text-muted-foreground ml-1 rounded-full border border-dashed px-1.5 text-[10px]">exemplo</span>
                  )}
                </span>
              )}
            </>
          }
        />
        <Indicator
          label="Avaliações respondidas"
          loading={loading}
          value={stats ? <CountUp value={Math.round(stats.responseRate * 100)} format={pct} /> : "—"}
          hint={
            stats && (
              <>
                {/* Mesma base do percentual: só avaliações com nota (o total inclui comentários). */}
                {stats.answered} de {plural(stats.rated, "avaliação com nota", "avaliações com nota")}
                {/* Referência de mercado só existe para restaurantes: nos demais nichos não inventamos média. */}
                {isFoodNiche(business.niche) && <span className="block">restaurantes respondem em média 24%</span>}
              </>
            )
          }
        />
        <WhatsappClicksIndicator business={business} />
        {instagram?.connected && <InstagramIndicator businessId={business._id} />}
      </div>
      {instagram && !instagram.connected && (
        <p className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-1 text-sm">
          Os dados do Instagram ainda não aparecem.
          <Link
            href="/configuracoes"
            className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center gap-1 rounded-md font-medium outline-none focus-visible:ring-2 md:min-h-7"
          >
            Conectar o Instagram <ArrowRight className="size-3" aria-hidden="true" />
          </Link>
        </p>
      )}
      <p className="text-muted-foreground mt-2 text-[11px]">Avaliações e notas: {SIGNALS_BASIS}.</p>
    </section>
  );
}

/** "O que está acontecendo": top 3 do diagnóstico e top 3 tendências. Nada de repetir a lista inteira. */
function Happening({ business }: { business: Doc<"businesses"> }) {
  const insights = useQuery(api.insights.list, { businessId: business._id });
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  // Negócio novo, sem nenhuma avaliação ainda: "Atualizar dados" não tem o que ler (QA N08).
  const noReviewsYet = !business.isDemo && stats?.total === 0;
  const [allInsights, setAllInsights] = useState(false);
  // As duas listas já chegam ordenadas do servidor (gravidade; ativas por score).
  const activeTrends = trends?.filter((t) => t.status === "ativa") ?? [];
  const shownInsights = insights ? (allInsights ? insights : insights.slice(0, 3)) : [];
  const hiddenInsights = insights ? insights.length - 3 : 0;

  return (
    <section aria-labelledby="acontecendo-titulo">
      <h2 id="acontecendo-titulo" className="font-display mb-3 text-xl tracking-tight">
        O que está acontecendo
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="O que pesa no seu negócio"
          hint="O que o Davi achou nas avaliações, com o que os clientes disseram"
          action={<MoreLink href="#plano">Ver o plano</MoreLink>}
        >
          {insights === undefined ? (
            <LinesSkeleton rows={3} />
          ) : !insights.length ? (
            <p className="text-muted-foreground text-sm">
              {noReviewsYet
                ? "Nada por aqui ainda. Quando chegarem as primeiras avaliações, o Davi mostra aqui o que mais pesa no seu negócio."
                : "Nada por aqui ainda. Toque em “Atualizar dados”, no topo, e os agentes leem tudo de novo."}
            </p>
          ) : (
            <>
              <ul className="divide-y" id="diagnostico-lista">
                {shownInsights.map((i) => (
                  <li key={i._id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <KindBadge kind={i.kind} />
                      {i.metric && <span className="text-muted-foreground text-xs">{plainText(i.metric)}</span>}
                    </div>
                    <p className="mt-1 font-medium">{plainText(i.title)}</p>
                    <p className="text-muted-foreground line-clamp-2 text-sm">{plainText(i.detail)}</p>
                    <GuardBadge guard={i.guard} className="mt-1" />
                  </li>
                ))}
              </ul>
              {hiddenInsights > 0 && (
                <button
                  onClick={() => setAllInsights(!allInsights)}
                  aria-expanded={allInsights}
                  aria-controls="diagnostico-lista"
                  className="text-ember focus-visible:ring-ember/50 mt-2 flex min-h-11 items-center gap-1 rounded-md text-xs font-medium outline-none focus-visible:ring-2 md:min-h-8"
                >
                  {allInsights ? "Mostrar só os 3 principais" : `Ver todos os ${insights.length} pontos`}
                  <ChevronDown className={cn("size-3.5 transition-transform", allInsights && "rotate-180")} aria-hidden="true" />
                </button>
              )}
            </>
          )}
        </Section>

        <Section
          title="Ideias para aproveitar agora"
          hint={
            activeTrends.length
              ? `${plural(activeTrends.length, "assunto em alta", "assuntos em alta")}, com prazo`
              : "Assuntos em alta, com prazo"
          }
          action={
            <MoreLink href="/inteligencia?aba=tendencias">
              {activeTrends.length > 3 ? `Ver as ${activeTrends.length} ideias` : "Ver ideias"}
            </MoreLink>
          }
        >
          {trends === undefined ? (
            <LinesSkeleton rows={3} />
          ) : !activeTrends.length ? (
            <p className="text-muted-foreground text-sm">O Radar ainda não achou assuntos em alta. Toque em “Atualizar dados”, no topo.</p>
          ) : (
            <ul className="divide-y">
              {activeTrends.slice(0, 3).map((t) => (
                <li key={t._id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium">{t.label}</p>
                    <span
                      className="text-ember shrink-0 text-sm font-semibold tabular-nums"
                      title="Nota da ideia (0 a 100): quanto maior, mais vale postar"
                    >
                      {Math.round(t.score * 100)}
                    </span>
                  </div>
                  <p className="text-muted-foreground line-clamp-2 text-sm">{t.angle}</p>
                  <p className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
                    <Clock className="size-3" aria-hidden="true" /> até {formatDateTime(t.deadline)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </section>
  );
}

const pct = (n: number) => `${Math.round(n)}%`;

function LinesSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Pendência do dono: uma linha, um motivo, um botão. */
type NeedRow = {
  key: string;
  tone: "alert" | "warn" | "normal";
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  detail: string;
  extra?: string;
  cta: string;
  href: string;
};

/** O problema de um post esperando aprovação, em uma frase (mesma ordem do card em Posts). */
function postIssue(post: PostRow, profileText: string): string | null {
  const { warning, warningText } = rationaleOf(post);
  if (post.publishBlock?.reason) return post.publishBlock.reason;
  // Só o alerta; o "Dado: …" e o porquê da Nina ficam na prévia do post.
  // "Revise: o texto fala de X, mas nenhuma foto mostra isso." (antes o corte do "Revise:" deixava a frase sem sentido).
  if (warning)
    return warningText
      .split(/\s(?:Dado|Motivo|Por que):/)[0]
      .replace(/^Revise\s*:?\s*/, "Revise: ")
      .replace(/nenhuma imagem usada mostra isso/g, "nenhuma foto mostra isso")
      .trim();
  if (post.promiseReview?.notes.length) return post.promiseReview.notes.join("; ");
  const guards = guardSummary(guardTextOf(post, post.caption), profileText);
  return guards ? `O texto tem ${guards}.` : null;
}

const capitalize = (t: string) => t.charAt(0).toLocaleUpperCase("pt-BR") + t.slice(1);

/**
 * "Precisa de você agora": só o que espera o dono, numerado, cada linha com o botão que resolve. Vem das
 * mesmas consultas de Avaliações e Posts (nada novo no servidor); o botão leva para a tela onde se resolve.
 */
function NeedsYou({ business }: { business: Doc<"businesses"> }) {
  const counters = useCounters(business._id);
  const posts = useQuery(api.posts.list, { businessId: business._id });
  const ig = useQuery(api.instagram.latest, { businessId: business._id });
  const profileText = useProfileText(business);
  const [now] = useState(() => Date.now());
  const loading = counters.replies === undefined || posts === undefined;

  const unanswered = counters.replies?.needsYou ?? 0;
  const late = (posts ?? []).filter((p) => p.status === "agendado" && ig?.connected && !ig.autoPublish && p.scheduledFor < now);
  const waiting = (posts ?? []).filter((p) => p.status === "aprovacao");
  const rows: NeedRow[] = [];
  if (unanswered > 0)
    rows.push({
      key: "respostas",
      tone: "alert",
      icon: MessageSquareWarning,
      title: plural(unanswered, "avaliação sem resposta", "avaliações sem resposta"),
      detail: "Reclamações, perguntas e notas baixas. A Lia já deixou as respostas prontas.",
      cta: "Revisar respostas",
      href: "/escuta?filtro=pendentes",
    });
  for (const p of late.slice(0, 2))
    rows.push({
      key: p._id,
      tone: "warn",
      icon: Clock,
      title: `Post atrasado: “${p.title}”`,
      detail: `Era para sair ${formatDateTime(p.scheduledFor)}. A publicação automática está desligada.`,
      cta: "Publicar agora",
      href: `/estudio?aba=fila&post=${p._id}`,
    });
  for (const p of waiting.slice(0, 3)) {
    const issue = postIssue(p, profileText);
    rows.push({
      key: p._id,
      tone: issue ? "warn" : "normal",
      icon: Clapperboard,
      title: issue ? `Revisar antes de aprovar: “${p.title}”` : `Post para aprovar: “${p.title}”`,
      detail: issue ?? "Veja a prévia, ajuste o texto se quiser e aprove.",
      extra: p.scheduledFor ? `Horário sugerido: ${formatDateTime(p.scheduledFor)}` : undefined,
      cta: issue ? "Corrigir post" : "Revisar post",
      href: `/estudio?aba=fila&post=${p._id}`,
    });
  }
  const pending = pendingCount({ needsYou: unanswered, latePosts: late.length, waitingPosts: waiting.length });
  const today = capitalize(
    new Date(now).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit" }),
  );

  return (
    <section aria-labelledby="hoje-titulo">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="hoje-titulo" className="font-display text-2xl tracking-tight">
          Precisa de você agora
        </h2>
        <p className="text-muted-foreground text-sm">
          {today}
          {!loading && ` · ${pending ? plural(pending, "pendência esperando você", "pendências esperando você") : "nada pendente"}`}
        </p>
      </div>
      {loading ? (
        <div className="bg-card space-y-3 rounded-2xl border p-4" aria-hidden="true">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-5 w-3/5" />
        </div>
      ) : !rows.length ? (
        <div className="bg-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4">
          <p className="text-sm">
            <span className="font-medium">Nada esperando você agora.</span>{" "}
            <span className="text-muted-foreground">Quando chegar avaliação ou post para aprovar, aparece aqui.</span>
          </p>
          <MoreLink href="#plano">Ver o plano da semana</MoreLink>
        </div>
      ) : (
        <ol className="bg-card divide-y overflow-hidden rounded-2xl border">
          {rows.map((r, i) => (
            <NeedItem key={r.key} n={i + 1} row={r} primary={i === 0} />
          ))}
        </ol>
      )}
      {waiting.length > 3 && (
        <div className="mt-2">
          <MoreLink href="/estudio?aba=fila">Ver os {waiting.length} posts esperando você</MoreLink>
        </div>
      )}
    </section>
  );
}

function NeedItem({ n, row, primary }: { n: number; row: NeedRow; primary: boolean }) {
  const Icon = row.icon;
  return (
    <li className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 p-4", row.tone === "alert" && "bg-red-50/60")}>
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold",
          row.tone === "alert" ? "bg-red-800 text-white" : "bg-ember-soft text-ember",
        )}
        aria-hidden="true"
      >
        {n}
      </span>
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="flex items-start gap-1.5 font-semibold">
          <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{row.title}</span>
        </p>
        <p className={cn("mt-0.5 line-clamp-2 text-sm", row.tone === "normal" ? "text-muted-foreground" : "text-red-900/90")}>{row.detail}</p>
        {row.extra && <p className="text-muted-foreground text-xs">{row.extra}</p>}
      </div>
      <Button
        asChild
        variant={primary ? "default" : "outline"}
        className={cn(
          "min-h-11 shrink-0 max-sm:w-full md:min-h-9",
          primary ? "bg-ember hover:bg-ember/90 text-white" : "text-ember border-ember/60",
        )}
      >
        <Link href={row.href}>{row.cta}</Link>
      </Button>
    </li>
  );
}
