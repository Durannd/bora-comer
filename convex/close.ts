// Ravi Close: checkout Solana Pay, cotação CoinGecko, confirmação onchain e atribuição.
// Não há custódia nem chave privada: o endereço do negócio é público e o pagamento vai direto para ele.
import { corta } from "./lib/text";
import { Point, verifyAsync } from "@noble/ed25519";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { brandKitOf } from "./lib/contracts/brand";
import { brDay, safeEqual } from "./lib/clicks";
import { hashLinkCode, isLinkCodeShape, LINK_CODE_TTL_MS, newLinkCode } from "./lib/messaging/telegram";
import { assessPaymentMarket, paymentPriceBrl, quoteTtlMsForMarket } from "./lib/coingecko";
import { cronsDisabled } from "./lib/crons";
import { cleanToken } from "./lib/funnel";
import { ensureCatalogPublicIds } from "./catalog";
import { insertFunnelEvent } from "./funnel";
import {
  base58Decode,
  isSolanaAddress,
  newReferenceKey,
  solanaPayUrl,
  usdcMint,
  validatePaymentTransaction,
  walletDirectMessage,
  walletLinkMessage,
  type SolanaCluster,
  type PaymentToken,
} from "./lib/solana";
import { compareCatalogPresentation } from "./lib/catalogPresentation";
import { operationsFacts } from "./lib/operations";
import { businessByStoreSlug } from "./lib/storeSlug";
import { checkoutEnabledFor, storeModeOf, storeModeValidator, storeThemeOf, storefrontMotionValidator, storefrontTemplateValidator, type StorefrontMotion, type StorefrontTemplate } from "./lib/storefront";
import { requireCatalogEditor, requireOwned, requireOwnedOptional, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

const ORDER_TTL_MS = 20 * 60 * 1000;
const PRICE_CACHE_MS = 45 * 1000;
const VERIFY_INTERVAL_MS = 10 * 1000;
// Spam de referência exige pagar taxa por transação falsa; 50 eleva bastante o custo sem transformar o cron em amplificador de RPC.
const VERIFY_SIGNATURE_SCAN_LIMIT = 50;
// Pequena graça só para reconciliar uma transação transmitida no fim da janela; o checkout não aceita novos pagamentos depois de expirar.
const EXPIRY_RECONCILE_GRACE_MS = 5 * 60 * 1000;
const MAX_PUBLIC_CHECKOUTS_PER_HOUR = 12;
const MAX_SESSION_CHECKOUTS_PER_HOUR = 4;
const MAX_PUBLIC_CHECKOUTS_PER_BUSINESS_HOUR = 60;
const MAX_PUBLIC_OPEN_CHECKOUTS_PER_ITEM = 8;
const MAX_QTY = 20;
const MAX_WALLET_LINKS_PER_HOUR = 5;
const STORE_PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
const CODE_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

type OrderInput = {
  businessId: Id<"businesses">;
  catalogItemId?: Id<"catalogItems">;
  conversationId?: Id<"salesConversations">;
  title: string;
  description?: string;
  quantity: number;
  totalCents: number;
  chargeCents: number;
  chargeType: "total" | "sinal";
  buyerName?: string;
  buyerContact?: string;
  buyerSessionToken?: string;
  visitor?: string;
  sourceChannel?: string;
  sourceLinkId?: Id<"trackedLinks">;
  sourcePostId?: Id<"posts">;
  sourceActionId?: Id<"actions">;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  recipientWallet: string;
  paymentToken: PaymentToken;
  paymentCluster: SolanaCluster;
  createdBy?: Id<"users">;
};

function randomCode(length = 16): string {
  let out = "";
  while (out.length < length) {
    const buf = new Uint8Array(24);
    crypto.getRandomValues(buf);
    for (const b of buf) if (b < 248 && out.length < length) out += CODE_ALPHABET[b % 62];
  }
  return out;
}

const clean = (value: string | undefined, max: number) => {
  const text = value?.replace(/\s+/g, " ").trim();
  return text ? corta(text, max) : undefined;
};

function paymentDecimals(token: PaymentToken): number {
  return token === "USDC" ? 6 : 9;
}

/** Menor quantidade em unidades de usuário que cobre o valor em centavos, arredondada para cima. */
export function tokenAmountForCents(cents: number, brlPerToken: number, decimals: number): string {
  if (!Number.isInteger(cents) || cents <= 0) throw new Error("valor inválido");
  if (!Number.isFinite(brlPerToken) || brlPerToken <= 0) throw new Error("cotação inválida");
  // rateScaled = BRL por token × 1e6. A comparação em inteiros evita pagamento abaixo do devido por float.
  // (Construtor BigInt(...) em vez de literal 10n: o tsconfig raiz da main mira ES2017 — só o literal exige ES2020.)
  const rateScaled = BigInt(Math.round(brlPerToken * 1_000_000));
  const unit = BigInt(10) ** BigInt(decimals);
  const numerator = BigInt(cents) * unit * BigInt(1_000_000);
  const denominator = rateScaled * BigInt(100);
  const baseUnits = (numerator + denominator - BigInt(1)) / denominator;
  const whole = baseUnits / unit;
  const fraction = (baseUnits % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

function expectedBaseUnits(amountToken: string, token: PaymentToken): bigint {
  const decimals = paymentDecimals(token);
  const [wholeRaw, fracRaw = ""] = amountToken.split(".");
  if (!/^\d+$/.test(wholeRaw) || (fracRaw && !/^\d+$/.test(fracRaw)) || fracRaw.length > decimals) throw new Error("quantidade inválida");
  return BigInt(wholeRaw) * BigInt(10) ** BigInt(decimals) + BigInt((fracRaw + "0".repeat(decimals)).slice(0, decimals) || "0");
}

async function recordOrderEvent(
  ctx: MutationCtx,
  order: Pick<Doc<"salesOrders">, "_id" | "businessId">,
  kind: Doc<"salesOrderEvents">["kind"],
  meta?: unknown,
): Promise<void> {
  await ctx.db.insert("salesOrderEvents", { businessId: order.businessId, orderId: order._id, kind, at: Date.now(), meta });
}

async function insertOrderRecord(ctx: MutationCtx, input: OrderInput): Promise<Doc<"salesOrders">> {
  const now = Date.now();
  for (let i = 0; i < 5; i++) {
    const code = randomCode();
    const taken = await ctx.db
      .query("salesOrders")
      .withIndex("by_code", (q) => q.eq("code", code))
      .first();
    if (!taken) {
      const id = await ctx.db.insert("salesOrders", {
        businessId: input.businessId,
        code,
        catalogItemId: input.catalogItemId,
        conversationId: input.conversationId,
        title: corta(input.title, 120),
        description: input.description?.slice(0, 500),
        quantity: input.quantity,
        totalCents: input.totalCents,
        chargeCents: input.chargeCents,
        chargeType: input.chargeType,
        status: "cotando",
        buyerName: clean(input.buyerName, 80),
        buyerContact: clean(input.buyerContact, 120),
        buyerSessionToken: input.buyerSessionToken,
        visitor: input.visitor,
        sourceChannel: cleanToken(input.sourceChannel),
        sourceLinkId: input.sourceLinkId,
        sourcePostId: input.sourcePostId,
        sourceActionId: input.sourceActionId,
        utmSource: cleanToken(input.utmSource),
        utmMedium: cleanToken(input.utmMedium),
        utmCampaign: cleanToken(input.utmCampaign),
        recipientWallet: input.recipientWallet,
        paymentToken: input.paymentToken,
        paymentCluster: input.paymentCluster,
        reference: newReferenceKey(),
        quoteAttempts: 0,
        confirmAttempts: 0,
        expiresAt: now + ORDER_TTL_MS,
        createdBy: input.createdBy,
        createdAt: now,
        updatedAt: now,
      });
      const order = (await ctx.db.get(id))!;
      await recordOrderEvent(ctx, order, "criado", { chargeType: input.chargeType, chargeCents: input.chargeCents });
      const acquisition = Object.fromEntries(
        Object.entries({ utm_source: input.utmSource, utm_medium: input.utmMedium, utm_campaign: input.utmCampaign })
          .map(([key, value]) => [key, cleanToken(value)])
          .filter(([, value]) => value !== undefined),
      );
      await insertFunnelEvent(ctx, {
        name: "checkout_started",
        businessId: input.businessId,
        props: Object.keys(acquisition).length ? acquisition : undefined,
        at: now,
      });
      return order;
    }
  }
  throw new ConvexError("Não deu para criar o pedido agora. Tente de novo.");
}

async function publicItem(ctx: QueryCtx, item: Doc<"catalogItems">) {
  const media = item.imageMediaId ? await ctx.db.get(item.imageMediaId) : null;
  const imageUrl = media?.storageId ? ((await ctx.storage.getUrl(media.storageId)) ?? undefined) : (media?.publicPath ?? undefined);
  return {
    id: item.publicId ?? "",
    name: item.name,
    kind: item.kind,
    description: item.description,
    priceCents: item.priceCents,
    currency: "BRL" as const,
    unit: item.unit,
    availability: item.availability,
    stockQuantity: item.stockQuantity,
    depositCents: item.depositCents,
    durationMinutes: item.durationMinutes,
    category: item.category,
    sortOrder: item.sortOrder,
    featured: item.featured,
    tags: item.tags,
    imageUrl,
  };
}

function publicPaymentError(error: string | undefined): string | undefined {
  if (!error) return undefined;
  const text = error.toLowerCase();
  if (/coingecko|cotação|cotacao|quote|http/.test(text)) return "cotação indisponível no momento";
  if (/abaixo do esperado/.test(text)) return "valor recebido menor que o esperado";
  if (/destinatário|destinatario/.test(text)) return "destinatário diferente do esperado";
  if (/referência|referencia/.test(text)) return "referência do pedido não encontrada";
  if (/falhou/.test(text)) return "transação não confirmada";
  return "transação encontrada não corresponde a este pedido";
}

async function publicOrder(ctx: QueryCtx, order: Doc<"salesOrders">, business: Doc<"businesses"> | null, item?: Doc<"catalogItems"> | null) {
  return {
    code: order.code,
    status: order.status,
    title: order.title,
    description: order.description,
    quantity: order.quantity,
    totalCents: order.totalCents,
    chargeCents: order.chargeCents,
    chargeType: order.chargeType,
    businessName: business?.name ?? "Negócio",
    storeSlug: business?.storeSlug ?? business?.slug,
    paymentToken: order.paymentToken,
    paymentCluster: order.paymentCluster,
    recipientWallet: order.recipientWallet,
    amountToken: order.amountToken,
    paymentUrl: order.paymentUrl,
    quoteBrlPerToken: order.quoteBrlPerToken,
    quoteAt: order.quoteAt,
    quoteExpiresAt: order.quoteExpiresAt,
    quoteSource: order.quoteSource,
    quoteEndpoint: order.quoteEndpoint,
    quoteStale: order.quoteStale,
    quoteMarketAt: order.quoteMarketAt,
    quoteVolume24hUsd: order.quoteVolume24hUsd,
    quoteReserveUsd: order.quoteReserveUsd,
    quotePriceChange24hPct: order.quotePriceChange24hPct,
    quoteReferenceDeviationPct: order.quoteReferenceDeviationPct,
    quoteMarketStatus: order.quoteMarketStatus,
    quoteMarketSummary: order.quoteMarketSummary,
    signature: order.signature,
    paidAt: order.paidAt,
    paymentError: publicPaymentError(order.paymentError),
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    item: item ? await publicItem(ctx, item) : undefined,
  };
}

// ---------- Configuração do dono ----------

export const settings = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const business = ctx.tenant.business;
    const items = await ctx.db
      .query("catalogItems")
      .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
      .take(100);
    const knowledge = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    const facts = operationsFacts(knowledge, business);
    const hasPublicInfo = Boolean(
      items.length ||
        facts.hours.length ||
        facts.address ||
        facts.phone ||
        facts.whatsapp ||
        facts.menuHighlights.length ||
        facts.offers.length ||
        facts.about,
    );
    return {
      wallet: business.salesWallet ?? null,
      store: {
        active: Boolean(business.storeActive),
        slug: business.storeSlug ?? business.slug,
        mode: storeModeOf(business),
        theme: storeThemeOf(business),
      },
      catalogCount: items.length,
      hasPublicInfo,
      checkoutEnabled: checkoutEnabledFor(business),
      canSell: Boolean(business.salesWallet && items.some((i) => i.availability === "disponivel" && i.priceCents)),
    };
  },
});

