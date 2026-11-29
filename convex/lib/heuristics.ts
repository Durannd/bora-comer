// Classificador de fallback (sem LLM): garante que a demo funciona mesmo sem chave.
import { isFoodNiche } from "./niche";
import { normalizeTag, scrubPlaceholderPhones, whatsappRef } from "./text";

export const THEMES: Record<string, string[]> = {
  entrega: ["entrega", "delivery", "motoboy", "chegou", "atras", "demor", "frio", "fria", "gelad", "embalagem", "vazou"],
  atendimento: ["atendimento", "atendente", "vendedor", "garcom", "garcon", "educad", "grosso", "simpatic", "mal atendid", "ignorad"],
  sabor: ["sabor", "gostos", "delicios", "sem gosto", "tempero", "salgad", "insoss", "maravilh", "saboros"],
  preco: ["preco", "caro", "barato", "custo", "vale a pena", "valor", "promoc", "taxa"],
  porcao: ["porcao", "pouco", "pequen", "bem servid", "generos", "quantidade"],
  ambiente: ["ambiente", "lugar", "decor", "barulh", "aconcheg", "musica", "limp", "sujo"],
  tempo_espera: ["espera", "fila", "esperei", "minutos", "rapido", "lento", "demorou"],
  cardapio: ["cardapio", "opcao", "opcoes", "vegano", "vegetarian", "variedade", "faltou"],
};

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

export function classifyHeuristic(text: string, rating?: number): { sentiment: "positivo" | "neutro" | "negativo"; themes: string[] } {
  const t = normalizeTag(text);
  const themes = Object.entries(THEMES)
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
  const theme = (r.themes ?? ["geral"])[0] ?? "geral";
  return `Obrigado por contar como foi. ${theme === "geral" ? "Isso" : theme.charAt(0).toUpperCase() + theme.slice(1).replace("_", " ")} não é o padrão que queremos. Já passamos para a equipe e vamos ajustar.`;
}

/** Regras de resposta pública para o prompt da Lia. */
export function replyRules(opts: { tone: string; menu: string[]; whatsapp?: string | null; niche?: string }): string {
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
- Elogio: agradecimento curto e caloroso, citando o ${food ? "prato" : "produto ou serviço"} mencionado.`;
}

/**
 * Trava pós-LLM: troca telefone de exemplo e, em cobrança, rejeita rascunho que invente valor/prazo
 * ou convide a voltar (cai no texto determinístico).
 */
export function sanitizeReply(draft: string, r: ReplyInput, whatsapp?: string | null): string {
  let out = scrubPlaceholderPhones(draft.trim());
  if (!out) return out;
  if (isBillingComplaint(r)) {
    const reviewMoney = /r\$\s*\d/i.test(r.text);
    const invented = (!reviewMoney && /r\$\s*\d|\d+\s*%/i.test(out)) || /\b\d+\s*(dias?|horas?)\s+(u|ú)teis|\bem até \d+/i.test(out);
    const comeBack = /volte|voltar|esperamos (te|você) (ver|receber)|te esperamos/i.test(out);
    const asksOrder = /pedido/i.test(out);
    if (invented || comeBack || !asksOrder) out = heuristicReply(r, whatsapp);
  }
  return out;
}
