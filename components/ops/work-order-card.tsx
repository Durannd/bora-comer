"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Play,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { setCopilotPrefill } from "@/components/copilot/prefill";
import { errorText } from "@/components/plan/work-order-sheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/convex/_generated/api";
import {
  canTransition,
  OWNER_LABEL,
  SHIFT_LABEL,
  shareText,
  shortDate,
  STATUS_LABEL,
  THEME_LABEL,
  whatsappShareUrl,
  type Role,
  type WorkOrderStatus,
} from "@/convex/lib/workOrders";
import { SOURCE_LABEL } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { useCan } from "@/hooks/use-business";

export type WorkOrderRow = FunctionReturnType<typeof api.workOrders.list>[number];

const VERDICT_STYLE: Record<string, string> = {
  melhorou: "border-emerald-200 bg-emerald-50 text-emerald-900",
  igual: "border-stone-200 bg-stone-50 text-stone-800",
  piorou: "border-red-200 bg-red-50 text-red-900",
  poucos_dados: "border-amber-200 bg-amber-50 text-amber-900",
};
const VERDICT_LABEL: Record<string, string> = {
  melhorou: "Melhorou",
  igual: "Sem diferença clara",
  piorou: "Piorou",
  poucos_dados: "Poucos dados",
};

/** Cartão da OS no quadro: status, atraso, evidência, resultado e os botões (WhatsApp, Imprimir, mover). */
export function WorkOrderCard({ wo, role, isDemo }: { wo: WorkOrderRow; role: Role; isDemo: boolean }) {
  const setStatus = useMutation(api.workOrders.setStatus);
  const toggleStep = useMutation(api.workOrders.toggleStep);
  const reevaluateNow = useMutation(api.workOrders.reevaluateNow);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  // Fechar sem nenhum passo marcado pede confirmação no próprio cartão (sem confirm() do navegador).
  const [confirmClose, setConfirmClose] = useState(false);
  const noStepsDone = wo.steps.length > 0 && !wo.steps.some((s) => s.done);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(null);
    }
  };
  const move = (to: WorkOrderStatus, ok?: string, confirmNoSteps?: boolean) =>
    run(to, () => setStatus({ workOrderId: wo._id, to, ...(confirmNoSteps && { confirmNoSteps }) }), ok);
  const doneMessage = `OS #${wo.number} feita. Reavaliamos em ${wo.reevaluateDays} dias.`;
  const can = (to: WorkOrderStatus) => canTransition(role, wo.status, to, isDemo).ok;
  // M7: "Reavaliar agora" roda o agente (agentes_rodar no servidor).
  const canReevaluate = useCan("agentes_rodar");
  const result = wo.result;
  const share = whatsappShareUrl(shareText(wo));

  return (
    <article className={cn("bg-card flex flex-col gap-3 rounded-2xl border p-4 shadow-sm", wo.overdue && "border-red-300")}>
      <header>
        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-muted-foreground font-mono">OS #{wo.number}</span>
          <span className="rounded-full bg-stone-100 px-2 py-0.5 font-medium">{OWNER_LABEL[wo.owner]}</span>
          <span className="text-muted-foreground">
            {SHIFT_LABEL[wo.shift]} · até {shortDate(wo.dueAt)}
          </span>
          {wo.overdue && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 font-medium text-white">
              <AlertTriangle className="size-3" aria-hidden="true" /> atrasada
            </span>
          )}
          {wo.example && <span className="rounded-full border border-dashed px-2 py-0.5">exemplo</span>}
        </div>
        <h3 className="font-display text-lg leading-snug">{wo.title}</h3>
        {wo.why && <p className="text-muted-foreground mt-1 text-xs">Por quê: {wo.why}</p>}
      </header>

      {wo.steps.length > 0 && (
        <ul className="space-y-0.5">
          {wo.steps.map((s, i) => {
            const id = `wo-${wo._id}-${i}`;
            return (
              <li key={i}>
                <label htmlFor={id} className="hover:bg-muted/60 flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm">
                  <Checkbox
                    id={id}
                    checked={s.done}
                    disabled={wo.status === "verificada"}
                    onCheckedChange={() => void toggleStep({ workOrderId: wo._id, index: i }).catch((e) => toast.error(errorText(e)))}
                  />
                  <span className={cn(s.done && "text-muted-foreground line-through")}>{s.text}</span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {wo.evidence.length > 0 && (
        <details className="text-xs">
          <summary className="text-ember cursor-pointer font-medium">
            {wo.evidence.length} {wo.evidence.length === 1 ? "avaliação" : "avaliações"} de evidência
          </summary>
          <ul className="mt-1.5 space-y-1">
            {wo.evidence.map((e, i) => (
              <li key={i} className="bg-muted/50 rounded-lg px-2.5 py-1.5">
                <span className="text-muted-foreground">
                  {SOURCE_LABEL[e.source] ?? e.source}
                  {e.rating ? ` · ${e.rating}★` : ""}
                </span>
                <p>“{e.excerpt}”</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {result ? (
        <div className={cn("rounded-xl border p-3 text-sm", VERDICT_STYLE[result.verdict])} role="status">
          <p className="flex items-center gap-1.5 font-medium">
            <TrendingDown className="size-4" aria-hidden="true" /> {VERDICT_LABEL[result.verdict]}
            {result.includesExamples && <span className="ml-auto text-[11px] font-normal opacity-80">inclui avaliações de exemplo</span>}
          </p>
          <p className="mt-1">{result.summary}</p>
        </div>
      ) : wo.status === "feita" && wo.doneAt ? (
        <p className="text-muted-foreground text-xs">
          Feita em {shortDate(wo.doneAt)}. Reavaliação automática em {shortDate(wo.doneAt + wo.reevaluateDays * 86400000)} (
          {THEME_LABEL[wo.theme] ?? wo.theme}).
        </p>
      ) : (
        <p className="text-muted-foreground text-xs">
          Tema medido: {THEME_LABEL[wo.theme] ?? wo.theme} · antes: {wo.baseline.complaints} de {wo.baseline.reviews} avaliações com
          reclamação
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2">
        {wo.status === "aberta" && can("em_andamento") && (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => move("em_andamento")}>
            {busy === "em_andamento" ? <Loader2 className="animate-spin" /> : <Play />} Começar
          </Button>
        )}
        {(wo.status === "aberta" || wo.status === "em_andamento") && can("feita") && !confirmClose && (
          <Button
            size="sm"
            className="bg-basil hover:bg-basil/90 text-white"
            disabled={busy !== null}
            onClick={() => (noStepsDone ? setConfirmClose(true) : move("feita", doneMessage))}
          >
            {busy === "feita" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Marcar feita
          </Button>
        )}
        {confirmClose && (wo.status === "aberta" || wo.status === "em_andamento") && (
          <div role="alert" className="w-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <p>Nenhum passo foi marcado. Marcar a OS como feita mesmo assim? Isso fica registrado no histórico.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                className="bg-basil hover:bg-basil/90 text-white"
                disabled={busy !== null}
                onClick={async () => {
                  await move("feita", doneMessage, true);
                  setConfirmClose(false);
                }}
              >
                {busy === "feita" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Sim, foi feita
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => setConfirmClose(false)}>
                Voltar e marcar os passos
              </Button>
            </div>
          </div>
        )}
        {wo.status === "feita" && result?.verdict === "melhorou" && can("verificada") && (
          <Button size="sm" className="bg-basil hover:bg-basil/90 text-white" disabled={busy !== null} onClick={() => move("verificada")}>
            {busy === "verificada" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Confirmar
          </Button>
        )}
        {wo.status === "feita" && !wo.example && can("em_andamento") && (
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => move("em_andamento", "OS reaberta")}>
            {busy === "em_andamento" ? <Loader2 className="animate-spin" /> : <RotateCcw />} Reabrir OS
          </Button>
        )}
        {wo.status === "feita" && isDemo && !wo.example && canReevaluate && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy !== null}
            onClick={() => run("reavaliar", () => reevaluateNow({ workOrderId: wo._id }), "Reavaliado agora")}
          >
            {busy === "reavaliar" ? <Loader2 className="animate-spin" /> : <TrendingDown />} Reavaliar agora (demo)
          </Button>
        )}
        {result && (result.verdict === "igual" || result.verdict === "piorou") && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setCopilotPrefill(
                `A ordem de serviço "${wo.title}" não reduziu as reclamações de ${THEME_LABEL[wo.theme] ?? wo.theme}. ${result.summary} O que mais eu posso tentar?`,
              );
              router.push("/copiloto");
            }}
          >
            <MessageCircle /> Perguntar ao Assistente
          </Button>
        )}
        <Button size="sm" variant="outline" asChild>
          <a href={share} target="_blank" rel="noopener noreferrer">
            <Send /> Mandar no WhatsApp
          </a>
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link href={`/ordens/${wo._id}/imprimir`}>
            <Printer /> Imprimir
          </Link>
        </Button>
      </div>
      <p className="sr-only">Status: {STATUS_LABEL[wo.status]}</p>
    </article>
  );
}
