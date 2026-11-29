// Status de cada agente derivado das execuções (agentRuns), sem React: alimenta a cena, a lista e o Painel.
import type { AgentKey } from "./agents";
import { relativeTime } from "./agents";

export type RunLike = {
  agent: AgentKey;
  task: string;
  status: "rodando" | "ok" | "erro";
  detail?: string;
  logs: string[];
  startedAt: number;
  finishedAt?: number;
};

/** trabalhando · terminou (há pouco) · nao_terminou (erro) · espera (sem nada recente) */
export type AgentPhase = "trabalhando" | "terminou" | "nao_terminou" | "espera";

export type AgentStatus<R extends RunLike = RunLike> = {
  key: AgentKey;
  phase: AgentPhase;
  /** Execução mais recente (qualquer status), se houver. */
  latest?: R;
  /** Últimas execuções deste agente, da mais nova para a mais velha. */
  history: R[];
  /** Momento que vale para "há X": fim da execução (ou início, se ainda roda). */
  at?: number;
  /** Última linha de log (o que está fazendo agora). */
  line?: string;
};

/** Quanto tempo "terminou" fica em destaque antes de virar "em espera". */
export const RECENT_DONE_MS = 10 * 60 * 1000;
/** Execução "rodando" mais velha que isso travou (o processo caiu sem fechar o registro). */
export const STALE_RUNNING_MS = 15 * 60 * 1000;

export const AGENT_ORDER: AgentKey[] = ["maya", "lia", "theo", "davi", "radar", "vera", "nina"];

export function deriveAgentStatus<R extends RunLike>(key: AgentKey, runs: readonly R[], now: number, historySize = 5): AgentStatus<R> {
  // A query devolve do mais novo para o mais velho; ordena de novo para não depender disso.
  const history = runs.filter((r) => r.agent === key).sort((a, b) => b.startedAt - a.startedAt);
  const latest = history[0];
  if (!latest) return { key, phase: "espera", history: [] };
  const at = latest.finishedAt ?? latest.startedAt;
  const line = latest.logs.at(-1);
  let phase: AgentPhase;
  if (latest.status === "rodando") phase = now - latest.startedAt < STALE_RUNNING_MS ? "trabalhando" : "espera";
  else if (latest.status === "erro") phase = now - at < RECENT_DONE_MS ? "nao_terminou" : "espera";
  else phase = now - at < RECENT_DONE_MS ? "terminou" : "espera";
  return { key, phase, latest, history: history.slice(0, historySize), at, line };
}

export function deriveAllAgents<R extends RunLike>(runs: readonly R[], now: number, historySize = 5): AgentStatus<R>[] {
  return AGENT_ORDER.map((key) => deriveAgentStatus(key, runs, now, historySize));
}

/** Rótulo curto do status, em linguagem de dono: "trabalhando agora", "terminou há 3 min", "em espera". */
export function phaseLabel(s: Pick<AgentStatus, "phase" | "at">, now: number): string {
  if (s.phase === "trabalhando") return "trabalhando agora";
  if (s.phase === "terminou") return `terminou ${relativeTime(s.at!, now)}`;
  if (s.phase === "nao_terminou") return `não conseguiu terminar ${relativeTime(s.at!, now)}`;
  return s.at ? `em espera · última vez ${relativeTime(s.at, now)}` : "em espera · ainda não trabalhou";
}
