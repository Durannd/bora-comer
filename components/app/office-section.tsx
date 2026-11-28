"use client";

import { useMutation, useQuery } from "convex/react";
import { Box, CheckCircle2, CircleAlert, LayoutGrid, Loader2, Play, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AgentAvatar, AgentOffice, useRunDetail } from "@/components/app/agent-office";
import type { AgentState } from "@/components/three/office-3d";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { use3DSupport } from "@/hooks/use-3d-support";
import { AGENTS, relativeTime, type AgentKey } from "@/lib/agents";
import { cn } from "@/lib/utils";

const Office3D = dynamic(() => import("@/components/three/office-3d"), {
  ssr: false,
  loading: () => <SceneLoading />,
});

function SceneLoading() {
  return (
    <div className="text-muted-foreground grid h-full place-items-center text-sm">
      <span className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" /> Montando o escritório…
      </span>
    </div>
  );
}

const RUNNABLE: AgentKey[] = ["lia", "theo", "davi", "radar", "maya"];
const RECENT_MS = 3 * 60 * 1000;

export type OfficeMode = "3d" | "lista";

/** Modo do escritório. No celular a lista é o padrão (mais leve e direta); o 3D fica a um toque. */
const OFFICE_MODE_KEY = "boca:escritorio:modo";

export function useOfficeMode() {
  const [mode, setModeState] = useState<OfficeMode>("3d");
  useEffect(() => {
    // A escolha 3D/Lista fica lembrada neste navegador (sem storage, vale o padrão da tela).
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(OFFICE_MODE_KEY);
    } catch {
      saved = null;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preferência inicial depende da tela (só no cliente)
    if (saved === "3d" || saved === "lista") setModeState(saved);
    else if (window.matchMedia("(max-width: 767px)").matches) setModeState("lista");
  }, []);
  const setMode = useCallback((next: OfficeMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(OFFICE_MODE_KEY, next);
    } catch {
      // modo privado: só não lembra
    }
  }, []);
  return [mode, setMode] as const;
}

/**
 * Escritório virtual: cena 3D interativa (padrão) ou lista acessível. O modo pode vir de fora
 * (o Painel esconde a "Atividade dos agentes" no celular quando a lista já mostra o mesmo).
 */
