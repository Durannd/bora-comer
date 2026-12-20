// Classificador de fallback (sem LLM): garante que a demo funciona mesmo sem chave.
import { isFoodNiche } from "./niche";
import { THEME_KEYWORDS, themeKeywordsFor, themeLabelLower } from "./reviewThemes";
import { normalizeTag, scrubPlaceholderPhones, whatsappRef, corta } from "./text";

/** Palavras-chave dos temas de comida (compatibilidade); por nicho, use themeKeywordsFor (lib/reviewThemes). */
export const THEMES: Record<string, string[]> = themeKeywordsFor(undefined);

const POSITIVE = [
  "otimo",
  "excelente",
  "maravilh",
  "delicios",
  "amei",
  "adorei",
  "perfeit",
  "recomendo",
  "top",
  "melhor",
  "incrivel",
  "bom",
  "boa",
  "saboros",
  "rapido",
  "voltarei",
  "bem servid",
];
const NEGATIVE = [
  "ruim",
  "pessim",
  "horrivel",
  "frio",
  "fria",
  "demor",
  "atras",
  "caro",
  "nunca mais",
  "decepc",
  "grosso",
  "sujo",
  "errad",
  "faltou",
  "insoss",
  "vazou",
  "pior",
  "sem gosto",
  "lento",
];

export function classifyHeuristic(
  text: string,
  rating?: number,
  /** N15: temas do nicho (sem nicho: os de comida). */
  niche?: string,
): { sentiment: "positivo" | "neutro" | "negativo"; themes: string[] } {
  const t = normalizeTag(text);
  const themes = Object.entries(themeKeywordsFor(niche))
    .filter(([, keys]) => keys.some((k) => t.includes(k)))
    .map(([theme]) => theme);
  let score = 0;
  for (const p of POSITIVE) if (t.includes(p)) score += 1;
  for (const n of NEGATIVE) if (t.includes(n)) score -= 1.2;
  if (typeof rating === "number") score += (rating - 3) * 1.5;
  const sentiment = score > 0.5 ? "positivo" : score < -0.5 ? "negativo" : "neutro";
  return { sentiment, themes: themes.length ? themes : ["geral"] };
}

// ---------- Respostas da Lia (regras compartilhadas entre o LLM e o fallback) ----------

export type ReplyInput = { source: string; text: string; rating?: number; themes?: string[]; sentiment?: string };

const DOUBLE_CHARGE = /cobr\w*\s+(duas vezes|2x|em dobro|duplicad|a mais)|duas cobran|cobran\w*\s+(dupla|duplicada|em dobro)|pagu?e?i\s+(duas vezes|2x|em dobro)|veio (duas|2) (vezes|cobrancas)/;

/** Reclamação de cobrança (inclui todo Reclame Aqui): pede o número do pedido, nunca convida a voltar. */
export function isBillingComplaint(r: ReplyInput): boolean {
  if (r.sentiment === "positivo" || (typeof r.rating === "number" && r.rating >= 4)) return false;
  const t = normalizeTag(r.text);
  return r.source === "reclameaqui" || (r.themes ?? []).includes("cobranca") || /cobr(ad|an)|cobranca|estorno|reembols/.test(t);
}

export function isDoubleCharge(text: string): boolean {
  return DOUBLE_CHARGE.test(normalizeTag(text));
}

/** Rascunho determinístico (sem LLM) para avaliação negativa/neutra do próprio negócio. */
export function heuristicReply(r: ReplyInput, whatsapp?: string | null): string {
  const contato = whatsappRef(whatsapp);
  if (isBillingComplaint(r)) {
    return isDoubleCharge(r.text)
      ? `Sentimos muito pela cobrança em dobro. Por favor, nos chame no ${contato} com o número do pedido: vamos conferir a cobrança e, se ela se confirmar, fazer o estorno conforme a nossa política.`
      : `Sentimos muito pelo transtorno. Por favor, nos chame no ${contato} com o número do pedido para conferirmos e resolvermos isso.`;
  }
  // T8 (L13): cita o problema com as palavras da pessoa ("Sobre o lanche que chegou frio: …"), não o nome do tema.
  const excerpt = reviewExcerpt(r.text, r.themes);
  if (excerpt) return `Obrigado por contar como foi. Sobre ${excerpt}: não é o padrão que queremos. Já passamos para a equipe e vamos ajustar.`;
  const theme = (r.themes ?? ["geral"])[0] ?? "geral";
  return `Obrigado por contar como foi. ${theme === "geral" ? "Isso" : `A parte de ${themeLabelLower(theme)}`} não é o padrão que queremos. Já passamos para a equipe e vamos ajustar.`;
}

