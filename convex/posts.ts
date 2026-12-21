import { corta } from "./lib/text";
import { defaultTheme } from "./lib/brandKit";
// Ciclo de vida do post: rascunho → aprovação humana → agendado → publicado.
import { temAcesso } from "./lib/acesso";
import { semPostNoMes } from "./lib/limites";
import { arteDoPost } from "./lib/arteDoPost";
import type { Estilo } from "./lib/direcao";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { hasInstagram, instagramCreds, instagramFbCreds, type Rows } from "./ingest/credentials";
import { activeTrack, AUDIO_DROPPED_NOTE, audioConfiguration, isAudioRefusal, isCreateRejection, publishVia, reelHasVoice } from "./lib/music";
import { fetchJson } from "./ingest/http";
import {
  captionWithTags,
  carouselChildPayload,
  decidePublishRecovery,
  publishContentKey,
  carouselPayload,
  graphBase,
  imagePayload,
  MEDIA_METRICS,
  parseMediaInsights,
  parsePublishingLimit,
  preferredHours,
  publishPlan,
  publishTextOf,
  reelPayload,
  basicCounts,
  feedImagesMissing,
  instagramErrorText,
  type PublishPlan,
  type RawMedia,
} from "./lib/instagram";
import { igStatus, simulatedReason, summarizeLearnings } from "./lib/metricsSource";
import { isFoodNiche } from "./lib/niche";
import { bestSlot, formatWhenBr, keepsSlot, MAX_AHEAD_MS, MIN_LEAD_MS, slotReason, unscheduleError } from "./lib/schedule";
import { fitsOpeningHours, openingHoursFromFacts, type OpeningHours } from "./lib/openingHours";
import { duplicateTitleOf, nextPacedTime, PACE_GAP_MS, paceProblem, paceWarning, takenTimes } from "./lib/publishPace";
import { renderEndpoint, renderInFlight, startAttempt } from "./lib/render";

/** Render do servidor (Vercel) configurado? (mesmas variáveis do convex/render.ts) */
export const serverRenderConfigured = () =>
  Boolean(
    renderEndpoint({ RENDER_API_URL: process.env.RENDER_API_URL, APP_URL: process.env.APP_URL, SITE_URL: process.env.SITE_URL, RENDER_SECRET: process.env.RENDER_SECRET }),
  );
import { hasOwnHourData, postingPlan, suggestSlots } from "./lib/postingTimes";
import { CLICKS_WINDOW_DAYS, clicksSince, linksByPost } from "./links";
import { simulateMetrics, type Metrics, type PostFeatures } from "./lib/learning";
import { docMutation, docQuery, guestOwnerFromAuth, tenantQuery, viewerOf, visibleToViewer, type Tenant } from "./lib/tenancy";
import { aspectValidator, LIMITS, normalizeSlides, parseHashtags, slideValidator, validateSlides, type Slide } from "./lib/slides";
import { lookIdValidator, postLookValidator } from "./lib/lookTypes";
import { LOOKS, restyleSlides, slidesLook, type LookId } from "./lib/looks";
import { markMediaUsed, publicMediaUrl } from "./media";
import { storyContext } from "./stories";
import { hasGemini } from "./lib/gemini";
import { temPalavrao, TEXTO_OFENSIVO, textoOfensivo } from "./lib/ofensa";
import { judgeWithGemini } from "./lib/promiseJudge";
import { can } from "./lib/permissions";
import { isFreshUpload } from "./lib/uploads";
import {
  blockReason,
  cacheKey,
  deterministicCheck,
  doubtNotes,
  guardProfileOf,
  itemDoubts,
  hashKey,
  isPromiseBlockReason,
  needsJudge,
  offerTextOf,
  profileVersion,
  publishBlockValidator,
  strictFindings,
  summarize,
  textKey,
  type GuardProfile,
  type PromiseCheck,
  type PromiseFinding,
} from "./lib/promiseGuard";
import { openingHoursNote } from "./lib/copilot";
import { freezeBrandOnApprove } from "./lib/freezeBrand";
import { dishesWithoutMedia } from "./lib/guards";
import { recheckRationale, setWarning } from "./lib/postWarnings";
import { nextWeekdayStart, weekdayMismatch, weekdayWarning } from "./lib/weekdayText";
import { unknownItemsWarning } from "./lib/menuGuard";

const takeValidator = v.object({ mediaId: v.id("media"), start: v.number(), end: v.number(), overlay: v.string() });

export const insert = internalMutation({
  args: {
    businessId: v.id("businesses"),
    origin: v.union(v.literal("tendencia"), v.literal("insight"), v.literal("manual")),
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    title: v.string(),
    format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
    hook: v.string(),
    takes: v.array(takeValidator),
    caption: v.string(),
    hashtags: v.array(v.string()),
    cta: v.object({ channel: v.string(), text: v.string() }),
    audio: v.object({ kind: v.union(v.literal("em_alta"), v.literal("original"), v.literal("royalty_free")), name: v.string() }),
    scheduledFor: v.number(),
    deadline: v.optional(v.number()),
    rationale: v.string(),
    principles: v.optional(v.array(v.string())),
    formatPlan: v.optional(
      v.object({
        objective: v.union(v.literal("alcance"), v.literal("engajamento"), v.literal("venda")),
        reason: v.string(),
        suggestions: v.array(v.string()),
        trialReel: v.boolean(),
      }),
    ),
    // Biblioteca por visitante: quem pediu o post (convidado da demo). Sem ele, vale a identidade da chamada.
    createdByUserId: v.optional(v.id("users")),
    // E2: estilo visual escolhido pela Nina (com o motivo).
    look: v.optional(postLookValidator),
    destaques: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { destaques, ...args }) => {
    // A tendência pode ter sido apagada/recalculada pelo Radar entre o clique e a gravação.
    // Ids de outro negócio são descartados (guarda de tenant também nas mutations internas).
    const trend = args.trendId ? await ctx.db.get(args.trendId) : null;
    if (trend && trend.businessId === args.businessId) await ctx.db.patch(trend._id, { status: "usada" });
    else args.trendId = undefined;
    const insight = args.insightId ? await ctx.db.get(args.insightId) : null;
    if (!insight || insight.businessId !== args.businessId) args.insightId = undefined;
    // Biblioteca por visitante: o post é de quem pediu; sem isso (scheduler), do convidado dono das fotos
    // usadas. Foto privada de OUTRO convidado nunca entra (nem num post compartilhado).
    const media = new Map<string, Doc<"media"> | null>();
    for (const t of args.takes) if (!media.has(t.mediaId)) media.set(t.mediaId, await ctx.db.get(t.mediaId));
    const owners = [...new Set([...media.values()].map((m) => m?.uploaderUserId).filter((u): u is Id<"users"> => Boolean(u)))];
    const createdByUserId =
      args.createdByUserId ?? (await guestOwnerFromAuth(ctx, args.businessId)) ?? (owners.length === 1 ? owners[0] : undefined);
    const takes = args.takes.filter((t) => {
      const m = media.get(t.mediaId);
      return m && m.businessId === args.businessId && visibleToViewer(m.uploaderUserId, createdByUserId);
    });
    if (!takes.length) throw new ConvexError("Nenhuma foto da biblioteca disponível para este post.");
    const look = args.look?.id === "autoral" ? { ...args.look, ...(await arteDaCasa(ctx, { ...args, takes }, `${args.title}:${args.scheduledFor}`, undefined, destaques)) } : args.look;
    return ctx.db.insert("posts", {
      ...args,
      look,
      takes,
      createdByUserId,
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: Date.now(),
    });
  },
});

/**
 * Posts visíveis para `viewer` (biblioteca por visitante: o post de um convidado só aparece para ele).
 * Sem `viewer`, usa a identidade da chamada (sem identidade → só os compartilhados).
 */
export async function listData(ctx: QueryCtx, businessId: Id<"businesses">, viewer?: Id<"users"> | null) {
  const who = viewer === undefined ? await viewerOf(ctx) : viewer;
  const posts = (
    await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .collect()
  ).filter((p) => !p.apagadoEm && visibleToViewer(p.createdByUserId, who));
  const mediaIds = [...new Set(posts.flatMap((p) => p.takes.map((t) => t.mediaId)))];
  const media = new Map<string, { url: string | null; kind: Doc<"media">["kind"] }>();
  for (const id of mediaIds) {
    const m = await ctx.db.get(id);
    // Segunda camada: foto privada de outro convidado nunca devolve URL.
    if (m && visibleToViewer(m.uploaderUserId, who))
      media.set(id, { kind: m.kind, url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.publicPath ?? null) });
  }
  // Cliques REAIS do link rastreado (/r/<code>), sempre separados do whatsappClicks simulado de `metrics`.
  const real = await linksByPost(ctx, businessId);
  return posts.map((p) => ({
    ...p,
    takes: p.takes.map((t) => ({ ...t, url: media.get(t.mediaId)?.url ?? null, kind: media.get(t.mediaId)?.kind ?? "image" })),
    realWhatsappClicks: real.get(p._id)?.clicks ?? null,
    trackedLink: real.get(p._id)?.link ?? null,
  }));
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId, ctx.tenant.userId),
});

const postMutation = docMutation("posts", "postId");
const postQuery = docQuery("posts", "postId");

