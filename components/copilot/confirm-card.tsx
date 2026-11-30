"use client";

import { useMutation } from "convex/react";
import { AlertTriangle, Ban, CalendarClock, Check, CheckCircle2, CircleAlert, Clock, Loader2, Send, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { isQueuedTool } from "@/convex/lib/copilot";
import { formatWhenBr } from "@/convex/lib/schedule";
import { errorMessage } from "@/lib/errors";
import { stripInternalMarkup } from "@/lib/internalMarkup";
import { cn } from "@/lib/utils";

type Item = NonNullable<Doc<"chatMessages">["pendingAction"]>;

/**
 * Cartão de confirmação: uma ação ou um lote ("Vou fazer 3 coisas…", um botão confirma tudo, cada item
 * com o próprio resultado). Ação irreversível: o 1º clique mostra o resumo e pede "Sim, pode fazer".
 */
export function ConfirmCard({ message }: { message: Doc<"chatMessages"> }) {
  const confirm = useMutation(api.copilot.confirmAction);
  const choose = useMutation(api.copilot.chooseApproval);
  const [busy, setBusy] = useState<"sim" | "nao" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finalStep, setFinalStep] = useState<string | null>(null);
  const pending = message.pendingAction;
  // O cartão só aparece com a resposta pronta: nada muda de lugar embaixo do cursor.
  if (!pending || message.status === "gerando") return null;
  const items: Item[] = message.pendingActions?.length ? message.pendingActions : [pending];
  const batch = items.length > 1;
  const [title, ...rest] = batch ? [`Vou fazer ${items.length} coisas:`] : stripInternalMarkup(pending.label).split("\n\n");
  const resolved = items.every((i) => i.outcome);
  const outcome = batch ? undefined : pending.outcome;

  // P1: aprovar sem horário → as 3 opções (Publicar agora / Agendar / No horário sugerido).
  const choice = !batch && !resolved ? approvalChoice(pending) : null;
  const pick = async (c: "agora" | "sugerido" | "agendar") => {
    setBusy("sim");
    setError(null);
    try {
      const res = await choose({ messageId: message._id, choice: c });
      if (!res.ok) setError(res.message);
    } catch (e) {
      setError(errorMessage(e, "Não foi possível concluir a ação."));
    } finally {
      setBusy(null);
    }
  };

  const run = async (accept: boolean, final = false) => {
    setBusy(accept ? "sim" : "nao");
    setError(null);
    try {
      const res = await confirm({ messageId: message._id, accept, ...(final ? { final: true } : {}) });
      if (res.needsFinal) setFinalStep(res.message);
      else {
        setFinalStep(null);
        if (!res.ok) setError(res.message);
      }
    } catch (e) {
      setError(errorMessage(e, "Não foi possível concluir a ação."));
    } finally {
      setBusy(null);
    }
  };

  const shownError = error ?? (outcome?.status === "erro" ? outcome.message : null);

  return (
    <div
      className={cn(
        "animate-in fade-in w-full max-w-md rounded-xl border p-3 text-sm duration-300",
        resolved ? "bg-muted/40 border-border" : "border-mustard/60 bg-mustard/10",
      )}
      aria-disabled={resolved || undefined}
    >
      <div className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        {/* "Ação resolvida" num pedido cancelado soava como feito: o cabeçalho diz o que aconteceu. */}
        {!resolved
          ? "Precisa da sua confirmação"
          : outcome?.status === "recusada"
            ? batch
              ? "Lote cancelado"
              : "Ação cancelada"
            : batch
              ? "Lote resolvido"
              : "Ação resolvida"}
      </div>
      <p className={cn("font-medium", resolved && "text-muted-foreground")}>{title}</p>
      {rest.length > 0 && <p className="bg-background/70 mt-2 rounded-lg p-2 text-xs whitespace-pre-wrap">{rest.join("\n\n")}</p>}
      {batch && (
        <ol className="mt-2 space-y-1.5">
          {items.map((item, i) => (
            <li key={i} className="bg-background/70 flex items-start gap-2 rounded-lg p-2 text-xs">
              <span className="text-muted-foreground font-medium tabular-nums">{i + 1})</span>
              <span className="min-w-0 flex-1">
                <span className={cn(item.outcome && "text-muted-foreground")}>{stripInternalMarkup(item.label).split("\n\n")[0]}</span>
                {item.outcome && <ItemOutcome outcome={item.outcome} queued={isQueuedTool(item.tool)} />}
              </span>
            </li>
          ))}
        </ol>
      )}
      {shownError && (
        <p className="text-destructive mt-2 flex items-start gap-1.5 text-xs" role="alert">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {shownError}
        </p>
      )}
      {outcome?.status === "confirmada" && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-400" role="status">
          {/* QA2-L M2: tarefa que vai para a fila (Nina) é "Pedi": o resultado chega depois na conversa. */}
          <CheckCircle2 className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {isQueuedTool(pending.tool) ? "Pedi" : "Feito"}: {outcome.message}.
        </p>
      )}
      {outcome?.status === "recusada" && (
        <p className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs" role="status">
          <Ban className="mt-px size-3.5 shrink-0" aria-hidden="true" /> Cancelado.
        </p>
      )}
      {!resolved && finalStep && (
        <div className="border-destructive/40 bg-destructive/5 mt-3 rounded-lg border p-2 text-xs" role="alert">
          <p className="flex items-start gap-1.5 font-medium">
            <AlertTriangle className="text-destructive mt-px size-3.5 shrink-0" aria-hidden="true" /> Confirme de novo
          </p>
          <p className="mt-1 whitespace-pre-wrap">{finalStep.replace(/\*/g, "").replace(/\n\nToque em [\s\S]*$/, "")}</p>
        </div>
      )}
      {choice && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy !== null} onClick={() => void pick("agora")} className="bg-ember hover:bg-ember/90 text-white">
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Publicar agora
          </Button>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void pick("agendar")}>
            <CalendarClock /> Agendar
          </Button>
          {choice.suggestedAt !== undefined && (
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void pick("sugerido")}>
              <Clock /> No horário sugerido ({formatWhenBr(choice.suggestedAt)})
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run(false)}>
            <X /> Cancelar
          </Button>
        </div>
      )}
      {!resolved && !choice && (
        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => run(true, Boolean(finalStep))}
            className="bg-ember hover:bg-ember/90 text-white"
          >
            {busy === "sim" ? <Loader2 className="animate-spin" /> : <Check />}{" "}
            {finalStep ? "Sim, pode fazer" : batch ? "Confirmar tudo" : "Confirmar"}
          </Button>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run(false)}>
            {busy === "nao" ? <Loader2 className="animate-spin" /> : <X />} Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}

/** Cartão de aprovação ainda sem horário (aprovar_post sem `quando`): mesma regra de convex/copilot.approvalChoiceOf. */
function approvalChoice(item: Item): { suggestedAt?: number } | null {
  if (item.tool !== "aprovar_post" || item.outcome) return null;
  try {
    const args = JSON.parse(item.args) as { quando?: unknown; sugerido?: unknown };
    if (args.quando !== undefined) return null;
    return typeof args.sugerido === "number" ? { suggestedAt: args.sugerido } : {};
  } catch {
    return null;
  }
}

function ItemOutcome({ outcome, queued }: { outcome: NonNullable<Item["outcome"]>; queued: boolean }) {
  if (outcome.status === "confirmada")
    return <span className="mt-0.5 block text-emerald-700 dark:text-emerald-400">{queued ? "⏳ Pedi:" : "✓"} {outcome.message}</span>;
  if (outcome.status === "recusada") return <span className="text-muted-foreground mt-0.5 block">Cancelado</span>;
  return <span className="text-destructive mt-0.5 block">Não deu: {outcome.message}</span>;
}
