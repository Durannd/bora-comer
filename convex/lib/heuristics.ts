// Classificador de fallback (sem LLM): garante que a demo funciona mesmo sem chave.
import { normalizeTag, scrubPlaceholderPhones, whatsappRef } from "./text";
import { FOOD_THEME_KEYWORDS, PRODUCT_THEME_KEYWORDS, SERVICE_THEME_KEYWORDS, THEME_LABEL, themeKeywordsFor, verticalProfile, type BusinessType } from "./vertical";

export const THEMES: Record<string, string[]> = FOOD_THEME_KEYWORDS;

export const PRODUCT_THEMES: Record<string, string[]> = PRODUCT_THEME_KEYWORDS;

export const SERVICE_THEMES: Record<string, string[]> = SERVICE_THEME_KEYWORDS;

/** Palavras-chave do fallback por vertical. Fonte única: lib/vertical (inclui cobrança, horário e embalagem). */
export function themesFor(type: BusinessType): Record<string, string[]> {
  return themeKeywordsFor(type);
}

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
  "funciona",
  "resolveu",
  "atendeu",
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
  "defeito",
  "quebrad",
  "nao funcionou",
  "nao resolveu",
  "mal feito",
];

export function classifyHeuristic(
  text: string,
  rating?: number,
  type: BusinessType = "alimentacao",
): { sentiment: "positivo" | "neutro" | "negativo"; themes: string[] } {
  const t = normalizeTag(text);
  const themes = Object.entries(themesFor(type))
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
export function heuristicReply(r: ReplyInput, whatsapp?: string | null, businessType: BusinessType = "alimentacao"): string {
  const vertical = verticalProfile(businessType);
  const contato = whatsappRef(whatsapp);
  if (isBillingComplaint(r)) {
    return isDoubleCharge(r.text)
      ? `Sentimos muito pela cobrança em dobro. Por favor, nos chame no ${contato} com o ${vertical.orderReference}: vamos conferir a cobrança e, se ela se confirmar, fazer o estorno conforme a nossa política.`
      : `Sentimos muito pelo transtorno. Por favor, nos chame no ${contato} com o ${vertical.orderReference} para conferirmos e resolvermos isso.`;
  }
  const theme = (r.themes ?? ["geral"])[0] ?? "geral";
  return `Obrigado por contar como foi — ${theme === "geral" ? "isso" : (THEME_LABEL[theme] ?? theme.replace("_", " "))} não é o padrão que queremos. Já passamos para a equipe e vamos ajustar.`;
}

/** Regras de resposta pública para o prompt da Lia. */
export function replyRules(opts: {
  tone: string;
  menu: string[];
  whatsapp?: string | null;
  businessType?: BusinessType;
}): string {
  const vertical = verticalProfile(opts.businessType ?? "alimentacao");
  const contato = whatsappRef(opts.whatsapp);
  const catalog = opts.menu.join(", ") || `nenhum ${vertical.itemSingular} informado`;
  const channelRule =
    vertical.type === "alimentacao"
      ? 'Fonte Google ou iFood não tem "direct": não mande ninguém para o direct; use o WhatsApp. Instagram pode usar direct.'
      : 'Fonte Google não tem "direct": não mande ninguém para o direct; use o WhatsApp. Instagram pode usar direct.';
  const problemRule =
    vertical.type === "alimentacao"
      ? "Atraso/comida fria: reconheça o problema concreto e diga o que muda, sem prometer prazo."
      : vertical.type === "produtos_fisicos"
        ? "Atraso, defeito ou troca: reconheça o problema concreto e diga que a equipe vai verificar; não prometa prazo, estoque ou resultado sem confirmação."
        : "Atraso, agenda ou execução abaixo do esperado: reconheça o problema concreto e diga que a equipe vai verificar; não prometa horário, desconto ou resultado sem confirmação.";
  const wrongReference =
    vertical.type === "alimentacao" ? "pedido/atendimento errado" : vertical.type === "produtos_fisicos" ? "produto/compra errada" : "serviço/agendamento errado";
  return `Resposta pública curta (máx. 3 frases) no tom "${opts.tone}", com estas regras:
- Responda só ao que a pessoa escreveu; NUNCA acrescente fatos (dia da semana, motivo, número) que não estejam no texto. NUNCA afirme nada sobre ${vertical.catalogLabel}, horário, preço, prazo, garantia ou políticas além do que é conhecido: ${catalog}.
- Regionalismo no máximo em 1 de cada 4 respostas; nunca "bah"/"tchê". Nada de "piá" em reclamação.
- Reclamação de cobrança, ${wrongReference} ou Reclame Aqui: peça desculpas sem rodeio, peça o ${vertical.orderReference} e o contato pelo ${contato} ("nos chama no ${contato} com o ${vertical.orderReference}") e diga que vai resolver. NÃO convide a voltar.
- Cobrança em dobro/indevida: peça o ${vertical.orderReference} e diga que vai conferir e, se confirmada, estornar conforme a nossa política. NUNCA cite valores, prazos ou porcentagens.
- ${problemRule}
- ${channelRule}
- Nunca prometa brinde, desconto ou cupom; reembolso só como "estorno conforme a política", depois de conferir.
- Nunca escreva números de telefone além do que está nestas regras.
- Elogio: agradecimento curto e caloroso, citando ${vertical.itemSingular === "prato" ? "o prato" : vertical.itemSingular === "produto" ? "o produto" : "o serviço"} mencionado.`;
}

/**
 * Trava pós-LLM: troca telefone de exemplo e, em cobrança, rejeita rascunho que invente valor/prazo
 * ou convide a voltar (cai no texto determinístico).
 */
export function sanitizeReply(draft: string, r: ReplyInput, whatsapp?: string | null, businessType: BusinessType = "alimentacao"): string {
  let out = scrubPlaceholderPhones(draft.trim());
  if (!out) return out;
  if (isBillingComplaint(r)) {
    const reviewMoney = /r\$\s*\d/i.test(r.text);
    const invented = (!reviewMoney && /r\$\s*\d|\d+\s*%/i.test(out)) || /\b\d+\s*(dias?|horas?)\s+(u|ú)teis|\bem até \d+/i.test(out);
    const comeBack = /volte|voltar|esperamos (te|você) (ver|receber)|te esperamos/i.test(out);
    const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const references = verticalProfile(businessType).orderReference.split(" ou ").map(escape);
    const asksReference = references.some((reference) => new RegExp(reference, "i").test(out));
    if (invented || comeBack || !asksReference) out = heuristicReply(r, whatsapp, businessType);
  }
  return out;
}