/** Post de outro visitante é "não encontrado" (mesmo erro de id cruzado: não vaza a existência). */
function assertPostVisible(ctx: { doc: Doc<"posts">; tenant: Tenant }): void {
  if (!visibleToViewer(ctx.doc.createdByUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
}

export const updateDraft = postMutation({
  perm: "conteudo_criar",
  args: { caption: v.optional(v.string()), hook: v.optional(v.string()), scheduledFor: v.optional(v.number()) },
  handler: async (ctx, { postId, ...patch }) => {
    assertPostVisible(ctx);
    const post = ctx.doc;
    if (post.status !== "aprovacao") throw new ConvexError("Só dá para editar posts aguardando aprovação.");
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    // Texto mudou: a prévia que já foi para o Telegram ou WhatsApp ficou velha (lib/shownKey).
    const edited = (clean.caption ?? post.caption) !== post.caption || (clean.hook ?? post.hook) !== post.hook;
    await ctx.db.patch(postId, { ...clean, ...(edited ? { editedAt: Date.now() } : {}) });
  },
});

/** Editor do Estúdio: grava slides (foto real + textos), proporção e, opcionalmente, legenda/hashtags. */
export const saveSlides = postMutation({
  perm: "conteudo_criar",
  args: {
    slides: v.array(slideValidator),
    aspect: aspectValidator,
    caption: v.optional(v.string()),
    hashtags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { postId, slides, aspect, caption, hashtags }) => {
    assertPostVisible(ctx);
    const post = ctx.doc;
    if (post.status !== "rascunho" && post.status !== "aprovacao") {
      throw new ConvexError("Só dá para editar posts em rascunho ou aguardando aprovação.");
    }
    const clean = normalizeSlides(slides);
    const error = validateSlides(clean);
    if (error) throw new ConvexError(error);
    if (caption !== undefined && caption.length > LIMITS.caption) {
      throw new ConvexError(`Legenda com mais de ${LIMITS.caption} caracteres.`);
    }
    // Regra da casa: só mídia REAL da biblioteca deste negócio. O caminho público vem do banco, nunca do cliente.
    const loadOwnMedia = async (mediaId: Id<"media">) => {
      const media = await ctx.db.get(mediaId);
      if (!media || media.businessId !== post.businessId || !visibleToViewer(media.uploaderUserId, ctx.tenant.userId))
        throw new ConvexError("Foto fora da biblioteca deste negócio.");
      // Foto privada do convidado só entra em post dele (num post compartilhado, todos veriam).
      if (media.uploaderUserId && media.uploaderUserId !== post.createdByUserId)
        throw new ConvexError("As fotos que você subiu na demo só entram nos posts criados por você.");
      return media;
    };
    const resolved = [];
    for (const raw of clean) {
      const slide = { ...raw };
      delete slide.publicPath;
      // Foto sobreposta (camada "imagem") segue a mesma regra do fundo: só foto real deste negócio.
      for (const layer of slide.layers) {
        if (layer.kind !== "imagem") continue;
        const media = await loadOwnMedia(layer.mediaId);
        if (media.kind !== "image") throw new ConvexError("A foto sobreposta precisa ser uma foto (não vídeo).");
      }
      if (!slide.mediaId) {
        resolved.push(slide);
        continue;
      }
      const media = await loadOwnMedia(slide.mediaId);
      resolved.push(media.publicPath ? { ...slide, publicPath: media.publicPath } : slide);
    }
    // Slides mudaram: os JPEGs gerados na aprovação anterior ficam velhos e nunca podem ser publicados.
    for (const id of post.slideImages ?? []) await ctx.storage.delete(id).catch(() => undefined);
    // E2: o dono trocou o estilo no Estúdio (vale para todos os slides): registra quem escolheu.
    const chosen = slidesLook(resolved);
    const lookPatch =
      chosen !== (post.look?.id ?? "classico")
        ? { look: { id: chosen, reason: `Escolhido em Posts: ${LOOKS[chosen].label}.`, by: "dono" as const, at: Date.now(), ...(post.look?.brand && { brand: post.look.brand }) } }
        : {};
    // A frase que travou o post saiu ou mudou: o aviso antigo não vale mais (aprovar confere de novo).
    const textoNovo = textKey(publishTextOf({ ...post, slides: resolved, caption: caption ?? post.caption }));
    await ctx.db.patch(postId, {
      ...lookPatch,
      ...(isPromiseBlocked(post) && post.publishBlock?.textKey !== textoNovo && { publishBlock: undefined }),
      editedAt: Date.now(),
      slides: resolved,
      slideImages: undefined,
      aspect,
      ...(caption !== undefined && { caption }),
      ...(hashtags !== undefined && { hashtags: parseHashtags(hashtags.join(" ")) }),
    });
  },
});

/** Direção de arte de um post de carrossel ou foto, a partir do que já está gravado (nenhuma chamada de IA). */
async function arteDaCasa(
  ctx: QueryCtx,
  post: Pick<Doc<"posts">, "businessId" | "title" | "hook" | "takes"> & { _id?: Id<"posts">; look?: Doc<"posts">["look"]; formatPlan?: Doc<"posts">["formatPlan"] },
  chave: string,
  pedido?: string,
  destaques?: string[],
) {
  const business = await ctx.db.get(post.businessId);
  const midias = await Promise.all(post.takes.map((t) => ctx.db.get(t.mediaId)));
  const ultimos = await ctx.db.query("posts").withIndex("by_business", (q) => q.eq("businessId", post.businessId)).order("desc").take(12);
  const recentes = ultimos.filter((p) => p._id !== post._id && p.status !== "rejeitado").flatMap((p) => (p.look?.arte?.estilo ?? p.direcao?.estilo) as Estilo | undefined ?? []);
  const { arte, motivo } = arteDoPost({
    chave,
    nicho: business?.niche ?? "",
    objetivo: post.formatPlan?.objective,
    textos: [post.title, post.hook, ...post.takes.map((t) => t.overlay)],
    midias,
    kit: business?.brandKit,
    handle: business?.ctas.instagram,
    recentes: [...(post.look?.arte ? [post.look.arte.estilo] : []), ...recentes].slice(0, 3),
    pedido,
    destaques: destaques ?? post.look?.arte?.destaques,
  });
  return { arte, reason: motivo };
}

/**
 * E2: troca o estilo visual do post (carrossel e Reel). Slides já existentes são reestilizados (textos do
 * dono intactos); JPEGs antigos saem; Reel já gerado volta para prévia (o vídeo novo sai com o estilo novo).
 */
export async function applyLook(ctx: MutationCtx, post: Doc<"posts">, id: LookId, by: "nina" | "dono", reason: string): Promise<void> {
  if (post.status !== "rascunho" && post.status !== "aprovacao") throw new ConvexError("Só dá para mudar o estilo antes de aprovar.");
  const business = await ctx.db.get(post.businessId);
  const brand = post.look?.brand ?? business?.name;
  // Pedir "Sob medida" de novo faz outra versão, com outro estilo.
  const arte = id === "autoral" ? (await arteDaCasa(ctx, post, `${post._id}:${post.look?.arte?.semente ?? 0}`, reason)).arte : undefined;
  const accent = defaultTheme(business?.brandKit)?.colors.primary.toLowerCase();
  const slides = post.slides?.length ? restyleSlides(post.slides as Slide[], id, { brand, aspect: post.aspect, arte, ...(arte && accent ? { accent } : {}) }) : undefined;
  for (const sid of post.slideImages ?? []) await ctx.storage.delete(sid).catch(() => undefined);
  const videoStale = post.format === "reel" && post.render.status === "pronto" && (Boolean(post.direcao) || (post.look?.id ?? "classico") !== id);
  await ctx.db.patch(post._id, {
    look: { id, reason: corta(reason, 300), by, at: Date.now(), ...(brand && { brand }), ...(arte && { arte }) },
    ...(by === "dono" && { editedAt: Date.now() }),
    // Estilo antigo escolhido de propósito num Reel: a direção de arte sai, senão a troca não apareceria.
    ...(post.direcao && { direcao: undefined }),
    ...(slides && { slides: slides as NonNullable<Doc<"posts">["slides"]>, slideImages: undefined }),
    ...(videoStale && { render: { status: "preview" as const } }),
  });
}

export const setLook = postMutation({
  perm: "conteudo_criar",
  args: { look: lookIdValidator },
  handler: async (ctx, { look }) => {
    assertPostVisible(ctx);
    await applyLook(ctx, ctx.doc, look, "dono", `Escolhido em Posts: ${LOOKS[look].label}.`);
  },
});

export const approve = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    // F1: post bloqueado pela trava não volta a tentar por aqui: as saídas são as 3 do aviso.
    const verdict = ctx.doc.status === "aprovacao" ? await ensurePromiseBlock(ctx, ctx.doc) : null;
    if (verdict) throw new ConvexError(blockedApproveMessage(verdict.reason));
    await notePublishRequest(ctx, ctx.doc._id, { userId: ctx.tenant.userId }); // F1: aviso de bloqueio só para quem pediu
    // Negócio real: o clique do dono no site já é o OK dele (no horário, sai sem pedir de novo).
    return approvePost(ctx, (await ctx.db.get(ctx.doc._id))!, ctx.tenant.business.isDemo ? {} : { owner: { channel: "web" } });
  },
});

/** Motivo curto de uma janela do nicho: "melhor horário para hamburguerias: decisão do jantar*" → "decisão do jantar". */
const shortReason = (reason: string) =>
  reason
    .replace(/^[^:]*:\s*/, "")
    .replace(/\*/g, "")
    .split(":")[0]
    .trim();

/** Distância mínima entre posts agendados nas sugestões do nicho (evita dois posts colados). */
const NICHE_GAP_MS = 3 * 3600000;

/** Horário de funcionamento da casa (Fatos da casa), para nenhuma sugestão cair com a casa fechada (QA L03). */
export async function businessHours(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">): Promise<OpeningHours | null> {
  const facts = await ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  return openingHoursFromFacts(facts.filter((k) => k.kind === "fato").map((k) => k.text));
}

/**
 * Horário sugerido para publicar (P1). F2a (L16/L17): o horário do card (post.scheduledFor, que a Nina já
 * escolheu) vale enquanto estiver no futuro, com a casa aberta e sem colar em outro agendado: card e
 * "Quando publicar?" mostram o MESMO horário. Passou (ou caiu com a casa fechada): recalcula, com dados
 * próprios do Instagram (lib/postingTimes.hasOwnHourData) ou a tabela do nicho, sempre no horário da casa.
 */
export async function suggestedSlot(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">): Promise<{ at: number; reason?: string }> {
  const others = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .collect();
  // F5: nunca no mesmo horário de outro post (agendado, publicado ou sugerido) e no máximo 3 por dia.
  const taken = takenTimes(others, post._id, { queue: true });
  const committed = takenTimes(others, post._id).concat(others.filter((o) => o._id !== post._id && o.status === "agendado").map((o) => o.scheduledFor));
  const raw = await rawSuggestedSlot(ctx, post, others, taken);
  const hours = await businessHours(ctx, post.businessId);
  const at = nextPacedTime(raw.at, taken, { committed, isOpen: (t) => fitsOpeningHours(t, hours) });
  return at === raw.at ? raw : { at, reason: "próximo horário livre, com 3 h entre os posts" };
}

async function rawSuggestedSlot(
  ctx: Pick<QueryCtx, "db">,
  post: Doc<"posts">,
  others: Doc<"posts">[],
  occupied: number[],
): Promise<{ at: number; reason?: string }> {
  const snapshot = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .order("desc")
    .first();
  const preferred = preferredHours(snapshot?.byHour);
  const business = await ctx.db.get(post.businessId);
  const hours = await businessHours(ctx, post.businessId);
  const food = isFoodNiche(business?.niche);
  const now = Date.now();
  const deadline = post.deadline && post.deadline > now ? post.deadline : undefined;
  const ownData = hasOwnHourData(preferred, snapshot?.mediaAnalyzed);
  const nicheReason = (at: number) => {
    const match = suggestSlots(business?.niche, now, { count: 60, minLeadMin: 0, horizonDays: 14, hours }).find((x) => x.at === at);
    return match ? shortReason(match.reason) : undefined;
  };
  if (keepsSlot(post.scheduledFor, { now, hours, deadline, occupied, minGapMs: NICHE_GAP_MS })) {
    const reason = ownData ? slotReason(post.scheduledFor, preferred, food) : (nicheReason(post.scheduledFor) ?? slotReason(post.scheduledFor, preferred, food));
    return { at: post.scheduledFor, ...(reason ? { reason } : {}) };
  }
  if (!ownData) {
    const [slot] = suggestSlots(business?.niche, now, { count: 1, minLeadMin: 10, occupied, minGapMs: NICHE_GAP_MS, deadline, horizonDays: 14, hours });
    if (slot) return { at: slot.at, reason: shortReason(slot.reason) };
  }
  const at = bestSlot(now, deadline, occupied, preferred, food, hours);
  const reason = slotReason(at, preferred, food);
  return { at, ...(reason ? { reason } : {}) };
}

/**
 * F2a (L17/L03): pendência com horário que já passou (ou com a casa fechada) ganha o horário sugerido de
 * novo, para o card não mostrar "dom., 29/11, 11:00" depois de domingo. Roda no cron de hora em hora.
 */
export const refreshStaleSlots = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let fixed = 0;
    // Só o que ocupa a agenda, pelo índice de status: reler o histórico inteiro de cada negócio, uma vez por
    // pendência, gastava 3 MB por rodada (o plano grátis do Convex conta cada byte lido).
    const byStatus = (status: "aprovacao" | "agendado" | "publicando") =>
      ctx.db
        .query("posts")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
    const pending = await byStatus("aprovacao");
    if (!pending.length) return { fixed };
    const busy = [...pending, ...(await byStatus("agendado")), ...(await byStatus("publicando"))];
    // Horário de cada post na agenda; o que muda aqui já vale para o próximo da fila (converge).
    const times = new Map(busy.map((p) => [p._id, p.scheduledFor]));
    const hoursOf = new Map<Id<"businesses">, OpeningHours | null>();
    for (const post of pending) {
      if (!hoursOf.has(post.businessId)) hoursOf.set(post.businessId, await businessHours(ctx, post.businessId));
      // F5: dois sugeridos no mesmo horário (ou a menos de 3 h) também ganham horário novo.
      const clash = busy.some(
        (o) => o._id !== post._id && o.businessId === post.businessId && Math.abs(times.get(o._id)! - post.scheduledFor) < PACE_GAP_MS,
      );
      if (!clash && post.scheduledFor >= now + 10 * 60000 && fitsOpeningHours(post.scheduledFor, hoursOf.get(post.businessId)!)) continue;
      const at = await slotForCitedDay(ctx, post, (await suggestedSlot(ctx, post)).at);
      if (at !== post.scheduledFor) {
        await ctx.db.patch(post._id, { scheduledFor: at });
        await syncDayWarning(ctx, post._id, at);
        times.set(post._id, at);
        fixed++;
      }
    }
    return { fixed };
  },
});

/**
 * "amanhã" sem hora (P1): o horário sugerido DAQUELE dia, pelo mesmo critério do suggestedSlot (dados
 * da página ou tabela do nicho). Sem janela naquele dia: null (fica a hora padrão do parser).
 */
