"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { ArrowRight, Bot, CheckCircle2, ClipboardList, Clock, Loader2, MessageCircle, Quote, Target, X, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { GuardBadge } from "@/components/app/guard-badge";
import { DiaryBadge, KindBadge } from "@/components/app/ui-bits";
import { setCopilotPrefill } from "@/components/copilot/prefill";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoleNote } from "@/components/app/role-note";
import { actionMinutes, actionXp, BUCKET_LABEL, bucketOf, delegateCap, formatMinutes } from "@/convex/lib/plan";
import { useCan } from "@/hooks/use-business";
import { AGENTS, SOURCE_LABEL } from "@/lib/agents";
import { plainText, splitPrinciples } from "@/lib/plain-text";
import { cn } from "@/lib/utils";
import { celebrate } from "./celebrate";
import { delegateOf, KIND_ICON, KIND_TONE, type PlanAction } from "./types";
import { WorkOrderSheet } from "./work-order-sheet";
import { errorMessage } from "@/lib/errors";

/** `actions.delegate` pode devolver só a mensagem ou `{ message, href? }`. */
function delegateResult(res: unknown): { message: string; href?: string } {
  if (typeof res === "string") return { message: res };
  if (res && typeof res === "object") {
    const r = res as { message?: unknown; href?: unknown };
    return {
      message: typeof r.message === "string" && r.message ? r.message : "Pronto!",
      href: typeof r.href === "string" && r.href ? r.href : undefined,
    };
  }
  return { message: "Pronto!" };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

const errorText = (error: unknown) => errorMessage(error);

/** Rótulo do "Fazer por mim" depois que o agente entregou, pelo destino do resultado. */
function delegatedLabel(href: string): string {
  if (href.startsWith("/estudio")) return "Post pronto → ver em Posts";
  if (href.startsWith("/escuta")) return "Respostas prontas → ver em Avaliações";
  // Hrefs antigos (/visibilidade, /mercado, /tendencias) seguem no banco: redirecionam para a Inteligência.
  if (href.startsWith("/visibilidade") || href.startsWith("/inteligencia?aba=ias")) return "Teste pedido → ver em Oportunidades";
  if (href.startsWith("/mercado") || href.startsWith("/inteligencia?aba=concorrentes")) return "Pedido feito → ver em Concorrentes";
  if (href.startsWith("/tendencias") || href.startsWith("/inteligencia")) return "Pedido feito → ver em Assuntos em alta";
  return "Pronto → ver em Hoje";
}

/** Cartão do modo foco: por quê, passos, tempo, impacto e os três caminhos (fazer por mim, perguntar, concluir). */
export function ActionCard({
  action: a,
  businessId,
  position,
  onCompleted,
}: {
  action: PlanAction;
  businessId: Id<"businesses">;
  position?: string;
  onCompleted?: (a: PlanAction) => void;
}) {
  const toggle = useMutation(api.actions.toggle);
  const toggleStep = useMutation(api.actions.toggleStep).withOptimisticUpdate((store, { actionId, index }) => {
    const list = store.getQuery(api.actions.list, { businessId });
    if (!list) return;
    store.setQuery(
      api.actions.list,
      { businessId },
      list.map((x) =>
        x._id === actionId && x.steps ? { ...x, steps: x.steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s)) } : x,
      ),
    );
  });
  const delegate = useAction(api.actions.delegate);
  const router = useRouter();
  const doneRef = useRef<HTMLButtonElement>(null);
  const [delegating, setDelegating] = useState(false);
  const [watchSince, setWatchSince] = useState<number | null>(null);
  const [completing, setCompleting] = useState(false);
  const [osOpen, setOsOpen] = useState(false);

  const Icon = KIND_ICON[a.kind];
  const agent = delegateOf(a);
  // M6: sem a permissão do agente, no lugar do botão vai a linha dizendo quem pode.
  const delegateNeeds = agent ? delegateCap(agent) : "acoes_gerir";
  const canManage = useCan("acoes_gerir");
  const canDelegate = useCan(delegateNeeds) && canManage;
  const steps = a.steps ?? [];
  const stepsDone = steps.filter((s) => s.done).length;
  const allSteps = steps.length > 0 && stepsDone === steps.length;
  const done = a.status === "feita";
  const minutes = actionMinutes(a);
  const xp = actionXp(a);
  const why = plainText(a.why || a.insightMetric || (a.insightTitle ? `Diagnóstico do Davi: ${a.insightTitle}` : ""));
  const { text: detail, principles } = splitPrinciples(a.detail);
  const bucketLabel = BUCKET_LABEL[bucketOf(a)];
  // "Esta semana · esta semana": o prazo só aparece quando diz algo além do grupo.
  const showDue = Boolean(a.dueLabel) && norm(a.dueLabel) !== norm(bucketLabel);
  const hasSource = a.evidence.length > 0 || Boolean(a.insightTitle) || Boolean(a.trendLabel);

  const complete = async () => {
    setCompleting(true);
    try {
      await toggle({ actionId: a._id });
      if (!done) {
        celebrate(doneRef.current);
        toast.success(`+${xp} XP · ${a.title}`);
        onCompleted?.(a);
      }
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setCompleting(false);
    }
  };

  const runDelegate = async () => {
    if (!agent) return;
    setDelegating(true);
    setWatchSince(Date.now());
    const name = AGENTS[agent].name;
    const id = toast.loading(`${name} está trabalhando nisso…`, { description: "Acompanhe o passo a passo no cartão." });
    try {
      const { message, href } = delegateResult(await delegate({ actionId: a._id }));
      toast.success(message, {
        id,
        description: undefined,
        duration: href ? 6000 : 4000,
        action: href ? { label: "Abrir", onClick: () => router.push(href) } : undefined,
      });
    } catch (error) {
      toast.error(errorText(error), { id, description: undefined });
    } finally {
      setDelegating(false);
    }
  };

  const askCopilot = () => {
    setCopilotPrefill(
      `Me ajuda a fazer esta ação do plano da semana: "${a.title}". ${detail}${a.why ? ` Motivo: ${plainText(a.why)}.` : ""} Por onde eu começo?`,
    );
    router.push("/copiloto");
  };

  return (
    <article
      className={cn("bg-card flex h-full flex-col gap-4 rounded-2xl border p-4 shadow-sm sm:p-5", done && "opacity-70")}
      aria-label={`${position ? `${position}: ` : ""}${a.title}`}
    >
      <header className="flex items-start gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", KIND_TONE[a.kind])} aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
            <KindBadge kind={a.kind} />
            <GuardBadge guard={a.guard} />
            {a.usedDiary && <DiaryBadge />}
            <span className="text-ember font-medium">{done ? "Concluída" : bucketLabel}</span>
            {showDue && !done && <span className="text-muted-foreground">· {a.dueLabel}</span>}
            {position && <span className="text-muted-foreground ml-auto tabular-nums">{position}</span>}
          </div>
          <h3 className={cn("font-display text-xl leading-snug", done && "line-through")}>{a.title}</h3>
        </div>
      </header>

      <div>
        <p className="text-muted-foreground text-sm">{detail}</p>
        {principles.length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Boas práticas usadas">
            {principles.map((p) => (
              <span
                key={p}
                className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px]"
                title="Boa prática de marketing que a Maya usou para priorizar esta ação"
              >
                {p}
              </span>
            ))}
          </p>
        )}
      </div>

      {(why || hasSource) && (
        <div className="bg-mustard/10 rounded-xl border border-amber-200/70 p-3 text-sm">
          {why && (
            <p className="flex gap-2">
              <Quote className="text-mustard mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-medium">Por quê: </span>
                {why}
              </span>
            </p>
          )}
          {hasSource && (
            <details className={cn(why && "mt-2")}>
              <summary className="text-ember flex min-h-11 cursor-pointer items-center text-xs font-medium sm:min-h-0">
                {a.evidence.length > 0 ? `Ver ${a.evidence.length} avaliações que motivaram` : "Ver de onde veio"}
              </summary>
              <ul className="mt-2 space-y-1.5">
                {a.evidence.map((e, i) => (
                  <li key={i} className="bg-background/80 rounded-lg px-3 py-2 text-xs">
                    <span className="text-muted-foreground">
                      {SOURCE_LABEL[e.source] ?? e.source}
                      {e.rating !== null ? ` · ${e.rating}★` : ""} · {e.author}
                    </span>
                    <p className="mt-0.5">
                      {e.url ? (
                        <a href={e.url} target="_blank" rel="noopener noreferrer" className="touch-hit hover:underline">
                          “{e.text}” <span className="text-ember">↗</span>
                        </a>
                      ) : (
                        <>“{e.text}”</>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex flex-wrap gap-3 text-xs">
                {a.evidence.length > 0 && (
                  <Link href="/escuta" className="text-ember touch-hit inline-flex items-center gap-1 hover:underline">
                    Abrir em Avaliações <ArrowRight className="size-3" aria-hidden="true" />
                  </Link>
                )}
                {a.insightTitle && (
                  <Link href="/" className="text-ember touch-hit inline-flex items-center gap-1 hover:underline">
                    Diagnóstico: {a.insightTitle} <ArrowRight className="size-3" aria-hidden="true" />
                  </Link>
                )}
                {a.trendLabel && (
                  <Link href="/inteligencia?aba=tendencias" className="text-ember touch-hit inline-flex items-center gap-1 hover:underline">
                    Tendência: {a.trendLabel} <ArrowRight className="size-3" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </details>
          )}
        </div>
      )}

      {steps.length > 0 && (
        <fieldset>
          <legend className="text-muted-foreground mb-2 text-xs font-medium">
            Passo a passo{a.workOrderNumber !== null ? ` (mesmos da ordem de serviço #${a.workOrderNumber})` : ""} · {stepsDone}/
            {steps.length}
          </legend>
          <ul className="space-y-1">
            {steps.map((s, i) => {
              const id = `step-${a._id}-${i}`;
              return (
                <li key={i}>
                  <label
                    htmlFor={id}
                    className="hover:bg-muted/60 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm"
                  >
                    <Checkbox
                      id={id}
                      checked={s.done}
                      disabled={a.workOrderStatus === "verificada" || !canManage}
                      onCheckedChange={() => void toggleStep({ actionId: a._id, index: i }).catch((e) => toast.error(errorText(e)))}
                      className="data-[state=checked]:border-basil data-[state=checked]:bg-basil touch-hit size-5"
                    />
                    <span className={cn(s.done && "text-muted-foreground line-through")}>{s.text}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      )}

      <div className="flex flex-wrap gap-2 text-xs">
        <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1">
          <Clock className="size-3.5" aria-hidden="true" /> ≈ {formatMinutes(minutes)}
        </span>
        <span className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1">
          <Zap className="text-mustard size-3.5" aria-hidden="true" /> +{xp} XP
        </span>
        {a.expectedImpact && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-900">
            <Target className="size-3.5" aria-hidden="true" /> {plainText(a.expectedImpact)}
          </span>
        )}
      </div>

      {watchSince !== null && agent && (
        <AgentLog businessId={businessId} agent={agent} since={watchSince} onClose={() => setWatchSince(null)} />
      )}

      {/* auto-fit: 3 colunas só quando cabem; no tablet com a barra lateral o texto saía do botão. */}
      <div className="mt-auto grid grid-cols-[repeat(auto-fit,minmax(12.5rem,1fr))] gap-2">
        {agent && !done && a.delegatedAt && a.delegateHref ? (
          // Já entregue: o botão vira o link para o resultado (não dá para pedir de novo sem querer).
          <Button variant="outline" asChild className="min-h-11 border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100">
            <Link href={a.delegateHref}>
              <CheckCircle2 /> {delegatedLabel(a.delegateHref)}
            </Link>
          </Button>
        ) : agent && !done && !canDelegate ? (
          <RoleNote cap={canManage ? delegateNeeds : "acoes_gerir"} className="min-h-11" />
        ) : agent && !done ? (
          <Button variant="outline" onClick={runDelegate} disabled={delegating} className="min-h-11">
            {delegating ? <Loader2 className="animate-spin" /> : <Bot />}
            {delegating ? `${AGENTS[agent].name} trabalhando…` : `Fazer por mim (${AGENTS[agent].name})`}
          </Button>
        ) : a.kind === "operacional" && a.workOrderNumber !== null ? (
          <Button variant="outline" asChild className="min-h-11">
            <Link href={a.workOrderId ? `/ordens/${a.workOrderId}/imprimir` : "/"}>
              <ClipboardList /> Ver OS #{a.workOrderNumber}
            </Link>
          </Button>
        ) : a.kind === "operacional" && !done && canManage ? (
          <Button variant="outline" onClick={() => setOsOpen(true)} className="min-h-11">
            <ClipboardList /> Virar ordem de serviço
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        <Button variant="outline" onClick={askCopilot} className="min-h-11">
          <MessageCircle /> Perguntar ao Assistente
        </Button>
        <Button
          ref={doneRef}
          onClick={complete}
          // M7: concluir/reabrir exige acoes_gerir no servidor.
          disabled={completing || !canManage}
          title={canManage ? undefined : "Seu papel não permite marcar ações do plano"}
          className={cn(
            "min-h-11 text-white",
            done ? "bg-stone-500 hover:bg-stone-600" : "bg-basil hover:bg-basil/90",
            allSteps && !done && "ring-basil/40 ring-4",
          )}
        >
          {completing ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
          {done ? "Reabrir" : "Concluir"}
        </Button>
      </div>
      {osOpen && <WorkOrderSheet action={a} businessId={businessId} open={osOpen} onOpenChange={setOsOpen} />}
    </article>
  );
}

/** Log ao vivo da execução do agente (do escritório virtual); fica até o agente terminar. */
function AgentLog({
  businessId,
  agent,
  since,
  onClose,
}: {
  businessId: Id<"businesses">;
  agent: string;
  since: number;
  onClose: () => void;
}) {
  const runs = useQuery(api.runs.recent, { businessId, limit: 15 });
  // A mais recente desse agente numa janela folgada (o relógio do servidor pode diferir do navegador).
  const run = runs?.find((r) => r.agent === agent && (r.status === "rodando" || r.startedAt >= since - 60000));
  const lines = run?.logs.slice(-3) ?? [];
  const running = !run || run.status === "rodando";
  return (
    <div className="bg-foreground text-background relative rounded-xl p-3 pr-8 font-mono text-[11px]" role="status" aria-live="polite">
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar o que o agente fez"
        className="text-background/60 hover:text-background absolute top-1.5 right-1.5 grid size-7 place-items-center after:absolute after:-inset-2 after:content-['']"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
      <p className={cn("mb-1 flex items-center gap-1.5", run?.status === "erro" ? "text-red-300" : "text-mustard")}>
        {running ? (
          <span className="bg-mustard size-1.5 animate-pulse rounded-full motion-reduce:animate-none" aria-hidden="true" />
        ) : run?.status === "ok" ? (
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
        ) : null}
        {run ? run.task : "Chamando o agente…"}
      </p>
      {lines.map((l, i) => (
        <p key={i} className="text-background/80 truncate">
          {l}
        </p>
      ))}
      {run && !running && run.detail && <p className="text-background mt-1">{run.detail}</p>}
    </div>
  );
}
