// Travas determinísticas sobre o texto gerado pela IA (não dependem do LLM obedecer o prompt).

// Termos de oferta/promessa comercial que só podem aparecer se o dono definiu a oferta.
import { corta } from "./text";

const OFFER_PATTERNS: Array<[RegExp, string]> = [
  [/desconto/i, "desconto"],
  [/cupom/i, "cupom"],
  [/brinde/i, "brinde"],
  [/cortesia/i, "cortesia"],
  [/de gra[cç]a|gr[aá]tis|free/i, "grátis"],
  [/vales?[ -]?presente|gift ?card|cart[aã]o[ -]?presente|\bvoucher/i, "vale-presente"],
  [/cart[aã]o (de )?fidelidade|programa de fidelidade|clube de (vantagens|assinatura)|cashback/i, "fidelidade"],
  [/\bsorteio|\bsorteamos|\bsortear/i, "sorteio"],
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

// Palavras genéricas demais para provar que a mídia mostra o item (comida e varejo/serviços).
const GENERIC_ITEM_WORDS = new Set(["burger", "duplo", "casa", "combo", "kit", "pacote", "servico", "produto", "loja"]);

// T10: sinônimos simples (a foto diz "hambúrguer", o cardápio "burger"; "fritas" é a batata frita).
const SYNONYMS: Record<string, string> = {
  hamburguer: "burger",
  hamburger: "burger",
  burguer: "burger",
  cheeseburger: "burger",
  sanduiche: "burger",
  lanche: "burger",
  shake: "milkshake",
  refri: "refrigerante",
  fritas: "frita",
};

/** Singular simples do português ("pães" → "pao", "batatas" → "batata", "hambúrgueres" → "hamburguer"). */
function stem(w: string): string {
  if (w.length >= 4 && /(?:oes|aes)$/.test(w)) return `${w.slice(0, -3)}ao`;
  if (w.length > 5 && /(?:res|zes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

const tokens = (s: string) =>
  norm(s)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => SYNONYMS[w] ?? SYNONYMS[stem(w)] ?? stem(w));

// Item que é ingrediente/parte de um prato (pão do burger, molho, queijo): aparece na foto do prato.
const COMPONENT_WORDS = new Set(["pao", "brioche", "molho", "maionese", "queijo", "cheddar", "catupiry", "bacon", "cebola", "picle", "gergelim", "farofa", "calda", "cobertura"]);
// Pratos que mostram os ingredientes de cima na foto.
const HOST_WORDS = new Set(["burger", "smash", "hotdog", "cachorro", "pizza", "batata", "frita", "milkshake", "prato", "porcao"]);
// "pão de queijo", "pão de alho", "pão de mel" são pratos próprios; "pão de batata" é o pão do burger.
const BUN_COMPLEMENTS = new Set(["batata", "forma", "hamburguer", "burger", "brioche", "leite"]);
const CONTAINMENT = new Set(["no", "na", "nos", "nas", "num", "numa", "com", "em", "e"]);

/** O item é só parte do prato que a foto mostra ("Smash no pão brioche da casa" com a foto do smash). */
function isComponentOfShownDish(itemWords: string[], textTokens: string[], mediaTokens: Set<string>): boolean {
  // O item É o ingrediente ("Pão brioche", "Molho especial"), não um prato que leva um ("Batata com cheddar").
  if (!COMPONENT_WORDS.has(itemWords[0] ?? "")) return false;
  if (![...mediaTokens].some((w) => HOST_WORDS.has(w))) return false;
  // Citado como parte ("no pão brioche", "com cheddar") ou num texto que fala do prato da foto.
  const asPart = textTokens.some((w, k) => COMPONENT_WORDS.has(w) && itemWords.includes(w) && CONTAINMENT.has(textTokens[k - 1] ?? ""));
  const talksOfHost = textTokens.some((w) => HOST_WORDS.has(w) && mediaTokens.has(w));
  return asPart || talksOfHost;
}

/**
 * Consistência destaque × mídia: cada produto/serviço em destaque (ou prato do cardápio, no nicho de comida)
 * citado no texto precisa aparecer em alguma mídia usada (tags/itens/descrição). Retorna os citados sem imagem.
 * Compara por palavra (sem acento, singular, sinônimos simples); ingrediente de um prato que a foto mostra
 * ("pão brioche" do smash) não pede foto própria.
 */
export function dishesWithoutMedia(text: string, menu: string[], mediaTexts: string[]): string[] {
  const textTokens = tokens(text);
  const textSet = new Set(textTokens);
  const mediaTokens = new Set(tokens(mediaTexts.join(" ")));
  const textLine = ` ${textTokens.join(" ")} `;
  const mediaLine = ` ${tokens(mediaTexts.join(" ")).join(" ")} `;
  return menu.filter((dish) => {
    const all = tokens(dish);
    // "Pão de queijo", "pão de alho": o nome inteiro é o prato (a foto do burger com queijo não mostra).
    const i = all.indexOf("pao");
    if (i >= 0 && all[i + 1] === "de" && !BUN_COMPLEMENTS.has(all[i + 2] ?? "")) {
      const phrase = ` ${all.slice(i, i + 3).join(" ")} `;
      return textLine.includes(phrase) && !mediaLine.includes(phrase);
    }
    const words = all.filter((w) => w.length > 3 && !GENERIC_ITEM_WORDS.has(w));
    const cited = words.length > 0 && words.some((w) => textSet.has(w));
    if (!cited || words.some((w) => mediaTokens.has(w))) return false;
    return !isComponentOfShownDish(all, textTokens, mediaTokens);
  });
}

// ---------------------------------------------------------------------------------------------
// Trava anti-promessa, anti-acusação e anti-número-inventado no texto do Davi, da Maya e do copiloto.
// Puro (sem runtime do Convex): roda nos agentes e nos testes. A trava não descarta itens inteiros:
// abranda, troca pelo equivalente determinístico ou tira só a frase problemática.
// ---------------------------------------------------------------------------------------------

export type GuardFix = "abrandado" | "trocado" | "removido" | "convertido";
export type GuardInfo = { flags: string[]; fix: GuardFix };

const FIX_RANK: Record<GuardFix, number> = { abrandado: 0, removido: 1, trocado: 2, convertido: 3 };

/** Junta duas marcas de trava (a correção mais forte vence; flags sem repetição). */
export function mergeGuard(a: GuardInfo | undefined, b: GuardInfo | undefined): GuardInfo | undefined {
  if (!a) return b;
  if (!b) return a;
  return { flags: [...new Set([...a.flags, ...b.flags])], fix: FIX_RANK[b.fix] > FIX_RANK[a.fix] ? b.fix : a.fix };
}

const normText = (s: string) => norm(s).replace(/\s+/g, " ").trim();

// Tom acusatório: regex sobre o texto ORIGINAL (tolerante a acento), para não quebrar os offsets.
type ToneRule = { re: RegExp; to: (m: string, ...groups: string[]) => string };

const VERB_NOUN: Record<string, string> = {
  atrasa: "atraso",
  erra: "erro no pedido",
  responde: "falta de resposta",
  atende: "demora no atendimento",
};

const AREA_LABEL = (area: string): string => {
  const a = norm(area);
  if (a.startsWith("cozinha")) return "na cozinha";
  if (a.startsWith("entregador")) return "na entrega";
  if (a.startsWith("producao") || a.startsWith("operacao")) return "na operação";
  if (a.startsWith("vendedor") || a.startsWith("atendente")) return "no atendimento";
  if (a.startsWith("loja")) return "na loja";
  return "na equipe"; // equipe, funcionário(s)
};

const TONE_RULES: ToneRule[] = [
  { re: /atendimento\s+(inexistente|zero|nulo|ausente)/giu, to: () => "clientes sentiram falta de atenção no atendimento" },
  {
    re: /(?<!\p{L})(p[eé]ssim[oa]s?|horr[ií]ve(?:l|is)|terr[ií]ve(?:l|is)|lixo)(?!\p{L})/giu,
    to: () => "abaixo do esperado pelos clientes",
  },
  { re: /descaso|falta\s+de\s+respeito|desrespeito/giu, to: () => "clientes se sentiram pouco ouvidos" },
  { re: /(?<!\p{L})(incompet[eê]n\p{L}*|despreparad\p{L}*)/giu, to: () => "precisa de ajuste no processo" },
  {
    re: /(?<!\p{L})(sempre|nunca)\s+(atrasa|erra|responde|atende)(?!\p{L})/giu,
    to: (_m, _when, verb) => `várias avaliações citam ${VERB_NOUN[verb.toLowerCase()] ?? verb}`,
  },
  {
    re: /culpa\s+d[ao]s?\s+(cozinha|entregador\p{L}*|equipe|funcion[aá]ri\p{L}*|produ[cç][aã]o|opera[cç][aã]o|vendedor\p{L}*|atendente\p{L}*|loja)/giu,
    to: (_m, area) => `ponto a ajustar ${AREA_LABEL(area)}`,
  },
  { re: /(?<!\p{L})(vergonh\p{L}*|absurd\p{L}*|inaceit[aá]ve(?:l|is))(?!\p{L})/giu, to: () => "" },
];

/** Termos de tom acusatório presentes no texto (minúsculos, sem repetição). */
export function accusatoryTerms(text: string): string[] {
  const out: string[] = [];
  for (const { re } of TONE_RULES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags))) {
      const term = m[0].toLowerCase().replace(/\s+/g, " ");
      if (!out.includes(term)) out.push(term);
    }
  }
  return out;
}

