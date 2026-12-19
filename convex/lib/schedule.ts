// Melhor horário de postagem: 18h (12h nos dias úteis, 11h no fim de semana como segunda opção), sem
// ultrapassar o prazo da tendência e sem empilhar posts no mesmo horário. Comida: quinta a domingo (pico
// pré-jantar/delivery); demais comércios: segunda a sábado.
import { fitsOpeningHours, preOpeningSlots, type OpeningHours } from "./openingHours";

const HOUR = 3600000;
const TZ_OFFSET = -3 * HOUR; // Brasília
const MIN_GAP = 20 * HOUR; // no máximo ~1 post por dia

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function weekdayLabel(ts: number): string {
  return WEEKDAYS[new Date(ts + TZ_OFFSET).getUTCDay()];
}

const DAY_WORDS: Array<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(?:-feira)?\b/, 1],
  [/\bterca(?:-feira)?\b/, 2],
  [/\bquarta(?:-feira)?\b/, 3],
  [/\bquinta(?:-feira)?\b/, 4],
  [/\bsexta(?:-feira)?\b/, 5],
  [/\bsabado\b/, 6],
];

/**
 * O pedido cita UM dia da semana ("combo pra sexta", "promo de sábado")? Devolve o dia (0 = domingo).
 * Faixa ("segunda a sexta"), mais de um dia ou "toda sexta": null (vale o horário de sempre). QA N-10.
 */
export function weekdayInText(text: string): number | null {
  const s = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
  if (/\b(?:toda|todas as|todo|todos os)\s+(?:as\s+)?(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)/.test(s)) return null;
  const hits = DAY_WORDS.filter(([re]) => re.test(s)).map(([, d]) => d);
  return hits.length === 1 ? hits[0] : null;
}

/** Início e fim (horário de Brasília) do próximo `weekday` a partir de `now` (hoje, se for o dia). */
export function nextWeekdayWindow(now: number, weekday: number): { start: number; end: number } {
  const local = new Date(now + TZ_OFFSET);
  const ahead = (weekday - local.getUTCDay() + 7) % 7;
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + ahead) - TZ_OFFSET;
  return { start, end: start + 24 * HOUR - 1 };
}

/**
 * `preferredHours`: horários que o Instagram REAL do negócio mostrou render mais (socialSnapshots.byHour,
 * via lib/instagram.preferredHours). Sem dado real, vale a regra padrão (de comida, se `food`).
 */
export function bestSlot(
  now: number,
  deadline?: number,
  occupied: number[] = [],
  preferredHours: number[] = [],
  food = true,
  openHours?: OpeningHours | null,
): number {
  const free = (slot: number) => occupied.every((o) => Math.abs(o - slot) >= MIN_GAP);
  const urgent = deadline !== undefined && deadline - now < 72 * HOUR;
  for (let d = 0; d < 14; d++) {
    const local = new Date(now + TZ_OFFSET + d * 24 * HOUR);
    const day = local.getUTCDay(); // 0=domingo
    const hours = preferredHours.length ? preferredHours : day === 0 || day === 6 ? [11, 18] : [18, 12];
    for (const hour of hours) {
      const slot = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, 0, 0) - TZ_OFFSET;
      const goodDay = (food ? [0, 4, 5, 6] : [1, 2, 3, 4, 5, 6]).includes(day) || urgent;
      if (slot > now + HOUR && goodDay && fitsOpeningHours(slot, openHours) && (deadline === undefined || slot <= deadline) && free(slot)) return slot;
    }
  }
  // Casa com horário cadastrado e nenhum horário padrão cabendo: 1 h antes da próxima abertura livre.
  if (openHours) {
    const open = preOpeningSlots(openHours, now, 13).find((x) => x.at > now + HOUR && (deadline === undefined || x.at <= deadline) && free(x.at));
    if (open) return open.at;
  }
  // M10: sem horário livre, ainda assim com a casa aberta (mesmo colando em outro post) antes de cair no relógio.
  if (openHours) {
    const open = preOpeningSlots(openHours, now, 13).find((x) => x.at > now + HOUR && (deadline === undefined || x.at <= deadline));
    if (open) return open.at;
  }
  // Prazo curto: posta assim que possível, 1h antes do prazo, nunca no passado.
  if (deadline !== undefined) return Math.max(now + HOUR, deadline - HOUR);
  // Sem prazo: o próximo horário de abertura (sem horário cadastrado, daqui a 24 h).
  return openHours ? (preOpeningSlots(openHours, now, 13).find((x) => x.at > now + HOUR)?.at ?? now + 24 * HOUR) : now + 24 * HOUR;
}

