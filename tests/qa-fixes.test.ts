import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { cleanPrefill } from "../components/copilot/prefill";
import { fairRatingComparison, followUpSuggestions, parseSse, reviewsNotice } from "../convex/lib/copilot";
import { heuristicReply, isBillingComplaint, sanitizeReply } from "../convex/lib/heuristics";
import { CONTAINER_TTL_MS, decidePublishRecovery } from "../convex/lib/instagram";
import { liftLabel } from "../convex/lib/learning";
import { ensureWhy } from "../convex/lib/plan";
import { humanizePrinciple, principleFitsKind } from "../convex/lib/playbook";
import { EMPTY_LIBRARY_MESSAGE, libraryProblem, toUserError } from "../convex/lib/protect";
import { ctaPhone, isPlaceholderPhone, scrubPlaceholderPhones, whatsappRef } from "../convex/lib/text";
import { errorMessage, GENERIC_ERROR } from "../lib/errors";

describe("erros amigáveis", () => {
  it("lê ConvexError.data (string ou objeto) e nunca a mensagem técnica", () => {
    expect(errorMessage(new ConvexError("Biblioteca vazia"))).toBe("Biblioteca vazia");
    expect(errorMessage(new ConvexError({ message: "Sem orçamento" }))).toBe("Sem orçamento");
    expect(errorMessage(new Error("[CONVEX A(x)] Server Error"))).toBe(GENERIC_ERROR);
    expect(errorMessage(new Error("x"), "Outra")).toBe("Outra");
  });
  it("toUserError mantém ConvexError e troca erro técnico pelo texto amigável", () => {
    const keep = new ConvexError("ok");
    expect(toUserError(keep, "x")).toBe(keep);
    expect(toUserError(new Error("Gemini HTTP 500: stack"), "Tente de novo").data).toBe("Tente de novo");
  });
  it("biblioteca: vazia, em análise ou pronta", () => {
    expect(libraryProblem({ total: 0, ready: 0 })).toBe(EMPTY_LIBRARY_MESSAGE);
    expect(libraryProblem({ total: 2, ready: 0 })).toMatch(/analisad/);
    expect(libraryProblem({ total: 2, ready: 1 })).toBeNull();
  });
});

describe("WhatsApp de exemplo nunca vai para resposta pública", () => {
  it("detecta placeholder", () => {
    expect(isPlaceholderPhone("+55 41 99999-0000")).toBe(true);
    expect(isPlaceholderPhone("(41) 99999-0000")).toBe(true);
    expect(isPlaceholderPhone(undefined)).toBe(true);
    expect(isPlaceholderPhone("+55 41 98765-4321")).toBe(false);
    expect(ctaPhone("+55 41 98765-4321")).toBe("+55 41 98765-4321");
    expect(whatsappRef("+55 41 99999-0000")).toBe("nosso WhatsApp do perfil");
  });
  it("saneia o texto gerado sem mexer em número real ou data", () => {
    expect(scrubPlaceholderPhones("Nos chama no WhatsApp +55 41 99999-0000 com o pedido.")).toBe(
      "Nos chama no nosso WhatsApp do perfil com o pedido.",
    );
    expect(scrubPlaceholderPhones("Fale com +55 41 99999-0000")).not.toContain("99999");
    expect(scrubPlaceholderPhones("WhatsApp +55 41 98765-4321 em 2026-11-27")).toBe("WhatsApp +55 41 98765-4321 em 2026-11-27");
  });
});

describe("Lia: cobrança em dobro", () => {
  const review = { source: "reclameaqui", text: "Fui cobrado duas vezes no cartão pelo mesmo pedido!", rating: 1 };
  it("rascunho pede o número do pedido e estorno conforme a política, sem valor nem telefone de exemplo", () => {
    const draft = heuristicReply(review, "+55 41 99999-0000");
    expect(isBillingComplaint(review)).toBe(true);
    expect(draft).toMatch(/número do pedido/);
    expect(draft).toMatch(/estorno conforme a nossa política/);
    expect(draft).not.toMatch(/R\$|99999|volte/);
  });
  it("rejeita rascunho do LLM que inventa valor ou convida a voltar", () => {
    const bad = "Vamos devolver R$ 50 em até 5 dias úteis, volte sempre! Pedido?";
    expect(sanitizeReply(bad, review, null)).toBe(heuristicReply(review, null));
    const ok = "Sentimos muito. Nos chama no WhatsApp +55 41 99999-0000 com o número do pedido para conferirmos.";
    expect(sanitizeReply(ok, review, null)).toBe("Sentimos muito. Nos chama no nosso WhatsApp do perfil com o número do pedido para conferirmos.");
  });
});

