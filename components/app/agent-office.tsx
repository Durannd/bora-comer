"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { AGENTS, friendlyDetail, relativeTime, type AgentKey } from "@/lib/agents";
import { plural, trendCounts } from "@/lib/counters";
import { plainText } from "@/lib/plain-text";
import { cn } from "@/lib/utils";
import { PixelSpriteShape } from "@/components/three/pixel-sprite";

/**
 * Texto de conclusão de um run em linguagem de dono. Para a Lia, mostra o mesmo número do Painel
 * (só avaliações e comentários do próprio negócio), não a contagem bruta do lote, que inclui concorrentes.
 */
export function useRunDetail(businessId: Id<"businesses">) {
  const stats = useQuery(api.signals.stats, { businessId });
  const trends = useQuery(api.trends.list, { businessId });
  return (run: Pick<Doc<"agentRuns">, "agent" | "status" | "detail">) => {
    if (run.agent === "lia" && run.status === "ok" && stats) return `${stats.total} avaliações e comentários do seu negócio lidos`;
    // Mesmo número do Painel ("para aproveitar agora") e do trabalho poupado ("avaliadas").
    if (run.agent === "radar" && run.status === "ok" && trends) {
      const t = trendCounts(trends);
      return `${plural(t.active, "tendência para aproveitar agora", "tendências para aproveitar agora")} · ${t.evaluated} avaliadas no total`;
    }
    return plainText(friendlyDetail(run.detail));
  };
}

/** Rosto pixel art do agente (o mesmo personagem do escritório), no lugar das antigas iniciais. */
export function AgentAvatar({ agent, working, size = "md" }: { agent: AgentKey; working?: boolean; size?: "sm" | "md" }) {
  const a = AGENTS[agent];
  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden rounded-full",
        size === "sm" ? "size-7" : "size-10",
        working && "agent-working",
      )}
      style={{ background: `${a.color}1f`, boxShadow: `inset 0 0 0 1.5px ${a.color}66` }}
      role="img"
      aria-label={`${a.role} (${a.name})`}
    >
      <svg viewBox="-17 -53 34 34" className="size-[88%]" style={{ imageRendering: "pixelated" }} aria-hidden="true">
        <PixelSpriteShape agent={agent} />
      </svg>
    </span>
  );
}

export function ActivityFeed({ businessId, limit = 14 }: { businessId: Id<"businesses">; limit?: number }) {
  const runs = useQuery(api.runs.recent, { businessId, limit: 24 });
  const runDetail = useRunDetail(businessId);
  if (!runs?.length) return <p className="text-muted-foreground text-sm">Nenhuma atividade ainda. Clique em “Atualizar dados”.</p>;
  // Itens seguidos iguais (mesmo agente, tarefa, status e resultado) viram uma linha só com "×N".
  const rows: Array<{ run: (typeof runs)[number]; text: string; count: number }> = [];
  for (const r of runs) {
    const text = r.status === "rodando" ? (r.logs.at(-1) ?? "trabalhando…") : runDetail(r);
    const prev = rows.at(-1);
    if (prev && prev.run.agent === r.agent && prev.run.task === r.task && prev.run.status === r.status && prev.text === text)
      prev.count += 1;
    else rows.push({ run: r, text, count: 1 });
  }
  return (
    <ol className="space-y-3">
      {rows.slice(0, limit).map(({ run: r, text, count }) => (
        <li key={r._id} className="rise-in flex gap-3 text-sm">
          <AgentAvatar agent={r.agent} size="sm" working={r.status === "rodando"} />
          <div className="min-w-0">
            <p className="truncate">
              <b className="font-medium">{AGENTS[r.agent].role}</b> ({AGENTS[r.agent].name}) · {r.task}
              {count > 1 && <span className="text-muted-foreground ml-1 text-xs">×{count}</span>}
            </p>
            <p className={cn("truncate text-xs", r.status === "erro" ? "text-destructive" : "text-muted-foreground")}>
              {text} · {count > 1 ? "última " : ""}
              {relativeTime(r.startedAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