/**
 * O horário que o post já tem continua valendo? (F2a L16/L17): no futuro (10 min de folga), com a casa
 * aberta, antes do prazo e sem colar num post já agendado. Senão, quem chama recalcula.
 */
export function keepsSlot(
  at: number,
  opts: { now: number; hours?: OpeningHours | null; deadline?: number; occupied?: number[]; minGapMs?: number },
): boolean {
  if (at < opts.now + 10 * 60000) return false;
  if (opts.deadline !== undefined && at > opts.deadline) return false;
  if (!fitsOpeningHours(at, opts.hours)) return false;
  return (opts.occupied ?? []).every((o) => Math.abs(o - at) >= (opts.minGapMs ?? 0));
}

// ---------- P1: "quando publicar?" em linguagem natural (pt-BR, horário de Brasília) ----------
// Puro e determinístico (o "agora" vem de fora): o mesmo parser serve o Telegram/WhatsApp, o chat e o site.

const MINUTE = 60000;
const DAY = 24 * HOUR;
/** Antecedência mínima e horizonte máximo de um agendamento (iguais aos do reagendar_post). */
export const MIN_LEAD_MS = 5 * MINUTE;
export const MAX_AHEAD_MS = 60 * DAY;

export type WhenResult =
  | { kind: "agora" }
  | { kind: "sugerido" }
  /** `hasTime` falso: só o dia veio ("amanhã"); a hora é a `defaultHour` (a do horário sugerido). */
  | { kind: "at"; at: number; hasTime: boolean }
  | { kind: "invalido"; reason: "passado" | "longe"; at: number }
  /** `dateLike`: parece data/hora, mas o parser não fechou (vale tentar o modelo). */
  | { kind: "nao_entendi"; dateLike: boolean };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[!?.,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const WEEKDAY_RE: Array<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda(?:-feira| feira)?\b/, 1],
  [/\bterca(?:-feira| feira)?\b/, 2],
  [/\bquarta(?:-feira| feira)?\b/, 3],
  [/\bquinta(?:-feira| feira)?\b/, 4],
  [/\bsexta(?:-feira| feira)?\b/, 5],
  [/\bsabado\b/, 6],
];
const HOUR_WORDS: Record<string, number> = {
  uma: 1,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};
const NUM_WORDS: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, meia: 0.5 };

const NOW_RE =
  /^(?:(?:pode |entao )?(?:postar|publicar|posta|publica|manda|solta|sobe)?\s*(?:agora(?: mesmo)?|ja|ja ja|imediatamente|na hora|ja pode))$/;
const SUGGESTED_RE =
  /\b(quando (?:for|achar) melhor|tanto faz|sei la|voce (?:que )?(?:escolhe|decide|sabe)|(?:o|no) (?:horario )?sugerido|melhor horario|qualquer (?:hora|horario)|como a nina (?:sugeriu|quiser)|pode ser o (?:sugerido|da nina))\b/;
const DATE_LIKE_RE =
  /\d|\b(hoje|amanha|ontem|anteontem|depois|semana|mes|dia|noite|manha|tarde|madrugada|cedo|meio|meia|hora|horas|min|minutos|domingo|segunda|terca|quarta|quinta|sexta|sabado|feriado|fim de semana|logo|mais_tarde|almoco|jantar)\b/;

