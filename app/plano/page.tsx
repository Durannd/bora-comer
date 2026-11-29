"use client";

import { useAction, useQuery } from "convex/react";
import { Loader2, Mail } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Section } from "@/components/app/ui-bits";
import { PlanExperience } from "@/components/plan/plan-experience";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { relativeTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";

export default function PlanoPage() {
  return (
    <AppShell
      title="Plano da semana"
      subtitle="Poucas ações por semana, em ordem de importância. A operação é com você; o conteúdo, a Nina produz."
    >
      {(business) => <Plan business={business} />}
    </AppShell>
  );
}

function Plan({ business }: { business: Doc<"businesses"> }) {
  const actions = useQuery(api.actions.list, { businessId: business._id });
  const reports = useQuery(api.reports.list, { businessId: business._id });
  const send = useAction(api.reports.sendNow);
  const [sending, setSending] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  // O plano ocupa a largura toda (o progresso da semana já está no topo dele); Ordens virou aba do Plano.
  return (
    <div className="space-y-8">
      <PlanExperience businessId={business._id} actions={actions} />

      <Section
        title="Resumo por e-mail"
        hint="Toda segunda às 8h chega no seu e-mail o que foi feito e o que vem."
        className="max-w-3xl"
        action={
          <Button
            variant="outline"
            size="sm"
            className="max-md:min-h-11"
            disabled={sending}
            onClick={async () => {
              setSending(true);
              try {
                await send({ businessId: business._id });
                toast.success("Relatório gerado");
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setSending(false);
              }
            }}
          >
            {sending ? <Loader2 className="animate-spin" /> : <Mail />} Enviar agora
          </Button>
        }
      >
        {reports && reports.length === 0 && <p className="text-muted-foreground text-xs">Nenhum resumo enviado ainda.</p>}
        <ul className="space-y-2 text-xs">
          {reports?.map((r) => (
            <li key={r._id} className="flex items-center gap-2">
              <span
                className={cn(
                  "rounded-full px-2 py-0.5",
                  r.status === "enviado"
                    ? "bg-emerald-50 text-emerald-800"
                    : r.status === "erro"
                      ? "bg-red-50 text-red-800"
                      : "bg-stone-100",
                )}
              >
                {r.status}
              </span>
              <span className="text-muted-foreground flex-1 truncate">
                {r.to} · {relativeTime(r.createdAt)}
              </span>
              <button className="text-ember touch-hit hover:underline" onClick={() => setPreview(r.html)}>
                ver
              </button>
            </li>
          ))}
        </ul>
        {preview && (
          <div className="mt-4 overflow-hidden rounded-xl border">
            <div className="flex items-center justify-between border-b px-4 py-2 text-xs">
              <span>Prévia do e-mail</span>
              <button onClick={() => setPreview(null)} className="text-ember touch-hit hover:underline">
                fechar
              </button>
            </div>
            <iframe title="Prévia do relatório" srcDoc={preview} className="h-[520px] w-full" sandbox="" />
          </div>
        )}
      </Section>
    </div>
  );
}
