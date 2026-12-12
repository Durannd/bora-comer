// Itens da base de conhecimento com data para acabar ("Horário especial em 24/12/2026…", "… (válido até
// 18/12/2026)"). A data mora no próprio texto (sem campo novo no banco): passou o dia, em Brasília, o item
// deixa de valer para a Nina, a página pública e a trava de promessas, sem ninguém precisar apagar.

const SPECIAL_RE = /^Hor[áa]rio especial em (\d{2})\/(\d{2})\/(\d{4})/i;
const UNTIL_RE = /v[áa]lid[oa] at[ée] (\d{2})\/(\d{2})\/(\d{4})/i;

/** Aviso de um dia só (feriado, fechar mais cedo): nunca é o horário de funcionamento da semana. */
export const isSpecialHours = (text: string): boolean => SPECIAL_RE.test(text.trim());

/** Último instante (Brasília) em que o item vale; null = sem data para acabar. */
export function expiresAt(text: string): number | null {
  const m = SPECIAL_RE.exec(text.trim()) ?? UNTIL_RE.exec(text);
  if (!m) return null;
  return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]) + 1, 3) - 1;
}

export const stillValid = (text: string, now = Date.now()): boolean => (expiresAt(text) ?? Infinity) >= now;