const tidy = (s: string) =>
  s
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,;:])\s*([.!?])/g, "$2")
    .replace(/^[\s,;:]+/, "")
    .trim();

/** Abranda o tom pelo dicionário. Idempotente: o texto de troca não casa com nenhuma regra. */
export function softenTone(text: string): { text: string; changed: string[] } {
  const changed = accusatoryTerms(text);
  if (!changed.length) return { text, changed };
  let out = text;
  for (const { re, to } of TONE_RULES) out = out.replace(new RegExp(re.source, re.flags), (m, ...rest) => to(m, ...(rest as string[])));
  out = tidy(out);
  if (out && /^\p{Ll}/u.test(out) && /^\p{Lu}/u.test(text.trim())) out = out[0].toUpperCase() + out.slice(1);
  return { text: out, changed };
}

// Números: "66%", "6 de 14".
const NUMBER_RE = /(?<![\d.,])\d+(?:[.,]\d+)?\s?%|(?<![\d.,])\d+\s+de\s+\d+/g;
const normNumber = (s: string) => s.replace(/\s+/g, " ").replace(",", ".").replace(" %", "%").trim();

/** Todos os números ("X%" e "X de Y") que aparecem nos textos dados. */
export function numbersIn(...texts: Array<string | undefined | null>): Set<string> {
  const out = new Set<string>();
  for (const t of texts) for (const m of (t ?? "").matchAll(NUMBER_RE)) out.add(normNumber(m[0]));
  return out;
}

