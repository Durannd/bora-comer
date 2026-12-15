// @vitest-environment edge-runtime
// Ravi Close: isolamento, catálogo vivo, checkout público secret-gated e escrita confirmada do copiloto.
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userA = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const userB = await ctx.db.insert("users", { email: "b@exemplo.com" });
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
      isDemo: false,
    };
    const bizA = await ctx.db.insert("businesses", {
      ...base,
      slug: "a",
      name: "Negócio A",
      // Vitrine do Ravi Close: namespace PRÓPRIO (storeSlug/storeActive), nunca o publicSlug da página /n/.
      storeSlug: "loja-a",
      storeActive: true,
      salesWallet: { address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7", cluster: "devnet" as const, connectedBy: "manual" as const, updatedAt: now },
    });
    const bizB = await ctx.db.insert("businesses", { ...base, slug: "b", name: "Negócio B", storeSlug: "loja-b", storeActive: true });
    await ctx.db.insert("memberships", { userId: userA, businessId: bizA, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: userB, businessId: bizB, role: "dono", createdAt: now });
    return { userA, userB, bizA, bizB };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

async function publicIdOf(as: Awaited<ReturnType<typeof setup>>["as"], userId: Id<"users">, businessId: Id<"businesses">, itemId: Id<"catalogItems">): Promise<string> {
  const rows = await as(userId).query(api.catalog.list, { businessId });
  const row = rows.find((item) => item._id === itemId);
  if (!row?.publicId) throw new Error("item sem publicId");
  return row.publicId;
}

const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
});

