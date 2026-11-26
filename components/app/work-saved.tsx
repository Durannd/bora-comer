"use client";

import { useQuery } from "convex/react";
import { Timer } from "lucide-react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** Trabalho que os agentes fizeram no lugar do dono — estimativa com premissas visíveis. */
export function WorkSaved({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.impact.workSaved, { businessId });
  const [open, setOpen] = useState(false);
  if (!data || data.totalMinutes === 0) return null;
  const hours = data.totalMinutes / 60;
  return (
    <section className="bg-foreground text-background rounded-2xl p-5">
      <div className="flex flex-wrap items-center gap-4">
        <Timer className="text-mustard size-8 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-background/70 text-sm">Trabalho que os agentes fizeram por você</p>
          <p className="font-display text-3xl">
            ≈ {hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} horas{" "}
            <span className="text-background/70 text-base">
              · {data.sources} canais numa fila só · {data.approvedReplies} respostas aprovadas, {data.pendingReplies} esperando você
            </span>
          </p>
        </div>
        <button onClick={() => setOpen(!open)} className="text-mustard text-sm underline-offset-4 hover:underline" aria-expanded={open}>
          {open ? "Esconder a conta" : "Como calculamos"}
        </button>
      </div>
      {open && (
        <ul className="text-background/80 mt-4 grid gap-1 text-sm sm:grid-cols-2">
          {data.items
            .filter((i) => i.count > 0)
            .map((i) => (
              <li key={i.label} className="flex justify-between gap-3 border-b border-white/10 py-1">
                <span>{i.label}</span>
                <span className="tabular-nums">
                  {i.count} × {i.minutes} min
                </span>
              </li>
            ))}
          <li className="text-background/60 col-span-full pt-2 text-xs">
            Estimativa: minutos que uma pessoa levaria em cada tarefa feita à mão. Não é medição de ponto.
          </li>
        </ul>
      )}
    </section>
  );
}
