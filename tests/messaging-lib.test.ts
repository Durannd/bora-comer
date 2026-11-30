// Camada de provedor de mensagens (lógica pura): parse do update do Telegram, escape do HTML, botões,
// código de vínculo, contato, limites por provedor e o núcleo de roteamento igual para Zap e Telegram.
import { describe, expect, it } from "vitest";
import {
  confirmMessages,
  previewMessages,
  replyMessages,
  routeEvent,
  type Route,
} from "../convex/lib/messaging/core";
import {
  constantTimeEqual,
  deepLink,
  hashLinkCode,
  inlineKeyboard,
  isLinkCodeShape,
  isSafeFilePath,
  isValidWebhookSecret,
  linkCodeUsable,
  newLinkCode,
  ownContactPhone,
  parseUpdate,
  pickPhoto,
  telegramCommand,
  telegramRequests,
  toTelegramHtml,
  verifySecretToken,
  waToTelegramHtml,
} from "../convex/lib/messaging/telegram";
import { inServiceWindow, isMessagingChannel, LIMITS, type InboundEvent, type OutMsg, type Provider } from "../convex/lib/messaging/types";
import { whatsappEvent, whatsappMessages } from "../convex/lib/messaging/whatsapp";
import { graphPayload, replyId } from "../convex/lib/whatsapp";

const CONVEX_ID = "k57c8x9y0z1a2b3c4d5e6f7g8h9j0k1m"; // 32 caracteres, como um Id do Convex
const now = 1_750_000_000_000;

const tgMessage = (extra: Record<string, unknown>, chat: Record<string, unknown> = { id: 42, type: "private" }) => ({
  update_id: 9001,
  message: { message_id: 7, from: { id: 42, is_bot: false }, chat, date: now / 1000, ...extra },
});

describe("telegram: update → evento normalizado", () => {
  it("texto em chat privado", () => {
    expect(parseUpdate(tgMessage({ text: "oi" }))).toEqual({
      provider: "telegram",
      externalUserId: "42",
      chatId: "42",
      messageId: "9001",
      timestamp: now,
      kind: "text",
      payload: { text: "oi" },
    });
  });

  it("grupo, canal, bot e chat diferente do remetente são ignorados", () => {
    expect(parseUpdate(tgMessage({ text: "oi" }, { id: -100, type: "group" }))).toBeNull();
    expect(parseUpdate(tgMessage({ text: "oi" }, { id: 43, type: "private" }))).toBeNull();
    expect(parseUpdate({ update_id: 1, message: { from: { id: 42, is_bot: true }, chat: { id: 42, type: "private" }, text: "x" } })).toBeNull();
    expect(parseUpdate({ update_id: "1", message: {} })).toBeNull();
    expect(parseUpdate({ update_id: 1, edited_message: { text: "x" } })).toBeNull();
  });

  it("callback_query vira botão sem hora (o anti-replay não vale para clique) e com o id do callback", () => {
    const ev = parseUpdate({
      update_id: 5,
      callback_query: { id: "cb1", from: { id: 42 }, message: { chat: { id: 42, type: "private" }, date: 1 }, data: `ok:${CONVEX_ID}` },
    });
    expect(ev).toMatchObject({ kind: "button", timestamp: 0, payload: { replyId: `ok:${CONVEX_ID}`, callbackId: "cb1" } });
  });

  it("voz, foto (maior que cabe), vídeo, documento e contato", () => {
    expect(parseUpdate(tgMessage({ voice: { file_id: "v1", file_size: 900, mime_type: "audio/ogg" } }))?.payload).toMatchObject({
      mediaRef: "v1",
      mimeType: "audio/ogg",
      voice: true,
    });
    const photo = parseUpdate(
      tgMessage({
        caption: "brunch",
        photo: [
          { file_id: "p-s", width: 90, height: 90, file_size: 10 },
          { file_id: "p-m", width: 800, height: 800, file_size: 100 },
          { file_id: "p-g", width: 4000, height: 4000, file_size: 99 * 1024 * 1024 },
        ],
      }),
    );
    expect(photo).toMatchObject({ kind: "image", payload: { mediaRef: "p-m", mimeType: "image/jpeg", caption: "brunch" } });
    expect(parseUpdate(tgMessage({ video: { file_id: "vd", mime_type: "video/mp4" } }))?.kind).toBe("video");
    expect(parseUpdate(tgMessage({ document: { file_id: "d", mime_type: "application/pdf" } }))).toMatchObject({
      kind: "other",
      payload: { rawType: "document" },
    });
    expect(parseUpdate(tgMessage({ contact: { phone_number: "+55 41 99999-0000", user_id: 42 } }))?.payload).toEqual({
      contactPhone: "5541999990000",
      contactUserId: "42",
    });
    expect(pickPhoto([{ file_id: "a", file_size: 50, width: 1, height: 1 }], 10)).toMatchObject({ file_id: "a" });
  });

  it("comandos /start, /sair e /ajuda (com @bot)", () => {
    expect(telegramCommand("/start abc")).toEqual({ cmd: "start", arg: "abc" });
    expect(telegramCommand("/start@BocaBot")).toEqual({ cmd: "start", arg: "" });
    expect(telegramCommand("/sair")).toEqual({ cmd: "sair", arg: "" });
    expect(telegramCommand("/ajuda")?.cmd).toBe("ajuda");
    expect(telegramCommand("start")).toBeNull();
    expect(telegramCommand("/start a b")).toBeNull();
  });
});

