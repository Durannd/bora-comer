"use client";

import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Clock, CloudRain, ExternalLink, Flame, PartyPopper, Search, Sparkles, X } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { CreatePostButton } from "@/components/app/create-post-button";
import { ScoreBar, Section } from "@/components/app/ui-bits";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { KIND_COLOR, KIND_ORDER, KIND_SHORT } from "@/components/three/trend-radar-3d";
import { use3DSupport } from "@/hooks/use-3d-support";
import { formatDateTime } from "@/lib/agents";
import { cn } from "@/lib/utils";

const TrendRadar3D = dynamic(() => import("@/components/three/trend-radar-3d"), {
  ssr: false,
  loading: () => <div className="text-muted-foreground grid h-full place-items-center text-sm">Ligando o radar…</div>,
});

const KIND = {
  busca: { label: "Busca em alta", icon: Search },
  data: { label: "Data comercial", icon: PartyPopper },
  clima: { label: "Clima", icon: CloudRain },
  evento: { label: "Evento local", icon: Sparkles },
  nicho: { label: "Tendência do nicho", icon: Flame },
  social: { label: "Social", icon: Flame },
} as const;

export default function TendenciasPage() {
  return (
    <AppShell
      title="Radar de tendências"
      subtitle="Google Trends, datas comerciais, clima, eventos e o que está em alta no nicho. Cada tendência ganha uma nota de relevância, segurança de marca, encaixe com a sua mídia e prazo."
    >
      {(business) => <Radar business={business} />}
    </AppShell>
  );
}

