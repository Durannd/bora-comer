// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Comprador público no Telegram: deep link da loja → agente de vendas → confirmação explícita →
// checkout Solana atribuído à conversa, sem abrir membership nem copiloto do dono.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const BUYER_TG = 710001;

type Call = { method: string; body: Record<string, unknown> };

function mockTelegram() {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m || m[1] !== TOKEN) return Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 });
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({ method: m[2], body });
      return Response.json({ ok: true, result: { message_id: calls.length } });
    }),
  );
  return { calls };
}

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const business = await ctx.db.insert("businesses", {
      slug: "teste",
      storeSlug: "loja-teste",
      storeActive: true,
      name: "Loja Teste",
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
      isDemo: false,
      salesWallet: {
        address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
        cluster: "devnet" as const,
        token: "SOL" as const,
        connectedBy: "manual" as const,
        updatedAt: now,
      },
    });
    await ctx.db.insert("memberships", { userId: owner, businessId: business, role: "dono", createdAt: now });
    return { owner, business };
  });
  return { t, ids, asOwner: t.withIdentity({ subject: `${ids.owner}|sessao` }) };
}

let updateSeq = 2000;
const nowSec = () => Math.floor(Date.now() / 1000);
function message(from: number, extra: Record<string, unknown>) {
  return {
    update_id: ++updateSeq,
    message: { message_id: updateSeq, from: { id: from, is_bot: false, first_name: "Cliente" }, chat: { id: from, type: "private" }, date: nowSec(), ...extra },
  };
}
function callback(from: number, data: string) {
  return {
    update_id: ++updateSeq,
    callback_query: {
      id: `cb-${updateSeq}`,
      from: { id: from, is_bot: false, first_name: "Cliente" },
      message: { message_id: 1, chat: { id: from, type: "private" }, date: nowSec() },
      data,
    },
  };
}
async function post(t: Awaited<ReturnType<typeof setup>>["t"], body: unknown) {
  return t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
}
async function drain(t: Awaited<ReturnType<typeof setup>>["t"]) {
  for (let i = 0; i < 4; i++) await t.finishAllScheduledFunctions(() => undefined, 200);
}
const buyerMessages = (calls: Call[]) => calls.filter((c) => c.method === "sendMessage" && String(c.body.chat_id) === String(BUYER_TG));

const ENV = { ...process.env };
beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "BocaTesteBot";
  process.env.APP_URL = "https://ravi.test";
});
afterEach(() => {
  process.env = { ...ENV };
  vi.unstubAllGlobals();
});

