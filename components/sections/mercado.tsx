"use client";

import { useAction, useQuery } from "convex/react";
import { ExternalLink, Loader2, Star, Swords } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDecimal, relativeTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { plural } from "@/lib/plural";
import { hasSearchSuggestions } from "@/lib/search-entry-point";

export function MercadoPage() {
  return (
    <AppShell title="Concorrentes" subtitle="Veja o que os concorrentes da região fazem bem, para aprender sem copiar.">
      {(business) => <Market business={business} />}
    </AppShell>
  );
}

/** O que funciona para o concorrente + o ponto fraco dele + a sua força → roteiro da Nina no Estúdio. */
export function CounterAttackButton({ businessId, competitorId, name }: { businessId: Id<"businesses">; competitorId: Id<"competitors">; name: string }) {
  const run = useAction(api.theo.counterAttack);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      className="mt-3"
      disabled={busy}
      aria-label={`Criar post com meu diferencial frente a ${name}`}
      onClick={async () => {
        setBusy(true);
        try {
          await run({ businessId, competitorId });
          toast.success("Post com o seu diferencial pronto para aprovar em Posts");
          router.push("/estudio");
        } catch (error) {
          toast.error(errorMessage(error, "Não deu para criar o post agora. Tente de novo."));
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <Swords />} {busy ? "A Nina está escrevendo…" : "Criar post com meu diferencial"}
    </Button>
  );
}

function Market({ business }: { business: Doc<"businesses"> }) {
  const competitors = useQuery(api.competitors.list, { businessId: business._id });
  const research = useQuery(api.trends.research, { businessId: business._id });
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  // Comparação justa: Google com Google, com o tamanho da amostra ao lado.
  const ownGoogle = stats?.bySource.find((b) => b.source === "google");
  const rows = [
    // A9: a mesma nota das outras telas (oficial do Google quando há leitura; senão a média das guardadas).
    ...(ownGoogle?.rating != null
      ? [
          {
            name: business.name,
            rating: ownGoogle.rating,
            count: ownGoogle.official?.count ?? ownGoogle.total,
            postsPerWeek: null as number | null,
            own: true,
          },
        ]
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
  // Notas de comércio local ficam quase todas entre 3 e 5: a barra começa em 3,0 para a diferença aparecer.
  const barWidth = (rating: number) => `${Math.max(4, Math.min(100, ((rating - 3) / 2) * 100))}%`;

  return (
    <div className="space-y-6">
      {competitors !== undefined && (
        <p className="text-muted-foreground text-xs">
          {allExamples
            ? "Concorrentes fictícios de exemplo. No seu negócio, o Theo pesquisa os do bairro em páginas públicas e mostra a fonte."
            : "Pesquisado pelo Theo em páginas públicas e fontes oficiais. Cada cartão mostra de onde veio a informação."}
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
            {c.recent && c.recent.length > 0 && (
              <>
                <p className="text-muted-foreground mt-3 mb-1 text-xs font-medium tracking-wide uppercase">Novidades nos últimos 30 dias</p>
                <ul className="mb-1 space-y-1.5 text-sm">
                  {c.recent.slice(0, 3).map((r) => (
                    <li key={`${r.url}-${r.text.slice(0, 20)}`}>
                      {r.text}{" "}
                      <a href={r.url} target="_blank" rel="noreferrer" className="text-ember inline-flex items-center gap-0.5 text-xs whitespace-nowrap hover:underline">
                        <ExternalLink className="size-3" aria-hidden="true" /> {r.title}
                        {r.date ? `, ${r.date.slice(8, 10)}/${r.date.slice(5, 7)}` : ""}
                      </a>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <CounterAttackButton businessId={business._id} competitorId={c._id} name={c.name} />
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
      {research?.competitorsSearchEntryPoint && hasSearchSuggestions(research.competitorsSearchEntryPoint) && competitors?.some((c) => c.recent?.length) && (
        <div>
          <p className="text-muted-foreground mb-1 text-[11px]">Novidades encontradas na busca do Google. Sugestões de pesquisa do Google, exibidas como o Google exige:</p>
          <iframe
            title="Sugestões de pesquisa do Google"
            srcDoc={research.competitorsSearchEntryPoint}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            className="h-16 w-full rounded-lg border"
          />
        </div>
      )}
      <details className="text-muted-foreground text-xs">
        <summary className="flex min-h-11 cursor-pointer items-center sm:min-h-0">De onde vêm os dados (detalhes técnicos)</summary>
        <p className="mt-1">
          Coleta autorizada: busca do Google via Gemini (novidades dos últimos 30 dias, sempre com link), Firecrawl em páginas públicas e, em produção, Google Places API (nota e volume) e Instagram Business Discovery.
          Não raspamos plataformas que proíbem coleta.
        </p>
      </details>
    </div>
  );
}
