// @vitest-environment edge-runtime
// Ravi Close: isolamento, catálogo vivo, checkout público secret-gated e escrita confirmada do copiloto.
/// <reference types="vite/client" />
import { getPublicKeyAsync, signAsync, utils as ed25519Utils } from "@noble/ed25519";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { base58Encode, walletDirectMessage, walletLinkMessage } from "../convex/lib/solana";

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
  vi.unstubAllGlobals();
});

describe("Ravi Close backend", () => {

  it("modo vitrine abre sem carteira, usa informações públicas e bloqueia checkout", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userB);
    await owner.mutation(api.close.saveStoreMode, { businessId: ids.bizB, mode: "vitrine" });
    await owner.mutation(api.close.saveStoreTheme, { businessId: ids.bizB, template: "editorial", motion: "minimo" });
    await owner.mutation(api.close.setStoreActive, { businessId: ids.bizB, active: false });
    await expect(owner.mutation(api.close.setStoreActive, { businessId: ids.bizB, active: true })).rejects.toThrow(/Cadastre um item ou uma informação/);

    await owner.mutation(api.catalog.upsert, {
      businessId: ids.bizB,
      name: "Item comum",
      kind: "produto",
      availability: "disponivel",
    });
    const item = await owner.mutation(api.catalog.upsert, {
      businessId: ids.bizB,
      name: "Menu do dia",
      kind: "produto",
      availability: "disponivel",
      category: "Almoço",
      featured: true,
      tags: ["da casa"],
    });
    await owner.mutation(api.close.setStoreActive, { businessId: ids.bizB, active: true });
    const store = await t.query(internal.close.publicStore, { slug: "loja-b" });
    expect(store?.mode).toBe("vitrine");
    expect(store?.theme).toEqual({ template: "editorial", motion: "minimo" });
    expect(store?.checkoutEnabled).toBe(false);
    expect(store?.items[0]?.category).toBe("Almoço");
    expect(store?.items[0]?.featured).toBe(true);

    // A troca para venda não é um beco sem saída: a carteira aparece na sequência e o checkout
    // continua bloqueado pelo backend até ela existir.
    await owner.mutation(api.close.saveStoreMode, { businessId: ids.bizB, mode: "venda" });
    const saleWithoutWallet = await t.query(internal.close.publicStore, { slug: "loja-b" });
    expect(saleWithoutWallet?.mode).toBe("venda");
    expect(saleWithoutWallet?.checkoutEnabled).toBe(false);
    await owner.mutation(api.close.saveStoreMode, { businessId: ids.bizB, mode: "vitrine" });

    const publicId = await publicIdOf(as, ids.userB, ids.bizB, item.itemId);
    await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-b", itemId: publicId, quantity: 1 })).rejects.toThrow(/não fecha pedido online/i);
  });

  it("prévia temporária abre loja fechada só com token válido e rotação invalida o anterior", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userB);
    await owner.mutation(api.close.setStoreActive, { businessId: ids.bizB, active: false });
    // Negócio que nunca abriu a loja pode ainda não ter storeSlug persistido: a prévia usa o slug interno e reserva o endereço.
    await t.run(async (ctx) => ctx.db.patch(ids.bizB, { storeSlug: undefined }));
    expect(await t.query(internal.close.publicStore, { slug: "b" })).toBeNull();
    expect(await t.query(internal.close.publicStore, { slug: "b", previewToken: "x".repeat(32) })).toBeNull();

    const first = await owner.mutation(api.close.createStorePreviewLink, { businessId: ids.bizB });
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(first.expiresAt).toBeGreaterThan(Date.now() + 23 * 60 * 60 * 1000);
    const preview = await t.query(internal.close.publicStore, { slug: "b", previewToken: first.token });
    expect(preview).toMatchObject({ preview: true, checkoutEnabled: false });
    expect(preview?.business.slug).toBe("b");
    expect((await t.run(async (ctx) => ctx.db.get(ids.bizB)))?.storeSlug).toBe("b");

    const second = await owner.mutation(api.close.createStorePreviewLink, { businessId: ids.bizB });
    expect(await t.query(internal.close.publicStore, { slug: "b", previewToken: first.token })).toBeNull();
    expect((await t.query(internal.close.publicStore, { slug: "b", previewToken: second.token }))?.preview).toBe(true);

    await t.run(async (ctx) => ctx.db.patch(ids.bizB, { storePreviewExpiresAt: Date.now() - 1 }));
    expect(await t.query(internal.close.publicStore, { slug: "b", previewToken: second.token })).toBeNull();
  });

  it("desconectar carteira não fecha vitrine sem cobrança", async () => {
    const { ids, as } = await setup();
    const owner = as(ids.userA);
    await owner.mutation(api.close.saveStoreMode, { businessId: ids.bizA, mode: "vitrine" });
    await owner.mutation(api.close.disconnectWallet, { businessId: ids.bizA });
    const settings = await owner.query(api.close.settings, { businessId: ids.bizA });
    expect(settings.store.mode).toBe("vitrine");
    expect(settings.store.active).toBe(true);
    expect(settings.wallet).toBeNull();
  });

  it("conecta carteira por link público de uso único e nunca reutiliza o código", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userA);
    await owner.mutation(api.close.disconnectWallet, { businessId: ids.bizA });
    const created = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "USDC" });
    expect(created.code).toMatch(/^[A-Za-z0-9_-]{32}$/);

    const preview = await t.query(internal.close.walletLinkPreview, { code: created.code });
    expect(preview?.businessName).toBe("Negócio A");
    expect(preview?.token).toBe("USDC");

    const address = "11111111111111111111111111111111";
    await t.mutation(internal.close.completeWalletLink, { code: created.code, address });
    const business = await t.run(async (ctx) => ctx.db.get(ids.bizA));
    expect(business?.salesWallet).toMatchObject({ address, cluster: "devnet", token: "USDC", connectedBy: "wallet" });
    expect(await t.query(internal.close.walletLinkPreview, { code: created.code })).toBeNull();
    await expect(t.mutation(internal.close.completeWalletLink, { code: created.code, address })).rejects.toThrow(/expirou ou já foi usado/);
  });

  it("conexão direta do dono verifica assinatura sem criar link bearer", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userA);
    const privateKey = ed25519Utils.randomPrivateKey();
    const publicKey = await getPublicKeyAsync(privateKey);
    const address = base58Encode(publicKey);
    const signedAt = Date.now();
    const message = new TextEncoder().encode(walletDirectMessage(String(ids.bizA), address, signedAt));
    const signature = base58Encode(await signAsync(message, privateKey));

    const wrongBusiness = new TextEncoder().encode(walletDirectMessage(String(ids.bizB), address, signedAt));
    const wrongSignature = base58Encode(await signAsync(wrongBusiness, privateKey));
    await expect(
      owner.action(api.close.saveWalletSigned, { businessId: ids.bizA, address, cluster: "devnet", token: "USDC", signature: wrongSignature, signedAt }),
    ).rejects.toThrow(/não confirmou este endereço/);

    const staleAt = signedAt - 11 * 60 * 1000;
    const staleSignature = base58Encode(await signAsync(new TextEncoder().encode(walletDirectMessage(String(ids.bizA), address, staleAt)), privateKey));
    await expect(
      owner.action(api.close.saveWalletSigned, { businessId: ids.bizA, address, cluster: "devnet", token: "USDC", signature: staleSignature, signedAt: staleAt }),
    ).rejects.toThrow(/assinatura da carteira expirou/);

    const completed = await owner.action(api.close.saveWalletSigned, { businessId: ids.bizA, address, cluster: "devnet", token: "USDC", signature, signedAt });
    expect(completed).toEqual({ ok: true });
    const business = await t.run(async (ctx) => ctx.db.get(ids.bizA));
    expect(business?.salesWallet).toMatchObject({ address, cluster: "devnet", token: "USDC", connectedBy: "wallet" });
    const bearerLinks = await t.run(async (ctx) => ctx.db.query("walletLinkCodes").collect());
    expect(bearerLinks).toHaveLength(0);
  });

  it("link público de carteira exige assinatura válida do endereço conectado", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userA);
    await owner.mutation(api.close.disconnectWallet, { businessId: ids.bizA });
    const created = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "SOL" });
    const privateKey = ed25519Utils.randomPrivateKey();
    const publicKey = await getPublicKeyAsync(privateKey);
    const address = base58Encode(publicKey);

    const weakAddress = base58Encode(new Uint8Array(32));
    const weak = await t.action(internal.close.completeWalletLinkAction, {
      code: created.code,
      address: weakAddress,
      signature: base58Encode(new Uint8Array(64)),
    });
    expect(weak.ok).toBe(false);
    expect(await t.query(internal.close.walletLinkPreview, { code: created.code })).not.toBeNull();

    const wrongMessage = base58Encode(await signAsync(new TextEncoder().encode("mensagem errada"), privateKey));
    const wrong = await t.action(internal.close.completeWalletLinkAction, { code: created.code, address, signature: wrongMessage });
    expect(wrong.ok).toBe(false);
    expect(await t.query(internal.close.walletLinkPreview, { code: created.code })).not.toBeNull();

    const message = new TextEncoder().encode(walletLinkMessage(created.code, address));
    const signature = base58Encode(await signAsync(message, privateKey));
    const completed = await t.action(internal.close.completeWalletLinkAction, { code: created.code, address, signature });
    expect(completed).toEqual({ ok: true });
    const business = await t.run(async (ctx) => ctx.db.get(ids.bizA));
    expect(business?.salesWallet).toMatchObject({ address, cluster: "devnet", token: "SOL", connectedBy: "wallet" });
    expect(await t.query(internal.close.walletLinkPreview, { code: created.code })).toBeNull();
  });

  it("link bearer não substitui uma carteira já conectada por outro endereço", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userA);
    await owner.mutation(api.close.disconnectWallet, { businessId: ids.bizA });
    const firstAddress = base58Encode(new Uint8Array(32).fill(1));
    const otherAddress = base58Encode(new Uint8Array(32).fill(2));
    const first = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "SOL" });
    await t.mutation(internal.close.completeWalletLink, { code: first.code, address: firstAddress });

    const second = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "SOL" });
    await expect(t.mutation(internal.close.completeWalletLink, { code: second.code, address: otherAddress })).rejects.toThrow(/Já existe uma carteira conectada/);
    const business = await t.run(async (ctx) => ctx.db.get(ids.bizA));
    expect(business?.salesWallet?.address).toBe(firstAddress);
    expect(await t.query(internal.close.walletLinkPreview, { code: second.code })).not.toBeNull();
  });

  it("criar novo link de carteira invalida o anterior e endereço inválido não consome o código", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userA);
    await owner.mutation(api.close.disconnectWallet, { businessId: ids.bizA });
    const first = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "SOL" });
    const second = await owner.mutation(api.close.createWalletLink, { businessId: ids.bizA, cluster: "devnet", token: "SOL" });
    expect(await t.query(internal.close.walletLinkPreview, { code: first.code })).toBeNull();
    expect(await t.query(internal.close.walletLinkPreview, { code: second.code })).not.toBeNull();

    await expect(t.mutation(internal.close.completeWalletLink, { code: second.code, address: "endereco-invalido" })).rejects.toThrow(/Endereço público de Solana inválido/);
    expect(await t.query(internal.close.walletLinkPreview, { code: second.code })).not.toBeNull();
  });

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
    const publicBeforeQuote = await t.query(internal.close.orderByCode, { code: created.code });
    expect(publicBeforeQuote?.paymentError).toBe("cotação indisponível no momento");
    expect(publicBeforeQuote?.paymentError).not.toContain("429");
    const quoteExpiresAt = Date.now() + 600000;
    await t.mutation(internal.close.patchQuote, {
      orderId: created._id,
      status: "pendente",
      amountToken: "0.015",
      quoteBrlPerToken: 333.33,
      quoteAt: Date.now(),
      quoteExpiresAt,
      expiresAt: quoteExpiresAt,
      quoteSource: "CoinGecko API",
      quoteEndpoint: "https://api.coingecko.com/api/v3/simple/price",
      paymentUrl: "solana:recipient?amount=0.015",
      paymentError: undefined,
      quoteAttempts: 2,
    });
    raw = await t.query(internal.close.orderRecordByCode, { code: created.code });
    expect(raw?.status).toBe("pendente");
    expect(raw?.paymentError).toBeUndefined();
    expect(raw?.expiresAt).toBe(raw?.quoteExpiresAt);
  });

  it("pedido vencido dentro da graça faz uma última leitura antes de expirar", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Suco da casa",
      kind: "produto",
      priceCents: 900,
      stockQuantity: 3,
      availability: "disponivel",
    });
    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    const created = await t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicId, quantity: 1 });
    await t.mutation(internal.close.patchQuote, {
      orderId: created._id,
      status: "pendente",
      amountToken: "0.01",
      quoteBrlPerToken: 90,
      quoteAt: Date.now() - 700000,
      quoteExpiresAt: Date.now() - 1000,
      expiresAt: Date.now() - 1000,
      paymentUrl: "solana:recipient?amount=0.01",
      paymentError: undefined,
      quoteAttempts: 1,
    });
    process.env.SOLANA_RPC_URL = "https://mainnet.example";
    delete process.env.SOLANA_DEVNET_RPC_URL;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({ result: [] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await t.action(internal.close.verifyOrder, { orderId: created._id, force: true });
    const raw = await t.query(internal.close.orderRecordByCode, { code: created.code });
    expect(raw?.status).toBe("expirado");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.devnet.solana.com");
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { params?: unknown[] };
    expect(firstBody.params?.[1]).toMatchObject({ limit: 50, commitment: "finalized" });

    // Um patch de cotação atrasado não ressuscita o pedido expirado nem consome RPC depois da graça.
    await t.mutation(internal.close.patchQuote, {
      orderId: created._id,
      status: "pendente",
      expiresAt: Date.now() - 301000,
      paymentError: undefined,
      quoteAttempts: 2,
    });
    expect((await t.query(internal.close.orderRecordByCode, { code: created.code }))?.status).toBe("expirado");
    fetchMock.mockClear();
    await t.action(internal.close.verifyOrder, { orderId: created._id, force: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await t.query(internal.close.orderRecordByCode, { code: created.code }))?.status).toBe("expirado");
    const catalog = await as(ids.userA).query(api.catalog.list, { businessId: ids.bizA });
    expect(catalog.find((row) => row._id === item.itemId)?.stockQuantity).toBe(3);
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

  it("limpar campos opcionais na edição remove os valores antigos", async () => {
    const { ids, as } = await setup();
    const created = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Combo da casa",
      kind: "produto",
      description: "Descrição antiga",
      priceCents: 4200,
      unit: "un",
      stockQuantity: 8,
      depositCents: 1000,
      durationMinutes: 30,
      category: "Combos",
      sortOrder: 2,
      availability: "disponivel",
    });
    await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      itemId: created.itemId,
      name: "Combo da casa",
      description: null,
      priceCents: null,
      unit: null,
      stockQuantity: null,
      depositCents: null,
      durationMinutes: null,
      category: null,
      sortOrder: null,
    });
    const rows = await as(ids.userA).query(api.catalog.list, { businessId: ids.bizA });
    const item = rows.find((row) => row._id === created.itemId);
    expect(item).toBeTruthy();
    expect(item?.description).toBeUndefined();
    expect(item?.priceCents).toBeUndefined();
    expect(item?.unit).toBeUndefined();
    expect(item?.stockQuantity).toBeUndefined();
    expect(item?.depositCents).toBeUndefined();
    expect(item?.durationMinutes).toBeUndefined();
    expect(item?.category).toBeUndefined();
    expect(item?.sortOrder).toBeUndefined();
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

  it("checkout do dono rejeita origem de outro negócio e sinal inválido", async () => {
    const { t, ids, as } = await setup();
    const item = await as(ids.userA).mutation(api.catalog.upsert, {
      businessId: ids.bizA,
      name: "Combo executivo",
      priceCents: 5000,
      depositCents: 5000,
      availability: "disponivel",
    });
    const foreignLink = await as(ids.userB).mutation(api.links.ensureStore, { businessId: ids.bizB });
    await expect(
      as(ids.userA).mutation(api.close.createCheckout, {
        businessId: ids.bizA,
        itemId: item.itemId,
        quantity: 1,
        sourceLinkId: foreignLink._id,
      }),
    ).rejects.toThrow(/não encontrado/i);

    await expect(
      as(ids.userA).mutation(api.close.createCheckout, {
        businessId: ids.bizA,
        itemId: item.itemId,
        quantity: 1,
        chargeType: "sinal",
      }),
    ).rejects.toThrow(/sinal menor que o preço/i);

    const publicId = await publicIdOf(as, ids.userA, ids.bizA, item.itemId);
    await expect(
      t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicId, quantity: 1, chargeType: "sinal" }),
    ).rejects.toThrow(/sinal menor que o preço/i);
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

  it("agente do comprador resolve o slug da loja sem depender de maiúsculas, como a vitrine", async () => {
    // A URL profunda /agente/<slug> cai na mesma resolução da vitrine: o cliente nunca
    // enfrenta 404 só porque o link foi digitado ou colado em outra caixa.
    const { t } = await setup();
    const upper = await t.mutation(internal.salesAgent.prepareMessage, { slug: "LOJA-A", text: "tem cardápio?" });
    const lower = await t.mutation(internal.salesAgent.prepareMessage, { slug: "loja-a", text: "e horário?" });
    expect(upper.businessId).toBe(lower.businessId);
    await expect(t.mutation(internal.salesAgent.prepareMessage, { slug: "loja-inexistente", text: "oi" })).rejects.toThrow(/loja indisponível/i);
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
    await expect(t.mutation(internal.close.insertPublicOrder, { slug: "loja-a", itemId: publicA, quantity: 1 })).rejects.toThrow(/muitos pedidos abertos/i);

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
    expect(first.imagesLinked).toBe(4);
    await t.mutation(internal.catalog.ensurePublicIds, { businessId: demoId });
    const store = await t.query(internal.close.publicStore, { slug: "bora-comer" });
    expect(store?.payment).toMatchObject({ token: "SOL", cluster: "devnet" });
    expect(store?.items).toHaveLength(6);
    expect(store?.items.find((item) => item.name === "Smash duplo")?.imageUrl).toBe("/demo-media/smash-burger.jpg");

    const second = await t.mutation(internal.seed.ensureCloseDemoOps, {});
    expect(second.patched).toEqual([]);
    expect(second.catalogInserted).toBe(0);
    expect(second.imagesLinked).toBe(0);

    // Se alguém desligou a loja depois, a migração não liga de novo nem sobrescreve a carteira.
    await t.run(async (ctx) => ctx.db.patch(demoId, { storeActive: false }));
    await t.mutation(internal.seed.ensureCloseDemoOps, {});
    const after = await t.run(async (ctx) => ctx.db.get(demoId));
    expect(after?.storeActive).toBe(false);
    expect(after?.salesWallet?.token).toBe("SOL");
  });


});
