// Ravi Close: catálogo vivo, checkout Solana e conversa do comprador.
// Tudo particionado por negócio; os únicos índices sem businessId primeiro são códigos públicos
// aleatórios, no mesmo modelo documentado de trackedLinks.by_code.
import { defineTable } from "convex/server";
import { v } from "convex/values";

export const commerceTables = {
  // Item vendável atual. Esta é a fonte de verdade do agente vendedor: preço e disponibilidade
  // antigos ficam só no histórico (catalogEvents), nunca na consulta pública.
  catalogItems: defineTable({
    businessId: v.id("businesses"),
    // Código público aleatório usado na vitrine/checkout. O _id Convex nunca sai na API pública.
    publicId: v.optional(v.string()),
    name: v.string(),
    kind: v.union(v.literal("produto"), v.literal("servico")),
    description: v.optional(v.string()),
    priceCents: v.optional(v.number()),
    currency: v.string(),
    unit: v.optional(v.string()),
    availability: v.union(v.literal("disponivel"), v.literal("acabou"), v.literal("pausado")),
    stockQuantity: v.optional(v.number()),
    depositCents: v.optional(v.number()),
    durationMinutes: v.optional(v.number()),
    // Apresentação pública do cardápio. Categoria/tags são curtas e cadastradas pelo dono;
    // imageMediaId aponta para uma foto da biblioteca e nunca expõe o restante da mídia.
    category: v.optional(v.string()),
    sortOrder: v.optional(v.number()),
    featured: v.optional(v.boolean()),
    tags: v.optional(v.array(v.string())),
    imageMediaId: v.optional(v.id("media")),
    active: v.boolean(),
    source: v.union(v.literal("manual"), v.literal("copilot"), v.literal("seed")),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    // EXCEÇÃO documentada: identificador público aleatório do item, necessário para o comprador
    // escolher o item sem receber ids internos do banco.
    .index("by_public_id", ["publicId"])
    .index("by_business_updated", ["businessId", "updatedAt"])
    .index("by_business_availability", ["businessId", "availability", "updatedAt"])
    .index("by_business_active", ["businessId", "active", "updatedAt"]),

  // Link público de uso único para conectar a carteira no celular. O código completo fica só na URL;
  // no banco vai o SHA-256, com validade curta e consumo atômico. Nunca há chave privada neste fluxo.
  walletLinkCodes: defineTable({
    businessId: v.id("businesses"),
    codeHash: v.string(),
    cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    token: v.union(v.literal("SOL"), v.literal("USDC")),
    createdBy: v.id("users"),
    createdAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
    address: v.optional(v.string()),
  })
    // EXCEÇÃO documentada: o código público aleatório chega sem login na página de conexão.
    .index("by_code_hash", ["codeHash"])
    .index("by_business_created", ["businessId", "createdAt"]),

  // Trilha de fatos informados pelo dono/agente. `patch` é propositalmente flexível para auditoria,
  // mas a aplicação do patch passa por validação estrita antes de tocar catalogItems.
  catalogEvents: defineTable({
    businessId: v.id("businesses"),
    itemId: v.optional(v.id("catalogItems")),
    userId: v.optional(v.id("users")),
    actor: v.union(v.literal("dono"), v.literal("copilot"), v.literal("sistema")),
    kind: v.union(v.literal("criacao"), v.literal("estoque"), v.literal("preco"), v.literal("disponibilidade"), v.literal("observacao")),
    text: v.string(),
    patch: v.optional(v.any()),
    day: v.string(),
    createdAt: v.number(),
  })
    .index("by_business_day", ["businessId", "day", "createdAt"])
    .index("by_business_item", ["businessId", "itemId", "createdAt"]),

  // Cache curto de mercado para reduzir chamadas à CoinGecko. Não é fonte contábil: cada pedido
  // copia a cotação usada no momento da criação do checkout.
  priceCache: defineTable({
    key: v.string(),
    rate: v.number(),
    usdRate: v.optional(v.number()),
    fetchedAt: v.number(),
    endpoint: v.string(),
    sourceLabel: v.optional(v.string()),
    stale: v.optional(v.boolean()),
    marketAt: v.optional(v.number()),
    volume24hUsd: v.optional(v.number()),
    reserveUsd: v.optional(v.number()),
    priceChange24hPct: v.optional(v.number()),
    referenceDeviationPct: v.optional(v.number()),
  }).index("by_key", ["key"]),

  // Pedido/checkout. O pagamento nunca é confirmado por declaração do cliente: só verifyPayment
  // pode marcar `pago` depois de validar referência, destinatário, valor e mint na transação onchain.
  salesOrders: defineTable({
    businessId: v.id("businesses"),
    code: v.string(),
    catalogItemId: v.optional(v.id("catalogItems")),
    conversationId: v.optional(v.id("salesConversations")),
    title: v.string(),
    description: v.optional(v.string()),
    quantity: v.number(),
    totalCents: v.number(),
    chargeCents: v.number(),
    chargeType: v.union(v.literal("total"), v.literal("sinal")),
    status: v.union(
      v.literal("cotando"),
      v.literal("pendente"),
      v.literal("pago"),
      v.literal("expirado"),
      v.literal("cancelado"),
      v.literal("erro"),
    ),
    buyerName: v.optional(v.string()),
    buyerContact: v.optional(v.string()),
    buyerSessionToken: v.optional(v.string()),
    // Hash diário pseudônimo (mesmo regime dos cliques); nunca IP/user-agent cru.
    visitor: v.optional(v.string()),
    sourceChannel: v.optional(v.string()),
    sourceLinkId: v.optional(v.id("trackedLinks")),
    sourcePostId: v.optional(v.id("posts")),
    sourceActionId: v.optional(v.id("actions")),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    recipientWallet: v.string(),
    paymentToken: v.union(v.literal("SOL"), v.literal("USDC")),
    paymentCluster: v.union(v.literal("mainnet"), v.literal("devnet")),
    reference: v.string(),
    amountToken: v.optional(v.string()),
    quoteBrlPerToken: v.optional(v.number()),
    quoteAt: v.optional(v.number()),
    quoteExpiresAt: v.optional(v.number()),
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
    signature: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    paymentError: v.optional(v.string()),
    quoteAttempts: v.number(),
    confirmAttempts: v.number(),
    lastCheckAt: v.optional(v.number()),
    expiresAt: v.number(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business_created", ["businessId", "createdAt"])
    .index("by_business_status", ["businessId", "status", "createdAt"])
    .index("by_business_item", ["businessId", "catalogItemId", "createdAt"])
    .index("by_business_link", ["businessId", "sourceLinkId", "createdAt"])
    // EXCEÇÃO documentada: o código público chega anônimo no checkout. Aleatório, não sequencial,
    // e as respostas públicas são uniformes para não vazar existência.
    .index("by_code", ["code"])
    // EXCEÇÃO documentada: a referência Solana é a chave de reconciliação onchain.
    .index("by_reference", ["reference"])
    // Só uso interno do expirador: varre poucos pedidos cotando/pendentes pelo vencimento.
    .index("by_status_expires", ["status", "expiresAt"]),

  // Eventos de auditoria/atribuição do pedido (sem dados pessoais além do necessário no pedido).
  salesOrderEvents: defineTable({
    businessId: v.id("businesses"),
    orderId: v.id("salesOrders"),
    kind: v.union(
      v.literal("criado"),
      v.literal("checkout_pronto"),
      v.literal("checkout_visto"),
      v.literal("verificacao"),
      v.literal("pago"),
      v.literal("expirado"),
      v.literal("cancelado"),
      v.literal("erro"),
    ),
    at: v.number(),
    meta: v.optional(v.any()),
  })
    .index("by_business_order", ["businessId", "orderId", "at"])
    .index("by_business_at", ["businessId", "at"]),

  // Conversa pública do comprador. `sessionToken` é uma capability aleatória guardada no navegador
  // do comprador; sem ela, nem a conversa nem os dados do pedido são retornados.
  salesConversations: defineTable({
    businessId: v.id("businesses"),
    sessionToken: v.string(),
    catalogItemId: v.optional(v.id("catalogItems")),
    checkoutOrderId: v.optional(v.id("salesOrders")),
    status: v.union(v.literal("ativa"), v.literal("encerrada")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business_updated", ["businessId", "updatedAt"])
    // EXCEÇÃO documentada: token público aleatório da sessão anônima do comprador.
    .index("by_session", ["sessionToken"]),

  // Entrada pública de comprador pelo bot oficial do Telegram. O deep link carrega só o slug da loja;
  // a sessão de venda continua sendo o token aleatório de salesConversations. Não há membership aqui:
  // este vínculo nunca abre o copiloto do dono nem dados internos.
  telegramBuyerSessions: defineTable({
    tgUserId: v.string(),
    businessId: v.id("businesses"),
    storeSlug: v.string(),
    conversationId: v.id("salesConversations"),
    sessionToken: v.string(),
    status: v.union(v.literal("ativa"), v.literal("encerrada")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["tgUserId"])
    .index("by_business_created", ["businessId", "createdAt"]),

  salesMessages: defineTable({
    businessId: v.id("businesses"),
    conversationId: v.id("salesConversations"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    visitor: v.optional(v.string()),
    content: v.string(),
    status: v.union(v.literal("gerando"), v.literal("ok"), v.literal("erro")),
    checkoutItemId: v.optional(v.id("catalogItems")),
    checkoutQuantity: v.optional(v.number()),
    checkoutChargeType: v.optional(v.union(v.literal("total"), v.literal("sinal"))),
    createdAt: v.number(),
  })
    .index("by_conversation_created", ["conversationId", "createdAt"])
    .index("by_business_created", ["businessId", "createdAt"]),
};
