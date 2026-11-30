// Oferta pública × regra de atendimento (QA W11). "Cortesia: batata frita para clientes que tiveram problema
// com o pedido" é regra interna da Lia para responder reclamação, não oferta para anunciar na página
// pública nem para a Nina prometer em post. Campo opcional `audience` em knowledge; sem ele (cadastros
// antigos), a migração suave reconhece a regra de atendimento pelo texto. Puro.

export type KnowledgeAudience = "publico" | "atendimento";

const SERVICE_RE =
  /\b(cortesia|compensa\w*|reembols\w*|estorn\w*)\b|(tiveram|teve|tiver|tenha|tenham) (algum )?problema|reclama\w*|pedido errado|insatisfeit\w*|quem (se )?(queixou|reclamou)|para clientes que/i;

/** A linha da base é regra de atendimento (não vai a público)? */
export function isServiceRule(row: { kind: string; text: string; audience?: KnowledgeAudience }): boolean {
  if (row.kind !== "oferta") return false;
  if (row.audience) return row.audience === "atendimento";
  return SERVICE_RE.test(row.text.normalize("NFD").replace(/[̀-ͯ]/g, ""));
}

/** Só as ofertas que podem ser anunciadas (página pública, posts). */
export function publicOffers<T extends { kind: string; text: string; audience?: KnowledgeAudience }>(rows: T[]): T[] {
  return rows.filter((r) => r.kind === "oferta" && !isServiceRule(r));
}
