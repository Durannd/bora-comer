// Triagem da Escuta e SLA de aprovação: a MESMA regra no servidor (lote de elogios) e no cliente (lib/agents
// reexporta daqui). Puro e testado em tests/triage-sla.test.ts.
import { giftPromiseIn } from "./giftPromise";
import { inventedPromises } from "./guards";

type TriageSignal = { source: string; kind: string; rating?: number; sentiment?: string; themes?: string[]; text: string };

/** Urgência na triagem da Escuta (menor = mais urgente). Elogios ficam por último. */
export function signalUrgency(s: TriageSignal): number {
  if ((typeof s.rating === "number" && s.rating <= 2) || s.source === "reclameaqui") return 0;
  if (s.themes?.includes("cobranca")) return 1;
  if (s.kind === "comment" && s.text.includes("?")) return 2;
  if (s.sentiment === "negativo") return 3;
  if (s.sentiment === "positivo") return 5;
  return 4;
}

/** Elogio = sentimento positivo e nada urgente (ex.: nota 5 com pergunta continua "precisa de você"). */
export function isPraise(s: TriageSignal): boolean {
  return signalUrgency(s) === 5;
}

const H = 3600000;

/**
 * Quando o sinal entrou na fila (derivado, não gravado): max(data, chegada ao app) para todos. Avaliação
 * antiga importada agora entra na fila agora (sem isso o SLA daria anos). F2a (L05): o exemplo (seed) segue
 * a mesma regra; antes ele usava a data da avaliação e mostrava "atrasada · 5 dias" num app "medindo desde"
 * dois dias atrás, enquanto uma avaliação real de 3 dias dizia "atrasada · 13 h".
 */
export function firstSeenAt(s: { date: number; _creationTime: number; collectedVia?: string }): number {
  return Math.max(s.date, s._creationTime);
}

/** Prazo para aprovar: negativa/cobrança/RA 24 h, neutra ou pergunta 48 h (elogio 72 h, mas elogio não conta como atrasado). */
export function slaHoursFor(s: TriageSignal): number {
  const u = signalUrgency(s);
  if (u <= 1 || u === 3) return 24;
  if (u === 5) return 72;
  return 48;
}

type SlaSignal = TriageSignal & {
  date: number;
  _creationTime: number;
  collectedVia?: string;
  replyStatus?: string;
  competitorId?: unknown;
  approvedAt?: number;
};

/**
 * "Precisa de você": do próprio negócio, não é elogio e ainda não tem resposta aprovada. Regra ÚNICA:
 * o contador do Painel/Escuta (lib/counters) e o SLA do servidor (slaStats) usam esta função.
 */
export function needsYouSignal(s: TriageSignal & { replyStatus?: string; repliedAt?: number; competitorId?: unknown }): boolean {
  return !s.competitorId && !isPraise(s) && s.replyStatus !== "aprovada" && !s.repliedAt;
}

/**
 * Pendente que "precisa de você" além do prazo. Devolve as horas de atraso, ou 0. Elogio nunca atrasa
 * (não entra no "precisa de você"), então as atrasadas são sempre um subconjunto das pendentes.
 */
export function overdueHours(s: SlaSignal, now: number): number {
  if (!needsYouSignal(s)) return 0;
  if (s.kind === "mention" || s.kind === "page") return 0;
  const late = (now - firstSeenAt(s)) / H - slaHoursFor(s);
  return late > 0 ? late : 0;
}

export function isOverdue(s: SlaSignal, now: number): boolean {
  return overdueHours(s, now) > 0;
}

/** "atrasada · 2 dias" / "atrasada · 5 h". */
export function overdueLabel(hours: number): string {
  if (hours >= 24) {
    const d = Math.floor(hours / 24);
    return `atrasada · ${d} ${d === 1 ? "dia" : "dias"}`;
  }
  return `atrasada · ${Math.max(1, Math.floor(hours))} h`;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

type Window = { count: number; medianHours: number | null; within24: number | null };

function windowStats(rows: SlaSignal[], from: number, to: number): Window {
  const hours = rows
    .filter((s) => s.approvedAt !== undefined && s.approvedAt >= from && s.approvedAt < to)
    .map((s) => Math.max(0, (s.approvedAt! - firstSeenAt(s)) / H));
  return {
    count: hours.length,
    medianHours: median(hours),
    within24: hours.length ? hours.filter((h) => h <= 24).length / hours.length : null,
  };
}

/**
 * "Tempo até aprovar" (não "até responder": o app aprova, a publicação ainda é manual). Só aprovações com
 * approvedAt contam; as antigas ficam de fora ("medindo desde").
 */
export function slaStats(signals: SlaSignal[], now: number, days = 30) {
  const own = signals.filter((s) => !s.competitorId);
  const span = days * 24 * H;
  const measured = own.filter((s) => s.approvedAt !== undefined);
  return {
    days,
    current: windowStats(own, now - span, now + 1),
    previous: windowStats(own, now - 2 * span, now - span),
    measuringSince: measured.length ? Math.min(...measured.map((s) => s.approvedAt!)) : null,
    /** Mesmo número do "precisa de você" do Painel. */
    pending: own.filter(needsYouSignal).length,
    /** Subconjunto de `pending` que passou do prazo. */
    overdue: own.filter((s) => isOverdue(s, now)).length,
  };
}

/** "3 h 40" / "45 min" / "2 d 4 h". */
export function formatHours(h: number | null): string {
  if (h === null) return "—";
  const totalMin = Math.round(h * 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hours = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (hours >= 48) return `${Math.floor(hours / 24)} d ${hours % 24} h`;
  return min ? `${hours} h ${String(min).padStart(2, "0")}` : `${hours} h`;
}

export const BATCH_MAX = 50;

type BatchSignal = TriageSignal & {
  _id: string;
  businessId: string;
  competitorId?: unknown;
  replyDraft?: string;
  replyStatus?: string;
};

/**
 * Decide, no servidor, o que entra no lote: só elogio do próprio negócio, com rascunho, ainda não aprovado,
 * sem promessa inventada e (se houver filtro) do canal escolhido. Id de outro negócio = "não encontrado".
 */
export function selectBatch<S extends BatchSignal>(
  rows: Array<{ id: string; signal: S | null }>,
  ctx: { businessId: string; profileText: string; source?: string },
): { approve: S[]; skipped: Array<{ id: string; reason: string }> } {
  const approve: S[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const seen = new Set<string>();
  for (const { id, signal } of rows) {
    if (seen.has(id)) continue;
    seen.add(id);
    const skip = (reason: string) => skipped.push({ id, reason });
    if (!signal || signal.businessId !== ctx.businessId) skip("não encontrado");
    else if (signal.competitorId) skip("concorrente");
    else if (ctx.source && signal.source !== ctx.source) skip("fora do filtro");
    else if (!isPraise(signal)) skip("não é elogio");
    else if (signal.replyStatus === "aprovada") skip("já aprovada");
    else if (!signal.replyDraft?.trim()) skip("sem rascunho");
    else {
      const promises = inventedPromises(signal.replyDraft, ctx.profileText);
      // A2: brinde ("a próxima é por nossa conta") fora das ofertas também fica de fora do lote.
      const gift = giftPromiseIn(signal.replyDraft, ctx.profileText);
      if (promises.length) skip(`promessa inventada: ${promises.join(", ")}`);
      else if (gift) skip(`promessa inventada: brinde (“${gift}”)`);
      else approve.push(signal);
    }
  }
  return { approve, skipped };
}
