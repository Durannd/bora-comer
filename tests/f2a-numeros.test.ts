// F2a (QA L05/L18): números iguais em todas as telas e no Assistente, e formatados para gente.
import { describe, expect, it } from "vitest";
import { pendingCount } from "../lib/counters";
import { changeLabel, computeStats, weekComparison, withOfficialRatings } from "../convex/lib/stats";

const DAY = 86400000;
const NOW = Date.UTC(2026, 10, 30, 15);

describe("pendingCount (Hoje)", () => {
  it("cada avaliação e cada post contam 1: 15 + 12 = 27, não 13", () => {
    expect(pendingCount({ needsYou: 15, latePosts: 0, waitingPosts: 12 })).toBe(27);
    expect(pendingCount({ needsYou: 0, latePosts: 1, waitingPosts: 0 })).toBe(1);
  });
});

describe("withOfficialRatings (fonte única da nota)", () => {
  const signals = [
    { source: "google", rating: 5, date: NOW },
    { source: "google", rating: 1, date: NOW },
    { source: "google", rating: 5, date: NOW },
    { source: "ifood", rating: 3, date: NOW },
  ];
  const stats = computeStats(signals, NOW);

  it("usa a nota oficial do canal (última leitura) e não a média das guardadas", () => {
    const out = withOfficialRatings(
      stats,
      [
        { source: "google", rating: 4.1, count: 100, at: NOW - DAY },
        { source: "google", rating: 4.3, count: 120, at: NOW },
      ],
      false,
    );
    const google = out.bySource.find((b) => b.source === "google")!;
    expect(google.rating).toBe(4.3);
    expect(google.averageRating).toBeCloseTo(3.67, 2);
    expect(out.headline).toEqual({ source: "google", rating: 4.3, official: true, count: 120 });
  });

  it("comida: a nota principal é a do iFood; sem leitura oficial, cai na média guardada", () => {
    const out = withOfficialRatings(stats, [{ source: "google", rating: 4.3, count: 120, at: NOW }], true);
    expect(out.headline).toEqual({ source: "ifood", rating: 3, official: false, count: 1 });
  });

  it("canal só com leitura oficial também aparece", () => {
    const out = withOfficialRatings(computeStats([], NOW), [{ source: "google", rating: 4.6, count: 9, at: NOW }], false);
    expect(out.headline?.rating).toBe(4.6);
  });
});

describe("variação para gente", () => {
  it("% com seta, sem número cru", () => {
    expect(changeLabel(4.4, 4)).toBe("↑ 10%");
    expect(changeLabel(3.6, 4)).toBe("↓ 10%");
    expect(changeLabel(4, 4)).toBe("→ estável");
    expect(changeLabel(4, null)).toBeNull();
  });

  it("compara esta semana com a anterior", () => {
    const rows = [
      { source: "google", rating: 5, date: NOW - DAY },
      { source: "google", rating: 4, date: NOW - 2 * DAY },
      { source: "google", rating: 4, date: NOW - 9 * DAY },
      { source: "google", rating: 1, date: NOW - 9 * DAY, competitorId: "x" },
    ];
    expect(weekComparison(rows, NOW)).toEqual({
      esta_semana: { avaliacoes: 2, nota: 4.5 },
      semana_anterior: { avaliacoes: 1, nota: 4 },
      variacao_nota: "↑ 13%",
    });
  });
});
