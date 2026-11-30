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

// ---------- Fonte única da nota (Hoje, Avaliações, Mercado e Assistente) ----------

/** Nota oficial do canal (Google Places, iFood…) lida na última coleta (reputationSnapshots). */
export type OfficialReading = { source: string; rating: number; count: number; at: number };

export type SourceRating = ReputationStats["bySource"][number] & {
  /** A nota que se mostra: a oficial do canal quando há leitura; senão a média das avaliações guardadas. */
  rating: number | null;
  official: { rating: number; count: number; at: number } | null;
};

export type StatsWithRatings = Omit<ReputationStats, "bySource"> & {
  bySource: SourceRating[];
  /** Nota principal (iFood para comida, onde o pedido acontece; senão Google; senão a primeira com nota). */
  headline: { source: string; rating: number; official: boolean; count: number } | null;
};

/**
 * Junta a nota oficial de cada canal às estatísticas. A média das guardadas puxa para baixo (a coleta pega
 * mais reclamação do que elogio): por isso a tela mostrava 4,3 (Google) e o Assistente 3,7. Todas as telas
 * e o Assistente usam `rating`/`headline` daqui. Puro.
 */
export function withOfficialRatings(stats: ReputationStats, readings: OfficialReading[], food: boolean): StatsWithRatings {
  const latest = new Map<string, OfficialReading>();
  for (const r of readings) {
    const cur = latest.get(r.source);
    if (!cur || r.at > cur.at) latest.set(r.source, r);
  }
  const sources = [...new Set([...stats.bySource.map((b) => b.source), ...latest.keys()])];
  const bySource: SourceRating[] = sources.map((source) => {
    const base = stats.bySource.find((b) => b.source === source) ?? { source, total: 0, averageRating: null };
    const off = latest.get(source);
    return {
      ...base,
      rating: off ? round(off.rating, 1) : base.averageRating === null ? null : round(base.averageRating, 1),
      official: off ? { rating: off.rating, count: off.count, at: off.at } : null,
    };
  });
  const rated = bySource.filter((b) => b.rating !== null);
  const main = rated.find((b) => b.source === (food ? "ifood" : "google")) ?? rated.find((b) => b.official) ?? rated[0];
  return {
    ...stats,
    bySource,
    headline: main ? { source: main.source, rating: main.rating!, official: Boolean(main.official), count: main.official?.count ?? main.total } : null,
  };
}

/** Esta semana × a anterior (7 dias corridos): quantas avaliações e a média das notas, com a variação pronta. */
export function weekComparison(signals: SignalLike[], now = Date.now()) {
  const DAY = 86400000;
  const own = signals.filter((s) => !s.competitorId);
  const win = (from: number, to: number) => {
    const rows = own.filter((s) => s.date >= from && s.date < to);
    const ratings = rows.map((s) => s.rating).filter((r): r is number => typeof r === "number");
    return { avaliacoes: rows.length, nota: ratings.length ? round(ratings.reduce((a, b) => a + b, 0) / ratings.length, 1) : null };
  };
  const atual = win(now - 7 * DAY, now + 1);
  const anterior = win(now - 14 * DAY, now - 7 * DAY);
  return { esta_semana: atual, semana_anterior: anterior, variacao_nota: changeLabel(atual.nota, anterior.nota) };
}

/** Variação em % com seta, para gente: (4,4; 4,0) → "↑ 10%"; sem base, null. */
export function changeLabel(current: number | null, previous: number | null): string | null {
  if (current === null || previous === null || previous === 0) return null;
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  if (pct === 0) return "→ estável";
  return `${pct > 0 ? "↑" : "↓"} ${Math.abs(pct)}%`;
}
