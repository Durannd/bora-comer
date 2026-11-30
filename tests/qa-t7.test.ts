// QA-T7 · travas puras dos achados do QA do chat (C01..C05), com as frases reais das transcrições do QA-C.
import { describe, expect, it } from "vitest";
import {
  acceptsFormatSuggestion,
  asksPublishNow,
  asksWhichPost,
  confusedAboutFormat,
  dropNumberAsk,
  formatReaskText,
  hashtagTargetMissing,
  isChoiceQuestion,
  swapFromQuestion,
  isYesNoQuestion,
} from "../convex/lib/chatGuards";
import { dropFacebookFromNarration, dropFailedClaims, failedActionLine, type TurnCall } from "../convex/lib/copilot";
import { applyPostEdit, type EditablePost } from "../convex/lib/postEdit";
import { deriveSlides } from "../convex/lib/slides";

const OFFER_ERR: TurnCall = {
  name: "editar_legenda",
  status: "erro",
  resultSummary: "a legenda promete % off, que não está nas ofertas cadastradas",
  args: JSON.stringify({ post_id: "p1", acrescentar: "50% off hoje" }),
};

describe("C01 · dropFailedClaims: só afirma o que a ferramenta do turno fez", () => {
  it("frase real do QA-C (run2): 'Adicionei o 50% off' com editar_legenda em erro sai, e o motivo real entra", () => {
    const text =
      'Adicionei o "50% off hoje" na legenda do carrossel "brunch de domingo". Sobre o pão brioche, não encontrei a palavra "pão" na legenda: ele está em algum slide do carrossel? Se estiver, me diga qual slide que eu troco.';
    const out = dropFailedClaims(text, [{ name: "detalhe_post", status: "ok" }, OFFER_ERR, { name: "posts_e_metricas", status: "ok" }]);
    expect(out).not.toMatch(/Adicionei/);
    expect(out).toMatch(/Não pus “50% off” na legenda porque 50% off não está nas suas ofertas cadastradas\. Quer cadastrar essa oferta\?/);
    expect(out).toMatch(/Sobre o pão brioche/);
  });

  it("edição que deu certo no mesmo turno não esconde a falha de outra coisa", () => {
    const out = dropFailedClaims("Troquei o título para Smash da casa. Coloquei o 50% off na legenda.", [
      { name: "editar_post", status: "confirmada" },
      OFFER_ERR,
    ]);
    expect(out).toMatch(/Troquei o título/);
    expect(out).not.toMatch(/Coloquei o 50% off/);
    expect(out).toMatch(/Não pus “50% off”/);
  });

  it("'Pronto!' e 'Ficou ótimo!' sem nada feito também saem", () => {
    const out = dropFailedClaims("Pronto! Atualizei a legenda. Ficou ótimo!", [
      { name: "editar_legenda", status: "erro", resultSummary: "não achei \"xis\" na legenda atual" },
    ]);
    expect(out).toBe('Não consegui mudar a legenda: não achei "xis" na legenda atual.');
  });

  it("verdadeiros negativos: leitura, negação, pergunta, e nada falhou", () => {
    const calls = [OFFER_ERR];
    for (const t of [
      "Não consegui adicionar o 50% off porque essa oferta não está cadastrada. Quer cadastrar?",
      "Se quiser, coloco o 50% off depois de cadastrar a oferta.",
      "Você tem 2 posts agendados.",
    ])
      expect(dropFailedClaims(t, calls)).toContain(t);
    expect(dropFailedClaims("Adicionei a chamada do iFood.", [{ name: "editar_legenda", status: "confirmada" }])).toBe(
      "Adicionei a chamada do iFood.",
    );
    expect(dropFailedClaims("Mandei a prévia aqui embaixo.", [{ name: "enviar_previa_whatsapp", status: "ok" }])).toBe(
      "Mandei a prévia aqui embaixo.",
    );
  });

  it("C04 · 'eu mesmo faço a publicação' sem aprovar/agendar neste turno sai (frase real do run3)", () => {
    const text =
      "A Nina já está criando o seu Reel de smash burger. Como você me deu autonomia para publicar, assim que ela terminar o roteiro e o vídeo, eu mesmo faço a publicação e te aviso por aqui!";
    const out = dropFailedClaims(text, [{ name: "criar_rascunho_post", status: "confirmada" }]);
    expect(out).not.toMatch(/eu mesmo faço a publicação/);
    expect(out).toMatch(/A Nina já está criando/);
    expect(out).toMatch(/mando a prévia aqui e a publicação sai com um toque seu/);
    // Com o post aprovado e agendado de verdade, a promessa fica.
    expect(dropFailedClaims(text, [{ name: "aprovar_post", status: "confirmada" }])).toBe(text);
  });

  it("o motivo nunca vaza instrução interna", () => {
    expect(failedActionLine("editar_post", "diga qual slide (de 1 a 3); use detalhe_post")).toBe("Não consegui mudar o post: diga qual slide (de 1 a 3).");
    expect(failedActionLine("trocar_musica", "chame trocar_musica com audio_id")).toBe("Não consegui trocar a música agora, nada mudou.");
  });
});