// Carteira é cofre (chaves/conexões): mesma capacidade só-dono das integrações.
function strongPublicKeyBytes(address: string): Uint8Array | null {
  const publicKey = base58Decode(address);
  if (publicKey?.length !== 32) return null;
  try {
    const point = Point.fromBytes(publicKey);
    return !point.isSmallOrder() && point.isTorsionFree() ? publicKey : null;
  } catch {
    return null;
  }
}

export const saveWallet = tenantMutation({
  perm: "integracoes_gerir",
  args: {
    address: v.string(),
    cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    connectedBy: v.union(v.literal("manual"), v.literal("wallet")),
    token: v.optional(v.union(v.literal("SOL"), v.literal("USDC"))),
  },
  handler: async (ctx, { businessId, address, cluster, connectedBy, token }) => {
    const cleanAddress = address.trim();
    if (!isSolanaAddress(cleanAddress)) throw new ConvexError("Endereço Solana inválido.");
    await ctx.db.patch(businessId, { salesWallet: { address: cleanAddress, cluster, connectedBy, token: token ?? "USDC", updatedAt: Date.now() } });
  },
});

export const saveVerifiedWallet = internalMutation({
  args: {
    businessId: v.id("businesses"),
    address: v.string(),
    cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    token: v.union(v.literal("SOL"), v.literal("USDC")),
  },
  handler: async (ctx, { businessId, address, cluster, token }) => {
    await ctx.db.patch(businessId, { salesWallet: { address, cluster, connectedBy: "wallet" as const, token, updatedAt: Date.now() } });
  },
});

/** Conexão direta no navegador do dono: sem link bearer, sem consumir o QR do celular. A assinatura liga endereço e negócio. */
export const saveWalletSigned = tenantAction({
  perm: "integracoes_gerir",
  args: {
    address: v.string(),
    cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    token: v.union(v.literal("SOL"), v.literal("USDC")),
    signature: v.string(),
    signedAt: v.number(),
  },
  handler: async (ctx, { businessId, address, cluster, token, signature, signedAt }) => {
    const cleanAddress = address.trim();
    if (!isSolanaAddress(cleanAddress)) throw new ConvexError("Endereço público de Solana inválido. Copie de novo na carteira.");
    if (!Number.isInteger(signedAt) || Math.abs(Date.now() - signedAt) > 10 * 60 * 1000) {
      throw new ConvexError("A assinatura da carteira expirou. Tente conectar de novo.");
    }
    const publicKey = strongPublicKeyBytes(cleanAddress);
    const signatureBytes = base58Decode(signature);
    const valid = Boolean(
      publicKey &&
        signatureBytes &&
        signatureBytes.length === 64 &&
        (await verifyAsync(signatureBytes, new TextEncoder().encode(walletDirectMessage(businessId, cleanAddress, signedAt)), publicKey)),
    );
    if (!valid) throw new ConvexError("A carteira não confirmou este endereço. Autorize a assinatura na carteira e tente de novo.");
    await ctx.runMutation(internal.close.saveVerifiedWallet, { businessId, address: cleanAddress, cluster, token });
    return { ok: true as const };
  },
});

