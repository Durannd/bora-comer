"use client";

import { useQuery } from "convex/react";
import { ArrowRight, Clock, ExternalLink, Flame, MessageCircleQuestion, Swords, TrendingUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { PublicPageCard } from "@/components/app/public-page-card";
import { CounterAttackButton } from "@/components/sections/mercado";
import { NurtureButton } from "@/components/sections/tendencias";
import { AnswerContentButton, MeasureButton } from "@/components/sections/visibilidade";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { formatDateTime, formatDecimal } from "@/lib/agents";

/**
 * Inteligência → Oportunidades: Concorrentes, Nas IAs e Tendências viram uma lista curta do que dá para
 * fazer agora — cada cartão com o botão que já resolve (a plataforma faz; você aprova no Estúdio).
 */
export function OportunidadesPage() {
  return (
    <AppShell
      title="Oportunidades"
      subtitle="Ideias para atrair mais clientes. Cada uma vem com o botão que resolve."
    >
      {(business) => <Opportunities business={business} />}
    </AppShell>
  );
}

function Opportunities({ business }: { business: Doc<"businesses"> }) {
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const competitors = useQuery(api.competitors.list, { businessId: business._id });
  const runs = useQuery(api.vera.latest, { businessId: business._id });
  // Pautas da semana (juiz do Radar) primeiro.
  const activeTrends = (trends ?? [])
    .filter((t) => t.status === "ativa")
    .sort((a, b) => Number(Boolean(b.pauta)) - Number(Boolean(a.pauta)))
    .slice(0, 3);
  // Todo concorrente mapeado aparece (mesmo sem nota nem novidade); os com novidade recente e nota vêm primeiro.
  const rivals = [...(competitors ?? [])]
    .sort(
      (a, b) =>
        Number(Boolean(b.recent?.length)) - Number(Boolean(a.recent?.length)) ||
        Number(b.rating > 0) - Number(a.rating > 0),
    )
    .slice(0, 2);
  const lastRun = runs?.find((r) => r.status === "pronto");
  // Mesma regra do AnswerContentButton: pergunta de descoberta em que nenhuma resposta cita a casa.
  const gap = lastRun?.prompts.some((p) => p.intent !== "marca" && p.samples.length > 0 && p.samples.every((s) => !s.mentioned));
  const loading = trends === undefined || competitors === undefined || runs === undefined;

  return (
    <div className="space-y-8">
      <PublicPageCard business={business} className="max-w-3xl" />

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Carregando oportunidades">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <Group title="Para surfar agora" more={{ href: "/inteligencia?aba=tendencias", label: "Ver todas as tendências" }}>
            {activeTrends.length ? (
              activeTrends.map((t) => (
                <Card
                  key={t._id}
                  icon={<TrendingUp className="size-4" />}
                  eyebrow={
                    <>
                      <Clock className="size-3" aria-hidden="true" /> até {formatDateTime(t.deadline)}
                    </>
                  }
                  title={t.label}
                  detail={t.angle}
                  why={t.why}
                  link={firstLink(t.evidence)}
                  action={<CreatePostButton businessId={business._id} trendId={t._id} label="Criar post" />}
                />
              ))
            ) : (
              <Empty>O Radar ainda não encontrou tendências. Use “Atualizar dados”, no topo.</Empty>
            )}
            <Card
              icon={<Flame className="size-4" />}
              eyebrow="Série da semana"
              title="4 posts para quem já segue você"
              detail="Quatro posts: um para gente nova conhecer você, um de bastidores, um com o que os clientes dizem e uma oferta. Feitos com os assuntos em alta e as avaliações; entram no plano da semana."
              action={<NurtureButton businessId={business._id} />}
            />
          </Group>

          <Group title="Onde a concorrência deixa espaço" more={{ href: "/inteligencia?aba=concorrentes", label: "Ver concorrentes" }}>
            {rivals.length ? (
              rivals.map((c) => (
                <Card
                  key={c._id}
                  icon={<Swords className="size-4" />}
                  eyebrow={`${c.neighborhood || "Concorrente"} · ${c.rating > 0 ? `nota ${formatDecimal(c.rating)}` : "sem nota pública ainda"}${c.origin === "seed" ? " · exemplo" : ""}`}
                  title={c.name}
                  detail={
                    c.recent?.[0]
                      ? `Novidade deles: ${c.recent[0].text}. A Nina responde com o que vocês têm de melhor.`
                      : c.strengths.length
                        ? `Funciona para eles: ${c.strengths.slice(0, 2).join("; ")}. A Nina faz a sua versão com o que vocês têm de melhor.`
                        : c.notes
                  }
                  link={c.recent?.[0] ? { label: `${c.recent[0].title}${c.recent[0].date ? `, ${c.recent[0].date.slice(8, 10)}/${c.recent[0].date.slice(5, 7)}` : ""}`, url: c.recent[0].url } : undefined}
                  action={<CounterAttackButton businessId={business._id} competitorId={c._id} name={c.name} />}
                />
              ))
            ) : (
              <Empty>O Theo ainda não mapeou concorrentes. Use “Atualizar dados”, no topo.</Empty>
            )}
          </Group>

          <Group title="O que as IAs ainda não sabem de você" more={{ href: "/inteligencia?aba=ias", label: "Ver a medição completa" }}>
            {lastRun && gap ? (
              <div className="md:col-span-2 xl:col-span-3">
                <AnswerContentButton run={lastRun} business={business} />
                <p className="text-muted-foreground text-sm">
                  Quando o Gemini indica lugares no seu bairro, cada resposta que a Nina cria vira post e pergunta da sua FAQ.
                </p>
              </div>
            ) : (
              <Card
                icon={<MessageCircleQuestion className="size-4" />}
                eyebrow={lastRun ? "Última medição sem lacuna" : "Ainda sem medição"}
                title={lastRun ? "As IAs já citam você nas perguntas medidas" : "Você aparece quando pedem indicação a uma IA?"}
                detail={
                  lastRun
                    ? "Meça de novo de tempos em tempos: as respostas mudam e a concorrência também publica."
                    : "A Vera pergunta ao Gemini como um cliente faria e mostra onde você falta."
                }
                action={<MeasureButton />}
              />
            )}
          </Group>
        </>
      )}
    </div>
  );
}

