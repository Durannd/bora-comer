// Métricas de reputação calculadas de forma determinística (o LLM interpreta, não calcula).

export type SignalLike = {
  _id?: string;
  source: string;
  rating?: number;
  sentiment?: "positivo" | "neutro" | "negativo";
  themes?: string[];
  date: number;
  competitorId?: string;
  replyStatus?: string;
};

export type ThemeStat = { theme: string; total: number; negative: number; positive: number; negativeShare: number };

export type ReputationStats = {
  total: number;
  averageRating: number | null;
  bySource: Array<{ source: string; total: number; averageRating: number | null }>;
  sentiment: { positivo: number; neutro: number; negativo: number };
  themes: ThemeStat[];
  responseRate: number;
  /** Base da taxa de resposta: avaliações COM NOTA (comentários sem nota não entram) e quantas foram respondidas. */
  rated: number;
  answered: number;
  score: number;
  trend30d: number | null;
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function avg(values: number[]): number | null {
  return values.length ? round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

export function computeStats(signals: SignalLike[], now = Date.now()): ReputationStats {
  const own = signals.filter((s) => !s.competitorId);
  const ratings = own.map((s) => s.rating).filter((r): r is number => typeof r === "number");
  const sources = [...new Set(own.map((s) => s.source))];
  const sentiment = { positivo: 0, neutro: 0, negativo: 0 };
  const themeMap = new Map<string, ThemeStat>();
  for (const s of own) {
    if (s.sentiment) sentiment[s.sentiment] += 1;
    for (const theme of s.themes ?? []) {
      const entry = themeMap.get(theme) ?? { theme, total: 0, negative: 0, positive: 0, negativeShare: 0 };
      entry.total += 1;
      if (s.sentiment === "negativo") entry.negative += 1;
      if (s.sentiment === "positivo") entry.positive += 1;
      themeMap.set(theme, entry);
    }
  }
  const themes = [...themeMap.values()]
    .map((t) => ({ ...t, negativeShare: t.total ? round(t.negative / t.total) : 0 }))
    .sort((a, b) => b.negative - a.negative || b.total - a.total);

  const reviews = own.filter((s) => typeof s.rating === "number");
  const answered = reviews.filter((s) => s.replyStatus === "aprovada").length;
  const averageRating = avg(ratings);
  const analyzed = sentiment.positivo + sentiment.neutro + sentiment.negativo;
  const positiveShare = analyzed ? sentiment.positivo / analyzed : 0.5;
  const responseRate = reviews.length ? round(answered / reviews.length) : 0;
  // Score 0–100: 60% nota média, 30% sentimento, 10% taxa de resposta.
  const score = Math.round(((averageRating ?? 3) / 5) * 60 + positiveShare * 30 + responseRate * 10);

  const DAY = 86400000;
  const recent = avg(own.filter((s) => s.date >= now - 30 * DAY && typeof s.rating === "number").map((s) => s.rating!));
  const previous = avg(
    own.filter((s) => s.date < now - 30 * DAY && s.date >= now - 90 * DAY && typeof s.rating === "number").map((s) => s.rating!),
  );

  return {
    total: own.length,
    averageRating,
    bySource: sources.map((source) => {
      const rs = own.filter((s) => s.source === source);
      return { source, total: rs.length, averageRating: avg(rs.map((s) => s.rating).filter((r): r is number => typeof r === "number")) };
    }),
    sentiment,
    themes,
    responseRate,
    rated: reviews.length,
    answered,
    score,
    trend30d: recent !== null && previous !== null ? round(recent - previous) : null,
  };
}
