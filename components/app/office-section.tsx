"use client";

// Tela Agentes: o escritório pixel art (cena) e a lista da equipe mostram a MESMA coisa, sincronizadas.
// Clicar num agente (na cena ou na lista) abre o que ele fez e, quando o papel permite, "Rodar agora".
import { useMutation, useQuery } from "convex/react";
import { ArrowRight, Box, CheckCircle2, CircleAlert, LayoutGrid, Loader2, Play } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRunDetail } from "@/components/app/agent-office";
import { PixelAvatar } from "@/components/three/pixel-sprite";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { use3DSupport } from "@/hooks/use-3d-support";
import { useCan } from "@/hooks/use-business";
import { deriveAllAgents, phaseLabel, type AgentPhase, type AgentStatus } from "@/lib/agent-status";
import { AGENTS, agentLabel, relativeTime, type AgentKey } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { plural } from "@/lib/counters";
import { cn } from "@/lib/utils";

const OfficePixel = dynamic(() => import("@/components/three/office-pixel"), {
  ssr: false,
  loading: () => <Skeleton className="aspect-[4/3] w-full rounded-none" />,
});

type Run = Doc<"agentRuns">;
type Runnable = "lia" | "theo" | "davi" | "radar" | "maya";
const RUNNABLE = new Set<AgentKey>(["lia", "theo", "davi", "radar", "maya"]);
/** Vera e Nina não rodam sozinhas daqui: dizemos onde elas trabalham. */
const RUNS_ELSEWHERE: Partial<Record<AgentKey, { text: string; href: string; cta: string }>> = {
  vera: { text: "A Vera trabalha em Oportunidades (aba Presença nas IAs), quando você pede um novo teste.", href: "/inteligencia?aba=ias", cta: "Ir para Presença nas IAs" },
  nina: { text: "A Nina trabalha quando você pede um post a partir de um assunto em alta.", href: "/inteligencia?aba=tendencias", cta: "Escolher tendência" },
};

export type OfficeMode = "3d" | "lista";

/** Modo da tela. No celular a lista é o padrão (mais leve e direta); a cena fica a um toque. */
const OFFICE_MODE_KEY = "boca:escritorio:modo";