function Radar({ business }: { business: Doc<"businesses"> }) {
  const trends = useQuery(api.trends.list, { businessId: business._id });
  const dismiss = useMutation(api.trends.dismiss);
  const active = trends?.filter((t) => t.status !== "descartada") ?? [];
  const dropped = trends?.filter((t) => t.status === "descartada") ?? [];
  const support = use3DSupport();
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  // Clicar num ponto do radar leva ao card da tendência.
  useEffect(() => {
    if (!selected) return;
    document.getElementById(`trend-${selected}`)?.scrollIntoView({ behavior: support.reducedMotion ? "auto" : "smooth", block: "center" });
  }, [selected, support.reducedMotion]);

  const radarTrends = (trends ?? []).map((t) => ({
    id: t._id,
    label: t.label,
    kind: t.kind,
    score: t.score,
    velocity: t.scores.velocity,
    relevance: t.scores.relevance,
    status: t.status,
    hoursLeft: (t.deadline - now) / 3600000,
  }));

  return (
    <div className="space-y-6">
      {support.ready && support.webgl && trends && trends.length > 0 && (
        <section className="bg-card overflow-hidden rounded-2xl border">
          <div className="grid lg:grid-cols-[1fr_260px]">
            <div className="relative h-[380px] sm:h-[440px]">
              <TrendRadar3D trends={radarTrends} selected={selected} onSelect={setSelected} reducedMotion={support.reducedMotion} />
              <p className="text-muted-foreground pointer-events-none absolute bottom-2 left-3 text-[11px]">
                Arraste para girar · passe o mouse ou clique num ponto
              </p>
            </div>
            <div className="border-t p-5 text-sm lg:border-t-0 lg:border-l">
              <h2 className="font-display mb-2 text-lg">Como ler o radar</h2>
              <ul className="text-muted-foreground space-y-1.5 text-xs">
                <li>
                  <b className="text-foreground">Mais perto do centro</b> = maior score, vale mais a pena postar.
                </li>
                <li>
                  <b className="text-foreground">Mais alto</b> = mais relevante para o seu público.
                </li>
                <li>
                  <b className="text-foreground">Maior</b> = está crescendo mais rápido.
                </li>
                <li>
                  <b className="text-foreground">Piscando</b> = o prazo acaba em menos de 48h.
                </li>
                <li>
                  <b className="text-foreground">Cinza na borda</b> = ignorada de propósito.
                </li>
              </ul>
              <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5">
                {KIND_ORDER.map((k) => (
                  <span key={k} className="flex items-center gap-1 text-xs">
                    <span className="size-2.5 rounded-full" style={{ background: KIND_COLOR[k] }} /> {KIND_SHORT[k]}
                  </span>
                ))}
              </div>
              <details className="text-muted-foreground mt-4 text-xs">
                <summary className="text-foreground cursor-pointer font-medium">Como calculamos o score?</summary>
                <p className="mt-1.5">
                  score = segurança × (0,30·velocidade + 0,30·relevância + 0,25·encaixe com a sua mídia + 0,15·prazo). Abaixo de 70% de
                  segurança (tragédia, política, polêmica, marca de terceiro) a tendência é descartada.
                </p>
              </details>
            </div>
          </div>
        </section>
      )}

      {trends === undefined && (
        <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Carregando tendências">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-72 w-full rounded-2xl" />
          ))}
        </div>
      )}

      {trends !== undefined && active.length === 0 && (
        <p className="text-muted-foreground text-sm">O Radar ainda não rodou. Clique em “Rodar agentes”.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {active.map((t) => {
          const K = KIND[t.kind];
          return (
            <article
              key={t._id}
              id={`trend-${t._id}`}
              className={cn(
                "bg-card rise-in flex min-w-0 scroll-mt-24 flex-col rounded-2xl border p-5 transition-shadow",
                t.status === "usada" && "opacity-70",
                selected === t._id && "ring-ember shadow-lg ring-2",
              )}
            >
              <header className="mb-2 flex items-start gap-3">
                <span className="bg-ember-soft text-ember grid size-9 shrink-0 place-items-center rounded-full">
                  <K.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-muted-foreground text-xs">{K.label}</p>
                  <h3 className="font-display text-lg leading-tight">{t.label}</h3>
                </div>
                <div className="text-right">
                  <p className="font-display text-ember text-3xl leading-none">{Math.round(t.score * 100)}</p>
                  <p className="text-muted-foreground text-[10px]">score</p>
                </div>
              </header>
              <p className="mb-1 text-[15px]">{t.angle}</p>
              <p className="text-muted-foreground mb-3 text-sm">{t.rationale}</p>
              <div className="mb-3 space-y-1">
                <ScoreBar label="Velocidade" value={t.scores.velocity} />
                <ScoreBar label="Relevância" value={t.scores.relevance} />
                <ScoreBar label="Sua mídia" value={t.scores.mediaFit} />
                <ScoreBar label="Prazo" value={t.scores.shelfLife} />
                <ScoreBar label="Segurança" value={t.scores.safety} />
              </div>
              <ul className="text-muted-foreground mb-4 space-y-0.5 text-xs">
                {t.evidence.map((e, i) => (
                  <li key={i} className="flex gap-1">
                    <b className="text-foreground/80 shrink-0">{e.source}:</b>
                    <span className="line-clamp-1">{e.detail}</span>
                    {e.url && (
                      <a
                        href={e.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-ember shrink-0"
                        aria-label={`Abrir fonte: ${e.source}`}
                      >
                        <ExternalLink className="size-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
              <footer className="mt-auto flex items-center gap-2">
                <span className="text-muted-foreground flex items-center gap-1 text-xs">
                  <Clock className="size-3" /> até {formatDateTime(t.deadline)}
                </span>
                <span className="flex-1" />
                {t.status === "usada" ? (
                  <span className="text-basil text-xs font-medium">Virou post ✓</span>
                ) : (
                  <>
                    <button
                      className="text-muted-foreground hover:text-foreground p-1"
                      title="Descartar"
                      aria-label={`Descartar tendência: ${t.label}`}
                      onClick={() => dismiss({ trendId: t._id })}
                    >
                      <X className="size-4" />
                    </button>
                    <CreatePostButton businessId={business._id} trendId={t._id} />
                  </>
                )}
              </footer>
            </article>
          );
        })}
      </div>

      {dropped.length > 0 && (
        <Section title="Ignoradas de propósito" hint="Em alta, mas sem relação com a marca ou arriscadas. Transparência: você vê o porquê.">
          <ul className="divide-y text-sm">
            {dropped.map((t) => (
              <li
                key={t._id}
                id={`trend-${t._id}`}
                className={cn("flex min-w-0 scroll-mt-24 gap-3 rounded-lg py-2", selected === t._id && "bg-ember-soft")}
              >
                <span className="w-32 shrink-0 truncate font-medium sm:w-48">{t.label}</span>
                <span className="text-muted-foreground flex-1">{t.rationale}</span>
                <span className="text-muted-foreground shrink-0 text-xs">seg. {Math.round(t.scores.safety * 100)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