describe("telegram · comprador público", () => {
  it("deep link abre o agente da loja e só cria checkout depois da confirmação explícita", async () => {
    const { t, ids, asOwner } = await setup();
    const { calls } = mockTelegram();
    await asOwner.mutation(api.catalog.upsert, {
      businessId: ids.business,
      name: "Molho da casa",
      kind: "produto",
      priceCents: 500,
      stockQuantity: 5,
      availability: "disponivel",
    });
    await t.mutation(internal.close.savePrice, {
      key: "solana:brl",
      rate: 325,
      endpoint: "https://api.coingecko.com/api/v3/simple/price",
      sourceLabel: "CoinGecko API",
    });

    expect((await post(t, message(BUYER_TG, { text: "/start agente_loja-teste" }))).status).toBe(200);
    await drain(t);
    expect(String(buyerMessages(calls).at(-1)?.body.text)).toContain("agente de <b>Loja Teste</b>");
    expect(await t.run((ctx) => ctx.db.query("salesOrders").collect())).toHaveLength(0);

    await post(t, message(BUYER_TG, { text: "quero 1 molho" }));
    await drain(t);
    const suggestion = buyerMessages(calls).at(-1);
    expect(String(suggestion?.body.text)).toContain("Posso montar 1 × Molho da casa");
    expect(suggestion?.body.reply_markup).toMatchObject({ inline_keyboard: [[{ text: "Confirmar e pagar", callback_data: "tb:confirm" }], [{ text: "Sair da loja", callback_data: "tb:sair" }]] });
    expect(await t.run((ctx) => ctx.db.query("salesOrders").collect())).toHaveLength(0);

    await post(t, callback(BUYER_TG, "tb:confirm"));
    await drain(t);
    const orders = await t.run((ctx) => ctx.db.query("salesOrders").collect());
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      title: "Molho da casa",
      quantity: 1,
      status: "pendente",
      sourceChannel: "conversa",
      utmSource: "telegram",
      utmMedium: "agente",
    });
    const payment = buyerMessages(calls).at(-1);
    expect(String(payment?.body.text)).toContain("Pedido criado");
    expect(payment?.body.reply_markup).toMatchObject({
      inline_keyboard: [[{ text: "Sair da loja", callback_data: "tb:sair" }], [{ text: "Abrir pagamento", url: `https://ravi.test/checkout/${orders[0].code}` }]],
    });

    // Segundo clique não duplica o pedido aberto: volta o mesmo checkout.
    await post(t, callback(BUYER_TG, "tb:confirm"));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("salesOrders").collect())).toHaveLength(1);
    expect(String(buyerMessages(calls).at(-1)?.body.text)).toContain("já tem este pedido aberto");

    // Se o comprador muda o pedido antes de pagar, a última sugestão manda: não reabrimos o carrinho antigo.
    await post(t, message(BUYER_TG, { text: "quero 2 molho" }));
    await drain(t);
    await post(t, callback(BUYER_TG, "tb:confirm"));
    await drain(t);
    const changed = await t.run((ctx) => ctx.db.query("salesOrders").collect());
    expect(changed).toHaveLength(2);
    expect(changed.map((order) => order.quantity).sort()).toEqual([1, 2]);
  });

  it("comprador sem deep link continua fora do copiloto; /sair encerra só a conversa da loja", async () => {
    const { t, ids, asOwner } = await setup();
    const { calls } = mockTelegram();
    await asOwner.mutation(api.catalog.upsert, { businessId: ids.business, name: "Molho", kind: "produto", priceCents: 500, availability: "disponivel" });

    await post(t, message(BUYER_TG, { text: "quero 1 molho" }));
    await drain(t);
    expect(String(buyerMessages(calls).at(-1)?.body.text)).toContain("Ainda não sei de qual negócio você cuida");
    expect(await t.run((ctx) => ctx.db.query("salesMessages").collect())).toHaveLength(0);

    await post(t, message(BUYER_TG, { text: "/start agente_loja-teste" }));
    await drain(t);
    await post(t, message(BUYER_TG, { text: "/sair" }));
    await drain(t);
    expect(String(buyerMessages(calls).at(-1)?.body.text)).toContain("você saiu da loja");
    expect((await t.run((ctx) => ctx.db.query("telegramBuyerSessions").collect()))[0]?.status).toBe("encerrada");
  });

  describe("dono que também abriu o link da loja", () => {
    const codeOf = (link: string) => new URL(link).searchParams.get("start")!;
    const buyerRows = (t: Awaited<ReturnType<typeof setup>>["t"]) => t.run((ctx) => ctx.db.query("telegramBuyerSessions").collect());

    it("o código de Conectar Telegram vale mesmo com a conversa da loja aberta", async () => {
      const { t, ids, asOwner } = await setup();
      const { calls } = mockTelegram();
      await post(t, message(BUYER_TG, { text: "/start agente_loja-teste" }));
      await drain(t);
      const { link } = await asOwner.mutation(api.telegram.createLinkCode, { businessId: ids.business });
      await post(t, message(BUYER_TG, { text: `/start ${codeOf(link)}` }));
      await drain(t);
      expect(String(buyerMessages(calls).at(-1)?.body.text)).toContain("Este é o Ravi da <b>Loja Teste</b>");
      const member = await t.run((ctx) => ctx.db.query("memberships").first());
      expect(member?.telegramUserId).toBe(String(BUYER_TG));
      expect((await buyerRows(t)).every((r) => r.status === "encerrada")).toBe(true);
    });

    async function linkedInStore() {
      const s = await setup();
      const { calls } = mockTelegram();
      await s.t.run(async (ctx) => {
        const m = await ctx.db.query("memberships").first();
        await ctx.db.patch(m!._id, { telegramUserId: String(BUYER_TG) });
      });
      await post(s.t, message(BUYER_TG, { text: "/start agente_loja-teste" }));
      await drain(s.t);
      expect((await buyerRows(s.t)).map((r) => r.status)).toEqual(["ativa"]);
      return { ...s, calls };
    }

    it("foto de quem já é vinculado encerra a conversa da loja", async () => {
      const { t } = await linkedInStore();
      await post(t, message(BUYER_TG, { photo: [{ file_id: "f1", file_unique_id: "u1", width: 10, height: 10, file_size: 100 }] }));
      await drain(t);
      expect((await buyerRows(t)).map((r) => r.status)).toEqual(["encerrada"]);
    });

    it("/start sem código volta ao assistente sem desconectar", async () => {
      const { t, calls } = await linkedInStore();
      await post(t, message(BUYER_TG, { text: "/start" }));
      await drain(t);
      expect((await buyerRows(t)).map((r) => r.status)).toEqual(["encerrada"]);
      expect(String(buyerMessages(calls).at(-1)?.body.text)).not.toContain("agente de <b>Loja Teste</b>");
      expect((await t.run((ctx) => ctx.db.query("memberships").first()))?.telegramUserId).toBe(String(BUYER_TG));
    });

    it("conversa de loja parada há mais de 1 h não prende quem já é vinculado", async () => {
      const { t } = await linkedInStore();
      await t.run(async (ctx) => {
        const old = Date.now() - 2 * 60 * 60 * 1000;
        const row = (await ctx.db.query("telegramBuyerSessions").first())!;
        await ctx.db.patch(row._id, { updatedAt: old });
        await ctx.db.patch(row.conversationId, { updatedAt: old });
      });
      await post(t, message(BUYER_TG, { text: "oi" }));
      await drain(t);
      expect((await buyerRows(t)).map((r) => r.status)).toEqual(["encerrada"]);
    });
  });
});
