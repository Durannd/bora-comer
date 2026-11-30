// T9 · menos mensagens por evento (lógica pura): texto + cartão juntos, prévia numa mensagem só no
// Telegram, aviso dentro da prévia e o ⬇️ Baixar (botão de link no Telegram, link no texto no WhatsApp).
import { describe, expect, it } from "vitest";
import { leadForPreview, previewMessages, replyMessages, stripCardFiller, type PreviewData } from "../convex/lib/messaging/core";
import { inlineKeyboard, mediaFallback, telegramRequests } from "../convex/lib/messaging/telegram";
import { whatsappMessages } from "../convex/lib/messaging/whatsapp";

const ID = "j57a1b2c3d4e5f6g7h8i9j0k1l2m3n4o";

describe("T9: resposta + cartão numa mensagem", () => {
  const pending = { label: "Anotar no diário: acabou o brioche", count: 1, irreversible: false };
  it("tira a frase que só manda usar os botões e junta o resto no cartão", () => {
    const out = replyMessages({ content: "Anoto que acabou o brioche. Confirme nos botões abaixo.", status: "ok", pending }, ID, "telegram");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "buttons", body: "Anoto que acabou o brioche.\n\n*Confirma?*\nAnotar no diário: acabou o brioche" });
  });
  it("só a pergunta de permissão: sai o cartão sozinho", () => {
    const out = replyMessages({ content: "Posso fazer isso por você? Confirme nos botões abaixo.", status: "ok", pending }, ID, "whatsapp");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "buttons", body: "*Confirma?*\nAnotar no diário: acabou o brioche" });
  });
  it("aprovação: 'Quando publicar X?' some (o cartão já pergunta)", () => {
    const out = replyMessages(
      {
        content: "Quando publicar “Brunch”? Escolha nos botões abaixo.",
        status: "ok",
        pending: { label: "Aprovar “Brunch”: quando publicar?", count: 1, irreversible: false },
        approvalChoice: { suggested: "qui., 17:30", suggestedShort: "qui 17h30", suggestedDayTime: "qui., 17h30" },
      },
      ID,
      "telegram",
    );
    expect(out).toHaveLength(1);
    expect(out[0].kind === "buttons" && out[0].body).toMatch(/^\*Aprovar “Brunch”: quando publicar\?\*/);
  });
  it("WhatsApp: texto que não cabe no corpo do cartão (1024) fica numa mensagem própria", () => {
    const long = `${"Resumo do lote. ".repeat(70)}Confirme nos botões abaixo.`;
    const out = replyMessages({ content: long, status: "ok", pending }, ID, "whatsapp");
    expect(out.map((m) => m.kind)).toEqual(["text", "buttons"]);
    expect(out[0].kind === "text" && out[0].text).toContain("Confirme nos botões abaixo.");
  });
  it("não apaga frase de conteúdo", () => {
    expect(stripCardFiller("O post do brunch sai quinta. Posso aprovar?")).toBe("O post do brunch sai quinta.");
    expect(stripCardFiller("Vou pedir à Nina um carrossel com 3 fotos do brunch, que é o que mais engaja aqui.")).toBe(
      "Vou pedir à Nina um carrossel com 3 fotos do brunch, que é o que mais engaja aqui.",
    );
  });
});

describe("T9: prévia", () => {
  const base: PreviewData = {
    canPublish: true,
    status: "aprovacao",
    format: "reel",
    title: "Reel",
    caption: "Legenda",
    videoUrl: "https://cdn/v.mp4",
    videoTooBig: false,
    imageUrls: [],
    downloadUrls: ["https://cdn/v.mp4"],
  };
  it("Telegram: vídeo com aviso, legenda, link e botões (Aprovar… e ⬇️ Baixar) numa mensagem", () => {
    const out = previewMessages(base, ID, "https://site/previa/t", "telegram", "A Nina terminou: *“Reel”* está na fila. Mando a prévia aqui embaixo.");
    expect(out).toHaveLength(1);
    const [m] = out;
    expect(m.kind).toBe("video");
    if (m.kind !== "video") return;
    expect(m.caption).toMatch(/^A Nina terminou: \*“Reel”\* está na fila\.\n\n\*Reel\*\n\nLegenda\n\n👀 Prévia completa/);
    expect(m.buttons?.map((b) => b.title)).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar", "⬇️ Baixar vídeo"]);
    const [req] = telegramRequests("42", m);
    expect(req.method).toBe("sendVideo");
    const kb = (req.body.reply_markup as { inline_keyboard: Array<Array<{ text: string; url?: string; callback_data?: string }>> }).inline_keyboard;
    expect(kb.at(-1)).toEqual([{ text: "⬇️ Baixar vídeo", url: "https://cdn/v.mp4" }]);
  });
  it("Telegram: legenda que não cabe → mídia + cartão (o aviso e o link no cartão)", () => {
    const out = previewMessages({ ...base, caption: "x".repeat(1000) }, ID, "l", "telegram", "Aviso.");
    expect(out.map((m) => m.kind)).toEqual(["video", "buttons"]);
    expect(out[1].kind === "buttons" && out[1].body).toMatch(/^Aviso\.\n\n👀/);
  });
  it("carrossel: álbum + um cartão com os ⬇️ de cada imagem", () => {
    const urls = ["https://s/1.jpg", "https://s/2.jpg", "https://s/3.jpg"];
    const out = previewMessages({ ...base, format: "carrossel", videoUrl: null, imageUrls: urls, downloadUrls: urls }, ID, "l", "telegram");
    expect(out.map((m) => m.kind)).toEqual(["images", "buttons"]);
    const kb = inlineKeyboard(out[1].kind === "buttons" ? out[1].buttons : []).inline_keyboard;
    expect(kb.at(-1)?.map((b) => b.text)).toEqual(["⬇️ 1", "⬇️ 2", "⬇️ 3"]);
  });
  it("WhatsApp: mídia + cartão; o link de download vai no texto do cartão (sem botão de link)", () => {
    const out = previewMessages(base, ID, "https://site/previa/t", "whatsapp", "Aviso.");
    expect(out.map((m) => m.kind)).toEqual(["video", "buttons"]);
    const card = out[1];
    expect(card.kind === "buttons" && card.body).toContain("⬇️ Baixar o vídeo (Status, TikTok…): https://cdn/v.mp4");
    const graph = whatsappMessages(card);
    expect(graph[0].kind === "buttons" && graph[0].buttons.map((b) => b.title)).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar"]);
  });
  it("aviso sem o 'mando aqui embaixo' (a prévia é a própria mensagem)", () => {
    expect(leadForPreview("A Nina terminou: *X* está na fila de aprovação. Mando a prévia aqui embaixo. Revise o texto.")).toBe(
      "A Nina terminou: *X* está na fila de aprovação. Revise o texto.",
    );
  });
  it("mídia recusada pelo Telegram: o texto de reserva leva os botões", () => {
    const [req] = telegramRequests("42", { kind: "image", link: "https://x/a.jpg", caption: "c", buttons: [{ id: "pub:1", title: "Aprovar" }] });
    expect(mediaFallback(req)?.body.reply_markup).toEqual({ inline_keyboard: [[{ text: "Aprovar", callback_data: "pub:1" }]] });
  });
});