/** Cria o link sem login para conectar só a carteira no celular. Uso único, 15 min, código hashado no banco. */
export const createWalletLink = tenantMutation({
  perm: "integracoes_gerir",
  args: {
    cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    token: v.union(v.literal("SOL"), v.literal("USDC")),
  },
  handler: async (ctx, { businessId, cluster, token }) => {
    const now = Date.now();
    const recent = await ctx.db
      .query("walletLinkCodes")
      .withIndex("by_business_created", (q) => q.eq("businessId", businessId).gte("createdAt", now - 60 * 60 * 1000))
      .order("desc")
      .take(20);
    if (recent.length >= MAX_WALLET_LINKS_PER_HOUR) throw new ConvexError("Muitos links de conexão em pouco tempo. Espere um pouco.");
    for (const row of recent) if (row.consumedAt === undefined && row.expiresAt > now) await ctx.db.patch(row._id, { consumedAt: now });
    const code = newLinkCode();
    const expiresAt = now + LINK_CODE_TTL_MS;
    await ctx.db.insert("walletLinkCodes", {
      businessId,
      codeHash: hashLinkCode(code),
      cluster,
      token,
      createdBy: ctx.tenant.userId,
      createdAt: now,
      expiresAt,
    });
    return { code, expiresAt };
  },
});

export const disconnectWallet = tenantMutation({
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }) => {
    const patch: { salesWallet: undefined; storeActive?: boolean } = { salesWallet: undefined };
    if (storeModeOf(ctx.tenant.business) === "venda") patch.storeActive = false;
    await ctx.db.patch(businessId, patch);
  },
});

/** Link temporário para o dono ver a vitrine antes de abrir ao público. Geração nova substitui a anterior. */
export const createStorePreviewLink = tenantMutation({
  perm: "catalogo_editar",
  args: {},
  handler: async (ctx, { businessId }) => {
    const token = newLinkCode();
    const expiresAt = Date.now() + STORE_PREVIEW_TTL_MS;
    const slug = ctx.tenant.business.storeSlug ?? ctx.tenant.business.slug;
    const collision = await ctx.db
      .query("businesses")
      .withIndex("by_store_slug", (q) => q.eq("storeSlug", slug))
      .first();
    if (collision && collision._id !== businessId) throw new ConvexError("Este endereço público já está em uso.");
    await ctx.db.patch(businessId, { storePreviewTokenHash: hashLinkCode(token), storePreviewExpiresAt: expiresAt, storeSlug: slug });
    return { token, expiresAt };
  },
});

export const saveStoreMode = tenantMutation({
  perm: "catalogo_editar",
  args: { mode: storeModeValidator },
  handler: async (ctx, { businessId, mode }) => {
    // Trocar vitrine → venda não pode virar beco sem saída: a conexão da carteira aparece logo
    // depois da troca. A proteção real continua no checkout e na abertura de loja nova.
    await ctx.db.patch(businessId, { storeMode: mode });
  },
});

export const saveStoreTheme = tenantMutation({
  perm: "catalogo_editar",
  args: { template: storefrontTemplateValidator, motion: storefrontMotionValidator },
  handler: async (ctx, { businessId, template, motion }) => {
    await ctx.db.patch(businessId, { storeTheme: { template: template as StorefrontTemplate, motion: motion as StorefrontMotion } });
  },
});

export const setStoreActive = tenantMutation({
  perm: "integracoes_gerir",
  args: { active: v.boolean() },
  handler: async (ctx, { businessId, active }) => {
    if (active) {
      const mode = storeModeOf(ctx.tenant.business);
      if (mode === "venda") {
        if (!ctx.tenant.business.salesWallet) throw new ConvexError("Conecte a carteira Solana antes de abrir a loja.");
        const sellable = await ctx.db
          .query("catalogItems")
          .withIndex("by_business_availability", (q) => q.eq("businessId", businessId).eq("availability", "disponivel"))
          .take(20);
        if (!sellable.some((i) => i.active && i.priceCents)) throw new ConvexError("Cadastre ao menos um item disponível com preço antes de abrir a loja.");
      } else {
        const items = await ctx.db
          .query("catalogItems")
          .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
          .take(5);
        const knowledge = await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .order("desc")
          .take(60);
        const facts = operationsFacts(knowledge, ctx.tenant.business);
        const hasFacts = Boolean(
          items.length ||
            facts.hours.length ||
            facts.address ||
            facts.phone ||
            facts.whatsapp ||
            facts.menuHighlights.length ||
            facts.offers.length ||
            facts.about,
        );
        if (!hasFacts) throw new ConvexError("Cadastre um item ou uma informação da casa antes de abrir a vitrine.");
      }
    }
    // Vitrine em /loja/<storeSlug>: namespace próprio, independente da página pública /n/<publicSlug>.
    // Sem slug da loja ainda, o fallback é o slug interno do negócio (único por construção).
    const slug = ctx.tenant.business.storeSlug ?? ctx.tenant.business.slug;
    const collision = await ctx.db
      .query("businesses")
      .withIndex("by_store_slug", (q) => q.eq("storeSlug", slug))
      .first();
    if (collision && collision._id !== businessId) throw new ConvexError("Este endereço público já está em uso.");
    await ctx.db.patch(businessId, { storeActive: active, storeSlug: slug });
  },
});

// ---------- Checkout criado pelo dono/copiloto ----------

type CheckoutForItemInput = {
  business: Doc<"businesses">;
  item: Doc<"catalogItems">;
  quantity?: number;
  chargeType?: "total" | "sinal";
  buyerName?: string;
  buyerContact?: string;
  sourceChannel?: string;
  sourceLinkId?: Id<"trackedLinks">;
  sourcePostId?: Id<"posts">;
  sourceActionId?: Id<"actions">;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  createdBy?: Id<"users">;
};

type StockWindow = { available: number | undefined; openCount: number };

/** Estoque e contenção de abuso na janela real do checkout. O índice por item evita varrer centenas
 * de pedidos da loja e também protege itens sem estoque cadastrado contra checkouts infinitos. */
async function checkoutStockWindow(ctx: MutationCtx, item: Doc<"catalogItems">): Promise<StockWindow> {
  const now = Date.now();
  const rows = await ctx.db
    .query("salesOrders")
    .withIndex("by_business_item", (q) => q.eq("businessId", item.businessId).eq("catalogItemId", item._id).gte("createdAt", now - ORDER_TTL_MS))
    .order("desc")
    .take(100);
  const open = rows.filter((order) => (order.status === "cotando" || order.status === "pendente") && order.expiresAt > now);
  const held = open.reduce((sum, order) => sum + order.quantity, 0);
  return {
    available: item.stockQuantity === undefined ? undefined : Math.max(0, item.stockQuantity - held),
    openCount: open.length,
  };
}

function checkoutQuantity(raw: number | undefined): number {
  const quantity = raw ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) throw new ConvexError(`Escolha uma quantidade inteira entre 1 e ${MAX_QTY}.`);
  return quantity;
}

