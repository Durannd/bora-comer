// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Copiloto no Telegram ponta a ponta no banco (convex-test), com a Bot API mockada no fetch: webhook
// (segredo, idempotência, anti-replay, só chat privado), vínculo pelo código de Ajustes e pelo contato,
// texto → conversa do copiloto, mídia → biblioteca, botão de confirmação (mesmo antigo) e /sair.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { UNKNOWN_MESSAGE } from "../convex/lib/messaging/core";

const modules = import.meta.glob("../convex/**/*.ts");

const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const OWNER_PHONE = "5541999990000";
const KITCHEN_PHONE = "5541977770000";
const OWNER_TG = 700001;
const KITCHEN_TG = 700002;
const STRANGER_TG = 700009;

type Call = { method: string; body: Record<string, unknown> };

function mockTelegram() {
  const calls: Call[] = [];
  const files: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`)) {
      files.push(url);
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg" } });
    }
    const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
    if (!m || m[1] !== TOKEN) return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ method: m[2], body });
    if (m[2] === "getFile")
      return Response.json({ ok: true, result: { file_id: body.file_id, file_size: 4, file_path: "photos/file_1.jpg" } });
    if (m[2] === "sendMediaGroup") return Response.json({ ok: true, result: [{ message_id: calls.length }] });
    return Response.json({ ok: true, result: { message_id: calls.length } });
  });
  vi.stubGlobal("fetch", fetchMock);
  const texts = (chat: number) =>
    calls.filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === String(chat)).map((c) => String(c.body.text));
  return { calls, files, texts };
}

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const base = {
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
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const kitchen = await ctx.db.insert("users", { email: "cozinha@exemplo.com" });
    const real = await ctx.db.insert("businesses", { ...base, slug: "real", name: "Burger Real", isDemo: false });
    const ownerM = await ctx.db.insert("memberships", {
      userId: owner,
      businessId: real,
      role: "dono",
      createdAt: now,
      phone: OWNER_PHONE,
    });
    const kitchenM = await ctx.db.insert("memberships", {
      userId: kitchen,
      businessId: real,
      role: "operacao",
      createdAt: now,
      phone: KITCHEN_PHONE,
    });
    return { owner, kitchen, real, ownerM, kitchenM };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

type T = Awaited<ReturnType<typeof setup>>["t"];
let updateSeq = 1000;
const nowSec = () => Math.floor(Date.now() / 1000);

function message(from: number, extra: Record<string, unknown>, opts: { date?: number; chatType?: string; updateId?: number } = {}) {
  return {
    update_id: opts.updateId ?? ++updateSeq,
    message: {
      message_id: updateSeq,
      from: { id: from, is_bot: false, first_name: "Fulano" },
      chat: { id: from, type: opts.chatType ?? "private" },
      date: opts.date ?? nowSec(),
      ...extra,
    },
  };
}

function callback(from: number, data: string, messageDate = nowSec() - 3 * 3600) {
  return {
    update_id: ++updateSeq,
    callback_query: {
      id: `cb-${updateSeq}`,
      from: { id: from, is_bot: false, first_name: "Fulano" },
      message: { message_id: 1, chat: { id: from, type: "private" }, date: messageDate },
      data,
    },
  };
}

async function post(t: T, body: unknown, secret: string | null = SECRET) {
  return t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret === null ? {} : { "x-telegram-bot-api-secret-token": secret }) },
    body: JSON.stringify(body),
  });
}

async function drain(t: T) {
  await t.finishAllScheduledFunctions(() => vi.runAllTimers());
}

const codeOf = (link: string) => new URL(link).searchParams.get("start")!;

async function linkOwner(t: T, as: Awaited<ReturnType<typeof setup>>["as"], owner: Id<"users">, real: Id<"businesses">, tg = OWNER_TG) {
  const { link } = await as(owner).mutation(api.telegram.createLinkCode, { businessId: real });
  await post(t, message(tg, { text: `/start ${codeOf(link)}` }));
  await drain(t);
  return link;
}

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("telegram · webhook", () => {
  it("sem env responde 404; segredo errado ou ausente → 401 e nada é gravado", async () => {
    const { t } = await setup();
    mockTelegram();
    expect((await post(t, message(STRANGER_TG, { text: "oi" }), "errado")).status).toBe(401);
    expect((await post(t, message(STRANGER_TG, { text: "oi" }), null)).status).toBe(401);
    expect(await t.run((ctx) => ctx.db.query("telegramInbound").collect())).toEqual([]);
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect((await post(t, message(STRANGER_TG, { text: "oi" }))).status).toBe(404);
  });

  it("dedupe pelo update_id, anti-replay pelo date e só chat privado", async () => {
    const { t } = await setup();
    mockTelegram();
    const body = message(STRANGER_TG, { text: "oi" });
    expect((await post(t, body)).status).toBe(200);
    expect((await post(t, body)).status).toBe(200);
    await post(t, message(STRANGER_TG, { text: "velha" }, { date: nowSec() - 10 * 60 }));
    await post(t, message(STRANGER_TG, { text: "grupo" }, { chatType: "group" }));
    await drain(t);
    const inbound = await t.run((ctx) => ctx.db.query("telegramInbound").collect());
    expect(inbound).toHaveLength(1);
    expect(inbound[0]).toMatchObject({ updateId: String(body.update_id), status: "processada" });
    expect(inbound[0].payload).toBeUndefined();
  });

  it("conta não vinculada recebe só a mensagem fixa (uma vez por dia), com o botão de compartilhar o número", async () => {
    const { t } = await setup();
    const { calls } = mockTelegram();
    await post(t, message(STRANGER_TG, { text: "quais as avaliações?" }));
    await post(t, message(STRANGER_TG, { text: "e o plano?" }));
    await drain(t);
    const sent = calls.filter((c) => c.method === "sendMessage");
    expect(sent).toHaveLength(1);
    expect(sent[0].body.reply_markup).toMatchObject({ keyboard: [[{ request_contact: true }]] });
    expect(String(sent[0].body.text)).toContain("Ainda não sei de qual negócio você cuida");
  });
});

describe("telegram · vínculo", () => {
  it("código de Ajustes vincula uma vez; usado ou vencido não vincula", async () => {
    const { t, ids, as } = await setup();
    const { texts } = mockTelegram();
    const link = await linkOwner(t, as, ids.owner, ids.real);
    expect(link).toMatch(/^https:\/\/t\.me\/BocaTesteBot\?start=[A-Za-z0-9_-]{32}$/);
    const m = await t.run((ctx) => ctx.db.get(ids.ownerM));
    expect(m?.telegramUserId).toBe(String(OWNER_TG));
    expect(texts(OWNER_TG).at(-1)).toContain("Este é o Ravi da <b>Burger Real</b>");
    // Só o hash do código fica no banco.
    const rows = await t.run((ctx) => ctx.db.query("telegramLinkCodes").collect());
    expect(rows[0].codeHash).not.toContain(codeOf(link));
    expect(rows[0].usedAt).toBeDefined();

    // O mesmo código por outra conta: não vincula.
    await post(t, message(STRANGER_TG, { text: `/start ${codeOf(link)}` }));
    await drain(t);
    expect(texts(STRANGER_TG).at(-1)).toContain("Esse link já venceu");
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBe(String(OWNER_TG));

    // Código vencido (15 min) também não.
    const late = await as(ids.kitchen).mutation(api.telegram.createLinkCode, { businessId: ids.real });
    vi.advanceTimersByTime(16 * 60 * 1000);
    await post(t, message(KITCHEN_TG, { text: `/start ${codeOf(late.link)}` }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.kitchenM)))?.telegramUserId).toBeUndefined();
  });

  it("tentativas erradas demais travam o /start por um tempo", async () => {
    const { t } = await setup();
    const { texts } = mockTelegram();
    for (let i = 0; i < 6; i++) await post(t, message(STRANGER_TG, { text: `/start ${"A".repeat(31)}${i}` }));
    await drain(t);
    expect(texts(STRANGER_TG).at(-1)).toContain("Muitas tentativas");
  });

  it("contato: só o próprio número (user_id === from.id) e só se bater com uma membership", async () => {
    const { t, ids } = await setup();
    const { texts } = mockTelegram();
    // Contato de outra pessoa (o número do dono, mas o user_id não é de quem mandou).
    await post(t, message(STRANGER_TG, { contact: { phone_number: `+${OWNER_PHONE}`, first_name: "Dono", user_id: OWNER_TG } }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBeUndefined();
    expect(texts(STRANGER_TG).at(-1)).toContain("Ainda não sei de qual negócio você cuida");
    // Próprio número, mas sem cadastro: mesma mensagem fixa.
    await post(t, message(STRANGER_TG, { contact: { phone_number: "+5511900000000", first_name: "X", user_id: STRANGER_TG } }));
    await drain(t);
    expect(texts(STRANGER_TG).at(-1)).toContain("Ainda não sei de qual negócio você cuida");
    // Próprio número cadastrado (sem o nono dígito, como o Zap aceita): vincula.
    await post(t, message(OWNER_TG, { contact: { phone_number: "+554199990000", first_name: "Dono", user_id: OWNER_TG } }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBe(String(OWNER_TG));
    expect(texts(OWNER_TG).at(-1)).toContain("Este é o Ravi da");
  });

  it("/sair desvincula e a conta volta a ser desconhecida", async () => {
    const { t, ids, as } = await setup();
    const { texts } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    await post(t, message(OWNER_TG, { text: "/sair" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBeUndefined();
    expect(texts(OWNER_TG).at(-1)).toContain("desliguei este Telegram");
    await post(t, message(OWNER_TG, { text: "oi" }));
    await drain(t);
    expect(texts(OWNER_TG).at(-1)).toBe(UNKNOWN_MESSAGE.telegram.replace("*Conectar Telegram*", "<b>Conectar Telegram</b>"));
  });
});

describe("telegram · copiloto", () => {
  it("texto vira mensagem da conversa (canal telegram) e a resposta volta pelo sendMessage", async () => {
    const { t, ids, as } = await setup();
    const { calls, texts } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    await post(t, message(OWNER_TG, { text: "O que estão reclamando de mim?" }));
    await drain(t);
    const thread = (await t.run((ctx) => ctx.db.query("chatThreads").collect()))[0];
    expect(thread).toMatchObject({ businessId: ids.real, userId: ids.owner, channel: "telegram" });
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    expect(msgs.find((m) => m.role === "user")).toMatchObject({ content: "O que estão reclamando de mim?", channel: "telegram" });
    expect(msgs.find((m) => m.role === "assistant")?.origin).toMatchObject({ userId: ids.owner, telegramUserId: String(OWNER_TG) });
    expect(calls.some((c) => c.method === "sendChatAction" && c.body.action === "typing")).toBe(true);
    const reply = calls.filter((c) => c.method === "sendMessage").at(-1)!;
    expect(reply.body).toMatchObject({ chat_id: String(OWNER_TG), parse_mode: "HTML" });
    expect(texts(OWNER_TG).at(-1)).toContain("Não consigo conversar agora");
    const log = await t.run((ctx) => ctx.db.query("telegramOutbound").collect());
    expect(log.every((o) => !JSON.stringify(o).includes(TOKEN))).toBe(true);
  });

  it("botão de confirmação de horas atrás ainda executa (o anti-replay é só para mensagens), só para quem pediu", async () => {
    const { t, ids, as } = await setup();
    const { calls, texts } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    const { link } = await as(ids.kitchen).mutation(api.telegram.createLinkCode, { businessId: ids.real });
    await post(t, message(KITCHEN_TG, { text: `/start ${codeOf(link)}` }));
    await drain(t);
    const messageId = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.real,
        userId: ids.owner,
        title: "x",
        createdAt: now,
        updatedAt: now,
      });
      return ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso anotar?",
        status: "ok",
        channel: "telegram",
        origin: { userId: ids.owner, telegramUserId: String(OWNER_TG) },
        toolCalls: [{ name: "registrar_no_diario", args: '{"texto":"Acabou a costela hoje"}', status: "aguardando_confirmacao" }],
        pendingAction: { tool: "registrar_no_diario", args: '{"texto":"Acabou a costela hoje"}', label: "Anotar no diário de hoje" },
        createdAt: now,
      });
    });
    await post(t, callback(KITCHEN_TG, `ok:${messageId}`));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toEqual([]);
    expect(texts(KITCHEN_TG).at(-1)).toBe("Essa conversa não foi encontrada.");

    await post(t, callback(OWNER_TG, `ok:${messageId}`));
    await drain(t);
    expect(calls.filter((c) => c.method === "answerCallbackQuery").length).toBeGreaterThanOrEqual(2);
    const entries = await t.run((ctx) => ctx.db.query("diaryEntries").collect());
    expect(entries).toHaveLength(1);
    expect(texts(OWNER_TG).at(-1)).toMatch(/^✅ Feito: anotado no diário/);
  });

  it("resposta com ação pendente chega com inline_keyboard e callback_data ≤ 64 bytes", async () => {
    const { t, ids, as } = await setup();
    const { calls } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    const messageId = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.real,
        userId: ids.owner,
        title: "x",
        createdAt: now,
        updatedAt: now,
      });
      return ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "",
        status: "gerando",
        channel: "telegram",
        createdAt: now,
      });
    });
    await t.mutation(internal.copilot.patchMessage, {
      messageId,
      status: "ok",
      content: "Anoto <script>x</script> no diário de hoje: 2 < 3.",
      pendingAction: { tool: "registrar_no_diario", args: '{"texto":"x"}', label: "Anotar & guardar" },
    });
    await drain(t);
    // T9: o texto da resposta vai dentro do cartão (uma mensagem só).
    const sent = calls.filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === String(OWNER_TG)).slice(-1);
    // T10: marcação nunca chega ao dono (some no patchMessage); o resto do texto é escapado para o HTML do Telegram.
    expect(String(sent[0].body.text)).not.toMatch(/script/);
    expect(String(sent[0].body.text)).toContain("2 &lt; 3");
    const keyboard = (sent[0].body.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }).inline_keyboard;
    const data = keyboard.flat().map((b) => b.callback_data);
    expect(data).toEqual([`ok:${messageId}`, `no:${messageId}`]);
    for (const d of data) expect(new TextEncoder().encode(d).length).toBeLessThanOrEqual(64);
    expect(String(sent[0].body.text)).toContain("Anotar &amp; guardar");
  });

  it("foto vai para a biblioteca pelo getFile (papel com midia_enviar)", async () => {
    const { t, ids, as } = await setup();
    const { calls, files, texts } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    await post(
      t,
      message(OWNER_TG, {
        photo: [
          { file_id: "small", file_unique_id: "s", width: 90, height: 90, file_size: 1000 },
          { file_id: "big", file_unique_id: "b", width: 1280, height: 1280, file_size: 200000 },
        ],
      }),
    );
    await drain(t);
    expect(calls.find((c) => c.method === "getFile")?.body.file_id).toBe("big");
    expect(files).toHaveLength(1);
    const media = await t.run((ctx) => ctx.db.query("media").collect());
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ businessId: ids.real, kind: "image", contentType: "image/jpeg" });
    // QA-T8 (C15): uma confirmação só.
    expect(texts(OWNER_TG).filter((x) => /Recebi a foto/.test(x))).toEqual([]);
    expect(texts(OWNER_TG).at(-1)).toMatch(/^Recebi sua foto: parece ser/);
  });

  it("canal preferido: com Telegram vinculado e usado por último, o texto livre sai pelo Telegram", async () => {
    const { t, ids, as } = await setup();
    const { texts } = mockTelegram();
    await linkOwner(t, as, ids.owner, ids.real);
    const res = await t.action(internal.messaging.sendText, { businessId: ids.real, userId: ids.owner, text: "Seu post está **pronto**" });
    expect(res.sent).toBe(1);
    expect(texts(OWNER_TG).at(-1)).toBe("Seu post está <b>pronto</b>");
    // Escolher WhatsApp em Ajustes (configurado): o mesmo texto vai para o WhatsApp, não para o Telegram
    // (aqui fora da janela de 24h, então fica registrado sem sair).
    process.env.WHATSAPP_TOKEN = "token-wa";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "PNID";
    process.env.WHATSAPP_VERIFY_TOKEN = "v";
    process.env.WHATSAPP_APP_SECRET = "s";
    await as(ids.owner).mutation(api.copilot.setNoticeChannel, { businessId: ids.real, channel: "whatsapp" });
    const before = texts(OWNER_TG).length;
    const wa = await t.action(internal.messaging.sendText, { businessId: ids.real, userId: ids.owner, text: "outro" });
    expect(wa).toMatchObject({ sent: 0, reason: "fora da janela de 24h" });
    expect(texts(OWNER_TG).length).toBe(before);
    // Sem Telegram conectado não dá para escolher Telegram.
    await expect(as(ids.kitchen).mutation(api.copilot.setNoticeChannel, { businessId: ids.real, channel: "telegram" })).rejects.toThrow(
      /Conecte o Telegram/,
    );
  });
});

describe("telegram · demo com vários Telegrams", () => {
  const HANNA = 710001;
  const BIA = 710002;
  const DONO = 710003;

  async function setupDemo() {
    const { t, ids, as } = await setup();
    const demo = await t.run(async (ctx) => {
      const now = Date.now();
      const user = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
      const business = await ctx.db.insert("businesses", {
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
        slug: "bora-comer",
        name: "Bora Comer",
        isDemo: true,
      });
      const membership = await ctx.db.insert("memberships", { userId: user, businessId: business, role: "equipe", createdAt: now });
      return { user, business, membership };
    });
    const linkDemo = async (tg: number) => {
      const { link } = await as(demo.user).mutation(api.telegram.createLinkCode, { businessId: demo.business });
      await post(t, message(tg, { text: `/start ${codeOf(link)}` }));
      await drain(t);
    };
    return { t, ids, as, demo, linkDemo };
  }

  it("três pessoas vinculam a mesma conta da demo, cada uma com a sua conversa; /sair tira só aquela", async () => {
    const { t, as, demo, linkDemo } = await setupDemo();
    const { texts } = mockTelegram();
    for (const tg of [HANNA, BIA, DONO]) await linkDemo(tg);
    expect(texts(HANNA).at(-1)).toContain("Esta conversa é só sua");
    const links = await t.run((ctx) => ctx.db.query("telegramLinks").collect());
    expect(links.map((l) => l.telegramUserId).sort()).toEqual([String(HANNA), String(BIA), String(DONO)].sort());
    expect((await t.run((ctx) => ctx.db.get(demo.membership)))?.telegramUserId).toBeUndefined();
    const status = await as(demo.user).query(api.telegram.linkStatus, { businessId: demo.business });
    expect(status).toMatchObject({ linked: true, demo: true, linkedCount: 3, canUnlink: false });
    expect(JSON.stringify(status)).not.toContain(String(HANNA));

    await post(t, message(HANNA, { text: "Me dá uma ideia de post para o almoço" }));
    await post(t, message(BIA, { text: "O que os clientes falam da batata?" }));
    await drain(t);
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads.map((th) => th.tgUserId).sort()).toEqual([String(HANNA), String(BIA)].sort());
    expect(threads.every((th) => th.userId === demo.user && th.businessId === demo.business)).toBe(true);
    // Cada resposta voltou para quem perguntou (sem GEMINI: a mensagem de configuração).
    expect(texts(HANNA).at(-1)).toContain("Não consigo conversar agora");
    expect(texts(BIA).at(-1)).toContain("Não consigo conversar agora");
    // A web da demo não "pega" a conversa de um Telegram como a ativa.
    expect(await as(demo.user).query(api.copilot.activeThread, { businessId: demo.business })).toBeNull();

    // Desconectar pelo app na demo: só o dono (aqui é equipe) — cada um sai pelo /sair.
    await expect(as(demo.user).mutation(api.telegram.unlink, { businessId: demo.business })).rejects.toThrow(/\/sair/);
    await post(t, message(BIA, { text: "/sair" }));
    await drain(t);
    const left = await t.run((ctx) => ctx.db.query("telegramLinks").collect());
    expect(left.map((l) => l.telegramUserId).sort()).toEqual([String(HANNA), String(DONO)].sort());
    expect((await as(demo.user).query(api.telegram.linkStatus, { businessId: demo.business })).linkedCount).toBe(2);
  });

  it("dois códigos gerados em seguida na demo valem os dois (um não cancela o da outra pessoa)", async () => {
    const { t, as, demo } = await setupDemo();
    mockTelegram();
    const first = await as(demo.user).mutation(api.telegram.createLinkCode, { businessId: demo.business });
    const second = await as(demo.user).mutation(api.telegram.createLinkCode, { businessId: demo.business });
    await post(t, message(HANNA, { text: `/start ${codeOf(first.link)}` }));
    await post(t, message(BIA, { text: `/start ${codeOf(second.link)}` }));
    await drain(t);
    const links = await t.run((ctx) => ctx.db.query("telegramLinks").collect());
    expect(links.map((l) => l.telegramUserId).sort()).toEqual([String(HANNA), String(BIA)].sort());
    // Uso único continua: o mesmo código por outra conta não vincula.
    await post(t, message(DONO, { text: `/start ${codeOf(first.link)}` }));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("telegramLinks").collect())).toHaveLength(2);
  });

  it("botão do cartão só vale do Telegram que fez o pedido", async () => {
    const { t, demo, linkDemo } = await setupDemo();
    const { texts } = mockTelegram();
    await linkDemo(HANNA);
    await linkDemo(BIA);
    const messageId = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: demo.business,
        userId: demo.user,
        title: "x",
        createdAt: now,
        updatedAt: now,
        tgUserId: String(HANNA),
      });
      return ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso anotar?",
        status: "ok",
        channel: "telegram",
        origin: { userId: demo.user, telegramUserId: String(HANNA) },
        toolCalls: [{ name: "registrar_no_diario", args: '{"texto":"Acabou o pão"}', status: "aguardando_confirmacao" }],
        pendingAction: { tool: "registrar_no_diario", args: '{"texto":"Acabou o pão"}', label: "Anotar no diário de hoje" },
        createdAt: now,
      });
    });
    await post(t, callback(BIA, `ok:${messageId}`));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toEqual([]);
    expect(texts(BIA).at(-1)).toContain("mesma conta do Telegram");
    await post(t, callback(HANNA, `ok:${messageId}`));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toHaveLength(1);
  });

  it("aviso (resumo do dia) vai para todos os Telegrams da demo, cada um na sua conversa", async () => {
    const { t, demo, linkDemo } = await setupDemo();
    const { texts } = mockTelegram();
    await linkDemo(HANNA);
    await linkDemo(BIA);
    const before = { h: texts(HANNA).length, b: texts(BIA).length };
    await t.action(internal.messaging.sendDigest, { businessId: demo.business, userId: demo.user });
    await drain(t);
    expect(texts(HANNA).length).toBeGreaterThan(before.h);
    expect(texts(BIA).length).toBeGreaterThan(before.b);
    expect(texts(HANNA).at(-1)).toContain("Bora Comer");
    const notices = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(notices.map((th) => th.tgUserId).sort()).toEqual([String(HANNA), String(BIA)].sort());
  });

  // Caso real (29/11): a prévia no Telegram dizia "Seu papel não aprova posts" porque o código foi gerado
  // numa sessão de convidado (visitante anônimo legado). Na demo, todo Telegram age como a conta principal.
  it("código gerado por convidado da demo vincula à conta principal (equipe), não ao convidado", async () => {
    const { t, as, demo } = await setupDemo();
    mockTelegram();
    const guest = await t.run(async (ctx) => {
      const user = await ctx.db.insert("users", { isAnonymous: true });
      await ctx.db.insert("memberships", { userId: user, businessId: demo.business, role: "convidado", createdAt: Date.now() });
      return user;
    });
    const { link } = await as(guest).mutation(api.telegram.createLinkCode, { businessId: demo.business });
    await post(t, message(HANNA, { text: `/start ${codeOf(link)}` }));
    await drain(t);
    const links = await t.run((ctx) => ctx.db.query("telegramLinks").collect());
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ membershipId: demo.membership, userId: demo.user, telegramUserId: String(HANNA) });
    const session = await t.run((ctx) =>
      ctx.db
        .query("telegramSessions")
        .withIndex("by_user", (q) => q.eq("tgUserId", String(HANNA)))
        .unique(),
    );
    expect(session).toMatchObject({ businessId: demo.business, userId: demo.user });
  });

  it("migração: vínculos e sessões de convidado na demo passam para a conta principal (idempotente)", async () => {
    const { t, demo } = await setupDemo();
    const ids = await t.run(async (ctx) => {
      const now = Date.now();
      const guest = await ctx.db.insert("users", { isAnonymous: true });
      const guestM = await ctx.db.insert("memberships", {
        userId: guest,
        businessId: demo.business,
        role: "convidado",
        createdAt: now,
        telegramUserId: String(BIA),
      });
      await ctx.db.insert("telegramLinks", {
        membershipId: guestM,
        businessId: demo.business,
        userId: guest,
        telegramUserId: String(HANNA),
        linkedAt: now - 1000,
      });
      const thread = await ctx.db.insert("chatThreads", {
        businessId: demo.business,
        userId: guest,
        title: "x",
        createdAt: now,
        updatedAt: now,
      });
      const session = await ctx.db.insert("telegramSessions", {
        tgUserId: String(HANNA),
        businessId: demo.business,
        userId: guest,
        threadId: thread,
        lastInboundAt: now,
      });
      return { guestM, session };
    });
    expect(await t.mutation(internal.telegram.migrateDemoGuestLinks, { dryRun: true })).toMatchObject({ moved: 2, sessions: 1 });
    expect(await t.run((ctx) => ctx.db.query("telegramLinks").collect())).toHaveLength(1);
    expect(await t.mutation(internal.telegram.migrateDemoGuestLinks, {})).toMatchObject({ moved: 2, sessions: 1 });
    const links = await t.run((ctx) => ctx.db.query("telegramLinks").collect());
    expect(links.map((l) => [l.membershipId, l.telegramUserId]).sort()).toEqual(
      [
        [demo.membership, String(HANNA)],
        [demo.membership, String(BIA)],
      ].sort(),
    );
    expect((await t.run((ctx) => ctx.db.get(ids.guestM)))?.telegramUserId).toBeUndefined();
    const session = await t.run((ctx) => ctx.db.get(ids.session));
    expect(session).toMatchObject({ userId: demo.user, businessId: demo.business });
    expect(session?.threadId).toBeUndefined();
    expect(await t.mutation(internal.telegram.migrateDemoGuestLinks, {})).toMatchObject({ moved: 0, merged: 0, sessions: 0 });
  });

  it("um Telegram é de uma pessoa: vincular à conta real tira o vínculo da demo", async () => {
    const { t, ids, as, linkDemo } = await setupDemo();
    mockTelegram();
    await linkDemo(OWNER_TG);
    expect(await t.run((ctx) => ctx.db.query("telegramLinks").collect())).toHaveLength(1);
    await linkOwner(t, as, ids.owner, ids.real);
    expect(await t.run((ctx) => ctx.db.query("telegramLinks").collect())).toEqual([]);
    expect((await t.run((ctx) => ctx.db.get(ids.ownerM)))?.telegramUserId).toBe(String(OWNER_TG));
  });
});