describe("Ravi Close backend", () => {

  it("limpa erro temporário quando a cotação fica pronta", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Molho extra",
      kind: "produto",
      priceCents: 500,
      availability: "disponivel",
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const created = await t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicId, quantity: 1 });
    await t.mutation(internal.close.patchQuote, { orderId: created._id, quoteAttempts: 1, paymentError: "CoinGecko HTTP 429" });
    let raw = await t.query(internal.close.orderRecordByCode, { code: created.code });
    expect(raw?.paymentError).toBe("CoinGecko HTTP 429");
    await t.mutation(internal.close.patchQuote, {
      orderId: created._id,
      status: "pendente",
      amountToken: "0.015",
      quoteBrlPerToken: 333.33,
      quoteAt: Date.now(),
      quoteExpiresAt: Date.now() + 600000,
      quoteSource: "CoinGecko API",
      quoteEndpoint: "https://api.coingecko.com/api/v3/simple/price",
      paymentUrl: "solana:recipient?amount=0.015",
      paymentError: undefined,
      quoteAttempts: 2,
    });
    raw = await t.query(internal.close.orderRecordByCode, { code: created.code });
    expect(raw?.status).toBe("pendente");
    expect(raw?.paymentError).toBeUndefined();
  });

  it("catálogo é isolado por negócio e item indisponível não vira checkout", async () => {
    const { t, ids, as } = await setup();
    const created = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Smash duplo",
      kind: "produto",
      priceCents: 3200,
      availability: "disponivel",
      stockQuantity: 4,
    });
    expect(created.created).toBe(true);
    await expect(as(ids.userB).query(api.catalog.list, { businessId: ids.bizA })).rejects.toThrow(/Sem acesso/);

    await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      itemId: created.itemId,
      name: "Smash duplo",
      availability: "acabou",
      stockQuantity: 0,
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, created.itemId);
    await expect(
      t.mutation(internal.close.insertPublicOrder, {
        slug: "loja-a",
        itemId: publicId,
        quantity: 1,
      }),
    ).rejects.toThrow(/acabou|pausado/i);
  });

  it("checkout público usa preço do servidor e guarda atribuição", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Batata rústica",
      kind: "produto",
      priceCents: 1899,
      availability: "disponivel",
    });
    const storeLink = await as(ids.userA).mutation(api.links.ensureStore, { businessId: ids.bizA });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const out = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 2,
      linkCode: storeLink.code,
      sourceChannel: "instagram",
      utmSource: "instagram",
      utmCampaign: "lancamento",
    });
    const order = await t.query(internal.close.orderByCode, { code: out.code });
    expect(order?.status).toBe("cotando");
    expect(order?.storeSlug).toBe("loja-a");
    expect(order?.chargeCents).toBe(3798);
    expect(order?.quantity).toBe(2);
    const rawOrder = await t.query(internal.close.orderRecordByCode, { code: out.code });
    expect(rawOrder?.utmCampaign).toBe("lancamento");
    // O canal do checkout público é sempre a loja; origem de campanha vai em UTM/link, não em campo livre do cliente.
    expect(rawOrder?.sourceChannel).toBe("loja");
    expect(rawOrder?.sourceLinkId).toBe(storeLink._id);
    expect(storeLink.target).toBe("loja");
    process.env.APP_URL = "https://app.ravi.test";
    process.env.SITE_URL = "https://auth.convex.test";
    const redirect = await t.mutation(internal.links.recordClick, {
      code: storeLink.code,
      visitor: "v1",
      device: "mobile",
      ua: "Mozilla/5.0",
      method: "GET",
    });
    expect(redirect.kind).toBe("redirect");
    if (redirect.kind === "redirect") {
      expect(redirect.url).toMatch(/^https:\/\/app\.ravi\.test\/loja\/loja-a\?/);
      expect(redirect.url).toContain(`ref=${storeLink.code}`);
    }
    expect(order?.recipientWallet).toBe("Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7");
    expect(order?.paymentUrl).toBeUndefined(); // ainda não cotou: nunca inventa valor cripto
  });

  it("só atribui canal conversa quando existe cartão compatível na sessão", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Molho extra",
      kind: "produto",
      priceCents: 500,
      availability: "disponivel",
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const sessionToken = "sessao-checkout-conversa";
    const conversationId = await t.run(async (ctx) => {
      const now = Date.now();
      return ctx.db.insert("salesConversations", {
        businessId: ids.bizA,
        sessionToken,
        status: "ativa",
        createdAt: now,
        updatedAt: now,
      });
    });

    const forged = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 1,
      sessionToken,
      sourceChannel: "conversa",
    });
    const forgedRaw = await t.query(internal.close.orderRecordByCode, { code: forged.code });
    expect(forgedRaw?.sourceChannel).toBe("loja");

    await t.run(async (ctx) => {
      await ctx.db.insert("salesMessages", {
        businessId: ids.bizA,
        conversationId,
        role: "assistant",
        content: "Posso montar 2 × Molho extra.",
        status: "ok",
        checkoutItemId: item.itemId,
        checkoutQuantity: 2,
        checkoutChargeType: "total",
        createdAt: Date.now(),
      });
    });

    const valid = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 2,
      sessionToken,
      sourceChannel: "conversa",
    });
    const validRaw = await t.query(internal.close.orderRecordByCode, { code: valid.code });
    expect(validRaw?.sourceChannel).toBe("conversa");
    expect(validRaw?.conversationId).toBe(conversationId);

    const mismatched = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 1,
      sessionToken,
      sourceChannel: "conversa",
    });
    const mismatchedRaw = await t.query(internal.close.orderRecordByCode, { code: mismatched.code });
    expect(mismatchedRaw?.sourceChannel).toBe("loja");
  });

  it("rejeita quantidade inválida em vez de cobrar uma quantidade não pedida", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Molho extra",
      kind: "produto",
      priceCents: 500,
      availability: "disponivel",
      stockQuantity: 30,
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    for (const quantity of [0, -1, 1.5, 21]) {
      await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicId, quantity })).rejects.toThrow(/quantidade/i);
    }
  });

  it("loja pública mostra catálogo ativo sem vazar itens inativos", async () => {
    const { t, ids, as } = await setup();
    const visible = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Milkshake",
      priceCents: 2200,
      availability: "disponivel",
    });
    const hidden = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Item oculto",
      priceCents: 100,
      active: false,
    });
    const store = await t.query(internal.close.publicStore, { slug: "loja-a" });
    const visiblePublicId = await publicIdOf(as, ids.userA, ids.bizA, visible.itemId);
    expect(store?.items.map((i) => i.id)).toContain(visiblePublicId);
    expect(store?.items.map((i) => i.id)).not.toContain(visible.itemId);
    expect(store?.items.map((i) => i.id)).not.toContain(hidden.itemId);
    expect(store?.payment.cluster).toBe("devnet");
  });

  it("copiloto propõe atualizar catálogo e executa só depois da confirmação no cartão", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Burger vegetariano",
      priceCents: 3400,
      availability: "disponivel",
      stockQuantity: 8,
    });
    const threadId = await t.run(async (ctx) =>
      ctx.db.insert("chatThreads", { businessId: ids.bizA, userId: ids.userA, title: "teste", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const proposal = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "atualizar_catalogo",
      args: JSON.stringify({ nome: "burger vegetariano", disponibilidade: "acabou", estoque: 0, observacao: "o vegetariano acabou" }),
    });
    expect("label" in proposal && proposal.label).toContain("Burger vegetariano");
    if (!("args" in proposal)) throw new Error("proposta inválida");
    const messageId = await t.run(async (ctx) =>
      ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso atualizar?",
        status: "ok",
        pendingAction: { tool: "atualizar_catalogo", args: JSON.stringify(proposal.args), label: proposal.label },
        createdAt: Date.now(),
      }),
    );
    const result = await as(ids.userA).mutation(api.copilot.confirmAction, { messageId, accept: true });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("catálogo vivo atualizado");
    const rows = await as(ids.userA).query(api.catalog.list, { businessId: ids.bizA });
    expect(rows.find((row) => row._id === item.itemId)?.availability).toBe("acabou");
  });

  it("copiloto valida checkout no servidor e cria pedido com cotação agendada", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Smash duplo",
      priceCents: 3200,
      availability: "disponivel",
    });
    const threadId = await t.run(async (ctx) =>
      ctx.db.insert("chatThreads", { businessId: ids.bizA, userId: ids.userA, title: "teste", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const proposal = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "criar_checkout",
      args: JSON.stringify({ nome: "smash duplo", quantidade: 2, origem: "whatsapp" }),
    });
    expect("erro" in proposal).toBe(false);
    if (!("args" in proposal)) throw new Error("proposta inválida");
    const messageId = await t.run(async (ctx) =>
      ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso criar?",
        status: "ok",
        pendingAction: { tool: "criar_checkout", args: JSON.stringify(proposal.args), label: proposal.label },
        createdAt: Date.now(),
      }),
    );
    const result = await as(ids.userA).mutation(api.copilot.confirmAction, { messageId, accept: true });
    expect(result.ok).toBe(true);
    expect(result.message).toContain("/checkout/");
    const orders = await as(ids.userA).query(api.close.orders, { businessId: ids.bizA, limit: 10 });
    expect(orders[0]?.chargeCents).toBe(6400);
    expect(orders[0]?.status).toBe("cotando");
    expect(orders[0]?.paymentCluster).toBe("devnet");
    expect(orders[0]?.sourceChannel).toBe("whatsapp");
    expect(item.itemId).toBeTruthy();
  });

  it("conversa pública usa capability aleatória e não reabre conversa de token inválido", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Smash duplo",
      priceCents: 3200,
      availability: "disponivel",
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const first = await t.mutation(internal.salesAgent.prepareMessage, {
      slug: "loja-a",
      itemId: publicId,
      text: "ainda tem?",
    });
    expect(first.sessionToken.length).toBeGreaterThanOrEqual(32);
    const continued = await t.mutation(internal.salesAgent.prepareMessage, {
      slug: "loja-a",
      sessionToken: first.sessionToken,
      text: "quanto custa?",
    });
    expect(continued.conversationId).toBe(first.conversationId);
    const invalid = await t.mutation(internal.salesAgent.prepareMessage, {
      slug: "loja-a",
      sessionToken: "x".repeat(43),
      text: "oi",
    });
    expect(invalid.conversationId).not.toBe(first.conversationId);
    const publicView = await t.query(internal.salesAgent.publicConversation, { sessionToken: first.sessionToken });
    expect(publicView?.messages.length).toBe(2);
    expect(await t.query(internal.salesAgent.publicConversation, { sessionToken: invalid.sessionToken })).not.toBeNull();
  });
  it("link de outro negócio não vira atribuição e venda paga zera estoque com fato auditado", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Combo da casa",
      priceCents: 5000,
      availability: "disponivel",
      stockQuantity: 2,
    });
    await as(ids.userB).mutation(api.close.saveWallet, {
      businessId: ids.bizB,
      address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
      cluster: "devnet",
      connectedBy: "manual",
    });
    const foreignLink = await as(ids.userB).mutation(api.links.ensureStore, { businessId: ids.bizB });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const order = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 2,
      linkCode: foreignLink.code,
    });
    expect(order.sourceLinkId).toBeUndefined();

    const paid = await t.mutation(internal.close.markPaid, { orderId: order._id, signature: "sig-teste" });
    expect(paid.already).toBe(false);
    const rows = await as(ids.userA).query(api.catalog.list, { businessId: ids.bizA });
    const updated = rows.find((row) => row._id === item.itemId);
    expect(updated?.stockQuantity).toBe(0);
    expect(updated?.availability).toBe("acabou");
    const events = await as(ids.userA).query(api.catalog.events, { businessId: ids.bizA, limit: 5 });
    expect(events.some((event) => event.kind === "estoque" && event.text.includes("Venda confirmada"))).toBe(true);
    const store = await t.query(internal.close.publicStore, { slug: "loja-a" });
    expect(store?.items.find((row) => row.id === publicId)?.availability).toBe("acabou");
  });

  it("ativo SOL/USDC da carteira chega à vitrine e ao pedido sem custódia", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Corte executivo",
      priceCents: 9000,
      availability: "disponivel",
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    expect((await t.query(internal.close.publicStore, { slug: "loja-a" }))?.payment.token).toBe("USDC");
    expect((await t.query(internal.close.publicStore, { slug: "LOJA-A" }))?.business.slug).toBe("loja-a");

    await as(ids.userA).mutation(api.close.saveWallet, {
      businessId: ids.bizA,
      address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
      cluster: "devnet",
      connectedBy: "manual",
      token: "SOL",
    });
    expect((await t.query(internal.close.publicStore, { slug: "loja-a" }))?.payment.token).toBe("SOL");
    const order = await t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicId, quantity: 1 });
    expect(order.paymentToken).toBe("SOL");
    expect(order.recipientWallet).toBe("Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7");
  });

  it("checkout aberto reserva estoque só até expirar ou cancelar", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Batata da casa",
      priceCents: 1800,
      availability: "disponivel",
      stockQuantity: 2,
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const first = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 2,
    });
    await expect(
      t.mutation(internal.close.insertPublicOrder, {
        slug: "loja-a",
        itemId: publicId,
        quantity: 1,
      }),
    ).rejects.toThrow(/reservado|livres|insuficiente/i);
    await t.mutation(internal.close.markExpired, { orderId: first._id });
    const second = await t.mutation(internal.close.insertPublicOrder, {
      slug: "loja-a",
      itemId: publicId,
      quantity: 1,
    });
    expect(second.catalogItemId).toBe(item.itemId);
  });

  it("limita checkouts abertos por item mesmo sem visitor nem token de sessão", async () => {
    const { t, ids, as } = await setup();
    const itemA = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Serviço sem estoque",
      kind: "servico",
      priceCents: 5000,
      availability: "disponivel",
    });
    const itemB = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Outro serviço",
      kind: "servico",
      priceCents: 5000,
      availability: "disponivel",
    });
    const publicA = await publicIdOf(as, ids.userA, ids.bizA, itemA.itemId);
    const publicB = await publicIdOf(as, ids.userA, ids.bizA, itemB.itemId);
    const opened: Array<Id<"salesOrders">> = [];
    for (let index = 0; index < 8; index++) {
      const order = await t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicA, quantity: 1 });
      opened.push(order._id);
    }
    await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicA, quantity: 1 })).rejects.toThrow(/muitos checkouts abertos/i);

    // O teto é por item: outro item continua vendável, e expirar um checkout libera uma vaga.
    await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicB, quantity: 1 })).resolves.toMatchObject({ catalogItemId: itemB.itemId });
    await t.mutation(internal.close.markExpired, { orderId: opened[0] });
    await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicA, quantity: 1 })).resolves.toMatchObject({ catalogItemId: itemA.itemId });
  });

  it("agente comprador tem teto por loja mesmo sem token de sessão", async () => {
    const { t, ids } = await setup();
    await t.run(async (ctx) => {
      const now = Date.now();
      const conversationId = await ctx.db.insert("salesConversations", {
        businessId: ids.bizA,
        sessionToken: "sessao-cap",
        status: "ativa",
        createdAt: now,
        updatedAt: now,
      });
      for (let index = 0; index < 100; index++) {
        await ctx.db.insert("salesMessages", {
          businessId: ids.bizA,
          conversationId,
          role: "user",
          content: `pergunta ${index}`,
          status: "ok",
          createdAt: now - index * 1000,
        });
      }
    });
    await expect(t.mutation(internal.salesAgent.prepareMessage, { slug: "loja-a", text: "tem smash?" })).rejects.toThrow(/muitas mensagens/i);
  });

  it("migração idempotente abre o Ravi Close numa demo antiga sem apagar nem sobrescrever", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    const demoId = await t.run(async (ctx) =>
      ctx.db.insert("businesses", {
        slug: "bora-comer",
        name: "Bora Comer",
        niche: "hamburgueria",
        city: "Curitiba, PR",
        neighborhood: "Mercês",
        latitude: -25.4,
        longitude: -49.2,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
        isDemo: true,
        createdAt: now,
      }),
    );

    const first = await t.mutation(internal.seed.ensureCloseDemoOps, {});
    expect(first.patched).toEqual(expect.arrayContaining(["storeSlug", "storeActive", "salesWallet"]));
    expect(first.catalogInserted).toBe(6);
    await t.mutation(internal.catalog.ensurePublicIds, { businessId: demoId });
    const store = await t.query(internal.close.publicStore, { slug: "bora-comer" });
    expect(store?.payment).toMatchObject({ token: "SOL", cluster: "devnet" });
    expect(store?.items).toHaveLength(6);

    const second = await t.mutation(internal.seed.ensureCloseDemoOps, {});
    expect(second.patched).toEqual([]);
    expect(second.catalogInserted).toBe(0);

    // Se alguém desligou a loja depois, a migração não liga de novo nem sobrescreve a carteira.
    await t.run(async (ctx) => ctx.db.patch(demoId, { storeActive: false }));
    await t.mutation(internal.seed.ensureCloseDemoOps, {});
    const after = await t.run(async (ctx) => ctx.db.get(demoId));
    expect(after?.storeActive).toBe(false);
    expect(after?.salesWallet?.token).toBe("SOL");
  });


});
