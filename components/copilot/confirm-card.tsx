"use client";

import { useMutation } from "convex/react";
import { Check, Loader2, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";

/** Token opcional da demo pública (mesmo padrão do ADMIN_TOKEN do backend). */
function adminToken(): string | undefined {
  try {
    return window.localStorage.getItem("boca:adminToken") ?? undefined;
  } catch {
    return undefined;
  }
}

export function ConfirmCard({ message }: { message: Doc<"chatMessages"> }) {
  const confirm = useMutation(api.copilot.confirmAction);
  const [busy, setBusy] = useState<"sim" | "nao" | null>(null);
  const pending = message.pendingAction;
  if (!pending) return null;
  const [title, ...rest] = pending.label.split("\n\n");

  const run = async (accept: boolean) => {
    setBusy(accept ? "sim" : "nao");
    try {
      const res = await confirm({ messageId: message._id, accept, adminToken: adminToken() });
      if (accept) {
        if (res.ok) toast.success(`Pronto: ${res.message}.`);
        else toast.error(`Não deu: ${res.message}.`);
      }
    } catch (error) {
      toast.error((error as { data?: string }).data ?? "Não foi possível concluir a ação.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="border-mustard/60 bg-mustard/10 animate-in fade-in zoom-in-95 w-full max-w-md rounded-xl border p-3 text-sm duration-300">
      <div className="text-muted-foreground mb-1 flex items-center gap-1.5 text-xs font-medium">
        <ShieldCheck className="size-3.5" aria-hidden="true" /> Precisa da sua confirmação
      </div>
      <p className="font-medium">{title}</p>
      {rest.length > 0 && <p className="bg-background/70 mt-2 rounded-lg p-2 text-xs whitespace-pre-wrap">{rest.join("\n\n")}</p>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={busy !== null} onClick={() => run(true)} className="bg-ember hover:bg-ember/90 text-white">
          {busy === "sim" ? <Loader2 className="animate-spin" /> : <Check />} Confirmar
        </Button>
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => run(false)}>
          {busy === "nao" ? <Loader2 className="animate-spin" /> : <X />} Cancelar
        </Button>
      </div>
    </div>
  );
}
