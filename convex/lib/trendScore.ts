// Pontuação de tendências: score = S × (0,3·V + 0,3·R + 0,25·M + 0,15·L)
import { clamp01 } from "./text";

export type TrendScores = { velocity: number; relevance: number; mediaFit: number; shelfLife: number; safety: number };

export const SAFETY_THRESHOLD = 0.7;
const HOUR = 3600000;

export function trendScore(s: TrendScores): number {
  const safety = clamp01(s.safety);
  if (safety < SAFETY_THRESHOLD) return 0;
  const base = 0.3 * clamp01(s.velocity) + 0.3 * clamp01(s.relevance) + 0.25 * clamp01(s.mediaFit) + 0.15 * clamp01(s.shelfLife);
  return Math.round(safety * base * 100) / 100;
}

/** Vida útil restante normalizada: 1 = prazo confortável (≥ 5 dias), 0 = já passou. */
export function shelfLifeScore(deadline: number, now = Date.now()): number {
  const hoursLeft = (deadline - now) / HOUR;
  if (hoursLeft <= 0) return 0;
  if (hoursLeft >= 120) return 1;
  // Muito em cima da hora (< 6h) também é ruim: não dá tempo de produzir.
  if (hoursLeft < 6) return 0.2;
  return Math.round((0.35 + 0.65 * (hoursLeft / 120)) * 100) / 100;
}

/** Velocidade a partir do volume aproximado do Google Trends ("2000+", "50K+"). */
export function velocityFromTraffic(traffic: string | undefined): number {
  if (!traffic) return 0.3;
  const m = traffic.replace(/\./g, "").match(/(\d+)\s*(k|mil|m|mi)?/i);
  if (!m) return 0.3;
  let n = Number(m[1]);
  const unit = (m[2] || "").toLowerCase();
  if (unit === "k" || unit === "mil") n *= 1000;
  if (unit === "m" || unit === "mi") n *= 1000000;
  // log-scale: 100 → 0.2, 10k → 0.6, 1M → 1
  return Math.round(clamp01((Math.log10(Math.max(n, 1)) - 1) / 5) * 100) / 100;
}

/** Encaixe com a biblioteca: fração de termos-chave do brief cobertos por tags da mídia do dono. */
export function mediaFitScore(keywords: string[], mediaTags: string[][]): number {
  if (!keywords.length || !mediaTags.length) return 0;
  const tags = new Set(mediaTags.flat().map((t) => t.toLowerCase()));
  const hits = keywords.filter((k) => [...tags].some((t) => t.includes(k.toLowerCase()) || k.toLowerCase().includes(t)));
  return Math.round((hits.length / keywords.length) * 100) / 100;
}