const NEGATIVE_HINT =
  /ruim|pessim|horrivel|frio|fria|demor|atras|caro|nunca mais|decepc|grosso|sujo|errad|faltou|insoss|vazou|pior|sem gosto|lento|nao gostei|nao veio|veio sem|quebr|defeit|torto|cancel|esperei|amass|queimad|cru\b|crua\b/;

/**
 * T8 (L13): o trecho concreto da avaliação (a frase com o problema, nas palavras da pessoa), curto e em
 * minúscula para entrar no meio da resposta: "o lanche chegou frio e amassado". Vazio se nada servir.
 */
export function reviewExcerpt(text: string, themes: string[] = [], max = 90): string {
  const sentences = text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim().replace(/[.!?…]+$/, ""))
    .filter((s) => s.length >= 8);
  if (!sentences.length) return "";
  const keys = themes.flatMap((t) => THEME_KEYWORDS[t] ?? []);
  const score = (s: string) => {
    const n = normalizeTag(s);
    return (NEGATIVE_HINT.test(n) ? 2 : 0) + (keys.some((k) => n.includes(k)) ? 1 : 0);
  };
  const best = [...sentences].sort((a, b) => score(b) - score(a))[0];
  if (score(best) === 0) return "";
  let out = best.length > max ? `${corta(best, max).replace(/\s+\S*$/, "")}…` : best;
  // "O lanche chegou frio" → "o lanche chegou frio" (sigla e nome próprio no começo ficam como estão).
  if (/^[A-ZÀ-Ú](?![A-ZÀ-Ú])/.test(out)) out = out.charAt(0).toLowerCase() + out.slice(1);
  return `“${out}”`;
}

/** Regras de resposta pública para o prompt da Lia. */
export function replyRules(opts: { tone: string; menu: string[]; whatsapp?: string | null; niche?: string; name?: string }): string {
  const contato = whatsappRef(opts.whatsapp);
  // Sem nicho informado, mantém o texto de comida (compatível com quem ainda não passa o nicho).
  const food = opts.niche === undefined || isFoodNiche(opts.niche);
  const known = food ? "no cardápio conhecido" : "na lista de produtos e serviços";
  return `Resposta pública curta (máx. 3 frases) no tom "${opts.tone}", com estas regras:
- Responda só ao que a pessoa escreveu; NUNCA acrescente fatos (dia da semana, motivo, número) que não estejam no texto. NUNCA afirme nada sobre ${food ? "cardápio" : "produtos, serviços"}, horário, preço ou políticas além do que está ${known}: ${opts.menu.join(", ")}.
- Regionalismo no máximo em 1 de cada 4 respostas; nunca "bah"/"tchê". Nada de "piá" em reclamação.
- Reclamação de cobrança, pedido errado ou Reclame Aqui: peça desculpas sem rodeio, peça o número do pedido e o contato pelo ${contato} ("nos chama no ${contato} com o número do pedido") e diga que vai resolver. NÃO convide a voltar.
- Cobrança em dobro/indevida: peça o número do pedido e diga que vai conferir e, se confirmada, estornar conforme a política da casa. NUNCA cite valores, prazos ou porcentagens.
- ${food ? "Atraso/comida fria" : "Atraso, defeito ou serviço mal feito"}: reconheça o problema concreto e diga o que muda, sem prometer prazo.
- Fonte Google ou iFood não tem "direct": não mande ninguém para o direct; use o WhatsApp. Instagram pode usar direct.
- Nunca prometa brinde, desconto ou cupom; reembolso só como "estorno conforme a política", depois de conferir.
- Nunca escreva números de telefone além do que está nestas regras.
- Elogio: agradecimento curto e caloroso, citando o ${food ? "prato" : "produto ou serviço"} mencionado.
- Toda resposta cita o ${food ? "prato" : "produto ou serviço"} ou o problema concreto que a pessoa escreveu, com as palavras dela (ex.: "o bacon que faltou no seu smash")${opts.name ? `, e fala como a equipe do ${opts.name} (o nome da casa aparece uma vez)` : ""}.
- Proibido texto genérico de IA: ${REPLY_CLICHE_EXAMPLES.join(", ")}.`;
}