export async function suggestedOnDay(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">, dayTs: number): Promise<number | null> {
  const snapshot = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .order("desc")
    .first();
  const business = await ctx.db.get(post.businessId);
  const local = new Date(dayTs - 3 * 3600000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + 3 * 3600000;
  const from = Math.max(Date.now(), midnight);
  const plan = postingPlan(
    { niche: business?.niche, now: from, preferredHours: preferredHours(snapshot?.byHour), mediaAnalyzed: snapshot?.mediaAnalyzed },
    { count: 8, minLeadMin: from === midnight ? 0 : 10, horizonDays: 0, hours: await businessHours(ctx, post.businessId) },
  );
  const sameDay = plan.slots.filter((x) => x.at >= midnight && x.at < midnight + 86400000);
  return (sameDay.find((x) => x.best) ?? sameDay[0])?.at ?? null;
}

/**
 * QA2 P-07: o texto fala de um dia ("Sábado pede…") e o horário sugerido caiu em outro: tenta o horário
 * sugerido do dia citado (esta semana ou a próxima). Sem janela naquele dia, fica o horário sugerido (e o aviso).
 */
async function slotForCitedDay(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">, at: number): Promise<number> {
  const m = weekdayMismatch(publishTextOf(post), at);
  if (!m || m.cited.length !== 1) return at;
  const start = nextWeekdayStart(m.cited[0], Date.now());
  const alt = (await suggestedOnDay(ctx, post, start)) ?? (await suggestedOnDay(ctx, post, start + 7 * 86400000));
  // Pauta com prazo (chuva até as 19h): o dia citado não passa do prazo.
  return alt !== null && (!post.deadline || alt <= post.deadline) ? alt : at;
}

/** Quando o post sai se for aprovado no horário sugerido. */
export const approvalSlot = async (ctx: Pick<QueryCtx, "db">, post: Doc<"posts">) => slotForCitedDay(ctx, post, (await suggestedSlot(ctx, post)).at);

/** Aviso "cita sábado, mas o post sai numa segunda" no motivo do post, refeito a cada mudança de horário. */
async function syncDayWarning(ctx: MutationCtx, postId: Id<"posts">, at: number): Promise<string> {
  const post = await ctx.db.get(postId);
  if (!post) return "";
  const m = weekdayMismatch(publishTextOf(post), at);
  const warning = m ? weekdayWarning(m) : "";
  const rationale = setWarning(post.rationale, "dia", warning);
  if (rationale !== post.rationale) await ctx.db.patch(postId, { rationale });
  return warning;
}

/** Nota do retorno da aprovação/reagendamento quando o texto cita outro dia. */
const dayNote = (warning: string) => (warning ? `; atenção: o texto ${warning}, confira antes de sair` : "");

/** Aviso de dia trocado para o texto do post num horário (vazio quando bate). */
const weekdayText = (post: Doc<"posts">, at: number) => {
  const m = weekdayMismatch(publishTextOf(post), at);
  return m ? weekdayWarning(m) : "";
};

/** Quem escolheu o horário e para onde vai o aviso de "publicado" (P1). */
export type OwnerChoiceTarget = { threadId?: Id<"chatThreads">; channel?: "web" | "whatsapp" | "telegram" };

/** Tudo o que se lê ou se ouve no post, com a fala do personagem. */
const textoVisivel = (post: Doc<"posts">) => [publishTextOf(post), ...(post.characterScript?.lines ?? []).map((l) => l.text)].join("\n");

/**
 * Aprovação (Estúdio, chat e canais): agenda no horário sugerido, ou em `at` (o dono escolheu), ou publica
 * já (`now`). `owner`: a escolha foi do dono (vale como o OK na hora de publicar e define o aviso).
 * Quem chama já conferiu acesso e visibilidade.
 */
export async function approvePost(
  ctx: MutationCtx,
  post: Doc<"posts">,
  /** `story`: o dono viu que sai também um story e aprovou junto. Sem isto, o post nunca ganha story. */
  opts: { at?: number; now?: boolean; owner?: OwnerChoiceTarget; story?: boolean } = {},
): Promise<{ scheduledFor: number }> {
  const postId = post._id;
  // Idempotente: um segundo clique em "Aprovar" não agenda outra publicação.
  if (post.status !== "aprovacao") return { scheduledFor: post.scheduledFor };
  const business = await ctx.db.get(post.businessId);
  // Limite de posts do plano no mês.
  const semVaga = business && (await semPostNoMes(ctx, business, { reel: post.format === "reel" }));
  if (semVaga) throw new ConvexError(semVaga);
  if (business?.isDemo && temPalavrao(textoVisivel(post))) throw new ConvexError(TEXTO_OFENSIVO);
  // Negócio real sem Instagram: nada é publicado nem simulado; o post fica pronto para o dono guardar.
  const handoff = Boolean(business && (await needsHandoff(ctx, business)));
  const scheduledFor = opts.now ? Date.now() : (opts.at ?? (await slotForCitedDay(ctx, post, (await suggestedSlot(ctx, post)).at)));
  const story = Boolean(opts.story && !handoff && (await storyContext(ctx, post, business)));
  // S-03: congela o tema/marca da casa de agora; mudar a identidade depois não muda o aprovado.
  await freezeBrandOnApprove(ctx, post);
  await ctx.db.patch(postId, {
    status: handoff ? "aprovado" : "agendado",
    approvedAt: Date.now(),
    scheduledFor,
    publishBlock: undefined,
    story: story ? { status: "aprovado" } : undefined,
    ...(opts.owner ? { ownerChoice: { at: scheduledFor, ...opts.owner } } : {}),
  });
  await syncDayWarning(ctx, postId, scheduledFor);
  await markMediaUsed(ctx, post);
  // Shotstack só como reserva: Reel já renderizado no navegador não é refeito na nuvem.
  const reelMissing = post.format === "reel" && (post.render.status !== "pronto" || !post.render.url);
  if (process.env.SHOTSTACK_API_KEY && reelMissing) {
    await ctx.db.patch(postId, { render: { status: "renderizando", provider: "shotstack" } });
    await ctx.scheduler.runAfter(0, internal.posts.render, { postId });
  } else if (reelMissing && serverRenderConfigured()) {
    // F2a (L20): aprovou o Reel sem o vídeo: o próprio sistema gera o MP4 no servidor (Vercel) e agenda.
    // A publicação espera o render terminar (publish adia enquanto ele está em andamento).
    // O estado já sai "na fila" daqui: o publish agendado logo abaixo vê o render em andamento e espera.
    if (!renderInFlight(post.serverRender, Date.now())) {
      await ctx.db.patch(postId, { serverRender: { ...(post.serverRender ?? {}), ...startAttempt("reel", Date.now(), post.serverRender) } });
      await ctx.scheduler.runAfter(0, internal.render.requestReelRender, { postId });
    }
  } else if (feedImagesMissing(post) && serverRenderConfigured()) {
    // A10: foto/carrossel aprovado fora do site (chat, Telegram, WhatsApp, autonomia) sem os JPEGs com o
    // texto: o servidor gera as imagens e a publicação espera (igual ao MP4 do Reel acima).
    if (!renderInFlight(post.serverRender, Date.now())) {
      await ctx.db.patch(postId, { serverRender: { ...(post.serverRender ?? {}), ...startAttempt("slides", Date.now(), post.serverRender) } });
      await ctx.scheduler.runAfter(0, internal.render.requestSlidesRender, { postId });
    }
  }
  if (handoff) return { scheduledFor };
  // "Publicar agora": um disparo só, manual (o claimPublish é atômico: nunca publica duas vezes).
  if (opts.now) await ctx.scheduler.runAfter(0, internal.posts.publish, { postId, manual: true, expectedAt: scheduledFor });
  else await ctx.scheduler.runAt(Math.max(Date.now(), scheduledFor), internal.posts.publish, { postId, expectedAt: scheduledFor });
  return { scheduledFor };
}

/**
 * Na demo compartilhada o título do outro post só aparece se ele for da casa (sem dono privado) ou de quem
 * pediu: post de outro visitante pode ter vindo do diário dele.
 */
const quotedTitle = (dup: Doc<"posts">, post: Doc<"posts">) =>
  !dup.createdByUserId || dup.createdByUserId === post.createdByUserId
    ? `de “${dup.title}”, publicado há menos de 48 h`
    : "de um post publicado há menos de 48 h";

const recentOfBusiness = (ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">) =>
  ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(200);

/**
 * F5: "Publicar agora" é do dono e passa por cima do ritmo (3 h entre posts, 3 por dia) e do título repetido,
 * mas ele fica sabendo. Devolve "; atenção: …" para somar à resposta (vazio = tudo certo).
 */
export async function publishPaceNote(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">): Promise<string> {
  const others = await recentOfBusiness(ctx, post.businessId);
  const now = Date.now();
  const warning = paceWarning(now, takenTimes(others, post._id));
  const dup = duplicateTitleOf(post, others, now);
  const notes = [warning ?? "", dup ? `o título é igual ao ${quotedTitle(dup, post)}` : ""].filter(Boolean);
  return notes.length ? `; atenção: ${notes.join("; ")}` : "";
}

/** Escolha do dono ao aprovar: publicar já, no horário sugerido ou num horário dele (ms). */
export type ApprovalChoice = "agora" | "sugerido" | number;

/**
 * Um caminho só para "quando publicar?" (botões do Telegram/WhatsApp, cartão do chat e diálogo do site).
 * Post na fila: aprova conforme a escolha. Já agendado: "agora" antecipa e um horário reagenda (cartão
 * velho ou o "reagenda" do dono). Devolve o texto do resultado (curto, sem ponto final).
 */
export async function approveWithChoice(
  ctx: MutationCtx,
  post: Doc<"posts">,
  choice: ApprovalChoice,
  owner: OwnerChoiceTarget,
  simulated: boolean,
  /** O dono viu que sai também um story. Vale só para quem está aprovando agora. */
  story = false,
): Promise<string> {
  if (typeof choice === "number" && (choice < Date.now() + MIN_LEAD_MS || choice > Date.now() + MAX_AHEAD_MS))
    throw new ConvexError("Escolha um horário entre daqui a 5 minutos e os próximos 60 dias.");
  const business = await ctx.db.get(post.businessId);
  if (post.status === "aprovado") {
    if (business && (await needsHandoff(ctx, business))) throw new ConvexError(HANDOFF_ALREADY);
    // O Instagram foi conectado depois, e o dono pediu de novo: volta para a fila e segue o caminho normal.
    await ctx.db.patch(post._id, { status: "aprovacao", ownerChoice: undefined });
    post = (await ctx.db.get(post._id))!;
  }
  const nowText = simulated
    ? "publicando agora (simulado: sem Instagram conectado); eu aviso aqui quando sair, com o link"
    : "publicando agora no Instagram; eu aviso aqui quando sair, com o link";
  if (post.status === "aprovacao") {
    // QA-F1: a trava vem ANTES: post bloqueado nunca vira "aprovado e publicando" (as saídas são as 3 do aviso).
    const verdict = await ensurePromiseBlock(ctx, post);
    if (verdict) throw new ConvexError(blockedApproveMessage(verdict.reason));
    post = (await ctx.db.get(post._id))!;
    if (business && (await needsHandoff(ctx, business))) {
      await approvePost(ctx, post, { owner });
      return HANDOFF_DONE;
    }
    if (choice === "agora") {
      const pace = await publishPaceNote(ctx, post);
      await approvePost(ctx, post, { now: true, owner, story });
      return `aprovado e ${nowText}${pace}${dayNote(weekdayText(post, Date.now()))}`;
    }
    const { scheduledFor } = await approvePost(ctx, post, { ...(typeof choice === "number" ? { at: choice } : {}), owner, story });
    // M10: horário escolhido pelo dono com a casa fechada não é bloqueado, mas o retorno avisa.
    const note = typeof choice === "number" ? openingHoursNote(scheduledFor, await businessHours(ctx, post.businessId)) : "";
    return `aprovado e agendado para ${formatWhenBr(scheduledFor)}${note}${dayNote(weekdayText(post, scheduledFor))}; eu aviso aqui quando sair`;
  }
  if (post.status === "publicando") throw new ConvexError("Esse post já está saindo agora.");
  if (post.status !== "agendado") throw new ConvexError(post.status === "publicado" ? "Esse post já foi publicado." : "Esse post já saiu da fila.");
  if (choice === "agora") {
    // Trava contra duplicidade: o disparo de agora há pouco ainda vale (o claimPublish é atômico).
    if (post.scheduledFor <= Date.now() && Date.now() - post.scheduledFor < 5 * 60000 && !post.publishBlock)
      throw new ConvexError("Esse post já está saindo agora.");
    await ctx.db.patch(post._id, { ownerChoice: { at: Date.now(), ...owner } });
    const pace = await publishPaceNote(ctx, post);
    await publishPostNow(ctx, (await ctx.db.get(post._id))!);
    return `${nowText}${pace}${dayNote(weekdayText(post, Date.now()))}`;
  }
  if (choice === "sugerido") return `esse post já está agendado para ${formatWhenBr(post.scheduledFor)}`;
  await reschedulePost(ctx, post, choice, owner);
  const note = openingHoursNote(choice, await businessHours(ctx, post.businessId));
  return `reagendado para ${formatWhenBr(choice)}${note}${dayNote(weekdayText(post, choice))}; eu aviso aqui quando sair`;
}

/** Muda o horário de um post (agendado: novo disparo; o antigo vê o horário mudado e não publica). */
export async function reschedulePost(ctx: MutationCtx, post: Doc<"posts">, at: number, owner?: OwnerChoiceTarget): Promise<void> {
  await ctx.db.patch(post._id, {
    scheduledFor: at,
    publishBlock: undefined,
    ...(owner && post.status === "agendado" ? { ownerChoice: { at, ...owner } } : {}),
  });
  await syncDayWarning(ctx, post._id, at);
  if (post.status === "agendado") await ctx.scheduler.runAt(at, internal.posts.publish, { postId: post._id, expectedAt: at });
}

/** Site (Estúdio e Hoje): o diálogo "quando publicar?" lê o horário sugerido daqui. */
export const approvalOptions = postQuery({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    if (!visibleToViewer(ctx.doc.createdByUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
    const slot = await suggestedSlot(ctx, ctx.doc);
    // M10: o diálogo do site usa o horário de funcionamento para "sábado" sem hora e para o aviso de fechado.
    const hours = await businessHours(ctx, ctx.doc.businessId);
    // QA2 P-07: texto que fala de um dia ("Sábado pede…") sugere o horário daquele dia (o mesmo do approvePost).
    const at = await slotForCitedDay(ctx, ctx.doc, slot.at);
    const reason = at !== slot.at ? "o texto fala desse dia" : (slot.reason ?? null);
    return { suggestedAt: at, reason, label: formatWhenBr(at), status: ctx.doc.status, hours, story: await storyContext(ctx, ctx.doc, ctx.tenant.business) };
  },
});

/**
 * Site: aprovar com a escolha do diálogo (o mesmo approveWithChoice dos canais). `quando`: "agora",
 * "sugerido" ou o instante (ms) que o dono escreveu (parseWhenPtBr no navegador) ou escolheu no seletor.
 */
export const approveWith = postMutation({
  perm: "conteudo_publicar",
  // `story`: a tela mostrou que sai também um story e a pessoa deixou marcado.
  args: { quando: v.union(v.literal("agora"), v.literal("sugerido"), v.number()), story: v.optional(v.boolean()) },
  handler: async (ctx, { quando, story }) => {
    assertPostVisible(ctx);
    return approveWithChoice(ctx, ctx.doc, quando, { channel: "web" }, await publishIsSimulated(ctx, ctx.tenant.business), story);
  },
});

export const reject = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    // M8: alguém já aprovou/publicou (outra aba, Telegram, WhatsApp): não diz "rejeitado" sem rejeitar.
    if (ctx.doc.status === "rejeitado") return;
    if (ctx.doc.status !== "aprovacao")
      throw new ConvexError(
        ctx.doc.status === "publicado"
          ? "Esse post já foi publicado, então não dá mais para rejeitar."
          : ctx.doc.status === "agendado" || ctx.doc.status === "publicando"
            ? "Esse post já foi aprovado por alguém e saiu da fila. Para tirar do agendamento, use Desagendar."
            : "Esse post não está mais esperando aprovação.",
      );
    await rejectPost(ctx, ctx.doc);
  },
});

