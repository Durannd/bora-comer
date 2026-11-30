// Horário de funcionamento estruturado (cadastro do negócio, QA N05/N06) <-> o "fato" em texto que a
// Nina, os posts, o copiloto e a página pública já leem (openingHoursFromFacts). Gravar como fato mantém
// uma fonte só: o texto gerado aqui sempre volta igual pelo parseOpeningHours (teste de ida e volta).
import type { OpeningHours } from "./openingHours";

export const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] as const;
/** Ordem da semana como o dono lê: segunda primeiro. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const MAX_FACT = 240;

export type Range = { open: number; close: number };

/** "18:30" -> 1110. Inválido: null. */
export function hhmmToMinutes(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 1110 -> "18:30" (aceita fechamento depois da meia-noite). */
export function minutesToHHMM(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Fechamento antes ou igual à abertura = vira a noite (fecha no dia seguinte). */
export function normalizeRange(open: number, close: number): Range {
  return { open, close: close <= open ? close + 1440 : close };
}

function clock(minutes: number, isClose: boolean, open: number): string {
  if (isClose && minutes === 1440 && open === 0) return "24h";
  const m = minutes % 1440;
  const h = Math.floor(m / 60);
  const min = m % 60;
  return min ? `${h}h${String(min).padStart(2, "0")}` : `${h}h`;
}

const sameRanges = (a: Range[] = [], b: Range[] = []) =>
  a.length === b.length && a.every((r, i) => r.open === b[i].open && r.close === b[i].close);

function listDays(days: number[], joiner: "a" | "e"): string {
  const names = days.map((d) => DAY_NAMES[d]);
  if (names.length === 1) return names[0];
  if (joiner === "a") return `${names[0]} a ${names[names.length - 1]}`;
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

function build(hours: OpeningHours, compact: boolean): string | null {
  const open = WEEK_ORDER.filter((d) => (hours[d] ?? []).length > 0);
  if (!open.length) return null;
  const fmt = (r: Range) => (compact ? `${clock(r.open, false, r.open)}-${clock(r.close, true, r.open)}` : `${clock(r.open, false, r.open)} às ${clock(r.close, true, r.open)}`);
  const rangesText = (rs: Range[]) => rs.map(fmt).join(" e ");

  if (open.length === 7 && WEEK_ORDER.every((d) => sameRanges(hours[d], hours[1]))) {
    return `Horário de funcionamento: todos os dias, ${rangesText(hours[1])}`;
  }
  // Dias seguidos (na ordem segunda a domingo) com o mesmo horário viram um trecho só.
  const groups: number[][] = [];
  for (const d of WEEK_ORDER) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    const adjacent = prev !== undefined && WEEK_ORDER.indexOf(d as (typeof WEEK_ORDER)[number]) === WEEK_ORDER.indexOf(prev as (typeof WEEK_ORDER)[number]) + 1;
    if (last && adjacent && sameRanges(hours[d], hours[prev]) && (hours[d] ?? []).length > 0) last.push(d);
    else groups.push([d]);
  }
  const clauses = groups
    .filter((g) => (hours[g[0]] ?? []).length > 0)
    .map((g) => `${listDays(g, g.length > 2 ? "a" : "e")}, ${rangesText(hours[g[0]])}`);
  const closed = WEEK_ORDER.filter((d) => !(hours[d] ?? []).length);
  if (closed.length) clauses.push(`fechado ${listDays([...closed], "e")}`);
  return `Horário de funcionamento: ${clauses.join("; ")}`;
}

/** Texto do fato (até 240 caracteres, limite da base de conhecimento). Nenhum dia aberto: null. */
export function formatOpeningHours(hours: OpeningHours): string | null {
  const full = build(hours, false);
  if (!full || full.length <= MAX_FACT) return full;
  return build(hours, true)?.slice(0, MAX_FACT) ?? null;
}

type GoogleTime = { day?: number; hour?: number; minute?: number };
export type GooglePeriod = { open?: GoogleTime; close?: GoogleTime };

/**
 * `regularOpeningHours.periods` do Google Places (dia 0 = domingo, igual ao nosso) -> OpeningHours.
 * Um período só de abertura, sem fechamento, é "aberto 24 horas".
 */
export function openingHoursFromGoogle(periods: GooglePeriod[] | undefined): OpeningHours | null {
  if (!periods?.length) return null;
  if (periods.length === 1 && periods[0].open && !periods[0].close) {
    return Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, [{ open: 0, close: 1440 }]]));
  }
  const out: OpeningHours = {};
  for (const p of periods) {
    if (p.open?.day === undefined || !p.close) continue;
    const open = (p.open.hour ?? 0) * 60 + (p.open.minute ?? 0);
    const closeDay = p.close.day ?? p.open.day;
    let close = (p.close.hour ?? 0) * 60 + (p.close.minute ?? 0) + ((closeDay - p.open.day + 7) % 7) * 1440;
    if (close <= open) close += 1440;
    (out[p.open.day] ??= []).push({ open, close });
  }
  for (const d of Object.keys(out)) out[Number(d)].sort((a, b) => a.open - b.open);
  return Object.keys(out).length ? out : null;
}

// ---------- Formulário da tela (dias e turnos em "HH:MM") ----------

export type DayForm = { open: boolean; ranges: Array<{ start: string; end: string }> };
export type HoursForm = Record<number, DayForm>;

export const emptyHours = (): HoursForm =>
  Object.fromEntries(WEEK_ORDER.map((d) => [d, { open: false, ranges: [{ start: "11:00", end: "22:00" }] }]));

/** Horário vindo do Google (minutos por dia) para o formulário da tela. */
export function hoursFormFrom(rows: Array<{ day: number; open: number; close: number }>): HoursForm {
  const form = emptyHours();
  const byDay = new Map<number, Array<{ start: string; end: string }>>();
  for (const r of rows) {
    const list = byDay.get(r.day) ?? [];
    if (list.length < 2) list.push({ start: minutesToHHMM(r.open), end: minutesToHHMM(r.close) });
    byDay.set(r.day, list);
  }
  for (const [day, ranges] of byDay) form[day] = { open: true, ranges };
  return form;
}

/** Formulário para o servidor: só dias abertos com horas válidas. Fechar antes de abrir = vira a noite. */
export function hoursPayload(form: HoursForm): Array<{ day: number; open: number; close: number }> {
  const out: Array<{ day: number; open: number; close: number }> = [];
  for (const d of WEEK_ORDER) {
    const day = form[d];
    if (!day?.open) continue;
    for (const r of day.ranges) {
      const open = hhmmToMinutes(r.start);
      const close = hhmmToMinutes(r.end);
      // Abre e fecha na mesma hora (ex.: 00:00 até 00:00) = 24 horas: o servidor vira a noite (normalizeRange).
      if (open === null || close === null) continue;
      out.push({ day: d, open, close });
    }
  }
  return out;
}
