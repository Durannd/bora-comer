"use client";

import { useMutation } from "convex/react";
import { Ban, Check, CheckCircle2, CircleAlert, Loader2, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { getAdminToken } from "@/lib/admin-token";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export function ConfirmCard({ message }: { message: Doc<"chatMessages"> }) {
  const confirm = useMutation(api.copilot.confirmAction);
  const [busy, setBusy] = useState<"sim" | "nao" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = message.pendingAction;
  // O cartão só aparece com a resposta pronta: nada muda de lugar embaixo do cursor.
  if (!pending || message.status === "gerando") return null;
  const [title, ...rest] = pending.label.split("\n\n");
  const outcome = pending.outcome;
  const resolved = Boolean(outcome);

  const run = async (accept: boolean) => {
    setBusy(accept ? "sim" : "nao");
    setError(null);
    try {
      const res = await confirm({ messageId: message._id, accept, adminToken: getAdminToken() });
      if (!res.ok) setError(res.message);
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
        {resolved ? "Ação resolvida" : "Precisa da sua confirmação"}
      </div>
      <p className={cn("font-medium", resolved && "text-muted-foreground")}>{title}</p>
      {rest.length > 0 && <p className="bg-background/70 mt-2 rounded-lg p-2 text-xs whitespace-pre-wrap">{rest.join("\n\n")}</p>}
      {shownError && (
        <p className="text-destructive mt-2 flex items-start gap-1.5 text-xs" role="alert">
          <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {shownError}
        </p>
      )}
      {outcome?.status === "confirmada" && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-emerald-700 dark:text-emerald-400" role="status">
          <CheckCircle2 className="mt-px size-3.5 shrink-0" aria-hidden="true" /> Feito: {outcome.message}.
        </p>
      )}
      {outcome?.status === "recusada" && (
        <p className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs" role="status">
          <Ban className="mt-px size-3.5 shrink-0" aria-hidden="true" /> Cancelado.
        </p>
      )}
      {!resolved && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={busy !== null} onClick={() => run(true)} className="bg-ember hover:bg-ember/90 text-white">
            {busy === "sim" ? <Loader2 className="animate-spin" /> : <Check />} Confirmar
          </Button>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run(false)}>
            {busy === "nao" ? <Loader2 className="animate-spin" /> : <X />} Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}
