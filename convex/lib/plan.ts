// Plano da semana "imersivo": regras puras de progresso, XP, sequência semanal e agrupamento.
// Sem imports de runtime — usado pelo Convex (Maya) e pela UI.
import { corta } from "./text";
import type { Capability } from "./permissions";

export type PlanKind = "operacional" | "conteudo" | "reputacao";
export type DelegateAgent = "lia" | "nina" | "davi" | "theo" | "radar" | "vera";
export type Bucket = "agora" | "semana" | "quando_der";

export type PlanStep = { text: string; done: boolean };

export type PlanActionLike = {
  kind: PlanKind;
  priority: number;
  dueLabel: string;
  status: "aberta" | "feita";
  createdAt: number;
  estMinutes?: number;
  steps?: PlanStep[];
  completedAt?: number;
};

export const DELEGATE_AGENTS: DelegateAgent[] = ["lia", "nina", "davi", "theo", "radar", "vera"];

export const BUCKET_LABEL: Record<Bucket, string> = {
  agora: "Agora",
  semana: "Esta semana",
  quando_der: "Quando der",
};

const DEFAULT_MINUTES: Record<PlanKind, number> = { operacional: 30, conteudo: 20, reputacao: 15 };

/** Minutos estimados (linhas antigas sem estimativa usam um padrão por tipo). */
export function actionMinutes(a: Pick<PlanActionLike, "kind" | "estMinutes">): number {
  const m = a.estMinutes;
  return typeof m === "number" && Number.isFinite(m) && m > 0 ? Math.round(m) : DEFAULT_MINUTES[a.kind];
}

export function clampMinutes(value: unknown, kind: PlanKind): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_MINUTES[kind];
  return Math.min(240, Math.max(5, n));
}

/** XP = prioridade × 10 + esforço (1 ponto a cada 5 min, teto de 24). */
export function actionXp(a: Pick<PlanActionLike, "kind" | "estMinutes" | "priority">): number {
  const priority = Math.min(5, Math.max(1, Math.round(a.priority || 1)));
  return priority * 10 + Math.min(24, Math.round(actionMinutes(a) / 5));
}

const BRT_OFFSET = 3 * 3600000; // Brasília (UTC−3, sem horário de verão)
const DAY = 86400000;
const WEEK = 7 * DAY;

/** Início (segunda 00:00 em Brasília, em ms UTC) da semana que contém `ts`. */
export function weekStart(ts: number): number {
  const local = ts - BRT_OFFSET;
  const dayStart = Math.floor(local / DAY) * DAY;
  const weekday = (new Date(dayStart).getUTCDay() + 6) % 7; // 0 = segunda
  return dayStart - weekday * DAY + BRT_OFFSET;
}

/** Ações que contam nesta semana: abertas + concluídas desde segunda (ações antigas saem da conta). */
export function currentWeekActions<T extends PlanActionLike>(actions: T[], now: number): T[] {
  const start = weekStart(now);
  return actions.filter((a) => a.status === "aberta" || (a.completedAt ?? a.createdAt) >= start);
}

/** Fração concluída de uma ação: feita = 1; aberta = passos feitos, no máximo 0,8. */
export function actionFraction(a: PlanActionLike): number {
  if (a.status === "feita") return 1;
  const steps = a.steps ?? [];
  if (!steps.length) return 0;
  return (steps.filter((s) => s.done).length / steps.length) * 0.8;
}

export type PlanProgress = {
  total: number;
  done: number;
  pct: number;
  xp: number;
  xpTotal: number;
  minutesLeft: number;
};

export function planProgress(actions: PlanActionLike[], now: number): PlanProgress {
  const week = currentWeekActions(actions, now);
  const done = week.filter((a) => a.status === "feita");
  return {
    total: week.length,
    done: done.length,
    // Mesma base do texto ao lado ("1 de 5 ações"): só ações concluídas, sem misturar passos.
    pct: week.length ? Math.round((done.length / week.length) * 100) : 0,
    xp: done.reduce((s, a) => s + actionXp(a), 0),
    xpTotal: week.reduce((s, a) => s + actionXp(a), 0),
    minutesLeft: week.filter((a) => a.status === "aberta").reduce((s, a) => s + actionMinutes(a), 0),
  };
}