/**
 * L02 · Desagendar (site): o post agendado volta para "esperando você", com o mesmo horário como sugestão.
 * O disparo antigo vê o status mudado e não publica (publish e claimPublish exigem "agendado").
 */
export const unschedule = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    const error = unscheduleError(ctx.doc.status);
    if (error) throw new ConvexError(error);
    await ctx.db.patch(ctx.doc._id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined });
  },
});

/**
 * Apagar no site, em qualquer estado. O que ainda não saiu vai para rejeitado (agendado deixa de sair); o publicado
 * só some das telas, porque o Instagram não deixa apagar por aqui.
 */
export const apagar = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    const post = ctx.doc;
    if (post.status === "rejeitado" || post.apagadoEm) return;
    if (post.status === "publicando") throw new ConvexError("Esse post está indo para o Instagram agora. Espere um minuto e tente de novo.");
    if (post.status === "publicado") {
      if (ctx.tenant.business.isDemo && post.createdByUserId !== ctx.tenant.userId) throw new ConvexError("Esse post é de exemplo e fica na demonstração.");
      return void (await ctx.db.patch(post._id, { apagadoEm: Date.now() }));
    }
    if (post.status !== "aprovacao") await ctx.db.patch(post._id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined });
    await rejectPost(ctx, (await ctx.db.get(post._id))!);
  },
});

/** "Desfazer" do apagar: volta a esperar o OK (nunca direto para a agenda) ou reaparece na lista. */
export const desfazerApagar = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    if (ctx.doc.apagadoEm) await ctx.db.patch(ctx.doc._id, { apagadoEm: undefined });
    else if (ctx.doc.status === "rejeitado") await ctx.db.patch(ctx.doc._id, { status: "aprovacao" });
  },
});

/** Rejeição (Estúdio e WhatsApp). Quem chama já conferiu acesso e visibilidade. */
export async function rejectPost(ctx: MutationCtx, post: Doc<"posts">): Promise<void> {
  const postId = post._id;
  if (post.status !== "aprovacao") return;
  // Os JPEGs dos slides nunca serão publicados: libera o storage.
  for (const id of post.slideImages ?? []) await ctx.storage.delete(id).catch(() => undefined);
  await ctx.db.patch(postId, { status: "rejeitado", slideImages: undefined });
  // A tendência volta para o radar: rejeitar o post não significa que o assunto morreu.
  if (post.trendId) {
    const trend = await ctx.db.get(post.trendId);
    if (trend?.status === "usada") await ctx.db.patch(post.trendId, { status: "ativa" });
  }
}

// Publicar de verdade (Instagram) é da equipe: o convidado da demo só aprova (agendamento simulado).
export const publishNow = postMutation({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    await notePublishRequest(ctx, ctx.doc._id, { userId: ctx.tenant.userId }); // F1: aviso de bloqueio só para quem pediu
    // F5: o dono passa por cima do ritmo/título repetido, mas fica sabendo (o Estúdio mostra o aviso).
    const pace = await publishPaceNote(ctx, ctx.doc);
    await publishPostNow(ctx, (await ctx.db.get(ctx.doc._id))!);
    return pace.replace(/^; atenção: /, "") || null;
  },
});

/** Antecipa a publicação de um post já aprovado (Estúdio e WhatsApp). */
/** A publicação deste negócio é simulada? Só quando não há Instagram (a demo com a conta do servidor publica de verdade). */
export async function publishIsSimulated(ctx: Pick<QueryCtx, "db">, business: Doc<"businesses">): Promise<boolean> {
  const rows = await ctx.db
    .query("integrations")
    .withIndex("by_business", (q) => q.eq("businessId", business._id))
    .collect();
  return !hasInstagram(rows, business);
}

/** Negócio real sem Instagram conectado: o post aprovado é entregue ao dono, nunca publicado nem simulado. */
export async function needsHandoff(ctx: Pick<QueryCtx, "db">, business: Doc<"businesses">): Promise<boolean> {
  return !business.isDemo && (await publishIsSimulated(ctx, business));
}

const HANDOFF_DONE = "post aprovado e pronto para você postar: guarde a foto e copie o texto. Com o Instagram conectado, eu posto por você";
const HANDOFF_ALREADY = "Esse post já está pronto para você postar. Para eu postar por você, conecte o Instagram.";

export async function publishPostNow(ctx: MutationCtx, post: Doc<"posts">): Promise<void> {
  // Só antecipa o que já foi aprovado pelo dono.
  if (post.status !== "agendado") throw new ConvexError("Só dá para publicar agora posts já aprovados.");
  const now = Date.now();
  await ctx.db.patch(post._id, { scheduledFor: now, publishBlock: undefined });
  await syncDayWarning(ctx, post._id, now);
  await ctx.scheduler.runAfter(0, internal.posts.publish, { postId: post._id, manual: true, expectedAt: now });
}

/**
 * Estúdio, ao aprovar um post com slides: o navegador gera um JPEG por slide (render-slide), sobe no
 * storage e grava aqui, ANTES do approve — assim a publicação nunca roda sem as imagens.
 */
export const setSlideImages = postMutation({
  perm: "conteudo_publicar",
  args: { storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, { postId, storageIds }) => {
    assertPostVisible(ctx);
    const post = ctx.doc;
    for (const id of storageIds)
      if (!post.slideImages?.includes(id) && !(await isFreshUpload(ctx, id, "image/"))) throw new ConvexError("Imagem não encontrada. Tente aprovar de novo.");
    if (post.status !== "aprovacao") throw new ConvexError("Só dá para trocar as imagens antes de aprovar.");
    if (!post.slides?.length || storageIds.length !== post.slides.length) {
      throw new ConvexError("Número de imagens diferente do número de slides.");
    }
    for (const id of post.slideImages ?? []) if (!storageIds.includes(id)) await ctx.storage.delete(id).catch(() => undefined);
    await ctx.db.patch(postId, { slideImages: storageIds });
  },
});

/**
 * Estúdio, botão "Baixar": URLs das imagens finais do feed (os JPEGs que vão ou foram ao Instagram),
 * para o dono postar em Status, TikTok etc. Vazio quando ainda não foram geradas (o site gera no
 * navegador). O vídeo do Reel já vem em `render.url` na lista.
 */
export const mediaDownloads = postQuery({
  perm: "dados_ver",
  args: {},
  handler: async (ctx) => {
    assertPostVisible(ctx);
    const post = ctx.doc;
    if (post.format === "reel" || feedImagesMissing(post)) return { slideImageUrls: [] as string[] };
    const urls = await Promise.all((post.slideImages ?? []).map((id) => ctx.storage.getUrl(id)));
    return { slideImageUrls: urls.every((u): u is string => Boolean(u)) ? urls : [] };
  },
});

/** Teto do MP4 gerado no navegador (Reel de até 60 s em 1080x1920 fica bem abaixo disso). */
const MAX_REEL_BYTES = 120 * 1024 * 1024;

/** Vídeo novo só antes do OK: link de prévia e quem só cria não trocam o vídeo do que já foi aprovado. */
export const videoOpen = (post: Pick<Doc<"posts">, "status">) => post.status === "rascunho" || post.status === "aprovacao";
export const VIDEO_LOCKED = "Esse post já foi aprovado, então o vídeo dele não muda por aqui.";

/**
 * Estúdio: o navegador gerou o MP4 do Reel com a MESMA composição do preview (Remotion, WebCodecs)
 * e subiu no storage. A URL pública vira o video_url da publicação — sem servidor de vídeo.
 */
export const setVideoRender = postMutation({
  perm: "conteudo_criar",
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    assertPostVisible(ctx);
    // Post aprovado sem vídeo, com o Instagram conectado depois: quem pode publicar ainda gera o vídeo pelo site.
    if (!videoOpen(ctx.doc) && !can(ctx.tenant.role, "conteudo_publicar")) throw new ConvexError(VIDEO_LOCKED);
    await applyVideoRender(ctx, ctx.doc, storageId);
  },
});

/** Grava o MP4 gerado no navegador como o vídeo do Reel (Estúdio e link de prévia do WhatsApp). */
export async function applyVideoRender(ctx: MutationCtx, post: Doc<"posts">, storageId: Id<"_storage">): Promise<string> {
  const postId = post._id;
  const drop = () => ctx.storage.delete(storageId).catch(() => undefined);
  if (post.format !== "reel") {
    await drop();
    throw new ConvexError("Só Reels têm vídeo para gerar.");
  }
  if (post.status === "publicado" || post.status === "rejeitado") {
    await drop();
    throw new ConvexError("Este post já saiu da fila.");
  }
  const meta = await ctx.db.system.get(storageId);
  if (!meta) throw new ConvexError("Vídeo não encontrado. Gere de novo.");
  if ((meta.contentType && !meta.contentType.startsWith("video/")) || meta.size > MAX_REEL_BYTES) {
    await drop();
    throw new ConvexError("Arquivo de vídeo inválido ou grande demais.");
  }
  const previous = post.render.provider === "navegador" ? post.render.jobId : undefined;
  // O id vem do cliente (tela ou link de prévia): nunca aponta para a biblioteca nem para arquivo antigo.
  if (previous !== storageId && !(await isFreshUpload(ctx, storageId))) throw new ConvexError("Vídeo não encontrado. Gere de novo.");
  const url = await ctx.storage.getUrl(storageId);
  if (!url) throw new ConvexError("Não deu para ler o vídeo enviado.");
  if (previous && previous !== storageId) await ctx.storage.delete(previous as Id<"_storage">).catch(() => undefined);
  await ctx.db.patch(postId, {
    render: { status: "pronto", provider: "navegador", jobId: storageId, url },
    publishBlock: undefined,
  });
  return url;
}

/**
 * Render em andamento (Shotstack ou o servidor): o Reel espera o MP4 (até ~10 min) e o feed aprovado fora do
 * site espera os JPEGs (A10).
 */
function esperaRender(post: Doc<"posts">): boolean {
  const andando = renderInFlight(post.serverRender, Date.now());
  const reel = post.format === "reel" && post.render.status !== "pronto" && andando;
  const slides = feedImagesMissing(post) && post.serverRender?.kind === "slides" && andando;
  return post.render.status === "renderizando" || reel || slides;
}

/** Devolve o post à fila e guarda o disparo, que o fim do render adianta (render.ts). O minuto é só garantia. */
export const aguardarRender = internalMutation({
  args: { postId: v.id("posts"), manual: v.optional(v.boolean()), expectedAt: v.optional(v.number()) },
  handler: async (ctx, retry) => {
    const post = await ctx.db.get(retry.postId);
    if (!post || post.status !== "publicando") return;
    // O render pode ter acabado entre a leitura e esta gravação: aí segue já.
    const publishRetryId = await ctx.scheduler.runAfter(esperaRender(post) ? 60_000 : 0, internal.posts.publish, retry);
    await ctx.db.patch(retry.postId, { status: "agendado", publishRetryId });
  },
});

