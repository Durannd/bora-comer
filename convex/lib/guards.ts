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

// Clichês que denunciam texto genérico de IA (voz de marca fraca).
const CLICHES = [
  "chave de ouro",
  "canal oficial",
  "venha conferir",
  "não perca",
  "imperdível",
  "experiência única",
  "momento especial",
  "sabor inigualável",
  "se joga",
  "aquele precinho",
];

export function clichesIn(text: string): string[] {
  const t = text.toLowerCase();
  return CLICHES.filter((c) => t.includes(c));
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Consistência prato × cardápio × mídia: cada prato do cardápio citado no texto precisa aparecer
 * em alguma mídia usada (tags/pratos/descrição). Retorna os pratos citados sem imagem que os mostre.
 */
export function dishesWithoutMedia(text: string, menu: string[], mediaTexts: string[]): string[] {
  const t = norm(text);
  const media = norm(mediaTexts.join(" "));
  return menu.filter((dish) => {
    const words = norm(dish)
      .split(/\s+/)
      .filter((w) => w.length > 3 && !["burger", "hamburguer", "duplo", "casa"].includes(w));
    const cited = words.length > 0 && words.some((w) => t.includes(w));
    const shown = words.some((w) => media.includes(w));
    return cited && !shown;
  });
}
