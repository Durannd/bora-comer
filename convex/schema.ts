import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { publishBlockValidator, publishRequestValidator } from "./lib/promiseGuard";
import { characterScriptValidator, mouthCuesValidator } from "./lib/reelValidators";
import { postAudioValidator } from "./lib/musicValidators";
import { postLookValidator } from "./lib/lookTypes";
import { direcaoValidator } from "./lib/direcao";
import { aspectValidator, slideValidator } from "./lib/slides";
import { brandKitValidator, reelBrandValidator } from "./lib/contracts/brand";
import { storeModeValidator, storeThemeValidator } from "./lib/storefront";
import { growthTables } from "./tables/growth";
import { commerceTables } from "./tables/commerce";
import { opsTables } from "./tables/ops";
import { googleContaValidator, oauthTables } from "./tables/oauth";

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

const take = v.object({
  mediaId: v.id("media"),
  start: v.number(),
  end: v.number(),
  overlay: v.string(),
});

// Papéis: ver convex/lib/permissions.ts (capacidades de cada um).
export const planoValidator = v.union(v.literal("basico"), v.literal("premium"));

export const roleValidator = v.union(
  v.literal("dono"),
  v.literal("equipe"),
  v.literal("marketing"),
  v.literal("atendimento"),
  v.literal("operacao"),
  v.literal("leitura"),
  v.literal("convidado"),
);
export const etapaValidator = v.union(v.literal("descoberta"), v.literal("educacao"), v.literal("prova_social"), v.literal("oferta"));

export const postSourceValidator = v.union(
  v.object({ kind: v.literal("contra_ataque"), competitorId: v.id("competitors") }),
  v.object({ kind: v.literal("vera"), question: v.string() }),
  v.object({ kind: v.literal("nutricao"), etapa: etapaValidator }),
);

/** A publicação de um story (convex/stories.ts): a mesma para o que acompanha um post e para o avulso. */
export const storyValidator = v.object({
  status: v.union(
    v.literal("aprovado"),
    v.literal("esperando"),
    v.literal("publicando"),
    v.literal("publicado"),
    v.literal("nao"),
    v.literal("dispensado"),
    v.literal("erro"),
  ),
  at: v.optional(v.number()),
  motivo: v.optional(v.string()),
  tries: v.optional(v.number()),
  startedAt: v.optional(v.number()),
  // Envio criado no Instagram ANTES de publicar: uma nova tentativa confere este, sem duplicar o story.
  creationId: v.optional(v.string()),
  creationAt: v.optional(v.number()),
  image: v.optional(v.id("_storage")),
  // Pedido pelo terminal, só na conta da equipe (stories.testNow).
  teste: v.optional(v.boolean()),
  mediaId: v.optional(v.string()),
  publishedAt: v.optional(v.number()),
});

// Quem cuida de mais de um negócio pelo mesmo WhatsApp/Telegram (regra em convex/lib/messaging/negocio).
const donoDaMensagem = {
  /** De qual negócio é a mensagem, depois de decidido. */
  negocioId: v.optional(v.id("businesses")),
  /** Mensagens que andam juntas (álbum, ou o que espera a mesma resposta): o id da primeira. */
  lote: v.optional(v.string()),
};
const assuntoDaConversa = {
  /** Última vez que ficou claro que a conversa é sobre `businessId`. */
  assuntoAt: v.optional(v.number()),
  /** Quando o assunto mudou porque ela citou outro negócio (não por toque no nome). */
  trocaCitadaAt: v.optional(v.number()),
  /** "De qual negócio é?" sem resposta: o que espera (`lote`) e quando a pergunta saiu pela última vez. */
  pergunta: v.optional(v.object({ lote: v.string(), desde: v.number(), at: v.number(), motivo: v.string(), opcoes: v.array(v.id("businesses")) })),
  /** Negócios dela ainda sem este Telegram que o Ravi já ofereceu (a foto só pergunta uma vez) ou ela recusou. */
  oferecidos: v.optional(v.array(v.object({ businessId: v.id("businesses"), at: v.number(), recusadoAt: v.optional(v.number()) }))),
  /** Último aviso que chegou sozinho, por negócio. */
  avisos: v.optional(v.array(v.object({ businessId: v.id("businesses"), at: v.number() }))),
  /** Último envio de fotos: para onde foi. */
  ultimoLote: v.optional(
    v.object({ id: v.string(), at: v.number(), businessId: v.id("businesses"), grupo: v.optional(v.string()), deduzido: v.optional(v.boolean()) }),
  ),
};