/** Números do texto que não estão no conjunto permitido (o que o próprio código calculou). */
export function unsupportedNumbers(text: string, allowed: Set<string>): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    const n = normNumber(m[0]);
    if (!allowed.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Conjunto permitido a partir das métricas do Davi (mesmas strings que vão no prompt). */
export function allowedNumbers(
  stats: {
    total: number;
    averageRating: number | null;
    score: number;
    responseRate: number;
    themes: Array<{ total: number; negative: number; positive: number; negativeShare: number }>;
    sentiment?: { positivo: number; neutro: number; negativo: number };
  },
  extraTexts: Array<string | undefined | null> = [],
): Set<string> {
  const out = numbersIn(...extraTexts);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  for (const t of stats.themes) {
    out.add(`${t.negative} de ${t.total}`);
    out.add(`${t.positive} de ${t.total}`);
    out.add(pct(t.negativeShare));
    if (t.total) out.add(pct(t.positive / t.total));
  }
  out.add(pct(stats.responseRate));
  out.add(`${stats.score}%`);
  if (stats.sentiment) {
    const s = stats.sentiment;
    const n = s.positivo + s.neutro + s.negativo;
    if (n) for (const k of [s.positivo, s.neutro, s.negativo]) out.add(pct(k / n));
    for (const k of [s.positivo, s.neutro, s.negativo]) out.add(`${k} de ${n}`);
  }
  return out;
}

// Concorrente: a frase cita o nome (ou o começo distintivo dele) ou a palavra "concorrente(s)".
const NAME_STOP = new Set(["do", "da", "de", "dos", "das", "e", "co", "the", "ltda", "me"]);

function competitorPatterns(names: string[]): RegExp[] {
  return names
    .map((n) =>
      normText(n)
        .replace(/[^a-z0-9 ]/g, " ")
        .split(/\s+/)
        .filter((w) => w && !NAME_STOP.has(w)),
    )
    .filter((tokens) => tokens.length > 0)
    .map((tokens) => {
      const head = tokens.slice(0, 2);
      return new RegExp(`(?<![a-z0-9])${head.join("(?:\\s+\\w+)?\\s+")}(?![a-z0-9])`);
    });
}

/** A frase descreve um concorrente? Pronomes ("eles", "lá") não contam. */
export function isCompetitorSentence(sentence: string, competitorNames: string[]): boolean {
  const s = normText(sentence)
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ");
  if (/(?<![a-z])concorrent(e|es)(?![a-z])/.test(s)) return true;
  return competitorPatterns(competitorNames).some((re) => re.test(s));
}

/** Ação de decisão do dono ("Decidir se vale fazer um combo"): falar da oferta aqui não é prometer. */
export function isOfferDecision(text: string): boolean {
  return /\b(decid|avali|pens|consider|test)\w*\b.{0,40}(oferta|desconto|promo|combo|cupom|brinde)/i.test(normText(text));
}

/** Rótulos de oferta comercial (viram "Decidir se vale oferecer…"); os demais (prazo, "ganhe") só saem do texto. */
export const OFFER_LABELS = new Set([
  "desconto",
  "cupom",
  "brinde",
  "cortesia",
  "grátis",
  "preço especial",
  "promoção",
  "% off",
  "condição de preço",
  "sem taxa",
  "vale-presente",
  "fidelidade",
  "sorteio",
]);
/** Rótulos genéricos que, numa frase sobre a oferta JÁ cadastrada, só descrevem essa oferta. */
const GENERIC_OFFER_LABELS = new Set(["promoção", "condição de preço", "preço especial"]);

const OFFER_STOP = new Set([...NAME_STOP, "com", "por", "para", "pelo", "pela", "so", "o", "a", "os", "as", "no", "na", "em", "um", "uma"]);
const bigrams = (text: string) => {
  const tokens = normText(text)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !OFFER_STOP.has(w));
  return new Set(tokens.slice(1).map((w, i) => `${tokens[i]} ${w}`));
};