/** Claim atômico: só uma execução de publish passa de "agendado" para "publicando". */
export const claimPublish = internalMutation({
  args: { postId: v.id("posts"), manual: v.optional(v.boolean()), expectedAt: v.optional(v.number()) },
  handler: async (ctx, { postId, manual, expectedAt }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "agendado") return false;
    // O disparo vale só para o horário que o criou: reagendado, desagendado e aprovado de novo têm o próprio.
    if (expectedAt !== undefined && post.scheduledFor !== expectedAt) return false;
    // O plano acabou antes da hora: o dono já não consegue cancelar nem mudar o post, então ele não vai ao ar.
    // Fica guardado e, com plano ativo de novo, sai pelo "Publicar agora" (nunca atrasado por conta própria).
    const business = await ctx.db.get(post.businessId);
    if (!business) return false;
    if (!temAcesso(business)) {
      await ctx.db.patch(postId, {
        publishBlock: { reason: "Não saiu porque o plano tinha acabado. Toque em Publicar agora se ainda quiser postar.", at: Date.now() },
      });
      await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
        businessId: post.businessId,
        kind: "ok",
        text: `O post “${post.title}” não saiu porque o plano acabou. Ele está guardado. No site do Ravi dá para ver os planos e usar um código.`,
      });
      return false;
    }
    // F5: disparo automático (horário sugerido, chat, autonomia) respeita o ritmo e não repete título.
    // "Publicar agora" (manual) é o dono pedindo: passa, e o aviso foi dado na hora (publishPaceNote).
    if (!manual) {
      const now = Date.now();
      const others = await recentOfBusiness(ctx, post.businessId);
      const dup = duplicateTitleOf(post, others, now);
      if (dup) {
        await ctx.db.patch(postId, {
          publishBlock: {
            reason: `Título igual ${quotedTitle(dup, post)}. Mude o título ou toque em Publicar agora para confirmar.`,
            at: now,
          },
        });
        return false;
      }
      const taken = takenTimes(others, post._id);
      if (paceProblem(now, taken)) {
        const hours = await businessHours(ctx, post.businessId);
        const next = nextPacedTime(now, taken, { isOpen: (t) => fitsOpeningHours(t, hours) });
        await ctx.db.patch(postId, {
          scheduledFor: next,
          publishBlock: {
            reason: `Remarquei para ${formatWhenBr(next)}: outro post saiu há pouco (3 h entre posts, até 3 por dia). Publicar agora passa na frente.`,
            at: now,
          },
        });
        await ctx.scheduler.runAt(next, internal.posts.publish, { postId, expectedAt: next });
        return false;
      }
    }
    // O aviso de ritmo/título já cumpriu o papel; a trava de promessa (se houver) fica para o publish conferir.
    await ctx.db.patch(postId, { status: "publicando", ...(post.publishBlock && !isPromiseBlocked(post) ? { publishBlock: undefined } : {}) });
    return true;
  },
});

export type PostWithUrls = Omit<Doc<"posts">, "takes"> & {
  takes: Array<Doc<"posts">["takes"][number] & { kind: "image" | "video"; url: string | null }>;
  slideImageUrls: Array<string | null>;
};

export const getInternal = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<PostWithUrls | null> => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const takes = await Promise.all(
      post.takes.map(async (t) => {
        const m = await ctx.db.get(t.mediaId);
        return {
          ...t,
          kind: m?.kind ?? "image",
          url: m?.storageId ? await ctx.storage.getUrl(m.storageId) : m?.publicPath ? publicMediaUrl(m.publicPath) : null,
        };
      }),
    );
    const slideImageUrls = await Promise.all((post.slideImages ?? []).map((id) => ctx.storage.getUrl(id)));
    return { ...post, takes, slideImageUrls };
  },
});

export const patchInternal = internalMutation({
  args: {
    postId: v.id("posts"),
    status: v.optional(
      v.union(v.literal("aprovacao"), v.literal("aprovado"), v.literal("agendado"), v.literal("publicado"), v.literal("rejeitado")),
    ),
    publishBlock: v.optional(publishBlockValidator),
    render: v.optional(
      v.object({
        status: v.union(v.literal("preview"), v.literal("renderizando"), v.literal("pronto"), v.literal("erro")),
        provider: v.optional(v.string()),
        jobId: v.optional(v.string()),
        url: v.optional(v.string()),
        error: v.optional(v.string()),
      }),
    ),
    publishedAt: v.optional(v.number()),
    publishMode: v.optional(v.union(v.literal("simulado"), v.literal("instagram"))),
    igMediaId: v.optional(v.string()),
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
    igBasic: v.optional(v.object({ likes: v.number(), comments: v.number(), collectedAt: v.number() })),
  },
  handler: async (ctx, { postId, ...patch }) => {
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await ctx.db.patch(postId, clean);
    // O post acabou de sair de verdade: o story aprovado junto segue o próprio caminho, sem mexer mais neste.
    if (patch.status === "publicado" && patch.publishMode === "instagram") {
      const post = await ctx.db.get(postId);
      if (post?.story?.status === "aprovado") await ctx.scheduler.runAfter(0, internal.stories.plan, { postId });
    }
  },
});

const SHOTSTACK = () => `https://api.shotstack.io/edit/${process.env.SHOTSTACK_ENV || "stage"}`;

/** Render 9:16 via Shotstack (JSON → MP4). Sem chave, o Estúdio usa o preview no navegador. */
export const render = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    const key = process.env.SHOTSTACK_API_KEY;
    if (!post || !key) return;
    try {
      let cursor = 0;
      const clips = post.takes
        .filter((t) => t.url)
        .map((t) => {
          const length = Math.max(0.8, t.end - t.start);
          const clip = {
            asset:
              t.kind === "video"
                ? { type: "video", src: t.url, trim: t.start, volume: post.audio.kind === "original" ? 1 : 0 }
                : { type: "image", src: t.url },
            start: cursor,
            length,
            fit: "cover",
            ...(t.kind === "image" ? { effect: "zoomIn" } : {}),
            transition: { in: "fade" },
          };
          cursor += length;
          return clip;
        });
      let tCursor = 0;
      const overlays = post.takes
        .filter((t) => t.url)
        .flatMap((t) => {
          const length = Math.max(0.8, t.end - t.start);
          const start = tCursor;
          tCursor += length;
          return t.overlay
            ? [{ asset: { type: "title", text: t.overlay, style: "future", size: "medium", position: "bottom" }, start, length }]
            : [];
        });
      // Mesmo texto da composição do Estúdio: gancho no topo do 1º corte e chamada nos 2 s finais.
      const total = cursor;
      const firstLen = clips[0]?.length ?? 0;
      const hook = post.hook.trim()
        ? [{ asset: { type: "title", text: post.hook.trim(), style: "future", size: "large", position: "top" }, start: 0, length: Math.min(total, firstLen + 1) }]
        : [];
      const ctaLen = Math.min(total, 2);
      const cta = post.cta.text.trim()
        ? [{ asset: { type: "title", text: post.cta.text.trim(), style: "future", size: "medium", position: "center" }, start: total - ctaLen, length: ctaLen }]
        : [];
      const body = {
        timeline: { background: "#000000", tracks: [{ clips: [...hook, ...cta] }, { clips: overlays }, { clips }] },
        output: { format: "mp4", size: { width: 1080, height: 1920 } },
      };
      const res = await fetch(`${SHOTSTACK()}/render`, {
        method: "POST",
        headers: { "x-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { response?: { id?: string }; message?: string };
      if (!res.ok || !data.response?.id) throw new Error(data.message || `Shotstack HTTP ${res.status}`);
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { status: "renderizando", provider: "shotstack", jobId: data.response.id },
      });
      await ctx.scheduler.runAfter(8000, internal.posts.pollRender, { postId, attempt: 1 });
    } catch (error) {
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { status: "erro", provider: "shotstack", error: (error as Error).message },
      });
    }
  },
});

export const pollRender = internalAction({
  args: { postId: v.id("posts"), attempt: v.number() },
  handler: async (ctx, { postId, attempt }) => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    const key = process.env.SHOTSTACK_API_KEY;
    if (!post?.render.jobId || !key) return;
    const res = await fetch(`${SHOTSTACK()}/render/${post.render.jobId}`, { headers: { "x-api-key": key } });
    const data = (await res.json()) as { response?: { status?: string; url?: string; error?: string } };
    const status = data.response?.status;
    if (status === "done" && data.response?.url) {
      await ctx.runMutation(internal.posts.patchInternal, { postId, render: { ...post.render, status: "pronto", url: data.response.url } });
    } else if (status === "failed" || attempt > 40) {
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { ...post.render, status: "erro", error: data.response?.error || "Render não concluído" },
      });
    } else {
      await ctx.scheduler.runAfter(8000, internal.posts.pollRender, { postId, attempt: attempt + 1 });
    }
  },
});

export const publishContext = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    const knowledge = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return { business, knowledge, rows };
  },
});

type GraphResult = { id?: string; error?: { message: string } };

export async function graphPost(base: string, path: string, body: Record<string, unknown>, token: string): Promise<string> {
  const res = await fetchJson<GraphResult>(
    `${base}/${path}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, access_token: token }) },
    60000,
    "Instagram",
  );
  if (!res.id) throw new Error(res.error?.message || "Instagram não devolveu o id do container");
  return res.id;
}

/** Espera o container ficar FINISHED (vídeo demora; imagem costuma ser imediata). */
export async function waitContainer(base: string, id: string, token: string, tries: number, delayMs: number) {
  for (let i = 0; i < tries; i++) {
    const st = await fetchJson<{ status_code?: string }>(
      `${base}/${id}?${new URLSearchParams({ fields: "status_code", access_token: token })}`,
      {},
      20000,
      "Instagram",
    );
    if (st.status_code === "FINISHED" || st.status_code === "PUBLISHED") return;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram recusou a mídia (${st.status_code})`);
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error("O Instagram ainda está processando a mídia. Tente publicar de novo em alguns minutos.");
}

/** Cria o(s) container(s) conforme o plano e devolve o id do container final (ainda NÃO publicado). */
async function createContainer(
  base: string,
  igUser: string,
  token: string,
  plan: Exclude<PublishPlan, { kind: "none" }>,
  caption: string,
  audioConfig?: string,
) {
  const user = encodeURIComponent(igUser);
  if (plan.kind === "reel")
    // Música do Instagram (Audio API, só Facebook Login): audio_configuration com o volume da música e do vídeo.
    return graphPost(base, `${user}/media`, { ...reelPayload(plan.videoUrl, caption), ...(audioConfig ? { audio_configuration: audioConfig } : {}) }, token);
  if (plan.kind === "image") return graphPost(base, `${user}/media`, imagePayload(plan.imageUrl, caption), token);
  const children: string[] = [];
  for (const url of plan.imageUrls) children.push(await graphPost(base, `${user}/media`, carouselChildPayload(url), token));
  for (const id of children) await waitContainer(base, id, token, 10, 3000);
  return graphPost(base, `${user}/media`, carouselPayload(children, caption), token);
}

/** Lê o estado do container e as mídias recentes do perfil (cada leitura pode falhar sozinha). */
async function recoveryFacts(base: string, igUser: string, token: string, creationId: string) {
  const status = await fetchJson<{ status_code?: string }>(
    `${base}/${encodeURIComponent(creationId)}?${new URLSearchParams({ fields: "status_code", access_token: token })}`,
    {},
    20000,
    "Instagram",
  )
    .then((r) => r.status_code)
    .catch(() => undefined);
  const recent = await fetchJson<{ data?: Array<{ id: string; caption?: string; timestamp?: string }> }>(
    `${base}/${encodeURIComponent(igUser)}/media?${new URLSearchParams({ fields: "id,caption,timestamp", limit: "10", access_token: token })}`,
    {},
    20000,
    "Instagram",
  )
    .then((r) => r.data ?? [])
    .catch(() => undefined);
  return { status, recent };
}

/** A publicação saiu sem a música (o Instagram recusou o áudio): fica registrado no post. */
export const markAudioDropped = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (post) await ctx.db.patch(postId, { audio: { ...post.audio, droppedAt: Date.now() } });
  },
});

export const recordPublishAttempt = internalMutation({
  args: { postId: v.id("posts"), creationId: v.optional(v.string()), contentKey: v.optional(v.string()), via: v.optional(v.literal("facebook")) },
  handler: async (ctx, { postId, creationId, contentKey, via }) => {
    const now = Date.now();
    await ctx.db.patch(postId, {
      publishAttempt: creationId ? { key: `${postId}:${now}`, at: now, creationId, contentKey, ...(via ? { via } : {}) } : undefined,
    });
  },
});

/**
 * Publicação. Sempre passa pela trava de promessas (lib/guards) antes. Com Instagram conectado
 * (chave do cliente ou do servidor), publica de verdade — automático só com a autonomia do formato no
 * automático (ownerPrefs do dono; sem preferência, businesses.autoPublish — copilot.autonomyFor);
 * senão espera o dono clicar em "Publicar agora". Sem Instagram: a demo simula (rotulado); o negócio real
 * fica com o post "aprovado", pronto para o dono postar.
 */
