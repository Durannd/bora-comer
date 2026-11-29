"use client";

import { useQuery } from "convex/react";
import { Flame, Timer, Zap } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatMinutes, type PlanProgress } from "@/convex/lib/plan";
import { formatSaved } from "@/lib/counters";
import { cn } from "@/lib/utils";

/** Topo do plano: anel de progresso, XP, sequência semanal e tempo que os agentes pouparam. */
export function PlanHeader({ businessId, progress, streak }: { businessId: Id<"businesses">; progress: PlanProgress; streak: number }) {
  const saved = useQuery(api.impact.workSaved, { businessId });
  const fresh = progress.xp === 0 && streak === 0;
  return (
    <section
      className="bg-card rise-in flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border p-4"
      aria-label="Progresso da semana"
    >
      <ProgressRing pct={progress.pct} />
      {/* Base mínima: com base 0 o título virava uma palavra por linha quando faltava espaço (tablet). */}
      <div className="min-w-[min(100%,12rem)] flex-1">
        <p className="font-display text-xl leading-tight">
          {progress.total === 0
            ? "Sem ações nesta semana"
            : progress.done === progress.total
              ? "Semana fechada!"
              : `${progress.done} de ${progress.total} ações feitas esta semana`}
        </p>
        <p className="text-muted-foreground text-sm">
          {progress.minutesLeft > 0 ? `Falta ≈ ${formatMinutes(progress.minutesLeft)} do seu tempo` : "Nada pendente para você"}
        </p>
      </div>
      <dl className={cn("grid w-full gap-2 sm:w-auto", fresh ? "grid-cols-[1fr_auto]" : "grid-cols-3")}>
        {fresh ? (
          // XP 0 e sequência 0 só desanimam: até a primeira ação, um convite no lugar dos dois números.
          <div className="bg-mustard/15 flex min-w-0 items-center gap-2 rounded-xl px-3 py-2">
            <Zap className="text-mustard size-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Pontos</dt>
            <dd className="text-sm font-medium">Comece por uma ação</dd>
          </div>
        ) : (
          <>
            <Chip
              icon={<Zap className="text-mustard size-4" aria-hidden="true" />}
              label="XP"
              value={`${progress.xp}/${progress.xpTotal}`}
            />
            <Chip
              icon={<Flame className="text-ember size-4" aria-hidden="true" />}
              label="Sequência"
              value={`${streak} ${streak === 1 ? "semana" : "semanas"}`}
            />
          </>
        )}
        <Chip
          icon={<Timer className="text-basil size-4" aria-hidden="true" />}
          label="Poupado (total)"
          value={saved ? formatSaved(saved.totalMinutes) : "…"}
          title="Tempo que os agentes trabalharam por você desde o início (é uma estimativa; a conta está em Hoje)"
        />
      </dl>
    </section>
  );
}

function Chip({ icon, label, value, title }: { icon: React.ReactNode; label: string; value: string; title?: string }) {
  return (
    <div className="bg-muted/60 min-w-0 rounded-xl px-3 py-2" title={title}>
      <dt className="text-muted-foreground flex items-center gap-1 text-[11px]">
        {icon} {label}
      </dt>
      <dd className="truncate text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export function ProgressRing({ pct, size = 64 }: { pct: number; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${pct}% do plano concluído`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={7} className="stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={7}
          strokeLinecap="round"
          className="stroke-basil transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - Math.min(100, Math.max(0, pct)) / 100)}
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums">{pct}%</span>
    </div>
  );
}
