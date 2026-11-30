// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA-C · Pontos de falha da mecânica do Telegram, ponta a ponta no banco (convex-test) com a Bot API e o
// Gemini simulados no fetch. Cada `describe` é um item do checklist; "passa" = já estava certo (o teste
// fixa), "corrigido" = quebrava antes desta frente. A Bot API simulada aceita respostas injetadas por
// método (429, 403, 400 de parse, "file is too big", "query is too old").
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { OTHER_CONTACT_MESSAGE, UNKNOWN_COMMAND_MESSAGE } from "../convex/channels/telegram";
import { HELP_MESSAGE, STALE_BUTTON_MESSAGE, UNSUPPORTED_MESSAGE } from "../convex/lib/messaging/core";
import { GROUP_NOTICE } from "../convex/lib/messaging/telegram";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const OWNER = 730001; // dono do negócio real (vinculado)
const STRANGER = 730009;
const ANA = 731001; // demo
const BEN = 731002; // demo
const GROUP = -100555;

type Part = Record<string, unknown>;
type Body = { contents: Array<{ role: string; parts: Part[] }> };
type Turn = (body: Body) => Part[];
type Injected = { status?: number; body: Record<string, unknown> };

const text = (t: string): Part => ({ text: t });

function mockWorld(script: Turn[] = []) {
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  const gemini: Body[] = [];
  const files: string[] = [];
  const inject = new Map<string, Injected[]>();
  let fileInfo: Record<string, unknown> = { file_size: 4, file_path: "photos/f.jpg" };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        const parts = body.tools ? (gemini.push(body), (script.shift() ?? (() => [text("Certo.")]))(body)) : [text('{"texto":"oi"}')];
        const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
        if (url.includes(":streamGenerateContent"))
          return new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return Response.json(payload);
      }
      if (url.startsWith("https://render.teste/")) return Response.json({ ok: true, id: "job1" });
      if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`)) {
        files.push(url);
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg" } });
      }
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m || m[1] !== TOKEN) return Response.json({ ok: false, error_code: 401 }, { status: 401 });
      tg.push({ method: m[2], body });
      const queued = inject.get(m[2])?.shift();
      if (queued) return Response.json(queued.body, { status: queued.status ?? 400 });
      if (m[2] === "getFile") return Response.json({ ok: true, result: { file_id: body.file_id, ...fileInfo } });
      if (m[2] === "sendMediaGroup") return Response.json({ ok: true, result: [{ message_id: tg.length }] });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const to = (chat: number) => tg.filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === String(chat));
  return {
    tg,
    gemini,
    files,
    texts: (chat: number) => to(chat).map((c) => String(c.body.text)),
    methods: () => tg.map((c) => c.method),
    /** Próximas respostas deste método (a primeira chamada recebe a primeira). */
    fail: (method: string, ...responses: Injected[]) => inject.set(method, [...(inject.get(method) ?? []), ...responses]),
    setFile: (info: Record<string, unknown>) => (fileInfo = info),
    keyboards: (chat: number) =>
      to(chat)
        .map((c) => c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)
        .filter((r) => r?.inline_keyboard)
        .map((r) => r!.inline_keyboard!.flat()),
  };
}

let seq = 90000;
const nowSec = () => Math.floor(Date.now() / 1000);
const msg = (from: number, extra: Record<string, unknown>, chat: Record<string, unknown> = { id: from, type: "private" }) => ({
  update_id: ++seq,
  message: { message_id: seq, from: { id: from, is_bot: false, first_name: "X" }, chat, date: nowSec(), ...extra },
});
const click = (from: number, data: string) => ({
  update_id: ++seq,
  callback_query: {
    id: `cb-${seq}`,
    from: { id: from, is_bot: false, first_name: "X" },
    message: { message_id: 1, chat: { id: from, type: "private" }, date: nowSec() },
    data,
  },
});
const chatMember = (chat: Record<string, unknown>, from: number, status: string) => ({
  update_id: ++seq,
  my_chat_member: { chat, from: { id: from }, date: nowSec(), old_chat_member: { status: "left" }, new_chat_member: { status } },
});

const BASE = {
  niche: "hamburgueria",
  city: "Curitiba, PR",
  neighborhood: "Centro",
  latitude: -25.4,
  longitude: -49.2,
  audience: "",
  tone: "",
  menuHighlights: [],
  ctas: {},
  goal: "",
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const real = await ctx.db.insert("businesses", { ...BASE, slug: "real", name: "Burger Real", isDemo: false });
    const ownerM = await ctx.db.insert("memberships", { userId: owner, businessId: real, role: "dono", createdAt: now, telegramUserId: String(OWNER) });
    const demoUser = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const demo = await ctx.db.insert("businesses", { ...BASE, slug: "bora-comer", name: "Bora Comer", isDemo: true });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: demo, role: "equipe", createdAt: now });
    const post = (businessId: Id<"businesses">, status: "aprovacao" | "agendado", extra: Record<string, unknown> = {}) =>
      ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Smash da semana",
        format: "foto",
        hook: "",
        takes: [],
        caption: "Smash duplo hoje",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 2 * 86400000,
        rationale: "",
        status,
        render: { status: "preview" },
        createdAt: now,
        ...extra,
      });
    return { owner, real, ownerM, demoUser, demo, realPost: await post(real, "aprovacao"), demoPost: await post(demo, "aprovacao") };
  });
  return { t, ids };
}
type T = Awaited<ReturnType<typeof setup>>["t"];
type Ids = Awaited<ReturnType<typeof setup>>["ids"];

const send = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());
const inbound = (t: T) => t.run((ctx) => ctx.db.query("telegramInbound").collect());
const session = (t: T, tg: number) =>
  t.run((ctx) =>
    ctx.db
      .query("telegramSessions")
      .withIndex("by_user", (q) => q.eq("tgUserId", String(tg)))
      .unique(),
  );

async function linkDemo(t: T, ids: Ids, tg: number) {
  const { link } = await t.withIdentity({ subject: `${ids.demoUser}|s` }).mutation(api.telegram.createLinkCode, { businessId: ids.demo });
  await send(t, msg(tg, { text: `/start ${new URL(link).searchParams.get("start")}` }));
  await drain(t);
}

/** Cartão pendente (registrar no diário) já na conversa do dono, como se o copiloto tivesse respondido. */
const pendingCard = (t: T, ids: Ids) =>
  t.run(async (ctx) => {
    const now = Date.now();
    const threadId = await ctx.db.insert("chatThreads", { businessId: ids.real, userId: ids.owner, title: "x", createdAt: now, updatedAt: now });
    await ctx.db.insert("chatMessages", { threadId, role: "user", content: "acabou o pão, anota", status: "ok", channel: "telegram", createdAt: now - 1 });
    return ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "Posso anotar?",
      status: "ok",
      channel: "telegram",
      origin: { userId: ids.owner, telegramUserId: String(OWNER) },
      toolCalls: [{ name: "registrar_no_diario", args: '{"texto":"Acabou o pão"}', status: "aguardando_confirmacao" }],
      pendingAction: { tool: "registrar_no_diario", args: '{"texto":"Acabou o pão"}', label: "Anotar no diário de hoje" },
      createdAt: now,
    });
  });

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  process.env.GEMINI_API_KEY = "chave-de-teste";
  process.env.COPILOT_THINKING_LEVEL = "off";
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.DAILY_BUDGET_UNITS = "300";
  process.env.APP_URL = "https://app.teste";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("webhook: 200 rápido, dedupe e tipos que não tratamos", () => {
  it("passa: responde 200 antes do trabalho (agendado) e o mesmo update_id só entra uma vez", async () => {
    const { t } = await setup();
    const w = mockWorld([() => [text("Oi!")]]);
    const body = msg(OWNER, { text: "oi" });
    expect((await send(t, body)).status).toBe(200);
    expect(w.texts(OWNER)).toEqual([]); // nada enviado dentro do request
    expect((await send(t, body)).status).toBe(200); // re-entrega do Telegram
    await drain(t);
    expect(await inbound(t)).toHaveLength(1);
    expect(w.gemini).toHaveLength(1);
  });

  it("passa: edição, canal, enquete, reação e corpo estranho → 200, nada gravado, nada enviado", async () => {
    const { t } = await setup();
    const w = mockWorld();
    for (const body of [
      { update_id: ++seq, edited_message: msg(OWNER, { text: "editado" }).message },
      { update_id: ++seq, channel_post: { message_id: 1, chat: { id: -1, type: "channel" }, date: nowSec(), text: "x" } },
      { update_id: ++seq, poll: { id: "p" } },
      { update_id: ++seq, message_reaction: { chat: { id: OWNER, type: "private" } } },
      { update_id: "x" },
    ])
      expect((await send(t, body)).status).toBe(200);
    await drain(t);
    expect(await inbound(t)).toEqual([]);
    expect(w.tg).toEqual([]);
  });

  it("passa/corrigido: sticker, localização e enquete → \"entendo texto...\"; GIF não vai para a biblioteca; serviço é silêncio", async () => {
    const { t } = await setup();
    const w = mockWorld();
    for (const extra of [{ sticker: { file_id: "s" } }, { location: { latitude: 1, longitude: 2 } }, { poll: { id: "p", question: "?" } }])
      await send(t, msg(OWNER, extra));
    await send(t, msg(OWNER, { animation: { file_id: "g", mime_type: "video/mp4" }, document: { file_id: "g", mime_type: "video/mp4" } }));
    await send(t, msg(OWNER, { pinned_message: { message_id: 3 } }));
    await drain(t);
    expect(w.texts(OWNER)).toEqual(Array(4).fill(UNSUPPORTED_MESSAGE));
    expect(w.files).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("media").collect())).toEqual([]);
  });

  it("corrigido: contato de OUTRA pessoa, já vinculado, não responde \"não reconheci sua conta\"", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await send(t, msg(OWNER, { contact: { phone_number: "5541911112222", user_id: 999, first_name: "Amigo" } }));
    await drain(t);
    expect(w.texts(OWNER)).toEqual([expect.stringContaining("só uso o <b>seu</b> número")]);
    expect(OTHER_CONTACT_MESSAGE).toContain("*seu*");
    // O vínculo continua o mesmo.
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBe(String(OWNER));
  });

  it("corrigido: callback antigo/inválido → \"esse botão não vale mais\"", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, click(OWNER, "formato-antigo-sem-prefixo"));
    await drain(t);
    expect(w.texts(OWNER)).toEqual([STALE_BUTTON_MESSAGE]);
    expect(w.methods()).toContain("answerCallbackQuery");
  });

  it("passa: answerCallbackQuery com 400 \"query is too old\" não derruba o clique", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    w.fail("answerCallbackQuery", { body: { ok: false, error_code: 400, description: "Bad Request: query is too old and response timeout expired or query ID is invalid" } });
    await send(t, click(OWNER, `edit:${ids.realPost}`));
    await drain(t);
    expect(w.texts(OWNER).at(-1)).toContain("/estudio");
  });

  it("não se aplica: nunca chamamos editMessage* (\"message is not modified\" não acontece)", async () => {
    const { t } = await setup();
    const w = mockWorld([() => [text("Resposta.")]]);
    await send(t, msg(OWNER, { text: "oi" }));
    await send(t, click(OWNER, "lixo"));
    await drain(t);
    expect(w.methods().filter((m) => m.startsWith("edit"))).toEqual([]);
  });
});

describe("bot adicionado a GRUPO", () => {
  it("corrigido: avisa no grupo (sem dado do negócio) que só conversa no privado e sai; repetição não duplica", async () => {
    const { t } = await setup();
    const w = mockWorld();
    const update = chatMember({ id: GROUP, type: "supergroup", title: "Família" }, OWNER, "member");
    await send(t, update);
    await send(t, update);
    await drain(t);
    const toGroup = w.tg.filter((c) => String(c.body.chat_id) === String(GROUP));
    expect(toGroup.map((c) => c.method)).toEqual(["sendMessage", "leaveChat"]);
    expect(toGroup[0].body.text).toBe(GROUP_NOTICE);
    expect(JSON.stringify(w.tg)).not.toContain("Burger Real");
  });

  it("passa: mensagem no grupo, mesmo de quem é membro vinculado, não usa o vínculo (nada gravado nem enviado)", async () => {
    const { t } = await setup();
    const w = mockWorld([() => [text("vazaria")]]);
    await send(t, msg(OWNER, { text: "quanto vendi hoje?" }, { id: GROUP, type: "group" }));
    await send(t, msg(STRANGER, { text: "/start" }, { id: GROUP, type: "group" }));
    await drain(t);
    expect(await inbound(t)).toEqual([]);
    expect(w.tg).toEqual([]);
    expect(w.gemini).toEqual([]);
  });
});

describe("limites e erros da Bot API no envio", () => {
  it("corrigido: texto > 4096 chega inteiro em várias mensagens", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    const long = Array.from({ length: 700 }, (_, i) => `Item ${i} do relatório`).join("\n");
    // sendNotice manda um texto só (sem o splitMessage do núcleo): antes era cortado em 4096.
    await t.action(internal.messaging.sendNotice, { provider: "telegram", to: String(OWNER), text: long });
    expect(ids.real).toBeTruthy();
    const out = w.texts(OWNER);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((x) => x.length <= 4096)).toBe(true);
    expect(out.join("\n")).toContain("Item 699 do relatório");
  });

  it("corrigido: 429 com retry_after curto re-tenta e entrega", async () => {
    vi.useRealTimers();
    const { t } = await setup();
    const w = mockWorld();
    w.fail("sendMessage", { status: 429, body: { ok: false, error_code: 429, description: "Too Many Requests: retry after 1", parameters: { retry_after: 1 } } });
    await t.action(internal.messaging.sendNotice, { provider: "telegram", to: String(OWNER), text: "Oi" });
    expect(w.methods()).toEqual(["sendMessage", "sendMessage"]);
    const log = await t.run((ctx) => ctx.db.query("telegramOutbound").collect());
    expect(log.map((r) => r.status)).toEqual(["enviada"]);
  });

  it("corrigido: 429 com espera longa não prende a action (fica registrado como erro)", async () => {
    const { t } = await setup();
    const w = mockWorld();
    w.fail("sendMessage", { status: 429, body: { ok: false, error_code: 429, description: "Too Many Requests: retry after 60", parameters: { retry_after: 60 } } });
    await t.action(internal.messaging.sendNotice, { provider: "telegram", to: String(OWNER), text: "Oi" });
    expect(w.methods()).toEqual(["sendMessage"]);
    expect((await t.run((ctx) => ctx.db.query("telegramOutbound").collect()))[0]).toMatchObject({ status: "erro", error: expect.stringContaining("429") });
  });

  it("corrigido: 403 bloqueado marca a conta, para o envio e os avisos deixam de ir; escrever de novo desbloqueia", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [text("Voltei!")]]);
    w.fail("sendMessage", { status: 403, body: { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" } });
    const r = await t.action(internal.messaging.sendText, { businessId: ids.real, userId: ids.owner, text: `a\n\n${"b ".repeat(2500)}\n\nc ${"d ".repeat(2500)}` });
    expect(r.sent).toBe(0);
    expect(w.methods()).toEqual(["sendMessage"]); // o 2º pedaço nem é tentado
    expect((await session(t, OWNER))?.blockedAt).toBeTypeOf("number");
    const before = w.tg.length;
    await t.action(internal.messaging.notifyEvent, { businessId: ids.real, kind: "ok", text: "Post esperando OK" });
    await drain(t);
    expect(w.tg.length).toBe(before);
    await send(t, msg(OWNER, { text: "oi de novo" }));
    await drain(t);
    expect((await session(t, OWNER))?.blockedAt).toBeUndefined();
    expect(w.texts(OWNER).at(-1)).toBe("Voltei!");
  });

  it("corrigido: my_chat_member bloqueado/desbloqueado no privado liga e desliga a marca", async () => {
    const { t } = await setup();
    mockWorld();
    await send(t, chatMember({ id: OWNER, type: "private" }, OWNER, "kicked"));
    expect((await session(t, OWNER))?.blockedAt).toBeTypeOf("number");
    await send(t, chatMember({ id: OWNER, type: "private" }, OWNER, "member"));
    expect((await session(t, OWNER))?.blockedAt).toBeUndefined();
  });

  it("passa: HTML recusado (400 can't parse entities) cai para texto puro", async () => {
    const { t } = await setup();
    const w = mockWorld();
    w.fail("sendMessage", { body: { ok: false, error_code: 400, description: "Bad Request: can't parse entities: unsupported start tag" } });
    await t.action(internal.messaging.sendNotice, { provider: "telegram", to: String(OWNER), text: "*Promo* 2 < 3 & _hoje_" });
    const [first, second] = w.tg;
    expect(first.body.parse_mode).toBe("HTML");
    expect(second.body.parse_mode).toBeUndefined();
    expect(second.body.text).toBe("Promo 2 < 3 & hoje");
  });

  it("corrigido: vídeo recusado pela URL (> 20 MB) vira texto com o link, e a prévia segue com botões", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await t.run((ctx) => ctx.db.patch(ids.realPost, { format: "reel", render: { status: "pronto", url: "https://cdn.teste/v.mp4" } }));
    w.fail("sendVideo", { body: { ok: false, error_code: 400, description: "Bad Request: failed to get HTTP URL content" } });
    await t.action(internal.messaging.sendPostPreview, { businessId: ids.real, userId: ids.owner, postId: ids.realPost });
    const out = w.texts(OWNER);
    expect(out[0]).toContain("https://cdn.teste/v.mp4");
    expect(out[0]).toContain("Smash da semana");
    expect(w.keyboards(OWNER).at(-1)!.map((b) => b.text)).toContain("Aprovar e publicar");
  });

  it("corrigido: legenda > 1024 na prévia — mídia sem legenda e a legenda inteira logo depois", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    const caption = `${"Legenda bem longa para o Instagram. ".repeat(50)}FIM`;
    await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob([new Uint8Array([1])], { type: "image/jpeg" }));
      const mediaId = await ctx.db.insert("media", {
        businessId: ids.real,
        filename: "a.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        storageId,
        createdAt: Date.now(),
      });
      await ctx.db.patch(ids.realPost, { caption, takes: [{ mediaId, start: 0, end: 3, overlay: "" }] });
    });
    await t.action(internal.messaging.sendPostPreview, { businessId: ids.real, userId: ids.owner, postId: ids.realPost });
    const photo = w.tg.find((c) => c.method === "sendPhoto")!;
    expect(photo.body.caption).toBeUndefined();
    expect(w.texts(OWNER)[0]).toContain("FIM");
  });
});

describe("mídia recebida", () => {
  it("corrigido: vídeo > 20 MB (tamanho no update) avisa sem chamar o getFile", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, msg(OWNER, { video: { file_id: "v", mime_type: "video/mp4", file_size: 30 * 1024 * 1024, duration: 90 } }));
    await drain(t);
    expect(w.methods()).not.toContain("getFile");
    expect(w.texts(OWNER)).toEqual(["Arquivo acima de 14 MB. Envie um corte menor."]);
  });

  it("corrigido: getFile 400 \"file is too big\" vira o aviso de tamanho, não \"tive um problema\"", async () => {
    const { t } = await setup();
    const w = mockWorld();
    w.fail("getFile", { body: { ok: false, error_code: 400, description: "Bad Request: file is too big" } });
    await send(t, msg(OWNER, { document: { file_id: "d", mime_type: "image/png", file_name: "cardapio.png" } }));
    await drain(t);
    expect(w.texts(OWNER)).toEqual(["Arquivo acima de 14 MB. Envie um corte menor."]);
  });

  it("passa: documento-imagem e foto sem legenda entram na biblioteca (sem chamar o copiloto)", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, msg(OWNER, { document: { file_id: "d", mime_type: "image/png", file_name: "cardapio.png", file_size: 4 } }));
    await send(t, msg(OWNER, { photo: [{ file_id: "p1", width: 90, height: 90, file_size: 3 }, { file_id: "p2", width: 1280, height: 1280, file_size: 4 }] }));
    await drain(t);
    const media = await t.run((ctx) => ctx.db.query("media").collect());
    // O mock devolve os mesmos bytes para os dois arquivos: o segundo é reconhecido como repetido (sha256).
    expect(media.map((m) => m.filename)).toEqual(["cardapio.png"]);
    expect(w.texts(OWNER)).toContain("Essa foto já estava na sua galeria. Não guardei de novo.");
    expect(w.tg.filter((c) => c.method === "getFile").map((c) => c.body.file_id)).toEqual(["d", "p2"]);
    expect(w.gemini).toEqual([]);
  });

  it("corrigido: voz longa (duração no update) avisa ANTES de cobrar o orçamento e de baixar", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    const budget = () => t.run(async (ctx) => JSON.stringify(await ctx.db.query("usage").collect()));
    const before = await budget();
    await send(t, msg(OWNER, { voice: { file_id: "v", mime_type: "audio/ogg", duration: 600, file_size: 900_000 } }));
    await drain(t);
    expect(w.texts(OWNER)).toEqual([expect.stringContaining("Áudio longo demais")]);
    expect(w.methods()).not.toContain("getFile");
    expect(await budget()).toBe(before);
    expect(ids.real).toBeTruthy();
  });
});

describe("comandos", () => {
  it("passa: /start com código inválido, já usado e vencido não vincula", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await send(t, msg(STRANGER, { text: "/start abc" }));
    await drain(t);
    expect(w.texts(STRANGER).at(-1)).toContain("Esse código não vale mais");
    const newCode = async () =>
      new URL(
        (await t.withIdentity({ subject: `${ids.owner}|s` }).mutation(api.telegram.createLinkCode, { businessId: ids.real })).link,
      ).searchParams.get("start")!;
    // Já usado: o dono usa, um estranho tenta o mesmo código.
    const used = await newCode();
    await send(t, msg(OWNER, { text: `/start ${used}` }));
    await drain(t);
    await send(t, msg(STRANGER, { text: `/start ${used}` }));
    await drain(t);
    expect(w.texts(STRANGER).at(-1)).toContain("Esse código não vale mais");
    const code = await newCode();
    vi.advanceTimersByTime(16 * 60 * 1000); // vence (15 min)
    await send(t, msg(STRANGER, { text: `/start ${code}` }));
    await drain(t);
    expect(w.texts(STRANGER).at(-1)).toContain("Esse código não vale mais");
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBe(String(OWNER));
  });

  it("passa: /start sem código, não vinculado → pede o contato (teclado); /sair e /start de novo → volta a pedir", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, msg(STRANGER, { text: "/start" }));
    await drain(t);
    const ask = w.tg.filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === String(STRANGER)).at(-1)!;
    expect(JSON.stringify(ask.body.reply_markup)).toContain("request_contact");
    await send(t, msg(OWNER, { text: "/sair" }));
    await drain(t);
    expect(w.texts(OWNER).at(-1)).toContain("desconectei");
    await send(t, msg(OWNER, { text: "/start" }));
    await drain(t);
    const again = w.tg.filter((c) => String(c.body.chat_id) === String(OWNER)).at(-1)!;
    expect(JSON.stringify(again.body.reply_markup)).toContain("request_contact");
  });

  it("passa: /ajuda responde o menu sem gastar o copiloto", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, msg(OWNER, { text: "/ajuda" }));
    await drain(t);
    expect(w.texts(OWNER)[0]).toContain("Sou o <b>Boca</b>");
    expect(HELP_MESSAGE.telegram).toContain("/sair");
    expect(w.gemini).toEqual([]);
  });

  it("corrigido: comando desconhecido → resposta fixa, sem chamar o modelo", async () => {
    const { t } = await setup();
    const w = mockWorld();
    await send(t, msg(OWNER, { text: "/relatorio" }));
    await send(t, msg(STRANGER, { text: "/start a b" }));
    await drain(t);
    expect(w.texts(OWNER)).toEqual([UNKNOWN_COMMAND_MESSAGE]);
    expect(w.texts(STRANGER)).toEqual([UNKNOWN_COMMAND_MESSAGE]);
    expect(w.gemini).toEqual([]);
  });

  it("corrigido: setupWebhook registra my_chat_member e o menu de comandos (setMyCommands)", async () => {
    const { t } = await setup();
    const w = mockWorld();
    process.env.CONVEX_SITE_URL = "https://exemplo.convex.site";
    const out = await t.action(internal.telegram.setupWebhook, {});
    expect(out).toMatchObject({ ok: true, commands: true, url: "https://exemplo.convex.site/telegram/webhook" });
    const hook = w.tg.find((c) => c.method === "setWebhook")!;
    expect(hook.body.allowed_updates).toEqual(["message", "callback_query", "my_chat_member"]);
    const menu = w.tg.find((c) => c.method === "setMyCommands")!;
    expect(menu.body).toMatchObject({ scope: { type: "all_private_chats" } });
    expect((menu.body.commands as Array<{ command: string }>).map((c) => c.command)).toEqual(["start", "ajuda", "sair"]);
    expect(JSON.stringify(out)).not.toContain(TOKEN);
  });
});

describe("concorrência", () => {
  it("passa: 5 mensagens em 2 s — nenhuma se perde (fila junta as que chegam durante a resposta)", async () => {
    const { t } = await setup();
    const w = mockWorld();
    for (let i = 1; i <= 5; i++) {
      await send(t, msg(OWNER, { text: `pergunta ${i}` }));
      vi.advanceTimersByTime(400);
    }
    await drain(t);
    const asked = JSON.stringify(w.gemini.map((b) => b.contents));
    for (let i = 1; i <= 5; i++) expect(asked).toContain(`pergunta ${i}`);
    expect((await inbound(t)).filter((r) => r.status === "recebida" || r.status === "na_fila")).toEqual([]);
    expect(w.texts(OWNER).length).toBeGreaterThan(0);
  });

  it("corrigido: clique no cartão enquanto outra resposta é gerada — os dois saem (antes, no mesmo ms, a resposta caía)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [text("Resposta da pergunta nova.")]]);
    const card = await pendingCard(t, ids);
    await send(t, msg(OWNER, { text: "e as avaliações?" }));
    await send(t, click(OWNER, `ok:${card}`));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toHaveLength(1);
    expect(w.texts(OWNER)).toEqual(expect.arrayContaining([expect.stringMatching(/^✅ Feito/), "Resposta da pergunta nova."]));
  });

  it("passa: dois Telegrams da demo pedindo ao mesmo tempo — cada um recebe a própria resposta, em conversas separadas", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      (b) => [text(JSON.stringify(b.contents).includes("sou a Ana") ? "Oi, Ana." : "Oi, Ben.")],
      (b) => [text(JSON.stringify(b.contents).includes("sou a Ana") ? "Oi, Ana." : "Oi, Ben.")],
    ]);
    await linkDemo(t, ids, ANA);
    await linkDemo(t, ids, BEN);
    await send(t, msg(ANA, { text: "sou a Ana" }));
    await send(t, msg(BEN, { text: "sou o Ben" }));
    await drain(t);
    expect(w.texts(ANA).at(-1)).toBe("Oi, Ana.");
    expect(w.texts(BEN).at(-1)).toBe("Oi, Ben.");
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads.map((th) => th.tgUserId).sort()).toEqual([String(ANA), String(BEN)].sort());
  });

  it("passa: o mesmo cartão clicado por outra pessoa (outra conta) não executa nada", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await linkDemo(t, ids, ANA);
    const card = await pendingCard(t, ids);
    await send(t, click(ANA, `ok:${card}`)); // Ana é de outro negócio (demo): a conversa não é dela
    await send(t, click(STRANGER, `ok:${card}`)); // desconhecido: só a mensagem fixa
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toEqual([]);
    expect(w.texts(ANA).at(-1)).toBe("Essa conversa não foi encontrada.");
  });
});

describe("prévia e render", () => {
  it("passa: render falhou → mensagem com o link /previa e os botões", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await t.run((ctx) =>
      ctx.db.patch(ids.realPost, { format: "reel", serverRender: { kind: "reel", status: "erro", attempts: 2, startedAt: Date.now() } }),
    );
    await t.action(internal.messaging.sendPostPreview, { businessId: ids.real, userId: ids.owner, postId: ids.realPost });
    expect(w.texts(OWNER).join("\n")).toContain("https://app.teste/previa/");
    expect(w.keyboards(OWNER).at(-1)!.map((b) => b.text)).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar"]);
  });

  it("corrigido: render demorando — o aviso \"estou gerando\" sai uma vez só", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    process.env.RENDER_API_URL = "https://render.teste/api/render";
    process.env.RENDER_SECRET = "segredo-render";
    await t.run((ctx) => ctx.db.patch(ids.realPost, { format: "reel" }));
    const ask = () => t.action(internal.messaging.sendPostPreview, { businessId: ids.real, userId: ids.owner, postId: ids.realPost });
    await ask();
    await ask();
    await ask();
    expect(w.texts(OWNER).filter((x) => x.includes("estou gerando o vídeo"))).toHaveLength(1);
  });

  it("corrigido: post aprovado no app com o cartão aberto → o clique diz que já foi feito (não publica por cima)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await t.action(internal.messaging.sendPostPreview, { businessId: ids.real, userId: ids.owner, postId: ids.realPost });
    const approve = w.keyboards(OWNER).at(-1)!.find((b) => b.text === "Aprovar e publicar")!.callback_data;
    const scheduledFor = Date.now() + 86400000;
    await t.run((ctx) => ctx.db.patch(ids.realPost, { status: "agendado", scheduledFor })); // aprovado no Estúdio
    await send(t, click(OWNER, approve));
    await drain(t);
    expect(w.texts(OWNER).at(-1)).toMatch(/^Esse post já foi aprovado e está agendado/);
    const p = await t.run((ctx) => ctx.db.get(ids.realPost));
    expect(p).toMatchObject({ status: "agendado", scheduledFor });
  });
});

describe("avisos", () => {
  it("corrigido: o tick do resumo (com post esperando OK) rodando duas vezes manda UM resumo, sem duplicar ownerPrefs", async () => {
    const d = new Date();
    d.setUTCHours(22, 0, 0, 0); // 19h em Brasília (hora padrão do resumo do dono)
    vi.setSystemTime(d);
    const { t } = await setup(); // post em aprovação criado às 19h00
    const w = mockWorld();
    vi.setSystemTime(d.getTime() + 10 * 60000); // 19h10: o post já espera o OK há mais de 5 min
    await t.mutation(internal.scheduled.noticesTick, {});
    await drain(t);
    await t.mutation(internal.scheduled.noticesTick, {});
    await drain(t);
    expect(w.texts(OWNER).filter((x) => x.includes("Resumo do dia"))).toHaveLength(1);
    // O post em aprovação (criado há mais de 5 min) também marcou o pedido de OK no mesmo tick.
    expect(await t.run((ctx) => ctx.db.query("ownerPrefs").collect())).toHaveLength(1);
  });

  it("passa: aviso vai pelo Telegram vinculado, uma vez; depois do /sair não vai mais", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await t.action(internal.messaging.notifyEvent, { businessId: ids.real, kind: "ok", text: "Post esperando OK" });
    await drain(t);
    expect(w.texts(OWNER).filter((x) => x.includes("Post esperando OK"))).toHaveLength(1);
    await send(t, msg(OWNER, { text: "/sair" }));
    await drain(t);
    const before = w.tg.length;
    await t.action(internal.messaging.notifyEvent, { businessId: ids.real, kind: "ok", text: "Outro aviso" });
    await t.action(internal.messaging.sendDigest, { businessId: ids.real, userId: ids.owner });
    await drain(t);
    expect(w.tg.length).toBe(before);
  });

  it("corrigido: resumo da demo vai para cada Telegram vinculado uma vez; o bloqueado fica de fora", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await linkDemo(t, ids, ANA);
    await linkDemo(t, ids, BEN);
    await send(t, chatMember({ id: BEN, type: "private" }, BEN, "kicked"));
    const before = { a: w.texts(ANA).length, b: w.texts(BEN).length };
    await t.action(internal.messaging.sendDigest, { businessId: ids.demo, userId: ids.demoUser });
    await drain(t);
    expect(w.texts(ANA).length - before.a).toBe(1);
    expect(w.texts(BEN).length - before.b).toBe(0);
  });
});
