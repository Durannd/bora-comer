"use client";

import { useQuery } from "convex/react";
import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";
import { ActivityFeed } from "@/components/app/agent-office";
import { OfficeSection } from "@/components/app/office-section";
import { AppShell } from "@/components/app/app-shell";
import { KindBadge, Section, Stat } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime, SOURCE_LABEL } from "@/lib/agents";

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
  const analyzed = stats ? stats.sentiment.positivo + stats.sentiment.neutro + stats.sentiment.negativo : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Score de reputação" value={stats ? `${stats.score}` : "—"} hint="0–100: nota, sentimento e respostas" />
        <Stat
          label="Nota média (todas as fontes)"
          value={stats?.averageRating?.toFixed(2).replace(".", ",") ?? "—"}
          hint={best && stats?.averageRating ? `${best.name}: ${best.rating.toFixed(1).replace(".", ",")}` : undefined}
          tone={best && stats?.averageRating && best.rating > stats.averageRating ? "bad" : "good"}
        />
        <Stat
          label="Clientes satisfeitos"
          value={analyzed ? `${Math.round((stats!.sentiment.positivo / analyzed) * 100)}%` : "—"}
          hint={stats ? `${stats.sentiment.negativo} reclamações` : undefined}
          tone="neutral"
        />
        <Stat
          label="Avaliações respondidas"
          value={stats ? `${Math.round(stats.responseRate * 100)}%` : "—"}
          hint="média do setor: 24%"
          tone={stats && stats.responseRate >= 0.24 ? "good" : "bad"}
        />
        <Stat
          label="Feedbacks lidos"
          value={stats?.total ?? "—"}
          hint={stats?.bySource.map((s) => `${SOURCE_LABEL[s.source] ?? s.source} ${s.total}`).join(" · ")}
        />
      </div>

      <Section title="Escritório virtual" hint="Cada agente trabalha de verdade nos dados do negócio — a cena atualiza ao vivo.">
        <OfficeSection businessId={business._id} />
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
          {!insights?.length ? (
            <p className="text-muted-foreground text-sm">Rode os agentes para gerar o diagnóstico.</p>
          ) : (
            <ul className="divide-y">
              {insights.slice(0, 6).map((i) => (
                <li key={i._id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="w-24 shrink-0 pt-0.5">
                    <KindBadge kind={i.kind} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{i.title}</p>
                    <p className="text-muted-foreground text-sm">{i.detail}</p>
                  </div>
                  {i.metric && <span className="text-muted-foreground hidden shrink-0 text-xs sm:block">{i.metric}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          title="Para surfar agora"
          hint="Tendências com prazo"
          action={
            <Link href="/tendencias" className="text-ember flex items-center gap-1 text-xs font-medium">
              Radar <ArrowRight className="size-3" />
            </Link>
          }
        >
          {!trends?.filter((t) => t.status === "ativa").length ? (
            <p className="text-muted-foreground text-sm">O Radar ainda não rodou.</p>
          ) : (
            <ul className="space-y-3">
              {trends
                .filter((t) => t.status === "ativa")
                .slice(0, 4)
                .map((t) => (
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

      <Section title="Atividade dos agentes">
        <ActivityFeed businessId={business._id} />
      </Section>
    </div>
  );
}
