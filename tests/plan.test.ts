import { describe, expect, it } from "vitest";
import {
  actionMinutes,
  actionXp,
  bucketOf,
  clampMinutes,
  currentWeekActions,
  ensureMetric,
  formatMinutes,
  groupByBucket,
  normalizeSteps,
  parseDelegate,
  planProgress,
  sortForFocus,
  weekStart,
  weeklyStreak,
  type PlanActionLike,
} from "../convex/lib/plan";

const DAY = 86400000;
// Sexta-feira, 27/11/2026 12:00 em Brasília.
const NOW = Date.parse("2026-11-27T12:00:00-03:00");
const MONDAY = Date.parse("2026-11-23T00:00:00-03:00");

const make = (over: Partial<PlanActionLike> = {}): PlanActionLike => ({
  kind: "operacional",
  priority: 3,
  dueLabel: "esta semana",
  status: "aberta",
  createdAt: MONDAY + 3600000,
  ...over,
});

describe("weekStart", () => {
  it("começa na segunda 00:00 de Brasília", () => {
    expect(weekStart(NOW)).toBe(MONDAY);
    expect(weekStart(MONDAY)).toBe(MONDAY);
    expect(weekStart(MONDAY - 1)).toBe(MONDAY - 7 * DAY);
    // Domingo 23:30 em Brasília ainda é a semana anterior, mesmo já sendo segunda em UTC.
    expect(weekStart(Date.parse("2026-11-22T23:30:00-03:00"))).toBe(MONDAY - 7 * DAY);
  });
});

describe("minutos e XP", () => {
  it("usa padrão por tipo quando falta estimativa", () => {
    expect(actionMinutes(make({ kind: "reputacao" }))).toBe(15);
    expect(actionMinutes(make({ estMinutes: 42 }))).toBe(42);
    expect(clampMinutes(1, "conteudo")).toBe(5);
    expect(clampMinutes(999, "conteudo")).toBe(240);
    expect(clampMinutes("x", "conteudo")).toBe(20);
  });
  it("XP cresce com prioridade e esforço, com teto", () => {
    expect(actionXp(make({ priority: 5, estMinutes: 30 }))).toBe(56);
    expect(actionXp(make({ priority: 1, estMinutes: 5 }))).toBe(11);
    expect(actionXp(make({ priority: 9, estMinutes: 900 }))).toBe(74);
  });
  it("formata minutos", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(90)).toBe("1h30");
    expect(formatMinutes(120)).toBe("2h");
  });
});

describe("planProgress", () => {
  it("conta abertas e feitas desta semana, com crédito parcial pelos passos", () => {
    const actions = [
      make({ status: "feita", completedAt: NOW - DAY, estMinutes: 30, priority: 5 }),
      make({
        steps: [
          { text: "a", done: true },
          { text: "b", done: false },
        ],
      }),
      // Concluída na semana passada: fora da conta.
      make({ status: "feita", completedAt: MONDAY - DAY, createdAt: MONDAY - 3 * DAY }),
    ];
    const p = planProgress(actions, NOW);
    expect(p.total).toBe(2);
    expect(p.done).toBe(1);
    expect(p.pct).toBe(50); // 1 de 2 ações (mesma base do "1 de 2 ações feitas")
    expect(p.xp).toBe(56);
    expect(p.minutesLeft).toBe(30);
  });
  it("plano vazio dá 0%", () => {
    expect(planProgress([], NOW).pct).toBe(0);
  });
  it("linhas antigas sem completedAt usam createdAt", () => {
    const old = make({ status: "feita", createdAt: MONDAY - 10 * DAY });
    expect(currentWeekActions([old], NOW)).toHaveLength(0);
  });
});

describe("weeklyStreak", () => {
  it("conta semanas seguidas com conclusão", () => {
    expect(weeklyStreak([NOW - DAY, MONDAY - 2 * DAY, MONDAY - 9 * DAY], NOW)).toBe(3);
  });
  it("conclusão depois do instante de referência (sessão aberta) conta na semana atual", () => {
    expect(weeklyStreak([NOW + 3600000], NOW)).toBe(1);
    expect(weeklyStreak([NOW + 3600000, MONDAY - 2 * DAY], NOW)).toBe(2);
  });
  it("semana atual vazia não quebra a sequência", () => {
    expect(weeklyStreak([MONDAY - 2 * DAY, MONDAY - 9 * DAY], NOW)).toBe(2);
  });
  it("buraco de uma semana zera", () => {
    expect(weeklyStreak([NOW, MONDAY - 9 * DAY], NOW)).toBe(1);
    expect(weeklyStreak([MONDAY - 20 * DAY], NOW)).toBe(0);
    expect(weeklyStreak([undefined, null], NOW)).toBe(0);
  });
});

describe("agrupamento", () => {
  it("classifica por prazo e prioridade", () => {
    expect(bucketOf({ priority: 2, dueLabel: "hoje" })).toBe("agora");
    expect(bucketOf({ priority: 5, dueLabel: "esta semana" })).toBe("agora");
    expect(bucketOf({ priority: 2, dueLabel: "até sexta" })).toBe("semana");
    expect(bucketOf({ priority: 2, dueLabel: "05/12/2026" })).toBe("semana");
    expect(bucketOf({ priority: 2, dueLabel: "quando puder" })).toBe("quando_der");
  });
  it("foco: abertas urgentes primeiro, depois a mais rápida", () => {
    const a = make({ priority: 3, estMinutes: 60, dueLabel: "esta semana" });
    const b = make({ priority: 3, estMinutes: 10, dueLabel: "esta semana" });
    const c = make({ priority: 2, dueLabel: "hoje" });
    const d = make({ priority: 5, status: "feita" });
    expect(sortForFocus([a, b, c, d])).toEqual([c, b, a, d]);
    const g = groupByBucket([a, b, c, d]);
    expect(g.agora).toEqual([c, d]);
    expect(g.semana).toEqual([b, a]);
    expect(g.quando_der).toEqual([]);
  });
});

describe("saída da Maya", () => {
  it("normaliza passos e completa até 2", () => {
    expect(normalizeSteps(["1. Ligar pro fornecedor", "- Trocar a embalagem", "", "c", "d", "e"], "operacional")).toHaveLength(4);
    expect(normalizeSteps(["1. Ligar pro fornecedor"], "operacional")[0]).toEqual({ text: "Ligar pro fornecedor", done: false });
    expect(normalizeSteps(undefined, "conteudo")).toHaveLength(2);
    expect(normalizeSteps(["x".repeat(300)], "reputacao")[0].text.length).toBe(120);
  });
  it("valida o agente delegado", () => {
    expect(parseDelegate("nina", "operacional")).toBe("nina");
    expect(parseDelegate("nenhum", "conteudo")).toBeNull();
    expect(parseDelegate("hacker", "reputacao")).toBe("lia");
    expect(parseDelegate(undefined, "operacional")).toBeNull();
  });
  it("garante o número do insight na evidência", () => {
    expect(ensureMetric("Clientes reclamam do tempo", "12 de 40 citam atraso")).toBe("Clientes reclamam do tempo (12 de 40 citam atraso)");
    expect(ensureMetric("12 de 40 citam atraso no delivery", "12 de 40 citam atraso")).toBe("12 de 40 citam atraso no delivery");
    expect(ensureMetric("", "4,1★")).toBe("4,1★");
    expect(ensureMetric("ok", undefined)).toBe("ok");
  });
});