function assertStockInWindow(stock: StockWindow, quantity: number): void {
  if (stock.available !== undefined && stock.available < quantity)
    throw new ConvexError(stock.available === 0 ? "Este item está reservado em pedidos abertos agora." : `Só há ${stock.available} unidade${stock.available === 1 ? "" : "s"} livres agora.`);
}

function assertPublicCheckoutCapacity(stock: StockWindow): void {
  if (stock.openCount >= MAX_PUBLIC_OPEN_CHECKOUTS_PER_ITEM)
    throw new ConvexError("Este item já tem muitos pedidos abertos. Tente de novo em alguns minutos.");
}

/** Valida item/carteira e cria o pedido já agendando a cotação. Compartilhado pela tela e pelo copiloto. */
export async function createCheckoutForItem(ctx: MutationCtx, input: CheckoutForItemInput): Promise<Doc<"salesOrders">> {
  const item = input.item;
  if (!item.active || item.availability !== "disponivel") throw new ConvexError("Este item não está disponível para venda.");
  if (!item.priceCents) throw new ConvexError("Este item está sem preço cadastrado.");
  const quantity = checkoutQuantity(input.quantity);
  assertStockInWindow(await checkoutStockWindow(ctx, item), quantity);
  if (storeModeOf(input.business) === "vitrine") throw new ConvexError("Esta vitrine não fecha pedido online.");
  const wallet = input.business.salesWallet;
  if (!wallet) throw new ConvexError("Conecte a carteira Solana antes de criar links de pagamento.");
  if (input.chargeType === "sinal" && (!item.depositCents || item.depositCents >= item.priceCents)) {
    throw new ConvexError("Este item não tem um sinal menor que o preço cadastrado.");
  }
  const chargeType = input.chargeType === "sinal" ? "sinal" : "total";
  const totalCents = item.priceCents * quantity;
  const chargeCents = chargeType === "sinal" ? item.depositCents! * quantity : totalCents;
  const order = await insertOrderRecord(ctx, {
    businessId: input.business._id,
    catalogItemId: item._id,
    title: item.name,
    description: item.description,
    quantity,
    totalCents,
    chargeCents,
    chargeType,
    buyerName: input.buyerName,
    buyerContact: input.buyerContact,
    sourceChannel: input.sourceChannel ?? "copiloto",
    sourceLinkId: input.sourceLinkId,
    sourcePostId: input.sourcePostId,
    sourceActionId: input.sourceActionId,
    utmSource: input.utmSource,
    utmMedium: input.utmMedium,
    utmCampaign: input.utmCampaign,
    recipientWallet: wallet.address,
    paymentToken: wallet.token ?? "USDC",
    paymentCluster: wallet.cluster,
    createdBy: input.createdBy,
  });
  await ctx.scheduler.runAfter(0, internal.close.quoteOrder, { orderId: order._id });
  return order;
}

export const createCheckout = tenantMutation({
  perm: "catalogo_editar",
  args: {
    itemId: v.id("catalogItems"),
    quantity: v.optional(v.number()),
    chargeType: v.optional(v.union(v.literal("total"), v.literal("sinal"))),
    buyerName: v.optional(v.string()),
    buyerContact: v.optional(v.string()),
    sourceChannel: v.optional(v.string()),
    sourceLinkId: v.optional(v.id("trackedLinks")),
    sourcePostId: v.optional(v.id("posts")),
    sourceActionId: v.optional(v.id("actions")),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    requireCatalogEditor(ctx.tenant);
    const item = await requireOwned(ctx, "catalogItems", args.itemId, ctx.tenant);
    // Atribuição interna também é do tenant. Sem esta trava, um id adivinhado/colado de outro
    // negócio poderia poluir métricas e expor rótulo/título no resumo de origens.
    await Promise.all([
      requireOwnedOptional(ctx, "trackedLinks", args.sourceLinkId, ctx.tenant),
      requireOwnedOptional(ctx, "posts", args.sourcePostId, ctx.tenant),
      requireOwnedOptional(ctx, "actions", args.sourceActionId, ctx.tenant),
    ]);
    const order = await createCheckoutForItem(ctx, { ...args, business: ctx.tenant.business, item, createdBy: ctx.tenant.userId });
    return { code: order.code, orderId: order._id };
  },
});

export const verifyNow = tenantMutation({
  perm: "catalogo_editar",
  args: { orderId: v.id("salesOrders") },
  handler: async (ctx, { orderId }) => {
    requireCatalogEditor(ctx.tenant);
    await requireOwned(ctx, "salesOrders", orderId, ctx.tenant);
    await ctx.scheduler.runAfter(0, internal.close.verifyOrder, { orderId });
  },
});

// ---------- Leitura do dono e atribuição ----------

export const orders = tenantQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { businessId, limit }) => {
    const rows = await ctx.db
      .query("salesOrders")
      .withIndex("by_business_created", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(Math.min(100, Math.max(1, Math.round(limit ?? 50))));
    return rows.map((order) => ({
      _id: order._id,
      code: order.code,
      title: order.title,
      quantity: order.quantity,
      chargeCents: order.chargeCents,
      totalCents: order.totalCents,
      status: order.status,
      paymentToken: order.paymentToken,
      paymentCluster: order.paymentCluster,
      amountToken: order.amountToken,
      sourceChannel: order.sourceChannel,
      sourceLinkId: order.sourceLinkId,
      sourcePostId: order.sourcePostId,
      sourceActionId: order.sourceActionId,
      conversationId: order.conversationId,
      buyerName: order.buyerName,
      buyerContact: order.buyerContact,
      utmSource: order.utmSource,
      utmCampaign: order.utmCampaign,
      signature: order.signature,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
    }));
  },
});

export const stats = tenantQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { businessId, days }) => {
    const n = Math.min(90, Math.max(1, Math.round(days ?? 30)));
    const since = Date.now() - n * 86400000;
    const rows = await ctx.db
      .query("salesOrders")
      .withIndex("by_business_created", (q) => q.eq("businessId", businessId).gte("createdAt", since))
      .take(5000);
    const paid = rows.filter((o) => o.status === "pago");
    const bucket = (pick: (o: Doc<"salesOrders">) => string | undefined) => {
      const out = new Map<string, { revenueCents: number; sales: number }>();
      for (const o of paid) {
        const key = pick(o) || "(direto)";
        const row = out.get(key) ?? { revenueCents: 0, sales: 0 };
        row.revenueCents += o.chargeCents;
        row.sales += 1;
        out.set(key, row);
      }
      return [...out.entries()].sort((a, b) => b[1].revenueCents - a[1].revenueCents).slice(0, 8).map(([key, value]) => ({ key, ...value }));
    };
    const sourceRows = async <T extends "sourceLinkId" | "sourcePostId">(field: T) => {
      const grouped = new Map<string, { checkouts: number; sales: number; revenueCents: number }>();
      for (const order of rows) {
        const id = order[field];
        if (!id) continue;
        const row = grouped.get(id) ?? { checkouts: 0, sales: 0, revenueCents: 0 };
        row.checkouts += 1;
        if (order.status === "pago") {
          row.sales += 1;
          row.revenueCents += order.chargeCents;
        }
        grouped.set(id, row);
      }
      return Promise.all(
        [...grouped.entries()]
          .sort((a, b) => b[1].revenueCents - a[1].revenueCents || b[1].checkouts - a[1].checkouts)
          .slice(0, 8)
          .map(async ([id, value]) => {
            const doc = await ctx.db.get(id as Id<T extends "sourceLinkId" ? "trackedLinks" : "posts">);
            const ownDoc = doc && (doc as { businessId?: unknown }).businessId === businessId ? doc : null;
            return { id, ...value, label: ownDoc && "label" in ownDoc ? String(ownDoc.label) : ownDoc && "title" in ownDoc ? String(ownDoc.title) : "Origem removida" };
          }),
      );
    };
    const [byLink, byPost] = await Promise.all([sourceRows("sourceLinkId"), sourceRows("sourcePostId")]);
    return {
      days: n,
      revenueCents: paid.reduce((sum, o) => sum + o.chargeCents, 0),
      sales: paid.length,
      checkouts: rows.length,
      pending: rows.filter((o) => o.status === "pendente" || o.status === "cotando").length,
      conversionPct: rows.length ? Math.round((paid.length / rows.length) * 1000) / 10 : 0,
      conversations: rows.filter((o) => o.conversationId).length,
      byChannel: bucket((o) => o.sourceChannel),
      byUtmSource: bucket((o) => o.utmSource),
      byCampaign: bucket((o) => o.utmCampaign),
      byLink,
      byPost,
    };
  },
});