export const publish = internalAction({
  // expectedAt: o scheduledFor de quando o disparo foi criado (sem ele: disparo antigo, vale como antes).
  args: { postId: v.id("posts"), manual: v.optional(v.boolean()), expectedAt: v.optional(v.number()) },
  handler: async (ctx, { postId, manual, expectedAt }): Promise<void> => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post || post.status !== "agendado") return;
    // Reagendamentos antigos (o dono mudou o horário ou já clicou em publicar): não antecipa.
    if (!manual && post.scheduledFor > Date.now() + 60000) return;
    if (!(await ctx.runMutation(internal.posts.claimPublish, { postId, manual, expectedAt }))) return;
    // Nova tentativa: o mesmo pedido (manual ou não) para o mesmo horário.
    const retry = { postId, manual, expectedAt: expectedAt ?? post.scheduledFor };
    if (esperaRender(post)) return void (await ctx.runMutation(internal.posts.aguardarRender, retry));
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId: post.businessId,
      agent: "maya",
      task: `Publicando "${post.title}"`,
    });
    const block = async (reason: string, promise?: { terms: Array<{ label: string; sentence: string }>; textKey: string; profileKey: string }) => {
      // F1: o aviso vai SÓ para quem pediu a publicação (nunca para todos os vínculos) e uma vez por post + motivo.
      const notify = await ctx.runMutation(internal.posts.setPublishBlock, { postId, reason, ...(promise ? { promise } : {}) });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: corta(reason, 300) });
      if (notify) await ctx.scheduler.runAfter(0, internal.messaging.notifyPublishBlock, { postId });
    };
    // P1: quem escolheu o horário (chat, Telegram, WhatsApp) recebe o "saiu" na conversa em que escolheu.
    const tellOwner = (outcome: "publicado" | "falhou", extra: { permalink?: string; reason?: string; note?: string } = {}) =>
      post.ownerChoice?.threadId
        ? ctx.runMutation(internal.messaging.notifyPublished, { postId, outcome, ...extra })
        : Promise.resolve(null);
    try {
      const { business, knowledge, rows } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
      // F1: trava em duas etapas (regra → cadastro/canal → juiz). "Publicar mesmo assim" vale só para este texto.
      const text = publishTextOf(post);
      if (business.isDemo && (await textoOfensivo(textoVisivel(post)))) return await block(TEXTO_OFENSIVO);
      const key = textKey(text);
      if (post.promiseOverride?.textKey !== key) {
        const profile = guardProfileOf(business, knowledge);
        const check = await checkPromises(ctx, post.businessId, text, profile);
        if (check.blocked.length)
          return await block(blockReason(check.blocked), {
            terms: check.blocked.map((f) => ({ label: f.label, sentence: corta(f.sentence, 300) })),
            textKey: key,
            profileKey: profileVersion(profile),
          });
        await ctx.runMutation(internal.posts.setPromiseReview, { postId, textKey: key, notes: doubtNotes(check.doubts) });
      }

      const creds = await instagramCreds(rows as Rows, business);
      if (!creds && !business.isDemo) {
        // Negócio real: nunca vira "publicado" sem ter ido ao ar. O post aprovado vai para o dono guardar.
        await ctx.runMutation(internal.posts.patchInternal, { postId, status: "aprovado" });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Pronto para o dono postar (Instagram não conectado)" });
        await ctx.scheduler.runAfter(0, internal.messaging.sendApproved, { postId });
        return;
      }
      if (!creds) {
        await ctx.runMutation(internal.posts.patchInternal, {
          postId,
          status: "publicado",
          publishedAt: Date.now(),
          publishMode: "simulado",
        });
        // Demo: métricas simuladas chegam em segundos para mostrar o loop de aprendizado.
        await ctx.scheduler.runAfter(15000, internal.posts.collectMetrics, { postId });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Publicação simulada (sem conta Instagram conectada)" });
        await tellOwner("publicado");
        return;
      }
      const autonomy = manual
        ? null
        : await ctx.runQuery(internal.copilot.autonomyFor, { businessId: post.businessId, format: post.format });
      // O horário que o próprio dono escolheu (P1) já é o OK dele: publica sem pedir de novo.
      const ownerOk = post.ownerChoice !== undefined && post.ownerChoice.at === post.scheduledFor;
      if (!manual && autonomy !== "automatico" && !ownerOk) {
        await ctx.runMutation(internal.posts.patchInternal, { postId, status: "agendado" });
        await ctx.runMutation(internal.runs.finish, {
          runId,
          status: "ok",
          detail: "Horário chegou, mas a publicação automática está desligada. Use “Publicar agora” em Posts",
        });
        // Pedido de OK: o dono fica sabendo na hora (WhatsApp) que o post espera o clique.
        await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
          businessId: post.businessId,
          kind: "ok",
          text: business.isDemo
            ? `⏰ Chegou a hora do post *“${post.title}”*, mas ele espera o seu OK para sair. Toque em *Aprovar e publicar* na prévia ou me diga "publica agora".`
            : `Chegou a hora do post *“${post.title}”*. Posso postar? Se puder, me escreva "publica agora".`,
          postId,
        });
        return;
      }
      const plan = publishPlan({ ...post, imageTakeUrls: post.takes.filter((t) => t.kind === "image").map((t) => t.url) });
      if (plan.kind === "none") return await block(`Não deu para publicar no Instagram: ${plan.reason}.`);

      // Música do Instagram: só por conexão que alcance a Audio API. Retomada usa a mesma conexão da tentativa.
      const track = plan.kind === "reel" ? activeTrack(post.audio) : null;
      const fb = track || post.publishAttempt?.via === "facebook" ? await instagramFbCreds(rows as Rows, business) : null;
      const via = publishVia({ hasMusic: Boolean(track), fbAvailable: Boolean(fb), previous: post.publishAttempt });
      const pub = via === "facebook" && fb ? fb : creds;
      let audioConfig =
        via === "facebook" && track ? audioConfiguration(track.audioId, post.characterScript ? reelHasVoice(post.characterScript) : Boolean(post.audio.voice)) : undefined;
      let audioDropped = false;
      const base = graphBase(pub.token);
      // Limite de publicações por 24h (content_publishing_limit). Carrossel conta como 1.
      const quota = parsePublishingLimit(
        await fetchJson(
          `${base}/${encodeURIComponent(pub.igUserId)}/content_publishing_limit?${new URLSearchParams({ fields: "quota_usage,config", access_token: pub.token })}`,
          {},
          20000,
          "Instagram",
        ).catch(() => null),
      );
      if (quota.used >= quota.total) {
        await ctx.runMutation(internal.posts.patchInternal, { postId, status: "agendado" });
        await ctx.scheduler.runAfter(60 * 60 * 1000, internal.posts.publish, retry);
        await ctx.runMutation(internal.runs.finish, {
          runId,
          status: "ok",
          detail: `Limite de ${quota.total} publicações em 24h atingido; nova tentativa em 1h`,
        });
        return;
      }
      const caption = captionWithTags(post.caption, post.hashtags);
      const user = encodeURIComponent(pub.igUserId);
      const waitFor = (id: string) =>
        plan.kind === "reel" ? waitContainer(base, id, pub.token, 40, 3000) : waitContainer(base, id, pub.token, 10, 3000);
      const keyOf = () => `${publishContentKey(caption, plan)}${audioConfig && track ? `:${track.audioId}` : ""}`;
      let contentKey = keyOf();
      const viaArg = via === "facebook" ? { via: "facebook" as const } : {};
      let igMediaId: string | null | undefined;
      let creationId: string | undefined;

      // Tentativa anterior criou o container e caiu antes de confirmar: confere antes de publicar de novo.
      const previous = post.publishAttempt;
      if (previous) {
        const facts = await recoveryFacts(base, pub.igUserId, pub.token, previous.creationId);
        const decision = decidePublishRecovery({
          containerStatus: facts.status,
          recentMedia: facts.recent,
          caption,
          attemptAt: previous.at,
          now: Date.now(),
          contentMatches: previous.contentKey ? previous.contentKey === contentKey : undefined,
        });
        await ctx.runMutation(internal.runs.log, { runId, line: `Retomando publicação anterior: ${decision.action}` });
        if (decision.action === "already_published") igMediaId = decision.mediaId;
        else if (decision.action === "publish_existing") creationId = previous.creationId;
        else if (decision.action === "wait") {
          await ctx.runMutation(internal.posts.patchInternal, {
            postId,
            status: "agendado",
            publishBlock: { reason: `Conferindo a publicação anterior: ${decision.reason}. Nova tentativa em 5 min.`, at: Date.now() },
          });
          await ctx.scheduler.runAfter(5 * 60 * 1000, internal.posts.publish, retry);
          await ctx.runMutation(internal.runs.finish, {
            runId,
            status: "ok",
            detail: `Aguardando para não publicar duas vezes (${decision.reason})`,
          });
          return;
        }
        // "recreate": o container morreu (erro/expirado) — segue para criar outro.
      }
      if (igMediaId === undefined) {
        // Instagram recusou o áudio: publica sem música (uma vez) e avisa o dono depois.
        const dropAudio = async (reason: string) => {
          audioConfig = undefined;
          audioDropped = true;
          contentKey = keyOf();
          await ctx.runMutation(internal.runs.log, { runId, line: `Instagram recusou a música (${corta(reason, 120)}); publicando sem ela` });
        };
        let createdWithAudio = false;
        if (!creationId) {
          try {
            createdWithAudio = Boolean(audioConfig);
            creationId = await createContainer(base, pub.igUserId, pub.token, plan, caption, audioConfig);
          } catch (error) {
            // Só recusa do Graph (4xx) tira a música; tempo esgotado ou rede caída tentam de novo depois com ela.
            if (!audioConfig || !isCreateRejection((error as Error).message)) throw error;
            await dropAudio((error as Error).message);
            createdWithAudio = false;
            creationId = await createContainer(base, pub.igUserId, pub.token, plan, caption);
          }
          // Grava ANTES do media_publish: se a action morrer depois, a próxima tentativa não duplica.
          await ctx.runMutation(internal.posts.recordPublishAttempt, { postId, creationId, contentKey, ...viaArg });
        }
        try {
          await waitFor(creationId);
        } catch (error) {
          // Só recusa explícita (ERROR) do container com áudio; "ainda processando" nunca vira publicação sem música.
          if (!createdWithAudio || !isAudioRefusal((error as Error).message)) throw error;
          await dropAudio((error as Error).message);
          creationId = await createContainer(base, pub.igUserId, pub.token, plan, caption);
          await ctx.runMutation(internal.posts.recordPublishAttempt, { postId, creationId, contentKey, ...viaArg });
          await waitFor(creationId);
        }
        igMediaId = await graphPost(base, `${user}/media_publish`, { creation_id: creationId }, pub.token);
      }
      await ctx.runMutation(internal.posts.recordPublishAttempt, { postId });
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        status: "publicado",
        publishedAt: Date.now(),
        publishMode: "instagram",
        igMediaId: igMediaId ?? undefined,
      });
      await ctx.scheduler.runAfter(60 * 60 * 1000, internal.posts.collectMetrics, { postId });
      // T9: a música que caiu vai DENTRO do aviso de publicado (antes: um aviso próprio + a prévia de novo).
      const audioNote = audioDropped ? AUDIO_DROPPED_NOTE(post.title) : undefined;
      if (audioDropped) {
        await ctx.runMutation(internal.posts.markAudioDropped, { postId });
        if (!post.ownerChoice?.threadId && manual)
          await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, { businessId: post.businessId, kind: "ok", text: audioNote!, postId });
      }
      const label = plan.kind === "carousel" ? `carrossel de ${plan.imageUrls.length}` : plan.kind === "image" ? "foto" : "Reel";
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `Publicado no Instagram (${label})` });
      // Link do post no Instagram (melhor esforço: sem ele, o aviso sai sem link).
      const permalink =
        igMediaId && post.ownerChoice?.threadId
          ? await fetchJson<{ permalink?: string }>(
              `${base}/${encodeURIComponent(igMediaId)}?${new URLSearchParams({ fields: "permalink", access_token: pub.token })}`,
              {},
              15000,
              "Instagram",
            )
              .then((r) => r.permalink)
              .catch(() => undefined)
          : undefined;
      if (post.ownerChoice?.threadId) await tellOwner("publicado", { ...(permalink ? { permalink } : {}), ...(audioNote ? { note: audioNote } : {}) });
      // Feito sozinho (autonomia): entra no resumo do dia; quem pediu "avisa tudo" recebe na hora.
      else if (!manual) {
        const auto = `✅ Publiquei sozinho no Instagram: *“${post.title}”* (${label}).`;
        // A música que caiu é coisa para o dono saber mesmo sem o "avisa tudo" (aviso de OK, como antes):
        // T9: num aviso só, junto do "publiquei sozinho".
        await ctx.scheduler.runAfter(
          0,
          internal.messaging.notifyEvent,
          audioNote
            ? { businessId: post.businessId, kind: "ok", text: `${auto}\n${audioNote}`, postId }
            : { businessId: post.businessId, kind: "auto", text: auto },
        );
      }
    } catch (error) {
      const raw = corta((error as Error).message, 300);
      // M2: o dono lê o motivo traduzido (Posts, Hoje, chat); o erro cru fica só no log da execução.
      const message = instagramErrorText(raw);
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        status: "agendado",
        publishBlock: { reason: message, at: Date.now() },
      });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: raw });
      if (post.ownerChoice?.threadId) await tellOwner("falhou", { reason: corta(message, 200) }).catch(() => undefined);
      // M2: falha da autonomia (ninguém escolheu o horário) também avisa quem recebe os avisos.
      else
        await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
          businessId: post.businessId,
          kind: "ok",
          text: `⚠️ O post *“${post.title}”* não saiu no Instagram: ${message}. Ele continua agendado; veja em Posts.`,
          postId,
        });
    }
  },
});

const featuresOf = (p: Doc<"posts">): PostFeatures => ({
  id: p._id,
  format: p.format,
  audioKind: p.audio.kind,
  origin: p.origin,
  ctaChannel: p.cta.channel,
  hook: p.hook,
  scheduledFor: p.publishedAt ?? p.scheduledFor,
  takes: p.takes.length,
  principles: p.principles,
});

