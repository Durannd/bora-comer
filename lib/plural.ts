// Pluralização em pt-BR para contagens na tela ("1 post", "2 posts", "nenhuma avaliação").
// Puro e sem imports: usado pela UI e pelo Convex (mensagens dos agentes).

/** Só a palavra: 1 → singular; 0, 2, 1,5… → plural. */
export function pluralWord(n: number, one: string, many: string): string {
  return Math.abs(n) === 1 ? one : many;
}

/** Número + palavra: plural(1, "post", "posts") → "1 post"; plural(3, "corte", "cortes") → "3 cortes". */
export function plural(n: number, one: string, many: string): string {
  const shown = Number.isInteger(n) ? String(n) : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return `${shown} ${pluralWord(n, one, many)}`;
}

/** Como `plural`, mas zero vira "nenhum/nenhuma …" (ex.: "nenhuma avaliação" em vez de "0 avaliações"). */
export function countOrNone(n: number, one: string, many: string, none: string): string {
  return n === 0 ? none : plural(n, one, many);
}
