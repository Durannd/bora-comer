"use client";

// Posição de mercado: nota por canal (com evolução), SEO local e o selo de origem de cada avaliação.
import { useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, TrendingDown, TrendingUp } from "lucide-react";
import { Section } from "@/components/app/ui-bits";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { collectedViaLabel } from "@/convex/lib/ingest";
import { relativeTime, SOURCE_LABEL } from "@/lib/agents";
import { cn } from "@/lib/utils";

/** Selo "Google · API oficial", "Reclame Aqui · coleta automática" ou "exemplo". */
export function OriginBadge({ source, collectedVia }: { source: string; collectedVia?: string }) {
  const { label, real } = collectedViaLabel(source, collectedVia);
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-[11px]",
        real ? "border-sky-200 bg-sky-50 text-sky-900" : "border-dashed border-stone-300 text-stone-600",
      )}
      title={real ? "Coletado da fonte real" : "Avaliação sintética da demonstração"}
    >
      {label}
    </span>
  );
}

const fmt = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Sparkline({ points, scale }: { points: number[]; scale: number }) {
  if (points.length < 2) return null;
  const w = 64;
  const h = 20;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, scale * 0.02);
  const d = points
    .map(
      (p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((p - min) / span) * (h - 2) - 1).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="text-ember">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ReputationCard({ businessId }: { businessId: Id<"businesses"> }) {
  const channels = useQuery(api.ingest.store.reputation, { businessId });
  return (
    <Section title="Nota em cada site" hint="Nota oficial de cada canal a cada coleta. Sem coleta, a média das avaliações guardadas.">
      {channels === undefined ? (
        <div className="space-y-2" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : (
        <ul className="space-y-3">
          {channels
            .filter((c) => c.official || c.stored > 0)
            .map((c) => {
              const prev = c.history.length >= 2 ? c.history[c.history.length - 2].rating : null;
              const delta = c.official && prev !== null ? c.official.rating - prev : null;
              return (
                <li key={c.source} className="text-sm">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 font-medium">{SOURCE_LABEL[c.source] ?? c.source}</span>
                    <Sparkline points={c.history.map((h) => h.rating)} scale={c.official?.scale ?? 5} />
                    {c.official ? (
                      <span className="font-display text-lg tabular-nums">
                        {fmt(c.official.rating)}
                        <span className="text-muted-foreground text-xs">/{c.official.scale}</span>
                      </span>
                    ) : c.avgStored !== null ? (
                      <span className="text-muted-foreground tabular-nums">{fmt(c.avgStored)}</span>
                    ) : null}
                    {delta !== null && Math.abs(delta) >= 0.05 && (
                      <span className={cn("flex items-center text-xs", delta > 0 ? "text-basil" : "text-destructive")}>
                        {delta > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                        {delta > 0 ? "+" : ""}
                        {fmt(delta)}
                      </span>
                    )}
                  </div>
                  <p className="text-muted-foreground text-[11px]">
                    {c.official
                      ? `${c.official.count.toLocaleString("pt-BR")} avaliações · ${collectedViaLabel(c.source, c.official.collectedVia).label} · ${relativeTime(c.official.at)}`
                      : "média das avaliações guardadas"}
                    {c.stored > 0 &&
                      ` · ${c.realCount} reais${c.exampleCount ? `, ${c.exampleCount} de exemplo` : ""}${c.negative ? ` · ${c.negative} negativas` : ""}`}
                  </p>
                </li>
              );
            })}
        </ul>
      )}
    </Section>
  );
}

/**
 * Faixa de indicadores no topo da Reputação: a nota de cada canal num cartão pequeno (número em destaque,
 * variação desde a coleta anterior e a linha do histórico). Mesmos dados do ReputationCard.
 */
export function ReputationStrip({ businessId }: { businessId: Id<"businesses"> }) {
  const channels = useQuery(api.ingest.store.reputation, { businessId });
  if (channels === undefined) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-busy="true" aria-label="Carregando notas por canal">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    );
  }
  const shown = channels.filter((c) => c.official || c.stored > 0);
  if (!shown.length) return null;
  return (
    <section aria-label="Nota por canal" data-area="reputacao">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {shown.map((c) => {
          const prev = c.history.length >= 2 ? c.history[c.history.length - 2].rating : null;
          const delta = c.official && prev !== null ? c.official.rating - prev : null;
          const rating = c.official?.rating ?? c.avgStored;
          return (
            <li key={c.source} className="bg-card min-w-0 rounded-2xl border p-3.5">
              <p className="text-muted-foreground truncate text-xs font-medium">{SOURCE_LABEL[c.source] ?? c.source}</p>
              <div className="mt-1 flex items-end gap-2">
                {rating !== null ? (
                  <span className="font-display text-3xl leading-none tracking-tight tabular-nums">
                    {fmt(rating)}
                    {c.official && <span className="text-muted-foreground text-sm">/{c.official.scale}</span>}
                  </span>
                ) : (
                  <span className="text-muted-foreground text-sm">sem nota</span>
                )}
                {delta !== null && Math.abs(delta) >= 0.05 && (
                  <span className={cn("mb-0.5 flex items-center text-xs", delta > 0 ? "text-basil" : "text-destructive")}>
                    {delta > 0 ? (
                      <TrendingUp className="size-3" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="size-3" aria-hidden="true" />
                    )}
                    <span className="sr-only">{delta > 0 ? "subiu" : "caiu"} </span>
                    {delta > 0 ? "+" : ""}
                    {fmt(delta)}
                  </span>
                )}
                <span className="ml-auto hidden sm:block">
                  <Sparkline points={c.history.map((h) => h.rating)} scale={c.official?.scale ?? 5} />
                </span>
              </div>
              {/* Quebra em vez de cortar: no celular o "· N negativas" sumia atrás das reticências. */}
              <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">
                {c.official
                  ? `${c.official.count.toLocaleString("pt-BR")} avaliações · ${relativeTime(c.official.at)}`
                  : rating === null
                    ? `${c.stored} guardada${c.stored === 1 ? "" : "s"}, sem nota`
                    : `média de ${c.stored} guardada${c.stored === 1 ? "" : "s"}`}
                {c.negative ? ` · ${c.negative} negativa${c.negative === 1 ? "" : "s"}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LocalSeoCard({
  businessId,
  title = "SEO local",
  className,
}: {
  businessId: Id<"businesses">;
  title?: string;
  className?: string;
}) {
  const seo = useQuery(api.ingest.store.latestSeo, { businessId });
  if (seo === undefined) return <Skeleton className={cn("h-32 w-full rounded-2xl", className)} />;
  return (
    <Section
      className={className}
      title={title}
      hint={
        seo
          ? seo.scope === "site"
            ? `Site medido pelo PageSpeed (celular): ${seo.score}% dos itens ok · ${relativeTime(seo.createdAt)}`
            : `Perfil do Google ${seo.score}% completo · ${relativeTime(seo.createdAt)}`
          : "Quanto o seu perfil no Google ajuda a ser encontrado."
      }
    >
      {!seo ? (
        <p className="text-muted-foreground text-xs">
          Conecte o Google em Ajustes → Negócio → Integrações e clique em “Google + SEO” para checar horário, fotos, site, categoria e nota.
        </p>
      ) : (
        <>
          <div className="bg-muted mb-3 h-1.5 overflow-hidden rounded-full" role="img" aria-label={`${seo.score}% completo`}>
            <span className="bg-basil block h-full rounded-full" style={{ width: `${seo.score}%` }} />
          </div>
          <ul className="space-y-1.5">
            {[...seo.items]
              .sort((a, b) => Number(a.ok) - Number(b.ok) || b.weight - a.weight)
              .map((i) => (
                <li key={i.key} className="flex gap-2 text-xs">
                  {i.ok ? (
                    <CheckCircle2 className="text-basil mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <CircleDashed className="text-destructive mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="font-medium">{i.label}</span>
                    <span className="text-muted-foreground block break-words">{i.detail}</span>
                  </span>
                </li>
              ))}
          </ul>
          {seo.error && <p className="text-muted-foreground mt-2 text-[11px]">{seo.error}</p>}
        </>
      )}
    </Section>
  );
}