describe("telegram: segredo, código e contato", () => {
  it("segredo do webhook em tempo constante, falha fechada", () => {
    expect(verifySecretToken("abc_DEF-1", "abc_DEF-1")).toBe(true);
    expect(verifySecretToken("abc_DEF-2", "abc_DEF-1")).toBe(false);
    expect(verifySecretToken("abc", "abc_DEF-1")).toBe(false);
    expect(verifySecretToken(null, "abc")).toBe(false);
    expect(verifySecretToken("abc", undefined)).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
    expect(isValidWebhookSecret("ok_ok-1")).toBe(true);
    expect(isValidWebhookSecret("tem espaço")).toBe(false);
    expect(isValidWebhookSecret("x".repeat(257))).toBe(false);
  });

  it("código de vínculo: 32 caracteres base64url, uso único, 15 min, só o hash", async () => {
    const code = newLinkCode();
    expect(isLinkCodeShape(code)).toBe(true);
    expect(newLinkCode()).not.toBe(code);
    expect(isLinkCodeShape("curto")).toBe(false);
    expect(isLinkCodeShape(`${"a".repeat(31)}!`)).toBe(false);
    const hash = hashLinkCode(code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashLinkCode(code)).toBe(hash);
    expect(hashLinkCode("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(linkCodeUsable({ expiresAt: now + 1 }, now)).toBe(true);
    expect(linkCodeUsable({ expiresAt: now }, now)).toBe(false);
    expect(linkCodeUsable({ expiresAt: now + 1, usedAt: now - 1 }, now)).toBe(false);
    expect(linkCodeUsable(null, now)).toBe(false);
    expect(deepLink("BocaBot", code)).toBe(`https://t.me/BocaBot?start=${code}`);
  });

  it("contato só vale se for o próprio número", () => {
    const ev = (payload: InboundEvent["payload"]) => ({ kind: "contact" as const, externalUserId: "42", payload });
    expect(ownContactPhone(ev({ contactPhone: "5541999990000", contactUserId: "42" }))).toBe("5541999990000");
    expect(ownContactPhone(ev({ contactPhone: "5541999990000", contactUserId: "43" }))).toBeNull();
    expect(ownContactPhone(ev({ contactPhone: "5541999990000" }))).toBeNull();
    expect(ownContactPhone(ev({ contactPhone: "123", contactUserId: "42" }))).toBeNull();
    expect(ownContactPhone({ kind: "text", externalUserId: "42", payload: { contactPhone: "5541999990000", contactUserId: "42" } })).toBeNull();
  });

  it("caminho do getFile não sai do host do Telegram", () => {
    expect(isSafeFilePath("photos/file_1.jpg")).toBe(true);
    expect(isSafeFilePath("../bot/x")).toBe(false);
    expect(isSafeFilePath("/etc/passwd")).toBe(false);
    expect(isSafeFilePath("https://evil.com/x")).toBe(false);
  });
});

describe("telegram: formatação e botões", () => {
  it("escapa tudo e só cria as nossas tags (nada de markup do modelo)", () => {
    expect(waToTelegramHtml('<a href="x">oi</a> & <b>')).toBe('&lt;a href="x"&gt;oi&lt;/a&gt; &amp; &lt;b&gt;');
    expect(waToTelegramHtml("*Boca*, o _copiloto_ ~velho~")).toBe("<b>Boca</b>, o <i>copiloto</i> <s>velho</s>");
    expect(waToTelegramHtml("GEMINI_API_KEY e snake_case_x")).toBe("GEMINI_API_KEY e snake_case_x");
    expect(waToTelegramHtml("2*3*4")).toBe("2*3*4");
    // Marcação cruzada não vira tag cruzada (o Telegram recusaria).
    expect(waToTelegramHtml("*a _b* c_")).toBe("<b>a _b</b> c_");
    expect(toTelegramHtml("## Título\n**forte** [site](https://x.com)")).toBe("<b>Título</b>\n<b>forte</b> site (https://x.com)");
  });

  it("botões viram inline_keyboard; callback_data acima de 64 bytes não é enviado", () => {
    const ok = replyId({ kind: "confirmar_final", messageId: CONVEX_ID });
    expect(new TextEncoder().encode(ok).length).toBeLessThanOrEqual(64);
    const kb = inlineKeyboard([
      { id: ok, title: "Sim, pode fazer" },
      { id: `x:${"é".repeat(40)}`, title: "grande demais" },
    ]);
    expect(kb).toEqual({ inline_keyboard: [[{ text: "Sim, pode fazer", callback_data: ok }]] });
  });

  it("carrossel vira álbum (sendMediaGroup) com a legenda na 1ª; uma imagem vira sendPhoto", () => {
    const album = telegramRequests("42", { kind: "images", links: ["https://a/1.jpg", "https://a/2.jpg"], caption: "*Post*" });
    expect(album).toEqual([
      {
        method: "sendMediaGroup",
        body: {
          chat_id: "42",
          media: [
            { type: "photo", media: "https://a/1.jpg", caption: "<b>Post</b>", parse_mode: "HTML" },
            { type: "photo", media: "https://a/2.jpg" },
          ],
        },
      },
    ]);
    expect(telegramRequests("42", { kind: "images", links: ["https://a/1.jpg"] })[0].method).toBe("sendPhoto");
    expect(telegramRequests("42", { kind: "video", link: "https://a/v.mp4" })[0]).toMatchObject({
      method: "sendVideo",
      body: { video: "https://a/v.mp4", supports_streaming: true },
    });
    expect(telegramRequests("42", { kind: "contact_request", body: "Oi", button: "📱 Compartilhar" })[0].body.reply_markup).toEqual({
      keyboard: [[{ text: "📱 Compartilhar", request_contact: true }]],
      one_time_keyboard: true,
      resize_keyboard: true,
    });
    expect(telegramRequests("42", { kind: "text", text: "ok", removeKeyboard: true })[0].body.reply_markup).toEqual({ remove_keyboard: true });
  });
});

describe("limites e janela por provedor", () => {
  it("WhatsApp tem janela de 24 h e vídeo até 16 MB; Telegram não tem janela e manda vídeo por URL até 20 MB", () => {
    expect(inServiceWindow("whatsapp", now - 23 * 3600000, now)).toBe(true);
    expect(inServiceWindow("whatsapp", now - 25 * 3600000, now)).toBe(false);
    expect(inServiceWindow("whatsapp", null, now)).toBe(false);
    expect(inServiceWindow("telegram", null, now)).toBe(true);
    expect(LIMITS.whatsapp.maxOutboundVideoBytes).toBe(16 * 1024 * 1024);
    expect(LIMITS.telegram.maxOutboundVideoBytes).toBe(20 * 1024 * 1024);
    expect(LIMITS.whatsapp.maxButtons).toBe(3);
    expect(LIMITS.whatsapp.maxButtonTitle).toBe(20);
    expect(LIMITS.telegram.maxReplyIdBytes).toBe(64);
    expect(isMessagingChannel("telegram")).toBe(true);
    expect(isMessagingChannel("web")).toBe(false);
  });

  it("WhatsApp: carrossel vira uma imagem por mensagem (legenda só na 1ª), como antes", () => {
    const out = whatsappMessages({ kind: "images", links: ["https://a/1", "https://a/2"], caption: "cap" });
    expect(out).toEqual([
      { kind: "image", link: "https://a/1", caption: "cap" },
      { kind: "image", link: "https://a/2" },
    ]);
    expect(graphPayload("5541", out[0])).toMatchObject({ type: "image", image: { link: "https://a/1", caption: "cap" } });
  });
});

// ---------- Núcleo: a mesma conversa no Zap e no Telegram ----------

/** Provedor fake: a mesma intenção escrita do jeito de cada provedor, lida pelo adaptador de cada um. */
const fake: Record<Provider, (step: Step) => InboundEvent> = {
  whatsapp: (step) => {
    const row = { wamid: "wamid.1", phone: "5541999990000", at: now };
    if (step.type === "text") return whatsappEvent({ ...row, type: "text" }, { text: step.text });
    if (step.type === "button")
      return whatsappEvent({ ...row, type: "interactive" }, { replyId: step.id, replyTitle: "x" });
    if (step.type === "photo") return whatsappEvent({ ...row, type: "image" }, { mediaId: "m1", mimeType: "image/jpeg" });
    if (step.type === "audio") return whatsappEvent({ ...row, type: "audio" }, { mediaId: "a1", mimeType: "audio/ogg", voice: true });
    return whatsappEvent({ ...row, type: "sticker" }, {});
  },
  telegram: (step) => {
    const ev =
      step.type === "button"
        ? parseUpdate({ update_id: 1, callback_query: { id: "c", from: { id: 42 }, message: { chat: { id: 42, type: "private" } }, data: step.id } })
        : parseUpdate(
            tgMessage(
              step.type === "text"
                ? { text: step.text }
                : step.type === "photo"
                  ? { photo: [{ file_id: "p", width: 10, height: 10, file_size: 10 }] }
                  : step.type === "audio"
                    ? { voice: { file_id: "v", mime_type: "audio/ogg" } }
                    : { sticker: { file_id: "s" } },
            ),
          );
    return ev!;
  },
};

type Step = { type: "text"; text: string } | { type: "button"; id: string } | { type: "photo" } | { type: "audio" } | { type: "sticker" };

const conversation: Step[] = [
  { type: "text", text: "ajuda" },
  { type: "text", text: "O que estão reclamando?" },
  { type: "text", text: "trocar negócio" },
  { type: "button", id: replyId({ kind: "negocio", businessId: CONVEX_ID }) },
  { type: "button", id: replyId({ kind: "confirmar", messageId: CONVEX_ID }) },
  { type: "button", id: replyId({ kind: "confirmar_final", messageId: CONVEX_ID }) },
  { type: "button", id: replyId({ kind: "cancelar", messageId: CONVEX_ID }) },
  { type: "button", id: replyId({ kind: "aprovar_post", postId: CONVEX_ID }) },
  { type: "button", id: replyId({ kind: "editar_post", postId: CONVEX_ID }) },
  { type: "button", id: "lixo:<script>" },
  { type: "photo" },
  { type: "audio" },
  { type: "sticker" },
];

const routes = (provider: Provider, who: { candidates: number; hasCurrent: boolean }): Route[] =>
  conversation.map((step) => routeEvent(fake[provider](step), who));

describe("núcleo: mesma sequência de mensagens, mesmo comportamento no Zap e no Telegram", () => {
  it("cada passo vai para o mesmo lugar (com um negócio, vários e nenhum)", () => {
    for (const who of [
      { candidates: 1, hasCurrent: true },
      { candidates: 2, hasCurrent: false },
      { candidates: 0, hasCurrent: false },
    ])
      expect(routes("telegram", who)).toEqual(routes("whatsapp", who));
    expect(routes("whatsapp", { candidates: 1, hasCurrent: true }).map((r) => r.type)).toEqual([
      "help",
      "text",
      "ask_business",
      "choose_business",
      "confirm",
      "confirm",
      "confirm",
      "post_decision",
      "edit_post",
      "stale_button", // botão com id que não é nosso: "esse botão não vale mais" (QA-C)
      "media",
      "audio",
      "unsupported",
    ]);
    expect(routes("telegram", { candidates: 0, hasCurrent: false }).every((r) => r.type === "unknown")).toBe(true);
  });

  it("as respostas saem iguais (mesmos textos e ids de botão) nos dois adaptadores", () => {
    const buttonsOf = (provider: Provider, msgs: OutMsg[]) =>
      provider === "whatsapp"
        ? msgs.flatMap(whatsappMessages).flatMap((m) => (m.kind === "buttons" ? m.buttons.map((b) => b.id) : []))
        : msgs
            .flatMap((m) => telegramRequests("42", m))
            .flatMap((r) => ((r.body.reply_markup as { inline_keyboard?: Array<Array<{ callback_data: string }>> })?.inline_keyboard ?? []).flat())
            .map((b) => b.callback_data);
    const reply = (p: Provider) =>
      replyMessages({ content: "Vou anotar.", status: "ok", pending: { label: "Anotar", count: 2, irreversible: true } }, CONVEX_ID, p);
    expect(buttonsOf("telegram", reply("telegram"))).toEqual(buttonsOf("whatsapp", reply("whatsapp")));
    const final = confirmMessages({ ok: true, needsFinal: true, message: "Vai publicar agora." }, { kind: "confirmar", messageId: CONVEX_ID });
    expect(buttonsOf("telegram", final)).toEqual([`fin:${CONVEX_ID}`, `no:${CONVEX_ID}`]);
    const preview = (p: Provider) =>
      previewMessages(
        { canPublish: true, status: "aprovacao", format: "carrossel", title: "Brunch", caption: "c", videoUrl: null, videoTooBig: false, imageUrls: ["https://a/1"] },
        CONVEX_ID,
        "https://site/previa/t",
        p,
      );
    expect(buttonsOf("telegram", preview("telegram"))).toEqual(buttonsOf("whatsapp", preview("whatsapp")));
    expect(previewMessages(
      { canPublish: true, status: "aprovacao", format: "reel", title: "R", caption: "c", videoUrl: "https://v", videoTooBig: true, imageUrls: [] },
      CONVEX_ID,
      "l",
      "telegram",
    ).some((m) => m.kind === "buttons" && m.body.includes("grande para o Telegram"))).toBe(true);
  });
});
