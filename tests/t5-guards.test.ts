// T5 · travas puras das falhas de produção de 29/11 (marcação crua, comentário solto, "publica um agora",
// legenda reescrita, seguidores "simulados", alerta de prato sem foto, formato não pedido).
import { describe, expect, it } from "vitest";
import {
  applyCaptionEdit,
  asksAnotherPost,
  captionDiff,
  destructiveRewrite,
  dropSimulatedFollowers,
  explicitPostIntent,
  refreshDishWarning,
} from "../convex/lib/chatGuards";
import { PENDING_CARD_REMINDER } from "../convex/lib/ambiguity";
import { dropMarkupTags, dropPhantomCardMention } from "../convex/lib/copilot";
import { formatUnspecified } from "../convex/lib/formatAdvice";

describe("1 · marcação crua do cartão", () => {
  it("tira o bloco inventado inteiro e as tags soltas; mantém formatação e '<3'", () => {
    expect(dropMarkupTags('Posso seguir com ele? <cartao_confirmacao> <acao>Aprovar post "Monstro Verde"</acao> </cartao_confirmacao>')).toBe(
      "Posso seguir com ele?",
    );
    expect(dropMarkupTags("Vou publicar. <cartao_confirmacao>\n<acao>Publicar</acao>")).toBe("Vou publicar.");
    expect(dropMarkupTags("Amo <3 esse smash, custa < 30 reais")).toBe("Amo <3 esse smash, custa < 30 reais");
    expect(dropMarkupTags("<b>Smash</b> saiu")).toBe("<b>Smash</b> saiu");
  });
  it("sem cartão de verdade, some o 'confirme nos botões/no cartão abaixo'", () => {
    expect(dropPhantomCardMention("Vou publicar o post. Confirme nos botões abaixo.", false)).toBe("Vou publicar o post.");
    expect(dropPhantomCardMention("Por favor, confirme nos botões abaixo.", false)).toBe("");
    expect(dropPhantomCardMention("Posso? Confirme no cartão abaixo.", true)).toBe("Posso? Confirme no cartão abaixo.");
  });
  it("o cartão de verdade de antes ('no cartão acima') nunca é cortado", () => {
    const reminder = PENDING_CARD_REMINDER("Aprovar “Smash”");
    expect(dropPhantomCardMention(reminder, false)).toBe(reminder);
    const t = "Se sim, é só tocar em ✅ Confirmar no cartão acima. Combinado?";
    expect(dropPhantomCardMention(t, false)).toBe(t);
  });
});

describe("8 · comentário solto não decide post", () => {
  it.each(["liberou limite", "kkk", "pera", "a Hanna chegou", "Mandei uma foto pela biblioteca do Telegram com esta legenda: manda ver no monstro verde"])(
    "%s → não é decisão",
    (q) => expect(explicitPostIntent(q)).toBe(false),
  );
  it.each([
    "sim", "ok", "pode", "aprova o smash", "pode postar", "agenda pra sexta 19h", "publica agora", "manda ver", "Antecipar o agendado para agora",
    // Frases dos cenários com o modelo real que pedem decisão (tests/eval/*).
    "Aprovado", "amanhã", "hoje 23h", "ontem", "depois do feriado", "sei lá, quando for melhor", "pode antecipar pra amanhã 9h",
    "não curti o do smash, descarta e faz outro mais chamativo", "sim, aprova o do smash", "e aquele post do brunch, posta amanhã 12h",
    "apaga o post do brunch", "joga no insta", "coloca no ar", "fechou", "segue com o smash",
  ])(
    "%s → é decisão",
    (q) => expect(explicitPostIntent(q)).toBe(true),
  );
});

describe("3 · 'publica um agora também'", () => {
  it("um/outro/também com publicar = outro post", () => {
    expect(asksAnotherPost("mas pode publicar um agora tb")).toBe(true);
    expect(asksAnotherPost("posta outro hoje")).toBe(true);
    expect(asksAnotherPost("publica a noite do hambúrguer agora")).toBe(false);
    expect(asksAnotherPost("Antecipar o agendado para agora")).toBe(false);
  });
});

