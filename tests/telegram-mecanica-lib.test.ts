// QA-C · Pontos de falha da mecânica do Telegram (parte pura): cada `describe` é um item do checklist
// (Bot API: https://core.telegram.org/bots/api). "passa" = já estava certo e o teste fixa o comportamento;
// "corrigido" = quebrava antes desta frente. A parte com banco/rede está em telegram-mecanica-e2e.test.ts.
import { describe, expect, it } from "vitest";
import { previewMessages, routeEvent, type PreviewData } from "../convex/lib/messaging/core";
import {
  BOT_COMMANDS,
  inlineKeyboard,
  isBlocked403,
  isFileTooBig,
  isHarmless400,
  isSlashCommand,
  mediaFallback,
  parseChatMember,
  parseUpdate,
  retryDelayMs,
  stripMarkup,
  telegramCommand,
  telegramRequests,
  waToTelegramHtml,
} from "../convex/lib/messaging/telegram";
import { utf8Bytes } from "../convex/lib/messaging/types";
import { whatsappMessages } from "../convex/lib/messaging/whatsapp";
import { replyId } from "../convex/lib/whatsapp";

const ME = 42;
const msg = (extra: Record<string, unknown>, chat: Record<string, unknown> = { id: ME, type: "private" }) => ({
  update_id: 1,
  message: { message_id: 1, from: { id: ME, is_bot: false }, chat, date: 1, ...extra },
});
const who = { candidates: 1, hasCurrent: true };
const routeOf = (body: unknown) => {
  const e = parseUpdate(body);
  return e ? routeEvent(e, who).type : null;
};

describe("webhook · update desconhecido ou de tipo que não tratamos (passa + corrigido)", () => {
  it("edição, canal, enquete solta, reação, my_chat_member e corpo vazio: sem evento (200 e silêncio)", () => {
    for (const body of [
      { update_id: 1, edited_message: msg({ text: "oi" }).message },
      { update_id: 1, channel_post: { message_id: 1, chat: { id: -100, type: "channel" }, date: 1, text: "x" } },
      { update_id: 1, poll: { id: "p", question: "?" } },
      { update_id: 1, message_reaction: { chat: { id: ME, type: "private" } } },
      { update_id: 1, my_chat_member: { chat: { id: ME, type: "private" } } },
      {},
      null,
      "lixo",
    ])
      expect(parseUpdate(body)).toBeNull();
  });

  it("sticker, localização, enquete e dado: resposta útil (\"entendo texto, áudio, fotos e vídeos\")", () => {
    for (const extra of [{ sticker: { file_id: "s" } }, { location: { latitude: 1, longitude: 2 } }, { poll: { id: "p" } }, { dice: { value: 3 } }])
      expect(routeOf(msg(extra))).toBe("unsupported");
  });

  it("corrigido: GIF (animation + document video/mp4) não entra na biblioteca como vídeo", () => {
    const gif = msg({ animation: { file_id: "a", mime_type: "video/mp4" }, document: { file_id: "a", mime_type: "video/mp4" } });
    expect(parseUpdate(gif)).toMatchObject({ kind: "other", payload: { rawType: "animation" } });
    expect(routeOf(gif)).toBe("unsupported");
  });

  it("corrigido: mensagem de serviço (fixada, permissão do web app) é silêncio, não \"não entendi\"", () => {
    expect(routeOf(msg({ pinned_message: { message_id: 2 } }))).toBe("ignore");
    expect(routeOf(msg({ write_access_allowed: {} }))).toBe("ignore");
  });

  it("encaminhada e reply: valem como texto da própria pessoa", () => {
    expect(routeOf(msg({ text: "olha isso", forward_origin: { type: "user", date: 1 } }))).toBe("text");
    expect(routeOf(msg({ text: "e esse?", reply_to_message: { message_id: 9, text: "antes" } }))).toBe("text");
  });

  it("corrigido: callback com data inválida/cortada (cartão antigo) → \"esse botão não vale mais\"", () => {
    const cb = (data?: string) => ({
      update_id: 2,
      callback_query: { id: "c1", from: { id: ME }, message: { message_id: 1, chat: { id: ME, type: "private" }, date: 0 }, ...(data ? { data } : {}) },
    });
    expect(routeOf(cb())).toBe("stale_button");
    expect(routeOf(cb("velho:formato-antigo"))).toBe("stale_button");
    expect(routeOf(cb(`ok:${"x".repeat(80)}`))).toBe("stale_button");
  });

  it("contato de outra pessoa chega como contato (o vínculo confere user_id === from.id)", () => {
    expect(parseUpdate(msg({ contact: { phone_number: "+55 41 9999-0000", user_id: 7 } }))).toMatchObject({
      kind: "contact",
      payload: { contactUserId: "7" },
    });
  });
});

