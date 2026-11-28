// Uma definição só para cada número que aparece em mais de uma tela (Painel, Escuta, Plano, Tendências).
// Funções puras: o hook `useCounters` junta as queries e chama estas regras.
import { formatMinutes } from "@/convex/lib/plan";
import { isOverdue } from "../convex/lib/triage";
import { isPraise } from "@/lib/agents";

type CounterSignal = Parameters<typeof isPraise>[0] & { replyStatus?: string; replyDraft?: string; competitorId?: unknown };

/** Base dos números de avaliações: tudo o que está guardado (não há recorte por data). */
export const SIGNALS_BASIS = "todas as avaliações guardadas";
/** Base do trabalho poupado: soma desde o início, não é por semana. */
export const SAVED_BASIS = "no total, desde o início";

/**
 * "Precisa de você": o que não é elogio (nota baixa, Reclame Aqui, cobrança, pergunta, neutro ou negativo)
 * e ainda não tem resposta aprovada. É o mesmo número no Painel, na Escuta e no trabalho poupado.
 */
export function needsYou<T extends CounterSignal>(signals: T[]): T[] {
  return signals.filter((s) => !s.competitorId && !isPraise(s) && s.replyStatus !== "aprovada");
}

/** Elogios com resposta pronta esperando aprovação (vão no "Aprovar todos os elogios"). */
export function praiseToApprove<T extends CounterSignal>(signals: T[]): T[] {
  return signals.filter((s) => !s.competitorId && isPraise(s) && Boolean(s.replyDraft) && s.replyStatus !== "aprovada");
}

/** Pendentes que passaram do prazo (negativa/cobrança/RA 24 h, neutra/pergunta 48 h, elogio 72 h). */
export function overdue<T extends CounterSignal & { date: number; _creationTime: number; collectedVia?: string }>(signals: T[], now: number): T[] {
  return signals.filter((s) => isOverdue(s, now));
}

export function approvedReplies<T extends CounterSignal>(signals: T[]): T[] {
  return signals.filter((s) => !s.competitorId && s.replyStatus === "aprovada");
}

/** Tendências "para aproveitar agora" = status ativa. "Avaliadas" = todas que o Radar guardou. */
export function trendCounts(trends: Array<{ status: string }>) {
  return { active: trends.filter((t) => t.status === "ativa").length, evaluated: trends.length };
}

/** Trabalho poupado com o mesmo arredondamento em todas as telas (≈ de 10 em 10 min acima de 1 h). */
export function formatSaved(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  return `≈ ${formatMinutes(m >= 60 ? Math.round(m / 10) * 10 : m)}`;
}

/** Razão → texto de variação: 0,3 → "≈70% abaixo"; 1,4 → "≈40% acima". */
export function ratioToChange(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return "";
  const pct = Math.round(Math.abs(ratio - 1) * 100);
  if (pct === 0) return "na média";
  return `≈${pct}% ${ratio >= 1 ? "acima" : "abaixo"}`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