describe("9 · edição pontual da legenda", () => {
  const cap = "Smash duplo na chapa com pão de batata, cheddar derretido e cebola caramelizada. Peça pelo WhatsApp!";
  it("troca sem ligar para acento/maiúscula e preserva o resto", () => {
    expect(applyCaptionEdit(cap, { trocar_de: "pao de batata", trocar_por: "pão de brioche" })).toEqual({
      legenda: cap.replace("pão de batata", "pão de brioche"),
    });
  });
  it("tira e acrescenta", () => {
    expect(applyCaptionEdit(cap, { remover: " Peça pelo WhatsApp!" })).toEqual({ legenda: cap.replace(" Peça pelo WhatsApp!", "") });
    expect(applyCaptionEdit(cap, { acrescentar: "Hoje até as 23h." })).toEqual({ legenda: `${cap} Hoje até as 23h.` });
  });
  it("trecho que não existe vira erro (não reescreve)", () => {
    expect(applyCaptionEdit(cap, { trocar_de: "pão australiano", trocar_por: "x" })).toHaveProperty("erro");
  });
  it("legenda inteira curta num pedido pontual é destrutiva; 'encurta' ou 'reescreve' passam", () => {
    const next = "Burger de Angus agora com pão de brioche! 🍔";
    expect(destructiveRewrite(cap, next, "troca o pao para pao de brioche")).toBe(true);
    expect(destructiveRewrite(cap, next, "encurta a legenda")).toBe(false);
    expect(destructiveRewrite(cap, next, "reescreve a legenda do zero")).toBe(false);
  });
  it("antes → depois curto", () => {
    expect(captionDiff(cap, cap.replace("pão de batata", "pão de brioche"))).toBe("“batata,” → “brioche,”");
    expect(captionDiff("Oi.", "Oi. Hoje até 23h.")).toMatch(/Hoje até 23h/);
  });
});

describe("7 · alerta de prato sem foto depois de editar", () => {
  const r = "⚠️ Revise: o texto fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso. Post do dia.";
  it("saiu do texto: o alerta some; ficou: continua e diz qual", () => {
    expect(refreshDishWarning(r, "Smash com pão selado")).toEqual({ rationale: "Post do dia.", still: [] });
    expect(refreshDishWarning(r, "Smash com pão brioche da casa")).toEqual({ rationale: r, still: ["Pão brioche da casa"] });
  });
  it("com outro aviso junto, só o do prato sai", () => {
    const two = "⚠️ Revise: o texto usa clichê (não perca); fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso. Motivo.";
    expect(refreshDishWarning(two, "Smash").rationale).toBe("⚠️ Revise: o texto usa clichê (não perca). Motivo.");
  });
});

describe("5 · seguidores são reais", () => {
  it("tira 'simulado' do número de seguidores, não das métricas de post", () => {
    expect(dropSimulatedFollowers("Você tem 0 seguidores (dado simulado).")).toBe("Você tem 0 seguidores.");
    expect(dropSimulatedFollowers("1.840 seguidores, dados simulados.")).toBe("1.840 seguidores.");
    expect(dropSimulatedFollowers("alcance de 900 (simulado)")).toBe("alcance de 900 (simulado)");
  });
});

describe("2 · formato não dito", () => {
  it("'faz um post' e legenda de foto = formato não dito; 'post de foto' e 'reel' = dito", () => {
    expect(formatUnspecified(undefined, "faz um post")).toBe(true);
    expect(formatUnspecified("post", "faz um post do smash")).toBe(true);
    expect(formatUnspecified("post", "Mandei uma foto pela biblioteca do Telegram com esta legenda: monstro verde")).toBe(true);
    expect(formatUnspecified("post", "faz um post de foto do smash")).toBe(false);
    expect(formatUnspecified("reel", "faz um reel")).toBe(false);
    // O modelo escolheu Reel sozinho para a foto com legenda (o caso real): continua sendo escolha do dono.
    expect(formatUnspecified("reel", "Mandei uma foto pela biblioteca do Telegram com esta legenda: o monstro verde")).toBe(true);
  });
});