/**
 * Sequência: semanas seguidas (segunda a domingo, Brasília) com pelo menos uma ação concluída.
 * A semana atual sem conclusão ainda não quebra a sequência (o dono tem até domingo).
 */
export function weeklyStreak(completedAt: Array<number | undefined | null>, now: number): number {
  const weeks = new Set<number>();
  for (const ts of completedAt) if (typeof ts === "number") weeks.add(weekStart(ts));
  let cursor = weekStart(now);
  if (!weeks.has(cursor)) cursor -= WEEK;
  let streak = 0;
  while (weeks.has(cursor)) {
    streak++;
    cursor -= WEEK;
  }
  return streak;
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Agora = hoje/prioridade máxima; Esta semana = prazo na semana ou prioridade ≥ 3; o resto, Quando der. */
export function bucketOf(a: Pick<PlanActionLike, "priority" | "dueLabel">): Bucket {
  const due = norm(a.dueLabel ?? "");
  if (a.priority >= 5 || /\b(hoje|agora|ja|urgente|imediato)\b/.test(due)) return "agora";
  if (a.priority >= 3 || /semana|sexta|segunda|terca|quarta|quinta|sabado|domingo|amanha|\bate\b|\d/.test(due)) return "semana";
  return "quando_der";
}

const BUCKET_RANK: Record<Bucket, number> = { agora: 0, semana: 1, quando_der: 2 };

/** Ordem do modo foco: abertas primeiro, por urgência, prioridade e, no empate, a mais rápida. */
export function sortForFocus<T extends PlanActionLike>(actions: T[]): T[] {
  return [...actions].sort(
    (a, b) =>
      Number(a.status === "feita") - Number(b.status === "feita") ||
      BUCKET_RANK[bucketOf(a)] - BUCKET_RANK[bucketOf(b)] ||
      b.priority - a.priority ||
      actionMinutes(a) - actionMinutes(b),
  );
}

export function groupByBucket<T extends PlanActionLike>(actions: T[]): Record<Bucket, T[]> {
  const out: Record<Bucket, T[]> = { agora: [], semana: [], quando_der: [] };
  for (const a of sortForFocus(actions)) out[bucketOf(a)].push(a);
  return out;
}

/**
 * M6: o que o papel precisa poder para "Fazer por mim" com este agente (além de acoes_gerir): o mesmo que
 * o pedido direto exigiria (Novo post, Escuta, rodar agentes).
 */
export function delegateCap(agent: DelegateAgent): Capability {
  return agent === "nina" ? "conteudo_criar" : agent === "lia" ? "avaliacoes_responder" : "agentes_rodar";
}

/** Quem pode fazer por você, quando a Maya não indicou. Operação é com o dono. */
export function defaultDelegate(kind: PlanKind): DelegateAgent | null {
  return kind === "conteudo" ? "nina" : kind === "reputacao" ? "lia" : null;
}

export function parseDelegate(value: unknown, kind: PlanKind): DelegateAgent | null {
  if (typeof value === "string" && (DELEGATE_AGENTS as string[]).includes(value)) return value as DelegateAgent;
  if (value === "nenhum" || value === "dono") return null;
  return defaultDelegate(kind);
}

/** Passos limpos (2–4); completa com passos genéricos do tipo quando o modelo devolve poucos. */
export function normalizeSteps(raw: unknown, kind: PlanKind): PlanStep[] {
  const list = Array.isArray(raw) ? raw : [];
  const steps = list
    .map((s) => (typeof s === "string" ? s : typeof s === "object" && s && "text" in s ? String((s as { text: unknown }).text) : ""))
    .map((s) => s.replace(/^\s*(\d+[.)]|[-•])\s*/, "").trim())
    .filter(Boolean)
    .map((s) => (s.length > 120 ? `${corta(s, 119)}…` : s))
    .slice(0, 4);
  for (const extra of FALLBACK_STEPS[kind]) {
    if (steps.length >= 2) break;
    if (!steps.includes(extra)) steps.push(extra);
  }
  return steps.map((text) => ({ text, done: false }));
}

