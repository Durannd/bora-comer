"use client";

import { useQuery } from "convex/react";
import { ArrowRight, CalendarCheck, ChevronDown, Clapperboard, Clock, MessageSquareWarning } from "lucide-react";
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
import { KindBadge, Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { useCounters } from "@/hooks/use-counters";
import { formatDateTime, formatDecimal, SOURCE_LABEL } from "@/lib/agents";
import { plural, SIGNALS_BASIS } from "@/lib/counters";
import { plainText } from "@/lib/plain-text";
import { cn } from "@/lib/utils";
import { isFoodNiche } from "@/convex/lib/niche";
import { GuardBadge } from "@/components/app/guard-badge";

export default function DashboardPage() {
  return (
    <AppShell title="Hoje" subtitle="O que fazer agora, o que espera o seu OK e o que a plataforma já fez sozinha — numa tela só.">
      {(business) => <Dashboard business={business} />}
    </AppShell>
  );
}

/**
 * Hoje: a tela única. Em ordem: o que fazer agora (com a fila de aprovação), o plano da semana (a antiga
 * /plano redireciona para cá, em #plano), o que a plataforma fez sozinha, os números e o que está acontecendo.
 */
function Dashboard({ business }: { business: Doc<"businesses"> }) {
  return (
    <div className="space-y-8">
      <UrgentAlertCard business={business} />
      <TodayCards business={business} />
      <section id="plano" aria-labelledby="plano-titulo" className="scroll-mt-6">
        <h2 id="plano-titulo" className="font-display mb-1 text-xl tracking-tight">
          Plano da semana
        </h2>
        <p className="text-muted-foreground mb-3 text-sm">
          Poucas ações por semana, em ordem de importância. A operação é com você; o conteúdo, a Nina produz.
        </p>
        <PlanSection business={business} />
      </section>
      <section aria-labelledby="sozinha-titulo" className="space-y-4">
        <h2 id="sozinha-titulo" className="font-display text-xl tracking-tight">
          O que a plataforma fez sozinha
        </h2>
        <WorkSaved businessId={business._id} />
        <Section
          title="Agentes agora"
          hint="O que a equipe de IA acabou de fazer no seu negócio"
          action={<MoreLink href="/configuracoes?aba=agentes">Ver os agentes trabalhando</MoreLink>}
        >
          <ActivityFeed businessId={business._id} limit={5} />
        </Section>
      </section>
      <Indicators business={business} />
      <Happening business={business} />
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
  const analyzed = stats ? stats.sentiment.positivo + stats.sentiment.neutro + stats.sentiment.negativo : 0;
  const rated = stats?.bySource.filter((s) => s.averageRating !== null) ?? [];
  // Nota principal: iFood para comida (onde o pedido acontece); nos demais, a primeira fonte com nota (Google).
  const mainRating = rated.find((s) => s.source === (isFoodNiche(business.niche) ? "ifood" : "google")) ?? rated[0];
  const otherRatings = rated.filter((s) => s !== mainRating);
  const loading = stats === undefined;

  return (
    <section aria-labelledby="numeros-titulo">
      <h2 id="numeros-titulo" className="font-display mb-3 text-xl tracking-tight">
        Seus números
      </h2>
      {/* Altura mínima igual: os números chegam sem empurrar o resto da página. */}
      <div className="stagger grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 [&>*]:min-h-40">
        <Indicator
          label="Score de reputação"
          loading={loading}
          value={stats ? <CountUp value={stats.score} /> : "—"}
          hint={stats && `de 0 a 100 · ${plural(stats.total, "avaliação e comentário", "avaliações e comentários")}`}
        />
        <Indicator
          label={mainRating ? `Sua nota no ${SOURCE_LABEL[mainRating.source] ?? mainRating.source}` : "Sua nota"}
          loading={loading}
          value={mainRating ? <CountUp value={mainRating.averageRating!} format={formatDecimal} /> : "—"}
          hint={
            <>
              {otherRatings.length > 0 && (
                <span className="block">
                  {otherRatings.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${formatDecimal(s.averageRating!)}`).join(" · ")}
                </span>
              )}
              {best && (
                <span className={cn("block", mainRating && best.rating > mainRating.averageRating! ? "text-destructive" : "text-basil")}>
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
          label="Clientes satisfeitos"
          loading={loading}
          value={analyzed ? <CountUp value={Math.round((stats!.sentiment.positivo / analyzed) * 100)} format={pct} /> : "—"}
          hint={stats && plural(stats.sentiment.negativo, "avaliação negativa", "avaliações negativas")}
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
        {instagram?.connected ? (
          <InstagramIndicator businessId={business._id} />
        ) : (
          <Indicator
            label="Avaliações e comentários"
            loading={loading || instagram === undefined}
            value={stats ? <CountUp value={stats.total} /> : "—"}
            hint={stats && stats.bySource.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${s.total}`).join(" · ")}
            extra={
              <Link
                href="/configuracoes"
                className="text-ember focus-visible:ring-ember/50 -mx-1 flex min-h-11 items-center gap-1 rounded-md px-1 text-xs font-medium outline-none focus-visible:ring-2 md:min-h-7"
              >
                Conectar o Instagram <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
            }
          />
        )}
      </div>
      <p className="text-muted-foreground mt-2 text-[11px]">Avaliações e notas: {SIGNALS_BASIS}.</p>
    </section>
  );
}

/** "O que está acontecendo": top 3 do diagnóstico e top 3 tendências. Nada de repetir a lista inteira. */
function Happening({ business }: { business: Doc<"businesses"> }) {
  const insights = useQuery(api.insights.list, { businessId: business._id });
  const trends = useQuery(api.trends.list, { businessId: business._id });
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
          hint="Diagnóstico do Davi, com evidência dos clientes"
          action={<MoreLink href="#plano">Ver o plano</MoreLink>}
        >
          {insights === undefined ? (
            <LinesSkeleton rows={3} />
          ) : !insights.length ? (
            <p className="text-muted-foreground text-sm">Ainda sem diagnóstico. Use “Atualizar análise”, no topo, para os agentes rodarem.</p>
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
          title="Para surfar agora"
          hint={activeTrends.length ? `${plural(activeTrends.length, "tendência ativa", "tendências ativas")}, com prazo` : "Tendências com prazo"}
          action={<MoreLink href="/inteligencia?aba=tendencias">{activeTrends.length > 3 ? `Ver todas (${activeTrends.length})` : "Ver tendências"}</MoreLink>}
        >
          {trends === undefined ? (
            <LinesSkeleton rows={3} />
          ) : !activeTrends.length ? (
            <p className="text-muted-foreground text-sm">O Radar ainda não encontrou tendências. Use “Atualizar análise”, no topo.</p>
          ) : (
            <ul className="divide-y">
              {activeTrends.slice(0, 3).map((t) => (
                <li key={t._id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium">{t.label}</p>
                    <span className="text-ember shrink-0 text-sm font-semibold tabular-nums" title="Força da tendência (0 a 100)">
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

function TodayCards({ business }: { business: Doc<"businesses"> }) {
  const actions = useQuery(api.actions.list, { businessId: business._id });
  const counters = useCounters(business._id);
  const posts = useQuery(api.posts.list, { businessId: business._id });

  const nextAction = actions?.find((a) => a.status === "aberta");
  const unanswered = counters.replies?.needsYou ?? 0;
  const waiting = posts?.filter((p) => p.status === "aprovacao") ?? [];

  return (
    <section aria-labelledby="hoje-titulo">
      <h2 id="hoje-titulo" className="font-display mb-3 text-2xl tracking-tight">
        O que fazer agora
      </h2>
      {/* Três colunas só a partir de lg: em 768 px a barra lateral já aparece e sobram ~530 px, que espremiam os cards. */}
      <ol className="grid gap-3 lg:grid-cols-3">
        <TodayCard
          n={1}
          href="#plano"
          icon={CalendarCheck}
          loading={actions === undefined}
          eyebrow={nextAction ? `Faça primeiro · ${nextAction.dueLabel}` : "Plano da semana"}
          title={nextAction ? nextAction.title : "Nenhuma tarefa aberta no plano"}
          detail={nextAction ? "Ver o plano da semana" : "Clique em “Atualizar análise” para montar o plano"}
        />
        <TodayCard
          n={2}
          href={unanswered > 0 ? "/escuta?filtro=pendentes" : "/escuta"}
          icon={MessageSquareWarning}
          loading={counters.replies === undefined}
          tone={unanswered > 0 ? "alert" : "ok"}
          eyebrow="Fila de aprovação · respostas"
          title={
            unanswered > 0 ? `${plural(unanswered, "avaliação precisa", "avaliações precisam")} de você` : "Nada esperando sua resposta"
          }
          detail={unanswered > 0 ? "Reclamações, perguntas e notas baixas. A Lia já deixou a resposta pronta" : "Ver o que estão falando"}
        />
        <TodayCard
          n={3}
          href="/estudio"
          icon={Clapperboard}
          loading={posts === undefined}
          eyebrow="Fila de aprovação · posts"
          title={
            waiting.length === 0
              ? "Nenhum post para aprovar"
              : waiting.length === 1
                ? waiting[0].title
                : `${waiting.length} posts para aprovar`
          }
          detail={waiting.length > 0 ? "Assista, ajuste a legenda e aprove" : "Escolha uma tendência para a Nina produzir"}
        />
      </ol>
    </section>
  );
}

function TodayCard({
  n,
  href,
  icon: Icon,
  eyebrow,
  title,
  detail,
  loading,
  tone,
}: {
  n: number;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  eyebrow: string;
  title: string;
  detail: string;
  loading?: boolean;
  tone?: "alert" | "ok";
}) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className={cn(
          "bg-card group focus-visible:ring-ember/50 flex h-full min-h-28 gap-3 rounded-2xl border p-4 transition-shadow outline-none hover:shadow-md focus-visible:ring-2",
          tone === "alert" && "border-red-200 bg-red-50/60",
        )}
      >
        <span
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-full",
            tone === "alert" ? "bg-red-100 text-red-800" : "bg-ember-soft text-ember",
          )}
        >
          <Icon className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-muted-foreground block text-xs">
            <span className="sr-only">Item {n}: </span>
            {eyebrow}
          </span>
          {loading ? (
            <>
              <Skeleton className="mt-1.5 h-5 w-4/5" />
              <Skeleton className="mt-2 h-3 w-3/5" />
            </>
          ) : (
            <>
              <span className="mt-0.5 block text-lg leading-snug font-semibold">{title}</span>
              <span className="text-muted-foreground mt-1 flex items-center gap-1 text-sm">
                {detail} <ArrowRight className="size-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" />
              </span>
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
