// Travas determinísticas sobre o texto gerado pela IA (não dependem do LLM obedecer o prompt).

// Termos de oferta/promessa comercial que só podem aparecer se o dono definiu a oferta.
const OFFER_PATTERNS: Array<[RegExp, string]> = [
  [/desconto/i, "desconto"],
  [/cupom/i, "cupom"],
  [/brinde/i, "brinde"],
  [/cortesia/i, "cortesia"],
  [/de gra[cç]a|gr[aá]tis|free/i, "grátis"],
  [/\bganh[ea]\b|\bganhar\b/i, "ganhe"],
  [/pre[cç]o de amigo|pre[cç]o especial|pre[cç]o promocional|super ?pre[cç]o/i, "preço especial"],
  [/promo[cç][aã]o|promo\b|oferta/i, "promoção"],
  [/\d+\s?%\s?(off|de desconto)?/i, "% off"],
  [/leve \d|compre \d|pague \d|combo por r\$|por apenas/i, "condição de preço"],
  [/sem taxa|frete gr|entrega gr|taxa zero/i, "sem taxa"],
  [/em at[eé] \d+ ?min|entrega r[aá]pida|chega rapidinho|mais r[aá]pido/i, "prazo de entrega"],
];

/** Lista de promessas no texto que NÃO aparecem no perfil/ofertas definidos pelo dono. */
export function inventedPromises(text: string, profileText: string): string[] {
  const found: string[] = [];
  for (const [re, label] of OFFER_PATTERNS) {
    if (re.test(text) && !re.test(profileText) && !found.includes(label)) found.push(label);
  }
  return found;
}

/** Regionalismo dosado: conta ocorrências de gírias para evitar caricatura ("piá" em toda frase). */
export function slangCount(text: string): number {
  return (text.match(/(?<!\p{L})(pi[aá]|bah|tch[eê]|uai|oxe|v[eé]i)(?!\p{L})/giu) ?? []).length;
}