export function useOfficeMode() {
  const [mode, setModeState] = useState<OfficeMode>("3d");
  useEffect(() => {
    // A escolha Escritório/Lista fica lembrada neste navegador (sem storage, vale o padrão da tela).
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

/** Relógio de 15 s: "terminou há X" esfria para "em espera" sem depender de dados novos. */
function useNow(intervalMs = 15000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const PHASE_STYLE: Record<AgentPhase, string> = {
  trabalhando: "bg-mustard/20 text-[#7a4f0f] border-mustard/60",
  terminou: "bg-basil/10 text-basil border-basil/30",
  nao_terminou: "bg-amber-50 text-amber-900 border-amber-200",
  espera: "bg-muted text-muted-foreground border-transparent",
};
const PHASE_SHORT: Record<AgentPhase, string> = {
  trabalhando: "Trabalhando",
  terminou: "Terminou",
  nao_terminou: "Não terminou",
  espera: "Em espera",
};

export function OfficeSection({ businessId }: { businessId: Id<"businesses"> }) {
  const support = use3DSupport();
  const [mode, setMode] = useOfficeMode();
  const [selected, setSelected] = useState<AgentKey | null>(null);
  const runs = useQuery(api.runs.recent, { businessId, limit: 80 });
  const now = useNow();
  const statuses = useMemo(() => deriveAllAgents<Run>(runs ?? [], now), [runs, now]);
  const rowRefs = useRef<Partial<Record<AgentKey, HTMLLIElement | null>>>({});

  const working = statuses.filter((s) => s.phase === "trabalhando");
  const done = statuses.filter((s) => s.phase === "terminou");
  const sceneAgents = useMemo(() => statuses.map((s) => ({ key: s.key, phase: s.phase, label: phaseLabel(s, now) })), [statuses, now]);

  const toggle = useCallback((key: AgentKey) => setSelected((cur) => (cur === key ? null : key)), []);
  const selectFromScene = useCallback((key: AgentKey) => {
    setSelected(key);
    // A lista pode estar abaixo da cena (celular/tablet): leva o olho até o detalhe.
    requestAnimationFrame(() => rowRefs.current[key]?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }, []);

  const showScene = mode === "3d";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm" aria-live="polite">
          {runs === undefined ? (
            <span className="text-muted-foreground">Carregando a equipe…</span>
          ) : working.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
              <span className="bg-mustard size-2.5 shrink-0 animate-pulse rounded-full motion-reduce:animate-none" aria-hidden="true" />
              {working.map((s) => agentLabel(s.key)).join(", ")} {working.length > 1 ? "estão trabalhando" : "está trabalhando"} agora
            </span>
          ) : done.length > 0 ? (
            <span>
              Ninguém trabalhando agora · {done.map((s) => agentLabel(s.key)).join(", ")}{" "}
              {done.length > 1 ? "terminaram" : "terminou"} há pouco
            </span>
          ) : (
            <span className="text-muted-foreground">Todos em espera. Toque num agente para ver o que ele já fez.</span>
          )}
        </p>
        <div className="flex rounded-lg border p-0.5" role="group" aria-label="Como ver a equipe">
          <ModeButton active={mode === "3d"} onClick={() => setMode("3d")} icon={Box}>
            Escritório
          </ModeButton>
          <ModeButton active={mode === "lista"} onClick={() => setMode("lista")} icon={LayoutGrid}>
            Lista
          </ModeButton>
        </div>
      </div>

      {runs !== undefined && runs.length === 0 && (
        <p className="bg-card rounded-2xl border border-dashed p-4 text-sm">
          <span className="font-medium">Os agentes ainda não trabalharam neste negócio.</span>{" "}
          <span className="text-muted-foreground">
            Toque em “Atualizar dados”, no topo, para todos trabalharem, ou chame um agente pela lista abaixo.
          </span>
        </p>
      )}

      <div className={cn("grid gap-4", showScene && "lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)] lg:items-start")}>
        {showScene && (
          <figure className="overflow-hidden rounded-2xl border bg-[#21283e] lg:sticky lg:top-4">
            {runs === undefined ? (
              <Skeleton className="aspect-[4/3] w-full rounded-none" />
            ) : (
              <OfficePixel agents={sceneAgents} selected={selected} onSelect={selectFromScene} reducedMotion={support.reducedMotion} />
            )}
            <figcaption className="flex flex-wrap gap-x-4 gap-y-1 bg-[#222b43] px-4 py-2 text-xs text-white/85">
              <span className="flex items-center gap-1.5">
                <span className="inline-block size-2.5 bg-[#ffd36b]" aria-hidden="true" /> Na mesa, monitor aceso: trabalhando
              </span>
              <span className="flex items-center gap-1.5">
                <span className="bg-basil inline-block size-2.5" aria-hidden="true" /> ✓ terminou há pouco
              </span>
              <span>Na copa: em espera</span>
            </figcaption>
          </figure>
        )}

        <ol className={cn("grid gap-2", !showScene && "sm:grid-cols-2 xl:grid-cols-3 sm:items-start")} aria-label="Equipe de agentes">
          {runs === undefined
            ? Array.from({ length: 7 }, (_, i) => (
                <li key={i} className="bg-card flex items-center gap-3 rounded-2xl border p-3" aria-hidden="true">
                  <Skeleton className="size-11 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-4/5" />
                  </div>
                </li>
              ))
            : statuses.map((s) => (
                <li
                  key={s.key}
                  ref={(el) => {
                    rowRefs.current[s.key] = el;
                  }}
                  className={cn(
                    "bg-card min-w-0 scroll-mt-4 rounded-2xl border transition-shadow",
                    s.phase === "trabalhando" && "border-mustard/70",
                    selected === s.key && "ring-ember/40 shadow-md ring-2",
                  )}
                >
                  <AgentRow status={s} now={now} businessId={businessId} open={selected === s.key} onToggle={() => toggle(s.key)} />
                  {selected === s.key && <AgentDetail status={s} businessId={businessId} now={now} />}
                </li>
              ))}
        </ol>
      </div>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "focus-visible:ring-ember/50 flex min-h-11 items-center gap-1.5 rounded-md px-3 text-xs outline-none focus-visible:ring-2 md:min-h-8",
        active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" /> {children}
    </button>
  );
}

function AgentRow({
  status: s,
  now,
  businessId,
  open,
  onToggle,
}: {
  status: AgentStatus<Run>;
  now: number;
  businessId: Id<"businesses">;
  open: boolean;
  onToggle: () => void;
}) {
  const a = AGENTS[s.key];
  const runDetail = useRunDetail(businessId);
  // O que está acontecendo, numa linha: a linha de log ao vivo, ou o resultado da última execução.
  const what =
    s.phase === "trabalhando"
      ? `${s.latest!.task}${s.line ? ` — ${s.line}` : "…"}`
      : s.latest
        ? `${s.latest.task}${s.latest.detail ? ` · ${runDetail(s.latest)}` : ""}`
        : a.description;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="focus-visible:ring-ember/50 flex min-h-16 w-full items-start gap-3 rounded-2xl p-3 text-left outline-none focus-visible:ring-2"
    >
      <PixelAvatar agent={s.key} working={s.phase === "trabalhando"} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-semibold">{a.role}</span>
          <span className="text-muted-foreground text-xs">({a.name})</span>
          <span className={cn("ml-auto rounded-full border px-2 py-0.5 text-[11px] font-medium", PHASE_STYLE[s.phase])}>
            {PHASE_SHORT[s.phase]}
          </span>
        </span>
        <span className={cn("mt-0.5 block text-sm", open ? "" : "line-clamp-1")} title={what}>
          {what}
        </span>
        <span className="text-muted-foreground mt-0.5 block text-xs">
          {/* O selo já diz o status: aqui vai só o tempo. */}
          {s.phase === "trabalhando"
            ? `começou ${relativeTime(s.latest!.startedAt, now)}`
            : s.at
              ? `${s.phase === "espera" ? "última vez" : PHASE_SHORT[s.phase].toLowerCase()} ${relativeTime(s.at, now)}`
              : "ainda não trabalhou"}
        </span>
      </span>
    </button>
  );
}

function AgentDetail({ status: s, businessId, now }: { status: AgentStatus<Run>; businessId: Id<"businesses">; now: number }) {
  const a = AGENTS[s.key];
  const canRun = useCan("agentes_rodar");
  const runAgent = useMutation(api.maya.runAgent);
  const runDetail = useRunDetail(businessId);
  const [starting, setStarting] = useState(false);
  const elsewhere = RUNS_ELSEWHERE[s.key];
  const busy = s.phase === "trabalhando" || starting;

  async function run() {
    setStarting(true);
    try {
      await runAgent({ businessId, agent: s.key as Runnable });
      toast.success(`${a.name} começou. Acompanhe aqui.`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="space-y-3 border-t px-3 pt-3 pb-4">
      {/* Sem execução, a linha do agente já mostra a descrição: não repete. */}
      {s.latest && <p className="text-muted-foreground text-sm">{a.description}</p>}

      {RUNNABLE.has(s.key) ? (
        canRun ? (
          <Button onClick={run} disabled={busy} className="min-h-11 w-full sm:w-auto md:min-h-9">
            {busy ? <Loader2 className="animate-spin" /> : <Play />}
            {s.phase === "trabalhando" ? `${a.name} está trabalhando` : `Rodar ${a.name} agora`}
          </Button>
        ) : (
          <p className="text-muted-foreground text-xs">Seu papel na equipe não permite chamar os agentes. Peça ao dono ou ao gerente.</p>
        )
      ) : elsewhere ? (
        <div className="text-sm">
          <p>{elsewhere.text}</p>
          <Link
            href={elsewhere.href}
            className="text-ember focus-visible:ring-ember/50 flex min-h-11 w-fit items-center gap-1 rounded-md font-medium outline-none focus-visible:ring-2 md:min-h-8"
          >
            {elsewhere.cta} <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      ) : null}

      <div>
        <h3 className="mb-1.5 text-xs font-medium tracking-wide uppercase">O que fez por último</h3>
        {s.history.length === 0 ? (
          <p className="text-muted-foreground text-sm">Ainda não trabalhou neste negócio.</p>
        ) : (
          <ol className="space-y-1.5">
            {s.history.map((r, i) => (
              <li key={r._id}>
                <details open={i === 0 && r.status === "rodando"} className="group rounded-lg border">
                  <summary className="focus-visible:ring-ember/50 flex min-h-11 cursor-pointer list-none items-start gap-2 rounded-lg px-2.5 py-2 text-sm outline-none focus-visible:ring-2">
                    <RunIcon status={r.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{r.task}</span>
                      <span className="text-muted-foreground block text-xs">
                        {relativeTime(r.finishedAt ?? r.startedAt, now)}
                        {r.status !== "rodando" && r.detail ? ` · ${runDetail(r)}` : ""}
                      </span>
                    </span>
                    {r.logs.length > 0 && (
                      <span className="text-muted-foreground shrink-0 text-[11px] group-open:hidden">
                        {plural(r.logs.length, "registro", "registros")}
                      </span>
                    )}
                  </summary>
                  {r.logs.length > 0 && (
                    <ol className="bg-muted/60 mx-2.5 mb-2.5 max-h-40 space-y-0.5 overflow-auto rounded-md p-2 font-mono text-[11px]">
                      {r.logs.slice(-10).map((l, j) => (
                        <li key={j} className="break-words">
                          {l}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function RunIcon({ status }: { status: Run["status"] }) {
  if (status === "rodando") return <Loader2 className="text-mustard mt-0.5 size-4 shrink-0 animate-spin" aria-label="trabalhando" />;
  if (status === "ok") return <CheckCircle2 className="text-basil mt-0.5 size-4 shrink-0" aria-label="concluído" />;
  return <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700" aria-label="não terminou" />;
}