describe("publicação idempotente no Instagram", () => {
  const now = Date.parse("2026-11-27T15:00:00Z");
  const base = { caption: "Smash do dia 🍔\n\n#curitiba", attemptAt: now - 60000, now };
  it("acha a mídia já publicada pela legenda e não publica de novo", () => {
    const d = decidePublishRecovery({
      ...base,
      containerStatus: "FINISHED",
      recentMedia: [{ id: "m1", caption: "Smash do dia 🍔  #curitiba", timestamp: new Date(now - 30000).toISOString() }],
    });
    expect(d).toEqual({ action: "already_published", mediaId: "m1" });
  });
  it("container PUBLISHED sem mídia na lista ainda conta como publicado", () => {
    expect(decidePublishRecovery({ ...base, containerStatus: "PUBLISHED", recentMedia: [] }).action).toBe("already_published");
  });
  it("FINISHED e não publicado: publica o mesmo container", () => {
    expect(decidePublishRecovery({ ...base, containerStatus: "FINISHED", recentMedia: [] }).action).toBe("publish_existing");
  });
  it("na dúvida espera (lista de mídias indisponível ou estado desconhecido)", () => {
    expect(decidePublishRecovery({ ...base, containerStatus: "FINISHED" }).action).toBe("wait");
    expect(decidePublishRecovery({ ...base, recentMedia: [] }).action).toBe("wait");
    expect(decidePublishRecovery({ ...base, containerStatus: "IN_PROGRESS", recentMedia: [] }).action).toBe("wait");
  });
  it("recria só quando o container morreu", () => {
    expect(decidePublishRecovery({ ...base, containerStatus: "EXPIRED" }).action).toBe("recreate");
    expect(decidePublishRecovery({ ...base, attemptAt: now - CONTAINER_TTL_MS - 1 }).action).toBe("recreate");
  });
  it("mídia antiga com a mesma legenda (antes da tentativa) não conta", () => {
    const d = decidePublishRecovery({
      ...base,
      containerStatus: "FINISHED",
      recentMedia: [{ id: "old", caption: base.caption, timestamp: new Date(now - 86400000).toISOString() }],
    });
    expect(d.action).toBe("publish_existing");
  });
});

describe("plano: princípio só quando casa com o tipo da ação", () => {
  it("categorias", () => {
    expect(principleFitsKind("reputacao_resposta", "reputacao")).toBe(true);
    expect(principleFitsKind("reputacao_resposta", "conteudo")).toBe(false);
    expect(principleFitsKind("gancho", "conteudo")).toBe(true);
    expect(principleFitsKind("gancho", "operacional")).toBe(false);
  });
  it("remove o rabicho fora do tipo e humaniza o que casa", () => {
    expect(humanizePrinciple("Treine a equipe da chapa. (princípio: responder_avaliacao)", "operacional")).toBe("Treine a equipe da chapa.");
    expect(humanizePrinciple("Responda hoje (princípio: responder_avaliacao)", "reputacao")).toBe("Responda hoje (princípio: Responder toda avaliação)");
    expect(humanizePrinciple("Algo (princípio: inexistente)", "conteudo")).toBe("Algo");
  });
  it("todo item tem por quê", () => {
    expect(ensureWhy("", "operacional", { metric: "6 de 9 pedidos", insightTitle: "Entrega fria" })).toBe("Entrega fria (6 de 9 pedidos)");
    expect(ensureWhy(undefined, "conteudo", { trendLabel: "Dia do Hambúrguer" })).toMatch(/Dia do Hambúrguer/);
    expect(ensureWhy("  ", "reputacao")).toBeTruthy();
    expect(ensureWhy("motivo", "reputacao")).toBe("motivo");
  });
});

