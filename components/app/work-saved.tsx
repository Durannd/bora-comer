"use client";

import { useQuery } from "convex/react";
import { Timer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCounters } from "@/hooks/use-counters";
import { formatSaved, plural, SAVED_BASIS } from "@/lib/counters";
import { CountUp } from "@/components/app/count-up";

/** Trabalho que os agentes fizeram no lugar do dono — estimativa com premissas visíveis. */
export function WorkSaved({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.impact.workSaved, { businessId });
  const { replies } = useCounters(businessId);
  const [open, setOpen] = useState(false);
  if (!data || data.totalMinutes === 0) return null;
  const facts = [
    plural(data.sources, "canal numa fila só", "canais numa fila só"),
    replies && plural(replies.approved, "resposta aprovada", "respostas aprovadas"),
  ].filter(Boolean) as string[];
  return (
    <section className="text-background relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-[#2e1d12] via-[#23170f] to-[#3b2414] p-4 sm:p-5">
      {/* Brilho decorativo (estático: nada se mexe, então vale também com "reduzir movimento"). */}
      <span
        aria-hidden="true"
        className="bg-mustard/20 pointer-events-none absolute -top-20 -right-16 -z-10 size-64 rounded-full blur-3xl"
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Timer className="text-mustard mt-1 size-7 shrink-0 sm:size-8" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-background/70 text-sm">Trabalho que os agentes fizeram por você · {SAVED_BASIS}</p>
            <p className="font-display text-mustard text-3xl leading-tight [text-shadow:0_0_28px_rgb(233_162_59/0.45)]">
              <CountUp value={data.totalMinutes} format={formatSaved} duration={1100} />
            </p>
            <ul className="text-background/75 mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
              {replies && replies.needsYou > 0 && (
                <li>
                  <Link href="/escuta?filtro=pendentes" className="text-mustard underline-offset-4 hover:underline">
                    {plural(replies.needsYou, "precisa", "precisam")} de você
                  </Link>
                </li>
              )}
            </ul>
          </div>
        </div>
        <button
          onClick={() => setOpen(!open)}
          className="text-mustard touch-hit self-start text-sm underline-offset-4 hover:underline sm:self-center"
          aria-expanded={open}
        >
          {open ? "Esconder a conta" : "Como calculamos"}
        </button>
      </div>
      {open && (
        <ul className="text-background/80 mt-4 grid gap-1 text-sm sm:grid-cols-2">
          {data.items
            .filter((i) => i.count > 0)
            .map((i) => (
              <li key={i.label} className="flex justify-between gap-3 border-b border-white/10 py-1">
                <span className="min-w-0">{i.label}</span>
                <span className="shrink-0 tabular-nums">
                  {i.count} × {i.minutes} min
                </span>
              </li>
            ))}
          <li className="text-background/60 col-span-full pt-2 text-xs">
            Estimativa: minutos que uma pessoa levaria em cada tarefa feita à mão, somados desde o início. Não é medição de ponto.
          </li>
        </ul>
      )}
    </section>
  );
}