export default defineSchema({
  // Convex Auth: users, sessões, contas, códigos de verificação, refresh tokens e rate limit.
  ...authTables,

  // Quem pode ver/mexer em qual negócio. Toda função pública passa por convex/lib/tenancy.
  memberships: defineTable({
    userId: v.id("users"),
    businessId: v.id("businesses"),
    role: roleValidator,
    createdAt: v.number(),
    // WhatsApp do membro (E.164 só dígitos, ex.: 5541999990000): o copiloto no WhatsApp reconhece a pessoa por ele.
    phone: v.optional(v.string()),
    // Telegram do membro (from.id do Bot API, em texto): vinculado pelo código de Ajustes ou pelo contato
    // compartilhado que bate com `phone` (convex/telegram). Sem campo = Telegram não conectado.
    telegramUserId: v.optional(v.string()),
    // A conta do Telegram que a própria pessoa ligou logada no app (código ou um toque). O telefone não serve de
    // prova: quem o digita pode ser o dono de outro negócio (convex/lib/telegramLinks, ownUnlinked).
    telegramProvado: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_business_user", ["businessId", "userId"])
    .index("by_phone", ["phone"])
    .index("by_telegram_user", ["telegramUserId"]),

  // Convites da tela Equipe: quem entrar pelo link mágico com este e-mail vira membro com o papel indicado.
  invites: defineTable({
    businessId: v.id("businesses"),
    email: v.string(),
    role: roleValidator,
    phone: v.optional(v.string()),
    invitedBy: v.id("users"),
    createdAt: v.number(),
    acceptedAt: v.optional(v.number()),
  })
    .index("by_business", ["businessId"])
    .index("by_email", ["email"]),

  // Envios de link mágico (teto por e-mail e global — ver convex/authLimits).
  authEmailSends: defineTable({
    email: v.string(),
    at: v.number(),
  })
    .index("by_email", ["email", "at"])
    .index("by_at", ["at"]),

  businesses: defineTable({
    // Identidade da Casa (logo, cores, fontes, estilo de foto, temas de carrossel): lib/contracts/brand.ts.
    brandKit: v.optional(brandKitValidator),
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
    // Place ID do Google (resolvido pela Text Search ou colado pelo dono).
    placeId: v.optional(v.string()),
    // Link do Google Maps (achado na busca do cadastro ou colado pelo dono quando não há busca).
    googleMapsUrl: v.optional(v.string()),
    // Rotina de 2 posts por semana (lib/postRoutine): controle da semana, da última tentativa e do pedido de foto.
    postRoutine: v.optional(
      v.object({
        week: v.string(),
        made: v.number(),
        lastDay: v.optional(v.string()),
        tryAt: v.optional(v.number()),
        photoAskedAt: v.optional(v.number()),
        // Tentativas do dia: a IA falhando não pode custar de hora em hora.
        tries: v.optional(v.object({ day: v.string(), n: v.number() })),
      }),
    ),
    // Publicação automática no Instagram real ao chegar o horário (padrão desligado: o dono clica "Publicar agora").
    autoPublish: v.optional(v.boolean()),
    // "Publicar também nos stories" (Ajustes). Sem campo = ligada.
    publishStories: v.optional(v.boolean()),
    // Tenant da demo pública (só sessões anônimas entram; recriado por seed.resetDemo).
    isDemo: v.optional(v.boolean()),
    // Acesso pago ou de teste: períodos em ordem, cada um começa quando o anterior termina (lib/acesso). Sem campo = nunca teve.
    acesso: v.optional(v.array(v.object({ plano: planoValidator, ate: v.number() }))),
    createdBy: v.optional(v.id("users")),
    createdAt: v.optional(v.number()),
    // Página pública /n/<publicSlug> (GEO/AEO): slug gerado do nome, único; só aparece com publicPageActive.
    publicSlug: v.optional(v.string()),
    publicPageActive: v.optional(v.boolean()),
    // Vitrine pública do Ravi Close em /loja/<storeSlug>: namespace e flag PRÓPRIOS, independentes da
    // página /n/ — o texto do slug pode até coincidir, mas ligar uma não liga a outra.
    storeSlug: v.optional(v.string()),
    storeActive: v.optional(v.boolean()),
    // venda = catálogo com checkout; vitrine = agente/cardápio público sem cobrança online.
    storeMode: v.optional(storeModeValidator),
    // Aparência pública da vitrine. As cores/fontes vêm da Identidade da Casa; aqui o dono escolhe
    // só a estrutura e a intensidade do movimento, sem duplicar edição de marca.
    storeTheme: v.optional(storeThemeValidator),
    // Prévia temporária da vitrine fechada: o token vai só no link mostrado ao dono; no banco fica o hash.
    storePreviewTokenHash: v.optional(v.string()),
    storePreviewExpiresAt: v.optional(v.number()),
    // Carteira Solana do negócio (só endereço público — nunca há chave privada no Ravi). O pagamento
    // do checkout vai direto para ela; `token` é o ativo preferido da cobrança.
    salesWallet: v.optional(
      v.object({
        address: v.string(),
        cluster: v.union(v.literal("mainnet"), v.literal("devnet")),
        connectedBy: v.union(v.literal("manual"), v.literal("wallet")),
        token: v.optional(v.union(v.literal("SOL"), v.literal("USDC"))),
        updatedAt: v.number(),
      }),
    ),
    // F3 (QA O-02): o que ficou "a confirmar" no perfil conversado (palpite do "Não sei" ou dedução do modelo).
    // Fica fora dos posts, da página pública e da trava até o dono confirmar em Ajustes.
    profilePending: v.optional(
      v.object({
        menu: v.optional(v.array(v.string())),
        offers: v.optional(v.array(v.string())),
        differentials: v.optional(v.array(v.string())),
        hours: v.optional(v.array(v.object({ day: v.number(), open: v.number(), close: v.number() }))),
        address: v.optional(v.string()),
        audience: v.optional(v.string()),
        updatedAt: v.number(),
      }),
    ),
    // F3 (QA O-06): lugares do Google que o dono disse "Não é" (a busca não propõe de novo).
    rejectedPlaceIds: v.optional(v.array(v.string())),
    // Perfil do Google ligado em Avaliações: o dono confere pelo nome e endereço.
    googlePlace: v.optional(v.object({ name: v.string(), address: v.string() })),
    // Exceções de feature flag deste negócio (padrões em lib/features.ts).
    features: v.optional(
      v.object({
        hoje: v.optional(v.boolean()),
        oportunidades: v.optional(v.boolean()),
        vendas: v.optional(v.boolean()),
        identidade: v.optional(v.boolean()),
        parcerias: v.optional(v.boolean()),
        ajustes_avancados: v.optional(v.boolean()),
        nomes_agentes: v.optional(v.boolean()),
        personagem: v.optional(v.boolean()),
        avaliacoes: v.optional(v.boolean()),
      }),
    ),
  })
    .index("by_slug", ["slug"])
    .index("by_demo", ["isDemo"])
    .index("by_public_slug", ["publicSlug"])
    // EXCEÇÃO documentada (mesmo regime de by_public_slug): o slug da vitrine chega anônimo na loja.
    .index("by_store_slug", ["storeSlug"]),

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
    // "manual": cadastrado pelo dono (copiloto `adicionar_concorrente`); nota/volume ficam 0 até a Places preencher.
    origin: v.union(v.literal("seed"), v.literal("firecrawl"), v.literal("places"), v.literal("manual")),
    sources: v.array(v.object({ title: v.string(), url: v.string() })),
    updatedAt: v.number(),
    // Concorrente de exemplo (seed) arquivado quando já há concorrentes reais: some das telas e comparações
    // (lib/demoScope), mas o dado fica.
    archivedAt: v.optional(v.number()),
    // R1: o que mudou nos últimos 30 dias (busca do Google via Gemini), só achado com fonte.
    recent: v.optional(
      v.array(v.object({ kind: v.string(), text: v.string(), date: v.optional(v.string()), url: v.string(), title: v.string() })),
    ),
    recentCheckedAt: v.optional(v.number()),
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
    // Resposta publicada de verdade no canal (comentário do Instagram, avaliação do Google com a conta do dono). Publicada não se desfaz.
    replySendingAt: v.optional(v.number()),
    repliedAt: v.optional(v.number()),
    replyError: v.optional(v.string()),
    // O Google moderou e recusou a resposta: a próxima pode trocar a que está lá.
    replyRejected: v.optional(v.boolean()),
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
    evidence: v.array(
      v.object({ source: v.string(), term: v.string(), detail: v.string(), url: v.optional(v.string()), date: v.optional(v.string()) }),
    ),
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
    // R1 (juiz das tendências): momento do assunto, porquê com número/fonte e se é pauta da semana.
    momentum: v.optional(v.union(v.literal("subindo"), v.literal("no_pico"), v.literal("esfriando"))),
    why: v.optional(v.string()),
    pauta: v.optional(v.boolean()),
  })
    .index("by_business", ["businessId", "score"])
    .index("by_business_key", ["businessId", "key"]),

  // R1: cache (7 dias) da pesquisa "últimos 30 dias" do Radar (busca do Google via Gemini), por negócio.
  researchCache: defineTable({
    businessId: v.id("businesses"),
    scope: v.string(),
    fetchedAt: v.number(),
    queries: v.array(v.string()),
    findings: v.array(
      v.object({
        date: v.optional(v.string()),
        kind: v.optional(v.string()),
        text: v.string(),
        sources: v.array(v.object({ title: v.string(), url: v.string() })),
      }),
    ),
    /** HTML das sugestões de busca do Google (os termos do grounding pedem exibi-lo). */
    searchEntryPoint: v.optional(v.string()),
  }).index("by_business_scope", ["businessId", "scope"]),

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
    // Nutrição dos seguidores (convex/lib/nurture): etapa do funil da série semanal.
    etapa: v.optional(etapaValidator),
  })
    .index("by_business", ["businessId", "priority"])
    // Funil de ativação (convex/funnel): primeiro plano criado, derivado em ordem cronológica.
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
    createdAt: v.number(),
    // Biblioteca por visitante: só quando quem subiu é convidado da demo (mídia privada dele).
    uploaderUserId: v.optional(v.id("users")),
    // Rodízio (convex/lib/rotation): quantos posts aprovados usaram esta mídia e quando foi a última vez.
    usageCount: v.optional(v.number()),
    lastUsedAt: v.optional(v.number()),
    // Galeria (convex/lib/gallery): hash do conteúdo (deduplicação), tentativas e início da análise
    // (retentativa e vigia), cenas cobertas (o que falta), "não usar", correção do dono e de onde veio.
    sha256: v.optional(v.string()),
    attempts: v.optional(v.number()),
    analysisStartedAt: v.optional(v.number()),
    shots: v.optional(v.array(v.string())),
    excluded: v.optional(v.boolean()),
    ownerEdited: v.optional(v.boolean()),
    /** Quem mandou pelo canal e quando (fica; `origin` some depois do aviso): "põe essa no story" acha a foto certa. */
    enviada: v.optional(
      v.object({
        to: v.string(),
        at: v.number(),
        // Quem cuida de mais de um negócio (convex/qualNegocio): o envio a que pertence, se o negócio foi deduzido
        // pela conversa, e se a pessoa já foi perguntada (ou já confirmou) de quem é.
        lote: v.optional(v.string()),
        deduzido: v.optional(v.boolean()),
        conferencia: v.optional(v.union(v.literal("perguntada"), v.literal("confirmada"))),
      }),
    ),
    origin: v.optional(v.object({ provider: v.union(v.literal("whatsapp"), v.literal("telegram")), to: v.string(), withCaption: v.optional(v.boolean()) })),
    // I2 (imagem com IA, convex/lib/imageAi): nota técnica da foto (o score é `quality`) com os problemas
    // e o motivo; e de onde a imagem veio. Sem `derivation` = original. Melhorada e arte apontam para a
    // foto real de origem (sempre a original, nunca uma derivada).
    // Medida da foto (lib/medida), feita no envio: assunto, ponto do close e cores do produto.
    foco: v.optional(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
    // Caixa em volta dos rostos, para nada cobrir nem cortar. null = ninguém na foto; sem campo = não medido.
    rosto: v.optional(v.union(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() }), v.null())),
    perto: v.optional(v.object({ x: v.number(), y: v.number() })),
    cores: v.optional(v.array(v.string())),
    qualityIssues: v.optional(v.array(v.string())),
    qualityNote: v.optional(v.string()),
    derivation: v.optional(v.union(v.literal("original"), v.literal("melhorada_ia"), v.literal("arte_ia"))),
    sourceMediaId: v.optional(v.id("media")),
    // QA-C2 G1: o que a versão melhorada tem de fato (selo honesto). "luz_cor" = ajuste nos pixels, sem IA;
    // "fundo_ia" = fundo trocado por IA e conferido contra a original. Sem o campo = melhorada antiga.
    enhancement: v.optional(v.union(v.literal("luz_cor"), v.literal("fundo_ia"))),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    // Funil de ativação (convex/funnel): primeira mídia pronta do negócio.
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
    audio: postAudioValidator,
    scheduledFor: v.number(),
    deadline: v.optional(v.number()),
    rationale: v.string(),
    // Ids do playbook (convex/lib/playbook) que a Nina declarou ter usado no roteiro.
    principles: v.optional(v.array(v.string())),
    // Por que a Nina escolheu este formato (funil: Reels alcançam, carrossel/foto engajam).
    formatPlan: v.optional(
      v.object({
        objective: v.union(v.literal("alcance"), v.literal("engajamento"), v.literal("venda")),
        reason: v.string(),
        suggestions: v.array(v.string()),
        trialReel: v.boolean(),
      }),
    ),
    // Última aprovação do dono: é o que conta no limite do plano (lib/limites).
    approvedAt: v.optional(v.number()),
    status: v.union(
      v.literal("rascunho"),
      v.literal("aprovacao"),
      // O dono disse "Pode", mas o negócio real não tem Instagram conectado: pronto para ele guardar e postar.
      v.literal("aprovado"),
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
    /** Apagado da lista depois de publicado: some das telas do Ravi, e no Instagram continua. */
    apagadoEm: v.optional(v.number()),
    publishMode: v.optional(v.union(v.literal("simulado"), v.literal("instagram"))),
    igMediaId: v.optional(v.string()),
    // Editor do Estúdio: slides com foto real + camadas de texto (convex/lib/slides).
    slides: v.optional(v.array(slideValidator)),
    aspect: v.optional(aspectValidator),
    // E2: estilo visual do post (carrossel e Reel): qual, quem escolheu (Nina/dono) e por quê.
    look: v.optional(postLookValidator),
    // Direção de arte do Reel (lib/direcao). Sem ela (posts antigos), o vídeo sai no desenho de sempre.
    direcao: v.optional(direcaoValidator),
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
        // Visualizações (Insights `views`, substituto de plays/impressions). Só real.
        views: v.optional(v.number()),
        collectedAt: v.number(),
      }),
    ),
    // Curtidas e comentários REAIS do post no Instagram (lista de mídias, sem permissão de insights).
    // Separado de `metrics` porque não tem alcance: não entra no engajamento nem nas conclusões.
    igBasic: v.optional(v.object({ likes: v.number(), comments: v.number(), collectedAt: v.number() })),
    createdAt: v.number(),
    // JPEGs dos slides gerados no navegador ao aprovar (1 → IMAGE, 2+ → CAROUSEL na Graph API).
    slideImages: v.optional(v.array(v.id("_storage"))),
    // Trava de publicação (lib/guards): motivo mostrado no card; o post volta para aprovação.
    publishBlock: v.optional(publishBlockValidator),
    // QA-T6: última edição pela conversa (reabre o cartão de aprovação já atualizado) e locução do Reel a refazer.
    editedAt: v.optional(v.number()),
    narrationStale: v.optional(v.boolean()),
    // S-03 (F4): marca do Reel congelada ao aprovar (cor, fontes, logo); mudar a identidade depois não muda o aprovado.
    reelBrand: v.optional(reelBrandValidator),
    // F1: quem pediu a publicação (aviso de bloqueio vai SÓ para essa pessoa, nesse canal).
    publishRequest: v.optional(publishRequestValidator),
    // F1: "Publicar mesmo assim" (dono/gerente) — vale só para o texto que estava bloqueado.
    promiseOverride: v.optional(v.object({ userId: v.id("users"), at: v.number(), textKey: v.string(), via: v.string() })),
    // F1: avisos de bloqueio já entregues ("<chave do bloqueio>:<quem>", ex. "k1:telegram:123"): uma vez por
    // post + motivo + pessoa; toque repetido no mesmo estado = silêncio.
    blockNotices: v.optional(v.array(v.string())),
    // F1: trechos "duvidosos" da trava (aviso "revise: …", não bloqueia).
    promiseReview: v.optional(v.object({ textKey: v.string(), notes: v.array(v.string()), at: v.number() })),
    // Idempotência: container criado na Graph API ANTES do media_publish. Numa nova tentativa, confere
    // se ele já foi publicado (status + mídias recentes) em vez de publicar de novo.
    publishAttempt: v.optional(
      v.object({
        key: v.string(),
        at: v.number(),
        creationId: v.string(),
        contentKey: v.optional(v.string()),
        via: v.optional(v.literal("facebook")),
      }),
    ),
    // Story que acompanha o post (convex/stories.ts). Só existe se o dono aprovou vendo que sairia também um story.
    story: v.optional(storyValidator),
    // O que a última prévia no canal mostrou junto com a linha do story (lib/shownKey): o "pode" escrito vale para ela.
    storyShown: v.optional(v.string()),
    // P1: o dono escolheu QUANDO publicar (agora, horário sugerido ou um horário dele) pelo chat, canal ou site.
    // `at` igual ao scheduledFor vale como o OK do dono na hora da publicação (passa pela autonomia
    // "só com OK"); `threadId`/`channel`: para onde vai o aviso de "publicado" (ou do que travou).
    ownerChoice: v.optional(
      v.object({
        at: v.number(),
        threadId: v.optional(v.id("chatThreads")),
        channel: v.optional(v.union(v.literal("web"), v.literal("whatsapp"), v.literal("telegram"))),
      }),
    ),
    // Biblioteca por visitante: post criado por convidado da demo só aparece para ele.
    createdByUserId: v.optional(v.id("users")),
    // Diário do dia (convex/diary): o roteiro usou o que o dono anotou hoje → "baseado no diário de hoje".
    usedDiary: v.optional(v.boolean()),
    // Motivo estruturado da Nina (o texto de `rationale` continua sendo o que aparece): o dado do dossiê
    // que motivou formato/ângulo, o porquê e a meta que o post quer mexer.
    rationaleData: v.optional(v.object({ dado: v.string(), porque: v.string(), metaAfetada: v.string() })),
    // De onde veio o pedido além de tendência/insight: contra-ataque a concorrente, resposta à Vera, série de nutrição.
    sourceRef: v.optional(postSourceValidator),
    // Personagem/influencer da marca no Reel (convex/lib/reelCharacter): falas da Nina por aparição
    // (gancho, PiP, CTA), áudio TTS opcional e o motivo de aparecer (ou não) neste formato.
    characterScript: v.optional(characterScriptValidator),
    // Publicação à espera do render: quando ele termina, este disparo é adiantado.
    publishRetryId: v.optional(v.id("_scheduled_functions")),
    // Render no servidor (convex/render.ts → Remotion no Vercel Sandbox). O resultado cai nos MESMOS
    // campos do render no navegador (render.url do Reel, slideImages do feed); aqui só o andamento.
    serverRender: v.optional(
      v.object({
        kind: v.union(v.literal("reel"), v.literal("slides")),
        status: v.union(v.literal("fila"), v.literal("renderizando"), v.literal("pronto"), v.literal("erro")),
        jobId: v.optional(v.string()),
        error: v.optional(v.string()),
        progress: v.optional(v.number()),
        attempts: v.number(),
        startedAt: v.number(),
        finishedAt: v.optional(v.number()),
        // Quem pediu pelo WhatsApp: recebe a prévia (vídeo/imagens) quando ficar pronto.
        notifyUserId: v.optional(v.id("users")),
        // Demo: o Telegram exato que pediu (a conta é compartilhada; a prévia vai só para ele).
        notifyTelegramUserId: v.optional(v.string()),
        // T9: o aviso que acompanha a prévia pronta ("A Nina terminou…"), entregue dentro dela.
        notifyLead: v.optional(v.string()),
      }),
    ),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_status", ["status"]),

  // Perguntas que as IAs fazem sobre o negócio e a resposta da casa (Vera → página pública).
  faqEntries: defineTable({
    businessId: v.id("businesses"),
    question: v.string(),
    answer: v.string(),
    source: v.literal("vera"),
    status: v.union(v.literal("rascunho"), v.literal("publicada")),
    postId: v.optional(v.id("posts")),
    updatedAt: v.number(),
  }).index("by_business", ["businessId", "updatedAt"]),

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
    // Vigia: acha as execuções presas sem varrer o histórico de cada negócio.
    .index("by_status", ["status", "startedAt"]),

  // Base de conhecimento do dono: fatos, ofertas vigentes e limites que todos os agentes respeitam.
  knowledge: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia")),
    text: v.string(),
    // W11: oferta pública (página e posts) x regra de atendimento (só a Lia usa). Sem o campo, lib/serviceRule decide pelo texto.
    audience: v.optional(v.union(v.literal("publico"), v.literal("atendimento"))),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // F3 (QA O-01): oferta/fato que o dono tirou ou trocou no perfil. Sai da base (posts, página, trava, Nina
  // não leem mais) e fica aqui como histórico.
  knowledgeArchive: defineTable({
    businessId: v.id("businesses"),
    kind: v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia")),
    text: v.string(),
    audience: v.optional(v.union(v.literal("publico"), v.literal("atendimento"))),
    createdAt: v.number(),
    endedAt: v.number(),
    reason: v.string(),
  }).index("by_business", ["businessId", "endedAt"]),

  // F1: cache do juiz da trava anti-promessa por (texto, versão do perfil) — não chama o modelo a cada publish.
  promiseChecks: defineTable({
    businessId: v.id("businesses"),
    key: v.string(),
    findings: v.array(
      v.object({
        label: v.string(),
        sentence: v.string(),
        hard: v.boolean(),
        verdict: v.union(v.literal("inventada"), v.literal("verdadeira"), v.literal("duvidosa")),
        why: v.string(),
        source: v.union(v.literal("cadastro"), v.literal("canal"), v.literal("regra"), v.literal("juiz")),
      }),
    ),
    createdAt: v.number(),
  }).index("by_business_key", ["businessId", "key"]),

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
    // O2: onboarding conversado antes de o negócio existir (teto diário por pessoa).
    userId: v.optional(v.id("users")),
    // QA-S S-07: imagens com IA geradas no dia (o teto conta gerações, não as mídias que sobraram).
    aiImages: v.optional(v.number()),
    // Mensagens do dono ao assistente no dia (limite por mês do plano, lib/limites).
    mensagens: v.optional(v.number()),
    // Teto do dia somando todos os negócios (lib/protect): linhas sem negócio nem pessoa, uma por fatia.
    shard: v.optional(v.number()),
  })
    .index("by_day", ["day"])
    .index("by_day_shard", ["day", "shard"])
    .index("by_business_day", ["businessId", "day"])
    .index("by_user_day", ["userId", "day"]),

  // Códigos de acesso (convex/acesso.ts). Só o SHA-256 do código fica no banco; `final` ajuda a reconhecer qual é.
  accessCodes: defineTable({
    hash: v.string(),
    final: v.string(),
    plano: planoValidator,
    dias: v.number(),
    maxUsos: v.number(),
    usos: v.number(),
    validoAte: v.number(),
    ativo: v.boolean(),
    nota: v.optional(v.string()),
    criadoEm: v.number(),
  }).index("by_hash", ["hash"]),

  // Histórico de todo acesso dado: código resgatado (com quem resgatou), liberação manual e cortesia.
  accessGrants: defineTable({
    businessId: v.id("businesses"),
    plano: planoValidator,
    dias: v.number(),
    via: v.union(v.literal("codigo"), v.literal("manual"), v.literal("cortesia")),
    codeId: v.optional(v.id("accessCodes")),
    userId: v.optional(v.id("users")),
    nota: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_business", ["businessId", "at"])
    .index("by_code_business", ["codeId", "businessId"])
    .index("by_code_user", ["codeId", "userId"]),

  // Códigos errados por pessoa: limita tentativa de adivinhação.
  accessAttempts: defineTable({ userId: v.id("users"), at: v.number() }).index("by_user", ["userId", "at"]),

  reports: defineTable({
    businessId: v.id("businesses"),
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    status: v.union(v.literal("enviado"), v.literal("simulado"), v.literal("erro")),
    error: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_business", ["businessId", "createdAt"]),

  // Copiloto Boca: conversas do dono com o assistente (function calling sobre os dados do app).
  // Cada conversa é de um usuário dentro de um negócio (convidados da demo não leem a conversa uns dos outros).
  chatThreads: defineTable({
    businessId: v.id("businesses"),
    userId: v.optional(v.id("users")),
    title: v.string(),
    summary: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    // Canal em que a conversa NASCEU (sem campo = web). A conversa é uma só para web e WhatsApp: o canal
    // de cada resposta vem de chatMessages.channel (este campo só vale para mensagens antigas, sem canal).
    channel: v.optional(v.union(v.literal("whatsapp"), v.literal("telegram"))),
    // Janela de memória (lib/autonomy.threadExpired): última pergunta do usuário e quantas trocas houve.
    lastUserAt: v.optional(v.number()),
    userTurns: v.optional(v.number()),
    // Conversa anterior (o resumo dela foi herdado quando esta abriu).
    previousThreadId: v.optional(v.id("chatThreads")),
    // Demo com vários Telegrams (telegramLinks): a conversa é DESTA conta do Telegram (cada pessoa tem a
    // sua, todas no mesmo negócio). Sem campo = a conversa única do usuário (web, WhatsApp, Telegram).
    tgUserId: v.optional(v.string()),
    // P1: o dono tocou em "Agendar" e o bot perguntou "Quando?": a próxima mensagem desta conversa é lida
    // como data/hora (lib/schedule.parseWhenPtBr) até `expiresAt`. `messageId`: o cartão da escolha.
    scheduleFlow: v.optional(v.object({ postId: v.id("posts"), messageId: v.id("chatMessages"), expiresAt: v.number() })),
    // O dono tocou em "Quero mudar": a próxima mensagem é, em princípio, a mudança deste post.
    editFlow: v.optional(v.object({ postId: v.id("posts"), expiresAt: v.number() })),
    // O mesmo, para um story avulso.
    storyFlow: v.optional(v.object({ storyId: v.id("stories"), expiresAt: v.number() })),
    // Demo: todo visitante entra com a MESMA conta (lib/demo-login). A conversa web fica presa à sessão de
    // login (authSessions) de quem a abriu, para um visitante não ver nem escrever na conversa de outro.
    webSessionId: v.optional(v.id("authSessions")),
  })
    .index("by_business", ["businessId", "updatedAt"])
    .index("by_business_user", ["businessId", "userId", "updatedAt"])
    .index("by_business_user_tg", ["businessId", "userId", "tgUserId", "updatedAt"])
    .index("by_business_user_session", ["businessId", "userId", "webSessionId", "updatedAt"]),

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
    // Várias ações num turno ("Vou fazer 3 coisas…"): um cartão/botão confirma o lote. Com uma só ação,
    // pendingAction (acima) é igual ao primeiro item; com duas ou mais, pendingAction é o primeiro e o lote
    // inteiro está aqui (cada item com o próprio resultado).
    pendingActions: v.optional(
      v.array(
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
    ),
    // Ação irreversível (publicar agora, convidar, autonomia automática): o 1º clique repete o resumo e
    // arma; só o 2º clique (até 10 min depois) executa.
    armedAt: v.optional(v.number()),
    // Canal desta mensagem (sem campo = canal da conversa). A resposta vai para o canal da pergunta.
    channel: v.optional(v.union(v.literal("web"), v.literal("whatsapp"), v.literal("telegram"))),
    // Quem originou o turno: a confirmação só vale do mesmo usuário (e, no WhatsApp, do mesmo telefone;
    // no Telegram, da mesma conta).
    origin: v.optional(v.object({ userId: v.id("users"), phone: v.optional(v.string()), telegramUserId: v.optional(v.string()) })),
    // Ações que a autonomia executou sozinha neste turno (para o resumo e para a tela).
    autoDone: v.optional(v.array(v.object({ tool: v.string(), label: v.string(), result: v.string() }))),
    // Perguntas de continuação clicáveis (determinísticas, a partir das ferramentas usadas).
    suggestions: v.optional(v.array(v.string())),
    // S1: o dono pediu um formato e os dados dele apontam outro: a resposta sugeriu (botões "Fazer X" /
    // "Manter Y"). `args` = pedido original de criar_rascunho_post (JSON); a escolha segue direto ao cartão.
    formatChoice: v.optional(v.object({ pedido: v.string(), recomendado: v.string(), args: v.string(), aberto: v.optional(v.boolean()) })),
    // QA-T5: aviso sobre um post ("<postId>:<tipo>"): cada pessoa recebe o mesmo aviso no máximo uma vez.
    noticeKey: v.optional(v.string()),
    // QA-T6: a resposta editou este post: os botões Aprovar / Ver prévia / Mudar mais vão junto.
    editedPostId: v.optional(v.id("posts")),
    // posts.editedAt desta resposta: "pode" escrito só aprova se o post não mudou depois dela.
    editedPostAt: v.optional(v.number()),
    // Prévia de um story avulso (e a versão mostrada): a tela e o canal põem a arte e os botões junto.
    story: v.optional(v.object({ id: v.id("stories"), versao: v.number() })),
    createdAt: v.number(),
  }).index("by_thread", ["threadId", "createdAt"]),

  // Story pedido pelo dono, sem post junto (convex/storiesAvulsos.ts). Tabela própria: posts continua sendo só posts,
  // então métricas, rodízio, cadência, limites e agenda de posts não enxergam nada daqui.
  stories: defineTable({
    businessId: v.id("businesses"),
    // Quem pediu; e, quando é visitante da demo, o dono privado da linha (igual a posts.createdByUserId).
    askedBy: v.id("users"),
    createdByUserId: v.optional(v.id("users")),
    etapa: v.union(
      v.literal("montando"),
      v.literal("aprovacao"),
      v.literal("aprovado"),
      // Sem Instagram conectado: a arte fica com o dono, que posta.
      v.literal("entregue"),
      v.literal("cancelado"),
      v.literal("falhou"),
    ),
    // Nas palavras de quem pediu. Pedido de mudança entra em `mudanca` só até a arte nova ficar pronta.
    pedido: v.string(),
    mudanca: v.optional(v.string()),
    titulo: v.string(),
    frase: v.optional(v.string()),
    apoio: v.optional(v.string()),
    // O dono escreveu a frase (não é trocada pela IA) ou pediu a foto sem nada escrito.
    fraseDoDono: v.optional(v.boolean()),
    semTexto: v.optional(v.boolean()),
    mediaId: v.optional(v.id("media")),
    mediaEscolhida: v.optional(v.boolean()),
    // Fotos já mostradas neste pedido: "outra foto" não repete.
    mediaVistas: v.optional(v.array(v.id("media"))),
    // Story de um post que já saiu.
    postId: v.optional(v.id("posts")),
    video: v.optional(v.object({ segundos: v.optional(v.number()) })),
    arte: v.optional(v.object({ composicao: v.string(), semente: v.number() })),
    image: v.optional(v.id("_storage")),
    // Sobe a cada mudança: o botão de uma prévia antiga não aprova a arte nova.
    versao: v.number(),
    // O que a arte que está pronta mostra, enquanto uma mudança é montada: se ela falhar, volta a valer.
    antes: v.optional(
      v.object({
        frase: v.optional(v.string()),
        apoio: v.optional(v.string()),
        semTexto: v.optional(v.boolean()),
        fraseDoDono: v.optional(v.boolean()),
        mediaId: v.optional(v.id("media")),
        mediaEscolhida: v.optional(v.boolean()),
        postId: v.optional(v.id("posts")),
        arte: v.optional(v.object({ composicao: v.string(), semente: v.number() })),
      }),
    ),
    // Hora que o dono pediu (0 = assim que aprovar); sem ela, vale a sugestão mostrada na prévia.
    quando: v.optional(v.number()),
    proposta: v.optional(v.object({ quando: v.union(v.literal("agora"), v.literal("depois"), v.literal("nao")), at: v.optional(v.number()), motivo: v.string() })),
    // Recado da montagem para a prévia ("deixei de fora…").
    nota: v.optional(v.string()),
    erro: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    story: v.optional(storyValidator),
    // Conversa de onde veio o pedido: prévia e avisos voltam para ela.
    threadId: v.optional(v.id("chatThreads")),
    channel: v.optional(v.union(v.literal("web"), v.literal("whatsapp"), v.literal("telegram"))),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_business_approved", ["businessId", "approvedAt"]),

  // Trabalho assíncrono disparado por uma confirmação no copiloto (Nina, agente, coleta, Vera): liga o
  // pedido à conversa para o resultado (ou a falha) voltar como mensagem do assistente, e responde
  // "e aí, ficou pronto?" pelo estado real (ferramenta pedidos_recentes).
  copilotJobs: defineTable({
    businessId: v.id("businesses"),
    userId: v.id("users"),
    threadId: v.id("chatThreads"),
    // Ferramenta confirmada e os argumentos já validados (JSON).
    tool: v.string(),
    args: v.string(),
    // Para o dono: "roteiro da Nina: “noite de tecnologia”", "Lia (escuta)".
    label: v.string(),
    status: v.union(v.literal("rodando"), v.literal("ok"), v.literal("erro")),
    // Resultado em linguagem de dono (o mesmo texto da mensagem de retorno).
    result: v.optional(v.string()),
    postId: v.optional(v.id("posts")),
    createdAt: v.number(),
    finishedAt: v.optional(v.number()),
    // Retentativa (lib/autonomy.retryDelayMs): tentativas feitas, quando a atual começou/começa e o último erro.
    attempts: v.optional(v.number()),
    nextRunAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    // Canal para onde vai o aviso de "terminou" (sem campo = canal da conversa) e o telefone que pediu.
    channel: v.optional(v.union(v.literal("web"), v.literal("whatsapp"), v.literal("telegram"))),
    originPhone: v.optional(v.string()),
    originTelegramUserId: v.optional(v.string()),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_thread", ["threadId", "createdAt"]),

  // Copiloto no WhatsApp (convex/whatsapp): cada mensagem recebida (idempotência pelo wamid e rate limit
  // por telefone). Não guarda o conteúdo da mensagem, só o mínimo para o processamento agendado.
  whatsappInbound: defineTable({
    wamid: v.string(),
    phone: v.string(), // wa_id exatamente como o WhatsApp mandou (a resposta vai para ele)
    type: v.string(),
    // Só o necessário para processar (texto/legenda/id da mídia/id do botão); apagado depois.
    payload: v.optional(v.string()),
    // na_fila: chegou enquanto o copiloto ainda respondia a anterior; o payload guarda só o texto até a vez dela.
    status: v.union(v.literal("recebida"), v.literal("processada"), v.literal("limitada"), v.literal("erro"), v.literal("na_fila"), v.literal("aguardando")),
    at: v.number(),
    ...donoDaMensagem,
  })
    .index("by_wamid", ["wamid"])
    .index("by_phone", ["phone", "at"]),

  // Sessão por telefone: qual negócio/usuário/conversa está ativo e quando o usuário escreveu por último
  // (janela de 24h da Meta para mensagens livres).
  // Link de prévia que o WhatsApp manda: abre o Reel no celular (sem login) e deixa gerar o MP4 lá.
  // O token é o segredo (aleatório, 48 h); só dá acesso a UM post e a enviar o vídeo dele.
  previewLinks: defineTable({
    token: v.string(),
    businessId: v.id("businesses"),
    postId: v.id("posts"),
    userId: v.id("users"),
    // Demo: o Telegram que recebeu o link (o vídeo gerado no celular volta só para ele).
    telegramUserId: v.optional(v.string()),
    expiresAt: v.number(),
    uploads: v.number(),
    createdAt: v.number(),
  })
    .index("by_token", ["token"])
    .index("by_post_user", ["postId", "userId"]),

  whatsappSessions: defineTable({
    phone: v.string(),
    userId: v.optional(v.id("users")),
    businessId: v.optional(v.id("businesses")),
    threadId: v.optional(v.id("chatThreads")),
    lastInboundAt: v.number(),
    // Mensagem que chegou antes da escolha do negócio (reprocessada depois da escolha).
    pendingInboundId: v.optional(v.id("whatsappInbound")),
    ...assuntoDaConversa,
    // Avisos que não se repetem a cada mensagem (número não cadastrado, limite de mensagens).
    unknownNoticeAt: v.optional(v.number()),
    limitNoticeAt: v.optional(v.number()),
  })
    .index("by_phone", ["phone"])
    .index("by_thread", ["threadId"]),

  // Registro dos envios (sem o token; texto só como prévia curta). "fora_da_janela" = não enviado (24h).
  whatsappOutbound: defineTable({
    phone: v.string(),
    kind: v.string(),
    status: v.union(v.literal("enviada"), v.literal("fora_da_janela"), v.literal("erro"), v.literal("desligado")),
    preview: v.string(),
    wamid: v.optional(v.string()),
    error: v.optional(v.string()),
    // Último aviso da Meta: sent, delivered, read ou failed (com o motivo em `error`).
    delivery: v.optional(v.string()),
    at: v.number(),
    // Quem cuida de mais de um negócio: de qual é esta mensagem (responder em cima dela vale para ele).
    businessId: v.optional(v.id("businesses")),
  })
    .index("by_phone", ["phone", "at"])
    .index("by_wamid", ["wamid"]),

  // Copiloto no Telegram (convex/telegram + convex/messaging): espelho das tabelas do WhatsApp.
  // Cada update recebido (idempotência pelo update_id, rate limit por conta). Conteúdo apagado depois.
  telegramInbound: defineTable({
    updateId: v.string(),
    tgUserId: v.string(), // from.id (chat privado: é também o chat_id da resposta)
    kind: v.string(),
    payload: v.optional(v.string()),
    status: v.union(v.literal("recebida"), v.literal("processada"), v.literal("limitada"), v.literal("erro"), v.literal("na_fila"), v.literal("aguardando")),
    at: v.number(),
    ...donoDaMensagem,
  })
    .index("by_update", ["updateId"])
    .index("by_user", ["tgUserId", "at"]),

  // Sessão por conta do Telegram: negócio/usuário/conversa ativos (sem janela de 24h no Telegram).
  telegramSessions: defineTable({
    tgUserId: v.string(),
    userId: v.optional(v.id("users")),
    businessId: v.optional(v.id("businesses")),
    threadId: v.optional(v.id("chatThreads")),
    lastInboundAt: v.number(),
    pendingInboundId: v.optional(v.id("telegramInbound")),
    ...assuntoDaConversa,
    unknownNoticeAt: v.optional(v.number()),
    limitNoticeAt: v.optional(v.number()),
    // /start com código errado: tentativas na janela (trava força bruta).
    linkAttempts: v.optional(v.number()),
    linkAttemptsAt: v.optional(v.number()),
    // A pessoa bloqueou o bot (403 no envio ou my_chat_member "kicked"): avisos param de ir para esta
    // conta até ela escrever de novo ou desbloquear.
    blockedAt: v.optional(v.number()),
  })
    .index("by_user", ["tgUserId"])
    .index("by_thread", ["threadId"]),

  telegramOutbound: defineTable({
    tgUserId: v.string(),
    kind: v.string(),
    status: v.union(v.literal("enviada"), v.literal("erro"), v.literal("desligado")),
    preview: v.string(),
    messageId: v.optional(v.string()),
    error: v.optional(v.string()),
    at: v.number(),
    // QA-T4: cartão com botões: o id dos botões (chatMessage ou post) e quando os botões foram tirados.
    cardRef: v.optional(v.string()),
    retiredAt: v.optional(v.number()),
    // T9: botões de link (⬇️ Baixar) que ficam quando o cartão é aposentado (JSON das linhas).
    keepLinks: v.optional(v.string()),
    // Igual ao do WhatsApp: de qual negócio é a mensagem, para quem cuida de mais de um.
    businessId: v.optional(v.id("businesses")),
  })
    .index("by_user", ["tgUserId", "at"])
    .index("by_user_message", ["tgUserId", "messageId"])
    .index("by_card", ["cardRef"]),

  // Demo (business.isDemo): a conta é compartilhada, então a membership aceita VÁRIOS Telegrams (até 10;
  // o mais antigo sai). Fora da demo não se usa: vale memberships.telegramUserId (convex/lib/telegramLinks).
  telegramLinks: defineTable({
    membershipId: v.id("memberships"),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    telegramUserId: v.string(),
    linkedAt: v.number(),
  })
    .index("by_telegram_user", ["telegramUserId"])
    .index("by_membership", ["membershipId", "linkedAt"]),

  // Código de vínculo do botão "Conectar Telegram" (Ajustes): uso único, 15 min, ligado à membership e ao
  // usuário. Só o SHA-256 do código fica no banco.
  telegramLinkCodes: defineTable({
    codeHash: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    membershipId: v.id("memberships"),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_hash", ["codeHash"])
    .index("by_membership", ["membershipId", "createdAt"]),

  // Chaves de API por negócio, cifradas com AES-GCM (INTEGRATIONS_KEY). Nunca voltam ao cliente.
  integrations: defineTable({
    businessId: v.id("businesses"),
    provider: v.union(
      v.literal("google_places"),
      v.literal("apify"),
      v.literal("instagram"),
      v.literal("firecrawl"),
      v.literal("ifood"),
      // Facebook Login (Página + @): só para as músicas do Instagram (Audio API) no Reel.
      v.literal("instagram_fb"),
      // Login do dono no Google: lê e responde as avaliações do perfil dele (convex/googleAvaliacoes).
      v.literal("google_business"),
    ),
    googleConta: v.optional(googleContaValidator),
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
        igUsername: v.optional(v.string()),
        reclameAquiSlug: v.optional(v.string()),
        ifoodUrl: v.optional(v.string()),
      }),
    ),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId"])
    .index("by_business_provider", ["businessId", "provider"]),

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
    .index("by_status", ["status", "startedAt"])
    // Funil de ativação (convex/funnel): primeira coleta com status "ok" do negócio.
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
    error: v.optional(v.string()),
    // "site": só o site medido pelo PageSpeed (sem perfil no Google, ex.: a demo fictícia mede a página pública).
    scope: v.optional(v.literal("site")),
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
    // Visualizações em 28 dias (`views`, substituto de impressions, descontinuado em abr/2025).
    views: v.optional(v.number()),
    // false quando a API não liberou os insights da conta (permissão instagram_manage_insights): números acima ficam 0 e a tela mostra "—".
    accountInsightsOk: v.boolean(),
    mediaAnalyzed: v.number(),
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
    // Post a post, com características (lib/conteudo). Só a leitura mais nova guarda; a anterior perde ao entrar outra.
    conteudo: v.optional(
      v.object({
        assuntos: v.array(v.string()),
        posts: v.array(
          v.object({
            id: v.string(),
            at: v.number(),
            format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
            reacoes: v.number(),
            alcance: v.optional(v.number()),
            texto: v.string(),
            assuntos: v.array(v.string()),
            preco: v.boolean(),
            pergunta: v.boolean(),
            tamanho: v.number(),
            gente: v.optional(v.boolean()),
            ravi: v.optional(v.boolean()),
          }),
        ),
      }),
    ),
  }).index("by_business", ["businessId", "at"]),

  // Agente B: links rastreados, alertas e lotes de aprovação (convex/tables/growth.ts).
  ...growthTables,

  // Ravi Close: catálogo vivo, checkout Solana e conversa do comprador (convex/tables/commerce.ts).
  ...commerceTables,

  // Agente A: ordens de serviço operacionais (convex/tables/ops.ts).
  ...opsTables,

  // OAuth externo: states efêmeros e metadados não secretos de tokens (convex/tables/oauth.ts).
  ...oauthTables,

  // Diário do dia (convex/diary): o que o dono contou hoje (voz ou texto) alimenta Nina, Maya e o copiloto.
  // Nunca guarda áudio: o arquivo é apagado logo depois da transcrição. Convidado da demo: só ele vê as dele.
  // Preferências do dono no copiloto (por negócio + usuário), sempre no prompt do sistema: autonomia por
  // tipo (o que o Boca faz sozinho), avisos (resumo diário ou tudo, e a hora) e preferências curtas aprendidas.
  ownerPrefs: defineTable({
    businessId: v.id("businesses"),
    userId: v.id("users"),
    autonomy: v.optional(
      v.object({
        post: v.optional(v.union(v.literal("automatico"), v.literal("so_com_ok"))),
        reel: v.optional(v.union(v.literal("automatico"), v.literal("so_com_ok"))),
        carrossel: v.optional(v.union(v.literal("automatico"), v.literal("so_com_ok"))),
        resposta_positiva: v.optional(v.union(v.literal("automatico"), v.literal("so_com_ok"))),
        resposta_negativa: v.optional(v.union(v.literal("automatico"), v.literal("so_com_ok"))),
      }),
    ),
    notices: v.optional(v.object({ mode: v.union(v.literal("resumo_diario"), v.literal("tudo")), hour: v.number() })),
    // `topic`/`origin`: fato da marca contado na conversa (lib/brandLearning): assunto e de onde veio.
    learned: v.optional(
      v.array(
        v.object({
          text: v.string(),
          at: v.number(),
          topic: v.optional(v.string()),
          origin: v.optional(v.union(v.literal("pergunta"), v.literal("pedido"), v.literal("repetido"))),
        }),
      ),
    ),
    // Perguntas que o Ravi já fez sobre a marca, se a pessoa pediu para parar, e os consertos de post (para ver o que se repete).
    brandAsk: v.optional(
      v.object({
        asks: v.array(v.object({ topic: v.string(), text: v.string(), at: v.number() })),
        answeredAt: v.optional(v.number()),
        off: v.optional(v.boolean()),
        fixes: v.optional(v.array(v.object({ key: v.string(), postId: v.string(), at: v.number() }))),
      }),
    ),
    // Controle dos avisos: dia (Brasília) do último resumo e corte do último "pedido de OK" enviado.
    lastDigestDay: v.optional(v.string()),
    okNoticeAt: v.optional(v.number()),
    // Quando a autonomia de respostas foi ligada: só avaliações que chegarem depois são aprovadas sozinhas.
    autonomySince: v.optional(v.number()),
    // Canal dos avisos, do resumo diário e das prévias (sem campo = o último canal usado; com um só, esse).
    noticeChannel: v.optional(v.union(v.literal("whatsapp"), v.literal("telegram"))),
    updatedAt: v.number(),
  })
    .index("by_business_user", ["businessId", "userId"])
    .index("by_business", ["businessId"]),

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

  // Personagem/influencer digital da marca (frente D). `config` segue CharacterConfig
  // (convex/lib/contracts/character.ts), sempre normalizado por convex/lib/characterCatalog. Um ativo por negócio.
  characters: defineTable({
    businessId: v.id("businesses"),
    config: v.any(),
    active: v.boolean(),
    createdBy: v.optional(v.id("users")),
    updatedAt: v.number(),
  })
    .index("by_business", ["businessId", "updatedAt"])
    .index("by_business_active", ["businessId", "active"]),
  // (V1) Cache da voz (convex/tts): mesma fala + mesma voz = mesmo WAV, sem cobrar o orçamento de novo.
  // `key` = SHA-256 de voz|estilo|texto. Os WAVs nunca são apagados (as falas dos posts apontam para eles).
  ttsCache: defineTable({
    businessId: v.id("businesses"),
    key: v.string(),
    storageId: v.id("_storage"),
    ms: v.number(),
    mouthCues: v.optional(mouthCuesValidator),
    createdAt: v.number(),
  }).index("by_business_key", ["businessId", "key"]),
});