/** Coleta desempenho: Instagram Insights (real) ou simulação determinística rotulada. */
export const collectMetrics = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post || post.status !== "publicado") return;
    let metrics: Metrics & { source: "instagram" | "simulado"; views?: number };
    if (post.publishMode === "instagram") {
      // Post real nunca recebe número simulado: sem credencial, espera o próximo sync do Analytics.
      if (!post.igMediaId) return;
      const { business, rows } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
      const creds = await instagramCreds(rows as Rows, business).catch(() => null);
      if (!creds) return;
      const base = graphBase(creds.token);
      let m;
      try {
        m = parseMediaInsights(
          await fetchJson(
            `${base}/${post.igMediaId}/insights?${new URLSearchParams({ metric: MEDIA_METRICS.join(","), access_token: creds.token })}`,
            {},
            20000,
            "Instagram Insights",
          ),
        );
      } catch {
        // Sem insights (token sem permissão ou post muito novo): guarda o que é real e público —
        // curtidas e comentários — e o sync diário do Analytics completa depois.
        const raw = await fetchJson<RawMedia>(
          `${base}/${post.igMediaId}?${new URLSearchParams({ fields: "like_count,comments_count", access_token: creds.token })}`,
          {},
          15000,
          "Instagram",
        ).catch(() => null);
        if (raw) await ctx.runMutation(internal.posts.patchInternal, { postId, igBasic: { ...basicCounts(raw), collectedAt: Date.now() } });
        return;
      }
      metrics = {
        source: "instagram",
        reach: m.reach,
        likes: m.likes,
        comments: m.comments,
        saves: m.saves,
        shares: m.shares,
        views: m.views,
        whatsappClicks: post.metrics?.whatsappClicks ?? 0,
      };
    } else {
      // Só a demo simula número.
      const { business } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
      if (!business.isDemo) return;
      metrics = { source: "simulado", ...simulateMetrics(featuresOf(post as unknown as Doc<"posts">)) };
    }
    await ctx.runMutation(internal.posts.patchInternal, { postId, metrics: { ...metrics, collectedAt: Date.now() } });
  },
});

/** O que funcionou até agora — alimenta a Nina e aparece no Estúdio. */
export async function learningsForData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(60);

  // Horários que renderam no perfil real (Analytics do Instagram) — mesma regra usada pelo agendamento.
  const snapshot = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .first();
  const business = await ctx.db.get(businessId);
  const rows = await ctx.db
    .query("integrations")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const status = igStatus(business ? hasInstagram(rows, business) : false, snapshot);
  // Real (Instagram) e simulado (histórico da demo) separados: nunca somados nem comparados juntos.
  const summary = summarizeLearnings(
    posts
      // Negócio real: número simulado de antes não ensina nada à próxima legenda.
      .map((p) => ({ ...featuresOf(p), metrics: !business?.isDemo && p.metrics?.source === "simulado" ? undefined : p.metrics, igBasic: p.igBasic }))
      .filter((p) => p.metrics || p.igBasic),
    { accountReal: status === "real" && !!snapshot },
  );
  // Bloco principal: o real quando existe; senão o simulado (rotulado).
  // O simulado só é o principal quando não há dado real nenhum (showDemo).
  const primary = summary.real.measured || !summary.showDemo ? summary.real : summary.demo;
  const simulated = !summary.real.measured && summary.showDemo && summary.demo.measured > 0;
  return {
    bestHours: preferredHours(snapshot?.byHour),
    items: summary.items,
    itemsSource: summary.itemsSource,
    igStatus: status,
    igUsername: snapshot?.username ?? null,
    /** Motivo verdadeiro do rótulo "simulado" (não conectado ≠ conectado sem permissão de insights). */
    simulatedReason: simulatedReason(status, snapshot?.username),
    real: summary.real,
    realBasic: summary.realBasic,
    demo: summary.demo,
    showDemo: summary.showDemo,
    measured: primary.measured,
    simulated,
    avgEngagement: primary.avgEngagement,
    totalReach: primary.totalReach,
    whatsappClicks: primary.whatsappClicks,
    // Medido de verdade (link rastreado); nunca somado ao whatsappClicks acima, que pode ser simulado.
    // QA2: o mesmo número e a mesma janela do Hoje (todos os links, últimos 7 dias), não o total por post.
    realWhatsappClicks: (await clicksSince(ctx, businessId)).counted.length,
    realWhatsappClicksDays: CLICKS_WINDOW_DAYS,
  };
}

export const learningsFor = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => learningsForData(ctx, businessId),
});

// ---------------------------------------------------------------------------------------------
// F1 · Trava anti-promessa em duas etapas (lib/promiseGuard) e a saída do post bloqueado.
// ---------------------------------------------------------------------------------------------

const findingValidator = v.object({
  label: v.string(),
  sentence: v.string(),
  hard: v.boolean(),
  verdict: v.union(v.literal("inventada"), v.literal("verdadeira"), v.literal("duvidosa")),
  why: v.string(),
  source: v.union(v.literal("cadastro"), v.literal("canal"), v.literal("regra"), v.literal("juiz")),
});

export const promiseCacheGet = internalQuery({
  args: { businessId: v.id("businesses"), key: v.string() },
  handler: async (ctx, { businessId, key }): Promise<PromiseFinding[] | null> => {
    const row = await ctx.db
      .query("promiseChecks")
      .withIndex("by_business_key", (q) => q.eq("businessId", businessId).eq("key", key))
      .first();
    return row?.findings ?? null;
  },
});

export const promiseCacheSet = internalMutation({
  args: { businessId: v.id("businesses"), key: v.string(), findings: v.array(findingValidator) },
  handler: async (ctx, { businessId, key, findings }) => {
    const row = await ctx.db
      .query("promiseChecks")
      .withIndex("by_business_key", (q) => q.eq("businessId", businessId).eq("key", key))
      .first();
    if (row) await ctx.db.patch(row._id, { findings, createdAt: Date.now() });
    else await ctx.db.insert("promiseChecks", { businessId, key, findings, createdAt: Date.now() });
  },
});

/**
 * A trava, para actions (publicação, Nina, migração): regra → cadastro/canal → juiz LLM (só se sobrou
 * candidata que a regra bloquearia ou duvidaria). Juiz com cache por (texto, versão do perfil), sem
 * retry e com fallback para a regra: o publish nunca trava por causa do modelo.
 */
export async function checkPromises(
  ctx: ActionCtx,
  businessId: Id<"businesses">,
  text: string,
  profile: GuardProfile,
): Promise<PromiseCheck> {
  // QA2 P-02: item fora do cardápio vira dúvida ("Revise"), fora do cache e do juiz (é determinístico).
  const items = itemDoubts(text, profile);
  const done = (findings: PromiseFinding[], judged: boolean) => summarize([...findings, ...items], judged);
  const base = deterministicCheck(text, profile);
  if (!needsJudge(base) || !hasGemini()) return done(base, false);
  const key = cacheKey(text, profile);
  const cached = await ctx.runQuery(internal.posts.promiseCacheGet, { businessId, key });
  if (cached) return done(cached, true);
  const judged = await judgeWithGemini(text, base, profile);
  if (!judged) return done(base, false);
  await ctx.runMutation(internal.posts.promiseCacheSet, { businessId, key, findings: judged });
  return done(judged, true);
}

/** Bloqueio de promessa (novo ou da trava antiga, que só tinha o motivo). */
export const isPromiseBlocked = (post: Pick<Doc<"posts">, "status" | "publishBlock">): boolean =>
  post.status === "aprovacao" &&
  Boolean(post.publishBlock && (post.publishBlock.kind === "promessa" || isPromiseBlockReason(post.publishBlock.reason)));

export type PromiseVerdictNow = { reason: string; terms: Array<{ label: string; sentence: string }>; textKey: string; profileKey: string };

/**
 * A trava ANTES de aprovar (mutations/queries, sem LLM): o post publicaria agora ou seria bloqueado?
 * - bloqueio vigente (mesmo texto e mesmo perfil) continua valendo;
 * - texto ou perfil mudou (editou / cadastrou a oferta no app), ou bloqueio antigo só com o motivo: refaz;
 * - refazer = regra (cadastro + canal) e, havendo veredito do juiz em cache para (texto, perfil), ele decide.
 *   Sem cache vale a regra conservadora (a Nina já deixa o veredito em cache ao gerar o post).
 * "Publicar mesmo assim" para este texto: nunca bloqueia.
 */
export async function promiseVerdictNow(ctx: { db: QueryCtx["db"] }, post: Doc<"posts">): Promise<PromiseVerdictNow | null> {
  const text = publishTextOf(post);
  const tKey = textKey(text);
  if (post.promiseOverride?.textKey === tKey) return null;
  const business = await ctx.db.get(post.businessId);
  if (!business) return null;
  const knowledge = await ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .collect();
  const profile = guardProfileOf(business, knowledge);
  const pKey = profileVersion(profile);
  const block = post.publishBlock;
  if (block?.kind === "promessa" && block.textKey === tKey && block.profileKey === pKey && block.terms?.length)
    return { reason: block.reason, terms: block.terms, textKey: tKey, profileKey: pKey };
  let invented = deterministicCheck(text, profile).filter((f) => f.verdict === "inventada");
  if (!invented.length) return null;
  const cached = await ctx.db
    .query("promiseChecks")
    .withIndex("by_business_key", (q) => q.eq("businessId", post.businessId).eq("key", cacheKey(text, profile)))
    .first();
  if (cached) invented = cached.findings.filter((f) => f.verdict === "inventada");
  if (!invented.length) return null;
  return {
    reason: blockReason(invented),
    terms: invented.map((f) => ({ label: f.label, sentence: corta(f.sentence, 300) })),
    textKey: tKey,
    profileKey: pKey,
  };
}

export const promiseBlockApplies = async (ctx: { db: QueryCtx["db"] }, post: Doc<"posts">): Promise<boolean> =>
  (await promiseVerdictNow(ctx, post)) !== null;

/** Grava (ou limpa, se não vale mais) o bloqueio de promessa conforme a trava de agora. Devolve o veredito. */
export async function ensurePromiseBlock(ctx: MutationCtx, post: Doc<"posts">): Promise<PromiseVerdictNow | null> {
  const verdict = await promiseVerdictNow(ctx, post);
  const block = post.publishBlock;
  if (!verdict) {
    if (isPromiseBlocked(post)) await ctx.db.patch(post._id, { publishBlock: undefined });
    return null;
  }
  if (!(block?.kind === "promessa" && block.textKey === verdict.textKey && block.profileKey === verdict.profileKey && block.reason === verdict.reason))
    await ctx.db.patch(post._id, {
      publishBlock: { reason: verdict.reason, at: Date.now(), kind: "promessa", terms: verdict.terms, textKey: verdict.textKey, profileKey: verdict.profileKey },
    });
  return verdict;
}

/** Mensagem para quem tenta aprovar um post bloqueado por fora das 3 saídas (Estúdio, copiloto). */
export const blockedApproveMessage = (reason: string) =>
  `${reason.split(". ")[0]}. Use as opções do aviso: cadastrar como oferta, pedir à Nina para reescrever ou publicar mesmo assim.`;

/**
 * Grava o bloqueio e devolve se há o que avisar. Mesmo post + mesmo motivo + mesmo texto: mantém quem já
 * foi avisado (o aviso sai uma vez por post + motivo, ver claimBlockNotice).
 */
export const setPublishBlock = internalMutation({
  args: {
    postId: v.id("posts"),
    reason: v.string(),
    promise: v.optional(
      v.object({ terms: v.array(v.object({ label: v.string(), sentence: v.string() })), textKey: v.string(), profileKey: v.optional(v.string()) }),
    ),
  },
  handler: async (ctx, { postId, reason, promise }): Promise<boolean> => {
    const post = await ctx.db.get(postId);
    if (!post) return false;
    await ctx.db.patch(postId, {
      status: "aprovacao",
      publishBlock: {
        reason,
        at: Date.now(),
        ...(promise
          ? { kind: "promessa" as const, terms: promise.terms, textKey: promise.textKey, ...(promise.profileKey ? { profileKey: promise.profileKey } : {}) }
          : {}),
      },
    });
    return true;
  },
});

export const setPromiseReview = internalMutation({
  args: { postId: v.id("posts"), textKey: v.string(), notes: v.array(v.string()) },
  handler: async (ctx, { postId, textKey: key, notes }) => {
    await ctx.db.patch(postId, { promiseReview: notes.length ? { textKey: key, notes: notes.slice(0, 5), at: Date.now() } : undefined });
  },
});

/** Chave do bloqueio: post + motivo + texto (o mesmo bloqueio refeito por uma nova tentativa tem a mesma chave). */
export const blockKeyOf = (block: NonNullable<Doc<"posts">["publishBlock"]>) =>
  hashKey(`${block.reason}|${block.textKey ?? ""}|${block.profileKey ?? ""}`);

/** Marca que `who` recebeu o aviso deste bloqueio. true = primeira vez (manda); false = já recebeu (silêncio). */
export async function claimBlockNotice(ctx: MutationCtx, post: Doc<"posts">, who: string): Promise<boolean> {
  if (!post.publishBlock) return false;
  const key = `${blockKeyOf(post.publishBlock)}:${who}`;
  const fresh = (await ctx.db.get(post._id)) ?? post;
  if (fresh.blockNotices?.includes(key)) return false;
  await ctx.db.patch(post._id, { blockNotices: [...(fresh.blockNotices ?? []), key].slice(-40) });
  return true;
}

