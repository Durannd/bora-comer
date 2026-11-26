import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const sourceValidator = v.union(
  v.literal("google"),
  v.literal("ifood"),
  v.literal("instagram"),
  v.literal("reclameaqui"),
  v.literal("web"),
  v.literal("youtube"),
);

export const agentValidator = v.union(
  v.literal("maya"),
  v.literal("theo"),
  v.literal("lia"),
  v.literal("davi"),
  v.literal("nina"),
  v.literal("radar"),
);

export const sentimentValidator = v.union(v.literal("positivo"), v.literal("neutro"), v.literal("negativo"));

const take = v.object({
  mediaId: v.id("media"),
  start: v.number(),
  end: v.number(),
  overlay: v.string(),
});

export default defineSchema({
  businesses: defineTable({
    slug: v.string(),
    name: v.string(),
    niche: v.string(),
    city: v.string(),
    neighborhood: v.string(),
    latitude: v.number(),
    longitude: v.number(),
    audience: v.string(),
    tone: v.string(),
    menuHighlights: v.array(v.string()),
    ctas: v.object({
      whatsapp: v.optional(v.string()),
      ifood: v.optional(v.string()),
      instagram: v.optional(v.string()),
    }),
    goal: v.string(),
    reportEmail: v.optional(v.string()),
  }).index("by_slug", ["slug"]),

  competitors: defineTable({
    businessId: v.id("businesses"),
    name: v.string(),
    neighborhood: v.string(),
    website: v.optional(v.string()),
    instagram: v.optional(v.string()),
    rating: v.number(),
    reviewCount: v.number(),
    postsPerWeek: v.number(),
    topFormats: v.array(v.string()),
    strengths: v.array(v.string()),
    notes: v.string(),
    origin: v.union(v.literal("seed"), v.literal("firecrawl"), v.literal("places")),
    sources: v.array(v.object({ title: v.string(), url: v.string() })),
    updatedAt: v.number(),
  }).index("by_business", ["businessId"]),

  signals: defineTable({
    businessId: v.id("businesses"),
    competitorId: v.optional(v.id("competitors")),
    source: sourceValidator,
    kind: v.union(v.literal("review"), v.literal("comment"), v.literal("mention"), v.literal("page")),
    author: v.string(),
    rating: v.optional(v.number()),
    text: v.string(),
    url: v.optional(v.string()),
    date: v.number(),
    sentiment: v.optional(sentimentValidator),
    themes: v.optional(v.array(v.string())),
    analyzed: v.boolean(),
    replyDraft: v.optional(v.string()),
    replyStatus: v.optional(v.union(v.literal("rascunho"), v.literal("aprovada"))),
  })
    .index("by_business", ["businessId", "date"])
    .index("by_business_analyzed", ["businessId", "analyzed"]),

  insights: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("gap"), v.literal("forca"), v.literal("oportunidade"), v.literal("ameaca")),
    title: v.string(),
    detail: v.string(),
    severity: v.number(),
    evidence: v.array(v.id("signals")),
    metric: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  trends: defineTable({
    businessId: v.id("businesses"),
    key: v.optional(v.string()),
    label: v.string(),
    kind: v.union(v.literal("busca"), v.literal("data"), v.literal("clima"), v.literal("evento"), v.literal("nicho"), v.literal("social")),
    evidence: v.array(v.object({ source: v.string(), term: v.string(), detail: v.string(), url: v.optional(v.string()) })),
    scores: v.object({
      velocity: v.number(),
      relevance: v.number(),
      mediaFit: v.number(),
      shelfLife: v.number(),
      safety: v.number(),
    }),
    score: v.number(),
    deadline: v.number(),
    angle: v.string(),
    rationale: v.string(),
    status: v.union(v.literal("ativa"), v.literal("descartada"), v.literal("usada")),
    dismissedByUser: v.optional(v.boolean()),
    createdAt: v.number(),
  })
    .index("by_business", ["businessId", "score"])
    .index("by_business_key", ["businessId", "key"]),

  actions: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("operacional"), v.literal("conteudo"), v.literal("reputacao")),
    title: v.string(),
    detail: v.string(),
    priority: v.number(),
    dueLabel: v.string(),
    status: v.union(v.literal("aberta"), v.literal("feita")),
    insightId: v.optional(v.id("insights")),
    trendId: v.optional(v.id("trends")),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "priority"]),

  media: defineTable({
    businessId: v.id("businesses"),
    storageId: v.optional(v.id("_storage")),
    publicPath: v.optional(v.string()),
    filename: v.string(),
    contentType: v.string(),
    kind: v.union(v.literal("image"), v.literal("video")),
    status: v.union(v.literal("pendente"), v.literal("analisando"), v.literal("pronto"), v.literal("erro")),
    description: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    dishes: v.optional(v.array(v.string())),
    quality: v.optional(v.number()),
    durationSec: v.optional(v.number()),
    scenes: v.optional(v.array(v.object({ start: v.number(), end: v.number(), description: v.string(), score: v.number() }))),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  posts: defineTable({
    businessId: v.id("businesses"),
    origin: v.union(v.literal("tendencia"), v.literal("insight"), v.literal("manual")),
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    title: v.string(),
    format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
    hook: v.string(),
    takes: v.array(take),
    caption: v.string(),
    hashtags: v.array(v.string()),
    cta: v.object({ channel: v.string(), text: v.string() }),
    audio: v.object({ kind: v.union(v.literal("em_alta"), v.literal("original"), v.literal("royalty_free")), name: v.string() }),
    scheduledFor: v.number(),
    deadline: v.optional(v.number()),
    rationale: v.string(),
    status: v.union(
      v.literal("rascunho"),
      v.literal("aprovacao"),
      v.literal("agendado"),
      v.literal("publicando"),
      v.literal("publicado"),
      v.literal("rejeitado"),
    ),
    render: v.object({
      status: v.union(v.literal("preview"), v.literal("renderizando"), v.literal("pronto"), v.literal("erro")),
      provider: v.optional(v.string()),
      jobId: v.optional(v.string()),
      url: v.optional(v.string()),
      error: v.optional(v.string()),
    }),
    publishedAt: v.optional(v.number()),
    publishMode: v.optional(v.union(v.literal("simulado"), v.literal("instagram"))),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  agentRuns: defineTable({
    businessId: v.id("businesses"),
    agent: agentValidator,
    task: v.string(),
    status: v.union(v.literal("rodando"), v.literal("ok"), v.literal("erro")),
    detail: v.optional(v.string()),
    logs: v.array(v.string()),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
  }).index("by_business", ["businessId", "startedAt"]),

  // Orçamento diário de chamadas caras (LLM/Firecrawl) — protege a demo pública.
  usage: defineTable({
    day: v.string(),
    units: v.number(),
  }).index("by_day", ["day"]),

  reports: defineTable({
    businessId: v.id("businesses"),
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    status: v.union(v.literal("enviado"), v.literal("simulado"), v.literal("erro")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),
});