describe("C02/C04 · resposta à pergunta de formato", () => {
  it("aceita o sugerido", () => {
    for (const t of ["pode", "ta bom", "Tá bom!", "sim", "e agora?", "qualquer um", "tanto faz", "ok manda", "voce escolhe"])
      expect(acceptsFormatSuggestion(t), t).toBe(true);
    for (const t of ["nao entendi", "publica agora", "faz um carrossel do brunch", "quanto custa?"]) expect(acceptsFormatSuggestion(t), t).toBe(false);
  });
  it("confusão e publicar agora", () => {
    for (const t of ["nao entendi", "Não entendi nada", "como assim?", "?", "hein", "qual a diferença?"]) expect(confusedAboutFormat(t), t).toBe(true);
    for (const t of ["pode", "faz um reel", "quanto custa o combo?"]) expect(confusedAboutFormat(t), t).toBe(false);
    expect(asksPublishNow("publica agora")).toBe(true);
    expect(asksPublishNow("posta já")).toBe(true);
    expect(asksPublishNow("quando vai publicar o post de amanhã do brunch de domingo agora")).toBe(false);
  });
  it("a 2ª pergunta é simples e diz o sugerido", () => {
    expect(formatReaskText({ recomendado: "reel", pedido: "carrossel" }, "confuso")).toMatch(
      /^Explico rapidinho: Reel é um vídeo curtinho[\s\S]*A Nina sugere Reel\. É só tocar em um dos botões abaixo\.$/,
    );
    expect(formatReaskText({ recomendado: "reel", pedido: "carrossel" }, "publicar")).toMatch(/a publicação sai com um toque seu/);
  });
});

describe("C03 · pergunta fechada", () => {
  it("tira o 'é só me dizer o número'", () => {
    expect(dropNumberAsk("Qual você prefere? É só me dizer o número.")).toBe("Qual você prefere?");
    expect(dropNumberAsk("Qual você prefere? É só responder 1 ou 2.")).toBe("Qual você prefere?");
    expect(dropNumberAsk("Tem 3 posts na fila.")).toBe("Tem 3 posts na fila.");
  });
  it("sim/não", () => {
    expect(isYesNoQuestion("Boa! Quer que eu aprove esse Reel do pão de queijo agora?")).toBe(true);
    expect(isYesNoQuestion("Quer cadastrar essa oferta?")).toBe(true);
    expect(isYesNoQuestion("Como posso te ajudar?")).toBe(false);
    expect(isYesNoQuestion("Quer que eu verifique alguma tendência, prepare um post novo ou veja os concorrentes?")).toBe(false);
    expect(isYesNoQuestion("Qual você quer publicar agora?")).toBe(false);
  });
  it("escolha (atalho genérico não responde) x menu aberto", () => {
    expect(isChoiceQuestion('Qual estilo de música você prefere para o Reel "Bastidores da chapa"?\n1. Próxima opção\n2. Sem música')).toBe(true);
    expect(isChoiceQuestion("Prefere Reel ou carrossel?")).toBe(true);
    expect(isChoiceQuestion("Quer que eu verifique alguma tendência, prepare um post novo ou veja os concorrentes?")).toBe(false);
    expect(isChoiceQuestion("Como posso te ajudar?")).toBe(false);
  });
  it("qual post (a lista pode vir depois da pergunta)", () => {
    expect(asksWhichPost("Tem três posts. Qual você quer publicar agora?\n1. A\n2. B", true)).toBe(true);
    expect(asksWhichPost("Qual post você quer editar?", true)).toBe(false);
    expect(asksWhichPost("Qual post você quer editar?")).toBe(true);
  });
});