export const claimBlockNoticeInternal = internalMutation({
  args: { postId: v.id("posts"), who: v.string() },
  handler: async (ctx, { postId, who }): Promise<boolean> => {
    const post = await ctx.db.get(postId);
    return post ? claimBlockNotice(ctx, post, who) : false;
  },
});

/** Quem pediu a publicação (Telegram/WhatsApp/web): o aviso de bloqueio vai só para essa pessoa. */
export async function notePublishRequest(
  ctx: MutationCtx,
  postId: Id<"posts">,
  who: { userId?: Id<"users">; provider?: "whatsapp" | "telegram"; address?: string },
): Promise<void> {
  await ctx.db.patch(postId, {
    publishRequest: {
      at: Date.now(),
      ...(who.userId ? { userId: who.userId } : {}),
      ...(who.provider && who.address ? { provider: who.provider, address: who.address } : {}),
    },
  });
}

export type BlockAction = "oferta" | "reescrever" | "forcar" | "forcar_final";
export type BlockOutcome = { text: string; silent?: boolean; confirm?: boolean; ok?: boolean };

/** Trechos que bloquearam (bloqueio antigo sem `terms`: recalcula pela regra). */
async function blockedTerms(ctx: MutationCtx, post: Doc<"posts">): Promise<Array<{ label: string; sentence: string }>> {
  if (post.publishBlock?.terms?.length) return post.publishBlock.terms;
  const business = (await ctx.db.get(post.businessId))!;
  const knowledge = await ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
    .collect();
  return deterministicCheck(publishTextOf(post), guardProfileOf(business, knowledge))
    .filter((f) => f.verdict === "inventada")
    .map((f) => ({ label: f.label, sentence: f.sentence }));
}

/**
 * As 3 saídas do post bloqueado (Telegram, WhatsApp e Estúdio), idempotentes:
 * - oferta: cadastra o trecho como oferta na base de conhecimento e manda publicar;
 * - reescrever: a Nina reescreve o trecho (uma vez) e manda a prévia nova para quem pediu;
 * - forcar → forcar_final: "Publicar mesmo assim" (dono/gerente), com a 2ª confirmação; registra quem e quando.
 * Post que já não está bloqueado: silêncio (o resultado do 1º toque já foi mandado).
 */
export async function resolvePromiseBlockFor(
  ctx: MutationCtx,
  post: Doc<"posts">,
  tenant: { userId?: Id<"users">; role: Tenant["role"] },
  action: BlockAction,
  /** `release`: como o post segue depois de liberado (padrão: publica já). */
  via: { who: string; provider?: "whatsapp" | "telegram"; address?: string; release?: () => Promise<void> },
): Promise<BlockOutcome> {
  if (!isPromiseBlocked(post)) return { text: "Esse post não está mais bloqueado.", silent: true };
  const denied = (cap: Parameters<typeof can>[1], what: string): BlockOutcome | null =>
    can(tenant.role, cap) ? null : { text: `Seu papel não permite ${what}. Peça ao dono ou ao gerente.` };
  const release = async () => {
    await ctx.db.patch(post._id, { publishBlock: undefined });
    if (tenant.userId || via.address)
      await notePublishRequest(ctx, post._id, { userId: tenant.userId, provider: via.provider, address: via.address });
    if (via.release) await via.release();
    else await approvePost(ctx, (await ctx.db.get(post._id))!, { now: true });
  };
  const labels = (terms: Array<{ label: string }>) => [...new Set(terms.map((t) => `“${t.label}”`))].join(", ");
  switch (action) {
    case "oferta": {
      const no = denied("conhecimento_editar", "editar a base de conhecimento");
      if (no) return no;
      const terms = await blockedTerms(ctx, post);
      const text = offerTextOf(terms);
      if (!text) return { text: "Não achei o trecho para cadastrar. Edite o post no Estúdio." };
      const count = (
        await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
          .collect()
      ).length;
      if (count >= 40) return { text: "A base de conhecimento já tem 40 itens. Apague um no app e tente de novo." };
      await ctx.db.insert("knowledge", { businessId: post.businessId, kind: "oferta", text, createdAt: Date.now() });
      await release();
      return {
        ok: true,
        text: `Cadastrei ${labels(terms)} como oferta (“${text}”) e mandei publicar. Dá para editar na Base de conhecimento do negócio.`,
      };
    }
    case "reescrever": {
      const no = denied("conteudo_criar", "editar posts");
      if (no) return no;
      const block = post.publishBlock!;
      if (block.rewriteAt && Date.now() - block.rewriteAt < 10 * 60000) return { text: "A Nina já está reescrevendo esse post.", silent: true };
      await ctx.db.patch(post._id, { publishBlock: { ...block, rewriteAt: Date.now() } });
      await ctx.scheduler.runAfter(0, internal.nina.rewriteBlocked, {
        postId: post._id,
        ...(tenant.userId
          ? { notify: { userId: tenant.userId, ...(via.provider && via.address ? { provider: via.provider, address: via.address } : {}) } }
          : {}),
      });
      return { ok: true, text: "Pedi à Nina para reescrever o trecho sem a promessa. A prévia nova chega em instantes." };
    }
    case "forcar": {
      const no = denied("negocio_editar", "publicar passando por cima da trava");
      if (no) return no;
      if (!(await claimBlockNotice(ctx, post, `forcar:${via.who}`))) return { text: "", silent: true };
      return { confirm: true, text: "" };
    }
    case "forcar_final": {
      const no = denied("negocio_editar", "publicar passando por cima da trava");
      if (no) return no;
      if (!tenant.userId) return { text: "Entre na sua conta para publicar mesmo assim." };
      const key = post.publishBlock!.textKey ?? textKey(publishTextOf(post));
      await ctx.db.patch(post._id, { promiseOverride: { userId: tenant.userId, at: Date.now(), textKey: key, via: via.who } });
      await release();
      return { ok: true, text: "Publicando mesmo assim. Fica registrado que foi você, agora." };
    }
  }
}

// Estúdio: as 3 ações do card do post bloqueado ("forcar" aqui já é o 2º passo: o diálogo do site é a confirmação reforçada).
export const resolvePromiseBlock = postMutation({
  perm: "conteudo_publicar",
  args: { action: v.union(v.literal("oferta"), v.literal("reescrever"), v.literal("forcar")) },
  handler: async (ctx, { action }): Promise<BlockOutcome> => {
    assertPostVisible(ctx);
    return resolvePromiseBlockFor(ctx, ctx.doc, ctx.tenant, action === "forcar" ? "forcar_final" : action, {
      who: `web:${ctx.tenant.userId}`,
    });
  },
});

/**
 * Migração idempotente: reavalia com a trava nova os posts em aprovação com bloqueio de promessa e libera
 * os falsos positivos (tira o bloqueio; o post fica na fila para o dono aprovar, nunca publica sozinho).
 * `dryRun` só lista. Rodar de novo não muda nada.
 *   npx convex run --prod posts:reevaluatePromiseBlocks '{"dryRun": true}'   (depois sem dryRun)
 */
export const reevaluatePromiseBlocks = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }): Promise<{ checked: number; released: string[]; kept: string[] }> => {
    const blocked: Doc<"posts">[] = await ctx.runQuery(internal.posts.promiseBlockedPosts, {});
    const released: string[] = [];
    const kept: string[] = [];
    for (const post of blocked) {
      const { business, knowledge } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
      const text = publishTextOf(post);
      const check = await checkPromises(ctx, post.businessId, text, guardProfileOf(business, knowledge));
      const label = `${post.title} (${post._id})`;
      if (check.blocked.length) {
        kept.push(`${label}: ${check.blocked.map((f) => f.label).join(", ")}`);
        if (!dryRun)
          await ctx.runMutation(internal.posts.setPublishBlock, {
            postId: post._id,
            reason: blockReason(check.blocked),
            promise: {
              terms: check.blocked.map((f) => ({ label: f.label, sentence: corta(f.sentence, 300) })),
              textKey: textKey(text),
              profileKey: profileVersion(guardProfileOf(business, knowledge)),
            },
          });
        continue;
      }
      released.push(label);
      if (!dryRun) {
        await ctx.runMutation(internal.posts.clearPromiseBlock, { postId: post._id });
        await ctx.runMutation(internal.posts.setPromiseReview, { postId: post._id, textKey: textKey(text), notes: doubtNotes(check.doubts) });
      }
    }
    return { checked: blocked.length, released, kept };
  },
});

/**
 * T10 · manutenção idempotente: refaz os avisos "⚠️ Revise: o texto …" dos posts em aprovação da demo com
 * as travas atuais (promessa fora das ofertas; destaque citado sem mídia, já sem o falso positivo do
 * ingrediente). Os outros avisos (diário do dia, dúvidas, clichê) ficam como estão. Só mexe no texto do
 * aviso (os bloqueios de publicação são do posts:reevaluatePromiseBlocks). `dryRun` só lista. Idempotente.
 *   npx convex run --prod posts:recheckWarnings '{"dryRun": true}'   (depois sem dryRun)
 */
export const recheckWarnings = internalAction({
  args: { dryRun: v.optional(v.boolean()), businessId: v.optional(v.id("businesses")) },
  handler: async (
    ctx,
    { dryRun, businessId },
  ): Promise<{ checked: number; changed: Array<{ post: string; before: string; after: string }> }> => {
    const queue: Array<{ post: Doc<"posts">; mediaTexts: string[] }> = await ctx.runQuery(internal.posts.warningQueue, { businessId });
    const changed: Array<{ post: string; before: string; after: string }> = [];
    for (const { post, mediaTexts } of queue) {
      const { business, knowledge } = await ctx.runQuery(internal.posts.publishContext, { businessId: post.businessId });
      const profile = guardProfileOf(business, knowledge);
      const check = await checkPromises(ctx, post.businessId, publishTextOf(post), profile);
      const strict = [post.caption, post.hook, ...post.takes.map((t) => t.overlay), post.cta.text].flatMap((t) => strictFindings(t, profile));
      const promises = [...new Set([...check.blocked, ...strict].map((f) => f.label))];
      const fullText = `${post.caption} ${post.hook} ${post.takes.map((t) => t.overlay).join(" ")}`;
      const missingDishes = dishesWithoutMedia(fullText, business.menuHighlights, mediaTexts);
      // QA2: item fora do cardápio (catálogo + itens das fotos usadas) e dia da semana trocado também.
      const items = itemDoubts(publishTextOf(post), profile, mediaTexts).map((f) => f.label.replace(/^item fora do cardápio \((.*)\)$/, "$1"));
      const next = recheckRationale(post.rationale, {
        promises,
        missingDishes,
        unknownItems: unknownItemsWarning([...new Set(items)]),
        weekday: weekdayText(post, post.scheduledFor),
      });
      if (!next.changed) continue;
      changed.push({ post: `${post.title} (${post._id})`, before: corta(post.rationale, 300), after: corta(next.rationale, 300) });
      if (!dryRun) await ctx.runMutation(internal.posts.setRationale, { postId: post._id, rationale: next.rationale, expected: post.rationale });
    }
    return { checked: queue.length, changed };
  },
});

/** Posts em aprovação (da demo, ou do negócio pedido) com o texto das mídias usadas (descrição, tags, itens). */
export const warningQueue = internalQuery({
  args: { businessId: v.optional(v.id("businesses")) },
  handler: async (ctx, { businessId }): Promise<Array<{ post: Doc<"posts">; mediaTexts: string[] }>> => {
    const businesses = businessId
      ? [businessId]
      : (
          await ctx.db
            .query("businesses")
            .withIndex("by_demo", (q) => q.eq("isDemo", true))
            .collect()
        ).map((b) => b._id);
    const out: Array<{ post: Doc<"posts">; mediaTexts: string[] }> = [];
    for (const id of businesses) {
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const post of posts.filter((p) => p.status === "aprovacao")) {
        const media = await Promise.all(post.takes.map((t) => ctx.db.get(t.mediaId)));
        const mediaTexts = media
          .filter((m): m is Doc<"media"> => Boolean(m))
          .map((m) => `${m.description ?? ""} ${(m.tags ?? []).join(" ")} ${(m.dishes ?? []).join(" ")}`);
        out.push({ post, mediaTexts });
      }
    }
    return out;
  },
});

/** Grava o motivo refeito, só se ninguém mexeu nele no meio do caminho. */
export const setRationale = internalMutation({
  args: { postId: v.id("posts"), rationale: v.string(), expected: v.string() },
  handler: async (ctx, { postId, rationale, expected }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "aprovacao" || post.rationale !== expected) return false;
    await ctx.db.patch(postId, { rationale });
    return true;
  },
});

export const promiseBlockedPosts = internalQuery({
  args: {},
  handler: async (ctx): Promise<Doc<"posts">[]> => {
    const rows = await ctx.db
      .query("posts")
      .filter((q) => q.eq(q.field("status"), "aprovacao"))
      .take(2000);
    return rows.filter(isPromiseBlocked);
  },
});

export const clearPromiseBlock = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (post && isPromiseBlocked(post)) await ctx.db.patch(postId, { publishBlock: undefined });
  },
});
