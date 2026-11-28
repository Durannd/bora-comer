// Tabelas do crescimento (agente B): link de WhatsApp rastreado, alertas de avaliação negativa e lotes de
// aprovação. Todas particionadas por negócio; todo índice começa por businessId (exceção documentada: by_code).
import { defineTable } from "convex/server";
import { v } from "convex/values";

export const growthTables = {
  // Link curto /r/<code> → wa.me com mensagem pronta. O destino é montado NA HORA do clique
  // (business.ctas.whatsapp), então trocar o número não quebra QR impresso.
  trackedLinks: defineTable({
    businessId: v.id("businesses"),
    code: v.string(),
    origin: v.union(v.literal("post"), v.literal("acao"), v.literal("bio")),
    postId: v.optional(v.id("posts")),
    actionId: v.optional(v.id("actions")),
    label: v.string(),
    message: v.string(),
    target: v.union(v.literal("whatsapp"), v.literal("exemplo")),
    active: v.boolean(),
    clicks: v.number(),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_business_post", ["businessId", "postId"])
    .index("by_business_action", ["businessId", "actionId"])
    .index("by_business_origin", ["businessId", "origin"])
    // EXCEÇÃO documentada: o código chega anônimo no clique. Só funções internas leem este índice e o
    // código (7 chars aleatórios) não revela o negócio.
    .index("by_code", ["code"]),

  // Um clique (contado ou não). Sem IP: `visitor` é HMAC diário de ip+ua calculado na Vercel.
  linkClicks: defineTable({
    businessId: v.id("businesses"),
    linkId: v.id("trackedLinks"),
    at: v.number(),
    day: v.string(),
    visitor: v.string(),
    device: v.union(v.literal("mobile"), v.literal("desktop"), v.literal("outro")),
    counted: v.boolean(),
    reason: v.optional(v.string()),
  })
    .index("by_business_day", ["businessId", "day"])
    .index("by_business_link", ["businessId", "linkId", "at"])
    .index("by_business_visitor", ["businessId", "visitor", "at"])
    .index("by_business_at", ["businessId", "at"]),

  // Alerta de avaliação negativa nova (idempotente por sinal).
  alerts: defineTable({
    businessId: v.id("businesses"),
    signalId: v.id("signals"),
    kind: v.literal("avaliacao_negativa"),
    source: v.string(),
    rating: v.optional(v.number()),
    status: v.union(v.literal("aberto"), v.literal("resolvido"), v.literal("dispensado")),
    emailStatus: v.union(
      v.literal("pendente"),
      v.literal("enviado"),
      v.literal("agrupado"),
      v.literal("simulado"),
      v.literal("desligado"),
      v.literal("erro"),
    ),
    isExample: v.boolean(),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.id("users")),
  })
    .index("by_business_status", ["businessId", "status", "createdAt"])
    .index("by_business_signal", ["businessId", "signalId"]),

  // Opt-in do dono (o e-mail vem da conta dele, nunca de campo livre) + coleta automática por fonte.
  alertSettings: defineTable({
    businessId: v.id("businesses"),
    userId: v.id("users"),
    emailNegative: v.boolean(),
    quietStart: v.number(),
    quietEnd: v.number(),
    autoSync: v.object({ google_places: v.string(), instagram: v.string(), apify: v.string() }),
    lastEmailAt: v.optional(v.number()),
    emailsToday: v.optional(v.object({ day: v.string(), n: v.number() })),
    updatedAt: v.number(),
  })
    .index("by_business_user", ["businessId", "userId"])
    .index("by_business", ["businessId", "updatedAt"]),

  // Lote de aprovação de elogios (desfazer em até 10 min + auditoria).
  approvalBatches: defineTable({
    businessId: v.id("businesses"),
    batchId: v.string(),
    userId: v.id("users"),
    count: v.number(),
    source: v.optional(v.string()),
    at: v.number(),
    undoneAt: v.optional(v.number()),
  })
    .index("by_business", ["businessId", "at"])
    .index("by_business_batch", ["businessId", "batchId"]),
};