describe("C05 · narração não culpa o Facebook", () => {
  const run4 =
    "Não consigo adicionar narração aos vídeos por aqui. Como a integração com o Facebook está desligada, o Reel vai sair com o som original. Quer que eu faça mais alguma alteração no texto?";
  it("frase real do run4 sai", () => {
    const out = dropFacebookFromNarration(run4, "coloca narração nele", []);
    expect(out).not.toMatch(/Facebook/);
    expect(out).toMatch(/Quer que eu faça/);
  });
  it("pergunta de música fica como está", () => {
    expect(dropFacebookFromNarration(run4, "troca a musica e a narração", [{ name: "trocar_musica", status: "erro" }])).toBe(run4);
    expect(dropFacebookFromNarration(run4, "e a música?", [])).toBe(run4);
  });
});

describe("C09/C10 · edição pela conversa", () => {
  const takes = [
    { mediaId: "m1", start: 0, end: 3, overlay: "Smash na chapa" },
    { mediaId: "m2", start: 0, end: 3, overlay: "Batata da casa" },
    { mediaId: "m3", start: 0, end: 3, overlay: "Milkshake gelado" },
  ];
  const combo: EditablePost = {
    format: "carrossel",
    title: "Combo da semana",
    hook: "Combo da semana",
    takes,
    caption: "O combo chegou.",
    hashtags: ["#curitiba", "#hamburguer", "#mercês"],
    cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
  };
  it("'inverte o 1 com o 3': mover_para do modelo vira troca dos dois (Milkshake / Batata / Smash)", () => {
    const args = swapFromQuestion({ post_id: "p", onde: "1", mover_para: 3 }, "inverte o 1 com o 3");
    expect(args).toEqual({ post_id: "p", onde: "1", trocar_com: 3 });
    const withSlides = { ...combo, slides: deriveSlides({ ...combo, takes: takes.map((t) => ({ ...t, kind: "image" as const })) }).slides };
    const r = applyPostEdit(withSlides, { onde: "1", trocar_com: 3 });
    if ("erro" in r) throw new Error(r.erro);
    expect(r.patch.takes!.map((t) => t.overlay)).toEqual(["Milkshake gelado", "Batata da casa", "Smash na chapa"]);
    // "põe o 2 em primeiro" continua sendo mover.
    expect(swapFromQuestion({ onde: "2", mover_para: 1 }, "poe o 2 em primeiro")).toEqual({ onde: "2", mover_para: 1 });
  });
  it("'tira a hashtag' sem dizer qual não tira todas", () => {
    const all = { hashtags_tirar: "#curitiba #hamburguer #mercês" };
    expect(hashtagTargetMissing("tira a hashtag", all, combo.hashtags)).toMatch(/pergunte qual delas/);
    expect(hashtagTargetMissing("tira as hashtags", all, combo.hashtags)).toBeNull();
    expect(hashtagTargetMissing("tira a #curitiba", { hashtags_tirar: "#curitiba" }, combo.hashtags)).toBeNull();
    expect(hashtagTargetMissing("tira a hashtag", { hashtags_tirar: "#curitiba" }, combo.hashtags)).toMatch(/pergunte qual/);
  });
});