describe("bot adicionado a GRUPO (passa + corrigido)", () => {
  it("mensagem e clique em grupo/supergrupo são ignorados, inclusive de quem é membro do negócio", () => {
    expect(parseUpdate(msg({ text: "/start abc" }, { id: -55, type: "group" }))).toBeNull();
    expect(parseUpdate(msg({ text: "quanto vendi?" }, { id: -55, type: "supergroup" }))).toBeNull();
    // Outra pessoa num chat cujo id é o de um membro (não é privado dela): ignorado.
    expect(parseUpdate({ update_id: 3, message: { message_id: 1, from: { id: 7 }, chat: { id: ME, type: "private" }, date: 1, text: "x" } })).toBeNull();
    expect(
      parseUpdate({ update_id: 4, callback_query: { id: "c", from: { id: ME }, message: { chat: { id: -55, type: "group" } }, data: "ok:x" } }),
    ).toBeNull();
  });

  it("corrigido: my_chat_member — posto em grupo, bloqueado e desbloqueado no privado", () => {
    const cm = (chat: Record<string, unknown>, status: string, from = ME) => ({
      update_id: 10,
      my_chat_member: { chat, from: { id: from }, date: 1, old_chat_member: { status: "left" }, new_chat_member: { status } },
    });
    expect(parseChatMember(cm({ id: -55, type: "group" }, "member"))).toEqual({ kind: "group_added", updateId: "10", chatId: "-55", byUserId: "42" });
    expect(parseChatMember(cm({ id: -56, type: "supergroup" }, "administrator"))?.kind).toBe("group_added");
    expect(parseChatMember(cm({ id: -55, type: "group" }, "left"))).toBeNull();
    expect(parseChatMember(cm({ id: ME, type: "private" }, "kicked"))).toEqual({ kind: "blocked", updateId: "10", tgUserId: "42" });
    expect(parseChatMember(cm({ id: ME, type: "private" }, "member"))?.kind).toBe("unblocked");
    expect(parseChatMember(cm({ id: ME, type: "private" }, "kicked", 7))).toBeNull();
    expect(parseChatMember(msg({ text: "oi" }))).toBeNull();
  });
});

