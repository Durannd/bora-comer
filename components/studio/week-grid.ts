// Grade da semana do calendário do Estúdio, sempre no fuso de Brasília (independe do fuso do aparelho).
// Função pura: sem React, testada em tests/studio-week-grid.test.ts.

const TZ = "America/Sao_Paulo";
const PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Dia no formato AAAA-MM-DD (data de Brasília). */
export type DayKey = string;

export function brtParts(ts: number): { key: DayKey; hour: number; minute: number } {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { key: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
}

function keyToUtc(key: DayKey): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(key: DayKey, n: number): DayKey {
  const date = keyToUtc(key);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** 0 = segunda … 6 = domingo. */
export function weekdayIndex(key: DayKey): number {
  return (keyToUtc(key).getUTCDay() + 6) % 7;
}

/** Segunda-feira da semana (de Brasília) que contém `ts`, deslocada `offset` semanas. */
export function weekStart(ts: number, offset = 0): DayKey {
  const { key } = brtParts(ts);
  return addDays(key, -weekdayIndex(key) + offset * 7);
}

export function weekDays(monday: DayKey): DayKey[] {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

type CalendarPost = { status: string; scheduledFor: number; publishedAt?: number };

/** Publicado aparece quando saiu; agendado, no horário marcado. */
export function postTime(p: CalendarPost): number {
  return p.status === "publicado" ? (p.publishedAt ?? p.scheduledFor) : p.scheduledFor;
}

export type WeekDay<T> = { key: DayKey; items: { post: T; time: number; label: string }[] };

/** Distribui os posts nos 7 dias da semana que começa em `monday`, em ordem de horário. */
export function bucketWeek<T extends CalendarPost>(posts: T[], monday: DayKey): WeekDay<T>[] {
  const days = weekDays(monday).map((key): WeekDay<T> => ({ key, items: [] }));
  const byKey = new Map(days.map((d) => [d.key, d]));
  for (const post of posts) {
    const time = postTime(post);
    const { key, hour, minute } = brtParts(time);
    byKey.get(key)?.items.push({ post, time, label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` });
  }
  for (const d of days) d.items.sort((a, b) => a.time - b.time);
  return days;
}
