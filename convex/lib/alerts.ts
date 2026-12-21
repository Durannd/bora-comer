// Alerta de avaliação negativa + coleta automática: regras puras (testadas em tests/alerts.test.ts).
// Tudo aqui existe para NÃO fazer tempestade de alerta: backfill, seed e avaliação antiga nunca alertam.

const HOUR = 3600000;

export type AlertSignal = {
  _creationTime: number;
  competitorId?: unknown;
  kind: string;
  source: string;
  rating?: number;
  sentiment?: string;
  date: number;
  collectedVia?: string;
  externalId?: string;
  alertEligible?: boolean;
};

export const DEMO_ALERT_PREFIX = "demo-alert-";

/** Avaliação própria, negativa, recente e elegível (indefinido = não elegível; seed só pelo botão de simular). */
export function isAlertWorthy(s: AlertSignal, now: number): boolean {
  if (s.competitorId) return false;
  if (s.kind !== "review") return false;
  const negative = (typeof s.rating === "number" && s.rating <= 2) || (s.sentiment === "negativo" && s.source === "reclameaqui");
  if (!negative) return false;
  if (s.collectedVia === "seed") {
    if (!(s.externalId ?? "").startsWith(DEMO_ALERT_PREFIX)) return false;
  } else if (s.alertEligible !== true) return false;
  return s.date >= now - 72 * HOUR && s._creationTime >= now - 2 * HOUR;
}

/** Hora em Brasília (UTC−3). */
export function brHour(ts: number): number {
  return new Date(ts - 3 * HOUR).getUTCHours();
}

export function inQuiet(ts: number, start: number, end: number): boolean {
  const h = brHour(ts);
  if (start === end) return false;
  return start > end ? h >= start || h < end : h >= start && h < end;
}

/** Próximo instante em que a hora de Brasília é `hour`:00 (estritamente depois de `ts`). */
export function nextBrHour(ts: number, hour: number): number {
  const local = new Date(ts - 3 * HOUR);
  const candidate = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour) + 3 * HOUR;
  return candidate > ts ? candidate : candidate + 24 * HOUR;
}

export const EMAIL_WINDOW_MS = 2 * HOUR;
export const EMAILS_PER_DAY = 6;

export type EmailDecision = { kind: "enviar" } | { kind: "agrupar"; at: number } | { kind: "adiar"; at: number } | { kind: "teto" };

/** No máximo 1 e-mail a cada 2 h (o resto vira resumo), nada no horário silencioso e teto de 6/dia. */
export function emailDecision(input: {
  lastEmailAt?: number | null;
  emailsToday: number;
  now: number;
  quiet: { start: number; end: number } | null;
  windowMs?: number;
}): EmailDecision {
  const quiet = input.quiet ?? { start: 0, end: 0 };
  const windowMs = input.windowMs ?? EMAIL_WINDOW_MS;
  if (input.emailsToday >= EMAILS_PER_DAY) return { kind: "teto" };
  if (inQuiet(input.now, quiet.start, quiet.end)) return { kind: "adiar", at: nextBrHour(input.now, quiet.end) };
  if (input.lastEmailAt != null && input.now - input.lastEmailAt < windowMs) {
    const at = input.lastEmailAt + windowMs;
    return inQuiet(at, quiet.start, quiet.end) ? { kind: "adiar", at: nextBrHour(at, quiet.end) } : { kind: "agrupar", at };
  }
  return { kind: "enviar" };
}

export type AutoSyncKey = "google_places" | "instagram" | "apify";
export type AutoSync = Record<AutoSyncKey, string>;
export const DEFAULT_AUTO_SYNC: AutoSync = { google_places: "6h", instagram: "6h", apify: "24h" };
export const AUTO_SYNC_OPTIONS = ["6h", "24h", "off"] as const;

const INTERVAL: Record<string, number> = { "6h": 6 * HOUR, "24h": 24 * HOUR };
// O cron roda a cada 6 h: uma folga evita pular um ciclo por segundos de atraso.
const SLACK = 30 * 60000;

/**
 * Fontes devidas: chave conectada que já coletou uma vez (status ok, ou erro na última tentativa: o próximo
 * ciclo tenta de novo), coleta automática ligada e última coleta antiga o bastante. "pendente" (chave colada
 * e nunca coletada) fica de fora: a primeira coleta é manual e é o backfill. Depois de 3 erros seguidos,
 * a fonte fica de fora até o dono reconectar.
 */
export function providersDue(
  autoSync: Partial<AutoSync> | null | undefined,
  integrations: Array<{ provider: string; status: string; lastSyncAt?: number }>,
  now: number,
  consecutiveErrors: Partial<Record<AutoSyncKey, number>> = {},
): AutoSyncKey[] {
  const settings = { ...DEFAULT_AUTO_SYNC, ...(autoSync ?? {}) };
  const out: AutoSyncKey[] = [];
  for (const key of ["google_places", "instagram", "apify"] as AutoSyncKey[]) {
    const interval = INTERVAL[settings[key]];
    if (!interval) continue;
    // Com a conta do Google ligada, é ela que coleta o Google.
    const row = (key === "google_places" && integrations.find((i) => i.provider === "google_business")) || integrations.find((i) => i.provider === key);
    if (!row || (row.status !== "ok" && row.status !== "erro")) continue;
    if ((consecutiveErrors[key] ?? 0) >= 3) continue;
    if (row.lastSyncAt && now - row.lastSyncAt < interval - SLACK) continue;
    out.push(key);
  }
  return out;
}

/** Erros seguidos por fonte (runs mais novos primeiro). */
export function consecutiveErrorsByKey(
  runs: Array<{ provider: string; status: string }>,
  keyOf: (provider: string) => AutoSyncKey | null,
): Partial<Record<AutoSyncKey, number>> {
  const out: Partial<Record<AutoSyncKey, number>> = {};
  const done = new Set<AutoSyncKey>();
  for (const r of runs) {
    const key = keyOf(r.provider);
    if (!key || done.has(key) || r.status === "rodando") continue;
    if (r.status === "erro") out[key] = (out[key] ?? 0) + 1;
    else done.add(key);
  }
  return out;
}

/** Linha do card "Urgente": "Nova avaliação 1★ no iFood". */
export function alertTitle(a: { rating?: number; source: string }, sourceLabel: string): string {
  return typeof a.rating === "number" ? `Nova avaliação ${a.rating}★ no ${sourceLabel}` : `Nova reclamação no ${sourceLabel}`;
}
