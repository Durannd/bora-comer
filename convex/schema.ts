import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { aspectValidator } from "./lib/slides";
import { commerceTables } from "./tables/commerce";
import { growthTables } from "./tables/growth";
import { oauthTables } from "./tables/oauth";
import { opsTables } from "./tables/ops";

const storedSlideValidator = v.object({
  mediaId: v.optional(v.id("media")),
  publicPath: v.optional(v.string()),
  frameAt: v.optional(v.number()),
  bg: v.optional(v.string()),
  layers: v.array(v.any()),
  look: v.optional(v.any()),
  theme: v.optional(v.any()),
});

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
  v.literal("vera"),
);

export const sentimentValidator = v.union(v.literal("positivo"), v.literal("neutro"), v.literal("negativo"));

// Tipo de comércio cadastrado no onboarding. Opcional: dados antigos e a demo seguem válidos.
export const businessTypeValidator = v.union(v.literal("alimentacao"), v.literal("produtos_fisicos"), v.literal("servicos"));

const take = v.object({
  mediaId: v.id("media"),
  start: v.number(),
  end: v.number(),
  overlay: v.string(),
});

export const roleValidator = v.union(v.literal("dono"), v.literal("equipe"), v.literal("convidado"));

export default defineSchema({
  // Convex Auth: users, sessões, contas, códigos de verificação, refresh tokens e rate limit.
  ...authTables,

  // Quem pode ver/mexer em qual negócio. Toda função pública passa por convex/lib/tenancy.
  memberships: defineTable({
    userId: v.id("users"),
    businessId: v.id("businesses"),
    role: roleValidator,
    phone: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_business_user", ["businessId", "userId"]),

  // Envios de link mágico (teto por e-mail e global — ver convex/authLimits).
  authEmailSends: defineTable({
    email: v.string(),
    at: v.number(),
  })
    .index("by_email", ["email", "at"])
    .index("by_at", ["at"]),

  businesses: defineTable({
    slug: v.string(),
    name: v.string(),
    niche: v.string(),
    businessType: v.optional(businessTypeValidator),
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
    // Place ID do Google (resolvido pela Text Search ou colado pelo dono).
    placeId: v.optional(v.string()),
    // Publicação automática no Instagram real ao chegar o horário (padrão desligado: o dono clica "Publicar agora").
    autoPublish: v.optional(v.boolean()),
    // Tenant da demo pública (só sessões anônimas entram; recriado por seed.resetDemo).
    isDemo: v.optional(v.boolean()),
    brandKit: v.optional(v.any()),
    googleMapsUrl: v.optional(v.string()),
    profilePending: v.optional(v.any()),
    publicPageActive: v.optional(v.boolean()),
    publicSlug: v.optional(v.string()),
    salesWallet: v.optional(
      v.object({
        address: v.string(),
        cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
        connectedBy: v.union(v.literal("manual"), v.literal("wallet")),
        token: v.optional(v.union(v.literal("SOL"), v.literal("USDC"))),
        updatedAt: v.number(),
      }),
    ),
    createdBy: v.optional(v.id("users")),
    createdAt: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_demo", ["isDemo"])
    // EXCEÇÃO documentada: slug público só é usado quando publicPageActive=true.
    .index("by_public_slug", ["publicSlug"]),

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
    origin: v.union(v.literal("seed"), v.literal("firecrawl"), v.literal("places"), v.literal("manual")),
    sources: v.array(v.object({ title: v.string(), url: v.string() })),
    archivedAt: v.optional(v.number()),
    recent: v.optional(v.array(v.any())),
    recentCheckedAt: v.optional(v.number()),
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
    // Como o sinal chegou: "google_places_api", "apify:<ator>", "instagram_graph" ou "seed" (exemplo).
    collectedVia: v.optional(v.string()),
    // Chave de deduplicação da fonte (id da avaliação/comentário ou hash data+texto).
    externalId: v.optional(v.string()),
    // Alerta de avaliação negativa (agente B): false na primeira coleta de uma fonte (backfill); indefinido = não elegível.
    alertEligible: v.optional(v.boolean()),
    // SLA e aprovação em lote (agente B): quem aprovou, quando, em qual lote, e o estado anterior (desfazer).
    approvedAt: v.optional(v.number()),
    approvedBy: v.optional(v.id("users")),
    approvalBatchId: v.optional(v.string()),
    prevReply: v.optional(v.object({ draft: v.optional(v.string()), status: v.optional(v.string()) })),
  })
    .index("by_business", ["businessId", "date"])
    .index("by_business_analyzed", ["businessId", "analyzed"])
    .index("by_business_external", ["businessId", "externalId"])
    .index("by_business_batch", ["businessId", "approvalBatchId"]),

  insights: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("gap"), v.literal("forca"), v.literal("oportunidade"), v.literal("ameaca")),
    title: v.string(),
    detail: v.string(),
    severity: v.number(),
    evidence: v.array(v.id("signals")),
    metric: v.optional(v.string()),
    createdAt: v.number(),
    // Trava anti-promessa/acusação (agente A): o que foi ajustado no texto do LLM (só rótulos, nunca o texto removido).
    guard: v.optional(v.object({ flags: v.array(v.string()), fix: v.string() })),
  }).index("by_business", ["businessId", "createdAt"]),

  trends: defineTable({
    businessId: v.id("businesses"),
    key: v.optional(v.string()),
    label: v.string(),
    kind: v.union(v.literal("busca"), v.literal("data"), v.literal("clima"), v.literal("evento"), v.literal("nicho"), v.literal("social")),
    evidence: v.array(v.object({ source: v.string(), term: v.string(), detail: v.string(), url: v.optional(v.string()), date: v.optional(v.string()) })),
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
    momentum: v.optional(v.string()),
    why: v.optional(v.string()),
    pauta: v.optional(v.boolean()),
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
    // Checklist imersivo (opcionais: planos antigos continuam válidos).
    steps: v.optional(v.array(v.object({ text: v.string(), done: v.boolean() }))),
    estMinutes: v.optional(v.number()),
    why: v.optional(v.string()),
    etapa: v.optional(v.string()),
    expectedImpact: v.optional(v.string()),
    delegateTo: v.optional(
      v.union(v.literal("lia"), v.literal("nina"), v.literal("davi"), v.literal("theo"), v.literal("radar"), v.literal("vera"), v.null()),
    ),
    completedAt: v.optional(v.number()),
    // Agente A: trava (o que foi ajustado) e ordem de serviço ligada (actions.replace não apaga a ação).
    guard: v.optional(v.object({ flags: v.array(v.string()), fix: v.string() })),
    workOrderId: v.optional(v.id("workOrders")),
    // "Fazer por mim": quando o agente entregou e onde ver o resultado (o botão vira link).
    delegatedAt: v.optional(v.number()),
    delegateHref: v.optional(v.string()),
    // Diário do dia (convex/diary): a ação usou o que o dono anotou hoje → "baseado no diário de hoje".
    usedDiary: v.optional(v.boolean()),
    // "Fazer por mim" de um convidado da demo (roteiro privado dele): o link só aparece para ele.
    delegatedByUserId: v.optional(v.id("users")),
  })
    .index("by_business", ["businessId", "priority"])
    .index("by_business_created", ["businessId", "createdAt"]),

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
    analysisStartedAt: v.optional(v.number()),
    attempts: v.optional(v.number()),
    derivation: v.optional(v.string()),
    enhancement: v.optional(v.string()),
    excluded: v.optional(v.boolean()),
    lastUsedAt: v.optional(v.number()),
    qualityIssues: v.optional(v.array(v.any())),
    qualityNote: v.optional(v.string()),
    sha256: v.optional(v.string()),
    shots: v.optional(v.array(v.any())),
    sourceMediaId: v.optional(v.string()),
    usageCount: v.optional(v.number()),
    createdAt: v.number(),
    // Biblioteca por visitante: só quando quem subiu é convidado da demo (mídia privada dele).
    uploaderUserId: v.optional(v.id("users")),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_business_status", ["businessId", "status", "createdAt"])
    .index("by_storage", ["storageId"]),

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
    // Ids do playbook (convex/lib/playbook) que a Nina declarou ter usado no roteiro.
    principles: v.optional(v.array(v.string())),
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
    igMediaId: v.optional(v.string()),
    // Editor do Estúdio: slides com foto real + camadas de texto (convex/lib/slides).
    slides: v.optional(v.array(storedSlideValidator)),
    aspect: v.optional(aspectValidator),
    // Desempenho pós-publicação: Instagram Insights (real) ou simulado na demo, sempre rotulado.
    metrics: v.optional(
      v.object({
        source: v.union(v.literal("instagram"), v.literal("simulado")),
        reach: v.number(),
        likes: v.number(),
        comments: v.number(),
        saves: v.number(),
        shares: v.number(),
        whatsappClicks: v.number(),
        views: v.optional(v.number()),
        collectedAt: v.number(),
      }),
    ),
    blockNotices: v.optional(v.array(v.any())),
    characterScript: v.optional(v.any()),
    direcao: v.optional(v.any()),
    editedAt: v.optional(v.number()),
    formatPlan: v.optional(v.any()),
    igBasic: v.optional(v.any()),
    look: v.optional(v.any()),
    ownerChoice: v.optional(v.any()),
    promiseOverride: v.optional(v.any()),
    publishRequest: v.optional(v.any()),
    rationaleData: v.optional(v.any()),
    reelBrand: v.optional(v.any()),
    serverRender: v.optional(v.any()),
    sourceRef: v.optional(v.any()),
    createdAt: v.number(),
    // JPEGs dos slides gerados no navegador ao aprovar (1 → IMAGE, 2+ → CAROUSEL na Graph API).
    slideImages: v.optional(v.array(v.id("_storage"))),
    // Trava de publicação (lib/guards): motivo mostrado no card; o post volta para aprovação.
    publishBlock: v.optional(v.object({ reason: v.string(), at: v.number() })),
    // Idempotência: container criado na Graph API ANTES do media_publish. Numa nova tentativa, confere
    // se ele já foi publicado (status + mídias recentes) em vez de publicar de novo.
    publishAttempt: v.optional(v.object({ key: v.string(), at: v.number(), creationId: v.string(), contentKey: v.optional(v.string()) })),
    // Biblioteca por visitante: post criado por convidado da demo só aparece para ele.
    createdByUserId: v.optional(v.id("users")),
    // Diário do dia (convex/diary): o roteiro usou o que o dono anotou hoje → "baseado no diário de hoje".
    usedDiary: v.optional(v.boolean()),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_business_status", ["businessId", "status", "createdAt"]),

  agentRuns: defineTable({
    businessId: v.id("businesses"),
    agent: agentValidator,
    task: v.string(),
    status: v.union(v.literal("rodando"), v.literal("ok"), v.literal("erro")),
    detail: v.optional(v.string()),
    logs: v.array(v.string()),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
  })
    .index("by_business", ["businessId", "startedAt"])
    .index("by_business_status", ["businessId", "status", "startedAt"])
    .index("by_business_agent", ["businessId", "agent", "startedAt"]),

  // Base de conhecimento do dono: fatos, ofertas vigentes e limites que todos os agentes respeitam.
  knowledge: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia")),
    text: v.string(),
    audience: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // Microinfluenciadores locais sugeridos (feature leve; dados de exemplo sem Firecrawl).
  creators: defineTable({
    businessId: v.id("businesses"),
    name: v.string(),
    handle: v.string(),
    platform: v.string(),
    niche: v.string(),
    neighborhood: v.string(),
    followers: v.string(),
    fit: v.number(),
    why: v.string(),
    origin: v.union(v.literal("exemplo"), v.literal("firecrawl")),
    sourceUrl: v.optional(v.string()),
    brief: v.optional(v.string()),
    status: v.union(v.literal("sugerido"), v.literal("briefing"), v.literal("descartado")),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "fit"]),

  // Visibilidade em respostas de IA (GEO/AEO): uma medição por rodada da Vera.
  visibilityRuns: defineTable({
    businessId: v.id("businesses"),
    engine: v.string(),
    status: v.union(v.literal("rodando"), v.literal("pronto"), v.literal("erro")),
    samplesPerPrompt: v.number(),
    prompts: v.array(
      v.object({
        prompt: v.string(),
        intent: v.union(v.literal("descoberta"), v.literal("prato"), v.literal("atributo"), v.literal("marca")),
        samples: v.array(
          v.object({
            mentioned: v.boolean(),
            position: v.number(),
            restaurants: v.array(v.object({ name: v.string(), reason: v.string() })),
            domains: v.array(v.string()),
            excerpt: v.string(),
          }),
        ),
      }),
    ),
    score: v.optional(v.number()),
    brandRecognition: v.optional(v.union(v.number(), v.null())),
    mentionRate: v.optional(v.number()),
    interval: v.optional(v.object({ low: v.number(), high: v.number() })),
    byIntent: v.optional(v.array(v.object({ intent: v.string(), rate: v.number(), samples: v.number() }))),
    shareOfVoice: v.optional(v.array(v.object({ name: v.string(), mentions: v.number(), share: v.number(), own: v.boolean() }))),
    topDomains: v.optional(v.array(v.object({ domain: v.string(), count: v.number(), kind: v.string() }))),
    recommendations: v.optional(
      v.array(
        v.object({
          title: v.string(),
          detail: v.string(),
          owner: v.string(),
          impact: v.number(),
          effort: v.number(),
          addedToPlan: v.optional(v.boolean()),
        }),
      ),
    ),
    searchEntryPoint: v.optional(v.string()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // Orçamento diário de chamadas caras (LLM/Firecrawl) por negócio. Linhas antigas sem businessId
  // (orçamento global de antes do multi-tenant) ficam inertes.
  usage: defineTable({
    day: v.string(),
    units: v.number(),
    businessId: v.optional(v.id("businesses")),
    userId: v.optional(v.id("users")),
    aiImages: v.optional(v.number()),
  })
    .index("by_day", ["day"])
    .index("by_business_day", ["businessId", "day"]),

  reports: defineTable({
    businessId: v.id("businesses"),
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    status: v.union(v.literal("enviado"), v.literal("simulado"), v.literal("erro")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // Copiloto Ravi: conversas do dono com o assistente (function calling sobre os dados do app).
  // Cada conversa é de um usuário dentro de um negócio (convidados da demo não leem a conversa uns dos outros).
  chatThreads: defineTable({
    businessId: v.id("businesses"),
    userId: v.optional(v.id("users")),
    title: v.string(),
    summary: v.optional(v.string()),
    channel: v.optional(v.string()),
    lastUserAt: v.optional(v.number()),
    previousThreadId: v.optional(v.string()),
    tgUserId: v.optional(v.string()),
    userTurns: v.optional(v.number()),
    webSessionId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId", "updatedAt"])
    .index("by_business_user", ["businessId", "userId", "updatedAt"]),

  chatMessages: defineTable({
    threadId: v.id("chatThreads"),
    role: v.union(v.literal("user"), v.literal("assistant"), v.literal("tool")),
    content: v.string(),
    status: v.union(v.literal("pendente"), v.literal("gerando"), v.literal("ok"), v.literal("erro")),
    toolCalls: v.optional(
      v.array(
        v.object({
          name: v.string(),
          args: v.string(),
          resultSummary: v.optional(v.string()),
          status: v.union(
            v.literal("ok"),
            v.literal("erro"),
            v.literal("aguardando_confirmacao"),
            v.literal("confirmada"),
            v.literal("recusada"),
          ),
        }),
      ),
    ),
    // Ação de escrita proposta pelo modelo; só executa quando o dono confirma (args em JSON).
    // Depois de confirmada/cancelada, o cartão fica na conversa com o resultado (outcome) e desativado.
    pendingAction: v.optional(
      v.object({
        tool: v.string(),
        args: v.string(),
        label: v.string(),
        outcome: v.optional(
          v.object({
            status: v.union(v.literal("confirmada"), v.literal("recusada"), v.literal("erro")),
            message: v.string(),
            at: v.number(),
          }),
        ),
      }),
    ),
    // Perguntas de continuação clicáveis (determinísticas, a partir das ferramentas usadas).
    suggestions: v.optional(v.array(v.string())),
    autoDone: v.optional(v.array(v.any())),
    channel: v.optional(v.string()),
    editedPostId: v.optional(v.string()),
    formatChoice: v.optional(v.any()),
    noticeKey: v.optional(v.string()),
    origin: v.optional(v.any()),
    pendingActions: v.optional(v.array(v.any())),
    createdAt: v.number(),
  }).index("by_thread", ["threadId", "createdAt"]),

  // Chaves de API por negócio, cifradas com AES-GCM (INTEGRATIONS_KEY). Nunca voltam ao cliente.
  integrations: defineTable({
    businessId: v.id("businesses"),
    provider: v.union(v.literal("google_places"), v.literal("apify"), v.literal("instagram"), v.literal("firecrawl"), v.literal("ifood")),
    cipherText: v.optional(v.string()),
    iv: v.optional(v.string()),
    last4: v.optional(v.string()),
    status: v.union(v.literal("ok"), v.literal("erro"), v.literal("pendente")),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    config: v.optional(
      v.object({
        placeId: v.optional(v.string()),
        igUserId: v.optional(v.string()),
        reclameAquiSlug: v.optional(v.string()),
        ifoodUrl: v.optional(v.string()),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId"])
    .index("by_business_provider", ["businessId", "provider"]),

  // OAuth externo: states efêmeros e metadados não secretos de tokens (convex/tables/oauth.ts).
  ...oauthTables,

  // Cada sincronização de fonte real (Places, Apify, Instagram, PageSpeed).
  ingestRuns: defineTable({
    businessId: v.id("businesses"),
    provider: v.string(),
    status: v.union(v.literal("rodando"), v.literal("ok"), v.literal("erro")),
    fetched: v.number(),
    inserted: v.number(),
    error: v.optional(v.string()),
    startedAt: v.number(),
    finishedAt: v.optional(v.number()),
  })
    .index("by_business", ["businessId", "startedAt"])
    .index("by_business_status", ["businessId", "status", "startedAt"]),

  // Nota e volume por canal a cada coleta, para mostrar a evolução da reputação.
  reputationSnapshots: defineTable({
    businessId: v.id("businesses"),
    source: v.string(),
    rating: v.number(),
    count: v.number(),
    scale: v.optional(v.number()),
    collectedVia: v.string(),
    at: v.number(),
  }).index("by_business", ["businessId", "at"]),

  // SEO local: checklist do perfil no Google + PageSpeed do site.
  seoChecks: defineTable({
    businessId: v.id("businesses"),
    score: v.number(),
    items: v.array(v.object({ key: v.string(), label: v.string(), ok: v.boolean(), detail: v.string(), weight: v.number() })),
    website: v.optional(v.string()),
    pageSpeed: v.optional(v.object({ performance: v.union(v.number(), v.null()), seo: v.union(v.number(), v.null()) })),
    scope: v.optional(v.string()),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // Analytics do Instagram (Graph API): uma foto da conta por sincronização. Só dados reais — sem chave, nada é gravado.
  socialSnapshots: defineTable({
    businessId: v.id("businesses"),
    at: v.number(),
    username: v.optional(v.string()),
    followers: v.number(),
    // Janela de 28 dias (account insights, metric_type=total_value).
    reach: v.number(),
    engaged: v.number(),
    interactions: v.number(),
    // false quando a API não liberou os insights da conta (permissão instagram_manage_insights): números acima ficam 0 e a tela mostra "—".
    accountInsightsOk: v.boolean(),
    mediaAnalyzed: v.number(),
    views: v.optional(v.number()),
    byFormat: v.object({
      reel: v.object({ count: v.number(), avgReach: v.number(), avgInteractions: v.number() }),
      carrossel: v.object({ count: v.number(), avgReach: v.number(), avgInteractions: v.number() }),
      foto: v.object({ count: v.number(), avgReach: v.number(), avgInteractions: v.number() }),
    }),
    byHour: v.array(v.object({ hour: v.number(), avgInteractions: v.number(), count: v.number() })),
    topMedia: v.array(
      v.object({
        id: v.string(),
        permalink: v.optional(v.string()),
        caption: v.string(),
        format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
        reach: v.number(),
        interactions: v.number(),
        at: v.number(),
      }),
    ),
    warnings: v.optional(v.array(v.string())),
  }).index("by_business", ["businessId", "at"]),

  // Ravi Close: catálogo vivo, checkout Solana, atribuição e conversa do comprador.
  ...commerceTables,

  // Agente B: links rastreados, alertas e lotes de aprovação (convex/tables/growth.ts).
  ...growthTables,

  // Agente A: ordens de serviço operacionais (convex/tables/ops.ts).
  ...opsTables,

  // Diário do dia (convex/diary): o que o dono contou hoje (voz ou texto) alimenta Nina, Maya e o copiloto.
  // Nunca guarda áudio: o arquivo é apagado logo depois da transcrição. Convidado da demo: só ele vê as dele.
  diaryEntries: defineTable({
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    kind: v.union(v.literal("voz"), v.literal("texto")),
    tags: v.object({
      disponivel: v.array(v.string()),
      acabou: v.array(v.string()),
      eventos: v.array(v.string()),
      clima: v.optional(v.string()),
    }),
    day: v.string(), // "2026-11-28" em Brasília
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_business_day", ["businessId", "day", "createdAt"])
    .index("by_business_expires", ["businessId", "expiresAt"]),
});