// ---------- Consultas internas públicas seguras ----------

export const publicStore = internalQuery({
  args: { slug: v.string(), previewToken: v.optional(v.string()) },
  handler: async (ctx, { slug, previewToken }) => {
    const business = await businessByStoreSlug(ctx.db, slug);
    if (!business) return null;
    const previewValid = Boolean(
      business.storePreviewTokenHash &&
        business.storePreviewExpiresAt !== undefined &&
        business.storePreviewExpiresAt > Date.now() &&
        isLinkCodeShape(previewToken) &&
        safeEqual(hashLinkCode(previewToken), business.storePreviewTokenHash),
    );
    if (!business.storeActive && !previewValid) return null;
    const items = await ctx.db
      .query("catalogItems")
      .withIndex("by_business_active", (q) => q.eq("businessId", business._id).eq("active", true))
      .take(100);
    // Marca pública sanitizada: só cores, fontes e logo. Referências, dos/donts, notas e estilo de
    // geração continuam internos ao Estúdio.
    const kit = brandKitOf(business);
    const logoUrl = kit.logoUrl ?? (kit.logoStorageId ? ((await ctx.storage.getUrl(kit.logoStorageId)) ?? undefined) : undefined);
    const knowledge = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .order("desc")
      .take(80);
    const mode = storeModeOf(business);
    return {
      business: {
        name: business.name,
        niche: business.niche,
        neighborhood: business.neighborhood,
        city: business.city,
        slug: business.storeSlug ?? business.slug,
      },
      items: await Promise.all(items.filter((item) => item.publicId).sort(compareCatalogPresentation).map((item) => publicItem(ctx, item))),
      brand: {
        colors: kit.colors,
        ...(kit.fonts ? { fonts: { heading: kit.fonts.heading, body: kit.fonts.body } } : {}),
        ...(logoUrl ? { logoUrl } : {}),
      },
      mode,
      theme: storeThemeOf(business),
      checkoutEnabled: checkoutEnabledFor(business),
      operations: operationsFacts(knowledge, business),
      payment: { token: business.salesWallet?.token ?? "USDC", cluster: business.salesWallet?.cluster ?? "devnet" },
      ...(previewValid ? { preview: true } : {}),
    };
  },
});

export const orderByCode = internalQuery({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    const order = await ctx.db
      .query("salesOrders")
      .withIndex("by_code", (q) => q.eq("code", corta(code, 24)))
      .first();
    if (!order) return null;
    const [business, item] = await Promise.all([ctx.db.get(order.businessId), order.catalogItemId ? ctx.db.get(order.catalogItemId) : null]);
    return publicOrder(ctx, order, business, item);
  },
});

export const getOrder = internalQuery({
  args: { orderId: v.id("salesOrders") },
  handler: async (ctx, { orderId }) => ctx.db.get(orderId),
});

// ---------- Cotação CoinGecko e Solana Pay ----------

export const cachedPrice = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) =>
    ctx.db
      .query("priceCache")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first(),
});

export const savePrice = internalMutation({
  args: {
    key: v.string(),
    rate: v.number(),
    usdRate: v.optional(v.number()),
    endpoint: v.string(),
    sourceLabel: v.optional(v.string()),
    stale: v.optional(v.boolean()),
    marketAt: v.optional(v.number()),
    volume24hUsd: v.optional(v.number()),
    reserveUsd: v.optional(v.number()),
    priceChange24hPct: v.optional(v.number()),
    referenceDeviationPct: v.optional(v.number()),
  },
  handler: async (ctx, { key, rate, usdRate, endpoint, sourceLabel, stale, marketAt, volume24hUsd, reserveUsd, priceChange24hPct, referenceDeviationPct }) => {
    const existing = await ctx.db
      .query("priceCache")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    const patch = { rate, usdRate, endpoint, sourceLabel, stale: stale ?? false, marketAt, volume24hUsd, reserveUsd, priceChange24hPct, referenceDeviationPct, fetchedAt: Date.now() };
    if (existing) await ctx.db.patch(existing._id, patch);
    else await ctx.db.insert("priceCache", { key, ...patch });
  },
});

export const patchQuote = internalMutation({
  args: {
    orderId: v.id("salesOrders"),
    status: v.optional(v.union(v.literal("pendente"), v.literal("erro"))),
    amountToken: v.optional(v.string()),
    quoteBrlPerToken: v.optional(v.number()),
    quoteAt: v.optional(v.number()),
    quoteExpiresAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    quoteSource: v.optional(v.string()),
    quoteEndpoint: v.optional(v.string()),
    quoteStale: v.optional(v.boolean()),
    quoteMarketAt: v.optional(v.number()),
    quoteVolume24hUsd: v.optional(v.number()),
    quoteReserveUsd: v.optional(v.number()),
    quotePriceChange24hPct: v.optional(v.number()),
    quoteReferenceDeviationPct: v.optional(v.number()),
    quoteMarketStatus: v.optional(v.union(v.literal("verificado"), v.literal("atencao"), v.literal("parcial"))),
    quoteMarketSummary: v.optional(v.string()),
    paymentUrl: v.optional(v.string()),
    paymentError: v.optional(v.string()),
    quoteAttempts: v.optional(v.number()),
  },
  handler: async (ctx, { orderId, ...patch }) => {
    const order = await ctx.db.get(orderId);
    if (!order || order.status === "pago" || order.status === "cancelado" || order.status === "expirado") return;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    // undefined em patch remove o campo. Sem isso, um 429 de tentativa anterior continuava visível
    // mesmo depois da cotação já ter sido gerada com sucesso.
    if (patch.status === "pendente") (clean as { paymentError?: string }).paymentError = undefined;
    await ctx.db.patch(orderId, { ...clean, updatedAt: Date.now() });
    if (patch.status === "pendente") await recordOrderEvent(ctx, order, "checkout_pronto", { amountToken: patch.amountToken });
    if (patch.status === "erro") await recordOrderEvent(ctx, order, "erro", { error: patch.paymentError });
  },
});

