// T4 · botões de sugestão: regra por contexto, permissões, limites dos provedores e clique virando mensagem.
import { describe, expect, it } from "vitest";
import { replyMessages, routeEvent } from "../convex/lib/messaging/core";
import { SUGGESTIONS, suggestionKeyOf, suggestionsFor, type SuggestionState } from "../convex/lib/suggestions";
import { parseReplyId, replyId } from "../convex/lib/whatsapp";

const base: SuggestionState = { role: "dono", pendingPosts: 0, scheduled: false, unansweredReviews: 0, toolNames: [], question: "oi" };

describe("sugestões por contexto", () => {
  it("posts esperando OK vêm primeiro quando o assunto é post", () => {
    expect(suggestionsFor({ ...base, pendingPosts: 2, scheduled: true, toolNames: ["posts_e_metricas"], question: "como tão meus posts?" })).toEqual([
      "fila",
      "agendado",
      "horario",
    ]);
  });
  it("avaliações sem resposta puxam Responder quando o assunto é avaliação", () => {
    const out = suggestionsFor({ ...base, unansweredReviews: 3, toolNames: ["buscar_avaliacoes"], question: "o que tão falando de mim?" });
    expect(out[0]).toBe("responder");
    expect(out).not.toContain("avaliacoes"); // acabou de ver
  });
  it("sem nada pendente: o básico (2 a 3)", () => {
    const out = suggestionsFor(base);
    expect(out.length).toBeGreaterThanOrEqual(2);
    expect(out.length).toBeLessThanOrEqual(3);
  });
  it("não sugere o que acabou de fazer ou pedir", () => {
    expect(suggestionsFor({ ...base, toolNames: ["criar_rascunho_post"], question: "faz um reel do smash" })).not.toEqual(
      expect.arrayContaining(["reel"]),
    );
    expect(suggestionsFor({ ...base, toolNames: ["criar_rascunho_post"] })).not.toContain("post_hoje");
    expect(suggestionsFor({ ...base, question: "como estão meus números?" })).not.toContain("numeros");
  });
});

describe("sugestões respeitam o papel", () => {
  it("só leitura não recebe criar, publicar nem responder", () => {
    const out = suggestionsFor({ ...base, role: "leitura", pendingPosts: 3, unansweredReviews: 4, toolNames: ["posts_e_metricas"] });
    expect(out.length).toBeGreaterThanOrEqual(2);
    for (const k of out) expect(["conteudo_criar", "conteudo_publicar", "avaliacoes_responder"]).not.toContain(SUGGESTIONS[k].cap);
  });
  it("atendimento responde avaliação, mas não cria post", () => {
    const out = suggestionsFor({ ...base, role: "atendimento", unansweredReviews: 2 });
    expect(out).toContain("responder");
    expect(out).not.toContain("reel");
    expect(out).not.toContain("post_hoje");
  });
});

describe("limites dos provedores", () => {
  it("título do WhatsApp até 20 caracteres; id do botão curto e mapeado (nunca o texto)", () => {
    for (const [k, s] of Object.entries(SUGGESTIONS)) {
      expect(s.short.length, k).toBeLessThanOrEqual(20);
      expect(s.text.length, k).toBeLessThanOrEqual(40);
      const id = replyId({ kind: "sugestao", key: k });
      expect(new TextEncoder().encode(id).length).toBeLessThanOrEqual(64);
      expect(id).toBe(`sg:${k}`);
      expect(suggestionKeyOf(s.text)).toBe(k);
    }
  });

  it("resposta sem botão ganha as sugestões; WhatsApp com até 3 e título curto", () => {
    const data = { content: "Sua nota está em 4,3.", status: "ok", pending: null, suggestions: ["fila", "numeros", "reel", "hoje"] };
    const tg = replyMessages(data, "m", "telegram");
    expect(tg).toEqual([
      {
        kind: "buttons",
        body: "Sua nota está em 4,3.",
        buttons: [
          { id: "sg:fila", title: "Ver posts esperando meu OK" },
          { id: "sg:numeros", title: "Como estão meus números?" },
          { id: "sg:reel", title: "Criar um Reel" },
        ],
      },
    ]);
    const wa = replyMessages(data, "m", "whatsapp");
    expect(wa[0].kind === "buttons" && wa[0].buttons.map((b) => b.title)).toEqual(["Posts esperando OK", "Meus números", "Criar um Reel"]);
  });

  it("mensagem com cartão não ganha sugestão; menos de 2 também não", () => {
    const pending = { label: "Rejeitar o Smash", count: 1, irreversible: false };
    const withCard = replyMessages({ content: "Posso?", status: "ok", pending, suggestions: ["fila", "reel"] }, "m", "telegram");
    expect(withCard.flatMap((m) => (m.kind === "buttons" ? m.buttons.map((b) => b.id) : []))).toEqual(["ok:m", "no:m"]);
    expect(replyMessages({ content: "Oi", status: "ok", pending: null, suggestions: ["fila"] }, "m", "telegram")).toEqual([{ kind: "text", text: "Oi" }]);
  });
});

describe("clique na sugestão", () => {
  const click = (replyIdRaw: string) =>
    routeEvent({ kind: "button", payload: { replyId: replyIdRaw } } as Parameters<typeof routeEvent>[0], { candidates: 1, hasCurrent: true });
  it("vira a mensagem do dono com o texto da sugestão", () => {
    expect(click("sg:reel")).toEqual({ type: "text", text: "Criar um Reel" });
  });
  it("chave desconhecida é botão velho (nunca texto livre)", () => {
    expect(parseReplyId("sg:apaga_tudo")).toBeNull();
    expect(click("sg:apaga_tudo")).toEqual({ type: "stale_button" });
  });
});