describe("limites da Bot API", () => {
  it("corrigido: texto > 4096 vira várias sendMessage (nada cortado); o teclado vai só na última", () => {
    const long = Array.from({ length: 900 }, (_, i) => `linha ${i}`).join("\n"); // ~7.6 mil caracteres
    const reqs = telegramRequests("1", { kind: "text", text: long });
    expect(reqs.length).toBeGreaterThan(1);
    for (const r of reqs) expect(String(r.body.text).length).toBeLessThanOrEqual(4096);
    expect(reqs.map((r) => String(r.body.text)).join("\n")).toContain("linha 899");
    const card = telegramRequests("1", { kind: "buttons", body: long, buttons: [{ id: "ok:1", title: "✅" }] });
    expect(card.filter((r) => r.body.reply_markup)).toHaveLength(1);
    expect(card.at(-1)!.body.reply_markup).toBeTruthy();
  });

  it("corrigido: legenda > 1024 — a mídia sai sem legenda e o texto inteiro vem logo depois", () => {
    const caption = `*Título*\n\n${"Legenda longa do Instagram. ".repeat(70)}#hashtag`; // ~2000
    for (const message of [
      { kind: "video" as const, link: "https://x/v.mp4", caption },
      { kind: "image" as const, link: "https://x/a.jpg", caption },
      { kind: "images" as const, links: ["https://x/a.jpg", "https://x/b.jpg"], caption },
    ]) {
      const [media, ...rest] = telegramRequests("1", message);
      expect(media.body.caption).toBeUndefined();
      expect(JSON.stringify(media.body.media ?? "")).not.toContain("caption");
      expect(rest.map((r) => r.method)).toEqual(["sendMessage"]);
      expect(String(rest[0].body.text)).toContain("#hashtag");
    }
    // WhatsApp (mesma regra, limite da Meta também 1024): mídia sem legenda + texto inteiro.
    const wa = whatsappMessages({ kind: "images", links: ["https://x/a.jpg", "https://x/b.jpg"], caption });
    expect(wa.map((m) => m.kind)).toEqual(["image", "image", "text"]);
    expect(wa.some((m) => "caption" in m && m.caption)).toBe(false);
    expect(whatsappMessages({ kind: "video", link: "https://x/v.mp4", caption: "curta" })).toEqual([
      { kind: "video", link: "https://x/v.mp4", caption: "curta" },
    ]);
    // Curta: continua na própria mídia.
    expect(telegramRequests("1", { kind: "image", link: "https://x/a.jpg", caption: "curta" })).toHaveLength(1);
  });

  it("callback_data ≤ 64 bytes: todos os nossos ids cabem com id do Convex; acima disso o botão não vai", () => {
    const convexId = "k57a8h3jx9w2p0m5n4b3v6c1z8q7r2t1"; // 32 caracteres
    for (const action of [
      { kind: "confirmar", messageId: convexId },
      { kind: "cancelar", messageId: convexId },
      { kind: "confirmar_final", messageId: convexId },
      { kind: "negocio", businessId: convexId },
      { kind: "aprovar_post", postId: convexId },
      { kind: "editar_post", postId: convexId },
      { kind: "rejeitar_post", postId: convexId },
    ] as const)
      expect(utf8Bytes(replyId(action))).toBeLessThanOrEqual(64);
    const kb = inlineKeyboard([
      { id: "ok:curto", title: "A" },
      { id: `ok:${"é".repeat(40)}`, title: "B" }, // 83 bytes
    ]);
    expect(kb.inline_keyboard.flat().map((b) => b.callback_data)).toEqual(["ok:curto"]);
  });

  it("media group 2-10: 0 → texto, 1 → sendPhoto, 2 e 10 → álbum, 11 → os 10 primeiros", () => {
    const links = (n: number) => Array.from({ length: n }, (_, i) => `https://x/${i}.jpg`);
    expect(telegramRequests("1", { kind: "images", links: [], caption: "só texto" })[0].method).toBe("sendMessage");
    expect(telegramRequests("1", { kind: "images", links: links(1) })[0].method).toBe("sendPhoto");
    for (const n of [2, 10, 11]) {
      const [r] = telegramRequests("1", { kind: "images", links: links(n) });
      expect(r.method).toBe("sendMediaGroup");
      expect((r.body.media as unknown[]).length).toBe(Math.min(n, 10));
    }
  });

  it("vídeo por URL: acima de 20 MB (ou recusado pelo Telegram) vira link", () => {
    const base: PreviewData = {
      canPublish: true,
      status: "aprovacao",
      format: "reel",
      title: "Smash",
      caption: "Legenda",
      videoUrl: "https://x/v.mp4",
      videoTooBig: true,
      imageUrls: [],
    };
    const out = previewMessages(base, "p1", "https://app/previa/t", "telegram");
    expect(out.some((m) => m.kind === "video")).toBe(false);
    expect(JSON.stringify(out)).toContain("Assista aqui: https://x/v.mp4");
    // Recusado na hora do envio (URL > 20 MB, foto > 5 MB, link inacessível): texto com o link escapado.
    const fb = mediaFallback({ method: "sendVideo", body: { chat_id: "1", video: "https://x/v.mp4?a=1&b=2", caption: "<b>Smash</b>" } });
    expect(fb).toMatchObject({ method: "sendMessage", body: { chat_id: "1", parse_mode: "HTML" } });
    expect(String(fb!.body.text)).toContain("https://x/v.mp4?a=1&amp;b=2");
    expect(String(fb!.body.text)).toContain("<b>Smash</b>");
    expect(mediaFallback({ method: "sendMessage", body: {} })).toBeNull();
  });

  it("corrigido: 429 respeita parameters.retry_after (re-tenta uma vez se a espera é curta)", () => {
    expect(retryDelayMs(429, 2)).toBe(2000);
    expect(retryDelayMs(429, undefined)).toBe(1000);
    expect(retryDelayMs(429, 35)).toBeNull(); // espera longa: não prende a action, fica como erro
    expect(retryDelayMs(400, 2)).toBeNull();
  });

  it("corrigido: 403 bloqueado, 400 inofensivo e getFile grande demais são reconhecidos", () => {
    expect(isBlocked403(403, "Forbidden: bot was blocked by the user")).toBe(true);
    expect(isBlocked403(403, "Forbidden: user is deactivated")).toBe(true);
    expect(isBlocked403(400, "Bad Request: chat not found")).toBe(false);
    expect(isHarmless400(400, "Bad Request: message is not modified: specified new message content and reply markup are exactly the same")).toBe(true);
    expect(isHarmless400(400, "Bad Request: query is too old and response timeout expired or query ID is invalid")).toBe(true);
    expect(isHarmless400(400, "Bad Request: can't parse entities")).toBe(false);
    expect(isFileTooBig(400, "Bad Request: file is too big")).toBe(true);
  });
});

