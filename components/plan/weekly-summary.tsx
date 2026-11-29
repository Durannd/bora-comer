"use client";

import { Flame, PartyPopper, Timer, Zap } from "lucide-react";
import { actionMinutes, formatMinutes, type PlanProgress } from "@/convex/lib/plan";
import type { PlanAction } from "./types";

/** Cartão de fechamento quando todas as ações da semana estão feitas. */
export function WeeklySummary({
  actions,
  progress,
  streak,
  onBoard,
}: {
  actions: PlanAction[];
  progress: PlanProgress;
  streak: number;
  onBoard: () => void;
}) {
  const done = actions.filter((a) => a.status === "feita");
  const minutes = done.reduce((s, a) => s + actionMinutes(a), 0);
  const byKind = {
    operacional: done.filter((a) => a.kind === "operacional").length,
    reputacao: done.filter((a) => a.kind === "reputacao").length,
    conteudo: done.filter((a) => a.kind === "conteudo").length,
  };
  return (
    <section className="bg-foreground text-background rise-in rounded-2xl p-5 sm:p-6" aria-labelledby="weekly-summary-title">
      <PartyPopper className="text-mustard mb-2 size-9" aria-hidden="true" />
      <h3 id="weekly-summary-title" className="font-display text-2xl sm:text-3xl">
        Semana fechada! {done.length} {done.length === 1 ? "ação feita" : "ações feitas"}.
      </h3>
      <p className="text-background/70 mt-1 text-sm">
        {[
          byKind.operacional && `${byKind.operacional} na operação`,
          byKind.reputacao && `${byKind.reputacao} de avaliações`,
          byKind.conteudo && `${byKind.conteudo} de conteúdo`,
        ]
          .filter(Boolean)
          .join(" · ")}
        . Na segunda a Maya monta o próximo plano com o que mudou nas avaliações.
      </p>
      <dl className="mt-4 grid grid-cols-3 gap-2">
        <div className="rounded-xl bg-white/10 p-3">
          <dt className="text-background/70 flex items-center gap-1 text-[11px]">
            <Zap className="text-mustard size-3.5" aria-hidden="true" /> XP
          </dt>
          <dd className="text-lg font-semibold tabular-nums">{progress.xp}</dd>
        </div>
        <div className="rounded-xl bg-white/10 p-3">
          <dt className="text-background/70 flex items-center gap-1 text-[11px]">
            <Timer className="text-mustard size-3.5" aria-hidden="true" /> Seu tempo
          </dt>
          <dd className="text-lg font-semibold tabular-nums">{formatMinutes(minutes)}</dd>
        </div>
        <div className="rounded-xl bg-white/10 p-3">
          <dt className="text-background/70 flex items-center gap-1 text-[11px]">
            <Flame className="text-mustard size-3.5" aria-hidden="true" /> Sequência
          </dt>
          <dd className="text-lg font-semibold tabular-nums">
            {streak} {streak === 1 ? "semana" : "semanas"}
          </dd>
        </div>
      </dl>
      <button type="button" onClick={onBoard} className="text-mustard mt-4 text-sm underline-offset-4 hover:underline">
        Rever o que foi feito
      </button>
    </section>
  );
}
