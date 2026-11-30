// QA2 P-07: legenda que fala de um dia ("Domingou no Mercês", "Sábado pede aquele mimo") publicada em outro
// dia. Puro: a Nina, a aprovação, o reagendamento e o ajuste automático de horário usam; testes também.
// Na dúvida, não acusa: dia recorrente ("toda sexta", "aos sábados"), intervalo ("de terça a domingo"),
// anúncio ("neste sábado", "no próximo domingo", "amanhã") e texto que já cita o dia certo ficam de fora.

const TZ_OFFSET = -3 * 3600000; // Brasília
const NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

// Formas de cada dia (texto normalizado). Segunda, quarta e quinta só com "-feira" ("segunda vez", "quinta geração").
const DAY_FORMS: Array<[number, string]> = [
  [0, "domingou|domingo"],
  [1, "segunda[ -]feira|segundou"],
  [2, "terca[ -]feira|terca"],
  [3, "quarta[ -]feira"],
  [4, "quinta[ -]feira|quintou"],
  [5, "sexta[ -]feira|sextou|sexta"],
  [6, "sabadou|sabado"],
];
const ANY_DAY = DAY_FORMS.map(([, f]) => f).join("|");
const RANGE = new RegExp(`(?:de |da |do )?(?:${ANY_DAY})\\s*(?:a|à|ate|e|ou|,)\\s*(?:${ANY_DAY})`, "g");
// Antes do dia: recorrência, anúncio ou prazo.
const BEFORE = /(?:\btod[oa]s?|\baos?|\bas|\bate|\bproxim[oa]|\bneste|\bnesta|\bnesse|\bnessa|\beste|\besta|\besse|\bessa|\bdesde|\ba partir d[oe]|\bpartir de|\bno|\bna|\bpro|\bpra)\s+$/;
const AFTER = /^\s*(?:que vem|seguinte)/;
const ANNOUNCE = /\bamanha\b|\bsemana que vem\b|\bproxima semana\b/;

/** Dias da semana (0 = domingo) que a frase trata como "hoje". */
export function weekdaysCited(text: string): number[] {
  const out = new Set<number>();
  for (const sentence of norm(text).split(/(?<=[.!?…])\s+|\n+/)) {
    if (ANNOUNCE.test(sentence)) continue;
    const s = sentence.replace(RANGE, " ");
    for (const [day, forms] of DAY_FORMS)
      for (const m of s.matchAll(new RegExp(`(?<![a-z])(?:${forms})(?![a-z])`, "g"))) {
        if (BEFORE.test(s.slice(Math.max(0, m.index - 14), m.index))) continue;
        if (AFTER.test(s.slice(m.index + m[0].length))) continue;
        out.add(day);
      }
  }
  return [...out].sort();
}

export const weekdayOf = (ts: number) => new Date(ts + TZ_OFFSET).getUTCDay();
export const weekdayName = (day: number) => NAMES[day];

/**
 * O texto fala de outro dia que não o da publicação? Devolve os dias citados e o dia certo; null quando
 * bate (ou quando o texto também cita o dia certo, ou não cita dia nenhum).
 */
export function weekdayMismatch(text: string, at: number): { cited: number[]; actual: number } | null {
  const cited = weekdaysCited(text);
  const actual = weekdayOf(at);
  if (!cited.length || cited.includes(actual)) return null;
  return { cited, actual };
}

/** Aviso curto: "cita sábado, mas o post sai numa segunda". */
export function weekdayWarning(m: { cited: number[]; actual: number }): string {
  const art = m.actual === 0 || m.actual === 6 ? "num" : "numa";
  return `cita ${m.cited.map(weekdayName).join(" e ")}, mas o post sai ${art} ${weekdayName(m.actual)}`;
}

/** Início (00:00 de Brasília) do próximo dia `day` a partir de `now` (hoje conta). */
export function nextWeekdayStart(day: number, now: number): number {
  const local = new Date(now + TZ_OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET;
  const ahead = (day - local.getUTCDay() + 7) % 7;
  return midnight + ahead * 86400000;
}

/** "numa segunda (30/11, 18h)": o dia e a hora agendados, para o prompt da Nina. */
export function slotDayText(at: number): string {
  const d = new Date(at + TZ_OFFSET);
  const day = d.getUTCDay();
  const dm = `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  const hm = d.getUTCMinutes() ? `${d.getUTCHours()}h${String(d.getUTCMinutes()).padStart(2, "0")}` : `${d.getUTCHours()}h`;
  return `${day === 0 || day === 6 ? "num" : "numa"} ${weekdayName(day)} (${dm}, ${hm})`;
}