describe("formatação HTML com texto do LLM", () => {
  it("escapa <, & e > e só cria as nossas tags; * e _ soltos não quebram", () => {
    const out = waToTelegramHtml("Promo <script>alert(1)</script> & 2*3 = 6, a_b, *negrito* e _itálico_");
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt; &amp; 2*3 = 6, a_b");
    expect(out).toContain("<b>negrito</b>");
    expect(out).toContain("<i>itálico</i>");
    expect(out.match(/<\/?[a-z]+>/g)).toEqual(["<b>", "</b>", "<i>", "</i>"]);
  });

  it("corrigido: links com _ ou * dentro continuam intactos (não viram <i>)", () => {
    const url = "https://site.com/_promo_/a*b*?x=1&y=2";
    expect(waToTelegramHtml(`Veja ${url} hoje`)).toBe("Veja https://site.com/_promo_/a*b*?x=1&amp;y=2 hoje");
    expect(stripMarkup(`Veja ${url} _já_`)).toBe(`Veja ${url} já`);
    // Marcação e pontuação coladas no fim ficam fora do link.
    expect(waToTelegramHtml("*Veja https://x.com/a*")).toBe("<b>Veja https://x.com/a</b>");
    expect(waToTelegramHtml("*Cardápio (https://x.com/menu)*, veja.")).toBe("<b>Cardápio (https://x.com/menu)</b>, veja.");
    expect(waToTelegramHtml("Wiki https://w.org/A_(b) ok")).toBe("Wiki https://w.org/A_(b) ok");
    expect(stripMarkup("*Veja https://x.com/a*")).toBe("Veja https://x.com/a");
  });
});

describe("comandos e menu", () => {
  it("corrigido: comando desconhecido e /start com sobra são reconhecidos (resposta fixa, sem o copiloto)", () => {
    expect(telegramCommand("/foo")).toBeNull();
    expect(isSlashCommand("/foo")).toBe(true);
    expect(isSlashCommand("/start a b")).toBe(true);
    expect(isSlashCommand("/menu@BocaBot")).toBe(true);
    expect(isSlashCommand("1/2 do pão")).toBe(false);
    expect(isSlashCommand("/2 pães")).toBe(false);
    expect(isSlashCommand("/ isso não")).toBe(false);
  });

  it("corrigido: menu do setMyCommands dentro das regras (1-32 minúsculas/dígitos/_, descrição 1-256)", () => {
    expect(BOT_COMMANDS.map((c) => c.command)).toEqual(["start", "ajuda", "sair"]);
    for (const c of BOT_COMMANDS) {
      expect(c.command).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(c.description.length).toBeGreaterThan(0);
      expect(c.description.length).toBeLessThanOrEqual(256);
      expect(telegramCommand(`/${c.command}`)).not.toBeNull();
    }
  });
});

describe("mídia recebida", () => {
  it("duração e tamanho vêm no evento (o teto vale antes de baixar e de cobrar)", () => {
    expect(parseUpdate(msg({ voice: { file_id: "v", duration: 400, file_size: 900_000 } }))).toMatchObject({
      kind: "audio",
      payload: { durationSec: 400, fileSize: 900_000 },
    });
    expect(parseUpdate(msg({ video: { file_id: "v", duration: 30, file_size: 30 * 1024 * 1024 } }))?.payload.fileSize).toBe(30 * 1024 * 1024);
  });

  it("documento-imagem entra como imagem; documento qualquer, não", () => {
    expect(parseUpdate(msg({ document: { file_id: "d", mime_type: "image/png", file_name: "a.png" } }))?.kind).toBe("image");
    expect(parseUpdate(msg({ document: { file_id: "d", mime_type: "application/pdf" } }))?.kind).toBe("other");
  });
});

describe("prévia: cartão de post", () => {
  const p = (status: string): PreviewData => ({
    canPublish: true,
    status,
    format: "foto",
    title: "T",
    caption: "C",
    videoUrl: null,
    videoTooBig: false,
    imageUrls: ["https://x/a.jpg"],
  });
  const titles = (status: string) =>
    previewMessages(p(status), "p1", "https://app/previa/t", "telegram")
      .flatMap((m) => ("buttons" in m ? (m.buttons ?? []).map((b) => b.title) : []));

  it("corrigido: \"Aprovar e publicar\" só com o post esperando OK (agendado não ganha atalho para publicar já)", () => {
    expect(titles("aprovacao")).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar"]);
    expect(titles("agendado")).toEqual(["Editar no app"]);
  });
});