/** Campos de data no fuso de Brasília. */
function brt(ts: number) {
  const d = new Date(ts + TZ_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}
const fromBrt = (y: number, m: number, d: number, h: number, mi: number) => Date.UTC(y, m, d, h, mi, 0) - TZ_OFFSET;

/** Hora explícita no texto (null: nenhuma). O período ajusta "7 da noite" e "às 7". */
function parseTime(t: string): { h: number; mi: number } | null {
  if (/\bmeio[- ]dia\b/.test(t)) {
    const m = /\bmeio[- ]dia e (meia|\d{1,2})\b/.exec(t);
    return { h: 12, mi: m ? (m[1] === "meia" ? 30 : Number(m[1])) : 0 };
  }
  if (/\bmeia[- ]noite\b/.test(t)) return { h: 0, mi: 0 };
  const period = /\bnoite\b/.test(t) ? "noite" : /\btarde\b/.test(t) ? "tarde" : /\bmanha\b/.test(t) ? "manha" : null;
  // 18:30 · 18h30 · 18h · 18 horas · às 18 · 7 da noite
  const m =
    /\b(\d{1,2})\s*(?::|h)\s*(\d{2})\b/.exec(t) ??
    /\b(\d{1,2})\s*(?:h|hs|hrs?|horas?)\b/.exec(t) ??
    /\b(?:as|a|pras|para as|pelas|tipo)\s+(\d{1,2})(?:\s*e\s*(meia|\d{1,2}))?\b(?!\s*\/)/.exec(t) ??
    /\b(\d{1,2})(?:\s*e\s*(meia|\d{1,2}))?\s+(?:da|de) (?:noite|tarde|manha)\b/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const mi = m[2] === "meia" ? 30 : m[2] ? Number(m[2]) : 0;
  if (h > 23 || mi > 59) return null;
  if ((period === "noite" || period === "tarde") && h < 12) h += 12;
  else if (!period && h >= 1 && h <= 7 && !/:|\d\s*h/.test(m[0])) h += 12; // "às 7" = 19h (comércio)
  return { h, mi };
}

/** Hora padrão de um período sem número ("à noite" = 19h, "de manhã" = 9h, "à tarde" = 15h). */
function periodHour(t: string): number | null {
  if (/\bnoite\b/.test(t) || /\bjantar\b/.test(t)) return 19;
  if (/\btarde\b/.test(t)) return 15;
  if (/\bmanha\b/.test(t) || /\bcedo\b/.test(t)) return 9;
  if (/\balmoco\b/.test(t)) return 12;
  return null;
}

/**
 * "quando publicar?" em pt-BR → instante (ms). `now` fixo nos testes. `defaultHour`: a hora que vale quando
 * só o dia veio ("amanhã" → amanhã na hora do horário sugerido; sem ela, 18h, o pico do bestSlot).
 */
export function parseWhenPtBr(text: string, now: number, opts: { defaultHour?: number } = {}): WhenResult {
  // "mais tarde" não é "à tarde" (15h): fica vago (o modelo tenta).
  const t = norm(text)
    .replace(/\bmais tarde\b/g, "mais_tarde")
    // Hora por extenso: "às oito", "oito da noite" → dígitos.
    .replace(
      /\b(as|pelas|pras|a) (uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b/g,
      (_, p: string, n: string) => `${p} ${HOUR_WORDS[n]}`,
    )
    .replace(/\b(uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze) (da|de) (noite|tarde|manha)\b/g, (_, n: string, d: string, q: string) => `${HOUR_WORDS[n]} ${d} ${q}`)
    // "fim de semana" = o sábado que vem.
    .replace(/\b(?:no |neste |nesse |este |esse )?fim de semana\b/g, "sabado");
  if (!t) return { kind: "nao_entendi", dateLike: false };
  if (SUGGESTED_RE.test(t)) return { kind: "sugerido" };
  if (NOW_RE.test(t)) return { kind: "agora" };
  const check = (at: number, hasTime: boolean): WhenResult =>
    at < now + MIN_LEAD_MS
      ? { kind: "invalido", reason: "passado", at }
      : at > now + MAX_AHEAD_MS
        ? { kind: "invalido", reason: "longe", at }
        : { kind: "at", at, hasTime };

  // Relativo: "daqui a 2 horas", "em 30 min", "daqui a meia hora", "daqui 1h".
  const rel = /\b(?:daqui(?: a)?|em|dentro de)\s+(\d+|um|uma|dois|duas|tres|quatro|cinco|seis|meia)\s*(h|hs|horas?|min|minutos?)\b/.exec(t);
  if (rel) {
    const n = /^\d+$/.test(rel[1]) ? Number(rel[1]) : NUM_WORDS[rel[1]];
    const ms = rel[2].startsWith("m") ? n * MINUTE : n * HOUR;
    // Arredonda para o minuto cheio seguinte (a mensagem leva uns segundos).
    return check(Math.ceil((now + ms) / MINUTE) * MINUTE, true);
  }

  const today = brt(now);
  let day: { y: number; m: number; d: number } | null = null;
  let weekdaySoft = false; // dia da semana de hoje com a hora já passada: vai para a semana que vem
  if (/\banteontem\b/.test(t)) day = { ...today, d: today.d - 2 };
  else if (/\bontem\b/.test(t)) day = { ...today, d: today.d - 1 };
  else if (/\bdepois de amanha\b/.test(t)) day = { ...today, d: today.d + 2 };
  else if (/\bamanha\b/.test(t)) day = { ...today, d: today.d + 1 };
  else if (/\bhoje\b|\bhj\b/.test(t)) day = { ...today };
  else {
    const dm = /\b(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{2,4}))?\b/.exec(t);
    const dd = /\bdia\s+(\d{1,2})\b/.exec(t);
    const wd = WEEKDAY_RE.find(([re]) => re.test(t));
    if (dm) {
      const yy = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : today.y;
      const mo = Number(dm[2]) - 1;
      const dn = Number(dm[1]);
      if (mo < 0 || mo > 11 || dn < 1 || dn > 31) return { kind: "nao_entendi", dateLike: true };
      // Sem ano e já passou faz mais de um mês: é do ano que vem ("05/01" dito em dezembro).
      const y = !dm[3] && fromBrt(yy, mo, dn, 23, 59) < now - 30 * DAY ? yy + 1 : yy;
      day = { y, m: mo, d: dn };
    } else if (dd) {
      const dn = Number(dd[1]);
      if (dn < 1 || dn > 31) return { kind: "nao_entendi", dateLike: true };
      // "dia 3": deste mês se ainda não passou; senão, do mês que vem.
      day = dn >= today.d ? { y: today.y, m: today.m, d: dn } : { y: today.y, m: today.m + 1, d: dn };
    } else if (wd) {
      let diff = (wd[1] - today.wd + 7) % 7;
      if (/\b(que vem|proxim[ao])\b/.test(t) && diff === 0) diff = 7;
      weekdaySoft = diff === 0;
      day = { ...today, d: today.d + diff };
    }
  }

  const time = parseTime(t);
  const ph = time ? null : periodHour(t);
  if (!day && !time && ph === null) return { kind: "nao_entendi", dateLike: DATE_LIKE_RE.test(t) };
  const hasTime = Boolean(time) || ph !== null;
  const h = time?.h ?? ph ?? opts.defaultHour ?? 18;
  const mi = time?.mi ?? 0;
  if (!day) {
    // Só a hora ("18h", "à noite"): hoje, ou amanhã se já passou.
    const at = fromBrt(today.y, today.m, today.d, h, mi);
    return check(at < now + MIN_LEAD_MS ? at + DAY : at, true);
  }
  let at = fromBrt(day.y, day.m, day.d, h, mi);
  if (weekdaySoft && at < now + MIN_LEAD_MS) at += 7 * DAY;
  return check(at, hasTime);
}

/** Hora (0–23, Brasília) de um instante: o padrão do "amanhã" sem hora é a hora do horário sugerido. */
export const brtHour = (ts: number) => brt(ts).h;

const WD_SHORT = ["dom.", "seg.", "ter.", "qua.", "qui.", "sex.", "sáb."];
const p2 = (n: number) => String(n).padStart(2, "0");

/** "sex., 05/12, 19:00" (Brasília), sem depender do Intl do ambiente. */
export function formatWhenBr(ts: number): string {
  const b = brt(ts);
  return `${WD_SHORT[b.wd]}, ${p2(b.d)}/${p2(b.m + 1)}, ${p2(b.h)}:${p2(b.mi)}`;
}

/** "qui., 17h30" (botão do Telegram: dia da semana + hora). */
export function dayTimeBr(ts: number): string {
  const b = brt(ts);
  return `${WD_SHORT[b.wd]}, ${b.h}h${b.mi ? p2(b.mi) : ""}`;
}

/** Curto (botão do WhatsApp, até 20 caracteres): "sex 19h", "dom 18h30". */
export function shortWhenBr(ts: number): string {
  const b = brt(ts);
  return `${WD_SHORT[b.wd].replace(".", "")} ${b.h}h${b.mi ? p2(b.mi) : ""}`;
}

/** Motivo curto do horário sugerido, quando dá para dizer: público ativo, almoço ou pré-jantar. */
export function slotReason(ts: number, preferredHours: number[] = [], food = true): string | undefined {
  const h = brt(ts).h;
  if (preferredHours.includes(h)) return "seu público mais ativo";
  if (!food) return undefined;
  if (h >= 17 && h <= 20) return "pico antes do jantar";
  if (h >= 11 && h <= 13) return "hora do almoço";
  return undefined;
}

/** Por que pedir de novo (curto, com exemplo). */
export function whenRetryText(r: WhenResult): string {
  if (r.kind === "invalido" && r.reason === "passado") return "Esse horário já passou. Me diz outro, tipo *amanhã 19h* ou *sexta à noite*.";
  if (r.kind === "invalido") return "Consigo agendar só até 60 dias pra frente. Me diz uma data mais perto, tipo *sexta à noite*.";
  return "Não entendi o horário. Me diz algo como *amanhã 19h*, *sexta à noite* ou *03/12 às 18h*.";
}

export const ASK_WHEN_TEXT = "Quando? Ex.: *hoje 19h*, *amanhã às 12h*, *sexta à noite*.";

/** L02 · Desagendar: só post agendado (null = pode). Texto curto para o toast do site. */
export function unscheduleError(status: string): string | null {
  if (status === "agendado" || status === "aprovado") return null;
  if (status === "publicando") return "Esse post já está saindo agora.";
  if (status === "publicado") return "Esse post já foi publicado.";
  if (status === "aprovacao") return "Esse post já está esperando você.";
  return "Esse post já saiu da fila.";
}
