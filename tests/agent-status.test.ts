// Status dos agentes na tela Agentes: o que conta é a execução mais recente, e "rodando" travado não engana.
import { describe, expect, it } from "vitest";
import { deriveAgentStatus, deriveAllAgents, phaseLabel, RECENT_DONE_MS, STALE_RUNNING_MS, type RunLike } from "../lib/agent-status";

const NOW = Date.UTC(2026, 10, 28, 15);
const MIN = 60000;

const run = (over: Partial<RunLike> = {}): RunLike => ({
  agent: "lia",
  task: "Lendo avaliações",
  status: "ok",
  logs: [],
  startedAt: NOW - 5 * MIN,
  finishedAt: NOW - 4 * MIN,
  ...over,
});

describe("deriveAgentStatus", () => {
  it("sem execuções: em espera, sem histórico", () => {
    const s = deriveAgentStatus("lia", [], NOW);
    expect(s.phase).toBe("espera");
    expect(s.history).toEqual([]);
    expect(phaseLabel(s, NOW)).toBe("em espera · ainda não trabalhou");
  });

  it("rodando agora: trabalhando, com a última linha do log", () => {
    const s = deriveAgentStatus("lia", [run({ status: "rodando", finishedAt: undefined, startedAt: NOW - 2 * MIN, logs: ["a", "lendo 30 avaliações"] })], NOW);
    expect(s.phase).toBe("trabalhando");
    expect(s.line).toBe("lendo 30 avaliações");
    expect(phaseLabel(s, NOW)).toBe("trabalhando agora");
  });

  it("terminou há pouco: conta a partir do fim, não do início", () => {
    const s = deriveAgentStatus("lia", [run({ startedAt: NOW - 30 * MIN, finishedAt: NOW - 3 * MIN })], NOW);
    expect(s.phase).toBe("terminou");
    expect(phaseLabel(s, NOW)).toBe("terminou há 3 min");
  });

  it("terminou faz tempo: volta para em espera", () => {
    const s = deriveAgentStatus("lia", [run({ finishedAt: NOW - RECENT_DONE_MS - MIN, startedAt: NOW - RECENT_DONE_MS - 2 * MIN })], NOW);
    expect(s.phase).toBe("espera");
    expect(phaseLabel(s, NOW)).toMatch(/^em espera · última vez há/);
  });

  it("erro recente não vira espera nem trabalhando", () => {
    const s = deriveAgentStatus("lia", [run({ status: "erro" })], NOW);
    expect(s.phase).toBe("nao_terminou");
  });

  it("rodando travado (processo caiu) não fica trabalhando para sempre", () => {
    const s = deriveAgentStatus("lia", [run({ status: "rodando", finishedAt: undefined, startedAt: NOW - STALE_RUNNING_MS - MIN })], NOW);
    expect(s.phase).toBe("espera");
  });

  it("vale só a execução mais recente do próprio agente, em qualquer ordem de chegada", () => {
    const runs = [
      run({ status: "erro", startedAt: NOW - 50 * MIN, finishedAt: NOW - 49 * MIN }),
      run({ agent: "theo", status: "rodando", finishedAt: undefined, startedAt: NOW - MIN }),
      run({ status: "ok", startedAt: NOW - 3 * MIN, finishedAt: NOW - 2 * MIN }),
    ];
    const s = deriveAgentStatus("lia", runs, NOW);
    expect(s.phase).toBe("terminou");
    expect(s.history.map((r) => r.startedAt)).toEqual([NOW - 3 * MIN, NOW - 50 * MIN]);
    const all = deriveAllAgents(runs, NOW);
    expect(all).toHaveLength(7);
    expect(all.find((a) => a.key === "theo")?.phase).toBe("trabalhando");
    expect(all.find((a) => a.key === "nina")?.phase).toBe("espera");
  });
});