/** A frase fala de uma oferta que o dono já cadastrou (mesmo "R$ 39" ou mesmo par de palavras)? */
export function isRegisteredOfferSentence(sentence: string, profileText: string): boolean {
  const prices = (t: string) => new Set([...t.matchAll(/r\$\s?(\d+(?:[.,]\d+)?)/gi)].map((m) => m[1].replace(",", ".")));
  const own = prices(profileText);
  if ([...prices(sentence)].some((p) => own.has(p))) return true;
  const profile = bigrams(profileText);
  return [...bigrams(sentence)].some((b) => profile.has(b));
}

/**
 * Promessas no texto, frase a frase, com os falsos positivos neutralizados:
 * - "% off" só quando a porcentagem é de desconto ("10% off"), não métrica ("43% das menções");
 * - "ganha/ganhar" descritivo ("ganhar nota no Google") não é "ganhe um brinde";
 * - "mais rápido" só conta perto de entrega/pedido ("responder mais rápido" não promete prazo);
 * - frase sobre a oferta já cadastrada não acusa "promoção"/"condição de preço" (desconto, cupom etc. seguem valendo).
 */
export function promisesIn(text: string, profileText: string): string[] {
  const found: string[] = [];
  for (const sentence of splitSentences(text)) {
    const neutral = sentence
      .replace(/(\d+(?:[.,]\d+)?)\s?%(?!\s?(?:off|de desconto|desconto))/gi, "$1 por cento")
      .replace(/(?<!\p{L})ganh(a|ar|ou|ando|am|amos)(?!\p{L})/giu, "obter")
      .replace(/mais\s+r[aá]pid[oa]s?/giu, (m, offset: number, whole: string) =>
        /entreg|cheg|pedid|delivery|motoboy/.test(normText(whole.slice(Math.max(0, offset - 30), offset + m.length + 30)))
          ? m
          : "mais ágil",
      );
    let labels = inventedPromises(neutral, profileText);
    if (labels.length && isRegisteredOfferSentence(sentence, profileText)) labels = labels.filter((l) => !GENERIC_OFFER_LABELS.has(l));
    for (const l of labels) if (!found.includes(l)) found.push(l);
  }
  return found;
}