export const FALLBACK_STEPS: Record<PlanKind, string[]> = {
  operacional: [
    "Leia as avaliações que motivaram a ação",
    "Combine a mudança com a equipe no próximo turno",
    "Confira no fim da semana se as reclamações caíram",
  ],
  conteudo: ["Peça à Nina o roteiro com a sua mídia", "Revise o texto e aprove em Posts", "Publique no horário sugerido"],
  reputacao: ["Abra a Escuta e leia os rascunhos da Lia", "Ajuste o tom se precisar e aprove", "Peça avaliação a 3 clientes satisfeitos"],
};

/** Garante que a frase de evidência cite o número real do insight (o modelo às vezes omite). */
export function ensureMetric(why: string, metric: string | undefined | null): string {
  const clean = why.trim();
  if (!metric) return clean;
  if (norm(clean).includes(norm(metric))) return clean;
  return clean ? `${clean} (${metric})` : metric;
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** "Por que" nunca vazio: usa o do modelo; senão a métrica do insight, a tendência ou um padrão do tipo. */
export function ensureWhy(
  why: string | undefined | null,
  kind: PlanKind,
  ctx: { metric?: string | null; insightTitle?: string | null; trendLabel?: string | null } = {},
): string {
  const clean = (why ?? "").trim();
  if (clean) return clean;
  if (ctx.insightTitle && ctx.metric) return `${ctx.insightTitle} (${ctx.metric})`;
  if (ctx.metric) return ctx.metric;
  if (ctx.insightTitle) return `Apontado no diagnóstico: ${ctx.insightTitle}`;
  if (ctx.trendLabel) return `Assunto em alta agora: ${ctx.trendLabel}`;
  return FALLBACK_WHY[kind];
}

export const FALLBACK_WHY: Record<PlanKind, string> = {
  operacional: "Corrige o que mais aparece nas reclamações recentes",
  conteudo: "Manter o perfil ativo com a sua mídia real traz cliente direto",
  reputacao: "Avaliação negativa sem resposta pesa para quem está decidindo",
};

const AGENT_NAME: Record<DelegateAgent, string> = { lia: "lia", nina: "nina", davi: "davi", theo: "theo", radar: "radar", vera: "vera" };
// Verbos do pedido ao agente ("Peça à Nina o roteiro", "Gere o rascunho"): o passo que o "Fazer por mim" cumpre.
const DELEGABLE_STEP = /\b(pe[çc]a|pedir|gere|gerar|rascunh|roteir|diagn[oó]stic|me[çc]a|medir|varr|pesquis)/i;

const plainStep = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * "Fazer por mim" entregou: marca o passo que o agente cumpriu — o que cita o agente, senão o primeiro
 * pedido ("Peça…", "Gere o roteiro…"), senão o primeiro passo aberto. Os outros passos ficam com o dono.
 */
export function markDelegatedStep(steps: PlanStep[], agent: DelegateAgent): PlanStep[] {
  const open = steps.map((s, i) => ({ s, i })).filter(({ s }) => !s.done);
  if (!open.length) return steps;
  const target =
    open.find(({ s }) => new RegExp(`\\b${AGENT_NAME[agent]}\\b`).test(plainStep(s.text))) ??
    open.find(({ s }) => DELEGABLE_STEP.test(s.text)) ??
    open[0];
  return steps.map((s, i) => (i === target.i ? { ...s, done: true } : s));
}
