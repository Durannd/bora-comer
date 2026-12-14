"use client";

import { useQuery } from "convex/react";
import { ArrowRight, CalendarCheck, Clapperboard, Clock, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { ActivityFeed } from "@/components/app/agent-office";
import { InstagramPanel } from "@/components/app/instagram-panel";
import { OfficeSection, useOfficeMode } from "@/components/app/office-section";
import { CountUp } from "@/components/app/count-up";
import { WorkSaved } from "@/components/app/work-saved";
import { WhatsappClicksCard } from "@/components/app/whatsapp-clicks-card";
import { UrgentAlertCard } from "@/components/app/urgent-alert";
import { SlaCard } from "@/components/app/sla-card";
import { AppShell } from "@/components/app/app-shell";
import { KindBadge, Section, Stat } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { useCounters } from "@/hooks/use-counters";
import { formatDateTime, formatDecimal, SOURCE_LABEL } from "@/lib/agents";
import { plural, SIGNALS_BASIS } from "@/lib/counters";
import { plainText } from "@/lib/plain-text";
import { cn } from "@/lib/utils";
import { GuardBadge } from "@/components/app/guard-badge";
import { ActivationChecklist } from "@/components/app/activation-checklist";
import { usesIfood, verticalProfile } from "@/convex/lib/vertical";

export default function DashboardPage() {
  return (
    <AppShell title="Painel" subtitle="Tudo o que falam do seu negócio, o que está em alta e o que fazer agora — num lugar só.">
      {(business) => <Dashboard business={business} />}
    </AppShell>
  );
}

function Dashboard({ business }: { business: Doc<"businesses"> }) {
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  const insights = useQuery(api.insights.list, { businessId: business._id });
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const competitors = useQuery(api.competitors.list, { businessId: business._id });
  const best = competitors?.filter((c) => c.rating > 0)[0];
  const vertical = verticalProfile(business);
  const analyzed = stats ? stats.sentiment.positivo + stats.sentiment.neutro + stats.sentiment.negativo : 0;
  const rated = stats?.bySource.filter((s) => s.averageRating !== null) ?? [];
  const preferredSource = usesIfood(vertical.type) ? "ifood" : "google";
  const mainRating =
    rated.find((s) => s.source === preferredSource) ??
    (usesIfood(vertical.type) ? rated[0] : (rated.find((s) => s.source !== "ifood") ?? rated[0]));
  const otherRatings = rated.filter((s) => s !== mainRating);
  const activeTrends = trends?.filter((t) => t.status === "ativa") ?? [];
  const [officeMode, setOfficeMode] = useOfficeMode();

  return (
    <div className="space-y-6">
      <ActivationChecklist business={business} />

      <UrgentAlertCard business={business} />

      <TodayCards business={business} />

      {/* Altura mínima fixa: os números chegam sem empurrar o resto da página. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 [&>*]:min-h-36">
        <Stat
          label="Score de reputação"
          value={stats ? <CountUp value={stats.score} /> : "—"}
          hint={`0–100: nota, sentimento e respostas · ${SIGNALS_BASIS}`}
        />
        <Stat
          label={mainRating ? `Sua nota no ${SOURCE_LABEL[mainRating.source] ?? mainRating.source}` : "Sua nota"}
          value={mainRating ? <CountUp value={mainRating.averageRating!} format={formatDecimal} /> : "—"}
          hint={
            <>
              {otherRatings.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${formatDecimal(s.averageRating!)}`).join(" · ")}
              {stats?.averageRating != null && <span className="block">Média geral: {formatDecimal(stats.averageRating)}</span>}
              {best && (
                <span className={cn("block", mainRating && best.rating > mainRating.averageRating! ? "text-destructive" : "text-basil")}>
                  {best.name} (Google): {formatDecimal(best.rating)}
                  {best.origin === "seed" && (
                    <span className="text-muted-foreground ml-1 rounded-full border border-dashed px-1.5 text-[10px]">exemplo</span>
                  )}
                </span>
              )}
            </>
          }
          tone="neutral"
        />
        <Stat
          label="Clientes satisfeitos"
          value={analyzed ? <CountUp value={Math.round((stats!.sentiment.positivo / analyzed) * 100)} format={pct} /> : "—"}
          hint={stats ? `${plural(stats.sentiment.negativo, "avaliação negativa", "avaliações negativas")} · ${SIGNALS_BASIS}` : undefined}
          tone="neutral"
        />
        <Stat
          label="Avaliações respondidas"
          value={stats ? <CountUp value={Math.round(stats.responseRate * 100)} format={pct} /> : "—"}
          hint={
            <span className="text-[11px]">
              {/* Mesma base do percentual: só avaliações com nota (o total ao lado inclui comentários). */}
              {stats ? `${stats.answered} de ${plural(stats.rated, "avaliação com nota", "avaliações com nota")}` : SIGNALS_BASIS}
              {vertical.type === "alimentacao" ? " · restaurantes respondem em média 24% (estudo 2025)" : ""}
            </span>
          }
          tone="neutral"
        />
        <Stat
          label="Avaliações e comentários"
          value={stats ? <CountUp value={stats.total} /> : "—"}
          hint={
            stats && (
              <>
                {SIGNALS_BASIS}
                <span className="block">{stats.bySource.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${s.total}`).join(" · ")}</span>
              </>
            )
          }
        />
      </div>

      <WhatsappClicksCard business={business} />

      <SlaCard businessId={business._id} compact />

      <WorkSaved businessId={business._id} />

      <Section title="Escritório virtual" hint="Cada agente trabalha de verdade nos dados do negócio — a cena atualiza ao vivo.">
        <OfficeSection businessId={business._id} mode={officeMode} onModeChange={setOfficeMode} />
      </Section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Section
          className="lg:col-span-2"
          title="O que está pesando no seu negócio"
          hint="Diagnóstico do Davi com evidências reais dos clientes"
          action={
            <Link href="/plano" className="text-ember flex items-center gap-1 text-xs font-medium">
              Ver plano <ArrowRight className="size-3" />
            </Link>
          }
        >
          {insights === undefined ? (
            <LinesSkeleton rows={4} />
          ) : !insights.length ? (
            <p className="text-muted-foreground text-sm">Rode os agentes para gerar o diagnóstico.</p>
          ) : (
            <ul className="divide-y">
              {insights.slice(0, 6).map((i) => (
                <li key={i._id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="w-24 shrink-0 pt-0.5">
                    <KindBadge kind={i.kind} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{plainText(i.title)}</p>
                    <p className="text-muted-foreground text-sm">{plainText(i.detail)}</p>
                    <GuardBadge guard={i.guard} className="mt-1" />
                    {i.metric && <p className="text-muted-foreground mt-0.5 text-xs sm:hidden">{plainText(i.metric)}</p>}
                  </div>
                  {i.metric && <span className="text-muted-foreground hidden shrink-0 text-xs sm:block">{plainText(i.metric)}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Para surfar agora"
          hint={
            activeTrends.length
              ? `${plural(activeTrends.length, "tendência ativa", "tendências ativas")} agora, com prazo`
              : "Tendências com prazo"
          }
          action={
            <Link href="/tendencias" className="text-ember flex items-center gap-1 text-xs font-medium">
              Tendências <ArrowRight className="size-3" />
            </Link>
          }
        >
          {trends === undefined ? (
            <LinesSkeleton rows={3} />
          ) : !activeTrends.length ? (
            <p className="text-muted-foreground text-sm">O Radar ainda não rodou.</p>
          ) : (
            <ul className="space-y-3">
              {activeTrends.slice(0, 4).map((t) => (
                <li key={t._id} className="rounded-xl border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{t.label}</p>
                    <span className="text-ember text-xs font-semibold tabular-nums">{Math.round(t.score * 100)}</span>
                  </div>
                  <p className="text-muted-foreground mt-0.5 line-clamp-2 text-xs">{t.angle}</p>
                  <p className="text-muted-foreground mt-1 flex items-center gap-1 text-[11px]">
                    <Clock className="size-3" /> até {formatDateTime(t.deadline)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* No celular, o modo Lista do escritório já mostra a mesma atividade: não repete. */}
      <Section title="Atividade dos agentes" className={cn(officeMode === "lista" && "hidden md:block")}>
        <ActivityFeed businessId={business._id} />
      </Section>

      {/* Instagram por último: sem conexão vira uma linha só e não toma o lugar do que pede ação. */}
      <InstagramPanel businessId={business._id} />
    </div>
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
        Hoje: 3 coisas
      </h2>
      <ol className="grid gap-3 md:grid-cols-3">
        <TodayCard
          n={1}
          href="/plano"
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
          eyebrow="Clientes esperando resposta"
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
          eyebrow="Post esperando seu OK"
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