async function priceFor(ctx: ActionCtx, token: PaymentToken) {
  const id = token === "USDC" ? "usd-coin" : "solana";
  const key = `${id}:brl`;
  const now = Date.now();
  const cached = await ctx.runQuery(internal.close.cachedPrice, { key });
  const fresh = cached && now - cached.fetchedAt < PRICE_CACHE_MS ? cached : null;
  if (fresh)
    return {
      rate: fresh.rate,
      endpoint: fresh.endpoint,
      sourceLabel: fresh.sourceLabel ?? "CoinGecko API",
      stale: false,
      marketAt: fresh.marketAt,
      volume24hUsd: fresh.volume24hUsd,
      reserveUsd: fresh.reserveUsd,
      priceChange24hPct: fresh.priceChange24hPct,
      referenceDeviationPct: fresh.referenceDeviationPct,
    };
  try {
    const price = await paymentPriceBrl(id === "solana" ? "SOL" : "USDC");
    // Uma resposta 200 velha demais não pode virar preço de venda; vale mais re tentar do que cobrar errado.
    if (price.lastUpdatedAt && now - price.lastUpdatedAt > 120000) throw new Error("cotação desatualizada da CoinGecko");
    await ctx.runMutation(internal.close.savePrice, {
      key,
      rate: price.rate,
      usdRate: price.usdRate,
      endpoint: price.endpoint,
      sourceLabel: price.sourceLabel,
      marketAt: price.marketAt,
      volume24hUsd: price.volume24hUsd,
      reserveUsd: price.reserveUsd,
      priceChange24hPct: price.priceChange24hPct,
      referenceDeviationPct: price.referenceDeviationPct,
    });
    return {
      rate: price.rate,
      endpoint: price.endpoint,
      sourceLabel: price.sourceLabel ?? "CoinGecko API",
      stale: false,
      marketAt: price.marketAt,
      volume24hUsd: price.volume24hUsd,
      reserveUsd: price.reserveUsd,
      priceChange24hPct: price.priceChange24hPct,
      referenceDeviationPct: price.referenceDeviationPct,
    };
  } catch (error) {
    // Fallback curto e explícito no recibo; cache velho demais nunca vira cotação silenciosa.
    if (cached && now - cached.fetchedAt < 10 * 60 * 1000)
      return {
        rate: cached.rate,
        endpoint: cached.endpoint,
        sourceLabel: cached.sourceLabel ?? "CoinGecko API",
        stale: true,
        marketAt: cached.marketAt,
        volume24hUsd: cached.volume24hUsd,
        reserveUsd: cached.reserveUsd,
        priceChange24hPct: cached.priceChange24hPct,
        referenceDeviationPct: cached.referenceDeviationPct,
      };
    throw error;
  }
}

