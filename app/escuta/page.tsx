"use client";

import { useMutation, useQuery } from "convex/react";
import { Check, CheckCheck, ChevronDown, Copy, Loader2, MessageSquareReply, SlidersHorizontal, Star } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { LocalSeoCard, OriginBadge, ReputationCard } from "@/components/app/reputation-card";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { isPraise, relativeTime, signalUrgency, SOURCE_LABEL, THEME_LABEL } from "@/lib/agents";
import { needsYou as needsYouOf, praiseToApprove as praiseToApproveOf } from "@/lib/counters";
import { cn } from "@/lib/utils";

export default function EscutaPage() {
  return (
    <AppShell
      title="Escuta"
      subtitle="Google, iFood, Instagram e Reclame Aqui numa caixa só. A Lia classifica tudo e deixa a resposta pronta — você só aprova."
    >
      {(business) => (
        <Suspense fallback={null}>
          <Inbox business={business} />
        </Suspense>
      )}
    </AppShell>
  );
}

const SENTIMENT_STYLE: Record<string, string> = {
  positivo: "bg-emerald-50 text-emerald-800",
  neutro: "bg-stone-100 text-stone-700",
  negativo: "bg-red-50 text-red-800",
};

function Inbox({ business }: { business: Doc<"businesses"> }) {
  const [source, setSource] = useState<string | undefined>();
  const [theme, setTheme] = useState<string | undefined>();
  const [sentiment, setSentiment] = useState<string | undefined>();
  const signals = useQuery(api.signals.list, { businessId: business._id, source, theme, sentiment });
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  const approve = useMutation(api.signals.approveReply);
  const [approvingAll, setApprovingAll] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  // `?filtro=pendentes` (link do Painel) mostra só o que precisa de você.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const pendingOnly = searchParams.get("filtro") === "pendentes";
  const setPendingOnly = (on: boolean) => router.replace(on ? `${pathname}?filtro=pendentes` : pathname, { scroll: false });
  const activeFilters = [source, theme, sentiment].filter(Boolean).length;

  const { needsYou, praise } = useMemo(() => {
    // Ordem estável: urgência, depois pendentes antes dos já aprovados, depois o mais recente.
    const sorted = [...(signals ?? [])].sort(
      (a, b) =>
        signalUrgency(a) - signalUrgency(b) ||
        Number(a.replyStatus === "aprovada") - Number(b.replyStatus === "aprovada") ||
        b.date - a.date,
    );
    const nonPraise = sorted.filter((s) => !isPraise(s));
    return {
      needsYou: pendingOnly ? needsYouOf(nonPraise) : nonPraise,
      praise: pendingOnly ? [] : sorted.filter((s) => isPraise(s)),
    };
  }, [signals, pendingOnly]);
  const praiseToApprove = praiseToApproveOf(praise);
  // Mesma regra do Painel: não é elogio e ainda não tem resposta aprovada.
  const pendingCount = needsYouOf(signals ?? []).length;

  async function approveAllPraise() {
    setApprovingAll(true);
    let ok = 0;
    try {
      for (const s of praiseToApprove) {
        await approve({ signalId: s._id, text: s.replyDraft! });
        ok += 1;
      }
      toast.success(`${ok} ${ok === 1 ? "resposta aprovada" : "respostas aprovadas"} · falta publicar`);
    } catch (error) {
      toast.error(`Parou em ${ok} de ${praiseToApprove.length}: ${(error as Error).message}`);
    } finally {
      setApprovingAll(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[280px_1fr] lg:gap-6">
      <aside className="min-w-0 space-y-4" aria-label="Filtros, temas e reputação">
        {/* No celular o painel fica no topo, recolhido: antes ele ficava embaixo de dezenas de cartões. */}
        <button
          type="button"
          onClick={() => setPanelOpen(!panelOpen)}
          aria-expanded={panelOpen}
          aria-controls="escuta-painel"
          className="bg-card flex min-h-11 w-full items-center gap-2 rounded-xl border px-4 text-sm font-medium lg:hidden"
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          Filtros, temas e reputação
          {activeFilters > 0 && (
            <span className="bg-foreground text-background rounded-full px-2 py-0.5 text-[11px]">
              {activeFilters} {activeFilters === 1 ? "filtro" : "filtros"}
            </span>
          )}
          <ChevronDown className={cn("ml-auto size-4 transition-transform", panelOpen && "rotate-180")} aria-hidden="true" />
        </button>
        <div id="escuta-painel" className={cn("space-y-4", panelOpen ? "block" : "hidden", "lg:block")}>
          <Section title="Filtros">
            <Chips
              options={Object.keys(SOURCE_LABEL).filter((s) => stats?.bySource.some((b) => b.source === s))}
              labels={SOURCE_LABEL}
              value={source}
              onChange={setSource}
            />
            <div className="mt-3">
              <Chips
                options={["negativo", "neutro", "positivo"]}
                labels={{ negativo: "Negativos", neutro: "Neutros", positivo: "Positivos" }}
                value={sentiment}
                onChange={setSentiment}
              />
            </div>
            {activeFilters > 0 && (
              <button
                type="button"
                className="text-ember touch-hit mt-3 text-xs font-medium hover:underline"
                onClick={() => {
                  setSource(undefined);
                  setTheme(undefined);
                  setSentiment(undefined);
                }}
              >
                Limpar filtros
              </button>
            )}
          </Section>
          <Section title="Temas">
            {stats === undefined && (
              <div className="space-y-2" aria-busy="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <Skeleton key={i} className="h-6 w-full" />
                ))}
              </div>
            )}
            <ul className="space-y-1.5">
              {stats?.themes.map((t) => (
                <li key={t.theme}>
                  <button
                    onClick={() => setTheme(theme === t.theme ? undefined : t.theme)}
                    aria-pressed={theme === t.theme}
                    className={cn(
                      "hover:bg-muted flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm lg:min-h-0",
                      theme === t.theme && "bg-accent",
                    )}
                  >
                    <span className="flex-1">{THEME_LABEL[t.theme] ?? t.theme}</span>
                    <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-stone-100">
                      <span className="bg-destructive/80" style={{ width: `${(t.negative / t.total) * 100}%` }} />
                      <span className="bg-basil/80" style={{ width: `${(t.positive / t.total) * 100}%` }} />
                    </span>
                    <span className="text-muted-foreground w-5 text-right text-xs tabular-nums">{t.total}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          <ReputationCard businessId={business._id} />
          <LocalSeoCard businessId={business._id} />
          <p className="text-muted-foreground px-1 text-[11px] leading-relaxed">
            LGPD: guardamos só texto, nota e data. O autor vira um pseudônimo e não republicamos avaliações. Avaliações com o selo “exemplo”
            são sintéticas; as demais vieram da fonte real.
          </p>
        </div>
      </aside>

      <div className="min-w-0 space-y-6">
        <div className="flex flex-wrap gap-2" role="group" aria-label="O que mostrar">
          <button
            type="button"
            aria-pressed={!pendingOnly}
            onClick={() => setPendingOnly(false)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm",
              !pendingOnly ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
            )}
          >
            Tudo
          </button>
          <button
            type="button"
            aria-pressed={pendingOnly}
            onClick={() => setPendingOnly(true)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm",
              pendingOnly ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
            )}
          >
            Só o que precisa de você{signals ? ` (${pendingCount})` : ""}
          </button>
        </div>
        {signals === undefined ? (
          <div className="space-y-3" aria-busy="true" aria-label="Carregando avaliações">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-2xl" />
            ))}
          </div>
        ) : signals.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nada com esses filtros.</p>
        ) : pendingOnly && needsYou.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nada esperando sua resposta{activeFilters ? " com esses filtros" : ""}.</p>
        ) : (
          <>
            {needsYou.length > 0 && (
              <section aria-labelledby="precisa-titulo" className="space-y-3">
                <div>
                  <h2 id="precisa-titulo" className="font-display text-xl">
                    Precisa de você ({pendingCount})
                  </h2>
                  <p className="text-muted-foreground text-xs">
                    Ainda sem resposta aprovada{activeFilters ? ", com os filtros escolhidos" : ", entre todas as avaliações guardadas"}.
                    Notas baixas, Reclame Aqui, cobrança e perguntas primeiro.
                  </p>
                </div>
                {needsYou.map((s) => (
                  <SignalCard key={s._id} signal={s} />
                ))}
              </section>
            )}
            {praise.length > 0 && (
              <section aria-labelledby="elogios-titulo" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 id="elogios-titulo" className="font-display text-xl">
                      Elogios ({praise.length})
                    </h2>
                    <p className="text-muted-foreground text-xs">Agradecer rende cliente fiel. A Lia já escreveu as respostas.</p>
                  </div>
                  {praiseToApprove.length > 0 && (
                    <Button size="sm" className="bg-basil hover:bg-basil/90 text-white" disabled={approvingAll} onClick={approveAllPraise}>
                      {approvingAll ? <Loader2 className="animate-spin" /> : <CheckCheck />} Aprovar todos os elogios (
                      {praiseToApprove.length})
                    </Button>
                  )}
                </div>
                {praise.map((s) => (
                  <SignalCard key={s._id} signal={s} />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Chips({
  options,
  labels,
  value,
  onChange,
}: {
  options: string[];
  labels: Record<string, string>;
  value?: string;
  onChange: (v?: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          onClick={() => onChange(value === o ? undefined : o)}
          aria-pressed={value === o}
          className={cn(
            "touch-hit rounded-full border px-2.5 py-1 text-xs",
            value === o ? "bg-foreground text-background border-foreground" : "hover:bg-muted",
          )}
        >
          {labels[o] ?? o}
        </button>
      ))}
    </div>
  );
}

function SignalCard({ signal }: { signal: Doc<"signals"> }) {
  const approve = useMutation(api.signals.approveReply);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(signal.replyDraft ?? "");
  const [busy, setBusy] = useState(false);
  const approved = signal.replyStatus === "aprovada";
  return (
    <article className="bg-card rise-in min-w-0 rounded-2xl border p-4">
      <header className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">{SOURCE_LABEL[signal.source]}</span>
        <OriginBadge source={signal.source} collectedVia={signal.collectedVia} />
        {typeof signal.rating === "number" && (
          <span className="flex items-center gap-0.5 text-amber-600" role="img" aria-label={`Nota ${signal.rating} de 5`}>
            {Array.from({ length: 5 }, (_, i) => (
              <Star key={i} className={cn("size-3", i < signal.rating! ? "fill-current" : "opacity-25")} />
            ))}
          </span>
        )}
        <span className="text-muted-foreground">
          {signal.author} · {relativeTime(signal.date)}
        </span>
        {signal.sentiment && <span className={cn("rounded-full px-2 py-0.5", SENTIMENT_STYLE[signal.sentiment])}>{signal.sentiment}</span>}
        {signal.themes?.map((t) => (
          <span key={t} className="text-muted-foreground rounded-full border px-2 py-0.5">
            {THEME_LABEL[t] ?? t}
          </span>
        ))}
      </header>
      <p className="text-[15px] leading-relaxed break-words">{signal.text}</p>
      {signal.replyDraft && (
        <div
          className={cn(
            "mt-3 rounded-xl border-l-4 p-3 text-sm",
            approved ? "border-basil bg-emerald-50/60" : "border-mustard bg-amber-50/60",
          )}
        >
          <p className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs">
            <MessageSquareReply className="size-3.5" />
            {approved ? <span className="text-basil font-medium">Aprovada · falta publicar</span> : "Rascunho da Lia"}
          </p>
          {editing ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="bg-white" rows={3} aria-label="Editar resposta" />
          ) : (
            <p>{signal.replyDraft}</p>
          )}
          {approved ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button
                size="sm"
                variant="outline"
                className="bg-white"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(signal.replyDraft!);
                    toast.success(`Resposta copiada — cole no ${SOURCE_LABEL[signal.source] ?? "app"}`);
                  } catch {
                    toast.error("Não deu para copiar. Selecione o texto e copie manualmente.");
                  }
                }}
              >
                <Copy /> Copiar resposta
              </Button>
              <span className="text-muted-foreground text-xs">
                Publicar direto no {SOURCE_LABEL[signal.source] ?? "canal"} chega com a conexão oficial. Por enquanto, copie e cole.
              </span>
            </div>
          ) : (
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                className="bg-basil hover:bg-basil/90 text-white"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await approve({ signalId: signal._id, text: editing ? draft : signal.replyDraft! });
                    setEditing(false);
                    toast.success("Resposta aprovada · falta publicar");
                  } catch (error) {
                    toast.error((error as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Check />} Aprovar
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditing(!editing)}>
                {editing ? "Cancelar" : "Editar"}
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
