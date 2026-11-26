"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleAlert, Loader2, RotateCw } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { AGENTS, friendlyDetail, relativeTime, type AgentKey } from "@/lib/agents";
import { cn } from "@/lib/utils";

/**
 * Texto de conclusão de um run em linguagem de dono. Para a Lia, mostra o mesmo número do Painel
 * (só avaliações e comentários do próprio negócio), não a contagem bruta do lote, que inclui concorrentes.
 */
export function useRunDetail(businessId: Id<"businesses">) {
  const stats = useQuery(api.signals.stats, { businessId });
  return (run: Pick<Doc<"agentRuns">, "agent" | "status" | "detail">) => {
    if (run.agent === "lia" && run.status === "ok" && stats) return `${stats.total} avaliações e comentários do seu negócio lidos`;
    return friendlyDetail(run.detail);
  };
}

const ORDER: AgentKey[] = ["maya", "lia", "theo", "davi", "radar", "vera", "nina"];
const RUNNABLE = new Set<AgentKey>(["lia", "theo", "davi", "radar", "maya"]);

export function AgentAvatar({ agent, working, size = "md" }: { agent: AgentKey; working?: boolean; size?: "sm" | "md" }) {
  const a = AGENTS[agent];
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size === "sm" ? "size-7 text-[10px]" : "size-10 text-xs",
        working && "agent-working",
      )}
      style={{ background: a.color }}
      aria-label={a.name}
    >
      {a.initials}
    </span>
  );
}

/** Escritório virtual: o estado vem de `agentRuns` e atualiza em tempo real (Convex useQuery). */
export function AgentOffice({ businessId }: { businessId: Id<"businesses"> }) {
  const runs = useQuery(api.runs.recent, { businessId, limit: 60 });
  const runDetail = useRunDetail(businessId);
  const runAgent = useMutation(api.maya.runAgent);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {ORDER.map((key) => {
        const latest = runs?.find((r) => r.agent === key);
        const working = latest?.status === "rodando";
        const a = AGENTS[key];
        return (
          <div
            key={key}
            className={cn("bg-card relative min-w-0 rounded-xl border p-4 transition-shadow", working && "border-mustard shadow-md")}
          >
            <div className="flex items-start gap-3">
              <AgentAvatar agent={key} working={working} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{a.name}</span>
                  <span className="text-muted-foreground text-xs">{a.role}</span>
                  {RUNNABLE.has(key) && (
                    <button
                      className="text-muted-foreground hover:text-foreground ml-auto"
                      title={`Rodar ${a.name}`}
                      aria-label={`Rodar ${a.name}`}
                      onClick={() => runAgent({ businessId, agent: key as "lia" | "theo" | "davi" | "radar" | "maya" })}
                    >
                      <RotateCw className="size-3.5" />
                    </button>
                  )}
                </div>
                {latest ? (
                  <>
                    <p className="mt-1 truncate text-sm">{latest.task}</p>
                    <p className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                      {working ? (
                        <Loader2 className="text-mustard size-3 animate-spin" />
                      ) : latest.status === "ok" ? (
                        <CheckCircle2 className="text-basil size-3" />
                      ) : (
                        <CircleAlert className="text-destructive size-3" />
                      )}
                      <span className="truncate">{working ? (latest.logs.at(-1) ?? "trabalhando…") : runDetail(latest)}</span>
                    </p>
                    <p className="text-muted-foreground mt-1 text-[11px]">{relativeTime(latest.startedAt)}</p>
                  </>
                ) : (
                  <p className="text-muted-foreground mt-1 text-sm">{a.description}</p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ActivityFeed({ businessId }: { businessId: Id<"businesses"> }) {
  const runs = useQuery(api.runs.recent, { businessId, limit: 14 });
  const runDetail = useRunDetail(businessId);
  if (!runs?.length) return <p className="text-muted-foreground text-sm">Nenhuma atividade ainda. Clique em “Rodar agentes”.</p>;
  return (
    <ol className="space-y-3">
      {runs.map((r) => (
        <li key={r._id} className="rise-in flex gap-3 text-sm">
          <AgentAvatar agent={r.agent} size="sm" working={r.status === "rodando"} />
          <div className="min-w-0">
            <p className="truncate">
              <b className="font-medium">{AGENTS[r.agent].name}</b> · {r.task}
            </p>
            <p className={cn("truncate text-xs", r.status === "erro" ? "text-destructive" : "text-muted-foreground")}>
              {r.status === "rodando" ? (r.logs.at(-1) ?? "trabalhando…") : runDetail(r)} · {relativeTime(r.startedAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