// ---------- L13: resposta que cita o caso concreto, sem clichê ----------

const REPLY_CLICHE_EXAMPLES = [
  '"vamos levar em consideração"',
  '"futuras melhorias"',
  '"estamos trabalhando para melhorar"',
  '"sua opinião é muito importante"',
  '"agradecemos o feedback"',
  '"lamentamos o ocorrido"',
  '"sua experiência"',
];
const REPLY_CLICHES =
  /levar(emos)? (isso )?em considera|futuras melhorias|estamos trabalhando (para|pra) melhorar|sua opini[aã]o [eé] (muito )?(importante|valiosa)|agradecemos (o|seu|pelo) (feedback|retorno)|lamentamos o ocorrido|sua experi[eê]ncia|nossa log[ií]stica|sempre buscando melhorar|feedback [eé] (muito )?importante/i;

const REPLY_STOP = new Set(
  "muito mais para pela pelo como quando sempre aqui esse essa isso dessa desse demais tudo nada todo toda foram estava estavam achei acho gostei adorei amei pedido pedi veio chegou sabor bom boa otimo otima melhor".split(" "),
);
const words = (t: string) =>
  normalizeTag(t)
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 5 && !REPLY_STOP.has(w));

export type ReplyIssue = "cliche" | "sem_caso_concreto" | "sem_nome";

/** O rascunho cita o caso (prato do cardápio ou palavra da avaliação), sem clichê e com o nome da casa? */
export function replyIssues(draft: string, r: ReplyInput, opts: { name?: string; menu?: string[] } = {}): ReplyIssue[] {
  const d = normalizeTag(draft);
  const out: ReplyIssue[] = [];
  if (REPLY_CLICHES.test(draft)) out.push("cliche");
  const menuHit = (opts.menu ?? []).some((m) => words(m).some((w) => d.includes(w)) && normalizeTag(r.text).includes(words(m)[0] ?? "\u0000"));
  const reviewHit =
    words(r.text).some((w) => d.includes(w.slice(0, Math.max(5, w.length - 2)))) ||
    (r.themes ?? []).some((th) => (THEME_KEYWORDS[th] ?? []).some((k) => k.length >= 4 && d.includes(k) && normalizeTag(r.text).includes(k)));
  if (!menuHit && !reviewHit) out.push("sem_caso_concreto");
  if (opts.name && !d.includes(normalizeTag(opts.name))) out.push("sem_nome");
  return out;
}

/**
 * Trava pós-LLM (L13): tira as frases-clichê ("Vamos levar em consideração para futuras melhorias") e
 * garante o nome da casa. Citar o caso concreto fica com o prompt (replyRules): frase inventada aqui soava
 * pior que o clichê. Sem nada além do clichê, fica o texto original (quem chama cai no determinístico).
 */
export function polishReply(draft: string, r: ReplyInput, opts: { name?: string; menu?: string[] } = {}): string {
  const kept = draft
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !REPLY_CLICHES.test(s))
    .join(" ")
    .trim();
  let out = kept || draft.trim();
  const positive = r.sentiment === "positivo" || (typeof r.rating === "number" && r.rating >= 4);
  if (opts.name && out && !normalizeTag(out).includes(normalizeTag(opts.name)))
    out = `${out} ${positive ? `Abraço da equipe ${opts.name}!` : `Equipe ${opts.name}.`}`;
  return out;
}

export function sanitizeReply(draft: string, r: ReplyInput, whatsapp?: string | null, polish?: { name?: string; menu?: string[] }): string {
  let out = scrubPlaceholderPhones(draft.trim());
  if (!out) return out;
  if (polish) out = polishReply(out, r, polish);
  if (isBillingComplaint(r)) {
    const reviewMoney = /r\$\s*\d/i.test(r.text);
    const invented = (!reviewMoney && /r\$\s*\d|\d+\s*%/i.test(out)) || /\b\d+\s*(dias?|horas?)\s+(u|ú)teis|\bem até \d+/i.test(out);
    const comeBack = /volte|voltar|esperamos (te|você) (ver|receber)|te esperamos/i.test(out);
    const asksOrder = /pedido/i.test(out);
    if (invented || comeBack || !asksOrder) out = heuristicReply(r, whatsapp);
  }
  return out;
}
