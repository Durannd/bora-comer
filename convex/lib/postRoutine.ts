// Rotina de posts da semana: dois, ou o que o plano der (negócio real com canal de conversa): decide, sem banco e sem IA, se agora
// é hora de preparar um post, de pedir uma foto ou de esperar. Quem executa é convex/scheduled.ts. Puro.

export const WEEKLY_POSTS = 2;
/** Com tantos posts esperando o dono, a rotina não empilha outro. */
export const MAX_WAITING = 2;
/** Terça e sexta (0 = domingo): espaçados e longe do ciclo de segunda. Com três: terça, quinta e sábado. */
const routineDays = (perWeek: number) => (perWeek >= 3 ? [2, 4, 6] : [2, 5]);
const DEFAULT_HOUR = 10;
const LAST_HOUR = 20;
/** Foto que já apareceu volta a servir depois de duas semanas. */
export const REST_MS = 14 * 86400000;
const RETRY_MS = 50 * 60000;
/** Criações tentadas por dia, contando as que falharam. */
const MAX_TRIES = 2;
const BRT = 3 * 3600000;

export type RoutineState = { week: string; made: number; lastDay?: string; tryAt?: number; photoAskedAt?: number; tries?: { day: string; n: number } };
export type RoutineMedia = { used: boolean; lastUsedAt: number };

const local = (now: number) => new Date(now - BRT);
export const routineDay = (now: number) => local(now).toISOString().slice(0, 10);
/** Segunda-feira da semana, no horário de Brasília ("2026-12-14"). */
export function routineWeek(now: number): string {
  const d = local(now);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export const weekStart = (now: number) => Date.parse(`${routineWeek(now)}T00:00:00-03:00`);

/** O post chega ao dono duas horas antes do melhor horário da página dele; sem dado, às 10h. */
export function deliveryHour(bestHour: number | undefined): number {
  return bestHour === undefined ? DEFAULT_HOUR : Math.min(18, Math.max(9, bestHour - 2));
}

export type RoutineStep = "criar" | "pedir_foto" | "esperar";

export function routineStep(input: {
  now: number;
  state?: RoutineState;
  /** Posts criados nesta semana (por qualquer caminho) e os que esperam o OK. */
  createdThisWeek: number;
  waiting: number;
  media: RoutineMedia[];
  bestHour?: number;
  /** O dono acabou de mandar uma foto: não espera o dia da rotina. */
  photoArrived?: boolean;
  /** Posts por semana do plano; sem plano, WEEKLY_POSTS. */
  perWeek?: number;
}): RoutineStep {
  const { now, media, perWeek = WEEKLY_POSTS } = input;
  const state = input.state?.week === routineWeek(now) ? input.state : undefined;
  const day = local(now);
  if (Math.max(input.createdThisWeek, state?.made ?? 0) >= perWeek || input.waiting >= MAX_WAITING) return "esperar";
  if (state?.lastDay === routineDay(now) || (state?.tryAt !== undefined && now - state.tryAt < RETRY_MS && !input.photoArrived)) return "esperar";
  if (state?.tries?.day === routineDay(now) && state.tries.n >= MAX_TRIES) return "esperar";
  if (input.photoArrived) return media.length ? "criar" : "esperar";
  const hour = day.getUTCHours();
  if (!routineDays(perWeek).includes(day.getUTCDay()) || hour < deliveryHour(input.bestHour) || hour > LAST_HOUR) return "esperar";
  if (media.some((m) => !m.used)) return "criar";
  // Nada de novo: pede uma foto (uma vez por semana); no outro dia da semana, usa uma que já descansou.
  const asked = input.state?.photoAskedAt;
  if (asked === undefined || now - asked >= 6.5 * 86400000) return "pedir_foto";
  if (routineDay(asked) === routineDay(now)) return "esperar";
  return media.some((m) => now - m.lastUsedAt >= REST_MS) ? "criar" : "esperar";
}

export const ASK_PHOTO_TEXT = "Me manda uma foto do que você tem de novo? Eu faço o post.";