export function OfficeSection({
  businessId,
  mode: controlledMode,
  onModeChange,
}: {
  businessId: Id<"businesses">;
  mode?: OfficeMode;
  onModeChange?: (mode: OfficeMode) => void;
}) {
  const support = use3DSupport();
  const [ownMode, setOwnMode] = useOfficeMode();
  const mode = controlledMode ?? ownMode;
  const setMode = onModeChange ?? setOwnMode;
  const [selected, setSelected] = useState<AgentKey | null>(null);
  const runs = useQuery(api.runs.recent, { businessId, limit: 60 });
  const runDetail = useRunDetail(businessId);
  const runAgent = useMutation(api.maya.runAgent);
  const [now, setNow] = useState(() => Date.now());

  // Relógio para "esfriar" o status ok → idle sem depender de novos dados.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  const agents: AgentState[] = useMemo(
    () =>
      (Object.keys(AGENTS) as AgentKey[]).map((key) => {
        const latest = runs?.find((r) => r.agent === key);
        if (!latest) return { key, status: "idle" };
        const recent = now - (latest.finishedAt ?? latest.startedAt) < RECENT_MS;
        const status = latest.status === "rodando" ? "rodando" : recent ? latest.status : "idle";
        return { key, status, task: latest.task, line: latest.logs.at(-1) };
      }),
    [runs, now],
  );

  const use3d = mode === "3d" && support.ready && support.webgl;
  const selectedRun = selected ? runs?.find((r) => r.agent === selected) : undefined;
  const working = agents.filter((a) => a.status === "rodando").length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-muted-foreground text-xs" aria-live="polite">
          {working > 0 ? (
            <span className="text-foreground flex items-center gap-1.5 font-medium">
              <span className="bg-mustard size-2 animate-pulse rounded-full" /> {working} agente{working > 1 ? "s" : ""} trabalhando agora
            </span>
          ) : (
            "Todos os agentes em espera. Clique num agente para ver o que ele fez."
          )}
        </p>
        <div className="ml-auto flex rounded-lg border p-0.5" role="group" aria-label="Modo de visualização">
          <button
            onClick={() => setMode("3d")}
            aria-pressed={mode === "3d"}
            disabled={support.ready && !support.webgl}
            className={cn(
              "flex min-h-11 items-center gap-1 rounded-md px-3 py-1 text-xs md:min-h-0 md:px-2.5",
              mode === "3d" ? "bg-foreground text-background" : "text-muted-foreground",
            )}
          >
            <Box className="size-3.5" /> 3D
          </button>
          <button
            onClick={() => setMode("lista")}
            aria-pressed={mode === "lista"}
            className={cn(
              "flex min-h-11 items-center gap-1 rounded-md px-3 py-1 text-xs md:min-h-0 md:px-2.5",
              mode === "lista" ? "bg-foreground text-background" : "text-muted-foreground",
            )}
          >
            <LayoutGrid className="size-3.5" /> Lista
          </button>
        </div>
      </div>

      {use3d ? (
        <div className="relative h-[420px] overflow-hidden rounded-xl border bg-[#fbf7f2] sm:h-[480px]">
          <Office3D agents={agents} selected={selected} onSelect={setSelected} reducedMotion={support.reducedMotion} />
          <p className="text-muted-foreground pointer-events-none absolute bottom-2 left-3 text-[11px]">
            Arraste para girar · aproxime com dois dedos ou a rodinha · toque num agente
          </p>

          {selected && (
            <aside className="bg-card/95 rise-in absolute top-3 right-3 w-[min(320px,calc(100%-24px))] rounded-xl border p-4 shadow-lg backdrop-blur">
              <div className="mb-2 flex items-center gap-2.5">
                <AgentAvatar agent={selected} working={selectedRun?.status === "rodando"} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{AGENTS[selected].name}</p>
                  <p className="text-muted-foreground text-xs">{AGENTS[selected].role}</p>
                </div>
                <button
                  onClick={() => setSelected(null)}
                  aria-label="Fechar"
                  className="text-muted-foreground hover:text-foreground -m-2 grid size-11 place-items-center rounded-md md:-m-1 md:size-7"
                >
                  <X className="size-4" />
                </button>
              </div>
              <p className="text-muted-foreground mb-3 text-sm">{AGENTS[selected].description}</p>
              {selectedRun ? (
                <>
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    {selectedRun.status === "rodando" ? (
                      <Loader2 className="text-mustard size-3.5 animate-spin" />
                    ) : selectedRun.status === "ok" ? (
                      <CheckCircle2 className="text-basil size-3.5" />
                    ) : (
                      <CircleAlert className="text-destructive size-3.5" />
                    )}
                    {selectedRun.task}
                  </p>
                  <p className="text-muted-foreground mb-2 text-xs">
                    {relativeTime(selectedRun.startedAt)}
                    {selectedRun.detail ? ` · ${runDetail(selectedRun)}` : ""}
                  </p>
                  {selectedRun.logs.length > 0 && (
                    <ol className="bg-muted/60 max-h-32 space-y-0.5 overflow-auto rounded-lg p-2 font-mono text-[11px]">
                      {selectedRun.logs.slice(-8).map((l, i) => (
                        <li key={i} className="truncate">
                          {l}
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground text-xs">Ainda não trabalhou neste negócio.</p>
              )}
              {RUNNABLE.includes(selected) && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3 w-full"
                  disabled={selectedRun?.status === "rodando"}
                  onClick={() => runAgent({ businessId, agent: selected as "lia" | "theo" | "davi" | "radar" | "maya" })}
                >
                  <Play /> Rodar {AGENTS[selected].name}
                </Button>
              )}
            </aside>
          )}
        </div>
      ) : (
        <AgentOffice businessId={businessId} />
      )}
    </div>
  );
}