export const quoteOrder = internalAction({
  args: { orderId: v.id("salesOrders") },
  handler: async (ctx, { orderId }): Promise<void> => {
    const order = await ctx.runQuery(internal.close.getOrder, { orderId });
    if (!order || order.status !== "cotando") return;
    const attempts = order.quoteAttempts + 1;
    try {
      const price = await priceFor(ctx, order.paymentToken);
      const market = assessPaymentMarket(order.paymentToken, price);
      const quoteTtlMs = quoteTtlMsForMarket(market);
      const amountToken = tokenAmountForCents(order.chargeCents, price.rate, paymentDecimals(order.paymentToken));
      const now = Date.now();
      const paymentUrl = solanaPayUrl({
        recipient: order.recipientWallet,
        amount: amountToken,
        splToken: order.paymentToken === "USDC" ? usdcMint(order.paymentCluster) : undefined,
        reference: order.reference,
        label: "Ravi Close",
        message: corta(order.title, 80),
      });
      await ctx.runMutation(internal.close.patchQuote, {
        orderId,
        status: "pendente",
        amountToken,
        quoteBrlPerToken: price.rate,
        quoteAt: now,
        quoteExpiresAt: now + quoteTtlMs,
        // A validade real do pedido passa a ser a da cotação. Sem isso o comprador poderia
        // segurar o pagamento até o fim da janela de 20 min usando um preço já vencido.
        expiresAt: Math.min(order.expiresAt, now + quoteTtlMs),
        quoteSource: price.sourceLabel,
        quoteEndpoint: price.endpoint,
        quoteStale: price.stale,
        quoteMarketAt: price.marketAt,
        quoteVolume24hUsd: price.volume24hUsd,
        quoteReserveUsd: price.reserveUsd,
        quotePriceChange24hPct: price.priceChange24hPct,
        quoteReferenceDeviationPct: price.referenceDeviationPct,
        quoteMarketStatus: market.status,
        quoteMarketSummary: market.summary,
        paymentUrl,
        paymentError: undefined,
        quoteAttempts: attempts,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "falha ao cotar";
      if (attempts < 5) {
        await ctx.runMutation(internal.close.patchQuote, { orderId, quoteAttempts: attempts, paymentError: message });
        await ctx.scheduler.runAfter(15000 * attempts, internal.close.quoteOrder, { orderId });
      } else {
        await ctx.runMutation(internal.close.patchQuote, { orderId, status: "erro", quoteAttempts: attempts, paymentError: message });
      }
    }
  },
});

// ---------- Confirmação onchain ----------

function rpcUrl(cluster: SolanaCluster): string {
  if (cluster === "devnet") {
    const shared = process.env.SOLANA_RPC_URL;
    return process.env.SOLANA_DEVNET_RPC_URL || (shared?.includes("devnet") ? shared : undefined) || "https://api.devnet.solana.com";
  }
  return process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
}

async function solanaRpc<T>(cluster: SolanaCluster, method: string, params: unknown[]): Promise<T> {
  const res = await fetch(rpcUrl(cluster), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "ravi-close", method, params }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const data = (await res.json()) as { result?: T; error?: { message?: string } };
  if (data.error) throw new Error(data.error.message || "Solana RPC erro");
  return data.result as T;
}

export const touchVerification = internalMutation({
  args: { orderId: v.id("salesOrders"), paymentError: v.optional(v.string()) },
  handler: async (ctx, { orderId, paymentError }) => {
    const order = await ctx.db.get(orderId);
    if (!order) return { skip: true };
    await ctx.db.patch(orderId, {
      confirmAttempts: order.confirmAttempts + 1,
      lastCheckAt: Date.now(),
      ...(paymentError !== undefined ? { paymentError } : {}),
      updatedAt: Date.now(),
    });
    return { skip: false };
  },
});

export const markPaid = internalMutation({
  args: { orderId: v.id("salesOrders"), signature: v.string() },
  handler: async (ctx, { orderId, signature }) => {
    const order = await ctx.db.get(orderId);
    if (!order || order.status === "pago") return { already: true };
    const now = Date.now();
    await ctx.db.patch(orderId, { status: "pago", signature, paidAt: now, paymentError: undefined, updatedAt: now });
    await recordOrderEvent(ctx, order, "pago", { signature });
    await insertFunnelEvent(ctx, { name: "sale_closed", businessId: order.businessId, at: now });
    if (order.catalogItemId) {
      const item = await ctx.db.get(order.catalogItemId);
      if (item?.stockQuantity !== undefined) {
        const stockQuantity = Math.max(0, item.stockQuantity - order.quantity);
        await ctx.db.patch(item._id, { stockQuantity, availability: stockQuantity === 0 ? "acabou" : item.availability, updatedAt: now });
        await ctx.db.insert("catalogEvents", {
          businessId: order.businessId,
          itemId: item._id,
          actor: "sistema",
          kind: "estoque",
          text: `Venda confirmada de ${order.quantity} × ${item.name}; estoque agora ${stockQuantity}.`,
          patch: { stockQuantity, availability: stockQuantity === 0 ? "acabou" : item.availability },
          day: brDay(now),
          createdAt: now,
        });
      }
    }
    return { already: false };
  },
});

export const markExpired = internalMutation({
  args: { orderId: v.id("salesOrders") },
  handler: async (ctx, { orderId }) => {
    const order = await ctx.db.get(orderId);
    if (!order || order.status === "pago" || order.status === "expirado" || order.status === "cancelado") return;
    await ctx.db.patch(orderId, { status: "expirado", updatedAt: Date.now() });
    await recordOrderEvent(ctx, order, "expirado");
  },
});

export const verifyOrder = internalAction({
  args: { orderId: v.id("salesOrders"), force: v.optional(v.boolean()) },
  handler: async (ctx, { orderId, force }): Promise<void> => {
    const order = await ctx.runQuery(internal.close.getOrder, { orderId });
    if (!order || order.status === "pago" || order.status === "cancelado" || order.status === "erro") return;
    if (!order.amountToken) return;
    const now = Date.now();
    // Antes de encerrar o pedido, fazemos uma última leitura da chain dentro da graça curta.
    // Assim uma transação confirmada nos segundos finais não vira dinheiro sem pedido conciliado.
    if (now > order.expiresAt + EXPIRY_RECONCILE_GRACE_MS) {
      await ctx.runMutation(internal.close.markExpired, { orderId });
      return;
    }
    // O cron usa uma janela maior para economizar RPC. O clique manual do comprador pode furar
    // essa janela, mas ainda fica com um piso curto para não virar amplificador de chamadas RPC.
    const minInterval = force ? 2500 : VERIFY_INTERVAL_MS;
    if (order.lastCheckAt && now - order.lastCheckAt < minInterval) return;
    await ctx.runMutation(internal.close.touchVerification, { orderId });

    type Sig = { signature: string; err?: unknown };
    let signatures: Sig[] = [];
    try {
      signatures = await solanaRpc<Sig[]>(order.paymentCluster, "getSignaturesForAddress", [order.reference, { limit: VERIFY_SIGNATURE_SCAN_LIMIT, commitment: "finalized" }]);
    } catch {
      // RPC fora do ar não marca erro de pagamento: volta a tentar no próximo polling.
      return;
    }
    if (!signatures.length) {
      if (now > order.expiresAt) await ctx.runMutation(internal.close.markExpired, { orderId });
      return;
    }

    const expected = expectedBaseUnits(order.amountToken, order.paymentToken);
    const mint = order.paymentToken === "USDC" ? usdcMint(order.paymentCluster) : undefined;
    for (const sig of signatures) {
      if (sig.err) continue;
      const tx = await solanaRpc<unknown>(order.paymentCluster, "getTransaction", [
        sig.signature,
        { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "finalized" },
      ]);
      if (!tx) continue;
      const verdict = validatePaymentTransaction(tx, {
        reference: order.reference,
        recipient: order.recipientWallet,
        mint,
        expectedBaseUnits: expected,
      });
      if (verdict.ok) {
        await ctx.runMutation(internal.close.markPaid, { orderId, signature: sig.signature });
        return;
      }
      await ctx.runMutation(internal.close.touchVerification, { orderId, paymentError: verdict.reason });
    }
    if (now > order.expiresAt) await ctx.runMutation(internal.close.markExpired, { orderId });
  },
});

export const orderRecordByCode = internalQuery({
  args: { code: v.string() },
  handler: async (ctx, { code }) =>
    ctx.db
      .query("salesOrders")
      .withIndex("by_code", (q) => q.eq("code", corta(code, 24)))
      .first(),
});

export const storeRecordBySlug = internalQuery({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const business = await businessByStoreSlug(ctx.db, slug);
    return business?.storeActive ? business : null;
  },
});

// Criação anônima pela loja pública. Mesmo sendo interna, valida tudo e limita rajadas por visitante/sessão.
export const insertPublicOrder = internalMutation({
  args: {
    slug: v.string(),
    itemId: v.string(),
    quantity: v.optional(v.number()),
    chargeType: v.optional(v.union(v.literal("total"), v.literal("sinal"))),
    buyerName: v.optional(v.string()),
    buyerContact: v.optional(v.string()),
    sessionToken: v.optional(v.string()),
    linkCode: v.optional(v.string()),
    visitor: v.optional(v.string()),
    sourceChannel: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const business = await businessByStoreSlug(ctx.db, args.slug);
    if (!business?.storeActive) throw new ConvexError("Loja indisponível.");
    if (storeModeOf(business) === "vitrine") throw new ConvexError("Esta vitrine não fecha pedido online.");
    if (!business.salesWallet) throw new ConvexError("Esta loja ainda não está pronta para receber pagamentos.");

    await ensureCatalogPublicIds(ctx, business._id);
    const item = await ctx.db
      .query("catalogItems")
      .withIndex("by_public_id", (q) => q.eq("publicId", corta(args.itemId, 32)))
      .first();
    if (!item || item.businessId !== business._id || !item.active) throw new ConvexError("Item não encontrado.");
    if (item.availability !== "disponivel") throw new ConvexError("Este item acabou ou está pausado agora.");
    if (!item.priceCents) throw new ConvexError("Este item está sem preço no momento.");

    const quantity = checkoutQuantity(args.quantity);
    const stock = await checkoutStockWindow(ctx, item);
    assertStockInWindow(stock, quantity);
    assertPublicCheckoutCapacity(stock);

    const since = Date.now() - 3600000;
    const recent = await ctx.db
      .query("salesOrders")
      .withIndex("by_business_created", (q) => q.eq("businessId", business._id).gte("createdAt", since))
      .order("desc")
      .take(100);
    if (recent.filter((o) => o.sourceChannel === "loja" || o.sourceChannel === "conversa").length >= MAX_PUBLIC_CHECKOUTS_PER_BUSINESS_HOUR)
      throw new ConvexError("A loja recebeu muitos pedidos agora. Tente de novo em alguns minutos.");
    if (args.visitor && recent.filter((o) => o.visitor === args.visitor).length >= MAX_PUBLIC_CHECKOUTS_PER_HOUR)
      throw new ConvexError("Muitos pedidos em sequência. Tente de novo em alguns minutos.");
    if (args.sessionToken && recent.filter((o) => o.buyerSessionToken === args.sessionToken).length >= MAX_SESSION_CHECKOUTS_PER_HOUR)
      throw new ConvexError("Você já tem pedidos recentes. Conclua um deles antes de criar outro.");

    const conversation = args.sessionToken
      ? await ctx.db
          .query("salesConversations")
          .withIndex("by_session", (q) => q.eq("sessionToken", corta(args.sessionToken!, 80)))
          .first()
      : null;

    const trackedLink = args.linkCode
      ? await ctx.db
          .query("trackedLinks")
          .withIndex("by_code", (q) => q.eq("code", corta(args.linkCode!, 24)))
          .first()
      : null;
    const ownedLink = trackedLink?.businessId === business._id && trackedLink.target === "loja" && trackedLink.active ? trackedLink : null;

    if (args.chargeType === "sinal" && (!item.depositCents || item.depositCents >= item.priceCents)) {
      throw new ConvexError("Este item não tem um sinal menor que o preço cadastrado.");
    }
    const chargeType = args.chargeType === "sinal" ? "sinal" : "total";
    const totalCents = item.priceCents * quantity;
    const chargeCents = chargeType === "sinal" ? item.depositCents! * quantity : totalCents;
    let sourceChannel = args.sourceChannel === "conversa" ? "conversa" : "loja";
    if (sourceChannel === "conversa") {
      const suggestions = conversation?.businessId === business._id
        ? await ctx.db
            .query("salesMessages")
            .withIndex("by_conversation_created", (q) => q.eq("conversationId", conversation._id))
            .order("desc")
            .take(100)
        : [];
      const suggested = suggestions.some((message) => {
        const suggestedChargeType = message.checkoutChargeType === "sinal" ? "sinal" : "total";
        return message.role === "assistant" && message.checkoutItemId === item._id && message.checkoutQuantity === quantity && suggestedChargeType === chargeType;
      });
      if (!suggested) sourceChannel = "loja";
    }
    const order = await insertOrderRecord(ctx, {
      businessId: business._id,
      catalogItemId: item._id,
      conversationId: conversation?.businessId === business._id ? conversation._id : undefined,
      title: item.name,
      description: item.description,
      quantity,
      totalCents,
      chargeCents,
      chargeType,
      buyerName: args.buyerName,
      buyerContact: args.buyerContact,
      buyerSessionToken: args.sessionToken?.slice(0, 80),
      visitor: args.visitor?.slice(0, 32),
      sourceChannel,
      sourceLinkId: ownedLink?._id,
      sourcePostId: ownedLink?.postId,
      sourceActionId: ownedLink?.actionId,
      utmSource: args.utmSource,
      utmMedium: args.utmMedium,
      utmCampaign: args.utmCampaign,
      recipientWallet: business.salesWallet.address,
      paymentToken: business.salesWallet.token ?? "USDC",
      paymentCluster: business.salesWallet.cluster,
    });
    if (conversation?.businessId === business._id) await ctx.db.patch(conversation._id, { checkoutOrderId: order._id, updatedAt: Date.now() });
    return order;
  },
});

export const walletLinkPreview = internalQuery({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    if (!isLinkCodeShape(code)) return null;
    const row = await ctx.db
      .query("walletLinkCodes")
      .withIndex("by_code_hash", (q) => q.eq("codeHash", hashLinkCode(code)))
      .first();
    if (!row || row.consumedAt !== undefined || row.expiresAt <= Date.now()) return null;
    const business = await ctx.db.get(row.businessId);
    if (!business) return null;
    return {
      businessName: business.name,
      cluster: row.cluster,
      token: row.token,
      expiresAt: row.expiresAt,
    };
  },
});