function Group({ title, more, children }: { title: string; more: { href: string; label: string }; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl tracking-tight">{title}</h2>
        <Link
          href={more.href}
          className="text-ember -my-2 flex min-h-11 items-center gap-1 text-xs font-medium hover:underline md:min-h-8"
        >
          {more.label} <ArrowRight className="size-3" aria-hidden="true" />
        </Link>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}

function Card({
  icon,
  eyebrow,
  title,
  detail,
  action,
  why,
  link,
}: {
  icon: ReactNode;
  eyebrow: ReactNode;
  title: string;
  detail: string;
  action: ReactNode;
  /** Porquê com número/fonte (pautas do Radar). */
  why?: string;
  /** Link da fonte (pesquisa dos últimos 30 dias). */
  link?: { label: string; url: string };
}) {
  return (
    <article className="bg-card flex min-w-0 flex-col rounded-2xl border p-4">
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <span className="text-[color:var(--area)]" aria-hidden="true">
          {icon}
        </span>
        {eyebrow}
      </p>
      <h3 className="mt-1 font-semibold leading-snug">{title}</h3>
      <p className="text-muted-foreground mt-1 line-clamp-3 flex-1 text-sm">{detail}</p>
      {why && <p className="mt-1 text-xs">{why}</p>}
      {link && (
        <a href={link.url} target="_blank" rel="noreferrer" className="text-ember mt-1 flex min-h-11 items-center gap-1 truncate text-xs hover:underline md:min-h-0">
          <ExternalLink className="size-3 shrink-0" aria-hidden="true" /> {link.label}
        </a>
      )}
      <div className="mt-3 max-md:[&_button]:min-h-11 [&_button]:mt-0">{action}</div>
    </article>
  );
}

function firstLink(evidence: Array<{ source: string; url?: string }>): { label: string; url: string } | undefined {
  const e = evidence.find((x) => x.url);
  return e?.url ? { label: e.source, url: e.url } : undefined;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground bg-card rounded-2xl border border-dashed p-4 text-sm">{children}</p>;
}
