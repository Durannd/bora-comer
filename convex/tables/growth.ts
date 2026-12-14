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
    // "loja": o clique leva para a vitrine pública do Ravi Close (/loja/<storeSlug>), não para o WhatsApp.
    target: v.union(v.literal("whatsapp"), v.literal("exemplo"), v.literal("loja")),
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

  // Marcos do funil de aquisição/ativação (convex/funnel.ts). Privacy-safe como os cliques:
  // sem IP, sem user-agent cru, sem e-mail — `visitor` (quando existir) é sempre um hash opaco e
  // `props` só carrega tokens de campanha sanitizados (convex/lib/funnel). Retenção de 90 dias
  // (funnel.purgeOld, mesmo cron dos cliques). businessId opcional porque `demo_enter` pode ser
  // agregado sem amarrar a um negócio real — mas hoje todo evento leva o tenant (demo incluso).
  funnelEvents: defineTable({
    name: v.union(
      v.literal("demo_enter"),
      v.literal("business_created"),
      v.literal("first_source_sync"),
      v.literal("first_media_ready"),
      v.literal("first_plan_created"),
      v.literal("checkout_started"),
      v.literal("sale_closed"),
    ),
    businessId: v.optional(v.id("businesses")),
    // Reservado para eventos futuros com identidade pseudônima (HMAC diário, como linkClicks).
    // Os marcos server-side de hoje NÃO preenchem: quem entra na demo já é deduplicado pela membership.
    visitor: v.optional(v.string()),
    device: v.optional(v.union(v.literal("mobile"), v.literal("desktop"), v.literal("outro"))),
    day: v.string(), // brDay, igual aos cliques
    at: v.number(),
    // Props pequenas e sanitizadas: tokens de campanha (nunca valores livres com PII) e passo do funil.
    // Nada de e-mail, nome, IP ou user-agent.
    props: v.optional(
      v.object({
        utm_source: v.optional(v.string()),
        utm_medium: v.optional(v.string()),
        utm_campaign: v.optional(v.string()),
        referrerDomain: v.optional(v.string()),
        step: v.optional(v.string()),
      }),
    ),
  })
    .index("by_name_at", ["name", "at"])
    .index("by_business_at", ["businessId", "at"])
    // Idempotência dos marcos (um de cada nome por negócio) e linha do tempo do tenant.
    .index("by_business_name", ["businessId", "name"]),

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
