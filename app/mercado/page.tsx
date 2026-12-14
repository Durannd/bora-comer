"use client";

import { useMutation, useQuery } from "convex/react";
import { ExternalLink, Loader2, Star, Telescope } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDecimal, relativeTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { plural } from "@/lib/plural";
import { errorMessage } from "@/lib/errors";

export default function MercadoPage() {
  return (
    <AppShell title="Mercado" subtitle="O que os concorrentes da região fazem melhor. Aprender com eles sem copiar.">
      {(business) => <Market business={business} />}
    </AppShell>
  );
}

function Market({ business }: { business: Doc<"businesses"> }) {
  const competitors = useQuery(api.competitors.list, { businessId: business._id });
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  // Comparação justa: Google com Google, com o tamanho da amostra ao lado.
  const ownGoogle = stats?.bySource.find((b) => b.source === "google");
  const rows = [
    ...(ownGoogle?.averageRating != null
      ? [{ name: business.name, rating: ownGoogle.averageRating, count: ownGoogle.total, postsPerWeek: null as number | null, own: true }]
      : []),
    ...(competitors ?? [])
      .filter((c) => c.rating > 0)
      .map((c) => ({
        name: c.name,
        rating: c.rating,
        count: c.reviewCount,
        postsPerWeek: c.postsPerWeek,
        own: false,
        example: c.origin === "seed",
      })),
  ].sort((a, b) => b.rating - a.rating);
  const loading = competitors === undefined || stats === undefined;
  const allExamples = Boolean(competitors?.length) && competitors!.every((c) => c.origin === "seed");
  // Notas de restaurante ficam quase todas entre 3 e 5: a barra começa em 3,0 para a diferença aparecer.
  const barWidth = (rating: number) => `${Math.max(4, Math.min(100, ((rating - 3) / 2) * 100))}%`;

  return (
    <div className="space-y-6">
      {competitors !== undefined && (
        <p className={cn("rounded-2xl border p-4 text-sm", allExamples ? "border-dashed border-amber-300 bg-amber-50/60" : "bg-card")}>
          {allExamples ? (
            <>
              <b>Dados de demonstração.</b> Estes concorrentes são fictícios. Com um negócio real, o Theo pesquisa os concorrentes do bairro
              em páginas públicas e mostra de onde tirou cada informação.
            </>
          ) : (
            <>Pesquisado pelo Theo em páginas públicas e fontes oficiais. Cada cartão mostra os links de onde veio a informação.</>
          )}
        </p>
      )}
      <Section
        title="Nota comparada"
        hint="Nota no Google para todos (comparação justa), com o número de avaliações. A barra vai de 3,0 a 5,0. Com menos de 30 avaliações a nota ainda oscila muito."
      >
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Carregando notas">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">Ainda não há notas para comparar. Sincronize o Google e pesquise os concorrentes.</p>
        ) : (
          <div className="space-y-2.5">
            {rows.map((r) => (
              <div key={r.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:flex-nowrap">
                <span className={cn("w-full min-w-0 break-words sm:w-44 sm:shrink-0", r.own && "text-ember font-semibold")}>
                  {r.name}
                  {"example" in r && r.example && !allExamples && (
                    <span className="text-muted-foreground ml-1.5 rounded-full border border-dashed px-1.5 text-[10px] font-normal">
                      exemplo
                    </span>
                  )}
                </span>
                <span className="bg-muted h-3 min-w-16 flex-1 overflow-hidden rounded-full">
                  <span
                    className={cn("block h-full rounded-full", r.own ? "bg-ember" : "bg-stone-400")}
                    style={{ width: barWidth(r.rating) }}
                  />
                </span>
                <span className="w-10 text-right tabular-nums">{formatDecimal(r.rating)}</span>
                <span className={cn("w-24 text-right text-xs tabular-nums", r.count < 30 ? "text-amber-800" : "text-muted-foreground")}>
                  {r.count.toLocaleString("pt-BR")} aval.{r.count < 30 ? " ⚠" : ""}
                </span>
                <span className="text-muted-foreground hidden w-28 text-right text-xs sm:block">
                  {r.postsPerWeek !== null ? (
                    `${plural(r.postsPerWeek, "post", "posts")}/sem.`
                  ) : (
                    <span title="Sem dado de frequência de posts">—</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {competitors !== undefined && competitors.length === 0 && <EmptyMarket businessId={business._id} />}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {competitors === undefined && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}
        {competitors?.map((c) => (
          <article key={c._id} className="bg-card min-w-0 rounded-2xl border p-5">
            <header className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display text-lg break-words">{c.name}</h3>
                <p className="text-muted-foreground text-xs">
                  {c.neighborhood}
                  {c.origin === "seed" ? (allExamples ? "" : " · concorrente de exemplo") : ` · pesquisado ${relativeTime(c.updatedAt)}`}
                </p>
              </div>
              {c.rating > 0 && (
                <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-sm text-amber-700">
                  <Star className="size-3.5 fill-current" /> {formatDecimal(c.rating)}
                  <span className="text-xs text-amber-800">({c.reviewCount.toLocaleString("pt-BR")})</span>
                </span>
              )}
            </header>
            {c.strengths.length > 0 && (
              <>
                <p className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">O que fazem bem</p>
                <ul className="mb-3 list-disc space-y-0.5 pl-4 text-sm">
                  {c.strengths.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </>
            )}
            {c.topFormats.length > 0 && (
              <>
                <p className="text-muted-foreground mb-1 text-xs font-medium tracking-wide uppercase">Conteúdo</p>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {c.topFormats.map((f) => (
                    <span key={f} className="rounded-full border px-2 py-0.5 text-xs">
                      {f}
                    </span>
                  ))}
                </div>
              </>
            )}
            {c.notes && <p className="text-muted-foreground text-sm">{c.notes}</p>}
            {c.sources.length > 0 && (
              <ul className="mt-3 space-y-1 border-t pt-3">
                {c.sources.slice(0, 3).map((s) => (
                  <li key={s.url}>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-ember flex items-center gap-1 truncate text-xs hover:underline"
                    >
                      <ExternalLink className="size-3 shrink-0" /> {s.title}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
      <details className="text-muted-foreground text-xs">
        <summary className="flex min-h-11 cursor-pointer items-center sm:min-h-0">De onde vêm os dados (detalhes técnicos)</summary>
        <p className="mt-1">
          Coleta autorizada: Firecrawl em páginas públicas e, em produção, Google Places API (nota e volume) e Instagram Business Discovery.
          Não raspamos plataformas que proíbem coleta.
        </p>
      </details>
    </div>
  );
}

function EmptyMarket({ businessId }: { businessId: Doc<"businesses">["_id"] }) {
  const runAgent = useMutation(api.maya.runAgent);
  const [busy, setBusy] = useState(false);
  return (
    <section className="bg-card flex flex-wrap items-center gap-4 rounded-2xl border p-5">
      <span className="bg-ember-soft text-ember grid size-11 shrink-0 place-items-center rounded-full" aria-hidden="true">
        <Telescope className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-xl">O Theo ainda não encontrou concorrentes</h2>
        <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
          Negócio real não recebe concorrentes de exemplo. O Theo pesquisa páginas públicas da sua cidade e mostra as fontes de cada
          informação; se nada aparecer, nada é inventado.
        </p>
      </div>
      <Button
        className="bg-ember hover:bg-ember/90 max-md:min-h-11 text-white"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await runAgent({ businessId, agent: "theo" });
            toast.success("O Theo começou a pesquisar. Os concorrentes aparecem aqui em instantes.");
          } catch (error) {
            toast.error(errorMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Telescope />} Pesquisar concorrentes
      </Button>
    </section>
  );
}
