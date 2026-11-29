// QA-B: travas puras de mensagens ambíguas (convex/lib/ambiguity) e as alegações sem respaldo.
import { describe, expect, it } from "vitest";
import {
  ambiguousBatchQuestion,
  ensureCardAsk,
  isBareConfirm,
  isBareNegative,
  isVagueMessage,
  lastTurnLine,
  shownInText,
} from "../convex/lib/ambiguity";
import { dropPrematureDone, dropUnbackedDone, UNBACKED_DONE_MESSAGE } from "../convex/lib/copilot";

describe("mensagem vaga / confirmação / negação soltas", () => {
  it("vagas não forçam ferramenta; pedidos claros sim", () => {
    for (const t of ["oi", "Bom dia!!", "?", "kkkk", "ok", "isso", "faz aí", "👍", "..."]) expect(isVagueMessage(t), t).toBe(true);
    for (const t of ["aprova o smash", "aprova", "como tão as avaliações?", "Aprovado", "posta no tiktok"])
      expect(isVagueMessage(t), t).toBe(false);
  });
  it("confirmação e negação soltas", () => {
    for (const t of ["sim", "Sim!", "pode", "aprova", "👍", "manda ver"]) expect(isBareConfirm(t), t).toBe(true);
    for (const t of ["sim, o segundo", "aprova o primeiro", "os dois"]) expect(isBareConfirm(t), t).toBe(false);
    for (const t of ["não", "nao", "Para!", "deixa pra lá"]) expect(isBareNegative(t), t).toBe(true);
    expect(isBareNegative("não, o outro")).toBe(false);
  });
});

describe("lote ambíguo vira pergunta numerada", () => {
  const labels = ["Aprovar “A”", "Aprovar “B”", "Aprovar “C”"];
  it('"aprova" com 3 propostas e sem oferta do lote → pergunta', () => {
    const q = ambiguousBatchQuestion("aprova", "Tem 3 esperando: 1. A 2. B 3. C. Quer ver algum?", labels)!;
    expect(q).toMatch(/^Qual deles\?\n1\. Aprovar “A”\n2\. Aprovar “B”\n3\. Aprovar “C”/);
  });
  it('a última resposta ofereceu "todos" / pedido explícito / uma proposta só → segue', () => {
    expect(ambiguousBatchQuestion("sim", "Aprovo os 3?", labels)).toBeNull();
    expect(ambiguousBatchQuestion("aprova todos", "Tem 3", labels)).toBeNull();
    expect(ambiguousBatchQuestion("sim", "Peço o reel?", labels.slice(0, 1))).toBeNull();
  });
});

describe("o que a última resposta mostrou", () => {
  const posts = [
    { id: "p1", title: "Smash da semana" },
    { id: "p2", title: "Batata rústica" },
    { id: "p3", title: "Milkshake de Natal" },
  ];
  it("posts citados na ordem do texto, sem acento importar", () => {
    const shown = shownInText("1. Milkshake de natal\n2. Batata rustica", posts);
    expect(shown.map((s) => s.id)).toEqual(["p3", "p2"]);
    expect(lastTurnLine(shown)).toContain("1. Milkshake de Natal (post_id=p3); 2. Batata rústica (post_id=p2)");
  });
  it("cartão esperando: sim → botão; não → nada (nunca rejeitar_post)", () => {
    const line = lastTurnLine([], { label: "Aprovar “Smash”", state: "esperando" })!;
    expect(line).toMatch(/ESPERANDO/);
    expect(line).toMatch(/não chame rejeitar_post/);
    expect(lastTurnLine([], { label: "X", state: "recusada" })).toMatch(/cancelado/);
    expect(lastTurnLine([])).toBeUndefined();
  });
});

describe("cartão sem pergunta e alegações", () => {
  it("resposta com cartão que não pergunta ganha o pedido de confirmação", () => {
    expect(ensureCardAsk("Assim que ela terminar, o post aparece aqui.", true)).toMatch(/Confirme no cartão abaixo\.$/);
    expect(ensureCardAsk("Posso pedir à Nina?", true)).toBe("Posso pedir à Nina?");
    expect(ensureCardAsk("Oi!", false)).toBe("Oi!");
  });
  it('"sim" sem escrita não diz que aprovou (título entre o post e o verbo)', () => {
    expect(dropUnbackedDone('O post "Smash da semana" foi aprovado e agendado.', "sim")).toBe(UNBACKED_DONE_MESSAGE);
    expect(dropUnbackedDone("O post foi aprovado?", "como tá o post?")).toBe("O post foi aprovado?");
  });
  it('"Já salvei o seu PIX" e "Entendido, rejeitei" saem com o cartão esperando', () => {
    expect(dropPrematureDone("Não consigo editar a bio. Já salvei o seu PIX na base.", true)).toBe("Não consigo editar a bio.");
    expect(dropPrematureDone("Entendido, rejeitei o post. Confirme no cartão abaixo.", true)).toBe("Confirme no cartão abaixo.");
  });
});

describe("alegações com cartão esperando (2ª rodada do eval)", () => {
  it('"Aprovado!", "Anotado no diário…" e "mas salvei" saem', () => {
    expect(dropPrematureDone("Aprovado! Confirme no cartão abaixo, por favor.", true)).toBe("Confirme no cartão abaixo, por favor.");
    expect(dropPrematureDone("Anotado no diário que o pão acabou. Posso aprovar o Smash?", true)).toBe("Posso aprovar o Smash?");
    expect(dropPrematureDone("Não consigo editar a bio, mas salvei sua chave Pix aqui. Quer um post?", true)).toBe("Quer um post?");
    // Parágrafo seguinte (a resposta de leitura) fica.
    expect(dropPrematureDone("Anotado no diário que o pão acabou.\n\nSua nota média é 3,7.", true)).toBe("Sua nota média é 3,7.");
    // Sem cartão, frase de leitura fica.
    expect(dropPrematureDone("Agendado para quarta às 19h.", false)).toBe("Agendado para quarta às 19h.");
  });
});