const splitSentences = (text: string) =>
  text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

// ---------- Insights do Davi ----------

export type GuardableInsight = {
  kind: "gap" | "forca" | "oportunidade" | "ameaca";
  title: string;
  detail: string;
  metric?: string;
};

export type InsightGuardCtx<T extends GuardableInsight> = {
  profileText: string;
  competitorNames: string[];
  allowed: Set<string>;
  deterministic: T[];
};

const THEME_WORDS: Array<[string, RegExp]> = [
  ["entrega", /entreg|delivery/],
  ["atendimento", /atendiment/],
  ["sabor", /sabor/],
  ["preco", /preco|caro/],
  ["porcao", /porca/],
  ["ambiente", /ambiente/],
  ["tempo_espera", /espera|demor/],
  ["cardapio", /cardapio|vegetarian|opco|variedade/],
  ["embalagem", /embalag/],
  ["cobranca", /cobran/],
  ["horario", /horario/],
  ["resposta", /respond|resposta/],
];

/** Tema citado num título (para achar o equivalente determinístico). */
export function themeOfText(text: string): string | null {
  const t = normText(text);
  return THEME_WORDS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** Todos os temas citados num texto (título com dois temas, métrica, etc.). */
export function themesOfText(text: string): string[] {
  const t = normText(text);
  return THEME_WORDS.filter(([, re]) => re.test(t)).map(([theme]) => theme);
}

/**
 * A métrica é do mesmo assunto do insight? Métrica sem tema ("6 de 9 pedidos") vale para qualquer
 * insight; métrica com tema ("100% das menções de cobrança…") só vale se o título cita esse tema.
 * Ex.: "Uso do WhatsApp para pedidos diretos" + métrica de cobrança = métrica de outro insight.
 */
export function metricFitsInsight(metric: string, title: string): boolean {
  const metricThemes = themesOfText(metric);
  if (!metricThemes.length) return true;
  const titleThemes = new Set(themesOfText(title));
  return metricThemes.every((t) => titleThemes.has(t));
}

function equivalentOf<T extends GuardableInsight>(item: GuardableInsight, deterministic: T[]): T | undefined {
  // Sem tema no título não há equivalente (null === null casaria um insight qualquer do mesmo tipo).
  const theme = themeOfText(item.title);
  if (!theme) return undefined;
  return deterministic.find((d) => d.kind === item.kind && themeOfText(d.title) === theme);
}

/**
 * Trava de um insight do LLM. Devolve o insight ajustado (+ marca `guard`) ou null quando não sobra
 * texto e não há equivalente determinístico.
 */
export function guardInsight<T extends GuardableInsight>(
  insight: T,
  ctx: InsightGuardCtx<T>,
): { item: T & { guard?: GuardInfo }; guard?: GuardInfo } | null {
  const flags: string[] = [];
  let fix: GuardFix | null = null;
  const bump = (f: GuardFix) => {
    if (!fix || FIX_RANK[f] > FIX_RANK[fix]) fix = f;
  };
  const equivalent = equivalentOf(insight, ctx.deterministic);
  const competitorTitle = isCompetitorSentence(insight.title, ctx.competitorNames);
  const exempt = (s: string) => competitorTitle || isCompetitorSentence(s, ctx.competitorNames);
  let { title, detail, metric } = insight;
  let useEquivalent = false;

  // 1. Promessa inventada (frase de concorrente é isenta).
  const titlePromises = exempt(title) ? [] : promisesIn(title, ctx.profileText);
  const kept: string[] = [];
  let removed = false;
  for (const s of splitSentences(detail)) {
    const p = exempt(s) ? [] : promisesIn(s, ctx.profileText);
    // 3. Número sem lastro no detail: a frase sai (concorrente também precisa de número com fonte).
    const nums = unsupportedNumbers(s, ctx.allowed);
    if (p.length || nums.length) {
      flags.push(...p, ...nums.map((n) => `número ${n}`));
      removed = true;
    } else kept.push(s);
  }
  if (titlePromises.length) {
    flags.push(...titlePromises);
    useEquivalent = true;
  }
  if (removed) {
    if (equivalent) useEquivalent = true;
    else {
      detail = kept.join(" ");
      bump("removido");
    }
  }

  // 3. Número sem lastro no metric.
  if (metric && unsupportedNumbers(metric, ctx.allowed).length) {
    flags.push(...unsupportedNumbers(metric, ctx.allowed).map((n) => `número ${n}`));
    if (equivalent?.metric && !useEquivalent) {
      metric = equivalent.metric;
      bump("trocado");
    } else if (!useEquivalent) {
      metric = undefined;
      bump("removido");
    }
  }

  // 4. Métrica de outro tema (o LLM colou o número de outro insight): troca pela do equivalente ou sai.
  if (metric && !useEquivalent && !metricFitsInsight(metric, title)) {
    flags.push("métrica de outro tema");
    if (equivalent?.metric && metricFitsInsight(equivalent.metric, title)) {
      metric = equivalent.metric;
      bump("trocado");
    } else {
      metric = undefined;
      bump("removido");
    }
  }

  if (useEquivalent) {
    if (!equivalent) return null;
    title = equivalent.title;
    detail = equivalent.detail;
    metric = equivalent.metric;
    bump("trocado");
  }

  // 2. Tom acusatório: abranda; se ainda sobrar termo, troca pelo equivalente.
  const t = softenTone(title);
  const d = softenTone(detail);
  if (t.changed.length || d.changed.length) {
    flags.push(...t.changed, ...d.changed);
    title = t.text;
    detail = d.text;
    bump("abrandado");
    if (accusatoryTerms(`${title} ${detail}`).length) {
      if (!equivalent) return null;
      title = equivalent.title;
      detail = equivalent.detail;
      metric = equivalent.metric;
      bump("trocado");
    }
  }

  if (!detail.trim()) {
    if (!equivalent) return null;
    title = equivalent.title;
    detail = equivalent.detail;
    metric = equivalent.metric;
    bump("trocado");
  }
  if (!fix) return { item: insight };
  const guard: GuardInfo = { flags: [...new Set(flags)], fix };
  const item = { ...insight, title, detail, guard } as T & { guard?: GuardInfo };
  if (metric === undefined) delete (item as { metric?: string }).metric;
  else item.metric = metric;
  return { item, guard };
}

/**
 * Trava da lista inteira: o tamanho não muda por causa da trava (só cai quem ficou vazio e sem
 * equivalente) e, abaixo de `min`, completa com determinísticos de outro tema.
 */
export function guardInsights<T extends GuardableInsight>(
  list: T[],
  ctx: InsightGuardCtx<T>,
  min = 3,
): { items: Array<T & { guard?: GuardInfo }>; adjusted: number } {
  const items: Array<T & { guard?: GuardInfo }> = [];
  let adjusted = 0;
  for (const insight of list) {
    const out = guardInsight(insight, ctx);
    if (!out) {
      adjusted++;
      continue;
    }
    if (out.guard) adjusted++;
    items.push(out.item);
  }
  const key = (i: GuardableInsight) => `${i.kind}:${themeOfText(i.title) ?? norm(i.title)}`;
  for (const d of ctx.deterministic) {
    if (items.length >= min) break;
    if (!items.some((i) => key(i) === key(d))) items.push(d);
  }
  return { items, adjusted };
}

// ---------- Ações do plano (Maya, Vera, copiloto) ----------

export type GuardablePlanItem = {
  kind: "operacional" | "conteudo" | "reputacao";
  title: string;
  detail: string;
  steps?: Array<{ text: string; done: boolean }>;
  why?: string;
  expectedImpact?: string;
  delegateTo?: string | null;
};

export type PlanGuardCtx = {
  profileText: string;
  trendLabel?: string | null;
  insightTitle?: string | null;
  /** Quem sugeriu a ação (texto da decisão para o dono). Padrão: Maya. */
  agentName?: string;
};

const PUBLIC_KINDS = new Set(["conteudo", "reputacao"]);

/** Promessas em texto público de uma ação (vazio para operacional e para decisões do dono). */
export function planPromises(item: GuardablePlanItem, profileText: string): string[] {
  if (!PUBLIC_KINDS.has(item.kind)) return [];
  const texts = [item.title, item.detail, item.expectedImpact ?? "", ...(item.steps ?? []).map((s) => s.text)];
  const found: string[] = [];
  for (const t of texts) for (const p of promisesIn(t, profileText)) if (!found.includes(p)) found.push(p);
  return found;
}

const decisionTitle = (labels: string[]) => corta(`Decidir se vale oferecer ${labels.join("/")}`, 90);

/**
 * Trava de uma ação. Conteúdo/reputação com promessa vira duas: a ação limpa (sem as frases da
 * promessa) + uma operacional "Decidir se vale oferecer …" para o dono. Todo texto passa pelo
 * dicionário de tom.
 */
export function guardPlanItem<T extends GuardablePlanItem>(
  input: T,
  ctx: PlanGuardCtx,
): { item: T & { guard?: GuardInfo }; guard?: GuardInfo; extra?: T & { guard: GuardInfo } } {
  let item: T = { ...input };
  let guard: GuardInfo | undefined;
  let extra: (T & { guard: GuardInfo }) | undefined;

  const labels = planPromises(item, ctx.profileText);
  const offers = labels.filter((l) => OFFER_LABELS.has(l));
  if (labels.length) {
    const has = (s: string) => promisesIn(s, ctx.profileText).length > 0;
    const detail = splitSentences(item.detail)
      .filter((s) => !has(s))
      .join(" ");
    const steps = item.steps?.filter((s) => !has(s.text));
    const fallbackTitle =
      item.kind === "conteudo"
        ? ctx.trendLabel
          ? `Post: ${ctx.trendLabel}`
          : "Post com a sua mídia real"
        : ctx.insightTitle
          ? `Atacar: ${ctx.insightTitle}`
          : "Responder às avaliações com cuidado";
    item = {
      ...item,
      title: has(item.title) ? fallbackTitle : item.title,
      detail:
        detail ||
        (item.kind === "conteudo"
          ? "Post com a sua mídia real, mostrando o produto de verdade."
          : "Responda com cuidado, sem prometer nada."),
      steps: steps && steps.length >= 2 ? steps : steps ? [...steps, ...defaultSteps(item.kind, steps)] : item.steps,
      expectedImpact: item.expectedImpact && has(item.expectedImpact) ? "" : item.expectedImpact,
    };
    guard = { flags: labels, fix: offers.length ? "convertido" : "removido" };
  }
  if (offers.length) {
    extra = {
      ...input,
      kind: "operacional",
      title: decisionTitle(offers),
      detail: `A ${ctx.agentName ?? "Maya"} pensou em ${offers.join(", ")}, mas isso não está nas suas ofertas cadastradas. Decida antes de prometer ao cliente; se for fazer, cadastre a oferta em Ajustes.`,
      steps: [
        { text: "Veja se a margem comporta a oferta", done: false },
        { text: "Se fizer sentido, cadastre a oferta em Ajustes", done: false },
        { text: "Só depois peça o post à Nina", done: false },
      ],
      expectedImpact: "Você decide a oferta antes de ela ir para o público",
      delegateTo: null,
      guard: { flags: offers, fix: "convertido" },
    } as T & { guard: GuardInfo };
  }

  // Tom (vale para todo tipo).
  const changed: string[] = [];
  const soft = (s: string | undefined) => {
    if (!s) return s;
    const r = softenTone(s);
    changed.push(...r.changed);
    return r.text;
  };
  item = {
    ...item,
    title: soft(item.title) ?? item.title,
    detail: soft(item.detail) ?? item.detail,
    why: soft(item.why),
    expectedImpact: soft(item.expectedImpact),
    steps: item.steps?.map((s) => ({ ...s, text: soft(s.text) ?? s.text })),
  };
  if (input.why === undefined) delete (item as { why?: string }).why;
  if (input.expectedImpact === undefined && item.expectedImpact === undefined) delete (item as { expectedImpact?: string }).expectedImpact;
  if (input.steps === undefined) delete (item as { steps?: unknown }).steps;
  if (changed.length) guard = mergeGuard(guard, { flags: [...new Set(changed)], fix: "abrandado" });
  if (extra && changed.length) extra = { ...extra, why: extra.why ? softenTone(extra.why).text : extra.why };
  return guard ? { item: { ...item, guard }, guard, extra } : { item };
}

function defaultSteps(kind: GuardablePlanItem["kind"], current: Array<{ text: string }>) {
  const base =
    kind === "conteudo"
      ? ["Peça à Nina o roteiro com a sua mídia", "Revise o texto e aprove em Posts"]
      : ["Abra a Escuta e leia os rascunhos da Lia", "Ajuste o tom se precisar e aprove"];
  return base
    .filter((t) => !current.some((c) => c.text === t))
    .slice(0, Math.max(0, 2 - current.length))
    .map((text) => ({ text, done: false }));
}

/** Texto público (resposta a avaliação) pronto para aprovar? Devolve o motivo do bloqueio, ou null. */
export function publicReplyProblem(text: string, profileText: string): string | null {
  const promises = promisesIn(text, profileText);
  if (promises.length) return `a resposta promete ${promises.join(", ")}, que não está nas ofertas cadastradas; ajuste o texto`;
  const tone = accusatoryTerms(text);
  if (tone.length) return `a resposta tem tom acusatório (${tone.join(", ")}); descreva o que o cliente disse, sem julgar ninguém`;
  return null;
}
