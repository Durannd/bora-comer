"use client";

import { useMutation } from "convex/react";
import { CheckCircle2, Circle, Clock } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { actionMinutes, BUCKET_LABEL, formatMinutes, groupByBucket, type Bucket } from "@/convex/lib/plan";
import { cn } from "@/lib/utils";
import { celebrate } from "./celebrate";
import { KIND_ICON, KIND_TONE, type PlanAction } from "./types";

const HINT: Record<Bucket, string> = {
  agora: "Hoje ou prioridade máxima",
  semana: "Até domingo",
  quando_der: "Sem pressa",
};

/** Visão quadro: Agora / Esta semana / Quando der. Clicar abre a ação no modo foco. */
export function PlanBoard({ actions, onOpen }: { actions: PlanAction[]; onOpen: (a: PlanAction) => void }) {
  const toggle = useMutation(api.actions.toggle);
  const groups = groupByBucket(actions);
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {(Object.keys(groups) as Bucket[]).map((bucket) => {
        const items = groups[bucket];
        const open = items.filter((a) => a.status === "aberta");
        return (
          <section key={bucket} className="bg-muted/40 min-w-0 rounded-2xl p-3" aria-label={BUCKET_LABEL[bucket]}>
            <header className="mb-2 flex items-baseline justify-between gap-2 px-1">
              <h3 className="font-display text-lg">{BUCKET_LABEL[bucket]}</h3>
              <span className="text-muted-foreground text-xs">
                {HINT[bucket]} · {open.length ? formatMinutes(open.reduce((s, a) => s + actionMinutes(a), 0)) : "livre"}
              </span>
            </header>
            {items.length === 0 && <p className="text-muted-foreground px-1 py-3 text-sm">Nada aqui.</p>}
            <ul className="space-y-2">
              {items.map((a) => {
                const Icon = KIND_ICON[a.kind];
                const done = a.status === "feita";
                const steps = a.steps ?? [];
                return (
                  <li key={a._id} className={cn("bg-card flex items-start gap-2 rounded-xl border p-2.5", done && "opacity-60")}>
                    <button
                      type="button"
                      onClick={(e) => {
                        const el = e.currentTarget;
                        void toggle({ actionId: a._id }).then(() => !done && celebrate(el));
                      }}
                      className="grid size-11 shrink-0 place-items-center rounded-lg -m-1.5"
                      aria-pressed={done}
                      aria-label={done ? `Desmarcar: ${a.title}` : `Concluir: ${a.title}`}
                    >
                      {done ? <CheckCircle2 className="text-basil size-5" /> : <Circle className="text-muted-foreground size-5" />}
                    </button>
                    <button type="button" onClick={() => onOpen(a)} className="min-w-0 flex-1 text-left">
                      <span className="flex items-center gap-1.5">
                        <span className={cn("grid size-5 shrink-0 place-items-center rounded-md", KIND_TONE[a.kind])} aria-hidden="true">
                          <Icon className="size-3" />
                        </span>
                        <span className={cn("truncate text-sm font-medium", done && "line-through")}>{a.title}</span>
                      </span>
                      <span className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 text-[11px]">
                        <span className="inline-flex items-center gap-0.5">
                          <Clock className="size-3" aria-hidden="true" /> {formatMinutes(actionMinutes(a))}
                        </span>
                        <span>{a.dueLabel}</span>
                        {steps.length > 0 && (
                          <span>
                            {steps.filter((s) => s.done).length}/{steps.length} passos
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
