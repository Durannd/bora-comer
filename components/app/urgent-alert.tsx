"use client";

// Painel: card "Urgente" acima de "Hoje: 3 coisas" quando chega avaliação negativa nova (alerta aberto).
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, BellRing, Loader2, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { alertTitle } from "@/convex/lib/alerts";
import { relativeTime, SOURCE_LABEL } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";

export function UrgentAlertCard({ business }: { business: Doc<"businesses"> }) {
  // M7: dispensar alerta exige avaliacoes_responder no servidor.
  const canDismiss = useCan("avaliacoes_responder");
  const say = useRaviVoice();
  const alerts = useQuery(api.alerts.open, { businessId: business._id });
  const dismiss = useMutation(api.alerts.dismiss);
  const [busy, setBusy] = useState<Id<"alerts"> | null>(null);
  if (!alerts?.length) return null;
  const shown = alerts.slice(0, 3);

  return (
    <section aria-labelledby="urgente-titulo" className="rounded-2xl border border-red-200 bg-red-50/70 p-4" role="status">
      <h2 id="urgente-titulo" className="flex items-center gap-2 text-sm font-semibold text-red-900">
        <BellRing className="size-4" aria-hidden="true" /> Urgente
        {alerts.length > 1 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px]">{alerts.length}</span>}
      </h2>
      <ul className="mt-2 space-y-2">
        {shown.map((a) => (
          <li key={a._id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white/80 p-3">
            {/* Base de 16rem: no celular o texto ocupa a linha toda e os botões descem (sem 1 palavra por linha). */}
            <div className="min-w-0 flex-[1_1_16rem]">
              <p className="font-medium">
                {alertTitle(a, SOURCE_LABEL[a.source] ?? a.source)} {relativeTime(a.createdAt)}
                {a.isExample && (
                  <span className="text-muted-foreground ml-2 rounded-full border border-dashed px-1.5 align-middle text-[10px] font-normal">
                    exemplo
                  </span>
                )}
              </p>
              <p className="text-muted-foreground line-clamp-1 text-sm">“{a.snippet}”</p>
              <p className="text-xs text-red-900/80">
                {say(a.hasDraft ? "A Lia já escreveu a resposta." : "A Lia está escrevendo a resposta…")}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button asChild size="sm" className="bg-basil hover:bg-basil/90 text-white">
                <Link href={`/escuta?sinal=${a.signalId}`}>
                  Ver e aprovar <ArrowRight />
                </Link>
              </Button>
              {canDismiss && (
              <Button
                size="sm"
                variant="ghost"
                aria-label="Dispensar alerta"
                disabled={busy === a._id}
                onClick={async () => {
                  setBusy(a._id);
                  try {
                    await dismiss({ businessId: business._id, alertId: a._id });
                  } catch (error) {
                    toast.error(errorMessage(error));
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === a._id ? <Loader2 className="animate-spin" /> : <X />} Dispensar
              </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
