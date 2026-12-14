"use client";

import { useAction, useQuery } from "convex/react";
import { ClipboardList, Loader2, Mail } from "lucide-react";
import Link from "next/link";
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
import { verticalProfile } from "@/convex/lib/vertical";

export default function PlanoPage() {
  return (
    <AppShell
      title="Plano da semana"
      subtitle="A Maya transforma diagnóstico e tendências em poucas ações priorizadas. Você executa a operação; o conteúdo, a Nina produz."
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

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <PlanExperience businessId={business._id} actions={actions} />

      {/* Coluna da direita acompanha a rolagem: sem o vão vazio ao lado de um plano comprido. */}
      <div className={cn("min-w-0 space-y-4", !preview && "lg:sticky lg:top-6 lg:self-start")}>
        <WorkOrdersSummary business={business} />
        <Section title="Resumo por e-mail" hint="Toda segunda às 8h, por e-mail">
          <Button
            variant="outline"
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
          <ul className="mt-4 space-y-2 text-xs">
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
        </Section>
        {preview && (
          <div className="bg-card overflow-hidden rounded-2xl border">
            <div className="flex items-center justify-between border-b px-4 py-2 text-xs">
              <span>Prévia do e-mail</span>
              <button onClick={() => setPreview(null)} className="text-ember touch-hit hover:underline">
                fechar
              </button>
            </div>
            <iframe title="Prévia do relatório" srcDoc={preview} className="h-[520px] w-full" sandbox="" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Atalho para o quadro de ordens de serviço (no celular, é a "aba" de ordens do Plano). */
function WorkOrdersSummary({ business }: { business: Doc<"businesses"> }) {
  const businessId = business._id;
  const vertical = verticalProfile(business);
  const orders = useQuery(api.workOrders.list, { businessId });
  const open = orders?.filter((o) => o.status === "aberta" || o.status === "em_andamento").length ?? 0;
  const overdue = orders?.filter((o) => o.overdue).length ?? 0;
  const measured = orders?.filter((o) => o.result?.verdict === "melhorou").length ?? 0;
  return (
    <Section title="Ordens de serviço" hint={`Tarefas de ${vertical.operationLabel}, com conferência depois`}>
      <p className="text-muted-foreground text-sm">
        {orders === undefined
          ? "Carregando…"
          : `${open} em aberto${overdue ? ` · ${overdue} atrasada${overdue > 1 ? "s" : ""}` : ""}${measured ? ` · ${measured} com melhora medida` : ""}`}
      </p>
      <Button variant="outline" asChild className="mt-3 min-h-11">
        <Link href="/ordens">
          <ClipboardList /> Ver ordens
        </Link>
      </Button>
    </Section>
  );
}
