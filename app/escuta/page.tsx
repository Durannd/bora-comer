"use client";

import { useMutation, useQuery } from "convex/react";
import {
  BellRing,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  Copy,
  Loader2,
  MessageSquareReply,
  SlidersHorizontal,
  Star,
  Undo2,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { RoleNote } from "@/components/app/role-note";
import { SimulateNegativeButton } from "@/components/app/alert-settings";
import { celebrate } from "@/components/plan/celebrate";
import { prefersReducedMotion } from "@/components/plan/types";
import { OriginBadge, ReputationStrip } from "@/components/app/reputation-card";
import { SlaCard } from "@/components/app/sla-card";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { BATCH_MAX, overdueHours, overdueLabel } from "@/convex/lib/triage";
import { isPraise, relativeTime, signalUrgency, SOURCE_LABEL, THEME_LABEL } from "@/lib/agents";
import { needsYou as needsYouOf, overdue as overdueOf, praiseToApprove as praiseToApproveOf } from "@/lib/counters";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { hasFeature } from "@/convex/lib/features";
import { useCan, useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";

export default function EscutaPage() {
  const say = useRaviVoice();
  const simple = useSimpleInbox();
  const subtitle = "Veja e responda o que os clientes dizem sobre você. A Lia deixa a resposta pronta; você aprova.";
  return (
    <AppShell
      title="Avaliações"
      subtitle={simple ? "Veja o que os clientes dizem sobre você. O Ravi já deixa a resposta escrita." : say(subtitle)}
    >
      {(business) => (
        <Suspense fallback={null}>
          <Inbox business={business} />
        </Suspense>
      )}
    </AppShell>
  );
}

/** Dono simples: sem prazo, filtros nem aprovação em grupo; um botão só, que copia a resposta e abre o site. */
function useSimpleInbox(): boolean {
  const names = useFeature("nomes_agentes");
  const advanced = useFeature("ajustes_avancados");
  return !names || !advanced;
}

const SENTIMENT_STYLE: Record<string, string> = {
  positivo: "bg-emerald-50 text-emerald-800",
  neutro: "bg-stone-100 text-stone-700",
  negativo: "bg-red-50 text-red-800",
};

function Inbox({ business }: { business: Doc<"businesses"> }) {
  const simple = !hasFeature(business, "nomes_agentes") || !hasFeature(business, "ajustes_avancados");
  const say = useRaviVoice();
  const [source, setSource] = useState<string | undefined>();
  const [theme, setTheme] = useState<string | undefined>();
  const [sentiment, setSentiment] = useState<string | undefined>();
  const signals = useQuery(api.signals.list, { businessId: business._id, source, theme, sentiment });
  const stats = useQuery(api.signals.stats, { businessId: business._id });
  // Demo: comentários reais do Instagram (coleta por API) convivem com as avaliações de exemplo.
  const hasRealSignals = Boolean(signals?.some((s) => s.collectedVia && s.collectedVia !== "seed"));
  const approveBatch = useMutation(api.signals.approveBatch);
  const undoBatch = useMutation(api.signals.undoBatch);
  const openAlerts = useQuery(api.alerts.open, { businessId: business._id });
  const urgentIds = useMemo(() => new Set((openAlerts ?? []).map((a) => a.signalId as string)), [openAlerts]);
  const [now] = useState(() => Date.now());
  const [approvingAll, setApprovingAll] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [lastBatch, setLastBatch] = useState<{ batchId: string; approved: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const approveAllRef = useRef<HTMLButtonElement>(null);
  const canReply = useCan("avaliacoes_responder");
  // `?filtro=pendentes` (link do Painel) mostra só o que precisa de você.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // `?filtro=pendentes` (link do Painel) ou `?filtro=atrasadas` (card do SLA); `?sinal=<id>` (alerta) rola até o card.
  // Sem os filtros na tela, o link antigo mostra tudo (senão não haveria como sair do filtro).
  const filtro = simple ? null : searchParams.get("filtro");
  const overdueOnly = filtro === "atrasadas";
  const pendingOnly = filtro === "pendentes" || overdueOnly;
  const highlight = searchParams.get("sinal");
  const setFilter = (value: "pendentes" | "atrasadas" | null) =>
    router.replace(value ? `${pathname}?filtro=${value}` : pathname, { scroll: false });
  const activeFilters = [source, theme, sentiment].filter(Boolean).length;

  const { needsYou, answered, praise } = useMemo(() => {
    // Ordem estável: urgência, depois pendentes antes dos já aprovados, depois o mais recente.
    const sorted = [...(signals ?? [])].sort(
      (a, b) =>
        signalUrgency(a) - signalUrgency(b) ||
        Number(a.replyStatus === "aprovada") - Number(b.replyStatus === "aprovada") ||
        b.date - a.date,
    );
    const nonPraise = sorted.filter((s) => !isPraise(s));
    if (overdueOnly) return { needsYou: overdueOf(sorted, now), answered: [], praise: [] };
    // "Precisa de você" só com as pendentes de verdade (mesma regra do contador e do Hoje); as que já têm
    // resposta aprovada vão para "Já respondidas", fora da fila.
    const pending = needsYouOf(nonPraise);
    const pendingIds = new Set(pending.map((s) => s._id));
    return {
      needsYou: pending,
      answered: pendingOnly ? [] : nonPraise.filter((s) => !pendingIds.has(s._id)),
      praise: pendingOnly ? [] : sorted.filter((s) => isPraise(s)),
    };
  }, [signals, pendingOnly, overdueOnly, now]);
  const praiseToApprove = praiseToApproveOf(praise);
  // Mesma regra do Painel: não é elogio e ainda não tem resposta aprovada.
  const pendingCount = needsYouOf(signals ?? []).length;
  const overdueCount = overdueOf(signals ?? [], now).length;

  // Alerta do Painel: rola até o sinal destacado (o destaque em si é só CSS, sem estado).
  useEffect(() => {
    if (!highlight || !signals) return;
    document.getElementById(`sinal-${highlight}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlight, signals]);

  async function undo(batchId: string) {
    try {
      const { restored } = await undoBatch({ businessId: business._id, batchId });
      if (restored) toast.success(`${restored} ${restored === 1 ? "aprovação desfeita" : "aprovações desfeitas"}`);
      else toast.info("Esse lote já tinha sido desfeito.");
      setLastBatch(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  // Lote no servidor (atômico, revalida cada elogio). Mais de 50: fatias de 50; o Desfazer desfaz a última fatia.
  async function approveAllPraise() {
    setApprovingAll(true);
    let approved = 0;
    let skipped = 0;
    let last: { batchId: string; approved: number } | null = null;
    try {
      for (let i = 0; i < praiseToApprove.length; i += BATCH_MAX) {
        const slice = praiseToApprove.slice(i, i + BATCH_MAX);
        const res = await approveBatch({ businessId: business._id, ids: slice.map((s) => s._id), source });
        approved += res.approved;
        skipped += res.skipped.length;
        if (res.batchId) last = { batchId: res.batchId, approved: res.approved };
      }
      if (approved > 0) celebrate(approveAllRef.current);
      setConfirmOpen(false);
      setLastBatch(last);
      const sliced = praiseToApprove.length > BATCH_MAX;
      toast.success(`${approved} ${approved === 1 ? "resposta aprovada" : "respostas aprovadas"} · falta publicar`, {
        description: [
          skipped ? `${skipped} pulada${skipped === 1 ? "" : "s"} (conferimos cada uma)` : "",
          sliced && last ? `Desfazer vale para o último grupo (${last.approved}).` : "",
        ]
          .filter(Boolean)
          .join(" "),
        duration: 10000,
        action: last ? { label: "Desfazer", onClick: () => undo(last!.batchId) } : undefined,
      });
    } catch (error) {
      toast.error(`Parou em ${approved} de ${praiseToApprove.length}: ${errorMessage(error)}`);
    } finally {
      setApprovingAll(false);
    }
  }
  const praiseLabel = `Aprovar ${praiseToApprove.length} ${praiseToApprove.length === 1 ? "elogio" : "elogios"}${source ? ` do ${SOURCE_LABEL[source] ?? source}` : ""}`;

  return (
    <div className="space-y-5">
      <ReputationStrip businessId={business._id} />
      {business.isDemo && (
        // Um aviso curto só: o selo "Demo" do menu já marca o negócio inteiro como exemplo.
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
          <p className="min-w-0 flex-1 basis-60">
            {hasRealSignals
              ? "Negócio fictício: as avaliações sem selo são inventadas, de exemplo. As com selo de origem (ex.: “Instagram · API oficial”) são comentários reais, coletados da conta da demo."
              : "Avaliações inventadas, de exemplo. No seu negócio, elas chegam do Google, iFood, Instagram e Reclame Aqui."}
          </p>
          <SimulateNegativeButton business={business} />
        </div>
      )}
      <div className={cn("grid gap-4", !simple && "lg:grid-cols-[260px_1fr] lg:gap-6")}>
        {!simple && (
        <aside
          className="scrollbar-thin min-w-0 space-y-4 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto"
          aria-label="Filtros e temas"
        >
          {/* No celular o painel fica no topo, recolhido: antes ele ficava embaixo de dezenas de cartões. */}
          <button
            type="button"
            onClick={() => setPanelOpen(!panelOpen)}
            aria-expanded={panelOpen}
            aria-controls="escuta-painel"
            className="bg-card flex min-h-11 w-full items-center gap-2 rounded-xl border px-4 text-sm font-medium lg:hidden"
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            Filtros e temas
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
            <p className="text-muted-foreground px-1 text-[11px] leading-relaxed">
              Privacidade (LGPD): guardamos só texto, nota e data. O nome do autor vira um código. Na página pública da casa aparecem até 6 trechos de avaliações boas (nota 4 ou 5), sem o nome de quem escreveu e sem telefone ou e-mail.
              {business.isDemo ? "" : " Avaliações com o selo “exemplo” são inventadas; as demais vieram do site de verdade."}
            </p>
          </div>
        </aside>
        )}

        <div className="min-w-0 space-y-6">
          {!simple && praiseToApprove.length > 0 && !pendingOnly && canReply && (
            <div className="border-basil/30 bg-basil/10 flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3">
              <p className="min-w-0 flex-1 basis-56 text-sm">
                <b className="font-display text-lg">{praiseToApprove.length}</b>{" "}
                {praiseToApprove.length === 1 ? "elogio com resposta pronta" : "elogios com resposta pronta"}. Aprove de uma vez;
                reclamações continuam uma a uma.
              </p>
              <Button
                className="bg-basil hover:bg-basil/90 min-h-11 text-white md:min-h-9"
                disabled={approvingAll}
                onClick={() => {
                  setReviewed(false);
                  setConfirmOpen(true);
                }}
              >
                <CheckCheck /> {praiseLabel}
              </Button>
            </div>
          )}
          {!simple && <SlaCard businessId={business._id} compact />}
          {!simple && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="O que mostrar">
            <button
              type="button"
              aria-pressed={!pendingOnly}
              onClick={() => setFilter(null)}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm",
                !pendingOnly ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
              )}
            >
              Tudo
            </button>
            <button
              type="button"
              aria-pressed={pendingOnly && !overdueOnly}
              onClick={() => setFilter("pendentes")}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm",
                pendingOnly && !overdueOnly ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
              )}
            >
              Só o que precisa de você{signals ? ` (${pendingCount})` : ""}
            </button>
            <button
              type="button"
              aria-pressed={overdueOnly}
              onClick={() => setFilter("atrasadas")}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm",
                overdueOnly ? "border-red-700 bg-red-700 text-white" : "bg-card hover:bg-muted",
              )}
            >
              Só atrasadas{signals ? ` (${overdueCount})` : ""}
            </button>
            {lastBatch && (
              <Button variant="outline" className="min-h-11 rounded-full" onClick={() => undo(lastBatch.batchId)}>
                <Undo2 /> Desfazer o último grupo ({lastBatch.approved})
              </Button>
            )}
          </div>
          )}
          {signals === undefined ? (
            <div className="space-y-3" aria-busy="true" aria-label="Carregando avaliações">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-28 w-full rounded-2xl" />
              ))}
            </div>
          ) : signals.length === 0 ? (
            <p className="text-muted-foreground text-sm">{simple ? "Nenhuma avaliação ainda. Quando chegar uma, ela aparece aqui." : "Nada com esses filtros."}</p>
          ) : pendingOnly && needsYou.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {overdueOnly ? "Nada atrasado" : "Nada esperando sua resposta"}
              {activeFilters ? " com esses filtros" : ""}.
            </p>
          ) : (
            <>
              {needsYou.length > 0 && (
                <section aria-labelledby="precisa-titulo" className="space-y-3">
                  <div>
                    <h2 id="precisa-titulo" className="font-display text-xl">
                      Precisa de você (<AnimatedCount value={needsYou.length} />)
                    </h2>
                    <p className="text-muted-foreground text-xs">
                      {simple
                        ? "As mais urgentes primeiro."
                        : `Ainda sem resposta aprovada${activeFilters ? ", com os filtros escolhidos" : ", entre todas as avaliações guardadas"}. Notas baixas, Reclame Aqui, cobrança e perguntas primeiro.`}
                    </p>
                  </div>
                  {needsYou.map((s) => (
                    <SignalCard
                      key={s._id}
                      signal={s}
                      now={now}
                      urgent={urgentIds.has(s._id)}
                      highlighted={highlight === s._id}
                      demo={Boolean(business.isDemo)}
                    />
                  ))}
                </section>
              )}
              {answered.length > 0 && (
                <section aria-labelledby="respondidas-titulo" className="space-y-3">
                  <div>
                    <h2 id="respondidas-titulo" className="font-display text-xl">
                      Já respondidas ({answered.length})
                    </h2>
                    <p className="text-muted-foreground text-xs">
                      {simple ? "Se ainda não colou a resposta no site, copie de novo aqui." : "Resposta aprovada. Não precisam mais de você."}
                    </p>
                  </div>
                  {answered.map((s) => (
                    <SignalCard
                      key={s._id}
                      signal={s}
                      now={now}
                      urgent={urgentIds.has(s._id)}
                      highlighted={highlight === s._id}
                      demo={Boolean(business.isDemo)}
                    />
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
                      <p className="text-muted-foreground text-xs">{say("Agradecer rende cliente fiel. A Lia já escreveu as respostas.")}</p>
                    </div>
                  </div>
                  {praise.map((s) => (
                    <SignalCard
                      key={s._id}
                      signal={s}
                      now={now}
                      urgent={urgentIds.has(s._id)}
                      highlighted={highlight === s._id}
                      demo={Boolean(business.isDemo)}
                    />
                  ))}
                </section>
              )}
            </>
          )}
        </div>
        <Dialog open={confirmOpen} onOpenChange={(o) => !approvingAll && setConfirmOpen(o)}>
          <DialogContent>
            <DialogTitle>{praiseLabel}?</DialogTitle>
            <DialogDescription>
              Só elogios com resposta pronta{source ? ` do ${SOURCE_LABEL[source] ?? source}` : ""}. Reclamações nunca entram no grupo: elas
              são uma a uma. Dá para desfazer por 10 minutos.
            </DialogDescription>
            <ul className="space-y-2 text-sm">
              {praiseToApprove.slice(0, 3).map((s) => (
                <li key={s._id} className="rounded-lg border-l-4 border-emerald-600 bg-emerald-50/60 p-2">
                  <span className="text-muted-foreground block text-[11px]">
                    {SOURCE_LABEL[s.source]} · {s.author}
                  </span>
                  {s.replyDraft}
                </li>
              ))}
            </ul>
            {praiseToApprove.length > 3 && <p className="text-muted-foreground text-xs">e mais {praiseToApprove.length - 3}.</p>}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={reviewed} onCheckedChange={(c) => setReviewed(c === true)} /> Li algumas antes de aprovar (opcional)
            </label>
            <DialogFooter>
              <Button variant="outline" disabled={approvingAll} onClick={() => setConfirmOpen(false)}>
                Cancelar
              </Button>
              <Button
                ref={approveAllRef}
                className="bg-basil hover:bg-basil/90 text-white max-md:min-h-11"
                disabled={approvingAll}
                onClick={approveAllPraise}
              >
                {approvingAll ? <Loader2 className="animate-spin" /> : <CheckCheck />} Aprovar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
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

function SignalCard({
  signal,
  now,
  urgent,
  highlighted,
  demo,
}: {
  signal: Doc<"signals">;
  now: number;
  urgent?: boolean;
  highlighted?: boolean;
  demo?: boolean;
}) {
  const approve = useMutation(api.signals.approveReply);
  const simple = useSimpleInbox();
  const say = useRaviVoice();
  const undoBatch = useMutation(api.signals.undoBatch);
  const canReply = useCan("avaliacoes_responder");
  const late = overdueHours(signal, now);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState(signal.replyDraft ?? "");
  const [busy, setBusy] = useState(false);
  // Saída animada ao aprovar: o cartão encolhe e some antes de a lista reordenar (ou tirá-lo da vista).
  const [leaving, setLeaving] = useState(false);
  const approved = signal.replyStatus === "aprovada";

  /** Copiar já conta como respondida. Se a resposta promete algo que a casa não oferece, o aviso fica na tela. */
  async function markAnswered() {
    if (busy) return;
    setBusy(true);
    try {
      const { batchId } = await approve({ signalId: signal._id, text: editing ? draft : signal.replyDraft! });
      setEditing(false);
      toast.success("Marcamos como respondida.", {
        duration: 10000,
        action: batchId
          ? {
              label: "Desfazer",
              onClick: () => void undoBatch({ businessId: signal.businessId, batchId }).catch((e) => toast.error(errorMessage(e))),
            }
          : undefined,
      });
    } catch (error) {
      toast.error("Antes de colar, mude o texto da resposta.", { description: errorMessage(error), duration: Infinity, closeButton: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity,scale] duration-300 ease-out motion-reduce:transition-none",
        leaving ? "grid-rows-[0fr] scale-[0.97] opacity-0" : "grid-rows-[1fr]",
      )}
    >
      <article
        id={`sinal-${signal._id}`}
        className={cn(
          "bg-card rise-in min-h-0 min-w-0 scroll-mt-24 overflow-hidden rounded-2xl border p-4",
          leaving && "pointer-events-none",
          urgent && "border-red-300",
          highlighted && "ring-ember/60 ring-2 ring-offset-2",
        )}
      >
        <header className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          {urgent && (
            <span className="flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 font-semibold text-white">
              <BellRing className="size-3" aria-hidden="true" /> Nova · urgente
            </span>
          )}
          {!simple && late > 0 && (
            <span className="flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 font-medium text-red-800">
              <Clock className="size-3" aria-hidden="true" /> {overdueLabel(late)}
            </span>
          )}
          <span className="font-medium">{SOURCE_LABEL[signal.source]}</span>
          {/* Na demo o aviso é um só, no topo da página (não um selo em cada cartão). */}
          {!(demo && signal.collectedVia === "seed") && <OriginBadge source={signal.source} collectedVia={signal.collectedVia} />}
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
          {signal.sentiment && (
            <span className={cn("rounded-full px-2 py-0.5", SENTIMENT_STYLE[signal.sentiment])}>{signal.sentiment}</span>
          )}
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
              "mt-3 rounded-xl border-l-4 px-3 py-2 text-[13px] leading-relaxed",
              approved ? "border-basil bg-emerald-50/60" : "border-mustard bg-amber-50/60",
            )}
          >
            <p className="text-muted-foreground mb-0.5 flex items-center gap-1.5 text-xs">
              <MessageSquareReply className="size-3.5" />
              {approved ? <span className="text-basil font-medium">{simple ? "Resposta pronta" : "Aprovada · falta publicar"}</span> : say("Rascunho da Lia", "Resposta que o Ravi escreveu")}
            </p>
            {editing ? (
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                className="bg-white"
                rows={3}
                aria-label="Editar resposta"
                autoFocus
                onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
              />
            ) : (
              // Rascunho compacto: 3 linhas; o resto abre num toque.
              <>
                <p className={cn(!expanded && "line-clamp-3")}>{signal.replyDraft}</p>
                {signal.replyDraft.length > 180 && (
                  <button
                    type="button"
                    className="text-ember touch-hit text-xs font-medium hover:underline"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? "Mostrar menos" : "Ler resposta inteira"}
                  </button>
                )}
              </>
            )}
            {simple ? (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap gap-2 [&>*]:min-h-11 [&>*]:max-sm:w-full">
                  <CopyReplyButton text={editing ? draft : signal.replyDraft} source={signal.source} main onCopy={approved || !canReply ? undefined : markAnswered} />
                  {!approved && canReply && (
                    <Button variant="outline" disabled={busy} onClick={() => setEditing(!editing)}>
                      {editing ? "Cancelar" : "Mudar o texto"}
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground text-sm">No {SOURCE_LABEL[signal.source] ?? "site"}, toque em Responder e cole.</p>
              </div>
            ) : approved ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <CopyReplyButton text={signal.replyDraft} source={signal.source} />
                <span className="text-muted-foreground text-xs">
                  Falta publicar: copie e cole a resposta no {SOURCE_LABEL[signal.source] ?? "canal"}. Publicar direto chega com a conexão
                  oficial.
                </span>
              </div>
            ) : !canReply ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <CopyReplyButton text={editing ? draft : signal.replyDraft} source={signal.source} />
                <RoleNote cap="avaliacoes_responder" />
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="bg-basil hover:bg-basil/90 text-white max-md:min-h-11 max-md:px-4"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    if (!prefersReducedMotion()) {
                      setLeaving(true);
                      await new Promise((r) => setTimeout(r, 280));
                    }
                    try {
                      const text = editing ? draft : signal.replyDraft!;
                      const { batchId } = await approve({ signalId: signal._id, text });
                      setEditing(false);
                      // L15: diz o que falta (copiar e colar no canal) e dá para desfazer enquanto não foi publicada.
                      toast.success("Resposta aprovada", {
                        description: `Falta publicar: copie e cole no ${SOURCE_LABEL[signal.source] ?? "canal"}.`,
                        duration: 10000,
                        action: batchId
                          ? {
                              label: "Desfazer",
                              onClick: async () => {
                                try {
                                  const { restored } = await undoBatch({ businessId: signal.businessId, batchId });
                                  if (restored) toast.success("Aprovação desfeita: a resposta voltou para o rascunho");
                                  else toast.info("Essa aprovação já tinha sido desfeita.");
                                } catch (error) {
                                  toast.error(errorMessage(error));
                                }
                              },
                            }
                          : undefined,
                        cancel: { label: "Copiar resposta", onClick: () => void copyReply(text, signal.source) },
                      });
                    } catch (error) {
                      toast.error(errorMessage(error));
                    } finally {
                      // Em "Tudo" o cartão continua na lista (já aprovado): volta a aparecer no novo estado.
                      setLeaving(false);
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? <Loader2 className="animate-spin" /> : <Check />} Aprovar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="max-md:min-h-11 max-md:px-4"
                  disabled={busy}
                  onClick={() => setEditing(!editing)}
                >
                  {editing ? "Cancelar" : "Editar"}
                </Button>
                {/* L15: copiar em todos os filtros, não só depois de aprovar. */}
                <CopyReplyButton text={editing ? draft : signal.replyDraft} source={signal.source} ghost />
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}

async function copyReply(text: string, source: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Resposta copiada. Cole no ${SOURCE_LABEL[source] ?? "app"}`);
  } catch {
    toast.error("Não deu para copiar. Selecione o texto e copie manualmente.");
  }
}

/** Onde o dono cola a resposta. O canal abre no mesmo toque que copia. */
const PAINEL_DO_CANAL: Record<string, string> = {
  google: "https://business.google.com/reviews",
  ifood: "https://portal.ifood.com.br",
};

function CopyReplyButton({
  text,
  source,
  ghost,
  main,
  onCopy,
}: {
  text: string;
  source: string;
  ghost?: boolean;
  /** Botão principal do cartão (dono simples). */
  main?: boolean;
  onCopy?: () => void;
}) {
  const painel = PAINEL_DO_CANAL[source];
  const props = {
    size: main ? "default" : "sm",
    variant: main ? "default" : ghost ? "ghost" : "outline",
    className: main ? "bg-basil hover:bg-basil/90 text-white" : cn("max-md:min-h-11 max-md:px-4", !ghost && "bg-white"),
    onClick: () => {
      void copyReply(text, source);
      onCopy?.();
    },
  } as const;
  if (!painel)
    return (
      <Button {...props}>
        <Copy /> Copiar resposta
      </Button>
    );
  return (
    <Button {...props} asChild>
      <a href={painel} target="_blank" rel="noopener noreferrer">
        <Copy /> {main ? "Copiar resposta e abrir o" : "Copiar e abrir o"} {SOURCE_LABEL[source]}
      </a>
    </Button>
  );
}

/** Número que "rola" quando muda (o contador de pendentes descendo ao aprovar). */
function AnimatedCount({ value }: { value: number }) {
  // Guarda o valor anterior no estado (ajuste durante o render, sem efeito) para saber se desceu.
  const [seen, setSeen] = useState({ value, down: false });
  if (seen.value !== value) setSeen({ value, down: value < seen.value });
  const down = seen.down;
  return (
    <span
      key={value}
      className={cn(
        "inline-block tabular-nums",
        down && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-300",
      )}
    >
      {value}
    </span>
  );
}
