"use client";

// "Tempo até aprovar" (não "até responder": o app aprova, a publicação ainda é manual). Mediana dos últimos
// 30 dias, % em até 24 h, comparação com os 30 dias anteriores e quantas pendentes passaram do prazo.
import { useQuery } from "convex/react";
import { Timer } from "lucide-react";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatHours } from "@/convex/lib/triage";
import { cn } from "@/lib/utils";

/** Atrasadas são um subconjunto do "precisa de você" (mesmo número do Painel): "3 das 16 … passaram do prazo". */
function overdueText(overdue: number, pending: number): string {
  if (overdue >= pending) return pending === 1 ? "A avaliação que precisa de você passou do prazo" : `As ${pending} que precisam de você passaram do prazo`;
  return `${overdue} das ${pending} que precisam de você ${overdue === 1 ? "passou" : "passaram"} do prazo`;
}

export function SlaCard({ businessId, compact }: { businessId: Id<"businesses">; compact?: boolean }) {
  const sla = useQuery(api.signals.sla, { businessId, days: 30 });
  if (sla === undefined) return <Skeleton className={cn("w-full rounded-2xl", compact ? "h-16" : "h-28")} />;
  const cur = sla.current;
  const prev = sla.previous;
  const since = sla.measuringSince
    ? new Date(sla.measuringSince).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })
    : null;
  const delta =
    cur.medianHours !== null && prev.medianHours !== null && prev.medianHours > 0 ? (cur.medianHours - prev.medianHours) / prev.medianHours : null;

  return (
    <div className={cn("bg-card rounded-2xl border", compact ? "flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3" : "p-4")}>
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <Timer className="size-3.5" aria-hidden="true" /> Tempo até aprovar · 30 dias
      </p>
      {cur.count === 0 ? (
        <p className={cn("text-sm", !compact && "mt-1")}>Ainda medindo: aprove algumas respostas para ver seu tempo.</p>
      ) : (
        <>
          <p className={cn("font-display tracking-tight tabular-nums", compact ? "text-xl" : "mt-1 text-3xl")}>
            {formatHours(cur.medianHours)}
            <span className="text-muted-foreground ml-1 font-sans text-xs font-normal">mediana</span>
          </p>
          <p className="text-muted-foreground text-xs">
            {Math.round((cur.within24 ?? 0) * 100)}% em até 24 h · {cur.count} {cur.count === 1 ? "aprovação" : "aprovações"}
            {delta !== null && (
              <span className={cn("ml-1", delta <= 0 ? "text-basil" : "text-destructive")}>
                · {delta <= 0 ? "mais rápido" : "mais devagar"} que os 30 dias anteriores
              </span>
            )}
          </p>
        </>
      )}
      <p className="text-muted-foreground text-[11px]">
        {sla.overdue > 0 ? (
          <Link href="/escuta?filtro=atrasadas" className="text-destructive font-medium hover:underline">
            {overdueText(sla.overdue, sla.pending)}
          </Link>
        ) : sla.pending > 0 ? (
          `Nada atrasado ${sla.pending === 1 ? "na avaliação que precisa" : `nas ${sla.pending} que precisam`} de você`
        ) : (
          "Nada atrasado"
        )}
        {since ? ` · medindo desde ${since}` : ""}
      </p>
    </div>
  );
}
