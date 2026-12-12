// Horário de funcionamento a partir do "fato" que o dono escreveu (Fatos da casa), para o horário sugerido
// de postagem nunca cair com a casa fechada (QA L03). Puro, fuso de Brasília. Texto que não dá para ler:
// null (sem filtro, vale a tabela do nicho como antes).
//
// Lê: "Abre de terça a domingo, 18h às 23h30; sábado e domingo também no almoço (11h30 a 15h)",
// "Seg a sex 11h-15h e 18h–23h", "Todos os dias das 10:00 às 22:00", "Fechado às segundas".

import { isSpecialHours } from "./validity";

/** Minutos desde 00h00, por dia da semana (0 = domingo). Fecha depois da meia-noite: close > 1440. */
export type OpeningHours = Record<number, Array<{ open: number; close: number }>>;

const MIN = 60000;
const HOUR = 60 * MIN;
const TZ_OFFSET = -3 * HOUR;

const DAY_WORDS: Array<[RegExp, number]> = [
  [/^dom/, 0],
  [/^seg/, 1],
  [/^ter/, 2],
  [/^qua/, 3],
  [/^qui/, 4],
  [/^sex/, 5],
  [/^sab/, 6],
];
const DAY_RE = /\b(domingos?|segundas?|tercas?|quartas?|quintas?|sextas?|sabados?|dom|seg|ter|qua|qui|sex|sab)(?:-feiras?)?\b\.?/g;
// "18h às 23h30", "11h30 a 15h", "11h-15h", "10:00 às 22:00" (texto já sem acento e minúsculo).
const RANGE_RE = /(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*h?\s*(?:as|a|ate|-|–|—)\s*(\d{1,2})\s*(?:h|:)?\s*(\d{2})?/g;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");

const dayOf = (word: string) => DAY_WORDS.find(([re]) => re.test(word))?.[1] ?? -1;

/** Dias citados na frase: intervalos ("terça a domingo", "seg-sex") e listas ("sábado e domingo"). */
function daysIn(clause: string): number[] | null {
  if (/todos os dias|todo dia|diariamente|de domingo a domingo/.test(clause)) return [0, 1, 2, 3, 4, 5, 6];
  const hits = [...clause.matchAll(DAY_RE)].map((m) => ({ day: dayOf(m[1]), start: m.index!, end: m.index! + m[0].length }));
  if (!hits.length) return null;
  const out = new Set<number>();
  for (let i = 0; i < hits.length; i++) {
    const next = hits[i + 1];
    const between = next ? clause.slice(hits[i].end, next.start) : "";
    if (next && /^\s*(a|ate|-|–|—)\s*$/.test(between)) {
      for (let d = hits[i].day; ; d = (d + 1) % 7) {
        out.add(d);
        if (d === next.day) break;
      }
      i++;
    } else out.add(hits[i].day);
  }
  return [...out].sort((a, b) => a - b);
}

function rangesIn(clause: string): Array<{ open: number; close: number }> {
  const out: Array<{ open: number; close: number }> = [];
  for (const m of clause.matchAll(RANGE_RE)) {
    const open = Number(m[1]) * 60 + Number(m[2] ?? 0);
    let close = Number(m[3]) * 60 + Number(m[4] ?? 0);
    if (Number(m[1]) > 24 || Number(m[3]) > 24) continue;
    if (close <= open) close += 24 * 60;
    out.push({ open, close });
  }
  return out;
}

/** Dias da semana citados num texto livre ("às segundas", "segunda a sexta"); null = nenhum. */
export const daysInText = (text: string): number[] | null => daysIn(norm(text));

/** Lê o horário de funcionamento de um texto livre; null quando não há horário legível. */
export function parseOpeningHours(text: string): OpeningHours | null {
  const clauses = norm(text)
    .split(/[;\n]|\.(?!\d)/)
    .map((c) => c.trim())
    .filter(Boolean);
  const hours: OpeningHours = {};
  let lastDays: number[] | null = null;
  let any = false;
  const closed = new Set<number>();
  for (const clause of clauses) {
    const days = daysIn(clause);
    if (/fechad|nao abre|nao abrimos|folga/.test(clause) && days && !rangesIn(clause).length) {
      days.forEach((d) => closed.add(d));
      continue;
    }
    const ranges = rangesIn(clause);
    if (!ranges.length) {
      if (days) lastDays = days;
      continue;
    }
    const target = days ?? lastDays ?? [0, 1, 2, 3, 4, 5, 6];
    lastDays = target;
    for (const d of target) for (const r of ranges) (hours[d] ??= []).push(r);
    any = true;
  }
  if (!any) return null;
  for (const d of closed) delete hours[d];
  for (const d of Object.keys(hours)) hours[Number(d)].sort((a, b) => a.open - b.open);
  return hours;
}

/** O primeiro fato da casa que é horário de funcionamento e dá para ler. */
export function openingHoursFromFacts(facts: string[]): OpeningHours | null {
  for (const f of facts) {
    // Aviso de um dia só ("Horário especial em 24/12/2026…") não é o horário da semana.
    if (isSpecialHours(f)) continue;
    if (!/\b(hor[aá]rio|abre|abrimos|aberto|funciona|funcionamos|fecha|fechamos)\b/i.test(f)) continue;
    const parsed = parseOpeningHours(f);
    if (parsed) return parsed;
  }
  return null;
}

/** Antecedência máxima do post em relação à abertura (o post vai antes do pico, não de madrugada). */
export const LEAD_BEFORE_OPEN_MIN = 180;
/** Não posta na última hora antes de fechar. */
export const TAIL_BEFORE_CLOSE_MIN = 60;

const localParts = (at: number) => {
  const d = new Date(at + TZ_OFFSET);
  return { weekday: d.getUTCDay(), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
};

/**
 * O horário serve? Cai num dia aberto, até 3 h antes de abrir ou com a casa aberta (até 1 h antes de
 * fechar). Segunda 10h30 com a casa fechada às segundas: não. Terça 10h30 se só abre às 18h: não.
 */
export function fitsOpeningHours(at: number, hours: OpeningHours | null | undefined): boolean {
  if (!hours) return true;
  const { weekday, minute } = localParts(at);
  return (hours[weekday] ?? []).some((p) => minute >= p.open - LEAD_BEFORE_OPEN_MIN && minute <= p.close - TAIL_BEFORE_CLOSE_MIN);
}

/** Reserva quando nenhuma janela do nicho serve: 1 h antes de cada abertura, nos dias abertos. */
export function preOpeningSlots(hours: OpeningHours, from: number, days: number): Array<{ at: number; reason: string }> {
  const local = new Date(from + TZ_OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET;
  const out: Array<{ at: number; reason: string }> = [];
  for (let d = 0; d <= days; d++) {
    const dayStart = midnight + d * 24 * HOUR;
    const weekday = new Date(dayStart + 12 * HOUR + TZ_OFFSET).getUTCDay();
    for (const p of hours[weekday] ?? []) out.push({ at: dayStart + Math.max(0, p.open - 60) * MIN, reason: "1 h antes de abrir" });
  }
  return out;
}