export const completeWalletLink = internalMutation({
  args: { code: v.string(), address: v.string() },
  handler: async (ctx, { code, address }) => {
    if (!isSolanaAddress(address)) throw new ConvexError("Endereço público de Solana inválido. Copie de novo na carteira.");
    if (!isLinkCodeShape(code)) throw new ConvexError("Este link de conexão não é mais válido. Gere outro na tela de vendas.");
    const row = await ctx.db
      .query("walletLinkCodes")
      .withIndex("by_code_hash", (q) => q.eq("codeHash", hashLinkCode(code)))
      .first();
    const now = Date.now();
    if (!row || row.consumedAt !== undefined || row.expiresAt <= now) throw new ConvexError("Este link de conexão expirou ou já foi usado. Gere outro na tela de vendas.");
    const business = await ctx.db.get(row.businessId);
    if (business?.salesWallet && business.salesWallet.address !== address) {
      throw new ConvexError("Já existe uma carteira conectada. Para trocar, desconecte no app e crie outro link.");
    }
    // Consumo e gravação na mesma transação: o código nunca pode trocar a carteira duas vezes.
    await ctx.db.patch(row._id, { consumedAt: now, address });
    await ctx.db.patch(row.businessId, {
      salesWallet: {
        address,
        cluster: row.cluster,
        token: row.token,
        connectedBy: "wallet" as const,
        updatedAt: now,
      },
    });
    return { ok: true };
  },
});

export const completeWalletLinkAction = internalAction({
  args: { code: v.string(), address: v.string(), signature: v.string() },
  handler: async (ctx, args): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const publicKey = strongPublicKeyBytes(args.address);
      const signature = base58Decode(args.signature);
      const valid = Boolean(
        publicKey &&
          signature &&
          signature.length === 64 &&
          (await verifyAsync(signature, new TextEncoder().encode(walletLinkMessage(args.code, args.address)), publicKey)),
      );
      if (!valid) return { ok: false as const, error: "A carteira não confirmou este endereço. Autorize a assinatura na carteira e tente de novo." };
      await ctx.runMutation(internal.close.completeWalletLink, { code: args.code, address: args.address });
      return { ok: true as const };
    } catch (error) {
      return { ok: false as const, error: error instanceof ConvexError ? String(error.data) : "Não foi possível conectar a carteira agora." };
    }
  },
});

export const createPublicCheckout = internalAction({
  args: {
    slug: v.string(),
    itemId: v.string(),
    quantity: v.optional(v.number()),
    chargeType: v.optional(v.union(v.literal("total"), v.literal("sinal"))),
    buyerName: v.optional(v.string()),
    buyerContact: v.optional(v.string()),
    sessionToken: v.optional(v.string()),
    linkCode: v.optional(v.string()),
    visitor: v.optional(v.string()),
    sourceChannel: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ ok: true; order: unknown; sessionToken?: string } | { ok: false; error: string }> => {
    try {
      const created = await ctx.runMutation(internal.close.insertPublicOrder, args);
      await ctx.runAction(internal.close.quoteOrder, { orderId: created._id });
      const order = await ctx.runQuery(internal.close.orderByCode, { code: created.code });
      return order ? { ok: true as const, order, sessionToken: created.buyerSessionToken } : { ok: false as const, error: "pedido indisponível" };
    } catch (error) {
      return { ok: false as const, error: error instanceof ConvexError ? String(error.data) : "Não deu para criar o pedido agora." };
    }
  },
});


export const verifyByCode = internalAction({
  args: { code: v.string() },
  handler: async (ctx, { code }): Promise<unknown> => {
    const order = await ctx.runQuery(internal.close.orderRecordByCode, { code });
    if (!order) return null;
    // O polling do comprador aciona a verificação, mas a confirmação nunca depende de declaração do cliente.
    await ctx.runAction(internal.close.verifyOrder, { orderId: order._id, force: true });
    return ctx.runQuery(internal.close.orderByCode, { code });
  },
});


export const pendingForVerification = internalQuery({
  args: {},
  handler: async (ctx) =>
    ctx.db
      .query("salesOrders")
      .withIndex("by_status_expires", (q) => q.eq("status", "pendente"))
      .order("asc")
      .take(40),
});

/** Verificação em segundo plano: o recibo não depende do comprador deixar a página aberta. */
export const verifyOpenBatch = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    // Cron de minuto em minuto bateria RPC em dobro nos deployments de dev da equipe (uso compartilhado).
    if (cronsDisabled()) return;
    const rows = await ctx.runQuery(internal.close.pendingForVerification, {});
    for (const order of rows.slice(0, 20)) {
      // verifyOrder já aplica intervalo mínimo por pedido; aqui cada um segue isolado para um RPC ruim
      // não impedir a verificação dos demais.
      try {
        await ctx.runAction(internal.close.verifyOrder, { orderId: order._id });
      } catch {
        // próximo ciclo tenta de novo
      }
    }
  },
});

// ---------- Expirador interno ----------


export const expireStale = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Só o cron chama: desligado em dev (DISABLE_CRONS), como os demais — ver convex/lib/crons.
    if (cronsDisabled()) return { expired: 0 };
    const now = Date.now();
    let expired = 0;
    for (const status of ["cotando", "pendente"] as const) {
      const rows = await ctx.db
        .query("salesOrders")
        .withIndex("by_status_expires", (q) => q.eq("status", status).lte("expiresAt", now - EXPIRY_RECONCILE_GRACE_MS))
        .take(100);
      for (const order of rows) {
        await ctx.db.patch(order._id, { status: "expirado", updatedAt: now });
        await recordOrderEvent(ctx, order, "expirado");
        expired += 1;
      }
    }
    return { expired };
  },
});
