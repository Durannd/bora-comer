import { describe, expect, it } from "vitest";
import { igStatus, simulatedReason, summarizeLearnings, type MeasuredPost } from "../convex/lib/metricsSource";
import { basicCounts, INSIGHTS_PERMISSION_WARNING, isInsightsPermissionError } from "../convex/lib/instagram";
import { simulateMetrics } from "../convex/lib/learning";

const base = (i: number, over: Partial<MeasuredPost> = {}): MeasuredPost => ({
  id: `p${i}`,
  format: (["reel", "carrossel", "foto"] as const)[i % 3],
  audioKind: "original",
  origin: "manual",
  ctaChannel: "whatsapp",
  hook: "Gancho",
  scheduledFor: Date.UTC(2026, 10, 1 + i, 21),
  takes: 4,
  ...over,
});
const sim = (i: number): MeasuredPost => {
  const p = base(i);
  return { ...p, metrics: { source: "simulado", ...simulateMetrics(p) } };
};
const real = (i: number, reach: number): MeasuredPost => ({
  ...base(i),
  metrics: { source: "instagram", reach, likes: reach / 10, comments: 1, saves: 2, shares: 1, whatsappClicks: 0 },
});

describe("igStatus", () => {
  it("distingue não conectado de conectado sem permissão de insights", () => {
    expect(igStatus(false, null)).toBe("nao_conectado");
    expect(igStatus(false, { warnings: [INSIGHTS_PERMISSION_WARNING] })).toBe("nao_conectado");
    expect(igStatus(true, { warnings: [INSIGHTS_PERMISSION_WARNING] })).toBe("sem_insights");
    // Outra falha (rede, métrica) não é culpa da permissão.
    expect(igStatus(true, { warnings: ["Insights da conta indisponíveis (timeout)"] })).toBe("real");
    expect(igStatus(true, {})).toBe("real");
    expect(igStatus(true, null)).toBe("real");
  });

  it("o motivo do simulado nunca diz 'não conectado' quando está conectado", () => {
    expect(simulatedReason("nao_conectado")).toBe("Instagram não conectado");
    expect(simulatedReason("sem_insights", "boracomer.demo")).toContain("conectado (@boracomer.demo)");
    expect(simulatedReason("sem_insights")).not.toMatch(/não conectado/);
    expect(simulatedReason("real")).not.toMatch(/não conectado/);
  });
});

describe("summarizeLearnings", () => {
  it("demo pura (6 simulados): conclusões rotuladas como simuladas, nada real", () => {
    const s = summarizeLearnings([0, 1, 2, 3, 4, 5].map(sim));
    expect(s.real.measured).toBe(0);
    expect(s.realBasic.posts).toBe(0);
    expect(s.demo.measured).toBe(6);
    expect(s.showDemo).toBe(true);
    if (s.items.length) expect(s.itemsSource).toBe("simulado");
  });

  it("post real só com curtidas/comentários (sem insights) entra como real parcial, fora do engajamento", () => {
    const s = summarizeLearnings([...[0, 1, 2, 3, 4, 5].map(sim), { ...base(9), igBasic: { likes: 3, comments: 1 } }]);
    expect(s.realBasic).toEqual({ posts: 1, likes: 3, comments: 1 });
    expect(s.real.measured).toBe(0);
    expect(s.demo.measured).toBe(6);
  });

  it("real e simulado nunca somam no mesmo bloco", () => {
    const s = summarizeLearnings([...[0, 1, 2].map(sim), real(7, 500), real(8, 300)]);
    expect(s.real.totalReach).toBe(800);
    expect(s.demo.totalReach).toBe([0, 1, 2].map(sim).reduce((a, p) => a + p.metrics!.reach, 0));
    expect(s.realBasic.likes).toBe(80);
    expect(s.showDemo).toBe(false); // havendo dado real, o simulado não aparece
  });

  it("com 1 a 4 posts reais, nada vem do simulado: ainda sem conclusão", () => {
    const s = summarizeLearnings([real(20, 400), real(21, 900), ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map(sim)]);
    expect(s.real.measured).toBe(2);
    expect(s.showDemo).toBe(false);
    expect(s.items).toEqual([]);
    expect(s.itemsSource).toBeNull();
  });

  it("conta do Instagram conectada com números reais: o simulado não entra nem sem post nosso medido", () => {
    const s = summarizeLearnings([0, 1, 2, 3, 4, 5].map(sim), { accountReal: true });
    expect(s.showDemo).toBe(false);
    expect(s.items).toEqual([]);
  });

  it("sem nenhum dado real, o histórico simulado aparece rotulado", () => {
    const s = summarizeLearnings([0, 1, 2, 3, 4, 5, 6, 7, 8].map(sim));
    expect(s.showDemo).toBe(true);
    if (s.items.length) expect(s.itemsSource).toBe("simulado");
  });

  it("com 5+ posts reais, as conclusões vêm só deles e o simulado some", () => {
    const reals = [0, 1, 2, 3, 4, 5].map((i) => real(i, i % 3 === 0 ? 2000 : 300));
    const s = summarizeLearnings([...reals, ...[10, 11, 12, 13, 14].map(sim)]);
    expect(s.showDemo).toBe(false);
    expect(s.itemsSource === null || s.itemsSource === "instagram").toBe(true);
    expect(s.items.every((l) => l.n <= reals.length)).toBe(true);
  });
});

describe("permissão de insights", () => {
  it("reconhece o erro #10 da Graph API", () => {
    expect(
      isInsightsPermissionError(
        'Instagram Graph API HTTP 400: {"error":{"message":"(#10) Application does not have permission for this action","code":10}',
      ),
    ).toBe(true);
    expect(isInsightsPermissionError("Instagram Graph API HTTP 400: (#100) Invalid metric")).toBe(false);
  });

  it("curtidas e comentários da lista de mídias", () => {
    expect(basicCounts({ like_count: 4, comments_count: 2 })).toEqual({ likes: 4, comments: 2 });
    expect(basicCounts({})).toEqual({ likes: 0, comments: 0 });
  });
});
