"use client";

import { useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AppShell } from "@/components/app/app-shell";
import { WorkOrderCard } from "@/components/ops/work-order-card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { STATUS_LABEL, type WorkOrderStatus } from "@/convex/lib/workOrders";
import { useMembership } from "@/hooks/use-business";
import { cn } from "@/lib/utils";

const COLUMNS: WorkOrderStatus[] = ["aberta", "em_andamento", "feita", "verificada"];

export default function OrdensPage() {
  return (
    <AppShell
      title="Ordens de serviço"
      subtitle="O que o plano pediu para a equipe (operação, entrega e atendimento): com responsável, prazo e, depois, a conferência se as reclamações caíram."
    >
      {(business) => <Board business={business} />}
    </AppShell>
  );
}

function Board({ business }: { business: Doc<"businesses"> }) {
  const orders = useQuery(api.workOrders.list, { businessId: business._id });
  const membership = useMembership();
  const role = membership?.role ?? "convidado";
  const [filter, setFilter] = useState<WorkOrderStatus>("aberta");

  if (orders === undefined) {
    return (
      <div className="grid gap-3 lg:grid-cols-4" aria-busy="true">
        {COLUMNS.map((c) => (
          <Skeleton key={c} className="h-64 rounded-2xl" />
        ))}
      </div>
    );
  }
  const by = (s: WorkOrderStatus) => orders.filter((o) => o.status === s).sort((a, b) => a.dueAt - b.dueAt);
  const overdue = orders.filter((o) => o.overdue).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href="/plano" className="text-ember inline-flex items-center gap-1 hover:underline">
          <ArrowLeft className="size-4" aria-hidden="true" /> Plano da semana
        </Link>
        <span className="text-muted-foreground">
          {orders.length} {orders.length === 1 ? "ordem" : "ordens"}
          {overdue > 0 && (
            <span className="font-medium text-red-700">
              {" "}
              · {overdue} atrasada{overdue > 1 ? "s" : ""}
            </span>
          )}
        </span>
      </div>

      {orders.length === 0 && (
        <p className="text-muted-foreground bg-card rounded-2xl border p-5 text-sm">
          Nenhuma ordem ainda. No Plano, abra uma ação de operação e clique em “Virar ordem de serviço”.
        </p>
      )}

      {/* Celular: lista com filtro por status. */}
      <div className="lg:hidden">
        <div role="tablist" aria-label="Filtrar por status" className="mb-3 flex gap-1 overflow-x-auto">
          {COLUMNS.map((c) => (
            <button
              key={c}
              role="tab"
              aria-selected={filter === c}
              onClick={() => setFilter(c)}
              className={cn(
                "min-h-11 shrink-0 rounded-full border px-3 text-sm",
                filter === c ? "bg-foreground text-background" : "bg-card text-muted-foreground",
              )}
            >
              {STATUS_LABEL[c]} ({by(c).length})
            </button>
          ))}
        </div>
        <div className="grid gap-3">
          {by(filter).map((wo) => (
            <WorkOrderCard key={wo._id} wo={wo} role={role} isDemo={Boolean(business.isDemo)} />
          ))}
        </div>
      </div>

      {/* Desktop: quadro com quatro colunas. */}
      <div className="hidden gap-3 lg:grid lg:grid-cols-4">
        {COLUMNS.map((c) => (
          <section key={c} aria-label={STATUS_LABEL[c]} className="bg-muted/40 flex min-h-40 flex-col gap-3 rounded-2xl p-3">
            <h2 className="text-muted-foreground px-1 text-xs font-semibold tracking-wide uppercase">
              {STATUS_LABEL[c]} · {by(c).length}
            </h2>
            {by(c).map((wo) => (
              <WorkOrderCard key={wo._id} wo={wo} role={role} isDemo={Boolean(business.isDemo)} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