describe("copiloto: dados", () => {
  it("comparação justa: Google com Google, com contagem e alerta de amostra", () => {
    const out = fairRatingComparison(
      "Bora Comer",
      [
        { source: "google", total: 12, averageRating: 4.2 },
        { source: "ifood", total: 40, averageRating: 3.1 },
      ],
      [
        { name: "Rival", rating: 4.6, reviewCount: 800 },
        { name: "Sem nota", rating: 0, reviewCount: 0 },
      ],
    );
    expect(out.ranking.map((r) => r.nome)).toEqual(["Rival", "Bora Comer"]);
    expect(out.ranking[1]).toMatchObject({ nota: 4.2, avaliacoes: 12, voce: true, amostra_pequena: true });
    expect(out.aviso).toBeTruthy();
    expect(fairRatingComparison("X", [], []).observacao).toMatch(/Google/);
  });
  it("aviso de exemplo só com avaliações seed", () => {
    expect(reviewsNotice([{ collectedVia: "google_places_api" }])).toBeUndefined();
    expect(reviewsNotice([{ collectedVia: "seed" }, {}])).toMatch(/exemplo/);
    expect(reviewsNotice([{ collectedVia: "seed" }, { collectedVia: "instagram_graph" }])).toMatch(/1 de 2/);
  });
  it("sugestões de continuação: 2–3, sem repetir a pergunta", () => {
    const s = followUpSuggestions(["resumo_avaliacoes", "concorrentes"], "Como minha nota se compara com a dos concorrentes?");
    expect(s.length).toBeGreaterThanOrEqual(2);
    expect(s.length).toBeLessThanOrEqual(3);
    expect(s).not.toContain("Como minha nota se compara com a dos concorrentes?");
    expect(followUpSuggestions(["criar_rascunho_post"])).toHaveLength(3);
  });
  it("SSE: eventos completos e resto incompleto", () => {
    const { events, rest } = parseSse('data: {"a":1}\r\n\r\ndata: {"b":2}\n\ndata: {"c"');
    expect(events).toEqual([{ a: 1 }, { b: 2 }]);
    expect(rest).toBe('data: {"c"');
  });
  it("variação em texto simples (0,3 → ≈70% abaixo)", () => {
    expect(liftLabel(0.3)).toBe("≈70% abaixo da média");
    expect(liftLabel(1.5)).toBe("≈50% acima da média");
    expect(liftLabel(1.02)).toBe("na média");
  });
  it("pré-preenchimento sem rabicho de princípio", () => {
    expect(cleanPrefill('Me ajuda com "Responder avaliações". Revise e aprove (princípio: Responder toda avaliação). Por onde começo?')).toBe(
      'Me ajuda com "Responder avaliações". Revise e aprove. Por onde começo?',
    );
  });
});

describe("ajustes da revisão", () => {
  it("pedido de reembolso sem cobrança duplicada não vira 'cobrança em dobro'", () => {
    const r = { source: "ifood", text: "Quero reembolso, veio frio", rating: 1, themes: ["entrega"] };
    expect(heuristicReply(r, null)).not.toMatch(/em dobro/);
  });
  it("elogio que cita cobrança não recebe pedido de desculpas", () => {
    const r = { source: "google", text: "Não cobraram taxa e o smash é ótimo!", rating: 5, sentiment: "positivo" };
    expect(isBillingComplaint(r)).toBe(false);
    expect(sanitizeReply("Obrigado! Que bom que curtiu o smash.", r, null)).toBe("Obrigado! Que bom que curtiu o smash.");
  });
  it("conteúdo editado depois da tentativa: recria em vez de publicar o container velho", () => {
    const now = Date.parse("2026-11-27T15:00:00Z");
    const d = decidePublishRecovery({ caption: "nova", attemptAt: now - 60000, now, containerStatus: "FINISHED", recentMedia: [], contentMatches: false });
    expect(d.action).toBe("recreate");
    // Já publicado continua ganhando (nunca posta duas vezes).
    expect(decidePublishRecovery({ caption: "nova", attemptAt: now - 60000, now, containerStatus: "PUBLISHED", recentMedia: [], contentMatches: false }).action).toBe(
      "already_published",
    );
  });
});
