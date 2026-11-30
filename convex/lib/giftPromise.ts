// Brinde dito de outro jeito: "a próxima é por nossa conta", "sobremesa por conta da casa", "na faixa".
// As travas de oferta pegam "grátis"/"cortesia"/"brinde"; estes escapavam. Lista única usada pela trava de
// publicação (promiseGuard), pela autonomia de respostas e pela Escuta (signals), pelo convite de
// parceria (parcerias) e pelo chat (copilot). Funciona no texto cru e no normalizado (sem acento).

/** "na faixa de R$ 30" / "faixa etária" é descrição, não brinde. */
export const GIFT_PROMISE =
  /\b(?:por (?:nossa|minha) conta|por conta da casa|na faixa(?! (?:d[aeo]s?\b|et[aá]ri))|sem custo|a gente paga|n[óo]s pagamos|consumo (?:liberado|incluso|inclu[ií]do)|on the house)\b/i;

/** O brinde citado no texto quando ele NÃO está no cadastro do dono (ofertas/fatos); senão null. */
export function giftPromiseIn(text: string, profileText: string): string | null {
  const gift = GIFT_PROMISE.exec(text)?.[0];
  return gift && !GIFT_PROMISE.test(profileText) ? gift : null;
}

/** Motivo de bloqueio em português de dono (mesmo tom de guards.publicReplyProblem). */
export const giftProblem = (gift: string) =>
  `a resposta promete um brinde (“${gift}”) que não está nas ofertas cadastradas; ajuste o texto ou cadastre a oferta`;
