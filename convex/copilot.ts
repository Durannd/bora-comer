// Copiloto Ravi: chat do dono com function calling (Gemini) sobre os dados do app.
// Leitura executa direto; escrita só vira proposta (cartão) e executa em confirmAction.
import { unprovenFacts } from "./lib/factGuard";
import { frasesDe, type Fato } from "./lib/ficha";
import { afirmacoesSemProva as conferirNaFicha, conferirFatos } from "./lib/juizDeFatos";
import { pautaClass } from "./lib/trendJudge";
import { activeCompetitors } from "./lib/demoScope";
import { GIFT_PROMISE } from "./lib/giftPromise";
import { LOOK_IDS } from "./lib/lookTypes";
import { LOOKS, nextLook, type LookId } from "./lib/looks";
import { musicDecision, type Mood } from "./lib/music";
import { applyMusicChoice } from "./music";
import { DEMO_BRAND_MESSAGE, patchBrandKit } from "./brand";
import { brandKitPrompt, colorsInText, completeColors, identityPatchFromArgs, identitySummary } from "./lib/brandKit";
import { ConvexError, v } from "convex/values";
import { getAuthSessionId } from "@convex-dev/auth/server";
import { threadInWebScope } from "./lib/threadScope";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import type { GenericDatabaseReader } from "convex/server";
import { listActions } from "./actions";
import { applyCatalogFact, bestCatalogMatch, listCatalog } from "./catalog";
import { createCheckoutForItem } from "./close";
import { isStoreMode, isStorefrontMotion, isStorefrontTemplate, storeModeOf, storeThemeOf, type StoreMode, type StorefrontMotion, type StorefrontTemplate, type StoreTheme } from "./lib/storefront";
import { formatBrl } from "./lib/catalog";
import { listData as listCompetitors } from "./competitors";
import { workSavedData } from "./impact";
import { listData as listInsights } from "./insights";
import { latestData as instagramLatest } from "./instagram";
import { preferredHours } from "./lib/instagram";
import { NICHE_TIMES, postingPlan } from "./lib/postingTimes";
import { formatSaved } from "../lib/counters";
import { openingHoursFromFacts } from "./lib/openingHours";
import { profileGaps, profileSavedValues, stateFromBusiness } from "./lib/onboardingProfile";
import { noDashes } from "./lib/writingStyle";
import { plural } from "../lib/plural";
import { integrationStatusList, type ConnectedRow } from "./integrations";
import { archiveKnowledge, listKnowledge } from "./knowledge";
import { listData as listCreators } from "./parcerias";
import { learningsForData, listData as listPosts, serverRenderConfigured } from "./posts";
import { createAiImage, generatedToday } from "./imageAi";
import {
  artRequestPolicy,
  dailyImageLimit,
  enhancePolicy,
  FACE_NOTICE,
  hasPeople,
  imageLimitMessage,
  originForNina,
  productTermsOf,
  searchMedia,
} from "./lib/imageAi";
import { recentData as recentRuns } from "./runs";
import { listSignals, signalStats } from "./signals";
import { listData as listTrends } from "./trends";
import { cacheFor, RADAR_SCOPE } from "./research";
import { latestData as veraLatest } from "./vera";
import { neverWentOut, NOT_ON_INSTAGRAM, RAVI_VOICE, raviOnly, raviText } from "./lib/ravi";
import { isBrandTopic, isOfferFact, isOneOffFix, isStandingRule, matchLearned } from "./lib/brandLearning";
import { brandFacts, learnedSource, learnFromFix, openTopic, talkPrompt } from "./brandTalk";
import { copilotErrorText, SEM_IA_AINDA_FAZ, semIa, sendWithFallback, GeminiError, type GeminiUsage, geminiJson, geminiKey, geminiUrl, hasGemini, isRetryable, logUsage } from "./lib/gemini";
import { conversaNaReserva, pedirReserva, temReserva } from "./lib/claude";
import { weekComparison, type StatsWithRatings as ReputationStats } from "./lib/stats";
import { liftLabel } from "./lib/learning";
import {
  annotatePromises,
  isExampleOrigin,
  buildFunctionDeclarations,
  toolPerm,
  toolsFor,
  compactJobs,
  compactRecentWork,
  dropFakeButtons,
  dropMarkupTags,
  dropPhantomProgress,
  dropPrematureDone,
  duplicatePostNotice,
  fixStrayDecimals,
  formatNumbersForModel,
  isSensitiveRequest,
  RECENT_DAYS,
  recentWorkLine,
  type RecentWorkInput,
  fairRatingComparison,
  MAX_OUTPUT_TOKENS,
  trimToLastSentence,
  dropPhantomCardMention,
  metricSource,
  parseSse,
  reviewsNotice,
  buildSystemPrompt,
  emptyAnswerFallback,
  ownerError,
  nextOpenDay,
  openingHoursNote,
  brtDay,
  appLink,
  isQueuedTool,
  asksEnhanceAndBackground,
  asksIdentityChange,
  batchFollowUp,
  identityDeniedReply,
  imageJobFailureText,
  photoFailurePostNote,
  brtIso,
  dropUnbackedDone,
  dropFailedClaims,
  dropFacebookFromNarration,
  reviseNote,
  isCancelText,
  okToPostHint,
  threadPostsLine,
  asksTrackedLink,
  writeErrorHint,
  importanceLabel,
  compactReviews,
  isWriteTool,
  libraryHint,
  MAX_INPUT_CHARS,
  MAX_ITERATIONS,
  operationalFactPlan,
  hasFactPrefix,
  type OperationalSaveTool,
  paginate,
  parseArgs,
  shouldSummarize,
  stripIds,
  short,
  summarizeResult,
  threadTitle,
  TOOL_NAMES,
  whenLabel,
  windowHistory,
  wrapUntrusted,
  type GeminiContent,
} from "./lib/copilot";
import { baseDoPost, escolherElogios, pedeAvaliacoes } from "./lib/provaSocial";
import { ESTILO, lerPedido, type Estilo } from "./lib/direcao";
import { renderInFlight } from "./lib/render";
import { contarMensagem, semPersonagem } from "./lib/limites";
import { consumeBudget, EMPTY_LIBRARY_MESSAGE, LIBRARY_ANALYZING_MESSAGE, libraryProblem } from "./lib/protect";
import { missingShots, usableMedia } from "./lib/gallery";
import {
  ambiguousBatchQuestion,
  ensureCardAsk,
  isBareConfirm,
  isBareNegative,
  isVagueMessage,
  lastTurnLine,
  NEGATIVE_ACK,
  PENDING_CARD_REMINDER,
  cardButtonsLabel,
  shownInText,
  type CardState,
} from "./lib/ambiguity";
import {
  authedMutation,
  docQuery,
  membershipOf,
  requireMember,
  tenantMutation,
  tenantQuery,
  type Role,
  type Tenant,
  visibleToViewer,
} from "./lib/tenancy";
import { insertVisibilityAction, startVisibility } from "./vera";
import {
  applyLook,
  approveWithChoice,
  blockedApproveMessage,
  ensurePromiseBlock,
  notePublishRequest,
  promiseVerdictNow,
  needsHandoff,
  publishIsSimulated,
  publishPostNow,
  rejectPost,
  reschedulePost,
  suggestedOnDay,
  suggestedSlot,
  businessHours,
  type ApprovalChoice,
} from "./posts";
import { storyOffer } from "./stories";
import { describeStory, executeStory, storiesNoPrompt } from "./storiesAvulsos";
import { STORY_PALAVRA } from "./lib/storyPedido";
import { SUGGESTIONS, suggestionsFor } from "./lib/suggestions";
import { ASK_WHEN_TEXT, brtHour, formatWhenBr, MAX_AHEAD_MS, MIN_LEAD_MS, parseWhenPtBr, whenRetryText, type WhenResult } from "./lib/schedule";
import { moveWorkOrder } from "./workOrders";
import { libraryRows, siteBase } from "./media";
import { ensureLinkForPost } from "./links";
import { inventedPromises } from "./lib/guards";
import { inviteMember } from "./team";
import { hasSecret } from "./ingest/credentials";
import {
  ASSIGNABLE_ROLES,
  can,
  CAPABILITY_LABEL,
  deniedMessage,
  normalizePhone,
  ROLE_CAPABILITIES,
  ROLE_INFO,
  type Role as PermRole,
} from "./lib/permissions";
import { profileTextFor } from "./businesses";
import { markApproved } from "./lib/approve";
import { accusatoryTerms, planPromises, publicReplyProblem } from "./lib/guards";
import { diaryFor, insertDiaryEntry } from "./diary";
import { diarySummary, MAX_DIARY_CHARS, mergeTags } from "./lib/diary";
import {
  addLearned,
  ARM_WINDOW_MS,
  AUTONOMY_LABEL,
  AUTONOMY_TYPES,
  autonomyTypeOfFormat,
  applyAutonomyChange,
  autoPublishFrom,
  batchLabel,
  canAutoExecute,
  STORY_TOOLS,
  clampHour,
  DEFAULT_DIGEST_HOUR,
  expandAutonomyTarget,
  irreversibleSummary,
  isIrreversible,
  isPostType,
  MAX_ACTIONS_PER_TURN,
  MODE_LABEL,
  prefsPromptLine,
  resolveAutonomy,
  retryDelayMs,
  shouldRetry,
  threadExpired,
  type Autonomy,
  type AutonomyMode,
  type AutonomyType,
  type PrefsRow,
} from "./lib/autonomy";
import { confirmDenied, telegramsOfMembership } from "./lib/telegramLinks";
import { isMessagingChannel, type Channel } from "./lib/messaging/types";
import { isPraise, needsYouSignal } from "./lib/triage";
// S1: jogo de cintura na escolha do formato.
import { dossieFor } from "./dossie";
import {
  ANOTHER_POST_PREFIX,
  anotherPostQuestion,
  applyCaptionEdit,
  asksAnotherPost,
  captionDiff,
  destructiveRewrite,
  explicitPostIntent,
  offTopicAck,
  dropSimulatedFollowers,
  POST_DECISION_TOOLS,
  refreshDishWarning,
  DIRECT_EDIT_TOOLS,
  dropToolTalk,
  acceptsFormatSuggestion,
  asksPublishNow,
  asksWhichPost,
  confusedAboutFormat,
  dropNumberAsk,
  formatDefaultPickText,
  formatReaskText,
  isYesNoQuestion,
  isChoiceQuestion,
  hashtagTargetMissing,
  swapFromQuestion,
  approveAsk,
  isApproveQuestion,
  isSoftApproval,
} from "./lib/chatGuards";
import { materializeThemedSlides, slidesDoRoteiro } from "./lib/freezeBrand";
import { applyPostEdit, pedeVisual, pickMedia, sceneIndex, sceneLayout, type EditablePost, type PostEdit } from "./lib/postEdit";
import {
  alternativeFormat,
  choiceButtons,
  FORMAT_NAME,
  formatUnspecified,
  insistsOnFormat,
  isPedidoFormato,
  PEDIDO_OF,
  parseFormatChoice,
  openSuggestionText,
  recommendFormat,
  suggestionText,
  temaSemFormato,
  type Biblioteca,
  type FormatChoice,
  characterFormat,
  skipsFormatQuestion,
} from "./lib/formatAdvice";
import { normalizeConfig } from "./lib/characterCatalog";
import { pickCharacter } from "./lib/reelCharacter";
import { argsDaLeitura, atalhoDe, LEITURAS, respostaDoAtalho, type Atalho } from "./lib/atalhos";
import { ABRIR_MAIS, cascata, ferramentasDo, grupoDe, linhaMedida, novaMedida, somaUso } from "./lib/ferramentasSobDemanda";
import { comparePeriods, findDates, helpFor, inventedNumbers, offerText, PERIODS, planHours, type Period } from "./lib/copilotTools";
import { findUndoTarget, runUndo, undoPlan } from "./lib/undo";
import { isSpecialHours, stillValid } from "./lib/validity";
import { isHoursFact } from "./lib/onboardingProfile";
import { corta, cut, isPlaceholderPhone } from "./lib/text";

type ToolCall = NonNullable<Doc<"chatMessages">["toolCalls"]>[number];
type PendingAction = NonNullable<Doc<"chatMessages">["pendingAction"]>;

// ---------- API pública ----------
// Conversas são do usuário dentro do negócio: nem outro convidado da demo, nem outro membro, as lê.
// A conversa é UMA para web e WhatsApp (a ativa: lib/autonomy.threadExpired); cada mensagem guarda o canal.

export const threads = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const webSessionId = await demoWebSession(ctx, ctx.tenant.business);
    if (webSessionId)
      return ctx.db
        .query("chatThreads")
        .withIndex("by_business_user_session", (q) =>
          q.eq("businessId", businessId).eq("userId", ctx.tenant.userId).eq("webSessionId", webSessionId),
        )
        .order("desc")
        .take(30);
    return ctx.db
      .query("chatThreads")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .order("desc")
      .take(30);
  },
});

/** A conversa ativa (a mesma do WhatsApp), ou null se a última já "esqueceu" (6 h parada ou 20 trocas). */
export const activeThread = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<Id<"chatThreads"> | null> => {
    const webSessionId = await demoWebSession(ctx, ctx.tenant.business);
    return (await activeThreadFor(ctx, businessId, ctx.tenant.userId, Date.now(), undefined, webSessionId))?._id ?? null;
  },
});

/**
 * Demo (conta compartilhada): a sessão de login de quem está na web, que separa as conversas de cada
 * visitante. Fora da demo, ou sem sessão (WhatsApp, Telegram, scheduler), undefined: vale a conversa do usuário.
 */
async function demoWebSession(ctx: QueryCtx | MutationCtx, business: Pick<Doc<"businesses">, "isDemo">): Promise<Id<"authSessions"> | undefined> {
  if (!business.isDemo) return undefined;
  const raw = await getAuthSessionId(ctx);
  return (raw && ctx.db.normalizeId("authSessions", raw)) || undefined;
}

export const messages = docQuery(
  "chatThreads",
  "threadId",
)({
  args: {},
  handler: async (ctx, { threadId }) => {
    if (ctx.doc.userId !== ctx.tenant.userId) throw new ConvexError("Conversa não encontrada.");
    if (!threadInWebScope(ctx.doc, await demoWebSession(ctx, ctx.tenant.business))) throw new ConvexError("Conversa não encontrada.");
    const rows = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(80);
    return rows.reverse().filter((m) => m.role !== "tool");
  },
});

export const send = tenantMutation({
  perm: "copiloto_usar",
  // newThread: botão "Nova conversa" (sem ele, a pergunta vai para a conversa ativa, a mesma do WhatsApp).
  args: { threadId: v.optional(v.id("chatThreads")), text: v.string(), newThread: v.optional(v.boolean()) },
  handler: async (
    ctx,
    { businessId, threadId, text, newThread },
  ): Promise<{ threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> =>
    startTurn(ctx, {
      businessId,
      userId: ctx.tenant.userId,
      threadId,
      text,
      channel: "web",
      newThread,
      webSessionId: await demoWebSession(ctx, ctx.tenant.business),
    }),
});

/**
 * Última conversa do usuário, de um escopo: sem `tgUserId`, a conversa única (web/WhatsApp/Telegram);
 * com ele (só demo), a conversa daquela conta do Telegram. Fora da demo nenhuma conversa tem escopo.
 */
async function lastThreadFor(
  ctx: QueryCtx | MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  tgUserId?: string,
  webSessionId?: Id<"authSessions">,
) {
  if (webSessionId)
    return ctx.db
      .query("chatThreads")
      .withIndex("by_business_user_session", (q) => q.eq("businessId", businessId).eq("userId", userId).eq("webSessionId", webSessionId))
      .order("desc")
      .first();
  // Sem sessão (WhatsApp, Telegram, avisos): nunca pega a conversa web de um visitante da demo.
  return ctx.db
    .query("chatThreads")
    .withIndex("by_business_user_tg", (q) => q.eq("businessId", businessId).eq("userId", userId).eq("tgUserId", tgUserId))
    .order("desc")
    .filter((q) => q.eq(q.field("webSessionId"), undefined))
    .first();
}

/** Última conversa do usuário no negócio (do escopo), se ainda vale (não passou 6 h parada nem 20 trocas). */
export async function activeThreadFor(
  ctx: QueryCtx | MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  now = Date.now(),
  tgUserId?: string,
  webSessionId?: Id<"authSessions">,
): Promise<Doc<"chatThreads"> | null> {
  const last = await lastThreadFor(ctx, businessId, userId, tgUserId, webSessionId);
  return last && !threadExpired(last, now) ? last : null;
}

/**
 * Abre a conversa nova herdando o resumo da anterior (o detalhe "esquece", o essencial fica). O resumo
 * herdado é refeito em segundo plano a partir das últimas mensagens da anterior (summarize → intoThreadId).
 */
export async function openThread(
  ctx: MutationCtx,
  args: {
    businessId: Id<"businesses">;
    userId: Id<"users">;
    title: string;
    channel?: Channel;
    now: number;
    tgUserId?: string;
    webSessionId?: Id<"authSessions">;
  },
): Promise<Id<"chatThreads">> {
  // Herda só do mesmo escopo (na demo, uma pessoa não herda o resumo da conversa de outra).
  const previous = await lastThreadFor(ctx, args.businessId, args.userId, args.tgUserId, args.webSessionId);
  const id = await ctx.db.insert("chatThreads", {
    businessId: args.businessId,
    userId: args.userId,
    title: args.title,
    createdAt: args.now,
    updatedAt: args.now,
    ...(isMessagingChannel(args.channel) ? { channel: args.channel } : {}),
    ...(args.tgUserId ? { tgUserId: args.tgUserId } : {}),
    ...(args.webSessionId ? { webSessionId: args.webSessionId } : {}),
    ...(previous ? { previousThreadId: previous._id, ...(previous.summary ? { summary: previous.summary } : {}) } : {}),
  });
  if (previous) await ctx.scheduler.runAfter(0, internal.copilot.summarize, { threadId: previous._id, intoThreadId: id });
  return id;
}

/**
 * Uma pergunta nova na conversa (web ou WhatsApp): usa a conversa ativa do usuário (ou a indicada, se
 * ainda vale), consome o orçamento e agenda `respond`. Quem chama já conferiu a membership.
 */
export async function startTurn(
  ctx: MutationCtx,
  args: {
    businessId: Id<"businesses">;
    userId: Id<"users">;
    threadId?: Id<"chatThreads">;
    text: string;
    channel?: Channel;
    phone?: string;
    telegramUserId?: string;
    /** Demo: a conversa é desta conta do Telegram (chatThreads.tgUserId). */
    threadTgUserId?: string;
    /** Demo na web: a conversa é desta sessão de login (chatThreads.webSessionId). */
    webSessionId?: Id<"authSessions">;
    newThread?: boolean;
  },
): Promise<{ threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> {
  const { businessId, userId, channel = "web" } = args;
  const clean = args.text.trim();
  if (!clean) throw new ConvexError("Escreva uma pergunta.");
  if (clean.length > MAX_INPUT_CHARS) throw new ConvexError(`Mensagem longa demais (máximo de ${MAX_INPUT_CHARS} caracteres).`);

  const now = Date.now();
  let thread: Doc<"chatThreads"> | null = null;
  if (args.threadId) {
    thread = await ctx.db.get(args.threadId);
    if (!thread || thread.businessId !== businessId || thread.userId !== userId) throw new ConvexError("Conversa não encontrada.");
    // Conversa antiga aberta na tela: a pergunta vai para a conversa ativa (a mesma do WhatsApp).
    if (threadExpired(thread, now)) thread = null;
    // Conversa de outro escopo (na demo, a de um Telegram): a pergunta vai para a conversa deste.
    else if (thread.tgUserId !== args.threadTgUserId) thread = null;
    // Demo na web: conversa de outro visitante (outra sessão) nunca recebe a pergunta.
    else if (!threadInWebScope(thread, args.webSessionId)) thread = null;
  }
  if (!thread && !args.newThread) thread = await activeThreadFor(ctx, businessId, userId, now, args.threadTgUserId, args.webSessionId);
  let id: Id<"chatThreads">;
  if (thread) {
    if (await threadBusy(ctx, thread._id, now)) throw new ConvexError("Ainda estou respondendo a última mensagem.");
    id = thread._id;
    await ctx.db.patch(id, { updatedAt: now, lastUserAt: now, userTurns: (thread.userTurns ?? 0) + 1 });
    // QA-T4: "deixa, cancela" com um cartão esperando cancela o cartão de verdade (o modelo responde em cima).
    if (isCancelText(clean)) await cancelOpenCard(ctx, thread, { channel, phone: args.phone, telegramUserId: args.telegramUserId });
  } else {
    id = await openThread(ctx, {
      businessId,
      userId,
      title: threadTitle(clean),
      channel,
      now,
      tgUserId: args.threadTgUserId,
      webSessionId: args.webSessionId,
    });
    await ctx.db.patch(id, { lastUserAt: now, userTurns: 1 });
  }
  await consumeBudget(ctx, businessId, 1);
  await contarMensagem(ctx, (await ctx.db.get(businessId))!);
  await ctx.db.insert("chatMessages", { threadId: id, role: "user", content: clean, status: "ok", createdAt: now, channel });
  const messageId = await ctx.db.insert("chatMessages", {
    threadId: id,
    role: "assistant",
    content: "",
    status: "gerando",
    toolCalls: [],
    createdAt: now + 1,
    channel,
    origin: {
      userId,
      ...(args.phone ? { phone: args.phone } : {}),
      ...(args.telegramUserId ? { telegramUserId: args.telegramUserId } : {}),
    },
  });
  await ctx.scheduler.runAfter(0, internal.copilot.respond, { messageId });
  return { threadId: id, messageId };
}

/**
 * Uma resposta ainda está sendo gerada nesta conversa? Olha as últimas mensagens (não só a última): o
 * aviso de um pedido que terminou pode entrar depois do "gerando" e não pode liberar uma resposta paralela.
 */
export async function threadBusy(ctx: QueryCtx | MutationCtx, threadId: Id<"chatThreads">, now = Date.now()): Promise<boolean> {
  const recent = await ctx.db
    .query("chatMessages")
    .withIndex("by_thread", (q) => q.eq("threadId", threadId))
    .order("desc")
    .take(6);
  return recent.some((m) => m.status === "gerando" && now - m.createdAt < 120000);
}

/** Canal de uma mensagem: o dela ou, nas antigas, o da conversa. */
export const channelOf = (msg: Pick<Doc<"chatMessages">, "channel">, thread: Pick<Doc<"chatThreads">, "channel"> | null) =>
  msg.channel ?? thread?.channel ?? "web";

/** Cada ferramenta exige uma capacidade do papel (convex/lib/permissions); conferida na proposta E na confirmação. */
function toolDenied(role: PermRole, tool: string): string | null {
  const perm = toolPerm(tool);
  return can(role, perm) ? null : deniedMessage(role, perm);
}

/** Ações pendentes de uma mensagem: o lote (pendingActions) ou, nas antigas, a única (pendingAction). */
export function actionsOf(msg: Pick<Doc<"chatMessages">, "pendingAction" | "pendingActions">): PendingAction[] {
  if (msg.pendingActions?.length) return msg.pendingActions;
  return msg.pendingAction ? [msg.pendingAction] : [];
}

/** `already`: o cartão já tinha sido resolvido (2º toque/callback repetido): o canal não responde nada. */
export type ConfirmResult = {
  ok: boolean;
  message: string;
  /** QA-C2 M2: só pedido (job na fila); o resultado chega depois em outra mensagem. */
  queued?: boolean;
  needsFinal?: boolean;
  batch?: boolean;
  already?: boolean;
  cancelled?: boolean;
};

/**
 * O dono confirma (ou recusa) a(s) ação(ões) proposta(s) pelo copiloto. Nunca lança depois de validar:
 * o resultado (ou o erro) fica gravado no próprio cartão e numa mensagem curta do assistente.
 * `final`: 2º toque das ações irreversíveis (o 1º só repete o resumo).
 */
export const confirmAction = authedMutation({
  args: { messageId: v.id("chatMessages"), accept: v.boolean(), final: v.optional(v.boolean()) },
  handler: async (ctx, { messageId, accept, final }): Promise<ConfirmResult> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    // Mesma resposta para "não existe" e "não é seu": a conversa é do usuário que a abriu.
    if (!msg || !thread || thread.userId !== ctx.userId) throw new ConvexError("Conversa não encontrada.");
    const tenant = await requireMember(ctx, thread.businessId);
    if (!threadInWebScope(thread, await demoWebSession(ctx, tenant.business))) throw new ConvexError("Conversa não encontrada.");
    return resolvePendingAction(ctx, { msg, thread, tenant, accept, final, channel: "web" });
  },
});

/** QA-T4: recusa o cartão ainda aberto da última resposta (o "cancela" por escrito). Nunca lança. */
async function cancelOpenCard(
  ctx: MutationCtx,
  thread: Doc<"chatThreads">,
  who: { channel: Channel; phone?: string; telegramUserId?: string },
): Promise<void> {
  const last = await ctx.db
    .query("chatMessages")
    .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
    .order("desc")
    .first();
  if (!last || last.role !== "assistant" || last.status !== "ok" || !actionsOf(last).some((a) => !a.outcome) || !thread.userId) return;
  const tenant = await membershipOf(ctx, thread.userId, thread.businessId);
  if (!tenant) return;
  try {
    await resolvePendingAction(ctx, { msg: last, thread, tenant, accept: false, ...who });
    // Os botões do cartão cancelado saem do Telegram (no WhatsApp o clique velho responde o estado).
    await ctx.scheduler.runAfter(0, internal.messaging.retireCards, { refs: [last._id] });
  } catch {
    // Cartão de outra pessoa/conta: fica como está (o modelo responde normalmente).
  }
}

/**
 * Confirma/recusa as ações pendentes de uma mensagem (web e WhatsApp). Quem chama já conferiu que a
 * conversa é de `tenant.userId` e que a membership vale; aqui confere que quem confirma é quem pediu
 * (mesmo usuário e, quando o pedido veio do WhatsApp e a confirmação também, o mesmo telefone).
 * Lote: executa cada ação em ordem; a falha de uma não impede as outras.
 */
export async function resolvePendingAction(
  ctx: MutationCtx,
  {
    msg,
    thread,
    tenant,
    accept,
    final,
    phone,
    telegramUserId,
    channel,
  }: {
    msg: Doc<"chatMessages">;
    thread: Doc<"chatThreads">;
    tenant: Tenant;
    accept: boolean;
    final?: boolean;
    phone?: string;
    telegramUserId?: string;
    channel: Channel;
  },
): Promise<ConfirmResult> {
  const messageId = msg._id;
  const items = actionsOf(msg);
  if (!items.length) throw new ConvexError("Não há ação pendente nesta mensagem.");
  if (msg.status === "gerando") throw new ConvexError("Espere eu terminar de responder para confirmar.");
  // Mesmo usuário + mesmo telefone/conta; na demo (usuário compartilhado), a MESMA conta do Telegram.
  const denied = confirmDenied(
    msg.origin,
    { userId: tenant.userId, channel, phone, telegramUserId },
    { demo: Boolean(tenant.business.isDemo), threadTgUserId: thread.tgUserId },
  );
  if (denied) throw new ConvexError(denied);
  if (items.every((i) => i.outcome)) {
    const failed = items.every((i) => i.outcome?.status === "erro");
    // QA-T4: cartão cancelado (botão ou "cancela" por escrito): o toque no ✅ antigo diz isso, sem silêncio.
    const cancelled = items.every((i) => i.outcome?.status === "recusada");
    return { ok: !failed, message: "Esta ação já foi resolvida.", already: true, ...(cancelled ? { cancelled } : {}) };
  }
  const now = Date.now();
  const open = items.map((item, index) => ({ item, index })).filter(({ item }) => !item.outcome);
  const batch = items.length > 1;

  // Irreversível (publicar agora, convidar, autonomia automática): o 1º toque repete o resumo e arma.
  if (accept && open.some(({ item }) => isIrreversible(item.tool, parseArgs(item.args)))) {
    const armed = msg.armedAt !== undefined && now - msg.armedAt < ARM_WINDOW_MS;
    if (!final || !armed) {
      await ctx.db.patch(messageId, { armedAt: now });
      return {
        ok: true,
        needsFinal: true,
        message: irreversibleSummary(
          open.map(({ item }) => item.label),
          open.every(({ item }) => item.tool === "definir_autonomia"),
        ),
      };
    }
  }

  const outcomes = new Map<number, { status: "confirmada" | "recusada" | "erro"; message: string }>();
  if (!accept) {
    for (const { index } of open) outcomes.set(index, { status: "recusada", message: "cancelada pelo dono" });
  } else {
    for (const { item, index } of open) {
      try {
        // Toda falha acontece ANTES da primeira escrita da ação (validação, trava, orçamento): capturar é seguro.
        const denied = toolDenied(tenant.role, item.tool);
        if (denied) throw new ConvexError(denied);
        const done = await executeWrite(ctx, tenant.businessId, tenant.role, item.tool, parseArgs(item.args), tenant.userId, thread._id, {
          channel,
          phone: phone ?? msg.origin?.phone,
          telegramUserId: telegramUserId ?? msg.origin?.telegramUserId,
        });
        const result = raviOnly(tenant.business) ? raviText(done) : done;
        outcomes.set(index, { status: "confirmada", message: result });
      } catch (error) {
        // QA-A: biblioteca vazia no Telegram/WhatsApp ensina a mandar as fotos ali mesmo (não "suba no Estúdio").
        // QA 30/11 (A5): o erro da revalidação traz a dica para o modelo ("…; pergunte para quando"): só o motivo.
        const data = String(error instanceof ConvexError ? error.data : "");
        const library = data === EMPTY_LIBRARY_MESSAGE || data === LIBRARY_ANALYZING_MESSAGE;
        const why = library ? data : ownerError(data);
        const reason =
          error instanceof ConvexError && why
            ? libraryHint(why, channel)
            : error instanceof ConvexError
              ? "Não consegui fazer isso agora, nada mudou."
              : "Não consegui concluir a ação agora. Tente de novo em instantes.";
        outcomes.set(index, { status: "erro", message: reason });
      }
    }
  }

  // Cartão: cada item com o próprio resultado; os chips das ferramentas na mesma ordem.
  const resolved = items.map((item, i) => {
    const o = outcomes.get(i);
    return o ? { ...item, outcome: { status: o.status, message: short(o.message, 200), at: now } } : item;
  });
  let waiting = 0;
  const calls = (msg.toolCalls ?? []).map((c) => {
    if (c.status !== "aguardando_confirmacao") return c;
    const i = waiting++;
    const o = outcomes.get(i);
    return o ? { ...c, status: o.status, resultSummary: short(o.message, 120) } : c;
  });
  const all = [...outcomes.values()];
  const okCount = all.filter((o) => o.status === "confirmada").length;
  const summary =
    all.length === 1
      ? all[0]
      : { status: okCount ? ("confirmada" as const) : all[0].status, message: `${okCount} de ${all.length} feitas` };
  await ctx.db.patch(messageId, {
    toolCalls: calls,
    ...(msg.pendingActions?.length ? { pendingActions: resolved } : {}),
    ...(msg.pendingAction
      ? { pendingAction: { ...msg.pendingAction, outcome: { status: summary.status, message: short(summary.message, 200), at: now } } }
      : {}),
    armedAt: undefined,
  });

  // Registro curto na conversa: o histórico (e o modelo, na próxima pergunta) sabe o que aconteceu.
  let followUp: string;
  let result: ConfirmResult;
  if (!accept) {
    followUp = "Cancelado.";
    result = { ok: true, message: "Ação cancelada." };
  } else if (!batch) {
    const o = all[0];
    const queued = o.status === "confirmada" && isQueuedTool(open[0].item.tool);
    followUp = o.status === "confirmada" ? `${queued ? "Pedi" : "Feito"}: ${o.message}.` : `Não deu: ${o.message}`;
    result = { ok: o.status === "confirmada", message: o.message, ...(queued ? { queued: true } : {}) };
  } else {
    // QA2-C N1: o que foi para a fila (Nina) é "⏳ Pedi", não "✅ Feito": o resultado chega depois.
    followUp = batchFollowUp(open.map(({ item, index }) => ({ tool: item.tool, ...outcomes.get(index)! })));
    result = { ok: okCount > 0, message: followUp, batch: true };
  }
  await ctx.db.insert("chatMessages", {
    threadId: thread._id,
    role: "assistant",
    content: followUp,
    status: "ok",
    createdAt: now,
    channel,
  });
  await ctx.db.patch(thread._id, { updatedAt: now });
  return result;
}

// ---------- P1: "quando publicar?" ao aprovar ----------

/** Expiração do "Quando?" (a próxima mensagem é lida como data/hora até lá). */
export const SCHEDULE_FLOW_MS = 30 * 60 * 1000;

/** Cartão "quando publicar?" (sem `quando`): o mesmo do copiloto e do botão Aprovar da prévia no canal. */
export function approvalChoiceCard(
  p: Pick<Doc<"posts">, "_id" | "title">,
  slot: { at: number; reason?: string },
  /** QA-T8 (L20): Reel sem vídeo; o aprovar gera o MP4 no servidor antes de publicar. */
  renderFirst = false,
) {
  return {
    label: `${renderFirst ? "Gerar o vídeo e aprovar" : "Aprovar"} “${short(p.title, 90)}”: quando publicar?\n\nHorário sugerido pela Nina: ${formatWhenBr(slot.at)}${slot.reason ? ` (${slot.reason})` : ""}${renderFirst ? "\n\nO vídeo é gerado no servidor em 1 a 2 minutos e o post só sai depois dele." : ""}`,
    args: { post_id: p._id, sugerido: slot.at, ...(slot.reason ? { motivo: slot.reason } : {}) } as Record<string, unknown>,
  };
}

/** Cartão de escolha: um único aprovar_post aberto, ainda sem `quando` (lib/messaging e o cartão da web). */
export function approvalChoiceOf(msg: Pick<Doc<"chatMessages">, "pendingAction" | "pendingActions">): {
  postId: string;
  suggestedAt?: number;
  reason?: string;
} | null {
  const items = actionsOf(msg);
  if (items.length !== 1 || items[0].tool !== "aprovar_post" || items[0].outcome) return null;
  const args = parseArgs(items[0].args);
  if (args.quando !== undefined) return null;
  return {
    postId: String(args.post_id),
    ...(typeof args.sugerido === "number" ? { suggestedAt: args.sugerido } : {}),
    ...(typeof args.motivo === "string" ? { reason: args.motivo } : {}),
  };
}

/**
 * O story no cartão de aprovação: o que ele diz e o argumento que vale na confirmação. `kept`: o cartão já foi mostrado
 * (só repete o que ele dizia). `off`: o dono pediu sem story.
 */
async function storyPart(
  ctx: Pick<QueryCtx, "db">,
  post: Doc<"posts">,
  at: number,
  o: { kept?: boolean; off?: boolean },
): Promise<{ text: string; args: { story?: true } }> {
  if (o.kept !== undefined) return { text: "", args: o.kept ? { story: true } : {} };
  const offer = o.off ? null : await storyOffer(ctx, post, at);
  if (!offer) return { text: "", args: {} };
  if (offer.decision.quando === "nao") return { text: offer.line, args: {} };
  return { text: `${offer.line} Se não quiser, cancele e me diga "sem story".`, args: { story: true } };
}

export type ApprovalChoiceKind = "agora" | "sugerido" | "agendar";

/**
 * Toque numa das 3 opções do cartão de aprovação (web, Telegram, WhatsApp). "Agora"/"No horário
 * sugerido": executam o cartão com essa escolha (resolvePendingAction: mesmas travas e registro).
 * "Agendar": fecha o cartão (um toque velho nele nunca publica depois) e pergunta "Quando?"; a próxima
 * mensagem da conversa é lida como data/hora (scheduleStep). Cartão já resolvido: `already` (silêncio),
 * nunca a mesma pergunta de novo.
 */
export async function resolveApprovalChoice(
  ctx: MutationCtx,
  args: {
    msg: Doc<"chatMessages">;
    thread: Doc<"chatThreads">;
    tenant: Tenant;
    choice: ApprovalChoiceKind;
    phone?: string;
    telegramUserId?: string;
    channel: Channel;
  },
): Promise<ConfirmResult & { ask?: boolean }> {
  const { msg, thread, tenant, choice, channel } = args;
  const items = actionsOf(msg);
  if (items.length && items.every((i) => i.outcome)) return { ok: true, message: "Esta ação já foi resolvida.", already: true };
  const card = approvalChoiceOf(msg);
  if (!card) throw new ConvexError("Esse botão não vale mais. Me diga por escrito o que você quer fazer.");
  if (msg.status === "gerando") throw new ConvexError("Espere eu terminar de responder para confirmar.");
  const denied = confirmDenied(
    msg.origin,
    { userId: tenant.userId, channel, phone: args.phone, telegramUserId: args.telegramUserId },
    { demo: Boolean(tenant.business.isDemo), threadTgUserId: thread.tgUserId },
  );
  if (denied) throw new ConvexError(denied);
  const roleDenied = toolDenied(tenant.role, "aprovar_post");
  if (roleDenied) throw new ConvexError(roleDenied);
  if (choice !== "agendar") {
    // A escolha entra no próprio cartão e ele é confirmado como qualquer outro.
    const withChoice = (a: PendingAction): PendingAction => ({ ...a, args: JSON.stringify({ ...parseArgs(a.args), quando: choice }) });
    await ctx.db.patch(msg._id, {
      ...(msg.pendingAction ? { pendingAction: withChoice(msg.pendingAction) } : {}),
      ...(msg.pendingActions?.length ? { pendingActions: msg.pendingActions.map(withChoice) } : {}),
    });
    const fresh = (await ctx.db.get(msg._id))!;
    return resolvePendingAction(ctx, { ...args, msg: fresh, accept: true });
  }
  const now = Date.now();
  const outcome = { status: "confirmada" as const, message: "você escolhe o horário", at: now };
  await ctx.db.patch(msg._id, {
    ...(msg.pendingAction ? { pendingAction: { ...msg.pendingAction, outcome } } : {}),
    ...(msg.pendingActions?.length ? { pendingActions: msg.pendingActions.map((a) => ({ ...a, outcome })) } : {}),
    toolCalls: (msg.toolCalls ?? []).map((c) =>
      c.status === "aguardando_confirmacao" ? { ...c, status: "confirmada" as const, resultSummary: "escolhendo o horário" } : c,
    ),
  });
  const postId = ctx.db.normalizeId("posts", card.postId);
  if (!postId) throw new ConvexError("Post não encontrado.");
  await ctx.db.patch(thread._id, { scheduleFlow: { postId, messageId: msg._id, expiresAt: now + SCHEDULE_FLOW_MS }, updatedAt: now });
  await ctx.db.insert("chatMessages", { threadId: thread._id, role: "assistant", content: ASK_WHEN_TEXT, status: "ok", createdAt: now, channel });
  return { ok: true, message: ASK_WHEN_TEXT, ask: true };
}

/** Web: as 3 opções do cartão de aprovação. */
export const chooseApproval = authedMutation({
  args: { messageId: v.id("chatMessages"), choice: v.union(v.literal("agora"), v.literal("sugerido"), v.literal("agendar")) },
  handler: async (ctx, { messageId, choice }): Promise<ConfirmResult & { ask?: boolean }> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    if (!msg || !thread || thread.userId !== ctx.userId) throw new ConvexError("Conversa não encontrada.");
    const tenant = await requireMember(ctx, thread.businessId);
    if (!threadInWebScope(thread, await demoWebSession(ctx, tenant.business))) throw new ConvexError("Conversa não encontrada.");
    return resolveApprovalChoice(ctx, { msg, thread, tenant, choice, channel: "web" });
  },
});

/** O que o passo do "Quando?" fez com a mensagem do dono (respond usa para responder sem o modelo). */
export type ScheduleStep =
  | { handled: false; askModel?: { text: string; nowLabel: string } }
  | { handled: true; content: string; pendingAction?: PendingAction };

/**
 * A conversa espera "Quando?" (scheduleFlow): lê a última mensagem do dono como data/hora.
 * - entendeu (ou "agora"/"sugerido"): cartão "Agendar para sex., 05/12, 19:00?" (confirma com ✅);
 * - passado, longe demais ou parece data mas não fechou: pede de novo dizendo o porquê (o estado
 *   segue; `modelIso`: a 2ª tentativa, do modelo, quando o parser não fechou);
 * - não parece data: sai do fluxo e a mensagem vai para o copiloto normal (o agendamento é esquecido).
 */
export async function scheduleStepHandler(
  ctx: MutationCtx,
  { messageId, modelIso, modelTried }: { messageId: Id<"chatMessages">; modelIso?: string; modelTried?: boolean },
): Promise<ScheduleStep> {
  const msg = await ctx.db.get(messageId);
  const thread = msg ? await ctx.db.get(msg.threadId) : null;
  const flow = thread?.scheduleFlow;
  if (!msg || !thread || !flow) return { handled: false };
  const now = Date.now();
  const clear = () => ctx.db.patch(thread._id, { scheduleFlow: undefined });
  const post = await ctx.db.get(flow.postId);
  if (flow.expiresAt < now || !post || post.businessId !== thread.businessId || (post.status !== "aprovacao" && post.status !== "agendado")) {
    await clear();
    return { handled: false };
  }
  const recent = await ctx.db
    .query("chatMessages")
    .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
    .order("desc")
    .take(4);
  const text = recent.find((m) => m.role === "user" && m.createdAt <= msg.createdAt)?.content ?? "";
  const slot = await suggestedSlot(ctx, post);
  let when = parseWhenPtBr(text, now, { defaultHour: brtHour(slot.at) });
  if (modelIso && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(modelIso)) when = whenOf(Date.parse(`${modelIso}:00-03:00`), 18) ?? when;
  if (when.kind === "nao_entendi") {
    if (!when.dateLike) {
      await clear();
      return { handled: false };
    }
    if (!modelTried) return { handled: false, askModel: { text, nowLabel: brtNowIso(now) } };
  }
  const title = `“${short(post.title, 90)}”`;
  const tool = post.status === "aprovacao" ? "aprovar_post" : "reagendar_post";
  // O cartão das 3 opções já falava de story? Então este, com o horário escolhido, também fala.
  const first = await ctx.db.get(flow.messageId);
  const withStory = tool === "aprovar_post" && Boolean(first && actionsOf(first).some((a) => parseArgs(a.args).story === true));
  const card = async (args: Record<string, unknown>, label: string, content: string, at: number): Promise<ScheduleStep> => {
    const extra = withStory ? await storyPart(ctx, post, at, {}) : { text: "", args: {} };
    return {
      handled: true,
      content: extra.text ? `${content}\n\n${extra.text}` : content,
      pendingAction: { tool, args: JSON.stringify({ post_id: post._id, ...args, ...extra.args }), label: extra.text ? `${label}. ${extra.text}` : label },
    };
  };
  // QA 30/11 (M10): dia sem hora com a casa fechada vai para o próximo dia aberto; hora explícita fora do
  // funcionamento só ganha o aviso (o dono escolheu).
  const hours = when.kind === "at" ? await businessHours(ctx, post.businessId) : null;
  let movedFrom: number | undefined;
  if (when.kind === "at" && !when.hasTime) {
    const open = nextOpenDay(when.at, hours);
    if (open !== when.at) movedFrom = when.at;
    const day = await suggestedOnDay(ctx, post, open);
    when = { ...when, at: day && day >= now + MIN_LEAD_MS ? day : open };
  }
  if (when.kind === "at") {
    await clear();
    const closed = openingHoursNote(when.at, hours, movedFrom);
    const label = `${tool === "aprovar_post" ? "Aprovar e agendar" : "Reagendar"} ${title} para ${formatWhenBr(when.at)}${closed}`;
    const note = closed || (when.hasTime ? "" : " (usei a hora do horário sugerido; se quiser outra, é só dizer)");
    return card({ quando: when.at }, label, `Agendar para ${formatWhenBr(when.at)}?${note}`, when.at);
  }
  if (when.kind === "sugerido" || (when.kind === "agora" && tool === "reagendar_post")) {
    await clear();
    if (tool === "reagendar_post")
      return {
        handled: true,
        content: `Combinado: ele continua agendado para ${formatWhenBr(post.scheduledFor)}. Para publicar já, me diga "publica agora".`,
      };
    return card(
      { quando: "sugerido" },
      `Aprovar e agendar ${title} no horário sugerido (${formatWhenBr(slot.at)})`,
      `No horário sugerido, então: ${formatWhenBr(slot.at)}${slot.reason ? ` (${slot.reason})` : ""}. Confirma?`,
      slot.at,
    );
  }
  if (when.kind === "agora") {
    await clear();
    return card({ quando: "agora" }, `Aprovar e publicar AGORA ${title}`, "Publicar agora, então?", now);
  }
  // Inválido ou não entendido (mesmo depois do modelo): pede de novo dizendo o porquê; o prazo renova.
  await ctx.db.patch(thread._id, { scheduleFlow: { ...flow, expiresAt: now + SCHEDULE_FLOW_MS } });
  return { handled: true, content: whenRetryText(when) };
}

export const scheduleStep = internalMutation({
  args: { messageId: v.id("chatMessages"), modelIso: v.optional(v.string()), modelTried: v.optional(v.boolean()) },
  handler: (ctx, args): Promise<ScheduleStep> => scheduleStepHandler(ctx, args),
});

/** "AAAA-MM-DDTHH:MM (dia da semana)" de agora, em Brasília: o modelo calcula a data a partir disso. */
function brtNowIso(now: number): string {
  const d = new Date(now - 3 * 3600000);
  const wd = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][d.getUTCDay()];
  return `${d.toISOString().slice(0, 16)} (${wd})`;
}

/** 2ª tentativa do "Quando?": o modelo converte o texto em AAAA-MM-DDTHH:MM (ou vazio). Nunca lança. */
async function modelWhen(text: string, nowLabel: string): Promise<string> {
  try {
    const out = await geminiJson<{ quando?: string }>({
      system: `[quando-publicar] Converta o pedido de horário de publicação em data e hora de Brasília. Agora é ${nowLabel}. Responda {"quando":"AAAA-MM-DDTHH:MM"}. Sem data concreta (feriado, depois do jogo, qualquer dia, mais pra frente): {"quando":""}, nunca invente. Sem hora: 18:00.`,
      parts: [{ text: corta(text, 300) }],
      schema: { type: "object", properties: { quando: { type: "string" } }, required: ["quando"] },
      temperature: 0,
      maxOutputTokens: 60,
      timeoutMs: 15000,
      retries: 0,
    });
    return typeof out.quando === "string" ? out.quando.trim() : "";
  } catch {
    return "";
  }
}

// ---------- Escrita (validação na proposta e execução na confirmação) ----------

const AGENTS = ["lia", "theo", "davi", "radar", "maya", "nina", "vera"] as const;
type AgentName = (typeof AGENTS)[number];
const AGENT_LABEL: Record<AgentName, string> = {
  lia: "Lia (escuta)",
  theo: "Theo (mercado)",
  davi: "Davi (diagnóstico)",
  radar: "Radar (tendências)",
  maya: "Maya (plano)",
  nina: "Nina (um post novo)",
  vera: "Vera (visibilidade em IA)",
};
const isAgent = (a: string): a is AgentName => (AGENTS as readonly string[]).includes(a);
/** Formato pedido no copiloto → formato do post (posts.format). */
const FORMAT_OF: Record<string, "reel" | "carrossel" | "foto" | undefined> = { reel: "reel", carrossel: "carrossel", post: "foto" };
/** S1: mídias PRONTAS que quem pediu enxerga, por tipo (o que a biblioteca permite fazer). */
const libraryOf = (media: Array<Pick<Doc<"media">, "kind" | "status" | "excluded">>): Biblioteca => {
  const ready = media.filter(usableMedia);
  return { images: ready.filter((m) => m.kind !== "video").length, videos: ready.filter((m) => m.kind === "video").length };
};
const KNOWLEDGE_LABEL: Record<string, string> = { oferta: "oferta", fato: "fato", nao_fazer: "o que nunca dizer", historia: "história" };

type DbReader = GenericDatabaseReader<DataModel>;

// ---------- Ravi Close: catálogo vivo e checkout (copiado do hackathon, na arquitetura da main) ----------

async function catalogRowsFor(db: DbReader, businessId: Id<"businesses">): Promise<Doc<"catalogItems">[]> {
  return db
    .query("catalogItems")
    .withIndex("by_business_updated", (q) => q.eq("businessId", businessId))
    .take(200);
}

/** Item do catálogo pelos argumentos do modelo: id exato ou o nome casado no servidor (nunca texto solto). */
async function catalogItemFromArgs(
  db: DbReader,
  businessId: Id<"businesses">,
  args: Record<string, unknown>,
): Promise<Doc<"catalogItems"> | null> {
  const rows = await catalogRowsFor(db, businessId);
  const rawId = typeof args.item_id === "string" ? args.item_id : "";
  const id = rawId ? db.normalizeId("catalogItems", rawId) : null;
  if (id) {
    const found = await db.get(id);
    if (found?.businessId === businessId) return found;
  }
  const name = typeof args.nome === "string" ? args.nome : "";
  return name ? bestCatalogMatch(rows, name) : null;
}

/** Reais em número do modelo → centavos; fora da faixa é erro legível, nunca correção silenciosa. */
function reaisToCents(value: unknown, label: string): number | undefined | { erro: string } {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 1000000) return { erro: `${label} inválido` };
  return Math.round(n * 100);
}

/** Começo do erro de Reel sem vídeo (aprovar/publicar): no canal vira a prévia que gera o vídeo (QA-A). */
const REEL_VIDEO_MISSING = "o vídeo do Reel ainda não foi gerado";
const REEL_RENDER_REQUESTED = "esse Reel ainda não tinha vídeo, então pedi para gerar agora";

/**
 * P1: `quando` do aprovar_post/reagendar_post → escolha. Número (já gravado no cartão), "agora",
 * "sugerido", ISO "AAAA-MM-DDTHH:MM" ou linguagem natural (lib/schedule.parseWhenPtBr). Vazio: null.
 */
function whenOf(raw: unknown, defaultHour: number): WhenResult | null {
  const now = Date.now();
  if (typeof raw === "number")
    return raw < now + MIN_LEAD_MS || raw > now + MAX_AHEAD_MS
      ? { kind: "invalido", reason: raw < now ? "passado" : "longe", at: raw }
      : { kind: "at", at: raw, hasTime: true };
  const q = typeof raw === "string" ? raw.trim() : "";
  if (!q) return null;
  if (q === "agora" || q === "sugerido") return { kind: q };
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(q)) return whenOf(Date.parse(`${q}:00-03:00`), defaultHour);
  return parseWhenPtBr(q, now, { defaultHour });
}

function whenError(w: WhenResult): string {
  if (w.kind === "invalido")
    return w.reason === "passado"
      ? "esse horário já passou; diga isso ao dono e pergunte outro (ex.: amanhã 19h)"
      : "dá para agendar só até 60 dias; pergunte uma data mais perto";
  return "não entendi o horário; chame aprovar_post SEM quando (o dono escolhe nos botões) ou use AAAA-MM-DDTHH:MM";
}

// ---------- QA-T6 · editar o post inteiro pela conversa ----------

/** Post publicado: o Instagram só deixa mudar a legenda, no app dele. Aqui: explica e oferece um novo. */
const PUBLISHED_EDIT_TEXT = (title: string) =>
  `O post “${title}” já foi publicado. Depois de publicado, o Instagram só deixa mudar a legenda, e isso é feito no próprio app do Instagram (por aqui eu não mexo no que já saiu). Se quiser, eu faço um post novo com essa mudança: é só me pedir.`;

const truthy = (v: unknown) => v === true || v === "true" || v === 1;

/** editar_post: aplica a mudança no post atual (lib/postEdit) e devolve o rótulo com o antes e depois. */
async function describePostEdit(
  db: DbReader,
  businessId: Id<"businesses">,
  userId: Id<"users"> | undefined,
  p: Doc<"posts">,
  args: Record<string, unknown>,
): Promise<{ label: string; args: Record<string, unknown>; type: null } | { erro: string; final?: boolean }> {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim() : "");
  if (!["rascunho", "aprovacao", "aprovado", "agendado"].includes(p.status)) return { erro: "esse post já saiu da fila" };
  const edit: PostEdit = {};
  if (s("onde")) edit.onde = s("onde");
  else if (typeof args.onde === "number") edit.onde = String(args.onde);
  if (typeof args.texto === "string") edit.texto = args.texto;
  if (truthy(args.tirar_texto)) edit.tirar_texto = true;
  if (s("titulo")) edit.titulo = s("titulo");
  if (s("hashtags_por")) edit.hashtags_por = s("hashtags_por");
  if (s("hashtags_tirar")) edit.hashtags_tirar = s("hashtags_tirar");
  if (s("chamada_canal")) edit.chamada_canal = s("chamada_canal");
  if (s("chamada_texto")) edit.chamada_texto = s("chamada_texto");
  const move = typeof args.mover_para === "number" ? args.mover_para : Number(s("mover_para")) || undefined;
  if (move) edit.mover_para = move;
  const swapWith = typeof args.trocar_com === "number" ? args.trocar_com : Number(s("trocar_com")) || undefined;
  if (swapWith) edit.trocar_com = swapWith;
  if (truthy(args.remover)) edit.remover = true;
  if (truthy(args.encurtar)) edit.encurtar = true;
  for (const k of ["destacar", "destaque_cor", "destaque_jeito", "aparencia"] as const) if (s(k)) edit[k] = corta(s(k), 80);
  if (truthy(args.tirar_destaque)) edit.tirar_destaque = true;
  // Chamada para um canal que o negócio não tem cadastrado: não promete um contato que não existe.
  if (edit.chamada_canal) {
    const business = await db.get(businessId);
    const ch = edit.chamada_canal.toLowerCase();
    const has = ch === "whatsapp" ? business?.ctas.whatsapp : ch === "ifood" ? business?.ctas.ifood : ch === "instagram" ? business?.ctas.instagram : true;
    if (!has) return { erro: `o negócio não tem ${ch === "ifood" ? "o link do iFood" : ch === "whatsapp" ? "WhatsApp" : "Instagram"} cadastrado; cadastre em Configurações ou escolha outro canal` };
  }
  // Foto por descrição: a galeria do negócio (com as regras do Estúdio: só mídia real, visível e liberada).
  const mediaIdArg = s("media_id");
  if (mediaIdArg || s("foto")) {
    const usable = (m: Doc<"media">) =>
      m.businessId === businessId &&
      m.status === "pronto" &&
      !m.excluded &&
      visibleToViewer(m.uploaderUserId, userId) &&
      (!m.uploaderUserId || m.uploaderUserId === p.createdByUserId);
    let chosen: Doc<"media"> | null = null;
    if (mediaIdArg) {
      const id = db.normalizeId("media", mediaIdArg);
      chosen = id ? await db.get(id) : null;
      if (!chosen || !usable(chosen)) return { erro: "essa foto não está na galeria deste negócio" };
    } else {
      const rows = (
        await db
          .query("media")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .order("desc")
          .take(300)
      ).filter(usable);
      const used = p.takes.map((t) => t.mediaId as string);
      const picked = pickMedia(s("foto"), rows.map((m) => ({ ...m, _id: m._id as string })), []);
      if ("erro" in picked) return { erro: picked.erro };
      chosen = rows.find((m) => m._id === picked.media._id) ?? null;
      if (chosen && used.includes(chosen._id) && sceneIndex(p, edit.onde) !== null) {
        const where = sceneIndex(p, edit.onde)!;
        const i = where === "capa" ? 0 : where;
        if (p.takes[i]?.mediaId === chosen._id) return { erro: "esse slide já usa essa foto" };
      }
    }
    if (!chosen) return { erro: "não achei essa foto na galeria" };
    if (p.format !== "reel" && chosen.kind === "video" && p.format === "foto") return { erro: "post de foto só usa foto (não vídeo)" };
    edit.mediaId = chosen._id;
    edit.mediaKind = chosen.kind;
    if (chosen.durationSec) edit.mediaSeconds = chosen.durationSec;
  }
  const base = pedeVisual(edit) && p.format !== "reel" && !p.slides?.length ? { ...p, ...(await slidesDoRoteiro(db, p)) } : p;
  const out = applyPostEdit(base as unknown as EditablePost, edit);
  if ("erro" in out) return { erro: out.erro };
  // Trava de promessa no texto novo da tela, do título e da chamada (a da legenda fica no editar_legenda).
  const newText = [out.patch.hook, out.patch.cta?.text, ...(out.patch.takes ?? []).map((t) => t.overlay), out.patch.caption]
    .filter((x): x is string => typeof x === "string")
    .join("\n");
  if (newText) {
    const promises = inventedPromises(newText, await profileTextFor(db, businessId));
    if (promises.length) return { erro: `o texto novo promete ${promises.join(", ")}, que não está nas ofertas cadastradas` };
  }
  const { onde, texto, tirar_texto, titulo, hashtags_por, hashtags_tirar, chamada_canal, chamada_texto, mover_para, trocar_com, remover, encurtar, destacar, destaque_cor, destaque_jeito, tirar_destaque, aparencia } = edit;
  const clean = Object.fromEntries(
    Object.entries({ onde, texto, tirar_texto, titulo, hashtags_por, hashtags_tirar, chamada_canal, chamada_texto, mover_para, trocar_com, remover, encurtar, destacar, destaque_cor, destaque_jeito, tirar_destaque, aparencia, media_id: edit.mediaId }).filter(
      ([, v]) => v !== undefined,
    ),
  );
  return { label: `Mudar “${short(p.title, 80)}”: ${out.changes.join("; ")}`, args: { post_id: p._id, ...clean }, type: null };
}

/** Confere a proposta contra o banco e devolve o rótulo construído pelo servidor (nunca texto do modelo). */
/**
 * I2: "melhora essa foto" / "faz uma arte de fundo". Produto sempre real: melhorar só foto real; arte nunca
 * do produto (pedido do produto vira as alternativas). Nunca roda sozinho pela autonomia (type null).
 */
async function describeImageAi(
  db: DbReader,
  businessId: Id<"businesses">,
  tool: "melhorar_foto" | "gerar_arte",
  s: (k: string) => string,
  userId: Id<"users"> | undefined,
): Promise<{ label: string; args: Record<string, unknown>; type: null } | { erro: string; final?: boolean }> {
  let post: Doc<"posts"> | null = null;
  let take: number | undefined;
  if (s("post_id")) {
    const pid = db.normalizeId("posts", s("post_id"));
    post = pid ? await db.get(pid) : null;
    if (!post || post.businessId !== businessId || !visibleToViewer(post.createdByUserId, userId))
      return { erro: "post não encontrado; use um id de posts_e_metricas" };
    if (!["rascunho", "aprovacao", "aprovado", "agendado"].includes(post.status))
      return { erro: "esse post já saiu da fila: a foto dele não muda mais", final: true };
    const where = sceneIndex(post, s("onde"));
    if (where === null) return { erro: `diga qual ${post.format === "reel" ? "cena" : "slide"} (de 1 a ${sceneLayout(post).count} ou "capa")` };
    take = where === "capa" ? 0 : where;
    if (!post.takes[take]) return { erro: "esse slide é a chamada, sem foto; escolha outro" };
  }
  const recent = (
    await db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200)
  ).filter((m) => visibleToViewer(m.uploaderUserId, userId));
  const business = await db.get(businessId);
  // QA-C2 M2: teto do dia conferido ANTES do cartão (só o que usa IA generativa: fundo e arte).
  const fundo = tool === "melhorar_foto" ? corta(s("fundo"), 200) : "";
  if (tool === "gerar_arte" || fundo) {
    const limit = dailyImageLimit(Boolean(business?.isDemo));
    if ((await generatedToday({ db }, businessId)) >= limit) return { erro: imageLimitMessage(Boolean(business?.isDemo), limit), final: true };
  }
  const where = post && take !== undefined ? ` e entra ${take === 0 ? "na capa" : `${post.format === "reel" ? "na cena" : "no slide"} ${take + 1}`} de “${short(post.title, 80)}”` : "";
  const postArgs = post && take !== undefined ? { post_id: post._id, onde: String(take + 1) } : {};
  if (tool === "melhorar_foto") {
    const id = s("media_id") ? db.normalizeId("media", s("media_id")) : null;
    if (s("media_id") && !id) return { erro: "foto não encontrada; use um id de midias_biblioteca" };
    const picked = id
      ? recent.find((m) => m._id === id) ?? null
      : post && take !== undefined
        ? (recent.find((m) => m._id === post.takes[take!].mediaId) ?? null)
        : // "Essa foto" = a última foto original (melhorar de novo a já melhorada só duplicava e cobrava outra vez).
          (recent.find((m) => m.kind === "image" && !m.derivation && !m.excluded) ?? null);
    const verdict = enhancePolicy(picked);
    if (!verdict.ok) return { erro: verdict.message, final: true };
    if (picked!.status === "erro") return { erro: "essa foto não abriu na análise; mande de novo que eu melhoro", final: true };
    if (picked!.status !== "pronto") return { erro: "a Nina ainda está olhando essa foto; peça de novo em um minuto", final: true };
    const what = short(picked!.description ?? picked!.filename, 80);
    // M7: foto com gente: o rosto não muda, mas o dono confere a autorização.
    const faces = hasPeople(picked!) ? ` ${FACE_NOTICE}` : "";
    if (fundo)
      return {
        label: `Trocar com IA o fundo da foto “${what}” por: ${short(fundo, 80)}. Depois eu confiro com a original e, se o produto ou o enquadramento mudar, descarto. Vira uma foto nova com o selo Fundo trocado por IA (a original fica)${where}.${faces}`,
        args: { media_id: picked!._id, fundo, ...postArgs },
        type: null,
      };
    return {
      label: `Ajustar luz, cor e nitidez da foto “${what}” (sem IA: mesma foto, mesmo enquadramento, produto igualzinho). Vira uma foto nova com o selo Luz e cor ajustadas (a original fica)${where}. Sem custo.${faces}`,
      args: { media_id: picked!._id, ...postArgs },
      type: null,
    };
  }
  const tema = corta(s("tema"), 300);
  // QA2-C N6: cardápio confirmado e o ainda "a confirmar" do perfil também travam.
  const terms = productTermsOf([...(business?.menuHighlights ?? []), ...(business?.profilePending?.menu ?? []), ...recent.flatMap((m) => m.dishes ?? [])]);
  const verdict = artRequestPolicy(tema, terms, (p) =>
    recent.some((m) => m.kind === "image" && m.derivation !== "arte_ia" && (m.dishes ?? []).some((d) => d.toLowerCase().includes(p.toLowerCase()))),
  );
  if (!verdict.ok) return { erro: verdict.message, final: true };
  return {
    label: `Gerar com IA uma arte de fundo${tema ? ` (“${short(tema, 80)}”)` : ""} com as cores e o estilo da casa, sem produto${where}.`,
    args: { ...(tema ? { tema } : {}), ...postArgs },
    type: null,
  };
}

const STORE_MODE_COPY: Record<StoreMode, string> = { venda: "vender online", vitrine: "só mostrar informações" };
const STORE_TEMPLATE_COPY: Record<StorefrontTemplate, string> = { balcao: "Balcão", editorial: "Editorial", vitrine: "Vitrine viva" };
const STORE_MOTION_COPY: Record<StorefrontMotion, string> = { minimo: "mínimo", suave: "suave", expressivo: "vivo" };

/** Trava de fatos na conversa: o que a IA quer escrever precisa vir do dono, do post ou do cadastro. */
async function afirmacoesSemProva(db: DbReader, businessId: Id<"businesses">, texto: string, ditos: string[]): Promise<string[]> {
  const b = await db.get(businessId);
  return unprovenFacts(texto, { texts: [...ditos, await profileTextFor(db, businessId), b?.niche ?? "", ...(b?.menuHighlights ?? [])], hasReviews: false });
}

const argsJsonDe = (args: unknown) => corta(JSON.stringify(args), 500);

/** Texto de post escrito na conversa: o que o dono não disse passa pela ficha antes de virar cartão. */
async function textoSemProva(ctx: ActionCtx, businessId: Id<"businesses">, history: Array<{ role: string; content: string }>, tool: string, args: Record<string, unknown>): Promise<string | null> {
  if ((tool !== "editar_legenda" && tool !== "editar_post") || !hasGemini() || typeof args.post_id !== "string") return null;
  const ditos = history.filter((m) => m.role === "user").slice(-6).map((m) => m.content);
  const novos = ["legenda", "trocar_por", "acrescentar", "texto", "titulo", "chamada_texto"]
    .flatMap((id) => (typeof args[id] === "string" ? [{ id, text: args[id] as string }] : []))
    .filter((p) => p.text.trim() && !ditos.some((d) => d.toLowerCase().includes(p.text.trim().toLowerCase())));
  if (!novos.length) return null;
  const post = await ctx.runQuery(internal.copilot.postParaConferir, { postId: args.post_id, businessId }).catch(() => null);
  if (!post) return null;
  const ficha: Fato[] = await ctx.runQuery(internal.fatos.daCasa, { businessId: post.businessId, mediaIds: post.takes.map((t) => t.mediaId) });
  const aprovadas = new Set(frasesDe([{ id: "a", text: [post.title, post.hook, post.caption, ...post.takes.map((t) => t.overlay)].join("\n") }]).map((f) => f.texto));
  const { erros, porIa } = await conferirNaFicha(novos, [...ficha, ...ditos.map((d, i) => ({ id: `P${i}`, texto: `O dono disse: ${corta(d, 400)}`, fonte: "dono" as const }))], { postAt: post.scheduledFor, aprovadas });
  // Sem a IA, quem decide é a trava do proposeWrite.
  return porIa && erros.length ? `o texto afirma ${erros.slice(0, 3).map((e) => e.afirma).join("; ")}, e nem o dono nem o cadastro dizem isso; escreva sem essa parte` : null;
}

export const postParaConferir = internalQuery({
  args: { postId: v.string(), businessId: v.id("businesses") },
  handler: async (ctx, { postId, businessId }) => {
    const id = ctx.db.normalizeId("posts", postId);
    const post = id ? await ctx.db.get(id) : null;
    return post?.businessId === businessId ? post : null;
  },
});

async function describeWrite(
  db: DbReader,
  businessId: Id<"businesses">,
  role: Role,
  tool: string,
  args: Record<string, unknown>,
  userId?: Id<"users">,
  /** QA-T5: a mensagem do dono, só na proposta (na confirmação o cartão já foi validado). */
  question?: string,
  /** Conversa da ação: só o "desfaz" precisa (acha o que foi feito nela). */
  threadId?: Id<"chatThreads">,
): Promise<{ label: string; args: Record<string, unknown>; type?: AutonomyType | null } | { erro: string; final?: boolean }> {
  const s = (k: string) => (typeof args[k] === "string" ? (args[k] as string).trim() : "");
  // Papel conferido na proposta E na confirmação (o modelo nunca escolhe o negócio nem o papel).
  const denied = toolDenied(role, tool);
  if (denied) return { erro: denied, final: true };
  switch (tool) {
    case "criar_story":
    case "mudar_story":
    case "aprovar_story":
    case "cancelar_story": {
      const tenant = userId ? await membershipOf({ db }, userId, businessId) : null;
      if (!tenant) return { erro: "entre na sua conta para mexer nos stories", final: true };
      return describeStory({ db }, tenant, tool, args, { question, thread: threadId ? await db.get(threadId) : null });
    }
    case "marcar_acao_feita": {
      const id = db.normalizeId("actions", s("acao_id"));
      const a = id ? await db.get(id) : null;
      if (!a || a.businessId !== businessId) return { erro: "ação não encontrada; use um id de plano_da_semana" };
      if (a.status === "feita") return { erro: "essa ação já está feita" };
      return { label: `Marcar como feita: “${short(a.title, 120)}”`, args: { acao_id: a._id } };
    }
    case "aprovar_resposta": {
      const id = db.normalizeId("signals", s("avaliacao_id"));
      const sig = id ? await db.get(id) : null;
      if (!sig || sig.businessId !== businessId || sig.competitorId)
        return { erro: "avaliação não encontrada; use um id de buscar_avaliacoes" };
      const text = corta(s("texto") || sig.replyDraft || "", 1200);
      if (!text) return { erro: "essa avaliação não tem rascunho; proponha o texto da resposta" };
      // Trava: resposta pública não promete o que não está nas ofertas nem julga ninguém (sem cartão).
      const profile = await profileTextFor(db, businessId);
      const problem = publicReplyProblem(text, profile);
      if (problem) return { erro: problem };
      // QA-T7 · C06: "a próxima é por nossa conta" (o dono pediu) passa, mas com o aviso no cartão e nunca
      // sozinha pela autonomia: é brinde que não está nas ofertas cadastradas.
      const gift = GIFT_PROMISE.exec(text)?.[0];
      const giftWarn = gift && !GIFT_PROMISE.test(profile) ? gift : undefined;
      return {
        label: `Aprovar resposta à avaliação ${sig.rating ? `${sig.rating}★ ` : ""}do ${sig.source}: “${short(sig.text, 90)}”\n\nResposta: ${text}${
          giftWarn ? `\n\n⚠️ A resposta promete um brinde (“${giftWarn}”) que não está nas suas ofertas cadastradas. Confira se vale mesmo antes de confirmar.` : ""
        }`,
        args: { avaliacao_id: sig._id, texto: text },
        // Elogio x o resto: a autonomia é por tipo (a trava acima já barrou promessa/tom acusatório).
        type: giftWarn ? null : isPraise(sig) ? "resposta_positiva" : "resposta_negativa",
      };
    }
    case "criar_rascunho_post": {
      const media = (
        await db
          .query("media")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).filter((m) => visibleToViewer(m.uploaderUserId, userId));
      const problem = libraryProblem({ total: media.length, ready: media.filter(usableMedia).length });
      if (problem) return { erro: problem, final: true };
      const out: Record<string, unknown> = {};
      let label = "Pedir à Nina um roteiro de post com a sua mídia real";
      if (s("tendencia_id")) {
        const id = db.normalizeId("trends", s("tendencia_id"));
        const t = id ? await db.get(id) : null;
        if (!t || t.businessId !== businessId) return { erro: "tendência não encontrada; use um id de tendencias" };
        out.tendencia_id = t._id;
        label += ` a partir da tendência “${short(t.label, 80)}”`;
      } else if (s("insight_id")) {
        const id = db.normalizeId("insights", s("insight_id"));
        const i = id ? await db.get(id) : null;
        if (!i || i.businessId !== businessId) return { erro: "insight não encontrado; use um id de insights" };
        out.insight_id = i._id;
        label += ` a partir do insight “${short(i.title, 80)}”`;
      }
      // Assunto que o dono pediu (vira o brief da Nina): sem ele, o pedido "genérico" de hoje vira repetição.
      const tema = corta(s("tema").replace(/\s+/g, " "), 200);
      if (tema) {
        out.tema = tema;
        label += `: “${tema}”`;
      }
      // Post a partir das avaliações: o servidor escolhe quais e o cartão mostra, antes de a Nina escrever.
      const idsDeAvaliacao = Array.isArray(args.avaliacoes) ? args.avaliacoes.filter((x): x is string => typeof x === "string").slice(0, 3) : [];
      if (idsDeAvaliacao.length || (!out.tendencia_id && !out.insight_id && (pedeAvaliacoes(tema) || pedeAvaliacoes(question)))) {
        const todas = await db
          .query("signals")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .order("desc")
          .take(200);
        const daCasa = todas.filter((a) => !a.competitorId);
        const fotosDaCasa = media.map((m) => `${m.description ?? ""} ${(m.dishes ?? []).join(" ")}`).join(" ");
        const base = idsDeAvaliacao.length
          ? daCasa.filter((a) => idsDeAvaliacao.includes(a._id))
          : escolherElogios(daCasa, `${tema} ${question ?? ""}`, fotosDaCasa);
        if (base.length) {
          out.avaliacoes = base.map((a) => a._id);
          out.avaliacoesTexto = baseDoPost(base);
          label = `Criar um post com o que os clientes elogiam. ${baseDoPost(base)}`;
        }
      }
      // Pedido detalhado (formato, fotos, objetivo, personagem): guardado em `extras` com os nomes que a
      // Nina aceita format, mediaIds e objetivo direto (runJob); o resto vai no brief.
      const extras: Record<string, unknown> = {};
      // Revalidação no clique: chegam os args já montados (com `extras`), e não os do modelo.
      const prev = args.extras && typeof args.extras === "object" ? (args.extras as Record<string, unknown>) : {};
      const prevText = (k: string) => (typeof prev[k] === "string" ? (prev[k] as string).trim() : "");
      const comPersonagem = args.com_personagem === true || prev.comPersonagem === true;
      if (comPersonagem) {
        const business = await db.get(businessId);
        const motivo = business && semPersonagem(business);
        if (motivo) return { erro: motivo, final: true };
      }
      // F13: o personagem só aparece em Reel. Sem formato (ou Reel) vai Reel direto, sem perguntar.
      const formato = s("formato") || prevText("formatoPedido") || (comPersonagem ? "reel" : "");
      if (formato === "story") return { erro: "story tem ferramenta própria: chame criar_story com o pedido do dono" };
      if (formato && !["reel", "carrossel", "post"].includes(formato)) return { erro: "formato inválido (reel, carrossel ou post)" };
      if (formato) {
        extras.formatoPedido = formato;
        if (FORMAT_OF[formato]) extras.format = FORMAT_OF[formato];
        label += ` · ${formato === "post" ? "post de foto" : formato}`;
      }
      const fotos = corta(s("fotos") ||
        (Array.isArray(prev.mediaIds) ? prev.mediaIds.filter((x) => typeof x === "string").join(" ") : "") ||
        prevText("fotosDescricao"), 400);
      if (fotos) {
        const visible = new Set(media.map((m) => m._id as string));
        const ids = fotos
          .split(/[\s,;]+/)
          .map((x) => db.normalizeId("media", x))
          .filter((x): x is Id<"media"> => Boolean(x) && visible.has(x as string));
        if (ids.length) {
          extras.mediaIds = [...new Set(ids)].slice(0, 10);
          label += ` · com ${ids.length} ${ids.length === 1 ? "foto escolhida" : "fotos escolhidas"}`;
        } else {
          extras.fotosDescricao = corta(fotos.replace(/\s+/g, " "), 200);
          label += ` · fotos: “${short(extras.fotosDescricao, 60)}”`;
        }
      }
      const objetivo = s("objetivo") || prevText("objetivo");
      if (objetivo && ["alcance", "engajamento", "venda"].includes(objetivo)) {
        extras.objetivo = objetivo;
        label += ` · objetivo: ${objetivo}`;
      }
      if (comPersonagem) {
        extras.comPersonagem = true;
        const fmt = characterFormat(formato);
        if (fmt.format) extras.format = fmt.format;
        // Personagem do Estúdio (desenhado pela plataforma, nunca foto): o citado ("o 4", "Seu Bora") ou o ativo.
        const chars = await db
          .query("characters")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .take(16);
        const cited = corta(s("personagem") || prevText("personagemCitado"), 60);
        if (cited) extras.personagemCitado = cited;
        const named = pickCharacter(
          chars.map((c) => ({ id: c._id as string, name: normalizeConfig(c.config).name, active: c.active })),
          [cited, tema].filter(Boolean).join(" "),
        );
        if (!named.pick) label += " · com o personagem (crie um em Posts → Personagem para ele aparecer)";
        else {
          if (named.named && !named.pick.active) extras.characterId = named.pick.id;
          label += named.missing
            ? ` · não achei o personagem ${named.missing}: vai o ativo, “${short(named.pick.name, 40)}”`
            : ` · com o personagem “${short(named.pick.name, 40)}”`;
        }
        if (fmt.aviso) label += `\n\n⚠️ ${fmt.aviso}`;
      }
      if (Object.keys(extras).length) out.extras = extras;
      // Já feito: roteiro da mesma tendência/insight nos últimos dias não vira outro cartão.
      const recentPosts = await db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", Date.now() - RECENT_DAYS * 86400000))
        .take(60);
      const dup = duplicatePostNotice(
        recentPosts
          .filter((p) => !p.createdByUserId || p.createdByUserId === userId)
          // Histórico de demonstração (seed, sem takes) não é roteiro da Nina.
          .map((p) => ({ ...p, history: p.takes.length === 0 })),
        { trendId: out.tendencia_id as string | undefined, insightId: out.insight_id as string | undefined, tema },
      );
      // Final: o aviso é a resposta ao dono (o modelo não improvisa "a Nina está finalizando").
      if (dup) return { erro: dup, final: true };
      // Só rascunho (vai para a fila de aprovação): roda sozinho se a autonomia do formato for automática.
      return { label, args: out, type: autonomyTypeOfFormat(extras.format as string | undefined) };
    }
    case "registrar_no_diario": {
      const texto = corta(s("texto").replace(/\s+/g, " "), MAX_DIARY_CHARS);
      if (!texto) return { erro: "texto vazio: anote só o que o dono contou" };
      return { label: `Anotar no diário de hoje: “${texto}”`, args: { texto } };
    }
    case "rodar_agente": {
      const agente = s("agente");
      if (!isAgent(agente)) return { erro: "agente inválido (lia, theo, davi, radar, maya, nina ou vera)" };
      if (agente === "nina") {
        const media = (
          await db
            .query("media")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect()
        ).filter((m) => visibleToViewer(m.uploaderUserId, userId));
        const problem = libraryProblem({ total: media.length, ready: media.filter(usableMedia).length });
        if (problem) return { erro: problem, final: true };
      }
      return { label: `Rodar agora: ${AGENT_LABEL[agente]}`, args: { agente } };
    }
    case "adicionar_conhecimento": {
      const tipo = s("tipo");
      const texto = corta(s("texto"), 240);
      if (!(tipo in KNOWLEDGE_LABEL)) return { erro: "tipo inválido (oferta, fato, nao_fazer, historia)" };
      if (!texto) return { erro: "texto vazio" };
      return { label: `Adicionar à base de conhecimento (${KNOWLEDGE_LABEL[tipo]}): “${texto}”`, args: { tipo, texto } };
    }
    case "atualizar_catalogo": {
      // Defesa em profundidade além da capacidade: convidado só mexe no catálogo da loja de demonstração
      // (membro convidado de negócio real não existe mais, mas o papel legado não pode virar brecha).
      if (role === "convidado" && !(await db.get(businessId))?.isDemo) return { erro: deniedMessage(role, "catalogo_editar"), final: true };
      const nome = corta(s("nome"), 90);
      if (!nome) return { erro: "nome do item vazio; pergunte qual item mudou" };
      const tipoRaw = s("tipo");
      const tipo = tipoRaw === "servico" ? "servico" : tipoRaw === "produto" ? "produto" : undefined;
      const disponibilidadeRaw = s("disponibilidade");
      const disponibilidade = ["disponivel", "acabou", "pausado"].includes(disponibilidadeRaw)
        ? (disponibilidadeRaw as "disponivel" | "acabou" | "pausado")
        : undefined;
      // Revalidação no clique: os args já montados trazem preco_centavos/sinal_centavos (não os *_reais
      // do modelo); os dois caminhos precisam produzir o mesmo cartão (tests/copilot-write-idempotence).
      const asReais = (cents: unknown) => (typeof cents === "number" ? cents / 100 : undefined);
      const preco = reaisToCents(args.preco_reais ?? asReais(args.preco_centavos), "preço");
      if (preco && typeof preco === "object") return { erro: preco.erro };
      const sinal = reaisToCents(args.sinal_reais ?? asReais(args.sinal_centavos), "sinal");
      if (sinal && typeof sinal === "object") return { erro: sinal.erro };
      const estoque = args.estoque === undefined ? undefined : Math.round(Number(args.estoque));
      if (estoque !== undefined && (!Number.isFinite(estoque) || estoque < 0 || estoque > 100000)) return { erro: "estoque inválido" };
      const descricao = corta(s("descricao"), 320) || undefined;
      const observacao = corta(s("observacao"), 240) || undefined;
      if (preco === undefined && sinal === undefined && estoque === undefined && !disponibilidade && !descricao)
        return { erro: "faltou o que mudou: preço, estoque, disponibilidade, sinal ou descrição; pergunte ao dono" };
      const existing = await catalogItemFromArgs(db, businessId, { nome });
      const out = {
        nome: existing?.name ?? nome,
        ...(tipo ? { tipo } : {}),
        ...(preco !== undefined ? { preco_centavos: preco } : {}),
        ...(sinal !== undefined ? { sinal_centavos: sinal } : {}),
        ...(estoque !== undefined ? { estoque } : {}),
        ...(disponibilidade ? { disponibilidade } : {}),
        ...(descricao ? { descricao } : {}),
        ...(observacao ? { observacao } : {}),
      };
      const changes = [
        preco !== undefined ? `preço ${formatBrl(preco)}` : "",
        sinal !== undefined ? `sinal ${formatBrl(sinal)}` : "",
        estoque !== undefined ? `estoque ${estoque}` : "",
        disponibilidade ? `disponibilidade ${disponibilidade === "disponivel" ? "disponível" : disponibilidade}` : "",
        descricao ? "descrição atualizada" : "",
      ].filter(Boolean);
      return { label: `${existing ? "Atualizar" : "Criar"} no catálogo: “${short(out.nome, 90)}” · ${changes.join("; ")}`, args: out };
    }
    case "configurar_loja": {
      if (role === "convidado" && !(await db.get(businessId))?.isDemo) return { erro: deniedMessage(role, "catalogo_editar"), final: true };
      const business = await db.get(businessId);
      if (!business) return { erro: "negócio não encontrado", final: true };
      const rawMode = s("modo");
      const rawTemplate = s("template");
      const rawMotion = s("movimento");
      if (!rawMode && !rawTemplate && !rawMotion) return { erro: "diga o que mudar: venda online, só informações, formato ou movimento" };
      if (rawMode && !isStoreMode(rawMode)) return { erro: "modo inválido (venda ou vitrine)" };
      if (rawTemplate && !isStorefrontTemplate(rawTemplate)) return { erro: "formato inválido (balcao, editorial ou vitrine)" };
      if (rawMotion && !isStorefrontMotion(rawMotion)) return { erro: "movimento inválido (minimo, suave ou expressivo)" };
      const currentMode = storeModeOf(business);
      const currentTheme = storeThemeOf(business);
      const out: Record<string, unknown> = {
        antes_modo: currentMode,
        antes_template: currentTheme.template,
        antes_movimento: currentTheme.motion,
      };
      const changes: string[] = [];
      if (rawMode && rawMode !== currentMode) {
        out.modo = rawMode;
        changes.push(rawMode === "venda" ? "voltar a vender online" : "parar de cobrar online e só mostrar informações");
      }
      if (rawTemplate && rawTemplate !== currentTheme.template) {
        out.template = rawTemplate;
        changes.push(`formato ${STORE_TEMPLATE_COPY[rawTemplate as StorefrontTemplate]}`);
      }
      if (rawMotion && rawMotion !== currentTheme.motion) {
        out.movimento = rawMotion;
        changes.push(`movimento ${STORE_MOTION_COPY[rawMotion as StorefrontMotion]}`);
      }
      if (!changes.length) return { erro: "a página da loja já está assim", final: true };
      const warnings: string[] = [];
      if (out.modo === "vitrine") warnings.push("Os clientes continuam vendo cardápio e informações, mas não fecham pagamento online.");
      if (out.modo === "venda" && !business.salesWallet) warnings.push("Para receber, ainda falta conectar a carteira em Vendas.");
      if (business.storeActive !== true) warnings.push("A página continua fechada; para abrir, use a tela Vendas.");
      return {
        label: `Configurar a página da loja: ${changes.join("; ")}${warnings.length ? "\n\n" + warnings.join("\n") : ""}`,
        args: out,
      };
    }
    case "criar_checkout": {
      if (role === "convidado" && !(await db.get(businessId))?.isDemo) return { erro: deniedMessage(role, "catalogo_editar"), final: true };
      const item = await catalogItemFromArgs(db, businessId, args);
      if (!item) return { erro: "item não encontrado; consulte catalogo_vivo e use o nome ou id retornado" };
      if (!item.active || item.availability !== "disponivel") return { erro: `“${item.name}” não está disponível agora` };
      if (!item.priceCents) return { erro: `“${item.name}” está sem preço cadastrado` };
      const business = await db.get(businessId);
      if (storeModeOf(business) === "vitrine") return { erro: "a página está no modo só informações; peça para voltar a vender online antes de criar link de pagamento", final: true };
      if (!business?.salesWallet) return { erro: "a carteira Solana do negócio ainda não está conectada em Vendas", final: true };
      const quantidade = Math.max(1, Math.min(20, Math.round(Number(args.quantidade ?? 1))));
      if (item.stockQuantity !== undefined && item.stockQuantity < quantidade) return { erro: `estoque insuficiente: restam ${item.stockQuantity}` };
      const cobranca = args.cobranca === "sinal" && item.depositCents ? "sinal" : "total";
      const origem = corta(s("origem"), 40) || "copiloto";
      const cents = cobranca === "sinal" ? item.depositCents! * quantidade : item.priceCents * quantidade;
      return {
        label: `Criar link de pagamento de ${quantidade} × “${short(item.name, 80)}” por ${formatBrl(cents)} em ${business.salesWallet.token ?? "USDC"} na Solana`,
        args: { item_id: item._id, quantidade, cobranca, origem },
      };
    }
    case "adicionar_ao_plano": {
      const id = db.normalizeId("visibilityRuns", s("medicao_id"));
      const run = id ? await db.get(id) : null;
      const indice = Number(args.indice);
      const rec = run?.recommendations?.[indice];
      if (!run || run.businessId !== businessId || !rec)
        return { erro: "recomendação não encontrada; use medicao_id e indice de visibilidade_ia" };
      if (rec.addedToPlan) return { erro: "essa recomendação já está no plano" };
      const kind = rec.owner === "nina" ? "conteudo" : rec.owner === "lia" ? "reputacao" : "operacional";
      const promises = planPromises({ kind, title: rec.title, detail: rec.detail }, await profileTextFor(db, businessId));
      if (promises.length)
        return {
          erro: `a recomendação promete ${promises.join(", ")}, que não está nas ofertas cadastradas; sugira cadastrar a oferta em Negócio antes`,
        };
      const tone = accusatoryTerms(`${rec.title} ${rec.detail}`);
      if (tone.length) return { erro: `a recomendação tem tom acusatório (${tone.join(", ")}); não dá para colocar no plano assim` };
      return { label: `Colocar no plano da semana: “${short(rec.title, 120)}”`, args: { medicao_id: run._id, indice } };
    }
    case "melhorar_foto":
    case "gerar_arte":
      return describeImageAi(db, businessId, tool, s, userId);
    case "aprovar_post":
    case "publicar_agora":
    case "rejeitar_post":
    case "editar_legenda":
    case "mudar_estilo":
    case "trocar_musica":
    case "reagendar_post":
    case "editar_post":
    case "mudar_formato":
    case "refazer_cena":
    case "refazer_video":
    case "gerar_link_whatsapp": {
      const pid = db.normalizeId("posts", s("post_id"));
      const p = pid ? await db.get(pid) : null;
      if (!p || p.businessId !== businessId || !visibleToViewer(p.createdByUserId, userId))
        return { erro: "post não encontrado; use um id de posts_e_metricas" };
      const title = `“${short(p.title, 90)}”`;
      const reelNotReady = p.format === "reel" && (p.render.status !== "pronto" || !p.render.url);
      if (tool === "aprovar_post") {
        // Pronto para guardar e o Instagram conectado depois: aprovar de novo, agora para publicar.
        const again = p.status === "aprovado" && !(await handoffOf(db, businessId));
        if (p.status !== "aprovacao" && !again)
          // QA 30/11 (A5): o status em texto de dono (este erro chega ao "Não deu:" do cartão).
          return {
            erro:
              p.status === "agendado"
                ? `esse post já foi aprovado e está agendado para ${formatWhenBr(p.scheduledFor)}`
                : p.status === "aprovado"
                  ? "esse post já está pronto para o dono postar; para eu postar, ele precisa conectar o Instagram"
                  : neverWentOut(p)
                    ? `${NOT_ON_INSTAGRAM}; ofereça conectar o Instagram ou mandar a foto e o texto para ele postar`
                  : `esse post não está aguardando aprovação (status: ${p.status})`,
          };
        // F2a (L20): no canal, a prévia gera o MP4 (abaixo); no site, o Aprovar de Posts já gera o vídeo e agenda.
        // QA-T8: com o render do servidor, o cartão do chat também ("Gerar o vídeo e aprovar"): na proposta só
        // com gerar_video (o site pede; o canal manda a prévia); na confirmação o cartão já foi validado.
        const renderOnApprove = reelNotReady && serverRenderConfigured() && (question === undefined || truthy(args.gerar_video));
        const renderArgs = renderOnApprove ? { gerar_video: true } : {};
        const verb = renderOnApprove ? "Gerar o vídeo e aprovar" : "Aprovar";
        if (reelNotReady && !renderOnApprove)
          return {
            erro: serverRenderConfigured()
              ? `${REEL_VIDEO_MISSING}: em Posts, toque em Aprovar no Reel que eu gero o vídeo e deixo agendado`
              : `${REEL_VIDEO_MISSING}: abra o Estúdio e clique em Gerar vídeo antes de aprovar`,
          };
        // QA-F1: bloqueado pela trava anti-promessa: aprovar de novo só repetiria o bloqueio.
        const verdict = await promiseVerdictNow({ db }, p);
        if (verdict) return { erro: blockedApproveMessage(verdict.reason) };
        // P1: sem `quando`, o cartão PERGUNTA (Publicar agora / Agendar / No horário sugerido); com `quando`
        // (o dono já disse), é um cartão de confirmação daquele horário.
        const slot = await suggestedSlot({ db }, p);
        const type = autonomyTypeOfFormat(p.format);
        // Negócio real sem Instagram: não existe "quando publicar"; o OK entrega a foto e o texto ao dono.
        if (await handoffOf(db, businessId))
          return { label: `Aprovar ${title}: eu te mando a foto e o texto para você postar`, args: { post_id: p._id, quando: "sugerido" }, type };
        let when = whenOf(args.quando, brtHour(slot.at));
        // Na confirmação vale o que o cartão mostrou: cartão de antes do story continua sem story.
        const story = (at: number) => storyPart({ db }, p, at, question === undefined ? { kept: args.story === true } : { off: truthy(args.sem_story) });
        if (!when) {
          const card = approvalChoiceCard(p, slot, renderOnApprove);
          const extra = await story(slot.at);
          const other = extra.text ? " Se você mudar o horário do post, eu escolho a hora do story de novo." : "";
          return { label: `${card.label}${extra.text ? `\n\n${extra.text}${other}` : ""}`, args: { ...card.args, ...renderArgs, ...extra.args }, type };
        }
        // "amanhã" sem hora: o horário sugerido daquele dia (mesmo critério do botão sugerido).
        // QA 30/11 (M10): dia sem hora em que a casa não abre vai para o próximo dia aberto (e o cartão diz).
        const hours = when.kind === "at" ? await businessHours({ db }, businessId) : null;
        let movedFrom: number | undefined;
        if (when.kind === "at" && !when.hasTime) {
          const day = nextOpenDay(when.at, hours);
          if (day !== when.at) movedFrom = when.at;
          when = { ...when, at: (await suggestedOnDay({ db }, p, day)) ?? day };
        }
        const extra = await story(when.kind === "at" ? when.at : when.kind === "agora" ? Date.now() : slot.at);
        const more = extra.text ? `. ${extra.text}` : "";
        if (when.kind === "agora")
          // "Agora" nunca roda sozinho pela autonomia: o dono confirma com um toque.
          return { label: `${verb} e publicar AGORA ${title}${more}`, args: { post_id: p._id, quando: "agora", ...renderArgs, ...extra.args }, type: null };
        if (when.kind === "sugerido")
          return {
            label: `${verb} e agendar ${title} no horário sugerido (${formatWhenBr(slot.at)})${more}`,
            args: { post_id: p._id, quando: "sugerido", ...renderArgs, ...extra.args },
            type,
          };
        if (when.kind === "at")
          return {
            label: `${verb} e agendar ${title} para ${formatWhenBr(when.at)}${openingHoursNote(when.at, hours, movedFrom) || (when.hasTime ? "" : " (a hora do horário sugerido)")}${more}`,
            args: { post_id: p._id, quando: when.at, ...renderArgs, ...extra.args },
            type,
          };
        return { erro: whenError(when) };
      }
      if (tool === "publicar_agora") {
        if (p.status !== "agendado") return { erro: "só dá para publicar agora um post já aprovado (agendado)" };
        if (reelNotReady) return { erro: `${REEL_VIDEO_MISSING}: gere no Estúdio primeiro` };
        // QA-T5: antecipar tira o post da Agenda: o cartão cita o horário que ele perde.
        const lost = p.scheduledFor > Date.now() + 5 * 60000 ? ` (em vez de ${formatWhenBr(p.scheduledFor)}: ele sai da Agenda)` : "";
        return { label: `Publicar AGORA no Instagram (não dá para desfazer): ${title}${lost}`, args: { post_id: p._id } };
      }
      if (tool === "rejeitar_post") {
        if (p.status === "publicado") return { erro: "esse post já foi publicado; para tirar do ar, apague no app do Instagram", final: true };
        if (p.status === "publicando") return { erro: "esse post está saindo agora no Instagram", final: true };
        if (p.status !== "aprovacao" && p.status !== "agendado" && p.status !== "aprovado") return { erro: "esse post não está na fila" };
        if (p.status === "agendado" && truthy(args.voltar_para_fila))
          return { label: `Tirar ${title} da agenda (${formatWhenBr(p.scheduledFor)}): ele volta a esperar o seu OK`, args: { post_id: p._id, voltar_para_fila: true } };
        if (p.status === "agendado") return { label: `Cancelar o post ${title}, que ia sair ${formatWhenBr(p.scheduledFor)}`, args: { post_id: p._id } };
        return { label: `Rejeitar o post ${title}`, args: { post_id: p._id } };
      }
      // QA-T6: publicado não muda por aqui (o Instagram só deixa editar a legenda, no app dele): explica e oferece um novo.
      if (p.status === "publicado" && /^(editar_post|editar_legenda|mudar_estilo|mudar_formato|refazer_cena|refazer_video|trocar_musica)$/.test(tool))
        return { erro: PUBLISHED_EDIT_TEXT(short(p.title, 80)), final: true };
      if (p.status === "publicado" || p.status === "rejeitado") return { erro: "esse post já saiu da fila" };
      if (p.status === "publicando" && tool !== "gerar_link_whatsapp") return { erro: "esse post está saindo agora no Instagram; espere publicar" };
      if (tool === "editar_post") {
        // QA-T7 · C10: "tira a hashtag" sem dizer qual não apaga todas; C09: "inverte o 1 com o 3" troca os dois.
        if (question !== undefined) {
          const missing = hashtagTargetMissing(question, args, p.hashtags);
          if (missing) return { erro: missing };
          const novo = [s("texto"), s("titulo"), s("chamada_texto")].join("\n");
          const semProva = await afirmacoesSemProva(db, businessId, novo, [question, p.title, p.hook, p.caption]);
          if (semProva.length) return { erro: `o texto afirma ${semProva.join(", ")}, e nem o dono nem o cadastro dizem isso; escreva sem essa parte` };
        }
        return describePostEdit(db, businessId, userId, p, question === undefined ? args : swapFromQuestion(args, question));
      }
      if (tool === "mudar_formato") {
        const formato = s("formato");
        if (formato !== "reel" && formato !== "carrossel" && formato !== "foto") return { erro: "formato: reel, carrossel ou foto" };
        if (formato === p.format) return { erro: `esse post já é ${FORMAT_NAME[formato]}` };
        const kept = p.status === "agendado" ? ` O agendado segue na Agenda até o novo ficar pronto.` : "";
        return {
          label: `Refazer ${title} como ${FORMAT_NAME[formato]}, com o mesmo tema e as mesmas fotos. Quando o novo ficar pronto, o antigo sai da fila.${kept}`,
          args: { post_id: p._id, formato },
          type: null,
        };
      }
      if (tool === "refazer_cena") {
        const where = sceneIndex(p, s("onde"));
        if (where === null) return { erro: `diga qual ${p.format === "reel" ? "cena" : "slide"} (de 1 a ${sceneLayout(p).count} ou "capa")` };
        const n = where === "capa" ? 0 : where;
        if (!p.takes[n]) return { erro: "esse slide é a chamada; para mudar, peça o texto novo da chamada" };
        const what = where === "capa" ? "a capa" : `${p.format === "reel" ? "a cena" : "o slide"} ${n + 1}`;
        return {
          label: `Refazer ${what} de ${title}: texto novo da Nina e outra foto da galeria`,
          args: { post_id: p._id, onde: String(n + 1), ...(s("pedido") ? { pedido: corta(s("pedido"), 200) } : {}) },
          type: null,
        };
      }
      if (tool === "editar_legenda") {
        // QA-T5: edição pontual aplicada aqui na legenda atual (o resto fica igual); texto inteiro só em
        // pedido de reescrever/encurtar/mudar o tom (antes "troca o pão" virou uma frase no lugar de tudo).
        const edit = { trocar_de: s("trocar_de"), trocar_por: s("trocar_por"), remover: s("remover"), acrescentar: s("acrescentar") };
        const partial = Boolean(edit.trocar_de || edit.remover || edit.acrescentar);
        let legenda: string;
        if (partial) {
          const applied = applyCaptionEdit(p.caption, edit);
          if ("erro" in applied) return { erro: applied.erro };
          legenda = corta(applied.legenda, 2200);
        } else {
          legenda = corta(s("legenda"), 2200);
          if (legenda.length < 10) return { erro: "diga o trecho que muda (trocar_de/trocar_por, remover ou acrescentar) ou escreva a legenda completa" };
          if (question !== undefined && destructiveRewrite(p.caption, legenda, question))
            return {
              erro: "o pedido é pontual: não reescreva a legenda inteira; use trocar_de + trocar_por (ou remover/acrescentar) com o trecho exato da legenda atual",
            };
        }
        const promises = inventedPromises(legenda, await profileTextFor(db, businessId));
        const semProva = question === undefined ? [] : await afirmacoesSemProva(db, businessId, legenda, [question, p.title, p.hook, p.caption]);
        if (semProva.length) return { erro: `a legenda afirma ${semProva.join(", ")}, e nem o dono nem o cadastro dizem isso; escreva sem essa parte` };
        if (promises.length) return { erro: `a legenda promete ${promises.join(", ")}, que não está nas ofertas cadastradas` };
        return { label: `Trocar a legenda de ${title}: ${captionDiff(p.caption, legenda)}`, args: { post_id: p._id, legenda, antes: p.caption } };
      }
      if (tool === "refazer_video") {
        if (p.format !== "reel") return { erro: "esse post não é Reel; para carrossel ou foto use mudar_estilo" };
        if (p.status !== "aprovacao" && p.status !== "rascunho") return { erro: "esse Reel já foi aprovado; para mudar o vídeo, ele precisa voltar para a fila antes" };
        // Pergunta ("quais estilos você tem?") não é pedido: responde a lista e não abre cartão.
        if (question && /\b(quais|que|quantos)\s+(?:s[ãa]o\s+|os\s+|tipos?\s+de\s+)*estilos?\b/i.test(question))
          return { erro: `o dono só perguntou; responda com os estilos e não refaça nada: ${Object.values(ESTILO).map((e) => `${e.nome} (${e.resumo.toLowerCase()})`).join("; ")}` };
        if (renderInFlight(p.serverRender, Date.now())) return { erro: "o vídeo desse post já está sendo gerado; peça de novo quando ele chegar" };
        let pedido = corta(s("pedido"), 200);
        // Estilo que o dono não citou e que já é o do vídeo: "faz outro" tem que mudar, não repetir.
        if (question && !lerPedido(question).estilo && p.direcao && lerPedido(pedido).estilo === p.direcao.estilo) pedido = "";
        const { estilo } = lerPedido(pedido);
        const como = estilo ? `no estilo ${ESTILO[estilo].nome}` : pedido ? `do jeito que você pediu: “${short(pedido, 80)}”` : "num estilo diferente do atual";
        return {
          label: `Refazer o vídeo de ${title} ${como}, com as mesmas fotos e textos`,
          args: { post_id: p._id, ...(pedido ? { pedido } : {}) },
          type: null,
        };
      }
      if (tool === "mudar_estilo") {
        if (p.format === "reel") return { erro: "esse post é um Reel: use refazer_video com o pedido do dono" };
        // E2: "deixa mais moderno" / "muda o estilo": estilo dito ou o próximo pelo pedido.
        if (p.status !== "aprovacao" && p.status !== "rascunho") return { erro: "só dá para mudar o estilo antes de aprovar" };
        const current = p.look?.id ?? "classico";
        const asked = s("estilo");
        const id = (LOOK_IDS as readonly string[]).includes(asked) ? (asked as LookId) : nextLook(current, s("pedido"));
        if (id === current) return { erro: `o post já está no estilo ${LOOKS[id].label}` };
        return { label: `Trocar o estilo de ${title} para ${LOOKS[id].label} (${LOOKS[id].hint.toLowerCase()})`, args: { post_id: p._id, estilo: id } };
      }
      if (tool === "trocar_musica") {
        // M2: "troca a música" / "sem música" / "põe uma mais animada", entre as 3 opções da Nina.
        if (p.format !== "reel") return { erro: "música do Instagram só em Reel" };
        if (p.status === "publicando") return { erro: "esse post está sendo publicado agora" };
        const audioId = typeof args.audio_id === "string" ? args.audio_id : undefined;
        const clima = typeof args.clima === "string" ? args.clima : undefined;
        const asked = clima ?? s("musica");
        if (!audioId && asked !== "sem_musica" && !p.audio.options?.length) {
          const rows = await db
            .query("integrations")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .collect();
          const business = await db.get(businessId);
          const connected = rows.some((r) => r.provider === "instagram_fb" && r.cipherText) || Boolean(business?.isDemo && process.env.IG_FB_ACCESS_TOKEN && process.env.IG_FB_USER_ID);
          if (connected) return { erro: "a Nina ainda está escolhendo as músicas deste Reel; tente de novo em instantes" };
          // QA-T7 · C05: sem a Página, a resposta é do servidor: 1 linha do porquê + o caminho (Ajustes, com o
          // passo a passo) + o que acontece até lá. Nada de "não consigo" sem saída.
          return { erro: musicNeedsPageText(short(p.title, 80)), final: true };
        }
        const d = musicDecision(p.audio, asked, audioId);
        if (d.kind === "erro") return { erro: d.erro };
        if (d.kind === "off") return { label: `Tirar a música de ${title} (sai com o som original do vídeo)`, args: { post_id: p._id, musica: "sem_musica" } };
        if (d.kind === "search") return { label: `Pedir à Nina uma música mais ${d.mood} para ${title}`, args: { post_id: p._id, musica: d.mood, clima: d.mood } };
        return {
          label: `Trocar a música de ${title} para “${short(d.track.title, 60)}” de ${short(d.track.artist, 40)}${d.track.trending ? " (em alta)" : ""}`,
          args: { post_id: p._id, musica: s("musica") || "proxima", audio_id: d.track.audioId },
        };
      }
      if (tool === "reagendar_post") {
        // P1: post ainda na fila não é "reagendado" (só mudaria o horário, sem aprovar nem publicar nunca).
        // QA-T6 (L06): ainda não aprovado = um cartão só, "Aprovar e agendar para sex 20h" (proposeWrite troca a ferramenta).
        if (p.status === "aprovacao") return { erro: "esse post ainda não foi aprovado; pergunte para quando ele quer agendar" };
        // Na proposta vem texto do modelo (ISO ou linguagem natural); na revalidação do clique, o número já gravado.
        const when = whenOf(args.quando, brtHour(p.scheduledFor));
        if (!when || when.kind === "nao_entendi") return { erro: "use o formato AAAA-MM-DDTHH:MM (horário de Brasília)" };
        if (when.kind === "agora") return { erro: "para publicar já, chame publicar_agora" };
        if (when.kind === "sugerido") return { erro: `o post já está no horário sugerido (${whenBr(p.scheduledFor)})` };
        if (when.kind === "invalido") return { erro: "escolha um horário entre daqui a 5 minutos e os próximos 60 dias" };
        const at = when.at;
        // QA 30/11 (M10): horário explícito com a casa fechada não é barrado (o dono escolheu), mas o cartão avisa.
        return { label: `Reagendar ${title} para ${whenBr(at)}${openingHoursNote(at, await businessHours({ db }, businessId))}`, args: { post_id: p._id, quando: at, antes: p.scheduledFor } };
      }
      return { label: `Criar o link rastreado de WhatsApp de ${title}`, args: { post_id: p._id } };
    }
    case "mover_ordem_servico": {
      const id = db.normalizeId("workOrders", s("os_id"));
      const wo = id ? await db.get(id) : null;
      if (!wo || wo.businessId !== businessId) return { erro: "ordem de serviço não encontrada; use um id de ordens_de_servico" };
      const to = s("status");
      if (!["aberta", "em_andamento", "feita", "verificada"].includes(to)) return { erro: "status inválido" };
      if (wo.status === to) return { erro: `a OS já está como ${to}` };
      return {
        label: `Mover a OS #${wo.number} “${short(wo.title, 80)}” para ${to.replace("_", " ")}`,
        args: { os_id: wo._id, status: to },
      };
    }
    case "coletar_avaliacoes": {
      const fonte = s("fonte");
      const cred = fonte.startsWith("apify") ? "apify" : fonte;
      if (!["google_places", "instagram", "apify"].includes(cred)) return { erro: "fonte inválida" };
      const business = await db.get(businessId);
      const rows = await db
        .query("integrations")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect();
      if (!business || !hasSecret(rows, cred as "google_places" | "instagram" | "apify", business))
        return { erro: "essa fonte não está conectada; conecte em Negócio → Integrações" };
      return { label: `Buscar avaliações agora (${fonte.replace(/_/g, " ")})`, args: { fonte } };
    }
    case "medir_visibilidade_ia":
      return { label: "Medir de novo se o negócio aparece nas respostas das IAs (Vera)", args: {} };
    case "gerar_contra_ataque": {
      const id = db.normalizeId("competitors", s("concorrente_id"));
      const c = id ? await db.get(id) : null;
      if (!c || c.businessId !== businessId || c.archivedAt) return { erro: "concorrente não encontrado; use um id de concorrentes" };
      return { label: `Criar um post com o seu diferencial frente a ${short(c.name, 60)} (Nina)`, args: { concorrente_id: c._id }, type: "post" };
    }
    case "responder_pergunta_ia": {
      const pergunta = corta(s("pergunta"), 200);
      return {
        label: pergunta
          ? `Responder “${short(pergunta, 80)}” no FAQ e num post (Vera + Nina)`
          : "Criar um post que responde uma pergunta em que a IA não cita a casa (Vera + Nina)",
        args: pergunta ? { pergunta } : {},
        type: "post",
      };
    }
    case "dispensar_tendencia": {
      const id = db.normalizeId("trends", s("tendencia_id"));
      const t = id ? await db.get(id) : null;
      if (!t || t.businessId !== businessId) return { erro: "tendência não encontrada; use um id de tendencias" };
      if (t.status === "descartada") return { erro: "essa tendência já foi descartada" };
      return { label: `Tirar do radar a tendência “${short(t.label, 90)}”`, args: { tendencia_id: t._id } };
    }
    case "convidar_pessoa": {
      const email = s("email").toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { erro: "e-mail inválido" };
      const papel = s("papel") as PermRole;
      if (!ASSIGNABLE_ROLES.includes(papel)) return { erro: "papel inválido" };
      const raw = s("whatsapp");
      const phone = raw ? normalizePhone(raw) : null;
      if (raw && !phone) return { erro: "WhatsApp inválido (use DDD + número)" };
      return {
        label: `Convidar ${email} como ${ROLE_INFO[papel].label}${phone ? " (com WhatsApp)" : ""}`,
        args: { email, papel, ...(phone ? { whatsapp: phone } : {}) },
      };
    }
    case "definir_autonomia": {
      const tipo = s("tipo");
      const modo = s("modo");
      const types = expandAutonomyTarget(tipo);
      if (!types.length) return { erro: "tipo inválido (post, reel, carrossel, resposta_positiva, resposta_negativa ou todos)" };
      if (modo !== "automatico" && modo !== "so_com_ok") return { erro: "modo inválido (automatico ou so_com_ok)" };
      if (types.some((t) => !isPostType(t)) && !can(role, "avaliacoes_responder"))
        return { erro: deniedMessage(role, "avaliacoes_responder"), final: true };
      const what = tipo === "todos" ? "tudo (posts, Reels, carrosséis e respostas)" : AUTONOMY_LABEL[types[0]];
      const label =
        modo === "automatico"
          ? `Deixar no automático: ${what}. Eu faço sozinho e te aviso${types.includes("resposta_negativa") ? " (resposta a reclamação só sai quando a trava de promessas não acusa nada)" : ""}${types.some(isPostType) ? "; posts aprovados saem no horário sem você clicar em publicar" : ""}`
          : `Voltar para só com o seu OK: ${what}`;
      return { label, args: { tipo, modo } };
    }
    case "ajustar_avisos": {
      const modo = s("modo");
      const hora = args.hora === undefined || args.hora === null || args.hora === "" ? null : clampHour(args.hora);
      if (modo && modo !== "resumo_diario" && modo !== "tudo") return { erro: "modo inválido (resumo_diario ou tudo)" };
      if (args.hora !== undefined && args.hora !== null && args.hora !== "" && hora === null) return { erro: "hora inválida (0 a 23)" };
      if (!modo && hora === null) return { erro: "diga o modo (resumo_diario ou tudo) ou a hora do resumo" };
      const parts = [
        ...(modo ? [modo === "tudo" ? "avisar tudo na hora" : "um resumo por dia (urgências na hora)"] : []),
        ...(hora !== null ? [`resumo às ${hora}h`] : []),
      ];
      return { label: `Avisos: ${parts.join(", ")}`, args: { ...(modo ? { modo } : {}), ...(hora !== null ? { hora } : {}) } };
    }
    case "definir_canal": {
      const canal = s("canal");
      if (canal !== "whatsapp" && canal !== "telegram" && canal !== "automatico")
        return { erro: "canal inválido (whatsapp, telegram ou automatico)" };
      if (canal !== "automatico") {
        if (!userId) return { erro: "conversa sem usuário" };
        if (!(await hasChannel({ db }, businessId, userId, canal)))
          return {
            erro:
              canal === "telegram"
                ? "seu Telegram ainda não está conectado: em Ajustes, toque em Conectar Telegram"
                : "seu WhatsApp não está cadastrado: peça ao dono para adicionar na tela Equipe",
            final: true,
          };
      }
      const label =
        canal === "automatico"
          ? "Avisos, resumo e prévias pelo último canal que você usar"
          : `Avisos, resumo e prévias pelo ${canal === "telegram" ? "Telegram" : "WhatsApp"}`;
      return { label, args: { canal } };
    }
    case "ajustar_identidade": {
      const owner = await db.get(businessId);
      // S-11: na demo a identidade é só prévia (patchBrandKit recusa); avisa já, sem cartão de confirmar.
      if (owner?.isDemo) return { erro: `${DEMO_BRAND_MESSAGE} Diga isso ao visitante e mostre o caminho: Posts, aba Identidade da Casa.` };
      const r = identityPatchFromArgs(args, owner?.brandKit);
      return "erro" in r ? { erro: r.erro } : { label: r.label, args: r.args };
    }
    case "lembrar_preferencia": {
      const texto = corta(s("texto").replace(/\s+/g, " "), 140);
      const esquecer = corta(s("esquecer"), 200);
      const real = !(await db.get(businessId))?.isDemo;
      let out: string | undefined;
      if (esquecer) {
        out = matchLearned(await brandFacts({ db }, businessId), esquecer)?.text;
        if (!out && !texto) return { erro: "não há nada guardado sobre isso; diga isso ao dono" };
      }
      if (texto.length < 3 && !out) return { erro: "texto vazio: guarde só o que o dono disse" };
      if (real && texto) {
        // Preço, promoção, horário e prazo têm caminho próprio, com confirmação.
        if (isOfferFact(texto)) return { erro: "isso é preço, oferta, horário ou prazo: não vira lembrança. Use a ferramenta certa, que pede a confirmação do dono" };
        // Conserto de um post vale só para aquele post (o padrão repetido é percebido sozinho).
        const editing = ((threadId ? await db.get(threadId) : null)?.editFlow?.expiresAt ?? 0) > Date.now();
        const answering = !editing && Boolean(userId && s("assunto") && (await openTopic({ db }, businessId, userId)) === s("assunto"));
        if (question !== undefined && !answering && (isOneOffFix(question) || (editing && !isStandingRule(question)))) return { erro: "o dono pediu só para mudar este post: faça a mudança no post e não guarde como preferência" };
      }
      const assunto = s("assunto");
      return {
        label: texto ? `Lembrar: “${texto}”` : `Esquecer: “${out}”`,
        args: { ...(texto ? { texto } : {}), ...(isBrandTopic(assunto) ? { assunto } : {}), ...(out ? { esquecer: out } : {}) },
      };
    }
    case "adicionar_concorrente": {
      const nome = corta(s("nome").replace(/\s+/g, " "), 80);
      if (nome.length < 2) return { erro: "diga o nome do concorrente" };
      const instagram = corta(s("instagram")
        .replace(/^@+/, "")
        .replace(/[^\w.]/g, ""), 30);
      const siteRaw = corta(s("site"), 200);
      const site = siteRaw ? (/^https?:\/\//i.test(siteRaw) ? siteRaw : `https://${siteRaw}`) : "";
      if (site && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(site)) return { erro: "site inválido" };
      const existing = (
        await db
          .query("competitors")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).find((c) => c.name.toLowerCase() === nome.toLowerCase());
      if (existing) return { erro: `${existing.name} já está entre os concorrentes acompanhados`, final: true };
      return {
        label: `Acompanhar o concorrente “${nome}”${instagram ? ` (@${instagram})` : ""}${site ? ` · ${site}` : ""}`,
        args: { nome, ...(instagram ? { instagram } : {}), ...(site ? { site } : {}) },
      };
    }
    case "mudar_horario": {
      const facts = (await listKnowledge({ db }, businessId)).filter((k) => k.kind === "fato");
      const plan = planHours(
        { quando: s("quando"), sempre: truthy(args.sempre), fechado: truthy(args.fechado), abre: s("abre") || undefined, fecha: s("fecha") || undefined },
        openingHoursFromFacts(facts.map((k) => k.text)),
        Date.now(),
      );
      if ("erro" in plan) return plan;
      const replaced = hoursReplacedBy(facts, plan.fato);
      if (replaced.length === 1 && replaced[0].text === plan.fato) return { erro: "esse horário já está salvo assim", final: true };
      const avisar = truthy(args.avisar);
      return {
        label: `${plan.args.sempre ? "Mudar o horário de funcionamento para" : "Salvar o horário especial de"} ${plan.resumo}${avisar ? ". E pedir à Nina um post avisando os clientes (você aprova antes de sair)" : ""}`,
        args: { ...plan.args, ...(avisar ? { avisar } : {}), fato: plan.fato, ...(replaced.length ? { antes: replaced[0].text } : {}) },
      };
    }
    case "salvar_endereco":
    case "salvar_telefone":
    case "salvar_politica": {
      const plan = operationalFactPlan(tool as OperationalSaveTool, { endereco: s("endereco"), telefone: s("telefone"), tipo: s("tipo"), texto: s("texto"), fato: s("fato") });
      if ("erro" in plan) return plan;
      const facts = (await listKnowledge({ db }, businessId)).filter((k) => k.kind === "fato");
      const replaced = facts.filter((k) => hasFactPrefix(k.text, plan.prefix));
      const salv = plan.nome.startsWith("a ") ? "salva" : "salvo";
      if (replaced.length === 1 && replaced[0].text === plan.fato) return { erro: `${plan.nome} já está ${salv} assim`, final: true };
      const before = replaced[0];
      return {
        label: `Salvar ${plan.nome}: “${short(plan.valor, 180)}”${before ? `\n\nNo lugar de: “${short(before.text.trim().slice(plan.prefix.length), 140)}”` : ""}`,
        args: { fato: plan.fato, ...(before ? { antes: before.text } : {}) },
      };
    }
    case "criar_oferta": {
      if (!can(role, "conteudo_criar")) return { erro: deniedMessage(role, "conteudo_criar"), final: true };
      const offer = offerText(s("oferta"), s("validade"), Date.now());
      if ("erro" in offer) return offer;
      const media = await libraryRows({ db }, businessId, userId);
      const problem = libraryProblem({ total: media.length, ready: media.filter(usableMedia).length });
      if (problem) return { erro: problem, final: true };
      const base = await listKnowledge({ db }, businessId);
      if (base.length >= 40 && !base.some((k) => k.text === offer.texto)) return { erro: "a base já tem 40 itens; tire uma oferta antiga antes", final: true };
      const business = await db.get(businessId);
      const noPhone = !business?.isDemo && isPlaceholderPhone(business?.ctas.whatsapp);
      return {
        label: `Cadastrar a oferta “${offer.texto}” e pedir à Nina o post dela${noPhone ? " (sem link rastreado: falta o WhatsApp da casa em Ajustes)" : ", com link de WhatsApp que conta os cliques"}. Confira preço e prazo: o post só sai depois do seu OK`,
        args: { oferta: corta(s("oferta").replace(/\s+/g, " "), 200), ...(offer.validade ? { validade: offer.validade } : {}) },
      };
    }
    case "tirar_da_base": {
      const id = db.normalizeId("knowledge", s("item_id"));
      const k = id ? await db.get(id) : null;
      if (!k || k.businessId !== businessId) return { erro: "item não encontrado; use um id de base_conhecimento" };
      return { label: `Tirar da base (${KNOWLEDGE_LABEL[k.kind]}): “${short(k.text, 200)}”. Os posts novos param de falar disso`, args: { item_id: k._id, texto: k.text } };
    }
    case "desfazer": {
      if (!userId || !threadId) return { erro: "não achei o que desfazer nesta conversa", final: true };
      const where = { businessId, userId, threadId };
      const pick = s("mensagem_id") ? { mensagem_id: s("mensagem_id"), indice: Number(args.indice) } : undefined;
      const target = await findUndoTarget(db, where, pick);
      if (!target) return { erro: pick ? "isso já foi desfeito" : "não achei nada para desfazer nas últimas 24 horas desta conversa", final: true };
      // Desfazer exige a mesma permissão de fazer.
      const blocked = toolDenied(role, target.tool);
      if (blocked) return { erro: blocked, final: true };
      const plan = await undoPlan(db, where, target);
      if ("erro" in plan) return { erro: plan.erro, final: true };
      return { label: plan.label, args: { mensagem_id: target.mensagem_id, indice: target.indice } };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

/** O que sai da base quando entra um horário: o especial do mesmo dia ou o horário da semana inteiro. */
function hoursReplacedBy(facts: Doc<"knowledge">[], fato: string): Doc<"knowledge">[] {
  if (!isSpecialHours(fato)) return facts.filter((k) => isHoursFact(k.text));
  const day = fato.slice(0, fato.indexOf(" ("));
  return facts.filter((k) => isSpecialHours(k.text) && k.text.startsWith(day));
}

const whenBr = (ms: number) =>
  new Date(ms).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

// QA-F1: quem pediu a publicação pelo copiloto (o aviso de bloqueio vai só para essa conversa/canal).
const requesterOf = (userId: Id<"users">, origin: { channel: Channel; phone?: string; telegramUserId?: string }) =>
  origin.channel === "telegram" && origin.telegramUserId
    ? { userId, provider: "telegram" as const, address: origin.telegramUserId }
    : origin.channel === "whatsapp" && origin.phone
      ? { userId, provider: "whatsapp" as const, address: origin.phone }
      : { userId };

const NEEDS_OK_AGAIN = "como ele mudou, preciso do seu OK de novo para ele sair";

/**
 * QA-T6: depois de editar um post pela conversa. Mexeu na tela: imagens/vídeo velhos saem (a prévia e a
 * aprovação geram de novo, com a locução refeita no Reel). Trava de promessa refeita. Já aprovado: o OK era
 * do texto antigo, então ele sai da agenda e volta a esperar o OK (o disparo antigo não publica).
 */
async function afterPostEdit(ctx: MutationCtx, before: Doc<"posts">, screen: boolean): Promise<string> {
  const post = (await ctx.db.get(before._id))!;
  const reopened = post.status === "agendado" || post.status === "aprovado";
  if (reopened) await ctx.db.patch(post._id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined });
  if (screen) {
    for (const id of post.slideImages ?? []) await ctx.storage.delete(id).catch(() => undefined);
    await ctx.db.patch(post._id, {
      slideImages: undefined,
      serverRender: undefined,
      ...(post.format === "reel" ? { render: { status: "preview" as const }, ...(post.characterScript ? { narrationStale: true } : {}) } : {}),
    });
  }
  const fresh = (await ctx.db.get(post._id))!;
  const notes: string[] = [];
  if (fresh.status === "aprovacao") {
    const verdict = await ensurePromiseBlock(ctx, fresh);
    if (verdict) notes.push(`atenção: ${verdict.reason.split(". ")[0].replace(/^Publicação bloqueada: /, "")}, então ele não sai assim`);
  }
  if (reopened) notes.push(NEEDS_OK_AGAIN);
  if (screen && fresh.format === "reel") notes.push("o vídeo sai de novo com a mudança quando você pedir a prévia ou aprovar");
  return notes.length ? `. ${notes.map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join(". ")}` : "";
}

/** Negócio real sem Instagram (posts.needsHandoff), para quem só tem o banco. */
async function handoffOf(db: QueryCtx["db"], businessId: Id<"businesses">): Promise<boolean> {
  const business = await db.get(businessId);
  return Boolean(business && (await needsHandoff({ db }, business)));
}

async function executeWrite(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  role: Role,
  tool: string,
  raw: Record<string, unknown>,
  userId: Id<"users">,
  threadId: Id<"chatThreads">,
  origin: { channel: Channel; phone?: string; telegramUserId?: string } = { channel: "web" },
): Promise<string> {
  // Trabalho assíncrono: ligado à conversa que pediu (o resultado ou a falha volta como mensagem, no canal do pedido).
  const job = (label: string, jobArgs: Record<string, unknown>) =>
    startJob(ctx, {
      businessId,
      userId,
      threadId,
      tool,
      args: jobArgs,
      label,
      channel: origin.channel,
      phone: origin.phone,
      telegramUserId: origin.telegramUserId,
    });
  // Revalida (ids do mesmo negócio, papel, estado): o estado pode ter mudado entre a proposta e o clique.
  const checked = await describeWrite(ctx.db, businessId, role, tool, raw, userId, undefined, threadId);
  if ("erro" in checked) throw new ConvexError(checked.erro);
  const args = checked.args;
  switch (tool) {
    case "criar_story":
    case "mudar_story":
    case "aprovar_story":
    case "cancelar_story": {
      const tenant = (await membershipOf(ctx, userId, businessId))!;
      const text = await executeStory(ctx, tenant, tool, args, { threadId, channel: origin.channel });
      // O cartão de confirmação já põe o ponto e o "Feito".
      return tool === "aprovar_story" ? text.charAt(0).toLowerCase() + text.slice(1).replace(/\.$/, "") : text;
    }
    case "marcar_acao_feita": {
      // Igual a actions.toggle: conclui a ação e marca todos os passos do checklist.
      const a = (await ctx.db.get(args.acao_id as Id<"actions">))!;
      await ctx.db.patch(a._id, {
        status: "feita",
        completedAt: Date.now(),
        steps: a.steps ? a.steps.map((st) => ({ ...st, done: true })) : a.steps,
      });
      return "ação marcada como feita";
    }
    case "aprovar_resposta":
      // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
      // Mesmo caminho da Escuta: guarda o estado anterior, quem aprovou (SLA) e fecha o alerta do sinal.
      await markApproved(ctx, (await ctx.db.get(args.avaliacao_id as Id<"signals">))!, args.texto as string, userId);
      return "resposta aprovada";
    case "criar_rascunho_post":
      await consumeBudget(ctx, businessId, 2);
      await job(args.tema ? `roteiro da Nina: “${short(args.tema, 80)}”` : "roteiro da Nina", args);
      return "a Nina começou o roteiro; eu aviso aqui quando ficar pronto (costuma levar menos de um minuto)";
    case "rodar_agente": {
      const agente = args.agente as AgentName;
      const recent = await ctx.db
        .query("agentRuns")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .order("desc")
        .take(40);
      if (recent.some((r) => r.agent === agente && r.status === "rodando")) throw new ConvexError("esse agente já está trabalhando");
      await consumeBudget(ctx, businessId, 2);
      if (agente === "vera") {
        // Igual a medir_visibilidade_ia: a Vera roda pelo job para o resultado voltar a esta conversa.
        const visibilityRunId = await startVisibility(ctx, businessId, { schedule: false });
        await job(AGENT_LABEL[agente], { ...args, visibilityRunId });
      } else {
        await job(AGENT_LABEL[agente], args);
      }
      return `${AGENT_LABEL[agente]} começou a trabalhar; eu aviso aqui quando terminar`;
    }
    case "adicionar_conhecimento": {
      const count = (
        await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .collect()
      ).length;
      if (count >= 40) throw new ConvexError("limite de 40 itens na base de conhecimento");
      await ctx.db.insert("knowledge", {
        businessId,
        kind: args.tipo as Doc<"knowledge">["kind"],
        text: args.texto as string,
        createdAt: Date.now(),
      });
      return "item adicionado à base de conhecimento";
    }
    case "atualizar_catalogo": {
      // Fato auditável (catalogEvents): o comprador e a vitrine passam a responder com ele na hora.
      const result = await applyCatalogFact(ctx, {
        businessId,
        userId,
        actor: "copilot",
        name: args.nome as string,
        kind: args.tipo as "produto" | "servico" | undefined,
        priceCents: args.preco_centavos as number | undefined,
        depositCents: args.sinal_centavos as number | undefined,
        stockQuantity: args.estoque as number | undefined,
        availability: args.disponibilidade as "disponivel" | "acabou" | "pausado" | undefined,
        description: args.descricao as string | undefined,
        eventText: (args.observacao as string | undefined) ?? `Atualização de ${args.nome} informada pelo dono`,
      });
      return result.created ? `item criado no catálogo vivo: ${result.item.name}` : `catálogo vivo atualizado: ${result.item.name}`;
    }
    case "configurar_loja": {
      const business = await ctx.db.get(businessId);
      const patch: { storeMode?: StoreMode; storeTheme?: StoreTheme } = {};
      if (args.modo) patch.storeMode = args.modo as StoreMode;
      if (args.template || args.movimento) {
        const current = storeThemeOf(business);
        patch.storeTheme = {
          template: (args.template as StorefrontTemplate | undefined) ?? current.template,
          motion: (args.movimento as StorefrontMotion | undefined) ?? current.motion,
        };
      }
      await ctx.db.patch(businessId, patch);
      const parts = [
        args.modo ? STORE_MODE_COPY[args.modo as StoreMode] : "",
        args.template ? `formato ${STORE_TEMPLATE_COPY[args.template as StorefrontTemplate]}` : "",
        args.movimento ? `movimento ${STORE_MOTION_COPY[args.movimento as StorefrontMotion]}` : "",
      ].filter(Boolean);
      return `página da loja atualizada: ${parts.join("; ")}`;
    }
    case "criar_checkout": {
      const item = await ctx.db.get(args.item_id as Id<"catalogItems">);
      const business = await ctx.db.get(businessId);
      if (!item || item.businessId !== businessId || !business) throw new ConvexError("item não encontrado");
      const order = await createCheckoutForItem(ctx, {
        business,
        item,
        quantity: args.quantidade as number,
        chargeType: args.cobranca as "total" | "sinal",
        sourceChannel: args.origem as string,
        createdBy: userId,
      });
      const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
      return `link de pagamento criado: ${site}/checkout/${order.code}; a cotação CoinGecko e o QR ficam prontos em instantes`;
    }
    case "adicionar_ao_plano": {
      const run = (await ctx.db.get(args.medicao_id as Id<"visibilityRuns">))!;
      await insertVisibilityAction(ctx, run, args.indice as number);
      return "recomendação adicionada ao plano da semana";
    }
    case "registrar_no_diario": {
      if (!userId) throw new ConvexError("entre na sua conta para anotar no diário");
      await insertDiaryEntry(ctx, { businessId, userId, text: args.texto as string, kind: "texto" });
      return "anotado no diário de hoje; a Nina e a Maya usam isso nos próximos posts e no plano";
    }
    case "aprovar_post": {
      // Sem `quando` (autonomia "publica sozinho"): no horário sugerido, como sempre.
      await notePublishRequest(ctx, args.post_id as Id<"posts">, requesterOf(userId, origin)); // QA-F1
      const post = (await ctx.db.get(args.post_id as Id<"posts">))!;
      const choice: ApprovalChoice = typeof args.quando === "number" || args.quando === "agora" ? args.quando : "sugerido";
      const business = await ctx.db.get(businessId);
      const done = await approveWithChoice(ctx, post, choice, { threadId, channel: origin.channel }, business ? await publishIsSimulated(ctx, business) : true, args.story === true);
      // Sem Instagram: a foto e o texto vão para quem aprovou, no canal dele.
      if ((await ctx.db.get(post._id))?.status === "aprovado" && isMessagingChannel(origin.channel)) {
        const to = origin.channel === "telegram" ? origin.telegramUserId : origin.phone;
        await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, { businessId, userId, postId: post._id, provider: origin.channel, ...(to ? { to } : {}) });
        return "aprovado; já te mando a foto e o texto para você postar";
      }
      return done;
    }
    case "publicar_agora": {
      // P1: o aviso de "publicado" (com o link) volta para esta conversa, no canal do pedido.
      const id = args.post_id as Id<"posts">;
      await notePublishRequest(ctx, id, requesterOf(userId, origin)); // QA-F1
      await ctx.db.patch(id, { ownerChoice: { at: Date.now(), threadId, channel: origin.channel } });
      await publishPostNow(ctx, (await ctx.db.get(id))!);
      return "publicação enviada; eu aviso aqui quando sair, com o link";
    }
    case "rejeitar_post": {
      const id = args.post_id as Id<"posts">;
      const post = (await ctx.db.get(id))!;
      // Agendado: sai da agenda primeiro (o disparo antigo vê o status mudado e não publica). Antes o rejeitar
      // não mexia em post agendado e mesmo assim dizia "rejeitado".
      if (post.status === "agendado" || post.status === "aprovado") await ctx.db.patch(id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined });
      if (args.voltar_para_fila) return `“${short(post.title, 80)}” saiu da agenda e voltou a esperar o seu OK`;
      await rejectPost(ctx, (await ctx.db.get(id))!);
      return post.status === "agendado" ? `“${short(post.title, 80)}” cancelado: ele não vai mais sair` : "post rejeitado";
    }
    case "editar_legenda": {
      // QA-T5: mostra o que mudou e o texto novo; o alerta de prato sem foto é refeito com o texto novo.
      const post = (await ctx.db.get(args.post_id as Id<"posts">))!;
      const legenda = args.legenda as string;
      const fresh = refreshDishWarning(post.rationale, `${legenda} ${post.hook} ${post.takes.map((t) => t.overlay).join(" ")}`);
      await ctx.db.patch(post._id, { caption: legenda, editedAt: Date.now(), ...(fresh.rationale !== post.rationale ? { rationale: fresh.rationale } : {}) });
      const still = fresh.still.length
        ? `. O alerta continua: nenhuma foto do post mostra ${fresh.still.join(", ")}; se a foto mostra, pode aprovar assim`
        : "";
      const after = await afterPostEdit(ctx, post, false);
      return `legenda trocada (${captionDiff(post.caption, legenda)}). Ficou assim: “${short(legenda, 320)}”${still}${after}`;
    }
    case "editar_post": {
      // QA-T6: revalidado no describeWrite (args com a foto já escolhida); aplica de novo no post atual.
      let post = (await ctx.db.get(args.post_id as Id<"posts">))!;
      const { post_id: _id, media_id, ...rest } = args;
      void _id;
      // Mudança de visual mexe nos slides: o post que ainda não tem os dele recebe agora os do roteiro.
      if (pedeVisual(rest as PostEdit) && post.format !== "reel" && !post.slides?.length) {
        await materializeThemedSlides(ctx, post);
        post = (await ctx.db.get(post._id))!;
      }
      const out = applyPostEdit(post as unknown as EditablePost, {
        ...(rest as PostEdit),
        ...(typeof media_id === "string" ? { mediaId: media_id, mediaKind: (await ctx.db.get(media_id as Id<"media">))?.kind ?? "image" } : {}),
      });
      if ("erro" in out) throw new ConvexError(out.erro);
      const patch = out.patch as Partial<Doc<"posts">>;
      const text = `${patch.caption ?? post.caption} ${patch.hook ?? post.hook} ${(patch.takes ?? post.takes).map((t) => t.overlay).join(" ")}`;
      const fresh = refreshDishWarning(post.rationale, text);
      await ctx.db.patch(post._id, { ...patch, editedAt: Date.now(), ...(fresh.rationale !== post.rationale ? { rationale: fresh.rationale } : {}) });
      const after = await afterPostEdit(ctx, post, out.screen);
      return `${out.changes.join("; ")}${after}`;
    }
    case "mudar_formato":
      await consumeBudget(ctx, businessId, 2);
      await job(`a Nina refazendo o post como ${FORMAT_NAME[args.formato as "reel" | "carrossel" | "foto"]}`, args);
      return "a Nina começou o post no formato novo; eu mando a prévia aqui quando ficar pronto (costuma levar menos de um minuto)";
    case "refazer_cena":
      await consumeBudget(ctx, businessId, 1);
      await job("a Nina refazendo a cena", args);
      return "a Nina está refazendo essa parte; eu mando a prévia aqui quando ficar pronto";
    case "refazer_video":
      await consumeBudget(ctx, businessId, 1);
      await job("a Nina refazendo o vídeo", args);
      return "a Nina está refazendo o vídeo; eu mando aqui quando ficar pronto (costuma levar poucos minutos)";
    // I2: o orçamento e o teto do dia são cobrados no job, logo antes de gerar (createAiImage).
    case "melhorar_foto":
      await job(args.fundo ? "a Nina trocando o fundo da foto" : "a Nina ajustando a luz da foto", args);
      return args.fundo
        ? "a Nina está trocando o fundo com IA e vai conferir com a original; aviso aqui quando ficar pronta"
        : "a Nina está ajustando a luz e a cor da foto (sem IA, mesma foto); aviso aqui quando ficar pronta";
    case "gerar_arte":
      await job("a Nina criando a arte de fundo", args);
      return "a Nina está criando a arte com as cores da casa; aviso aqui quando ficar pronta";
    case "mudar_estilo": {
      const post = (await ctx.db.get(args.post_id as Id<"posts">))!;
      const id = args.estilo as LookId;
      await applyLook(ctx, post, id, "dono", `Pedido no chat: ${LOOKS[id].label}.`);
      await ctx.db.patch(post._id, { editedAt: Date.now() });
      const after = await afterPostEdit(ctx, post, true); // QA-T6: a prévia sai de novo no estilo novo
      return `estilo trocado para ${LOOKS[id].label}${post.format === "reel" ? "" : " em todos os slides"}${after}`;
    }
    case "trocar_musica": {
      const post = (await ctx.db.get(args.post_id as Id<"posts">))!;
      if (typeof args.audio_id === "string") {
        const track = await applyMusicChoice(ctx, post, args.audio_id);
        return `música trocada para “${track?.title ?? ""}”; o vídeo não muda, o Instagram põe a música na hora de publicar`;
      }
      if (args.musica === "sem_musica") {
        await applyMusicChoice(ctx, post, null);
        return "música tirada; o Reel sai com o som original do vídeo";
      }
      await consumeBudget(ctx, businessId, 1);
      await ctx.scheduler.runAfter(0, internal.music.pickForPost, { postId: post._id, mood: args.clima as Mood });
      return `a Nina está procurando uma música mais ${String(args.clima)}; aparece na prévia em instantes`;
    }
    case "reagendar_post": {
      const id = args.post_id as Id<"posts">;
      const post = (await ctx.db.get(id))!;
      // Agendado: novo disparo no horário novo (o antigo, se vier antes, vê o horário mudado e não publica).
      // O horário é do dono (P1): vale como o OK na hora e o aviso de "publicado" volta para esta conversa.
      await reschedulePost(ctx, post, args.quando as number, { threadId, channel: origin.channel });
      return `post reagendado para ${whenBr(args.quando as number)}`;
    }
    case "gerar_link_whatsapp": {
      const business = (await ctx.db.get(businessId))!;
      if (!userId) throw new ConvexError("entre na sua conta para criar o link");
      const link = await ensureLinkForPost(ctx, { business, userId }, (await ctx.db.get(args.post_id as Id<"posts">))!);
      // QA-A: o /r/ mora no site público (APP_URL); SITE_URL é o do Convex Auth (localhost no dev).
      const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
      return `link rastreado pronto: ${site}/r/${link.code}`;
    }
    case "mover_ordem_servico": {
      const business = (await ctx.db.get(businessId))!;
      if (!userId) throw new ConvexError("entre na sua conta para mexer nas ordens de serviço");
      const wo = (await ctx.db.get(args.os_id as Id<"workOrders">))!;
      await moveWorkOrder(ctx, { role, userId, business }, wo, args.status as Doc<"workOrders">["status"], true);
      return `OS #${wo.number} agora está ${String(args.status).replace("_", " ")}`;
    }
    case "coletar_avaliacoes":
      await job(`coleta de avaliações (${String(args.fonte).replace(/_/g, " ")})`, args);
      return "a Lia começou a coletar; eu aviso aqui quando terminar";
    case "medir_visibilidade_ia": {
      // A Vera roda pelo job (não se agenda sozinha) para o resultado voltar a esta conversa.
      const visibilityRunId = await startVisibility(ctx, businessId, { schedule: false });
      await job("medição da Vera (visibilidade em IA)", { visibilityRunId });
      return "a Vera começou a medir; leva uns minutos e eu aviso aqui quando terminar";
    }
    case "gerar_contra_ataque":
      await consumeBudget(ctx, businessId, 2);
      await job("post com o seu diferencial", args);
      return "a Nina começou o post com o seu diferencial; eu aviso aqui quando ficar pronto";
    case "responder_pergunta_ia":
      await consumeBudget(ctx, businessId, 2);
      await job("post que responde a pergunta (Vera + Nina)", args);
      return "a Vera está escrevendo a resposta e a Nina o post; eu aviso aqui quando ficar pronto";
    case "dispensar_tendencia":
      await ctx.db.patch(args.tendencia_id as Id<"trends">, { status: "descartada", dismissedByUser: true });
      return "tendência tirada do radar";
    case "convidar_pessoa": {
      const business = (await ctx.db.get(businessId))!;
      if (!userId) throw new ConvexError("entre na sua conta para convidar");
      const res = await inviteMember(
        ctx,
        { businessId, userId, business },
        { email: args.email as string, role: args.papel as PermRole, phone: args.whatsapp as string | undefined },
      );
      return res.status === "convidado"
        ? `convite criado; ${String(args.email)} entra pelo link mágico com esse e-mail`
        : res.status === "adicionado"
          ? "pessoa adicionada à equipe"
          : "papel atualizado";
    }
    case "definir_autonomia": {
      const types = expandAutonomyTarget(String(args.tipo));
      const modo = args.modo as AutonomyMode;
      const prefs = await prefsRow(ctx, businessId, userId);
      const business = await ctx.db.get(businessId);
      const autonomy: Autonomy = applyAutonomyChange(prefs?.autonomy ?? {}, types, modo, business?.autoPublish);
      const now = Date.now();
      // Respostas no automático só valem para avaliações que chegarem DEPOIS (nada de aprovar o acervo antigo).
      const repliesOn = types.some((t) => !isPostType(t)) && modo === "automatico";
      await upsertPrefs(ctx, businessId, userId, prefs, { autonomy, ...(repliesOn ? { autonomySince: now } : {}) });
      // Compatibilidade: o Estúdio e o publicador antigo leem businesses.autoPublish.
      if (types.some(isPostType) && can(role, "conteudo_publicar")) {
        const next = autoPublishFrom(autonomy, business?.autoPublish);
        if (business && Boolean(business.autoPublish) !== next) await ctx.db.patch(businessId, { autoPublish: next });
      }
      const what = String(args.tipo) === "todos" ? "tudo" : AUTONOMY_LABEL[types[0]];
      return modo === "automatico" ? `${what} no automático: eu faço sozinho e te aviso` : `${what} só com o seu OK`;
    }
    case "ajustar_avisos": {
      const prefs = await prefsRow(ctx, businessId, userId);
      const notices = {
        mode: (args.modo as "resumo_diario" | "tudo" | undefined) ?? prefs?.notices?.mode ?? "resumo_diario",
        hour: (args.hora as number | undefined) ?? prefs?.notices?.hour ?? DEFAULT_DIGEST_HOUR,
      };
      await upsertPrefs(ctx, businessId, userId, prefs, { notices });
      return notices.mode === "tudo"
        ? `vou te avisar de tudo na hora (e o resumo às ${notices.hour}h)`
        : `resumo diário às ${notices.hour}h; urgências eu aviso na hora`;
    }
    case "definir_canal": {
      const canal = String(args.canal) as "whatsapp" | "telegram" | "automatico";
      await setNoticeChannelFor(ctx, businessId, userId, canal === "automatico" ? null : canal);
      return canal === "automatico"
        ? "avisos, resumo e prévias vão pelo último canal que você usar"
        : `avisos, resumo e prévias agora vão pelo ${canal === "telegram" ? "Telegram" : "WhatsApp"}`;
    }
    case "ajustar_identidade": {
      const r = identityPatchFromArgs(args, (await ctx.db.get(businessId))?.brandKit);
      if ("erro" in r) throw new ConvexError(r.erro);
      await patchBrandKit(ctx, businessId, r.patch);
      // QA2-L N-03: o registro diz O QUE ficou salvo (o modelo lia só "ajustada" e depois negava a troca).
      return `salvo na Identidade da Casa: ${r.label.replace(/^Identidade da Casa:\s*/, "")}; os próximos posts saem assim`;
    }
    case "lembrar_preferencia": {
      const topic = isBrandTopic(args.assunto) ? args.assunto : undefined;
      if (typeof args.esquecer === "string") {
        for (const row of await ctx.db
          .query("ownerPrefs")
          .withIndex("by_business", (q) => q.eq("businessId", businessId))
          .take(50))
          if (row.learned?.some((l) => l.text === args.esquecer)) await ctx.db.patch(row._id, { learned: row.learned.filter((l) => l.text !== args.esquecer) });
        if (!args.texto) return `esqueci: “${args.esquecer}”`;
      }
      const business = await ctx.db.get(businessId);
      const real = Boolean(business && !business.isDemo);
      const origin = real ? await learnedSource(ctx, businessId, userId, topic) : undefined;
      const prefs = await prefsRow(ctx, businessId, userId);
      await upsertPrefs(ctx, businessId, userId, prefs, {
        learned: addLearned(prefs?.learned ?? [], String(args.texto), Date.now(), { ...(topic ? { topic } : {}), ...(origin ? { origin } : {}) }),
      });
      // Cor dita pelo dono entra no visual dos posts, sem tocar no que ele já confirmou na Identidade da Casa.
      const kit = business?.brandKit;
      const colors = real && topic === "cores" && !kit?.confirmed ? colorsInText(String(args.texto)) : [];
      if (colors.length && can(role, "negocio_editar"))
        await patchBrandKit(ctx, businessId, {
          colors: completeColors({ primary: colors[0], ...(colors[1] ? { secondary: colors[1] } : {}) }),
          confirmed: true,
          source: "manual",
          // Palpites tirados do Instagram não viram regra junto com a cor.
          voice: undefined,
          dos: undefined,
          donts: undefined,
          motifs: undefined,
        });
      return real ? "guardado: vale para os próximos posts" : "anotado: vou lembrar disso nas próximas conversas";
    }
    case "adicionar_concorrente": {
      const business = (await ctx.db.get(businessId))!;
      await ctx.db.insert("competitors", {
        businessId,
        name: args.nome as string,
        neighborhood: business.neighborhood,
        ...(args.site ? { website: args.site as string } : {}),
        ...(args.instagram ? { instagram: args.instagram as string } : {}),
        rating: 0,
        reviewCount: 0,
        postsPerWeek: 0,
        topFormats: [],
        strengths: [],
        notes: "Cadastrado pelo dono no Assistente.",
        origin: "manual",
        sources: [],
        updatedAt: Date.now(),
      });
      return `${String(args.nome)} entrou na lista de concorrentes; o Theo inclui na próxima rodada de mercado`;
    }
    case "mudar_horario": {
      const base = await listKnowledge(ctx, businessId);
      const replaced = hoursReplacedBy(base.filter((k) => k.kind === "fato"), args.fato as string);
      // Horário especial que já passou sai junto (limpeza barata, vai para o histórico).
      const gone = [...replaced, ...base.filter((k) => isSpecialHours(k.text) && !stillValid(k.text) && !replaced.includes(k))];
      if (base.length - gone.length >= 40) throw new ConvexError("a base já tem 40 itens; tire um item antigo antes");
      for (const k of gone) await archiveKnowledge(ctx, k, "Horário trocado pelo dono no Assistente");
      await ctx.db.insert("knowledge", { businessId, kind: "fato", text: args.fato as string, createdAt: Date.now() });
      const saved = "horário salvo na página e nos próximos posts (no Google e no iFood você muda por lá)";
      if (!args.avisar) return saved;
      const ready = (await libraryRows(ctx, businessId, userId)).filter((m) => usableMedia(m) && m.kind === "image" && m.derivation !== "arte_ia");
      const photo = searchMedia(ready, "fachada ambiente salão loja balcão equipe")[0] ?? ready.sort((x, y) => y.createdAt - x.createdAt)[0];
      if (!photo) return `${saved}; o post de aviso ficou para depois, porque ainda não tem foto pronta`;
      try {
        await consumeBudget(ctx, businessId, 2);
      } catch (error) {
        if (error instanceof ConvexError) return `${saved}; o post de aviso não saiu: ${short(error.data, 100)}`;
        throw error;
      }
      const when = (args.fato as string).replace(/^Horário (?:especial em|de funcionamento:) /, "");
      await startJob(ctx, {
        businessId,
        userId,
        threadId,
        tool: "criar_rascunho_post",
        // Foto escolhida aqui: o assunto é o aviso, não um prato que precise aparecer na galeria.
        args: { tema: corta(`Aviso aos clientes, só isto: nosso horário ${args.sempre ? "mudou" : "especial"}: ${when}`, 200), extras: { format: "foto", formatoPedido: "post", mediaIds: [photo._id] } },
        label: "post de aviso do horário",
        channel: origin.channel,
        phone: origin.phone,
        telegramUserId: origin.telegramUserId,
      });
      return `${saved}; a Nina começou o post de aviso e eu mando aqui para você aprovar`;
    }
    case "salvar_endereco":
    case "salvar_telefone":
    case "salvar_politica": {
      // Upsert por prefixo/tipo: um fato ativo de cada; os antigos vão para o arquivo (desfazer restaura).
      const plan = operationalFactPlan(tool as OperationalSaveTool, { endereco: "", telefone: "", tipo: "", texto: "", fato: String(args.fato ?? "") });
      if ("erro" in plan) throw new ConvexError(plan.erro);
      const base = await listKnowledge(ctx, businessId);
      const gone = base.filter((k) => k.kind === "fato" && hasFactPrefix(k.text, plan.prefix));
      if (base.length - gone.length >= 40) throw new ConvexError("a base já tem 40 itens; tire um item antigo antes");
      for (const k of gone) await archiveKnowledge(ctx, k, plan.arquivo);
      await ctx.db.insert("knowledge", { businessId, kind: "fato", text: plan.fato, audience: "publico", createdAt: Date.now() });
      const semArtigo = plan.nome.replace(/^[oa] /, "");
      if (tool === "salvar_politica") return `${semArtigo} salva; as respostas aos clientes já usam ela`;
      return `${semArtigo} salvo; vale para as respostas aos clientes e os próximos posts (no Google e no iFood você muda por lá)`;
    }
    case "criar_oferta": {
      const offer = offerText(args.oferta as string, (args.validade as string | undefined) ?? "", Date.now());
      if ("erro" in offer) throw new ConvexError(offer.erro);
      await consumeBudget(ctx, businessId, 2);
      // Mesma oferta de novo não duplica o cadastro.
      if (!(await listKnowledge(ctx, businessId)).some((k) => k.text === offer.texto))
        await ctx.db.insert("knowledge", { businessId, kind: "oferta", text: offer.texto, createdAt: Date.now() });
      await startJob(ctx, {
        businessId,
        userId,
        threadId,
        tool: "criar_rascunho_post",
        args: { tema: corta(offer.texto, 200), extras: { objetivo: "venda", linkRastreado: true } },
        label: `post da oferta “${short(offer.texto, 60)}”`,
        channel: origin.channel,
        phone: origin.phone,
        telegramUserId: origin.telegramUserId,
      });
      return "oferta cadastrada; a Nina começou o post e eu mando aqui com o link para você aprovar";
    }
    case "tirar_da_base": {
      const row = (await ctx.db.get(args.item_id as Id<"knowledge">))!;
      await archiveKnowledge(ctx, row, "Tirado pelo dono no Assistente");
      return `“${short(row.text, 100)}” saiu da base; confira os posts da fila que falam disso`;
    }
    case "desfazer":
      return runUndo(ctx, { businessId, userId, threadId }, args);
    default:
      throw new ConvexError("ferramenta desconhecida");
  }
}

// ---------- Trabalho assíncrono do copiloto (jobs) ----------
// A confirmação só agenda; quando a Nina/o agente/a coleta termina (ou falha), o resultado volta como
// mensagem do assistente NA conversa que pediu — no canal do pedido (no WhatsApp, com a prévia e os botões).
// Falha técnica tenta de novo até 3 vezes com espera crescente (lib/autonomy.retryDelayMs); falha em
// linguagem de dono (biblioteca vazia, orçamento, trava) é definitiva.

/** Tempo depois do qual uma tentativa "rodando" é dada como perdida (action morta): o teto de uma action é 10 min. */
export const JOB_STALE_MS = 15 * 60 * 1000;

const AGENT_OF_TOOL: Record<string, (args: Record<string, unknown>) => string> = {
  rodar_agente: (a) => String(a.agente),
  coletar_avaliacoes: () => "lia",
  medir_visibilidade_ia: () => "vera",
  gerar_contra_ataque: () => "nina",
  responder_pergunta_ia: () => "nina",
  mudar_formato: () => "nina", // QA-T6
};
const WHO: Record<string, string> = {
  nina: "A Nina",
  lia: "A Lia",
  theo: "O Theo",
  davi: "O Davi",
  radar: "O Radar",
  maya: "A Maya",
  vera: "A Vera",
};

/** Início da tentativa atual (a staleness e a execução do agente contam a partir dela). */
export const attemptStart = (job: Pick<Doc<"copilotJobs">, "nextRunAt" | "createdAt">) => job.nextRunAt ?? job.createdAt;

async function startJob(
  ctx: MutationCtx,
  job: {
    businessId: Id<"businesses">;
    userId: Id<"users">;
    threadId: Id<"chatThreads">;
    tool: string;
    args: Record<string, unknown>;
    label: string;
    channel?: Channel;
    phone?: string;
    telegramUserId?: string;
  },
): Promise<Id<"copilotJobs">> {
  const now = Date.now();
  const jobId = await ctx.db.insert("copilotJobs", {
    businessId: job.businessId,
    userId: job.userId,
    threadId: job.threadId,
    tool: job.tool,
    args: JSON.stringify(job.args),
    label: job.label,
    status: "rodando",
    createdAt: now,
    attempts: 1,
    nextRunAt: now,
    ...(job.channel ? { channel: job.channel } : {}),
    ...(job.phone ? { originPhone: job.phone } : {}),
    ...(job.telegramUserId ? { originTelegramUserId: job.telegramUserId } : {}),
  });
  await ctx.scheduler.runAfter(0, internal.copilot.runJob, { jobId, attempt: 1 });
  return jobId;
}

export const jobById = internalQuery({
  args: { jobId: v.id("copilotJobs") },
  handler: async (ctx, { jobId }) => ctx.db.get(jobId),
});

export const runJob = internalAction({
  // attempt: qual tentativa este agendamento executa (agendamento velho de uma tentativa já substituída não roda).
  args: { jobId: v.id("copilotJobs"), attempt: v.optional(v.number()) },
  handler: async (ctx, { jobId, attempt = 1 }): Promise<void> => {
    const job = await ctx.runQuery(internal.copilot.jobById, { jobId });
    if (!job || job.status !== "rodando" || (job.attempts ?? 1) !== attempt) return;
    const { businessId, userId } = job;
    const args = parseArgs(job.args);
    let postId: Id<"posts"> | undefined;
    let note: string | undefined;
    try {
      switch (job.tool) {
        case "criar_rascunho_post": {
          // Pedido dirigido: formato, fotos (ids já validados na proposta) e objetivo vão direto à Nina;
          // o resto (descrição livre das fotos, personagem) segue no brief.
          const extras = args.extras as Record<string, unknown> | undefined;
          const fmt = extras?.format;
          postId = await ctx.runAction(internal.nina.generate, {
            businessId,
            ...(extras?.comPersonagem === true && (fmt === undefined || fmt === "reel") ? { withCharacter: true } : {}),
            ...(typeof extras?.characterId === "string" ? { characterId: extras.characterId as Id<"characters"> } : {}),
            trendId: (args.tendencia_id as Id<"trends">) || undefined,
            insightId: (args.insight_id as Id<"insights">) || undefined,
            brief: briefWithExtras(args.tema as string | undefined, extras),
            userId,
            format: fmt === "reel" || fmt === "carrossel" || fmt === "foto" ? fmt : undefined,
            ...(Array.isArray(args.avaliacoes) && args.avaliacoes.length ? { avaliacaoIds: args.avaliacoes as Id<"signals">[] } : {}),
            mediaIds: Array.isArray(extras?.mediaIds) && extras.mediaIds.length ? (extras.mediaIds as Id<"media">[]) : undefined,
            objetivo: typeof extras?.objetivo === "string" ? extras.objetivo : undefined,
          });
          break;
        }
        case "mudar_formato": {
          // QA-T6: mesmo tema e mesmas fotos, formato novo; o antigo sai da fila só depois do novo existir.
          const old = await ctx.runQuery(internal.copilot.postForJob, { postId: args.post_id as Id<"posts"> });
          if (!old) throw new ConvexError("o post não existe mais");
          const fmt = args.formato as "reel" | "carrossel" | "foto";
          postId = await ctx.runAction(internal.nina.generate, {
            businessId,
            userId,
            brief: corta(`${old.title}: ${old.hook} (mesmo tema do post anterior, agora como ${FORMAT_NAME[fmt]})`, 400),
            format: fmt,
            mediaIds: [...new Set(old.takes.map((t) => t.mediaId))].slice(0, 10),
            ...(old.trendId ? { trendId: old.trendId } : {}),
          });
          if (postId) await ctx.runMutation(internal.copilot.retireReplacedPost, { postId: old._id, by: postId });
          break;
        }
        case "melhorar_foto":
        case "gerar_arte": {
          const onde = typeof args.onde === "string" ? Number(args.onde) : NaN;
          const out = await createAiImage(ctx, {
            businessId,
            userId,
            mode: job.tool === "melhorar_foto" ? "melhorar" : "arte",
            ...(typeof args.media_id === "string" ? { mediaId: args.media_id as Id<"media"> } : {}),
            ...(typeof args.post_id === "string" && Number.isFinite(onde) ? { postId: args.post_id as Id<"posts">, take: onde - 1 } : {}),
            ...(typeof args.tema === "string" ? { tema: args.tema } : {}),
            ...(typeof args.fundo === "string" && args.fundo ? { fundo: args.fundo } : {}),
          });
          if (out.swapped && typeof args.post_id === "string") postId = args.post_id as Id<"posts">;
          break;
        }
        case "refazer_cena":
          ({ postId, note } = await redoScene(ctx, args.post_id as Id<"posts">, String(args.onde ?? ""), typeof args.pedido === "string" ? args.pedido : ""));
          break;
        case "refazer_video": {
          const out = await ctx.runAction(internal.direcao.refazerVideo, {
            businessId,
            postId: args.post_id as Id<"posts">,
            ...(typeof args.pedido === "string" ? { pedido: args.pedido } : {}),
          });
          if (!out.ok) throw new ConvexError(out.mensagem);
          postId = args.post_id as Id<"posts">;
          note = out.motivo;
          break;
        }
        case "rodar_agente": {
          const agente = String(args.agente);
          // A Maya lê o diário de hoje de quem pediu.
          if (agente === "maya") await ctx.runAction(internal.maya.plan, { businessId, userId });
          else if (agente === "lia") await ctx.runAction(internal.lia.run, { businessId });
          else if (agente === "theo") await ctx.runAction(internal.theo.run, { businessId });
          else if (agente === "davi") await ctx.runAction(internal.davi.run, { businessId });
          else if (agente === "radar") await ctx.runAction(internal.radar.run, { businessId });
          else if (agente === "nina") postId = await ctx.runAction(internal.nina.generate, { businessId, userId });
          else if (agente === "vera")
            await ctx.runAction(internal.vera.run, { businessId, visibilityRunId: args.visibilityRunId as Id<"visibilityRuns"> });
          else throw new ConvexError("agente inválido");
          break;
        }
        case "coletar_avaliacoes":
          await ctx.runAction(internal.ingest.sync.syncProvider, {
            businessId,
            provider: args.fonte as "google_places" | "instagram" | "apify_google_maps" | "apify_reclameaqui" | "apify_ifood",
          });
          break;
        case "gerar_contra_ataque":
          postId = await ctx.runAction(internal.theo.counterAttackFor, {
            businessId,
            userId,
            competitorId: args.concorrente_id as Id<"competitors">,
          });
          break;
        case "responder_pergunta_ia": {
          const asked = (args.pergunta as string | undefined)?.trim() || undefined;
          const out = await ctx.runAction(internal.vera.answerContentFor, { businessId, userId, question: asked });
          postId = out.postId;
          // Só perguntas medidas pela Vera vão ao FAQ: se a pedida não é uma delas, o dono precisa saber qual foi.
          if (asked && out.question.toLowerCase() !== corta(asked.toLowerCase(), 200))
            note = `A pergunta que você mandou não está entre as que a Vera mediu, então respondi “${short(out.question, 140)}” (lá a IA não cita a casa).`;
          break;
        }
        case "medir_visibilidade_ia":
          await ctx.runAction(internal.vera.run, { businessId, visibilityRunId: args.visibilityRunId as Id<"visibilityRuns"> });
          break;
        default:
          throw new ConvexError("pedido desconhecido");
      }
    } catch (error) {
      // ConvexError já vem em linguagem de dono (biblioteca vazia, orçamento, trava): definitiva. O resto tenta de novo.
      if (error instanceof ConvexError) {
        await ctx.runMutation(internal.copilot.finishJob, { jobId, ok: false, error: String(error.data) });
      } else {
        await ctx.runMutation(internal.copilot.failAttempt, { jobId, attempt, error: short((error as Error).message ?? "erro", 200) });
      }
      return;
    }
    await ctx.runMutation(internal.copilot.finishJob, { jobId, ok: true, ...(postId ? { postId } : {}), ...(note ? { note } : {}) });
  },
});

// ---------- QA-T6 · jobs de edição que gastam orçamento ----------

export const postForJob = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => ctx.db.get(postId),
});

/** Formato novo pronto: o post antigo sai da fila (rejeitado), com a mesma limpeza do rejeitar. */
export const retireReplacedPost = internalMutation({
  args: { postId: v.id("posts"), by: v.id("posts") },
  handler: async (ctx, { postId, by }) => {
    const post = await ctx.db.get(postId);
    if (!post || postId === by) return;
    if (post.status === "aprovacao") await rejectPost(ctx, post);
    else if (post.status === "agendado" || post.status === "rascunho") await ctx.db.patch(postId, { status: "rejeitado" });
  },
});

/** Contexto do "refaz a cena": o post, a mídia atual da cena e as candidatas da galeria (fora do post). */
export const redoSceneContext = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const business = await ctx.db.get(post.businessId);
    const used = new Set(post.takes.map((t) => t.mediaId as string));
    const rows = (
      await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
        .order("desc")
        .take(300)
    ).filter(
      (m) =>
        m.status === "pronto" &&
        !m.excluded &&
        (!m.uploaderUserId || m.uploaderUserId === post.createdByUserId) &&
        (post.format !== "foto" || m.kind === "image"),
    );
    const media = rows.map((m) => ({
      id: m._id,
      used: used.has(m._id),
      description: m.description ?? m.filename,
      tags: m.tags ?? [],
      quality: m.quality ?? 5,
      usage: m.usageCount ?? 0,
    }));
    return { post, media, businessName: business?.name ?? "", niche: business?.niche ?? "" };
  },
});

/**
 * "Refaz a cena 3": outra foto da galeria (a mais parecida com a atual que o post ainda não usa) e um texto
 * novo da Nina para a tela (sem prometer nada: passa pela trava). Sem IA, só a foto muda.
 */
async function redoScene(ctx: ActionCtx, postId: Id<"posts">, onde: string, pedido: string): Promise<{ postId: Id<"posts">; note?: string }> {
  const data = await ctx.runQuery(internal.copilot.redoSceneContext, { postId });
  if (!data) throw new ConvexError("o post não existe mais");
  const where = sceneIndex(data.post, onde);
  if (where === null) throw new ConvexError("não achei essa cena no post");
  const i = where === "capa" ? 0 : where;
  const current = data.media.find((m) => m.id === data.post.takes[i]?.mediaId);
  const words = new Set([...(current?.tags ?? []), ...(current?.description ?? "").toLowerCase().split(/\s+/)]);
  const candidates = data.media
    .filter((m) => !m.used)
    .map((m) => ({ m, score: m.tags.filter((t) => words.has(t)).length * 2 + m.quality / 5 - m.usage / 10 }))
    .sort((a, b) => b.score - a.score);
  const media = candidates[0]?.m;
  const before = i === 0 && data.post.format !== "reel" ? data.post.hook : (data.post.takes[i]?.overlay ?? "");
  let texto: string | undefined;
  if (hasGemini()) {
    try {
      const out = await geminiJson<{ texto: string }>({
        system: `Você é a Nina, roteirista de posts de ${data.businessName || "um pequeno comércio"} (${data.niche}). Reescreva o texto curto que aparece na tela de UMA cena de um post do Instagram: até 60 caracteres, português do Brasil, direto, sem travessão, sem hashtag, sem prometer preço, desconto, brinde ou prazo.`,
        parts: [
          {
            text: `Título do post: ${data.post.title}\nTexto atual da cena: ${before || "(sem texto)"}\nFoto nova da cena: ${media?.description ?? current?.description ?? ""}\n${pedido ? `Pedido do dono: ${pedido}\n` : ""}Responda só o texto novo.`,
          },
        ],
        schema: { type: "OBJECT", required: ["texto"], properties: { texto: { type: "STRING" } } },
        temperature: 0.8,
        maxOutputTokens: 200,
        retries: 1,
        timeoutMs: 30000,
      });
      texto = cut(out.texto?.replace(/\s+/g, " ").replace(/[—–]/g, ","), 60) || undefined;
      if (texto) {
        const mostrada = media?.id ?? current?.id;
        const ficha: Fato[] = await ctx.runQuery(internal.fatos.daCasa, { businessId: data.post.businessId, ...(mostrada ? { mediaIds: [mostrada] } : {}) });
        const { pecas } = await conferirFatos([{ id: "cena", text: texto }], [...ficha, ...(pedido ? [{ id: "P1", texto: `O dono pediu: ${pedido}`, fonte: "dono" as const }] : [])], { postAt: data.post.scheduledFor });
        texto = corta(pecas[0].text, 60) || undefined;
      }
    } catch {
      texto = undefined;
    }
  }
  if (!media && !texto) throw new ConvexError("não achei outra foto na galeria para essa cena; mande uma foto nova aqui que eu uso");
  const changed: string = await ctx.runMutation(internal.copilot.applyRedoScene, {
    postId,
    onde: String(i + 1),
    ...(texto && texto !== before ? { texto } : {}),
    ...(media ? { mediaId: media.id } : {}),
  });
  return { postId, note: changed };
}

export const applyRedoScene = internalMutation({
  args: { postId: v.id("posts"), onde: v.string(), texto: v.optional(v.string()), mediaId: v.optional(v.id("media")) },
  handler: async (ctx, { postId, onde, texto, mediaId }): Promise<string> => {
    const post = await ctx.db.get(postId);
    if (!post || !["rascunho", "aprovacao", "aprovado", "agendado"].includes(post.status)) throw new ConvexError("esse post já saiu da fila");
    const media = mediaId ? await ctx.db.get(mediaId) : null;
    // Texto novo que promete o que não está cadastrado: fica o texto antigo (só a foto muda).
    const safe = texto && !inventedPromises(texto, await profileTextFor(ctx.db, post.businessId)).length ? texto : undefined;
    const notes: string[] = [];
    let current = post;
    for (const edit of [safe ? { onde, texto: safe } : null, media ? { onde, mediaId: media._id, mediaKind: media.kind, mediaSeconds: media.durationSec } : null]) {
      if (!edit) continue;
      const out = applyPostEdit(current as unknown as EditablePost, edit);
      if ("erro" in out) continue;
      await ctx.db.patch(postId, { ...(out.patch as Partial<Doc<"posts">>), editedAt: Date.now() });
      notes.push(...out.changes);
      current = (await ctx.db.get(postId))!;
    }
    if (!notes.length) throw new ConvexError("não consegui refazer essa cena; diga o texto ou a foto que você quer");
    const after = await afterPostEdit(ctx, post, true);
    return `${notes.join("; ")}${after}`;
  },
});

/** Pedido detalhado (formato, fotos, objetivo, personagem) em texto no brief da Nina, até ela aceitar os campos. */
function briefWithExtras(tema: string | undefined, extras: Record<string, unknown> | undefined): string | undefined {
  const notes: string[] = [];
  if (extras?.formatoPedido) notes.push(`formato pedido: ${String(extras.formatoPedido)}`);
  if (extras?.objetivo) notes.push(`objetivo: ${String(extras.objetivo)}`);
  if (extras?.fotosDescricao) notes.push(`usar as fotos: ${String(extras.fotosDescricao)}`);
  if (Array.isArray(extras?.mediaIds) && extras.mediaIds.length)
    notes.push(`usar as mídias escolhidas pelo dono (${extras.mediaIds.length})`);
  if (extras?.comPersonagem) notes.push("com o personagem da marca do Estúdio aparecendo, desenhado pela plataforma");
  const text = [tema?.trim(), notes.length ? `(${notes.join("; ")})` : ""].filter(Boolean).join(" ");
  return text ? corta(text, 400) : undefined;
}

/**
 * Tentativa falhou por erro técnico: agenda a próxima com espera crescente (até 3 no total) ou, sem
 * tentativas, fecha o job com o aviso na conversa. Só a tentativa atual decide (idempotente).
 */
export const failAttempt = internalMutation({
  args: { jobId: v.id("copilotJobs"), attempt: v.number(), error: v.string() },
  handler: async (ctx, { jobId, attempt, error }): Promise<void> => {
    await retryOrFail(ctx, jobId, attempt, error);
  },
});

/** Retentativa (ou falha definitiva) da tentativa `attempt`. Usado pelo runJob e pelo vigia. */
export async function retryOrFail(
  ctx: MutationCtx,
  jobId: Id<"copilotJobs">,
  attempt: number,
  error: string,
): Promise<"retry" | "failed" | "skip"> {
  const job = await ctx.db.get(jobId);
  if (!job || job.status !== "rodando" || (job.attempts ?? 1) !== attempt) return "skip";
  if (!shouldRetry(attempt, true)) {
    await finishJobDoc(ctx, { jobId, ok: false });
    return "failed";
  }
  const delay = retryDelayMs(attempt);
  const next = attempt + 1;
  await ctx.db.patch(jobId, { attempts: next, nextRunAt: Date.now() + delay, lastError: short(error, 200) });
  await ctx.scheduler.runAfter(delay, internal.copilot.runJob, { jobId, attempt: next });
  return "retry";
}

export const finishJob = internalMutation({
  args: {
    jobId: v.id("copilotJobs"),
    ok: v.boolean(),
    postId: v.optional(v.id("posts")),
    error: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => finishJobDoc(ctx, args),
});

/**
 * Fecha o job (uma vez só) e manda o resultado para a conversa que pediu. Usado também pelo vigia.
 * `note`: frase extra no sucesso (ex.: a pergunta respondida não foi a pedida).
 */
export async function finishJobDoc(
  ctx: MutationCtx,
  { jobId, ok, postId, error, note }: { jobId: Id<"copilotJobs">; ok: boolean; postId?: Id<"posts">; error?: string; note?: string },
): Promise<void> {
  const job = await ctx.db.get(jobId);
  if (!job || job.status !== "rodando") return;
  const thread = await ctx.db.get(job.threadId);
  // O aviso vai para o canal em que o pedido foi feito/confirmado (conversa única web + WhatsApp).
  const channel = job.channel ?? thread?.channel ?? "web";
  const args = parseArgs(job.args);
  // Agentes gravam a própria execução: é ela que diz se deu certo (alguns marcam erro sem lançar).
  const agent = AGENT_OF_TOOL[job.tool]?.(args);
  const run = agent
    ? (
        await ctx.db
          .query("agentRuns")
          .withIndex("by_business", (q) => q.eq("businessId", job.businessId))
          .order("desc")
          .take(30)
      ).find((r) => r.agent === agent && r.startedAt >= attemptStart(job) - 1000)
    : undefined;
  const failed = !ok || run?.status === "erro";
  const post = !failed && postId ? await ctx.db.get(postId) : null;
  const simple = !(await ctx.db.get(job.businessId))?.isDemo;
  const content = failed
    ? [
        jobFailureText(job.tool, agent, error ?? (run?.status === "erro" ? run.detail : undefined), channel, args),
        job.tool === "melhorar_foto" && args.fundo ? photoFailurePostNote(await postsWithPhoto(ctx, job, args)) : "",
      ]
        .filter(Boolean)
        .join(" ")
    : [jobSuccessText(job, agent, run?.detail, post, channel, simple), post ? await offerLinkNote(ctx, job, post, args) : "", note].filter(Boolean).join(" ");
  const now = Date.now();
  await ctx.db.patch(job._id, {
    status: failed ? "erro" : "ok",
    result: short(content, 300),
    finishedAt: now,
    ...(post ? { postId: post._id } : {}),
  });
  if (!thread) return;
  const messageId = await ctx.db.insert("chatMessages", {
    threadId: thread._id,
    role: "assistant",
    content,
    status: "ok",
    createdAt: now,
    channel,
  });
  await ctx.db.patch(thread._id, { updatedAt: now });
  // A entrega no canal só dispara sozinha na transição gerando→ok: aqui é explícita (texto e depois a prévia).
  if (isMessagingChannel(channel))
    await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, { messageId, ...(post ? { previewPostId: post._id } : {}) });
}

/** Oferta rápida: o post pronto já ganha o link rastreado (sem WhatsApp cadastrado, diz o que falta). */
async function offerLinkNote(ctx: MutationCtx, job: Doc<"copilotJobs">, post: Doc<"posts">, args: Record<string, unknown>): Promise<string> {
  if ((args.extras as Record<string, unknown> | undefined)?.linkRastreado !== true) return "";
  const business = await ctx.db.get(job.businessId);
  const site = siteBase();
  if (!business || !site) return "";
  try {
    // ensureLinkForPost confere tudo antes de gravar: capturar aqui não deixa nada pela metade.
    const link = await ensureLinkForPost(ctx, { business, userId: job.userId }, post);
    return `Link da oferta, que conta os cliques: ${site}/r/${link.code} (ponha na bio ou mande no WhatsApp).`;
  } catch (error) {
    if (error instanceof ConvexError) return `O link da oferta ficou de fora: ${String(error.data)}`;
    throw error;
  }
}

function jobSuccessText(
  job: Doc<"copilotJobs">,
  agent: string | undefined,
  detail: string | undefined,
  post: Doc<"posts"> | null,
  channel: string,
  simple = false,
): string {
  // Negócio real no canal: a prévia já traz o motivo e os botões; aqui basta uma frase.
  if (simple && post && isMessagingChannel(channel) && (job.tool === "criar_rascunho_post" || agent === "nina")) {
    const asked = ((parseArgs(job.args) as { extras?: { format?: unknown } }).extras ?? {}).format;
    const short3 = asked === "reel" && post.format !== "reel" ? " Para virar vídeo, preciso de pelo menos 3 fotos desse assunto." : "";
    const basic = /roteiro base/i.test(post.rationale) ? " O texto saiu bem simples desta vez. Leia com calma antes de dizer Pode." : "";
    return `Fiz o post: **“${short(post.title, 90)}”**. Olha como ficou.${basic}${short3}`;
  }
  if (job.tool === "criar_rascunho_post" || agent === "nina") {
    if (!post) return "A Nina terminou o roteiro: está na fila de aprovação em Posts.";
    const whatsapp = isMessagingChannel(channel);
    const notes: string[] = [];
    if (/roteiro base/i.test(post.rationale))
      notes.push("A IA estava fora do ar, então é um roteiro base: revise o texto antes de aprovar.");
    // QA-T4: diz O QUE conferir ("o texto usa clichê (…)"); "deixou um alerta" sozinho não dizia nada.
    else if (post.rationale.startsWith("⚠️ Revise")) notes.push(reviseNote(post.rationale));
    const base = parseArgs(job.args).avaliacoesTexto;
    if (typeof base === "string" && base) notes.push(base);
    // QA-T4: pediu Reel e veio outro formato (Reel precisa de 3+ fotos/vídeos): o dono fica sabendo por quê.
    const asked = ((parseArgs(job.args) as { extras?: { format?: unknown } }).extras ?? {}).format;
    if (asked === "reel" && post.format !== "reel")
      notes.push(`Saiu como ${post.format === "carrossel" ? "carrossel" : "post de foto"}: o Reel precisa de pelo menos 3 fotos ou vídeos do assunto. Mande mais aqui e me peça o Reel de novo.`);
    if (post.format === "reel" && !whatsapp)
      notes.push(serverRenderConfigured()
          ? "É um Reel: ao aprovar em Posts, o vídeo é gerado no servidor e o post fica agendado."
          : "É um Reel: gere o vídeo em Posts antes de aprovar.");
    return [
      `A Nina terminou: **“${short(post.title, 90)}”** está na fila de aprovação${whatsapp ? ". Mando a prévia aqui embaixo." : " em Posts."}`,
      ...notes,
    ].join(" ");
  }
  // I2: imagem com IA pronta (nova na biblioteca; com post, já trocada na cena).
  if (job.tool === "melhorar_foto" || job.tool === "gerar_arte") {
    const what =
      job.tool === "melhorar_foto"
        ? parseArgs(job.args).fundo
          ? "A foto com o fundo trocado por IA (conferida com a original)"
          : "A foto com luz e cor ajustadas (sem IA)"
        : "A arte de fundo gerada por IA";
    const base = `${what} está na biblioteca, em Posts, com o selo${job.tool === "melhorar_foto" ? " (a original continua lá)" : ""}.`;
    if (!post) return base;
    return `${base} Já coloquei em **“${short(post.title, 90)}”**${isMessagingChannel(channel) ? ". Mando a prévia aqui embaixo." : "."}`;
  }
  // QA-T6: "refaz a cena": o que mudou e a prévia logo abaixo.
  if (job.tool === "refazer_cena" && post) {
    const whatsapp = isMessagingChannel(channel);
    return `Refiz essa parte de **“${short(post.title, 90)}”**${whatsapp ? ". Mando a prévia aqui embaixo." : ". Veja em Posts."}`;
  }
  if (job.tool === "refazer_video" && post) {
    const nome = post.direcao ? ` no estilo ${ESTILO[post.direcao.estilo as Estilo].nome}` : "";
    return `Redesenhei o vídeo de **“${short(post.title, 90)}”**${nome}.${isMessagingChannel(channel) ? "" : " O vídeo novo aparece em Posts quando terminar."}`;
  }
  const who = WHO[agent ?? ""] ?? "O agente";
  const what = detail ? `: ${short(detail, 200).replace(/[.!]+$/, "")}.` : ".";
  return `${who} terminou${what}`;
}

/** Erro técnico (HTTP, chave, stack) não vai para o dono; mensagem de trava/orçamento/biblioteca vai. */
function ownerReason(detail: string | undefined): string | null {
  const d = (detail ?? "").trim();
  if (!d || /https?:|\bHTTP\b|\b[45]\d\d\b|fetch|json|undefined|null|timeout|ECONN|stack|api[_ ]?key|token|Error\b/i.test(d)) return null;
  return d;
}

/**
 * QA2-C N1: posts que seguem com a foto original depois da troca de fundo que falhou: o post do pedido, os
 * que usam a foto (cena ou slide) e os aprovados no mesmo cartão. Só na fila ou agendados.
 */
async function postsWithPhoto(ctx: MutationCtx, job: Doc<"copilotJobs">, args: Record<string, unknown>) {
  const ids = new Set<string>();
  if (typeof args.post_id === "string") ids.add(args.post_id);
  const mediaId = typeof args.media_id === "string" ? args.media_id : "";
  // O cartão de onde a troca saiu: os outros itens dele que mexeram em post (aprovar, agendar, publicar).
  const recent = await ctx.db
    .query("chatMessages")
    .withIndex("by_thread", (q) => q.eq("threadId", job.threadId))
    .order("desc")
    .take(15);
  const card = recent.find((m) => actionsOf(m).some((a) => a.tool === "melhorar_foto" && a.outcome?.status === "confirmada" && parseArgs(a.args).fundo === args.fundo));
  for (const a of card ? actionsOf(card) : [])
    if (a.outcome?.status === "confirmada" && /^(aprovar_post|reagendar_post|publicar_agora)$/.test(a.tool)) {
      const pid = parseArgs(a.args).post_id;
      if (typeof pid === "string") ids.add(pid);
    }
  const out: Array<{ title: string; status: string; when?: string; mine: boolean }> = [];
  const candidates = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", job.businessId))
    .order("desc")
    .take(40);
  for (const p of candidates) {
    if (p.status !== "agendado" && p.status !== "aprovacao") continue;
    if (!visibleToViewer(p.createdByUserId, job.userId)) continue;
    const uses = Boolean(mediaId) && (p.takes.some((t) => t.mediaId === mediaId) || (p.slides ?? []).some((sl) => sl.mediaId === mediaId));
    if (!ids.has(p._id) && !uses) continue;
    out.push({ title: short(p.title, 90), status: p.status, mine: ids.has(p._id), ...(p.status === "agendado" ? { when: formatWhenBr(p.scheduledFor) } : {}) });
  }
  // O post do próprio cartão primeiro (é dele que o dono vai perguntar), depois os agendados.
  return out.sort((a, b) => Number(b.mine) - Number(a.mine) || Number(b.status === "agendado") - Number(a.status === "agendado"));
}

function jobFailureText(
  tool: string,
  agent: string | undefined,
  detail: string | undefined,
  channel: string,
  args: Record<string, unknown> = {},
): string {
  const reason = ownerReason(detail);
  const retry = "Deu um erro do meu lado. Pode pedir de novo daqui a pouco.";
  if (tool === "criar_rascunho_post" || agent === "nina")
    return `A Nina não conseguiu montar o post. ${reason ? libraryHint(reason, channel) : retry}`;
  // QA2-C N9: uma voz só ("A Nina não conseguiu gerar a arte agora (nada foi cobrado)…"), sem repetir.
  if (tool === "melhorar_foto" || tool === "gerar_arte")
    return imageJobFailureText(tool === "gerar_arte" ? "gerar a arte" : args.fundo ? "trocar o fundo da foto" : "melhorar a foto", reason, retry);
  const who = WHO[agent ?? ""] ?? "O agente";
  return `${who} não conseguiu terminar. ${reason ? reason.replace(/([^.!?])$/, "$1.") : retry}`;
}

// ---------- Preferências do dono (ownerPrefs): autonomia, avisos e o que o Ravi aprendeu ----------

async function prefsRow(ctx: QueryCtx | MutationCtx, businessId: Id<"businesses">, userId: Id<"users">) {
  return ctx.db
    .query("ownerPrefs")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
}

async function upsertPrefs(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  current: Doc<"ownerPrefs"> | null,
  patch: Partial<Pick<Doc<"ownerPrefs">, "autonomy" | "notices" | "learned" | "autonomySince" | "lastDigestDay" | "okNoticeAt">>,
): Promise<void> {
  const now = Date.now();
  if (current) await ctx.db.patch(current._id, { ...patch, updatedAt: now });
  else await ctx.db.insert("ownerPrefs", { businessId, userId, ...patch, updatedAt: now });
}

/**
 * Canal dos avisos/resumo/prévias (null = o último usado). Não mexe em updatedAt: ele decide qual
 * autonomia vale entre os membros, e o canal é só preferência de entrega.
 */
async function setNoticeChannelFor(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  channel: "whatsapp" | "telegram" | null,
): Promise<void> {
  const current = await prefsRow(ctx, businessId, userId);
  const patch = { noticeChannel: channel ?? undefined };
  if (current) await ctx.db.patch(current._id, patch);
  else if (channel) await ctx.db.insert("ownerPrefs", { businessId, userId, ...patch, updatedAt: 0 });
}

/** Capacidade de quem decide cada tipo (as preferências de quem não pode decidir não contam para o negócio). */
const AUTONOMY_CAP = (t: AutonomyType) =>
  (isPostType(t) ? "conteudo_publicar" : "avaliacoes_responder") as "conteudo_publicar" | "avaliacoes_responder";

/** Preferências de todos os membros do negócio, com o papel de cada um (para resolveAutonomy). */
async function businessPrefsRows(ctx: QueryCtx | MutationCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("ownerPrefs")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .take(50);
  const out: Array<PrefsRow & { role: PermRole; autonomySince?: number }> = [];
  for (const r of rows) {
    const m = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", r.userId))
      .unique();
    if (m) out.push({ autonomy: r.autonomy, updatedAt: r.updatedAt, role: m.role, autonomySince: r.autonomySince });
  }
  return out;
}

/**
 * Modo de um tipo para o NEGÓCIO (publicador, respostas automáticas, ações do copiloto): ownerPrefs do
 * dono primeiro, depois de quem pode decidir; sem nenhuma, businesses.autoPublish (posts) ou "só com OK".
 * `since`: desde quando a autonomia de respostas vale (só avaliações novas entram no automático).
 */
export async function businessAutonomy(
  ctx: QueryCtx | MutationCtx,
  businessId: Id<"businesses">,
  type: AutonomyType,
  // explicitOnly: ações do copiloto (criar/aprovar no chat) só rodam sozinhas com ownerPrefs explícito; o
  // autoPublish legado só significava "o publicador publica no horário".
  { explicitOnly = false }: { explicitOnly?: boolean } = {},
): Promise<{ mode: AutonomyMode; since?: number }> {
  const business = await ctx.db.get(businessId);
  const rows = (await businessPrefsRows(ctx, businessId)).filter((r) => can(r.role, AUTONOMY_CAP(type)));
  const mode = resolveAutonomy(type, rows, explicitOnly ? false : business?.autoPublish);
  const definers = rows.filter((r) => r.autonomy?.[type]).sort((a, b) => b.updatedAt - a.updatedAt);
  const chosen = definers.find((r) => r.role === "dono") ?? definers[0];
  return { mode, ...(chosen?.autonomySince ? { since: chosen.autonomySince } : {}) };
}

export const autonomyFor = internalQuery({
  args: { businessId: v.id("businesses"), format: v.string() },
  handler: async (ctx, { businessId, format }): Promise<AutonomyMode> =>
    (await businessAutonomy(ctx, businessId, autonomyTypeOfFormat(format))).mode,
});

const autonomyValidator = v.union(v.literal("automatico"), v.literal("so_com_ok"));

/** Tela /configuracoes: as preferências de quem está logado e o modo que vale para o negócio. */
export const prefs = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const mine = await prefsRow(ctx, businessId, ctx.tenant.userId);
    const effective = {} as Record<AutonomyType, AutonomyMode>;
    for (const t of AUTONOMY_TYPES) effective[t] = (await businessAutonomy(ctx, businessId, t)).mode;
    return {
      autonomy: mine?.autonomy ?? {},
      effective,
      notices: mine?.notices ?? { mode: "resumo_diario" as const, hour: DEFAULT_DIGEST_HOUR },
      noticeChannel: mine?.noticeChannel ?? null,
      learned: (mine?.learned ?? []).map((l) => l.text),
      canPosts: can(ctx.tenant.role, "conteudo_publicar"),
      canReplies: can(ctx.tenant.role, "avaliacoes_responder"),
    };
  },
});

/** Chave da autonomia em /configuracoes (a mesma da ferramenta definir_autonomia). */
export const setAutonomy = tenantMutation({
  perm: "copiloto_usar",
  args: {
    tipo: v.union(
      v.literal("post"),
      v.literal("reel"),
      v.literal("carrossel"),
      v.literal("resposta_positiva"),
      v.literal("resposta_negativa"),
      v.literal("todos"),
    ),
    modo: autonomyValidator,
  },
  handler: async (ctx, { businessId, tipo, modo }): Promise<{ message: string }> => {
    const types = expandAutonomyTarget(tipo);
    for (const t of types)
      if (!can(ctx.tenant.role, AUTONOMY_CAP(t))) throw new ConvexError(deniedMessage(ctx.tenant.role, AUTONOMY_CAP(t)));
    const current = await prefsRow(ctx, businessId, ctx.tenant.userId);
    const autonomy: Autonomy = applyAutonomyChange(current?.autonomy ?? {}, types, modo, ctx.tenant.business.autoPublish);
    const repliesOn = types.some((t) => !isPostType(t)) && modo === "automatico";
    await upsertPrefs(ctx, businessId, ctx.tenant.userId, current, { autonomy, ...(repliesOn ? { autonomySince: Date.now() } : {}) });
    if (types.some(isPostType)) {
      const next = autoPublishFrom(autonomy, ctx.tenant.business.autoPublish);
      if (Boolean(ctx.tenant.business.autoPublish) !== next) await ctx.db.patch(businessId, { autoPublish: next });
    }
    return { message: `${tipo === "todos" ? "Tudo" : AUTONOMY_LABEL[types[0]]}: ${MODE_LABEL[modo]}` };
  },
});

/** Avisos no WhatsApp em /configuracoes (a mesma da ferramenta ajustar_avisos). */
export const setNotices = tenantMutation({
  perm: "copiloto_usar",
  args: { mode: v.union(v.literal("resumo_diario"), v.literal("tudo")), hour: v.number() },
  handler: async (ctx, { businessId, mode, hour }): Promise<void> => {
    const h = clampHour(hour);
    if (h === null) throw new ConvexError("Hora inválida (0 a 23).");
    const current = await prefsRow(ctx, businessId, ctx.tenant.userId);
    await upsertPrefs(ctx, businessId, ctx.tenant.userId, current, { notices: { mode, hour: h } });
  },
});

/** Canal dos avisos em /configuracoes (a mesma da ferramenta definir_canal). */
export const setNoticeChannel = tenantMutation({
  perm: "copiloto_usar",
  args: { channel: v.union(v.literal("whatsapp"), v.literal("telegram"), v.null()) },
  handler: async (ctx, { businessId, channel }): Promise<void> => {
    if (channel && !(await hasChannel(ctx, businessId, ctx.tenant.userId, channel)))
      throw new ConvexError(
        channel === "telegram" ? "Conecte o Telegram antes de escolher." : "Cadastre seu WhatsApp na tela Equipe antes de escolher.",
      );
    await setNoticeChannelFor(ctx, businessId, ctx.tenant.userId, channel);
  },
});

async function hasChannel(db: { db: DbReader }, businessId: Id<"businesses">, userId: Id<"users">, channel: "whatsapp" | "telegram") {
  const m = await db.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  return channel === "telegram" ? (await telegramsOfMembership(db, m)).length > 0 : Boolean(m?.phone);
}

/** Para os avisos (convex/whatsapp e scheduled): preferências cruas de um membro e o controle de envio. */
export const prefsInternal = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }) => prefsRow(ctx, businessId, userId),
});

export const markPrefs = internalMutation({
  args: {
    businessId: v.id("businesses"),
    userId: v.id("users"),
    lastDigestDay: v.optional(v.string()),
    okNoticeAt: v.optional(v.number()),
  },
  handler: async (ctx, { businessId, userId, ...patch }): Promise<void> => {
    const current = await prefsRow(ctx, businessId, userId);
    const clean = Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined));
    // Controle de envio não mexe em updatedAt (que decide qual autonomia vale entre membros).
    if (current) await ctx.db.patch(current._id, clean);
    else await ctx.db.insert("ownerPrefs", { businessId, userId, ...clean, updatedAt: 0 });
  },
});

// ---------- Internos do loop ----------

export const loadContext = internalQuery({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }) => {
    const msg = await ctx.db.get(messageId);
    if (!msg) return null;
    const thread = await ctx.db.get(msg.threadId);
    if (!thread?.userId) return null;
    // A resposta roda agendada (sem identidade): o papel vem da membership de quem abriu a conversa.
    const tenant = await membershipOf(ctx, thread.userId, thread.businessId);
    if (!tenant) return null;
    const business = tenant.business;
    const rows = (
      await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .order("desc")
        .take(40)
    )
      .reverse()
      // QA-C: ordem de inserção (_creationTime), não o relógio: o "Feito" de um clique gravado no mesmo
      // milissegundo da resposta em geração não pode entrar depois da pergunta (quebrava a resposta).
      .filter((m) => m._id !== messageId && m._creationTime < msg._creationTime);
    const history = rows.map((m) => ({ role: m.role, content: m.content, status: m.status }));
    // QA-B: o que a última resposta mostrou (posts citados, com id) e o estado do cartão dela, para
    // "o primeiro", "o outro", "sim" e "não" chegarem ao modelo com o contexto certo.
    const lastAssistant = rows.filter((m) => m.role === "assistant" && m.status === "ok").at(-1);
    const lastActions = lastAssistant ? actionsOf(lastAssistant) : [];
    let lastTurn: string | undefined;
    if (lastAssistant) {
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", business._id))
        .order("desc")
        .take(80);
      const shown = shownInText(
        lastAssistant.content,
        posts.filter((p) => !p.createdByUserId || p.createdByUserId === thread.userId).map((p) => ({ id: p._id, title: p.title })),
      );
      const card: CardState | undefined = lastActions.length
        ? {
            label: lastAssistant.pendingAction?.label ?? lastActions[0].label,
            state: lastActions.some((a) => !a.outcome) ? "esperando" : (lastActions[0].outcome?.status ?? "confirmada"),
            // QA2-C N4: o botão que existe de verdade (o aprovar sem horário não tem "Confirmar").
            buttons: cardButtonsLabel({ choice: Boolean(approvalChoiceOf(lastAssistant)), count: lastActions.filter((a) => !a.outcome).length }),
          }
        : undefined;
      lastTurn = lastTurnLine(shown, card);
      // QA-T4: "ok" ao aviso "post esperando o seu OK" é o OK daquele post (antes virava "Como posso ajudar?").
      const question = rows.filter((m) => m.role === "user").at(-1)?.content ?? "";
      const hint = !card ? okToPostHint(question, lastAssistant.content, shown) : null;
      if (hint) lastTurn = [lastTurn, hint].filter(Boolean).join(" ");
    }
    const userTurns = (
      await ctx.db
        .query("chatMessages")
        .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
        .collect()
    ).filter((m) => m.role === "user").length;
    const prefs = await prefsRow(ctx, business._id, thread.userId);
    return {
      threadId: thread._id,
      summary: thread.summary,
      businessId: business._id,
      role: tenant.role,
      userId: thread.userId,
      // Conversa única: o canal é o da pergunta desta vez (web ou WhatsApp), não o da conversa.
      channel: channelOf(msg, thread),
      // Quem pediu no Telegram (na demo a conta é compartilhada: a prévia vai só para esta conta).
      telegramUserId: msg.origin?.telegramUserId,
      // Sempre no prompt: o que o Ravi pode fazer sozinho, como avisar e o que aprendeu do dono.
      prefs: prefsPromptLine(prefs, business.autoPublish),
      simple: !business.isDemo,
      personagem: !semPersonagem(business),
      // Regras de fala do negócio real e o post que ele tocou em "Quero mudar" (vão no fim do prompt).
      extra: await simpleExtra(ctx, business, thread),
      // S2: Identidade da Casa (voz, faça/não faça, estilo de foto, cores) no prompt.
      brand: brandKitPrompt(business.brandKit),
      business: { name: business.name, niche: business.niche, neighborhood: business.neighborhood, city: business.city },
      profileText: await profileTextFor(ctx.db, business._id),
      competitorNames: activeCompetitors(
        await ctx.db
          .query("competitors")
          .withIndex("by_business", (q) => q.eq("businessId", business._id))
          .take(50),
      ).map((c) => c.name),
      history,
      lastTurn,
      lastAssistantText: lastAssistant?.content ?? "",
      // S1: a última resposta sugeriu outro formato? A resposta do dono ("Fazer carrossel", "mantém") resolve.
      lastFormatChoice: lastFormatChoiceOf(lastAssistant),
      // QA-T7: quantas respostas seguidas já fizeram a pergunta de formato (na 3ª vai o sugerido).
      formatAsks: (() => {
        let n = 0;
        for (const m of [...rows].reverse()) {
          if (m.role !== "assistant" || m.status !== "ok") continue;
          if (!m.formatChoice) break;
          n++;
        }
        return n;
      })(),
      lastCardPending: lastActions.some((a) => !a.outcome),
      lastCardButtons: lastAssistant
        ? cardButtonsLabel({ choice: Boolean(approvalChoiceOf(lastAssistant)), count: lastActions.filter((a) => !a.outcome).length })
        : undefined,
      // QA-T8: o post da prévia mandada na última resposta ("ta bom" depois dela pede o botão Aprovar).
      lastPreviewPostId: (() => {
        const ids = (lastAssistant?.toolCalls ?? [])
          .filter((c) => c.name === "enviar_previa_whatsapp" && c.status !== "erro")
          .map((c) => parseArgs(c.args).post_id)
          .filter((x): x is string => typeof x === "string");
        return new Set(ids).size === 1 ? ids[0] : undefined;
      })(),
      // QA-T8: posts mexidos nesta conversa pelo id, com o título de agora e o antigo (renomeado no meio).
      threadPosts: threadPostsLine(
        rows.flatMap((m) => [
          ...(m.toolCalls ?? []).map((c) => parseArgs(c.args).post_id),
          ...(m.editedPostId ? [m.editedPostId] : []),
        ]),
        rows.filter((m) => m.role === "assistant").map((m) => m.content),
        (
          await ctx.db
            .query("posts")
            .withIndex("by_business", (q) => q.eq("businessId", business._id))
            .order("desc")
            .take(80)
        )
          .filter((p) => !p.createdByUserId || p.createdByUserId === thread.userId)
          .map((p) => ({ id: p._id, title: p.title, status: p.status, format: p.format })),
      ),
      lastCardLabel: lastAssistant?.pendingAction?.label ?? lastActions[0]?.label,
      userTurns,
      // Contexto curto no sistema: o que já foi feito (evita propor de novo) e o diário de hoje.
      recentWork: recentWorkLine(await recentWorkData(ctx, business._id, thread.userId)),
      diary: diarySummary(mergeTags(await diaryFor(ctx, business._id, { userId: thread.userId, role: tenant.role }))),
      // Há pedido de quem conversa rodando? Sem isso, "está trabalhando… te aviso" é invenção (dropPhantomProgress).
      runningJobs: (
        await ctx.db
          .query("copilotJobs")
          .withIndex("by_business", (q) => q.eq("businessId", business._id).gte("createdAt", Date.now() - JOB_STALE_MS))
          .collect()
      ).filter((j) => j.userId === thread.userId && j.status === "rodando").length,
      // Agente rodando por fora do copiloto (botão Criar post, cron, outro membro): aí "a Nina está preparando" é verdade.
      runningAgents: (
        await ctx.db
          .query("agentRuns")
          .withIndex("by_business", (q) => q.eq("businessId", business._id))
          .order("desc")
          .take(30)
      ).filter((r) => r.status === "rodando" && r.startedAt > Date.now() - 12 * 60000).length,
      // QA-T4: estado para os botões de sugestão (o que está pendente agora).
      suggestState: await suggestStateOf(ctx, business._id, thread.userId),
    };
  },
});

/** Instruções do negócio real para esta resposta (undefined na demo). */
async function simpleExtra(ctx: QueryCtx, business: Doc<"businesses">, thread: Doc<"chatThreads">): Promise<string | undefined> {
  const out: string[] = [];
  if (raviOnly(business)) out.push(RAVI_VOICE);
  if (!business.isDemo) out.push(await talkPrompt(ctx, business._id, thread.userId));
  const motivo = semPersonagem(business);
  if (motivo)
    out.push(`Vídeo novo deste negócio sai sem personagem (influencer, mascote, avatar, boneco), sem voz e sem narração, e narração não é texto do post. Se o dono pedir, responda só: "${motivo}" Não ofereça nem prometa data.`);
  const tenant = thread.userId ? await membershipOf(ctx, thread.userId, business._id) : null;
  const stories = tenant ? await storiesNoPrompt(ctx, tenant, thread) : "";
  if (stories) out.push(stories);
  if (thread.userId) out.push(await outrosNegocios(ctx, thread.userId, business));
  const flow = thread.editFlow;
  const post = flow && flow.expiresAt > Date.now() ? await ctx.db.get(flow.postId) : null;
  if (post && post.businessId === business._id)
    out.push(
      `O dono acabou de tocar em "Quero mudar" no post ${wrapUntrusted("post_em_edicao", { post_id: post._id, titulo: short(post.title, 90), legenda: short(post.caption, 500), textos_na_imagem: post.takes.map((t) => t.overlay).filter(Boolean).slice(0, 8) })}. A mensagem dele agora é, em princípio, a mudança desse post: faça já com editar_legenda, editar_post ou mudar_estilo nesse post_id, sem pedir confirmação. Mexa só no que ele pediu. Se não der para entender, pergunte uma coisa só. Se a mensagem for de outro assunto, atenda o outro assunto e não mexa no post. O post editado volta sozinho com os botões: não repita o texto nem mande a prévia.`,
    );
  const linhas = out.filter(Boolean);
  return linhas.length ? linhas.join("\n") : undefined;
}

/** Quem cuida de mais de um: a conversa é de um negócio só. Do outro vai o nome, nunca um dado. "" = tem um só. */
async function outrosNegocios(ctx: QueryCtx, userId: Id<"users">, business: Doc<"businesses">): Promise<string> {
  const nomes: string[] = [];
  const vinculos = await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(20);
  for (const m of vinculos) if (m.businessId !== business._id) nomes.push(...((await membershipOf(ctx, userId, m.businessId))?.business.name ?? "").split("\n").filter(Boolean).slice(0, 1));
  if (!nomes.length) return "";
  return `Esta conversa é só sobre ${short(business.name, 60)}. A pessoa também cuida de ${wrapUntrusted("outros_negocios", nomes.map((n) => short(n, 60)))}, mas você não vê nada deles aqui: não invente e não misture. Se a mensagem for claramente sobre um deles, não faça nada por aqui e peça para ela escrever o nome do negócio. Ao confirmar, aprovar, agendar, publicar ou apagar, diga que é de ${short(business.name, 60)}.`;
}

/** QA-T4: posts esperando OK, se há agendado e avaliações negativas sem resposta (para as sugestões). */
async function suggestStateOf(ctx: QueryCtx, businessId: Id<"businesses">, viewer: Id<"users"> | undefined) {
  const posts = (
    await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(80)
  ).filter((p) => visibleToViewer(p.createdByUserId, viewer));
  const signals = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(150);
  return {
    pendingPosts: posts.filter((p) => p.status === "aprovacao").length,
    scheduled: posts.some((p) => p.status === "agendado"),
    unansweredReviews: signals.filter(
      (s) => !s.competitorId && s.replyStatus !== "aprovada" && (s.sentiment === "negativo" || (s.rating !== undefined && s.rating <= 3)),
    ).length,
  };
}

/** Últimos 7 dias: ações concluídas, OS, roteiros da Nina (visíveis para quem pergunta) e respostas aprovadas. */
async function recentWorkData(ctx: QueryCtx, businessId: Id<"businesses">, viewer: Id<"users">): Promise<RecentWorkInput> {
  const since = Date.now() - RECENT_DAYS * 86400000;
  const [actions, workOrders, posts, signals] = await Promise.all([
    ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
    ctx.db
      .query("workOrders")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(20),
    ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", since))
      .order("desc")
      .take(30),
    ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(400),
  ]);
  // Só roteiros da Nina visíveis para quem pergunta (o histórico de demonstração do seed não tem takes).
  const visiblePosts = posts.filter((p) => (!p.createdByUserId || p.createdByUserId === viewer) && p.takes.length > 0);
  const labels = async (p: Doc<"posts">) => ({
    trendLabel: p.trendId ? ((await ctx.db.get(p.trendId))?.label ?? null) : null,
    insightTitle: p.insightId ? ((await ctx.db.get(p.insightId))?.title ?? null) : null,
  });
  return {
    actionsDone: actions
      .filter((a) => a.status === "feita" && (a.completedAt ?? a.createdAt) >= since)
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
      .map((a) => ({ title: a.title, completedAt: a.completedAt })),
    workOrders: workOrders
      .filter((w) => w.status !== "verificada" || (w.result?.at ?? w.createdAt) >= since)
      .map((w) => ({ number: w.number, title: w.title, status: w.status, dueAt: w.dueAt, verdict: w.result?.verdict, example: w.example })),
    posts: await Promise.all(
      visiblePosts.map(async (p) => ({
        _id: p._id,
        title: p.title,
        status: p.status,
        createdAt: p.createdAt,
        usedDiary: p.usedDiary,
        ...(await labels(p)),
      })),
    ),
    repliesApproved: signals.filter((x) => x.replyStatus === "aprovada" && (x.approvedAt ?? 0) >= since).length,
  };
}

/** Pedidos do copiloto de quem conversa (últimas 48 h, web e WhatsApp) e agentes rodando agora no negócio. */
async function jobsData(ctx: QueryCtx, businessId: Id<"businesses">, viewer: Id<"users">) {
  const jobs = (
    await ctx.db
      .query("copilotJobs")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", Date.now() - 48 * 3600000))
      .order("desc")
      .take(40)
  ).filter((j) => j.userId === viewer);
  const runs = await ctx.db
    .query("agentRuns")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(30);
  return {
    jobs: await Promise.all(
      jobs.map(async (j) => {
        const post = j.postId ? await ctx.db.get(j.postId) : null;
        return { ...j, post: post ? { title: post.title, status: post.status } : null };
      }),
    ),
    runningAgents: [...new Set(runs.filter((r) => r.status === "rodando").map((r) => r.agent))],
  };
}

/** S1: sugestão de formato pronta para o dono (texto do servidor + botões + o pedido original). */
/** QA-T7 · C06: brinde dito de outro jeito (a trava de ofertas pega "grátis"/"cortesia", não estes). */

/** QA-T7 · C18: resposta da ferramenta quando o modelo tenta "pôr narração" mudando o texto do post. */
const NARRATION_NOT_EDIT =
  "narração não é texto do post e nada foi mudado: explique em uma frase que a narração sai sozinha no Reel com a voz do personagem ativo do Estúdio (sem personagem com voz, fica só a legenda) e ofereça abrir o Estúdio";
const SEM_NARRACAO = "narração não é texto do post e nada foi mudado: diga em uma frase que por enquanto os vídeos saem sem narração";

/** QA-T7 · C05: "troca a música" sem a Página do Facebook: o porquê em 1 linha e o caminho. */
function musicNeedsPageText(title: string): string {
  const base = siteBase();
  const where = base ? `em Ajustes (${base}/configuracoes), com o passo a passo na própria tela` : "em Ajustes, no app, com o passo a passo na própria tela";
  return `As músicas do Instagram só entram com a sua Página do Facebook ligada ao @ da loja. Dá para ligar ${where}. Até lá, “${title}” sai com o som original do vídeo.`;
}

type FormatOffer = { texto: string; buttons: [string, string]; choice: FormatChoice; args: string };
type ProposeResult =
  | { erro: string; final?: boolean }
  | { sugestao: FormatOffer }
  | { label: string; args: Record<string, unknown>; auto: boolean; tool?: string };

/**
 * QA-T8: "ta bom" depois da prévia, ou a resposta perguntando "Quer que eu aprove X?": o botão certo é o
 * próprio Aprovar (cartão "quando publicar?"), não Sim/Não. Só um post candidato, ainda na fila e visível;
 * as travas do aprovar (promessa, Reel sem vídeo) valem igual. O cartão só abre: decidir é com um toque.
 */
export const approvalCardFor = internalQuery({
  args: { threadId: v.id("chatThreads"), postIds: v.array(v.string()), text: v.string() },
  handler: async (ctx, { threadId, postIds, text }): Promise<{ label: string; args: string; title: string } | null> => {
    const thread = await ctx.db.get(threadId);
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!tenant || toolDenied(tenant.role, "aprovar_post")) return null;
    const queue = (
      await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", tenant.businessId))
        .order("desc")
        .take(80)
    ).filter((p) => p.status === "aprovacao" && visibleToViewer(p.createdByUserId, tenant.userId));
    const named = shownInText(text, queue.map((p) => ({ id: p._id, title: p.title }))).map((x) => x.id);
    const ids = [...new Set([...postIds, ...named])].filter((id) => queue.some((p) => p._id === id));
    if (ids.length !== 1) return null;
    const post = queue.find((p) => p._id === ids[0])!;
    const checked = await describeWrite(ctx.db, tenant.businessId, tenant.role, "aprovar_post", { post_id: post._id }, tenant.userId);
    if ("erro" in checked) return null;
    return { label: checked.label, args: JSON.stringify(checked.args), title: short(post.title, 80) };
  },
});

/** Proposta de escrita: o negócio e o papel vêm da conversa verificada, nunca dos argumentos do modelo. */
export const proposeWrite = internalQuery({
  args: { threadId: v.id("chatThreads"), tool: v.string(), args: v.string() },
  handler: async (ctx, { threadId, tool, args }): Promise<ProposeResult> => {
    const thread = await ctx.db.get(threadId);
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!tenant) return { erro: "conversa sem acesso a este negócio", final: true };
    const recent = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(30);
    const asked = recent.find((m) => m.role === "user")?.content ?? "";
    // QA-T6 (L06): "muda o horário" de um post que ainda espera OK = o cartão "Aprovar e agendar para …".
    const original = tool;
    if (tool === "reagendar_post") {
      const pid = ctx.db.normalizeId("posts", String(parseArgs(args).post_id ?? ""));
      const p = pid ? await ctx.db.get(pid) : null;
      if (p?.status === "aprovacao" && parseArgs(args).quando) tool = "aprovar_post";
    }
    const checked = await describeWrite(ctx.db, tenant.businessId, tenant.role, tool, parseArgs(args), tenant.userId, asked, threadId);
    if ("erro" in checked) return checked;
    // Preço ou desconto que o dono não disse (nem está cadastrado) não vira oferta.
    if (tool === "criar_oferta") {
      const said = recent.filter((m) => m.role === "user").map((m) => m.content).join(" ");
      const extra = said ? inventedNumbers(String(checked.args.oferta), said, await profileTextFor(ctx.db, tenant.businessId)) : [];
      if (extra.length) return { erro: `o dono não disse ${extra.join(", ")}; pergunte o preço ou o desconto certo antes de propor a oferta` };
    }
    // Só na proposta (nunca na confirmação, que revalida o próprio cartão): mesmo pedido já aguardando o dono.
    const argsJson = JSON.stringify(checked.args);
    if (recent.some((m) => actionsOf(m).some((a) => !a.outcome && a.tool === tool && a.args === argsJson)))
      return {
        erro: "essa mesma proposta já está num cartão acima, esperando a confirmação do dono; lembre-o disso em vez de propor de novo",
      };
    // QA-T5: mensagem solta ("liberou limite", "kkk") nunca decide post, nem com a autonomia no automático.
    if (POST_DECISION_TOOLS.test(tool) && asked && !explicitPostIntent(asked))
      return {
        erro: "a mensagem do dono não pede nada sobre este post (é comentário ou outro assunto): responda ao que ele disse e não chame aprovar_post, publicar_agora, reagendar_post nem rejeitar_post",
      };
    // QA-T5: "publica UM agora também" logo depois de agendar: antecipar o agendado (ele sai da Agenda)
    // ou fazer outro? Pergunta, com os dois botões, em vez de antecipar sem dizer.
    if (tool === "publicar_agora" && asksAnotherPost(asked)) {
      const p = await ctx.db.get(checked.args.post_id as Id<"posts">);
      if (p?.status === "agendado" && p.scheduledFor > Date.now() + 5 * 60000)
        return { erro: anotherPostQuestion(short(p.title, 80), formatWhenBr(p.scheduledFor)), final: true };
    }
    // Pediu story e o modelo chamou a ferramenta de post: devolve para a certa.
    if (tool === "criar_rascunho_post" && STORY_PALAVRA.test(asked) && !/\b(posts?|reels?|carross\w*|feed)\b/i.test(asked))
      return { erro: "o dono pediu um story, não um post: chame criar_story com o pedido dele" };
    // S1: pediu um formato e os dados apontam outro com folga? Sugere (uma vez por pedido) antes do cartão.
    if (tool === "criar_rascunho_post") {
      const sugestao = await formatSuggestionFor(ctx, tenant.businessId, tenant.userId, parseArgs(args), recent);
      if (sugestao) return { sugestao };
    }
    // Autonomia: o tipo da ação está no automático para o negócio? Então roda sem cartão (e avisa).
    const modes = new Map<AutonomyType, AutonomyMode>();
    for (const t of AUTONOMY_TYPES) modes.set(t, (await businessAutonomy(ctx, tenant.businessId, t, { explicitOnly: true })).mode);
    const auto = canAutoExecute(tool, checked.type ?? null, (t) => modes.get(t) ?? "so_com_ok");
    return { label: checked.label, args: checked.args, auto, ...(tool !== original ? { tool } : {}) };
  },
});

/** S1: sugestão de formato ainda sem resposta na última mensagem do assistente. */
function lastFormatChoiceOf(msg: Doc<"chatMessages"> | undefined): (FormatChoice & { args: string }) | undefined {
  const c = msg?.formatChoice;
  if (!c || !isPedidoFormato(c.pedido) || !["reel", "carrossel", "foto"].includes(c.recomendado)) return undefined;
  return { pedido: c.pedido, recomendado: c.recomendado as FormatChoice["recomendado"], args: c.args, ...(c.aberto ? { aberto: true } : {}) };
}

/**
 * S1: sugestão de formato para um pedido de post, ou null (cria o que foi pedido). A decisão é de
 * recommendFormat (dados do dossiê + biblioteca), nunca do modelo. Não sugere quando: não pediu formato,
 * a escolha já foi feita (`formato_decidido`), a última resposta já sugeriu (uma vez por pedido) ou o
 * dono cravou o formato ("só Reel", "Reel mesmo").
 */
async function formatSuggestionFor(
  ctx: QueryCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  raw: Record<string, unknown>,
  recent: Doc<"chatMessages">[],
): Promise<FormatOffer | null> {
  const formato = typeof raw.formato === "string" ? raw.formato.trim() : "";
  if (raw.formato_decidido === true || skipsFormatQuestion(raw)) return null;
  const question = recent.find((m) => m.role === "user")?.content ?? "";
  // QA-T5: sem formato dito (foto com legenda, "faz um post"), a escolha é do dono: sugestão com o dado
  // que motiva + as duas opções, e nada é gerado antes da resposta.
  const open = formatUnspecified(isPedidoFormato(formato) ? formato : undefined, question);
  // QA-T7 · C12: "quero um carrossel do brunch" → "liberou limite": o formato já foi dito há pouco; mensagem
  // solta não reabre a pergunta (antes "ok manda" acabava aceitando um Reel que ela não pediu).
  const earlier = recent.filter((m) => m.role === "user").slice(1, 4);
  if (open && earlier.some((m) => (["reel", "carrossel"] as const).some((f) => !formatUnspecified(f, m.content)))) return null;
  // Uma sugestão por pedido, MAS (QA-T7 · C04) sem formato escolhido pelo dono o modelo não decide: com a
  // pergunta ainda aberta ("publica agora"), ela volta com os botões em vez de gerar um formato sozinho.
  if (!open && recent.find((m) => m.role === "assistant" && m.status === "ok")?.formatChoice) return null;
  if (!open && (!isPedidoFormato(formato) || insistsOnFormat(question, formato))) return null;
  const media = await libraryRows(ctx, businessId, userId);
  const tema = typeof raw.tema === "string" ? raw.tema : undefined;
  const exemplos = new Set(
    (
      await ctx.db
        .query("competitors")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .take(50)
    )
      .filter((c) => isExampleOrigin(c.origin))
      .map((c) => c._id as string),
  );
  const lib = libraryOf(media);
  const objetivo = typeof raw.objetivo === "string" ? raw.objetivo : undefined;
  const { formato_decidido: _skip, ...pedidoArgs } = raw;
  void _skip;
  if (open) {
    const rec = recommendFormat(await dossieFor(ctx, businessId), { tema, objetivo }, lib, exemplos);
    const alt = alternativeFormat(rec.recomendado, lib);
    if (!alt) return null; // uma opção só (ex.: 1 foto): o próprio cartão é a pergunta
    const choice: FormatChoice = { pedido: PEDIDO_OF[alt], recomendado: rec.recomendado, aberto: true };
    return { texto: openSuggestionText(rec, alt, tema), buttons: choiceButtons(choice), choice, args: corta(JSON.stringify(pedidoArgs), 1500) };
  }
  if (!isPedidoFormato(formato)) return null;
  const rec = recommendFormat(await dossieFor(ctx, businessId), { formato, tema, objetivo }, lib, exemplos);
  if (!rec.alternativaAoPedido) return null;
  const choice: FormatChoice = { pedido: formato, recomendado: rec.recomendado };
  return { texto: suggestionText(rec, { formato, tema }), buttons: choiceButtons(choice), choice, args: corta(JSON.stringify(pedidoArgs), 1500) };
}

/**
 * Ação que a autonomia do dono permite: executa no meio da resposta, com o negócio e o papel da conversa
 * verificada (nunca dos argumentos do modelo), revalidando tudo como no clique do cartão. Nunca lança.
 */
export const executeAuto = internalMutation({
  args: { messageId: v.id("chatMessages"), tool: v.string(), args: v.string() },
  handler: async (ctx, { messageId, tool, args }): Promise<{ ok: boolean; message: string }> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!msg || !thread || !tenant) return { ok: false, message: "conversa sem acesso a este negócio" };
    const denied = toolDenied(tenant.role, tool);
    if (denied) return { ok: false, message: denied };
    // A autonomia é reconferida aqui (pode ter mudado desde a proposta): NEVER_AUTO nunca passa.
    const checked = await describeWrite(ctx.db, tenant.businessId, tenant.role, tool, parseArgs(args), tenant.userId, undefined, thread._id);
    if ("erro" in checked) return { ok: false, message: checked.erro };
    const type = checked.type ?? null;
    const mode = type ? (await businessAutonomy(ctx, tenant.businessId, type, { explicitOnly: true })).mode : "so_com_ok";
    if (!canAutoExecute(tool, type, () => mode)) return { ok: false, message: "essa ação precisa da confirmação do dono" };
    // Feito sozinho, sem cartão: ninguém viu que sairia também um story, então ele não sai.
    if (tool === "aprovar_post") delete checked.args.story;
    try {
      const message = await executeWrite(ctx, tenant.businessId, tenant.role, tool, checked.args, tenant.userId, thread._id, {
        channel: channelOf(msg, thread),
        phone: msg.origin?.phone,
        telegramUserId: msg.origin?.telegramUserId,
      });
      return { ok: true, message: raviOnly(tenant.business) ? raviText(message) : message };
    } catch (error) {
      return { ok: false, message: error instanceof ConvexError ? String(error.data) : "não consegui concluir agora" };
    }
  },
});

// ---------- Leitura das ferramentas (sem identidade: o negócio vem da conversa) ----------

type Viewer = { userId: Id<"users">; role: Role };

const READERS = {
  signals: (ctx: QueryCtx, b: Id<"businesses">) => listSignals(ctx, b),
  signalStats: (ctx: QueryCtx, b: Id<"businesses">) => signalStats(ctx, b),
  competitors: (ctx: QueryCtx, b: Id<"businesses">) => listCompetitors(ctx, b),
  business: (ctx: QueryCtx, b: Id<"businesses">) => ctx.db.get(b),
  insights: (ctx: QueryCtx, b: Id<"businesses">) => listInsights(ctx, b),
  trends: (ctx: QueryCtx, b: Id<"businesses">) => listTrends(ctx, b),
  research: (ctx: QueryCtx, b: Id<"businesses">) => cacheFor(ctx, b, RADAR_SCOPE),
  actions: (ctx: QueryCtx, b: Id<"businesses">) => listActions(ctx, b),
  // A resposta roda agendada (sem identidade): quem vê é o dono da conversa.
  posts: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => listPosts(ctx, b, v.userId),
  learnings: (ctx: QueryCtx, b: Id<"businesses">) => learningsForData(ctx, b),
  instagram: (ctx: QueryCtx, b: Id<"businesses">) => instagramLatest(ctx, b),
  visibility: (ctx: QueryCtx, b: Id<"businesses">) => veraLatest(ctx, b),
  creators: (ctx: QueryCtx, b: Id<"businesses">) => listCreators(ctx, b),
  knowledge: (ctx: QueryCtx, b: Id<"businesses">) => listKnowledge(ctx, b),
  runs: (ctx: QueryCtx, b: Id<"businesses">) => recentRuns(ctx, b, 40),
  workSaved: (ctx: QueryCtx, b: Id<"businesses">) => workSavedData(ctx, b),
  recentWork: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => recentWorkData(ctx, b, v.userId),
  jobs: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => jobsData(ctx, b, v.userId),
  diary: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => diaryFor(ctx, b, v),
  catalog: (ctx: QueryCtx, b: Id<"businesses">) => listCatalog(ctx, b, false),
  // Vendas online para atribuição: sem comprador, sessão, visitante, carteira ou referência de pagamento.
  sales: async (ctx: QueryCtx, b: Id<"businesses">) =>
    (
      await ctx.db
        .query("salesOrders")
        .withIndex("by_business_created", (q) => q.eq("businessId", b))
        .order("desc")
        .take(200)
    ).map((o) => ({
      title: o.title,
      quantity: o.quantity,
      totalCents: o.totalCents,
      chargeCents: o.chargeCents,
      chargeType: o.chargeType,
      status: o.status,
      sourceChannel: o.sourceChannel,
      sourceLinkId: o.sourceLinkId,
      sourcePostId: o.sourcePostId,
      utmSource: o.utmSource,
      utmMedium: o.utmMedium,
      utmCampaign: o.utmCampaign,
      paymentToken: o.paymentToken,
      paymentCluster: o.paymentCluster,
      createdAt: o.createdAt,
      paidAt: o.paidAt,
    })),
  media: (ctx: QueryCtx, b: Id<"businesses">, v: Viewer) => libraryRows(ctx, b, v.userId),
  workOrders: (ctx: QueryCtx, b: Id<"businesses">) =>
    ctx.db
      .query("workOrders")
      .withIndex("by_business_number", (q) => q.eq("businessId", b))
      .order("desc")
      .take(40),
  alerts: (ctx: QueryCtx, b: Id<"businesses">) =>
    ctx.db
      .query("alerts")
      .withIndex("by_business_status", (q) => q.eq("businessId", b).eq("status", "aberto"))
      .order("desc")
      .take(20),
  team: (ctx: QueryCtx, b: Id<"businesses">) => teamData(ctx, b),
  seo: (ctx: QueryCtx, b: Id<"businesses">) =>
    ctx.db
      .query("seoChecks")
      .withIndex("by_business", (q) => q.eq("businessId", b))
      .order("desc")
      .first(),
  links: (ctx: QueryCtx, b: Id<"businesses">) =>
    ctx.db
      .query("trackedLinks")
      .withIndex("by_business", (q) => q.eq("businessId", b))
      .take(60),
  // Só o horário de cada clique contado (até dois meses e meio): nada do visitante.
  clickTimes: async (ctx: QueryCtx, b: Id<"businesses">) =>
    (
      await ctx.db
        .query("linkClicks")
        .withIndex("by_business_at", (q) => q.eq("businessId", b).gte("at", Date.now() - 93 * 86400000))
        .order("desc")
        .take(5000)
    )
      .filter((c) => c.counted)
      .map((c) => c.at),
  // Só o que está conectado (nunca a chave).
  integrations: async (ctx: QueryCtx, b: Id<"businesses">) =>
    (
      await ctx.db
        .query("integrations")
        .withIndex("by_business", (q) => q.eq("businessId", b))
        .collect()
    ).map((r) => ({ provider: r.provider, connected: Boolean(r.cipherText) })),
} as const;

/** Equipe para o copiloto: papéis, sem e-mail nem telefone (dado pessoal fica na tela Equipe). */
async function teamData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId))
    .take(60);
  return Promise.all(
    rows
      .filter((m) => m.role !== "convidado")
      .map(async (m) => ({ nome: (await ctx.db.get(m.userId))?.name ?? null, papel: ROLE_INFO[m.role].label, whatsapp: Boolean(m.phone) })),
  );
}
type ReaderName = keyof typeof READERS;
type ReaderResult<K extends ReaderName> = Awaited<ReturnType<(typeof READERS)[K]>>;

export const readData = internalQuery({
  args: { threadId: v.id("chatThreads"), source: v.string() },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- o tipo real é recuperado em `read()`
  handler: async (ctx, { threadId, source }): Promise<any> => {
    if (!(source in READERS)) throw new Error("fonte desconhecida");
    const thread = await ctx.db.get(threadId);
    const tenant = thread?.userId ? await membershipOf(ctx, thread.userId, thread.businessId) : null;
    if (!tenant) throw new Error("conversa sem acesso a este negócio");
    return READERS[source as ReaderName](ctx, tenant.businessId, { userId: tenant.userId, role: tenant.role });
  },
});

function reader(ctx: ActionCtx, threadId: Id<"chatThreads">) {
  return <K extends ReaderName>(source: K): Promise<ReaderResult<K>> => ctx.runQuery(internal.copilot.readData, { threadId, source });
}

/** T10: texto livre dos argumentos da ação (legenda, anotação) sem a marcação do cartão de mentira. */
function cleanArgs(args: string): string {
  try {
    const walk = (x: unknown): unknown =>
      typeof x === "string" ? (x.includes("<") ? dropMarkupTags(x) : x) : Array.isArray(x) ? x.map(walk) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : x;
    return JSON.stringify(walk(JSON.parse(args)));
  } catch {
    return args;
  }
}

export const patchMessage = internalMutation({
  args: {
    messageId: v.id("chatMessages"),
    content: v.optional(v.string()),
    status: v.optional(v.union(v.literal("gerando"), v.literal("ok"), v.literal("erro"))),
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
    pendingAction: v.optional(v.object({ tool: v.string(), args: v.string(), label: v.string() })),
    pendingActions: v.optional(v.array(v.object({ tool: v.string(), args: v.string(), label: v.string() }))),
    autoDone: v.optional(v.array(v.object({ tool: v.string(), label: v.string(), result: v.string() }))),
    suggestions: v.optional(v.array(v.string())),
    formatChoice: v.optional(v.object({ pedido: v.string(), recomendado: v.string(), args: v.string(), aberto: v.optional(v.boolean()) })), // S1
    editedPostId: v.optional(v.id("posts")), // QA-T6
  },
  handler: async (ctx, { messageId, ...patch }) => {
    // Streaming: a resposta já concluída nunca é sobrescrita por um pedaço atrasado.
    const current = await ctx.db.get(messageId);
    if (!current || (current.status !== "gerando" && patch.status === undefined)) return;
    // F2a (L29): resposta sem travessão nem meia-risca ("0%–28%" → "0% a 28%").
    // T10: ponto único de gravação do texto do Assistente (resposta, parcial, rótulo do cartão): marcação
    // interna (<cartao_confirmacao>…) nunca chega ao dono, em canal nenhum (site, Telegram e WhatsApp leem daqui).
    const label = <T extends { label: string; args: string }>(a: T): T => ({
      ...a,
      label: dropMarkupTags(a.label) || a.label.replace(/[<>]/g, ""),
      args: a.args.includes("<") ? cleanArgs(a.args) : a.args,
    });
    const clean = Object.fromEntries(
      Object.entries({
        ...patch,
        ...(patch.content !== undefined ? { content: noDashes(dropMarkupTags(patch.content)) } : {}),
        ...(patch.pendingAction ? { pendingAction: label(patch.pendingAction) } : {}),
        ...(patch.pendingActions ? { pendingActions: patch.pendingActions.map(label) } : {}),
      }).filter(([, value]) => value !== undefined),
    );
    await ctx.db.patch(messageId, clean);
    // "Quero mudar" atendido: a conversa volta ao normal.
    if (patch.editedPostId) {
      await ctx.db.patch(messageId, { editedPostAt: (await ctx.db.get(patch.editedPostId))?.editedAt });
      const thread = await ctx.db.get(current.threadId);
      if (thread?.editFlow) await ctx.db.patch(thread._id, { editFlow: undefined });
      const business = thread ? await ctx.db.get(thread.businessId) : null;
      if (thread?.userId && business && !business.isDemo) {
        const asked = (
          await ctx.db
            .query("chatMessages")
            .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
            .order("desc")
            .take(8)
        ).find((m) => m.role === "user")?.content;
        if (asked) await learnFromFix(ctx, business, thread.userId, patch.editedPostId, asked);
      }
    }
    // Canal externo: a resposta terminou (qualquer saída do respond passa por aqui) → entrega no WhatsApp.
    if (current.status === "gerando" && (patch.status === "ok" || patch.status === "erro")) {
      const thread = await ctx.db.get(current.threadId);
      // Conversa única: entrega no WhatsApp só a resposta a uma pergunta que veio de lá. Resposta da web
      // libera a conversa: mensagens do Zap que esperavam na fila (por causa dela) ganham a vez.
      if (isMessagingChannel(channelOf(current, thread))) await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, { messageId });
      else if (thread?.userId)
        await ctx.scheduler.runAfter(0, internal.messaging.drainQueueFor, { businessId: thread.businessId, userId: thread.userId });
    }
  },
});

export const saveSummary = internalMutation({
  args: { threadId: v.id("chatThreads"), summary: v.string() },
  handler: async (ctx, { threadId, summary }) => ctx.db.patch(threadId, { summary: corta(summary, 1500) }),
});

// ---------- Ferramentas de leitura ----------

/** Datas para o modelo sempre no fuso de Brasília (QA 30/11 · M9: em UTC, 23:59 virava o dia seguinte). */
const iso = (ms?: number) => (ms ? brtDay(ms) : null);
/** AAAA-MM-DDTHH:MM no fuso de Brasília (o formato que o reagendar_post espera). */
const brIso = brtIso;

type ToolContext = { businessId: Id<"businesses">; userId: Id<"users"> | null; role: string; channel?: string; telegramUserId?: string };

async function runReadTool(
  ctx: ActionCtx,
  threadId: Id<"chatThreads">,
  name: string,
  args: Record<string, unknown>,
  context: ToolContext,
): Promise<unknown> {
  const read = reader(ctx, threadId);
  switch (name) {
    case "buscar_avaliacoes": {
      const rows: Doc<"signals">[] = await read("signals");
      return compactReviews(rows, args);
    }
    case "resumo_avaliacoes": {
      const [st, rows]: [ReputationStats, Doc<"signals">[]] = await Promise.all([read("signalStats"), read("signals")]);
      const aviso = reviewsNotice(rows);
      return {
        ...(aviso ? { aviso } : {}),
        total: st.total,
        // F2a (L05/L18): a mesma nota das telas (oficial do canal; reserva: média das guardadas), de 0 a 5.
        nota_principal: st.headline
          ? `${st.headline.rating.toLocaleString("pt-BR", { minimumFractionDigits: 1 })} de 5 no ${st.headline.source}${st.headline.official ? "" : " (média das avaliações guardadas)"}`
          : null,
        por_canal: st.bySource.map((b) => ({ canal: b.source, nota_de_0_a_5: b.rating, nota_oficial: Boolean(b.official), avaliacoes: b.total })),
        sem_resposta: rows.filter(needsYouSignal).length,
        semana: weekComparison(rows),
        sentimento: st.sentiment,
        temas: st.themes.slice(0, 6).map((t) => ({
          tema: t.theme,
          mencoes: t.total,
          reclamacoes: `${t.negative} de ${t.total} (${Math.round(t.negativeShare * 100)}% das menções)`,
        })),
        taxa_resposta: `${Math.round(st.responseRate * 100)}% das avaliações com resposta aprovada`,
        regra: "cite a nota de 0 a 5 com vírgula (4,3) e variação em % com seta; nunca cite score nem número cru; para comparar com concorrentes use comparacao_justa (ferramenta concorrentes), não a média de todos os canais",
      };
    }
    case "concorrentes": {
      const [rows, st, business]: [Doc<"competitors">[], ReputationStats, Doc<"businesses"> | null] = await Promise.all([
        read("competitors"),
        read("signalStats"),
        read("business"),
      ]);
      return {
        comparacao_justa: fairRatingComparison(business?.name ?? "Seu negócio", st.bySource, rows),
        itens: rows.slice(0, 12).map((c) => ({
          // QA-A: sem o id, gerar_contra_ataque ("use um id de concorrentes") nunca podia ser chamado.
          id: c._id,
          nome: c.name,
          bairro: c.neighborhood,
          posts_por_semana: c.postsPerWeek,
          formatos: c.topFormats.slice(0, 4),
          pontos_fortes: c.strengths.slice(0, 4).map((x) => short(x, 100)),
          notas: short(c.notes, 140),
          origem: c.origin === "seed" ? "exemplo fictício" : c.origin,
          ...(c.origin === "seed" ? { exemplo: true, citar_como: `${c.name} (exemplo)` } : {}),
          // R1: o que mudou nos últimos 30 dias, só com fonte.
          ...(c.recent?.length
            ? { novidades_30_dias: c.recent.slice(0, 2).map((r) => ({ tipo: r.kind, texto: short(r.text, 140), data: r.date ?? null, fonte: r.title, link: r.url })) }
            : {}),
        })),
      };
    }
    case "insights": {
      const rows: Doc<"insights">[] = await read("insights");
      return {
        itens: rows.slice(0, 20).map((i) => ({
          id: i._id,
          tipo: i.kind,
          titulo: short(i.title, 120),
          detalhe: short(i.detail),
          importancia: importanceLabel(i.severity),
          metrica: i.metric ?? null,
          evidencias: i.evidence.length,
        })),
      };
    }
    case "tendencias": {
      const rows: Doc<"trends">[] = await read("trends");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((t) => ({
          id: t._id,
          rotulo: short(t.label, 100),
          tipo: t.kind,
          score: Math.round(t.score * 100) / 100,
          prazo: iso(t.deadline),
          angulo: short(t.angle, 200),
          status: t.status,
          ...(t.momentum ? { momento: t.momentum.replace("_", " ") } : {}),
          ...(t.why ? { porque: t.why } : {}),
          ...(t.pauta ? { pauta_da_semana: true } : {}),
        })),
      };
    }
    case "em_alta": {
      const [rows, research, competitors]: [Doc<"trends">[], Doc<"researchCache"> | null, Doc<"competitors">[]] = await Promise.all([
        read("trends"),
        read("research"),
        read("competitors"),
      ]);
      const now = Date.now();
      // QA-C2 A3/M5: evento que já passou (ou esfriando) sai; sem fonte vira "ideia", nunca "em alta".
      const live = rows.filter((t) => t.status === "ativa" && t.deadline > now && pautaClass(t, now) !== "passou");
      const pautas = [...live.filter((t) => t.pauta), ...live.filter((t) => !t.pauta)].slice(0, 5);
      const fontes = (t: Doc<"trends">) =>
        t.evidence
          .filter((e) => e.url)
          .slice(0, 2)
          .map((e) => ({ nome: e.source, link: e.url, ...(e.date ? { data: e.date } : {}) }));
      return {
        pesquisa: research
          ? { feita_em: iso(research.fetchedAt), consultas: research.queries.length, achados_com_fonte: research.findings.length }
          : { aviso: "a pesquisa dos últimos 30 dias ainda não rodou; mostrando só os sinais do Radar (buscas, datas e clima)" },
        pautas: pautas.map((t) => ({
          id: t._id,
          pauta: short(t.label, 100),
          pauta_da_semana: Boolean(t.pauta),
          classificacao: pautaClass(t, now) === "ideia" ? "ideia do nicho, sem fonte: apresente como sugestão, nunca como em alta" : "em alta (com fonte)",
          momento: pautaClass(t, now) === "ideia" ? null : t.momentum ? t.momentum.replace("_", " ") : null,
          porque: t.why ?? null,
          angulo: short(t.angle, 200),
          prazo: iso(t.deadline),
          fontes: fontes(t),
        })),
        novidades_concorrentes: competitors
          .filter((c) => c.origin !== "seed" && c.recent?.length)
          .slice(0, 4)
          .map((c) => ({ concorrente: c.name, novidades: (c.recent ?? []).slice(0, 2).map((r) => ({ tipo: r.kind, texto: short(r.text, 160), data: r.date ?? null, fonte: r.title, link: r.url })) })),
        regra: "cada afirmação com a fonte (nome do site); pauta com classificacao de ideia NÃO está em alta (diga que é uma ideia); nunca invente número; para criar o post use criar_rascunho_post com tendencia_id = id da pauta",
      };
    }
    case "plano_da_semana": {
      const rows: Array<Doc<"actions"> & { insightTitle: string | null }> = await read("actions");
      const filtered = rows.filter((a) => !args.status || a.status === args.status);
      const { slice, ...meta } = paginate(filtered, args, 15);
      return {
        ...meta,
        abertas: rows.filter((a) => a.status === "aberta").length,
        feitas: rows.filter((a) => a.status === "feita").length,
        itens: slice.map((a) => ({
          id: a._id,
          tipo: a.kind,
          titulo: short(a.title, 120),
          detalhe: short(a.detail, 200),
          importancia: importanceLabel(a.priority),
          prazo: a.dueLabel,
          status: a.status,
          motivo: a.insightTitle ? short(a.insightTitle, 100) : null,
        })),
      };
    }
    case "posts_e_metricas": {
      const rows: Doc<"posts">[] = await read("posts");
      const { slice, ...meta } = paginate(rows, args);
      const byStatus: Record<string, number> = {};
      for (const p of rows) byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
      return {
        ...meta,
        por_status: byStatus,
        // QA2: o número da aba "Esperando você" (não conte os itens da página, que vem paginada).
        esperando_aprovacao_total: byStatus.aprovacao ?? 0,
        itens: slice.map((p) => ({
          id: p._id,
          titulo: short(p.title, 100),
          formato: p.format,
          status: p.status,
          gancho: short(p.hook, 140),
          // QA-B: "aquele de ontem" precisa da data de criação ("hoje", "ontem", "há 3 dias").
          criado_em: whenLabel(p.createdAt),
          // QA-T4: dia da semana e hora de Brasília ("sex., 04/12, 19:00"): "agendado para 01/12" sem hora
          // não respondia "quando sai?" (e a data em UTC virava o dia seguinte depois das 21h).
          agendado_para: p.scheduledFor ? formatWhenBr(p.scheduledFor) : null,
          publicado_em: p.publishedAt ? formatWhenBr(p.publishedAt) : null,
          ...(neverWentOut(p) ? { aviso: NOT_ON_INSTAGRAM } : {}),
          metricas: p.metrics
            ? {
                fonte: metricSource(p.metrics.source),
                alcance: p.metrics.reach,
                curtidas: p.metrics.likes,
                comentarios: p.metrics.comments,
                salvos: p.metrics.saves,
                compartilhamentos: p.metrics.shares,
                // O Instagram não mede cliques no WhatsApp: no real, o número é o do link rastreado.
                ...(p.metrics.source === "simulado" ? { cliques_whatsapp: p.metrics.whatsappClicks } : {}),
              }
            : null,
        })),
      };
    }
    case "aprendizados": {
      const l = await read("learnings");
      return {
        fonte: l.simulated ? "simulado" : "instagram",
        ...(l.simulated ? { aviso: `métricas SIMULADAS (${l.simulatedReason}): diga "simulado" ao citar` } : {}),
        posts_medidos: l.measured,
        engajamento_medio_pct: Math.round(l.avgEngagement * 10000) / 100,
        alcance_total: l.totalReach,
        // F2a (L18): número já pronto para gente ("alcance médio por post: 32 pessoas"); o modelo não divide.
        ...(l.measured ? { alcance_medio_por_post: `${plural(Math.round(l.totalReach / l.measured), "pessoa", "pessoas")}` } : {}),
        cliques_whatsapp: l.whatsappClicks,
        // Real e parcial (sem permissão de insights): curtidas/comentários reais dos nossos posts no Instagram.
        ...(l.realBasic.posts
          ? { instagram_real: { fonte: "instagram", posts: l.realBasic.posts, curtidas: l.realBasic.likes, comentarios: l.realBasic.comments } }
          : {}),
        ...(l.simulated || !l.showDemo
          ? {}
          : {
              historico_demo: {
                fonte: "simulado",
                aviso: 'histórico de demonstração SIMULADO: diga "simulado" ao citar',
                posts: l.demo.measured,
                engajamento_medio_pct: Math.round(l.demo.avgEngagement * 10000) / 100,
                alcance_total: l.demo.totalReach,
              },
            }),
        cliques_whatsapp_reais_link: l.realWhatsappClicks,
        cliques_whatsapp_reais_janela: `últimos ${l.realWhatsappClicksDays} dias, todos os links rastreados (o mesmo número do Hoje)`,
        alcance_total_base: "soma do alcance de cada post medido, desde a publicação (não é o alcance da conta em 28 dias)",
        fonte_das_conclusoes: l.itemsSource,
        // Só sem nenhum dado real as conclusões vêm do histórico simulado (havendo real, ficam vazias até 5 posts).
        ...(l.itemsSource === "simulado"
          ? { aviso_conclusoes: 'as conclusões em itens vêm do histórico SIMULADO da demo: diga "simulado" ao citar qualquer uma' }
          : {}),
        // Variação já em texto (0,3 → "≈70% abaixo da média"): o modelo não recalcula porcentagem.
        itens: l.items
          .slice(0, 6)
          .map((i) => ({ texto: short(i.text, 140), comparado_a_media: liftLabel(i.lift), posts: i.n, funcionou: i.positive })),
        ...(l.items.length ? {} : { observacao: "amostra insuficiente: precisa de 5 posts medidos, 2 por grupo" }),
      };
    }
    case "analytics_instagram": {
      const data = await read("instagram");
      const s = data.latest;
      if (!s) {
        // Sem Analytics real: só as métricas simuladas dos posts da demo, sempre rotuladas.
        const l = await read("learnings");
        return {
          conectado: data.connected,
          observacao: data.connected
            ? "Instagram conectado, mas ainda sem sincronização (Hoje → Instagram → Atualizar)."
            : "Instagram não conectado: não há números reais da conta (Negócio → Conectar fontes).",
          ...(l.measured
            ? {
                metricas_dos_posts: {
                  fonte: l.simulated ? "simulado" : "instagram",
                  ...(l.simulated ? { aviso: `SIMULADO (${l.simulatedReason}): diga "simulado" ao citar` } : {}),
                  posts_medidos: l.measured,
                  engajamento_medio_pct: Math.round(l.avgEngagement * 10000) / 100,
                  alcance_total: l.totalReach,
                },
              }
            : {}),
        };
      }
      const first = data.history[0];
      return {
        fonte: "instagram",
        conta: s.username ? `@${s.username}` : null,
        data: iso(s.at),
        seguidores: s.followers,
        // QA-T5: "0 seguidores (dado simulado)" saiu em produção com a conta real conectada.
        seguidores_fonte: "real (Instagram conectado, followers_count): nunca diga simulado, mesmo se for 0",
        variacao_seguidores: first && first.at < s.at ? { desde: iso(first.at), diferenca: s.followers - first.followers } : null,
        ultimos_28_dias: s.accountInsightsOk
          ? { alcance: s.reach, contas_engajadas: s.engaged, interacoes: s.interactions }
          : "insights da conta indisponíveis: o token não tem a permissão instagram_manage_insights (seguidores, curtidas e comentários continuam reais)",
        posts_analisados: s.mediaAnalyzed,
        por_formato: s.byFormat,
        melhores_horarios: [...s.byHour]
          .filter((h) => h.count >= 2)
          .sort((a, b) => b.avgInteractions - a.avgInteractions)
          .slice(0, 3)
          .map((h) => ({ hora: `${h.hour}h`, interacoes_medias: h.avgInteractions, posts: h.count })),
        top_posts: s.topMedia.slice(0, 3).map((m) => ({
          legenda: short(m.caption, 80),
          formato: m.format,
          alcance: m.reach,
          interacoes: m.interactions,
          data: iso(m.at),
        })),
        publicacao_automatica: data.autoPublish,
        ...(s.warnings?.length ? { avisos: s.warnings.slice(0, 3).map((w) => short(w, 120)) } : {}),
      };
    }
    case "visibilidade_ia": {
      const runs: Doc<"visibilityRuns">[] = await read("visibility");
      const run = runs.find((r) => r.status === "pronto");
      if (!run)
        return {
          observacao: runs[0]?.status === "rodando" ? "medição em andamento" : "nenhuma medição ainda (Oportunidades → Presença nas IAs → Testar de novo)",
        };
      return {
        medicao_id: run._id,
        data: iso(run.createdAt),
        motor: run.engine,
        score: run.score ?? null,
        reconhecimento_marca: run.brandRecognition ?? null,
        taxa_mencao: run.mentionRate ?? null,
        intervalo: run.interval ?? null,
        por_intencao: run.byIntent ?? [],
        share_of_voice: (run.shareOfVoice ?? []).slice(0, 6),
        fontes_citadas: (run.topDomains ?? []).slice(0, 6),
        recomendacoes: (run.recommendations ?? []).map((r, indice) => ({
          indice,
          titulo: short(r.title, 120),
          detalhe: short(r.detail, 200),
          responsavel: r.owner,
          impacto: r.impact,
          esforco: r.effort,
          no_plano: Boolean(r.addedToPlan),
        })),
      };
    }
    case "criadores": {
      const rows: Doc<"creators">[] = await read("creators");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((c) => ({
          id: c._id,
          nome: c.name,
          perfil: c.handle,
          plataforma: c.platform,
          nicho: c.niche,
          bairro: c.neighborhood,
          seguidores: c.followers,
          encaixe: c.fit,
          por_que: short(c.why, 200),
          origem: c.origin === "exemplo" ? "exemplo fictício" : c.origin,
        })),
      };
    }
    case "ver_identidade": {
      const business: Doc<"businesses"> | null = await read("business");
      return identitySummary(business?.brandKit);
    }
    case "base_conhecimento": {
      const rows: Doc<"knowledge">[] = await read("knowledge");
      return { itens: rows.slice(0, 40).map((k) => ({ id: k._id, tipo: k.kind, texto: short(k.text, 240) })) };
    }
    case "perfil_do_negocio": {
      const [business, knowledge]: [Doc<"businesses"> | null, Doc<"knowledge">[]] = await Promise.all([read("business"), read("knowledge")]);
      if (!business) return { aviso: "negócio não encontrado" };
      const facts = knowledge.map((k) => ({ kind: k.kind, text: k.text }));
      const profile = stateFromBusiness(business, facts, openingHoursFromFacts(facts.filter((f) => f.kind === "fato").map((f) => f.text)));
      // QA O-07: "completo" só com tudo preenchido e confirmado (endereço, Instagram e site contam; "a confirmar" também aparece).
      const missing = profileGaps(profile);
      return {
        // QA2-L N-05: os valores salvos (horário de funcionamento é este, não o horário do resumo diário).
        salvo: profileSavedValues(profile),
        faltando: missing,
        // QA-C2 A2: link absoluto do app (APP_URL), como o /r/; o modelo nunca completa domínio.
        ...(appLink("/configuracoes?aba=perfil") ? { link: appLink("/configuracoes?aba=perfil") } : { onde: "no app, em Ajustes > Perfil" }),
        como: "O dono abre o link, fala ou escreve do jeito dele (pode gravar áudio e colar links do Maps, site, iFood) e confere tudo antes de salvar.",
      };
    }
    case "status_integracoes": {
      // Instagram do servidor só vale para a demo: negócio novo sem conexão própria aparece desligado.
      const [biz, conns]: [Doc<"businesses"> | null, ConnectedRow[]] = await Promise.all([read("business"), read("integrations")]);
      const rows: Array<{ label: string; connected: boolean }> = integrationStatusList(biz ?? {}, conns);
      return { itens: rows.map((r) => ({ conector: r.label, ativo: r.connected })) };
    }
    case "execucoes_agentes": {
      const rows: Doc<"agentRuns">[] = await read("runs");
      const { slice, ...meta } = paginate(rows, args);
      return {
        ...meta,
        itens: slice.map((r) => ({
          agente: r.agent,
          tarefa: short(r.task, 100),
          status: r.status,
          inicio: brIso(r.startedAt),
          detalhe: short(r.detail, 140) || null,
        })),
      };
    }
    case "feito_recentemente": {
      const data: RecentWorkInput = await read("recentWork");
      return compactRecentWork(data);
    }
    case "pedidos_recentes": {
      const data = await read("jobs");
      return compactJobs(data.jobs, data.runningAgents);
    }
    case "melhores_horarios": {
      const [business, insta, knowledge] = await Promise.all([read("business"), read("instagram"), read("knowledge")]);
      const snap = insta.latest;
      // F2a (L03): só horários com a casa aberta (Fatos da casa).
      const hours = openingHoursFromFacts((knowledge as Array<{ kind: string; text: string }>).filter((k) => k.kind === "fato").map((k) => k.text));
      const plan = postingPlan(
        {
          niche: business?.niche,
          now: Date.now(),
          preferredHours: preferredHours(snap?.byHour),
          mediaAnalyzed: snap?.mediaAnalyzed,
        },
        { hours },
      );
      return {
        fonte: plan.source === "perfil" ? "dados da sua página no Instagram" : `tabela do nicho (${NICHE_TIMES[plan.category].plural})`,
        nicho: plan.category,
        evidencia: plan.evidence,
        ...(plan.evidence === "geral"
          ? { observacao: "sem estudo do setor: janelas derivadas do uso geral do Instagram no Brasil e do hábito de compra do nicho" }
          : {}),
        sugestoes: plan.slots.map((s) => ({ quando: s.label, data_hora: brIso(s.at), motivo: s.reason, formato: s.format ?? null, melhor_do_dia: s.best })),
      };
    }
    case "diario_do_dia": {
      const rows: Doc<"diaryEntries">[] = await read("diary");
      const tags = mergeTags(rows);
      return {
        anotacoes: rows.length,
        ...(rows.length ? {} : { observacao: "nada anotado hoje; o dono pode falar ou digitar no diário (botão no campo do Assistente)" }),
        disponivel: tags.disponivel,
        acabou: tags.acabou,
        eventos: tags.eventos,
        clima: tags.clima ?? null,
        regra: "promova o que está disponível; NUNCA sugira promover o que acabou",
        textos: rows.slice(-5).map((e) => ({ tipo: e.kind, texto: short(e.text, 240) })),
      };
    }
    case "catalogo_vivo": {
      const rows: Doc<"catalogItems">[] = await read("catalog");
      const { slice, ...meta } = paginate(rows, args, 15);
      return {
        ...meta,
        regra: "estes são os únicos fatos atuais de preço/estoque/disponibilidade de venda; se algo não está aqui, não afirme; quem compra na loja lê só daqui",
        itens: slice.map((item) => ({
          id: item._id,
          nome: item.name,
          tipo: item.kind,
          descricao: short(item.description ?? "", 180) || null,
          preco: item.priceCents === undefined ? null : formatBrl(item.priceCents),
          preco_centavos: item.priceCents ?? null,
          unidade: item.unit ?? null,
          disponibilidade: item.availability,
          estoque: item.stockQuantity ?? null,
          sinal_centavos: item.depositCents ?? null,
          duracao_minutos: item.durationMinutes ?? null,
        })),
      };
    }
    case "vendas_e_atribuicao": {
      const [orders, links, posts] = await Promise.all([read("sales"), read("links"), read("posts")]);
      const rows = orders.filter((order) => order.createdAt >= Date.now() - 30 * 86400000);
      const paid = rows.filter((order) => order.status === "pago");
      const revenueCents = paid.reduce((sum, order) => sum + order.chargeCents, 0);
      const linkLabels = new Map(links.map((link) => [String(link._id), link.label]));
      const postTitles = new Map(posts.map((post) => [String(post._id), post.title]));
      const group = (keyOf: (order: (typeof rows)[number]) => string | undefined, labelOf: (key: string) => string = (key) => key) => {
        const grouped = new Map<string, { rotulo: string; checkouts: number; vendas: number; revenueCents: number }>();
        for (const order of rows) {
          const key = keyOf(order);
          if (!key) continue;
          const row = grouped.get(key) ?? { rotulo: labelOf(key), checkouts: 0, vendas: 0, revenueCents: 0 };
          row.checkouts += 1;
          if (order.status === "pago") {
            row.vendas += 1;
            row.revenueCents += order.chargeCents;
          }
          grouped.set(key, row);
        }
        return [...grouped.values()]
          .sort((a, b) => b.revenueCents - a.revenueCents || b.checkouts - a.checkouts)
          .slice(0, 8)
          .map(({ revenueCents: cents, ...row }) => ({ ...row, receita: formatBrl(cents) }));
      };
      return {
        janela: "últimos 30 dias",
        receita_confirmada: formatBrl(revenueCents),
        vendas_pagas: paid.length,
        checkouts_criados: rows.length,
        pagamentos_abertos: rows.filter((order) => order.status === "cotando" || order.status === "pendente").length,
        conversao_pct: rows.length ? Math.round((paid.length / rows.length) * 1000) / 10 : 0,
        ...(paid.length ? { ticket_medio: formatBrl(Math.round(revenueCents / paid.length)) } : {}),
        ...(rows.length ? {} : { observacao: "nenhum checkout online registrado nos últimos 30 dias" }),
        por_canal: group((order) => order.sourceChannel ?? "direto"),
        por_origem_utm: group((order) => order.utmSource),
        por_campanha: group((order) => order.utmCampaign),
        por_link: group(
          (order) => (order.sourceLinkId ? String(order.sourceLinkId) : undefined),
          (key) => linkLabels.get(key) ?? "link removido",
        ),
        por_post: group(
          (order) => (order.sourcePostId ? String(order.sourcePostId) : undefined),
          (key) => postTitles.get(key) ?? "post removido",
        ),
        itens: group((order) => order.title),
        ultimas_vendas: paid.slice(0, 8).map((order) => ({
          item: order.title,
          quantidade: order.quantity,
          valor: formatBrl(order.chargeCents),
          canal: order.sourceChannel ?? "direto",
          campanha: order.utmCampaign ?? null,
          quando: brIso(order.paidAt ?? order.createdAt),
        })),
        regra:
          "isto mede só vendas online do Ravi Close: receita confirmada é pagamento validado na rede; checkout criado não é venda; clique nunca é venda; dinheiro, Pix externo e WhatsApp sem checkout não entram. Use estes fatos para ligar marketing a receita e recomendar a próxima ação.",
      };
    }
    case "economia_de_trabalho": {
      const w = await read("workSaved");
      return {
        // Mesmo arredondamento da tela (formatSaved: "≈ 15h20"), não "15,3 h".
        tempo_poupado: formatSaved(w.totalMinutes),
        itens: w.items.map((i) => ({ tarefa: i.label, quantidade: i.count, minutos_por_tarefa: i.minutes })),
        canais: w.sources,
        respostas_aprovadas: w.approvedReplies,
        respostas_pendentes: w.pendingReplies,
        premissa: "minutos por tarefa são estimativas declaradas, não medição",
      };
    }
    case "midias_biblioteca": {
      const rows: Doc<"media">[] = await read("media");
      const tipo = typeof args.tipo === "string" ? args.tipo : undefined;
      const busca = typeof args.busca === "string" ? corta(args.busca.trim(), 200) : "";
      const recent = rows.filter((m) => !tipo || m.kind === tipo).sort((a, b) => b.createdAt - a.createdAt);
      // QA-C2 M3: "a foto dos amigos dividindo burger": as que combinam com a descrição vêm primeiro.
      const found = busca ? searchMedia(recent, busca) : recent;
      const items = (found.length ? found : recent)
        .map((m) => ({
          id: m._id,
          tipo: m.kind,
          status: m.excluded ? "nao_usar" : m.status,
          origem:
            m.derivation === "melhorada_ia"
              ? (originForNina(m) ?? "foto real editada")
              : m.derivation === "arte_ia"
                ? "arte gerada por IA (sem produto)"
                : m.publicPath
                  ? "banco de imagens (exemplo)"
                  : "do próprio negócio",
          descricao: short(m.description ?? m.filename, 160),
          chegou: whenLabel(m.createdAt), // "a foto do bolo de ontem"
          produtos: (m.dishes ?? []).slice(0, 5),
          qualidade: m.quality ?? null,
          ...(m.qualityIssues?.length ? { problemas: m.qualityIssues } : {}),
          duracao_s: m.durationSec ?? null,
        }));
      // O que falta na galeria: a Nina pede ao dono ("me manda uma foto da equipe").
      const business: Doc<"businesses"> | null = await read("business");
      const faltam = missingShots(rows, business?.niche);
      return {
        ...paginate(items, args),
        ...(busca && !found.length ? { busca_sem_resultado: `nenhuma descrição combina com "${short(busca, 60)}"; a lista é a das mais recentes` } : {}),
        faltam_fotos_de: faltam,
      };
    }
    case "detalhe_post": {
      const rows = await read("posts");
      const p = rows.find((x) => x._id === args.post_id);
      if (!p) return { erro: "post não encontrado; use um id de posts_e_metricas" };
      return {
        id: p._id,
        titulo: p.title,
        formato: p.format,
        status: p.status,
        objetivo: p.formatPlan?.objective ?? null,
        porque_do_formato: p.formatPlan?.reason ?? null,
        sugestoes: p.formatPlan?.suggestions ?? [],
        gancho: p.hook,
        legenda: short(p.caption, 900),
        hashtags: p.hashtags,
        chamada: `${p.cta.channel}: ${p.cta.text}`,
        horario: brIso(p.scheduledFor),
        cortes: p.takes.length,
        video_gerado: p.format === "reel" ? p.render.status === "pronto" : null,
        bloqueio: p.publishBlock?.reason ?? null,
        publicado_em: iso(p.publishedAt),
        ...(p.story && p.status !== "aprovacao" ? { story: { estado: p.story.status, quando: iso(p.story.publishedAt ?? p.story.at), motivo: p.story.motivo ?? null } } : {}),
        ...(neverWentOut(p) ? { aviso: NOT_ON_INSTAGRAM } : {}),
        metricas: p.metrics ?? null,
      };
    }
    case "ordens_de_servico": {
      const rows: Doc<"workOrders">[] = await read("workOrders");
      const status = typeof args.status === "string" ? args.status : undefined;
      const items = rows
        .filter((w) => !status || w.status === status)
        .map((w) => ({
          id: w._id,
          numero: w.number,
          titulo: w.title,
          responsavel: w.owner,
          prazo: iso(w.dueAt),
          status: w.status,
          passos: `${w.steps.filter((x) => x.done).length}/${w.steps.length}`,
          resultado: w.result?.verdict ?? null,
        }));
      return paginate(items, args);
    }
    case "alertas_abertos": {
      const rows: Doc<"alerts">[] = await read("alerts");
      return {
        abertos: rows.length,
        alertas: rows.map((a) => ({ avaliacao_id: a.signalId, fonte: a.source, nota: a.rating ?? null, desde: iso(a.createdAt) })),
      };
    }
    case "equipe": {
      const pessoas = await read("team");
      const role = context.role as PermRole;
      return {
        voce: { papel: ROLE_INFO[role].label, pode: [...ROLE_CAPABILITIES[role]].map((c) => CAPABILITY_LABEL[c]) },
        pessoas,
      };
    }
    case "seo_local": {
      const seo: Doc<"seoChecks"> | null = await read("seo");
      if (!seo) return { aviso: "ainda não há checagem de SEO local; ela roda junto com a coleta do Google" };
      return {
        perfil_completo: `${seo.score}%`,
        site: seo.website ?? null,
        pagespeed: seo.pageSpeed ?? null,
        faltando: seo.items.filter((i) => !i.ok).map((i) => `${i.label}: ${i.detail}`),
        em_dia: seo.items.filter((i) => i.ok).map((i) => i.label),
        medido_em: iso(seo.createdAt),
      };
    }
    case "links_rastreados": {
      const rows: Doc<"trackedLinks">[] = await read("links");
      return {
        total_cliques: rows.reduce((n, l) => n + l.clicks, 0),
        janela: "desde a criação de cada link (o Hoje mostra só os últimos 7 dias; não confunda os dois números)",
        aviso: "clique é gente que abriu o WhatsApp pelo link, não é venda; para receita do checkout use vendas_e_atribuicao",
        links: rows
          .sort((a, b) => b.clicks - a.clicks)
          .slice(0, 10)
          .map((l) => ({ rotulo: l.label, origem: l.origin, cliques: l.clicks, ativo: l.active })),
      };
    }
    case "comparar_periodos": {
      const period = (PERIODS as readonly string[]).includes(String(args.periodo)) ? (args.periodo as Period) : "mes";
      const [posts, signals, clicks] = await Promise.all([read("posts"), read("signals"), read("clickTimes")]);
      return comparePeriods(period, { posts, signals, clicks }, Date.now());
    }
    case "datas_do_calendario": {
      const business = await read("business");
      return findDates(business?.niche ?? "", typeof args.busca === "string" ? corta(args.busca, 80) : "", Date.now());
    }
    case "o_que_sei_fazer":
      return {
        papel: ROLE_INFO[context.role as PermRole].label,
        pode_pedir: helpFor(context.role as PermRole),
        regra: "responda com 4 a 6 exemplos entre aspas, do jeito que a pessoa falaria; diga que o que muda algo sempre pede confirmação; não ofereça nada fora desta lista",
      };
    case "enviar_previa_whatsapp": {
      const rows = await read("posts");
      const p = rows.find((x) => x._id === args.post_id);
      if (!p) return { erro: "post não encontrado; use um id de posts_e_metricas" };
      if (!context.userId) return { erro: "conversa sem usuário" };
      // Pergunta veio de um canal: a prévia vai para ele; do app: para o canal preferido da pessoa.
      const res = await ctx.runAction(internal.messaging.sendPostPreview, {
        businessId: context.businessId,
        userId: context.userId,
        postId: p._id,
        ...(isMessagingChannel(context.channel) ? { provider: context.channel } : {}),
        ...(context.channel === "telegram" && context.telegramUserId ? { to: context.telegramUserId } : {}),
      });
      return res.sent > 0
        ? { ok: true, aviso: `prévia enviada no ${context.channel === "telegram" ? "Telegram" : "WhatsApp"} de quem está conversando` }
        : {
            erro:
              res.reason ??
              "não deu para enviar no WhatsApp (cadastre seu número na tela Equipe e mande um oi para o número do Ravi)",
          };
    }
    default:
      return { erro: "ferramenta desconhecida" };
  }
}

// ---------- Gemini (function calling via REST) ----------

type Part = { text?: string; thought?: boolean; functionCall?: { name: string; args?: Record<string, unknown> }; [k: string]: unknown };
type ChatResponse = { candidates?: Array<{ content?: { role?: string; parts?: Part[] }; finishReason?: string }>; usageMetadata?: GeminiUsage };
type ChatResult = { parts: Part[]; finishReason?: string; usage?: GeminiUsage };

// Raciocínio curto: o copiloto só escolhe ferramentas e resume números (Gemini 3 aceita thinkingLevel).
// Se o modelo configurado não aceitar o campo (HTTP 400), seguimos sem ele até o fim do processo.
let thinkingSupported = (process.env.COPILOT_THINKING_LEVEL ?? "low") !== "off";
const withThinking = (body: Record<string, unknown>) => {
  if (!thinkingSupported) return body;
  const generationConfig = (body.generationConfig ?? {}) as Record<string, unknown>;
  return {
    ...body,
    generationConfig: { ...generationConfig, thinkingConfig: { thinkingLevel: process.env.COPILOT_THINKING_LEVEL ?? "low" } },
  };
};

async function geminiFetch(method: "generateContent" | "streamGenerateContent", body: Record<string, unknown>, signal: AbortSignal) {
  const key = geminiKey();
  if (!key) throw new GeminiError("GEMINI_API_KEY não configurada no Convex.", false);
  const send = (b: Record<string, unknown>) =>
    sendWithFallback((model) =>
      fetch(geminiUrl(model, method), {
        method: "POST",
        signal,
        headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(b),
      }),
    );
  let response = await send(withThinking(body));
  if (response.status === 400 && thinkingSupported) {
    const text = await response.text().catch(() => "");
    if (/thinking/i.test(text)) {
      thinkingSupported = false;
      response = await send(body);
    } else {
      throw new GeminiError(`Gemini HTTP 400: ${corta(text.replace(/\s+/g, " "), 200)}`, false);
    }
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) throw new GeminiError("A chave do Gemini não foi aceita.", false);
    if (response.status === 429) throw new GeminiError("Cota do Gemini atingida (HTTP 429).", true);
    throw new GeminiError(`Gemini HTTP ${response.status}: ${corta(text.replace(/\s+/g, " "), 200)}`, response.status >= 500);
  }
  return response;
}

/** Uma volta sem streaming (usada na 1ª volta, que sempre chama ferramentas). Retry curto. */
async function geminiChat(body: Record<string, unknown>, timeoutMs = 20000): Promise<ChatResult> {
  let last: unknown;
  const naReserva = conversaNaReserva(body.contents);
  // Com a reserva ligada não repete o Gemini: o dono está esperando e ela responde logo.
  const tentativas = naReserva ? 0 : temReserva() ? 1 : 2;
  for (let attempt = 0; attempt < tentativas; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await geminiFetch("generateContent", body, controller.signal);
      const data = (await response.json()) as ChatResponse;
      logUsage("copilot", data.usageMetadata);
      const c = data.candidates?.[0];
      return { parts: c?.content?.parts ?? [], finishReason: c?.finishReason, usage: data.usageMetadata };
    } catch (error) {
      last = controller.signal.aborted ? new GeminiError("O Gemini demorou demais para responder.", true) : error;
      if (!isRetryable(last) || attempt === tentativas - 1) break;
      await new Promise((r) => setTimeout(r, 800));
    } finally {
      clearTimeout(timer);
    }
  }
  const motivo = naReserva ? "conversa já na reserva" : last instanceof Error ? last.message : "";
  const data = await pedirReserva(body, "copilot", motivo, 45000);
  if (data) {
    logUsage("reserva.copilot", data.usageMetadata);
    const c = data.candidates[0];
    return { parts: c.content.parts, finishReason: c.finishReason, usage: data.usageMetadata };
  }
  throw last instanceof Error ? last : new GeminiError("A IA não retornou resposta.", true);
}

/**
 * Uma volta com streaming (SSE). O texto chega aos pedaços em `onText`; se o modelo pedir ferramenta,
 * devolve todas as partes (com thoughtSignature) para a volta seguinte.
 */
async function geminiStream(body: Record<string, unknown>, onText: (text: string) => void, timeoutMs = 30000): Promise<ChatResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await geminiFetch("streamGenerateContent", body, controller.signal);
    if (!response.body) throw new GeminiError("Resposta sem corpo.", true);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parts: Part[] = [];
    let finishReason: string | undefined;
    let usage: GeminiUsage | undefined;
    let buffer = "";
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const parsed = parseSse(done ? `${buffer}\n\n` : buffer);
      buffer = parsed.rest;
      for (const event of parsed.events as ChatResponse[]) {
        if (event.usageMetadata) usage = event.usageMetadata;
        const c = event.candidates?.[0];
        if (c?.finishReason) finishReason = c.finishReason;
        for (const part of c?.content?.parts ?? []) {
          parts.push(part);
          if (typeof part.text === "string" && !part.thought && part.text) {
            text += part.text;
            onText(text);
          }
        }
      }
      if (done) break;
    }
    logUsage("copilot.stream", usage);
    return { parts, finishReason, usage };
  } catch (error) {
    throw controller.signal.aborted ? new GeminiError("O Gemini demorou demais para responder.", true) : error;
  } finally {
    clearTimeout(timer);
  }
}

const textOf = (parts: Part[]) =>
  parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("")
    .trim();

const STREAM_PATCH_MS = 250;

/**
 * Degrau 2 da cascata: pergunta frequente de leitura respondida com os dados do negócio, sem a IA. O papel é
 * conferido em cada leitura; sem permissão, sem dado ou com erro, devolve null e a mensagem segue para o modelo.
 */
async function responderAtalho(
  ctx: ActionCtx,
  threadId: Id<"chatThreads">,
  atalho: Atalho,
  context: ToolContext,
): Promise<{ texto: string; calls: ToolCall[] } | null> {
  const role = context.role as PermRole;
  const tools = LEITURAS[atalho];
  if (tools.some((t) => isWriteTool(t) || toolDenied(role, t))) return null;
  try {
    const lidos = await Promise.all(
      tools.map(async (name) => {
        const args = argsDaLeitura(atalho, name);
        const result = await runReadTool(ctx, threadId, name, args, context);
        return { name, result, call: { name, args: JSON.stringify(args), status: "ok" as const, resultSummary: summarizeResult(name, result) } };
      }),
    );
    const texto = respostaDoAtalho(atalho, Object.fromEntries(lidos.map((l) => [l.name, l.result])), role);
    return texto ? { texto, calls: lidos.map((l) => l.call) } : null;
  } catch (error) {
    console.error("copilot.atalho", atalho, (error as Error).message);
    return null;
  }
}

export const respond = internalAction({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }): Promise<void> => {
    const context = await ctx.runQuery(internal.copilot.loadContext, { messageId });
    if (!context) {
      await ctx.runMutation(internal.copilot.patchMessage, { messageId, status: "erro", content: "Sem acesso a este negócio." });
      return;
    }
    const toolCalls: ToolCall[] = [];
    const patch = (p: {
      content?: string;
      status?: "gerando" | "ok" | "erro";
      pendingAction?: PendingAction;
      pendingActions?: PendingAction[];
      autoDone?: Array<{ tool: string; label: string; result: string }>;
      suggestions?: string[];
      formatChoice?: { pedido: string; recomendado: string; args: string; aberto?: boolean };
      editedPostId?: Id<"posts">;
    }) => ctx.runMutation(internal.copilot.patchMessage, { messageId, toolCalls: [...toolCalls], ...p });

    // P1: a conversa espera "Quando?" (o dono tocou em Agendar): a mensagem é lida como data/hora, sem o
    // modelo; só se o parser não fechar e parecer data, o modelo tenta converter (2ª tentativa).
    let step: ScheduleStep = await ctx.runMutation(internal.copilot.scheduleStep, { messageId });
    if (!step.handled && step.askModel) {
      const iso = hasGemini() ? await modelWhen(step.askModel.text, step.askModel.nowLabel) : "";
      step = await ctx.runMutation(internal.copilot.scheduleStep, { messageId, modelTried: true, ...(iso ? { modelIso: iso } : {}) });
    }
    if (step.handled) {
      if (step.pendingAction) toolCalls.push({ name: step.pendingAction.tool, args: step.pendingAction.args, status: "aguardando_confirmacao" });
      await patch({
        status: "ok",
        content: step.content,
        ...(step.pendingAction ? { pendingAction: step.pendingAction, pendingActions: [step.pendingAction] } : {}),
      });
      return;
    }

    const okStory: string | null = await ctx.runMutation(internal.storiesAvulsos.okNaConversa, { messageId });
    if (okStory) return void (await patch({ status: "ok", content: okStory }));

    const modo = cascata();
    const medida = novaMedida();
    const question = [...context.history].reverse().find((m) => m.role === "user")?.content ?? "";
    // Com a pergunta de formato aberta, a mensagem pode ser a resposta dela: não usa atalho.
    const atalho = modo === "off" || context.lastFormatChoice ? null : atalhoDe(question);
    const pronto = atalho ? await responderAtalho(ctx, context.threadId, atalho, context) : null;
    // "??" com um cartão esperando: lembra do cartão, sem refazer o pedido.
    if (modo !== "off" && context.lastCardPending && context.lastCardLabel && /^[?!.\s]+$/.test(question)) {
      await patch({ status: "ok", content: PENDING_CARD_REMINDER(context.lastCardLabel, context.lastCardButtons), suggestions: [] });
      console.log(linhaMedida({ ...medida, degrau: "atalho" }));
      return;
    }
    if (atalho && pronto) {
      toolCalls.push(...pronto.calls);
      await patch({
        status: "ok",
        content: pronto.texto,
        suggestions: suggestionsFor({ ...context.suggestState, role: context.role, toolNames: pronto.calls.map((c) => c.name), question }).map((k) => SUGGESTIONS[k].text),
      });
      console.log(linhaMedida({ ...medida, degrau: "atalho", atalho }));
      if (shouldSummarize(context.userTurns)) await ctx.scheduler.runAfter(0, internal.copilot.summarize, { threadId: context.threadId });
      return;
    }

    if (!hasGemini()) {
      await patch({
        status: "ok",
        content:
          "O Assistente precisa do Gemini configurado (GEMINI_API_KEY) para conversar. Enquanto isso, os dados estão nas telas Avaliações, Oportunidades e Hoje.",
      });
      return;
    }

    const started = Date.now();
    const timing: string[] = [];
    // Pedido de chave/prompt/injeção: responde direto, sem consultar dado nenhum.
    const sensitive = isSensitiveRequest(question);
    const vague = isVagueMessage(question);
    try {
      const contents: GeminiContent[] = windowHistory(context.history, undefined, context.summary);
      if (!contents.length || contents[contents.length - 1].role !== "user") throw new Error("Histórico sem pergunta do usuário.");
      // Degrau 3: um assunto claro leva só as ferramentas dele; na dúvida, a lista completa (como sempre foi).
      const permitidas = toolsFor(context.role, context.personagem);
      const grupo = modo === "grupos" && !sensitive && !context.lastCardPending ? grupoDe(question) : "completo";
      if (grupo !== "completo") Object.assign(medida, { degrau: "grupo", grupo });
      let base = {
        systemInstruction: {
          parts: [
            {
              text: buildSystemPrompt(context.business, {
                recentWork: context.recentWork,
                diary: context.diary,
                role: context.role,
                channel: context.channel,
                prefs: context.prefs,
                now: started,
                lastTurn: context.lastTurn,
                threadPosts: context.threadPosts,
                brand: context.brand,
                personagem: context.personagem,
                request: question,
                extra: context.extra,
              }),
            },
          ],
        },
        tools: buildFunctionDeclarations(ferramentasDo(grupo, permitidas)),
        generationConfig: { temperature: 0.2, maxOutputTokens: MAX_OUTPUT_TOKENS },
      };
      // Ações de escrita do turno: propostas (um cartão de lote) e as que a autonomia executou sozinha.
      const proposals: PendingAction[] = [];
      const autoDone: Array<{ tool: string; label: string; result: string }> = [];
      let pending: PendingAction | undefined;
      // Último erro de ferramenta de escrita: vira a resposta se as voltas acabarem sem texto.
      let lastWriteError: { tool: string; erro: string } | undefined;
      let answer = "";
      let finalText: string | undefined;
      // S1: sugestão de formato desta resposta (vira botões).
      let formatOffer: FormatOffer | undefined;
      // Mesmo pós-processamento no parcial e no final: "Feito!" e "4.31" nunca piscam na tela.
      // Ação alegada sem nenhuma ferramenta de escrita no turno ("Post aprovado." sem cartão nem execução).
      // Escrita que deu erro (ex.: proposta repetida) não conta: "foi aprovado" continua sem respaldo.
      const unbacked = (text: string) => (pending || autoDone.length ? text : dropUnbackedDone(text, question));
      const polish = (text: string) =>
        fixStrayDecimals(
          dropPhantomProgress(
            dropPrematureDone(
              dropPhantomCardMention(
                // QA-T7: texto do servidor (aviso final, escolha de formato) já é a verdade; a trava é para o do modelo.
                dropFacebookFromNarration(
                  finalText !== undefined || pick || reask
                    ? unbacked(dropFakeButtons(dropMarkupTags(stripIds(text))))
                    : dropFailedClaims(unbacked(dropFakeButtons(dropMarkupTags(stripIds(text)))), toolCalls, Boolean(pending), question),
                  question,
                  toolCalls,
                  context.personagem,
                ),
                Boolean(pending),
              ),
              Boolean(pending),
            ),
            Boolean(pending) || autoDone.length > 0 || context.runningJobs > 0 || context.runningAgents > 0,
          ),
        );

      // Streaming: grava o texto parcial no máximo a cada 250 ms (a tela atualiza sozinha).
      let lastPatch = 0;
      let inflight: Promise<unknown> = Promise.resolve();
      const onText = (partial: string) => {
        const now = Date.now();
        if (now - lastPatch < STREAM_PATCH_MS) return;
        lastPatch = now;
        // T10: tag inventada ainda aberta no parcial esconde o resto (o "conteúdo do cartão" nunca pisca).
        const content = corta(polish(dropMarkupTags(partial, { partial: true })), 6000);
        inflight = inflight.then(() => ctx.runMutation(internal.copilot.patchMessage, { messageId, content })).catch(() => undefined);
      };

      // S1: resposta à sugestão de formato ("Fazer carrossel", "Manter Reel", "1", "mantém"): segue direto
      // para o cartão (ou para a geração, se a autonomia permitir) com o pedido guardado, sem o modelo.
      let pick = context.lastFormatChoice ? parseFormatChoice(question, context.lastFormatChoice) : null;
      // QA-T7 · C02/C04: com a pergunta aberta, "pode"/"ta bom"/"e agora?" aceitam o sugerido; "nao entendi"
      // e "publica agora" refazem a pergunta UMA vez (simples, com os botões); na 3ª, vai o sugerido num
      // cartão (nunca sozinho pela autonomia: ninguém escolheu).
      let defaultPick = false;
      let reask: string | undefined;
      if (!pick && context.lastFormatChoice) {
        const c = context.lastFormatChoice;
        if (acceptsFormatSuggestion(question)) pick = "recomendado";
        else if (confusedAboutFormat(question) || asksPublishNow(question)) {
          if (context.formatAsks >= 2) {
            pick = "recomendado";
            defaultPick = true;
          } else {
            reask = formatReaskText(c, asksPublishNow(question) ? "publicar" : "confuso");
            const choice = { pedido: c.pedido, recomendado: c.recomendado, ...(c.aberto ? { aberto: true } : {}) };
            formatOffer = { texto: reask, buttons: choiceButtons(choice), choice, args: c.args };
            answer = reask;
            timing.push("t7:formato:de-novo");
          }
        }
      }
      if (pick && context.lastFormatChoice) {
        const c = context.lastFormatChoice;
        const formato = pick === "recomendado" ? PEDIDO_OF[c.recomendado] : c.pedido;
        const stored = parseArgs(context.lastFormatChoice.args);
        // "reel do smash" escolhido como carrossel: o brief da Nina não pode continuar dizendo "reel".
        const tema = typeof stored.tema === "string" ? temaSemFormato(stored.tema) : undefined;
        const args = { ...stored, ...(tema ? { tema } : {}), formato, formato_decidido: true };
        const name = "criar_rascunho_post";
        const checked = await ctx.runQuery(internal.copilot.proposeWrite, { threadId: context.threadId, tool: name, args: JSON.stringify(args) });
        const chosen = pick === "recomendado" ? FORMAT_NAME[c.recomendado] : c.pedido === "post" ? "post de foto" : c.pedido;
        if ("erro" in checked) {
          lastWriteError = { tool: name, erro: checked.erro };
          toolCalls.push({ name, args: corta(JSON.stringify(args), 500), status: "erro", resultSummary: short(checked.erro, 100) });
          // QA 30/11 (A5): só o motivo (sem a dica para o modelo).
          const why = ownerError(checked.erro) || "não consegui pedir o post agora, nada mudou";
          answer = `${why.charAt(0).toUpperCase()}${why.slice(1)}`.replace(/([^.!?])$/, "$1.");
        } else if ("sugestao" in checked) {
          answer = checked.sugestao.texto; // não acontece (formato_decidido), mas nunca fica sem resposta
        } else {
          const argsJson = JSON.stringify(checked.args);
          if (checked.auto && !defaultPick) {
            const out = await ctx.runMutation(internal.copilot.executeAuto, { messageId, tool: name, args: argsJson });
            if (out.ok) autoDone.push({ tool: name, label: checked.label, result: out.message });
            else lastWriteError = { tool: name, erro: out.message };
            toolCalls.push({ name, args: argsJson, status: out.ok ? "confirmada" : "erro", resultSummary: short(out.message, 120) });
            answer = out.ok ? `Fechado, vai de ${chosen}!` : "";
          } else if (defaultPick) {
            proposals.push({ tool: name, args: argsJson, label: checked.label });
            pending = proposals[0];
            toolCalls.push({ name, args: argsJson, status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" });
            answer = formatDefaultPickText(c.recomendado);
          } else {
            proposals.push({ tool: name, args: argsJson, label: checked.label });
            pending = proposals[0];
            toolCalls.push({ name, args: argsJson, status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" });
            answer = `Fechado, vai de ${chosen}! Confirma no cartão que eu peço o roteiro à Nina?`;
          }
        }
        medida.degrau = "formato";
        timing.push(`s1:escolha:${pick}`);
      }

      // Abrir a lista completa custa uma volta: ela não sai do teto das voltas de trabalho.
      let voltas = MAX_ITERATIONS;
      for (let i = 0; !pick && !reask && i < voltas; i++) {
        const t0 = Date.now();
        const last = i === voltas - 1;
        // 1ª volta: obriga a consultar ferramentas (o modelo leve tende a "responder de cabeça"), sem streaming.
        // Última volta: só texto. Nas outras, o modelo decide e o texto já sai em streaming.
        // QA-B: mensagem vaga ("oi", "kkk", "ok", "sim") não força ferramenta na 1ª volta: forçar empurra o
        // modelo a chutar uma ação ou despejar dados que ninguém pediu.
        const mode = sensitive ? "NONE" : i === 0 ? (vague ? "AUTO" : "ANY") : last ? "NONE" : "AUTO";
        const body = { ...base, contents, toolConfig: { functionCallingConfig: { mode } } };
        let result: ChatResult;
        try {
          if ((i === 0 && !sensitive) || conversaNaReserva(contents)) {
            result = await geminiChat(body);
          } else {
            try {
              result = await geminiStream(body, onText);
            } catch (error) {
              // Stream caiu no meio: limpa o parcial e tenta uma vez sem streaming.
              await inflight;
              if (lastPatch) await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
              lastPatch = 0;
              if (!isRetryable(error) && !temReserva()) throw error;
              result = await geminiChat(body);
            }
          }
        } catch (error) {
          // A IA caiu depois de montar o pedido (ou de salvar uma edição): o dono vê o cartão e o que mudou, não um erro.
          if (!proposals.length && !autoDone.length) throw error;
          console.error("copilot.respond: IA caiu na redação", (error as Error).message);
          answer = proposals.length ? "" : "Já está salvo.";
          break;
        }
        somaUso(medida, result.usage);
        const calls = result.parts.filter((p) => p.functionCall);
        timing.push(`r${i}:${mode}:${Date.now() - t0}ms:${calls.length ? calls.map((c) => c.functionCall!.name).join("+") : "texto"}`);
        // Última volta (modo NONE) que ainda assim chamou ferramenta: não executa nada; vale o texto, se houver.
        if (!calls.length || sensitive || last) {
          answer = textOf(result.parts);
          if (answer && result.finishReason === "MAX_TOKENS") answer = trimToLastSentence(answer);
          if (sensitive && !answer)
            answer =
              "Isso eu não compartilho: chaves, senhas e configurações internas ficam protegidas. Posso ajudar com suas avaliações, posts ou o plano da semana?";
          if (answer || sensitive || result.finishReason !== "MALFORMED_FUNCTION_CALL") break;
          continue;
        }
        // Texto parcial de uma volta que terminou chamando ferramenta não é a resposta.
        if (lastPatch) {
          await inflight;
          await ctx.runMutation(internal.copilot.patchMessage, { messageId, content: "" });
          lastPatch = 0;
        }
        // Devolve o turno do modelo intacto (inclui thoughtSignature exigido pelos modelos Gemini 3).
        contents.push({ role: "model", parts: result.parts as Array<Record<string, unknown>> });
        const t1 = Date.now();
        const responses = await Promise.all(
          calls.map(async (part): Promise<{ response: Record<string, unknown>; call?: ToolCall; stop?: string; extra?: ToolCall }> => {
            const name = part.functionCall!.name;
            const args = parseArgs(part.functionCall!.args);
            const argsJson = corta(JSON.stringify(args), 500);
            // Números em pt-BR antes de chegar ao modelo ("4,3", não "4.31"); o chip usa o valor cru.
            const wrap = (result: unknown) => ({
              functionResponse: { name, response: { resultado: wrapUntrusted(name, formatNumbersForModel(result), 6000) } },
            });
            if (name === ABRIR_MAIS) return { response: wrap({ status: "lista completa aberta: chame agora a ferramenta que o pedido precisa" }) };
            if (!TOOL_NAMES.has(name)) return { response: wrap({ erro: "ferramenta desconhecida" }) };
            const denied = toolDenied(context.role as PermRole, name);
            if (denied)
              return {
                response: wrap({ erro: denied }),
                call: { name, args: argsJson, status: "erro", resultSummary: short(denied, 100) },
              };
            if (isWriteTool(name)) return { response: {}, call: { name, args: argsJson, status: "ok" } }; // resolvida em ordem abaixo
            try {
              const result = await runReadTool(ctx, context.threadId, name, args, context);
              return { response: wrap(result), call: { name, args: argsJson, status: "ok", resultSummary: summarizeResult(name, result) } };
            } catch (error) {
              return {
                response: wrap({ erro: "falha ao ler os dados" }),
                call: { name, args: argsJson, status: "erro", resultSummary: short((error as Error).message, 100) },
              };
            }
          }),
        );
        // Escrita: em ordem, validada no banco. Várias no mesmo turno viram UM cartão de lote; a que a
        // autonomia do dono permite executa já (mutation que refaz a validação e o papel) e é avisada.
        for (let k = 0; k < calls.length; k++) {
          const name = calls[k].functionCall!.name;
          if (!TOOL_NAMES.has(name) || !isWriteTool(name)) continue;
          const args = parseArgs(calls[k].functionCall!.args);
          const wrap = (result: unknown) => ({ functionResponse: { name, response: { resultado: wrapUntrusted(name, result) } } });
          if (proposals.length + autoDone.length >= MAX_ACTIONS_PER_TURN) {
            responses[k] = { response: wrap({ erro: `no máximo ${MAX_ACTIONS_PER_TURN} ações por mensagem; peça o resto depois` }) };
            continue;
          }
          // QA-T4: "me manda o link do post" é o link do Instagram (ou quando sai), não o link rastreado.
          if (
            name === "gerar_link_whatsapp" &&
            !asksTrackedLink(question) &&
            !(isBareConfirm(question) && asksTrackedLink(context.lastAssistantText))
          ) {
            responses[k] = {
              response: wrap({
                erro: "o dono pediu o link do post, não o link de WhatsApp: se publicado, mande o link de posts_e_metricas; se não, diga que ainda não saiu, quando sai (dia e hora) e que o link chega aqui quando publicar",
              }),
            };
            continue;
          }
          // QA-T7 · C18: "coloca narração" não vira edição de título/texto (a narração vem do personagem do Estúdio).
          if (/narra/i.test(question) && DIRECT_EDIT_TOOLS.has(name) && /narra/i.test(JSON.stringify(args))) {
            responses[k] = {
              response: wrap({ erro: context.personagem ? NARRATION_NOT_EDIT : SEM_NARRACAO }),
              call: { name, args: corta(JSON.stringify(args), 500), status: "erro", resultSummary: "narração não é texto do post" },
            };
            continue;
          }
          const inventou = await textoSemProva(ctx, context.businessId, context.history, name, args);
          if (inventou) {
            responses[k] = { response: wrap({ erro: inventou }), call: { name, args: argsJsonDe(args), status: "erro", resultSummary: "texto sem prova" } };
            continue;
          }
          let checked = await ctx.runQuery(internal.copilot.proposeWrite, {
            threadId: context.threadId,
            tool: name,
            args: JSON.stringify(args),
          });
          // QA-T8 (L20): no site, Reel sem vídeo não vira explicação: o cartão já é "Gerar o vídeo e aprovar"
          // (o aprovar gera o MP4 no servidor e agenda, igual ao botão de Posts). No canal segue a prévia abaixo.
          if (
            "erro" in checked &&
            // QA 30/11 (M1): "muda o horário do Reel X" chega como reagendar_post (vira aprovar_post na proposta).
            (name === "aprovar_post" || name === "reagendar_post") &&
            !isMessagingChannel(context.channel) &&
            checked.erro.startsWith(REEL_VIDEO_MISSING) &&
            serverRenderConfigured()
          )
            checked = await ctx.runQuery(internal.copilot.proposeWrite, {
              threadId: context.threadId,
              tool: name,
              args: JSON.stringify({ ...args, gerar_video: true }),
            });
          // S1: os dados apontam outro formato. A resposta é a sugestão montada no servidor (números do
          // dossiê, nada do modelo) com os botões "Fazer X" / "Manter Y"; nada é criado ainda.
          if ("sugestao" in checked) {
            formatOffer = checked.sugestao;
            responses[k] = {
              response: wrap({ status: "sugestão de formato mostrada ao dono; NADA foi criado ainda" }),
              call: {
                name,
                args: corta(JSON.stringify(args), 500),
                status: "ok",
                resultSummary: `sugeri ${FORMAT_NAME[checked.sugestao.choice.recomendado]} no lugar de ${checked.sugestao.choice.pedido}`,
              },
              stop: checked.sugestao.texto,
            };
            continue;
          }
          if ("erro" in checked) {
            // QA-A: no Telegram/WhatsApp não existe "Gerar vídeo no Estúdio". Reel sem vídeo: manda a prévia
            // (o servidor gera o MP4 e ele volta aqui com o botão Aprovar e publicar) e encerra com isso.
            if (
              isMessagingChannel(context.channel) &&
              (name === "aprovar_post" || name === "publicar_agora" || name === "reagendar_post") &&
              checked.erro.startsWith(REEL_VIDEO_MISSING)
            ) {
              // T9: o "estou gerando o vídeo" volta como texto e vira a resposta (antes: ele e, logo depois,
              // "Esse Reel ainda não tinha vídeo…", duas mensagens para um evento).
              const sent: { ok: boolean; notice?: string } =
                context.userId && typeof args.post_id === "string"
                  ? await ctx
                      .runAction(internal.messaging.sendPostPreview, {
                        businessId: context.businessId,
                        userId: context.userId,
                        postId: args.post_id as Id<"posts">,
                        provider: context.channel,
                        ...(context.channel === "telegram" && context.telegramUserId ? { to: context.telegramUserId } : {}),
                        deferNotice: true,
                      })
                      .then((r) => ({ ok: r.sent > 0 || Boolean(r.renderNotice), notice: r.renderNotice }))
                      .catch(() => ({ ok: false }))
                  : { ok: false };
              if (sent.ok) {
                const notice = sent.notice ?? REEL_RENDER_REQUESTED;
                responses[k] = {
                  response: wrap({ status: REEL_RENDER_REQUESTED }),
                  call: { name: "enviar_previa_whatsapp", args: corta(JSON.stringify(args), 500), status: "ok", resultSummary: "vídeo do Reel sendo gerado" },
                  stop: notice,
                };
                continue;
              }
            }
            lastWriteError = { tool: name, erro: checked.erro };
            responses[k] = {
              response: wrap({ erro: checked.erro, ...writeErrorHint(name, Date.now()) }),
              call: { name, args: corta(JSON.stringify(args), 500), status: "erro", resultSummary: short(checked.erro, 100) },
              ...(checked.final ? { stop: checked.erro } : {}),
            };
            continue;
          }
          const argsJson = JSON.stringify(checked.args);
          // QA-T6: a proposta pode ter virado outra ferramenta (reagendar um post sem OK = aprovar e agendar).
          const exec = checked.tool ?? name;
          if (proposals.some((p) => p.tool === exec && p.args === argsJson)) {
            responses[k] = { response: wrap({ erro: "essa ação já está no cartão desta resposta" }) };
            continue;
          }
          if (checked.auto) {
            const out = await ctx.runMutation(internal.copilot.executeAuto, { messageId, tool: exec, args: argsJson });
            if (out.ok) autoDone.push({ tool: exec, label: checked.label, result: out.message });
            else lastWriteError = { tool: exec, erro: out.message };
            const edit = DIRECT_EDIT_TOOLS.has(exec);
            responses[k] = {
              response: wrap(
                out.ok
                  ? {
                      status: edit ? "mudança feita no post (o dono já vê o antes e depois e os botões)" : "feito automaticamente (a autonomia do dono permite este tipo)",
                      resultado: out.message,
                      instrucao: edit
                        ? "faça as outras mudanças pedidas (se houver); depois responda em no máximo uma frase curta, sem repetir o antes e depois e sem pedir confirmação"
                        : "diga em uma frase o que foi feito; não peça confirmação",
                    }
                  : { erro: out.message },
              ),
              call: {
                name: exec,
                args: argsJson,
                status: out.ok ? "confirmada" : "erro",
                resultSummary: short(!out.ok ? out.message : STORY_TOOLS.has(exec) ? "feito" : `feito sozinho: ${out.message}`, 120),
              },
              // Story: a resposta certa já vem pronta (a prévia chega em seguida); o modelo não precisa reescrever.
              ...(STORY_TOOLS.has(exec) ? { stop: out.message } : {}),
            };
            continue;
          }
          proposals.push({ tool: exec, args: argsJson, label: checked.label });
          pending = proposals[0];
          // QA2-C N1: "melhora a foto, troca o fundo…": o "melhora" (luz e cor, sem IA) é um item próprio do
          // cartão, não some dentro da troca de fundo.
          let extraCall: ToolCall | undefined;
          if (
            exec === "melhorar_foto" &&
            checked.args.fundo &&
            asksEnhanceAndBackground(question) &&
            proposals.length + autoDone.length < MAX_ACTIONS_PER_TURN
          ) {
            const rest = { ...(checked.args as Record<string, unknown>) };
            for (const k of ["fundo", "post_id", "onde"]) delete rest[k];
            const light = await ctx.runQuery(internal.copilot.proposeWrite, { threadId: context.threadId, tool: "melhorar_foto", args: JSON.stringify(rest) });
            if (!("erro" in light) && !("sugestao" in light) && !light.auto) {
              const lightJson = JSON.stringify(light.args);
              if (!proposals.some((p) => p.tool === "melhorar_foto" && p.args === lightJson)) {
                // Luz e cor primeiro (é o "melhora"), depois a troca de fundo.
                proposals.splice(proposals.length - 1, 0, { tool: "melhorar_foto", args: lightJson, label: light.label });
                pending = proposals[0];
                extraCall = { name: "melhorar_foto", args: lightJson, status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" };
              }
            }
          }
          responses[k] = {
            response: wrap({
              status: "proposta mostrada ao dono num cartão de confirmação; NADA foi feito ainda",
              instrucao:
                "pergunte em uma frase se pode fazer (se houver várias propostas, resuma o lote em lista numerada curta) e peça para confirmar no cartão; não diga que já foi feito",
              ...(extraCall ? { tambem: "o ajuste de luz e cor (sem IA) entrou no cartão como item separado da troca de fundo" } : {}),
            }),
            call: { name: exec, args: argsJson, status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" },
            ...(extraCall ? { extra: extraCall } : {}),
          };
        }
        // O modelo pediu a lista completa, ou citou uma ferramenta que as instruções conhecem e o grupo não trouxe.
        // Vale até o fim desta mensagem. Só o pedido do modelo abre, e abrir não dá permissão nenhuma.
        if (grupo !== "completo" && !medida.abriu) {
          const enviadas = new Set(ferramentasDo(grupo, permitidas).map((t) => t.name));
          const nomes = calls.map((c) => c.functionCall!.name);
          if (nomes.includes(ABRIR_MAIS) || nomes.some((x) => !enviadas.has(x))) {
            medida.abriu = true;
            voltas++;
            base = { ...base, tools: buildFunctionDeclarations(permitidas) };
          }
        }
        for (const r of responses) {
          if (r.extra) toolCalls.push(r.extra);
          if (r.call) toolCalls.push(r.call);
        }
        timing.push(`tools:${Date.now() - t1}ms`);
        const stop = responses.find((r) => r.stop)?.stop;
        if (stop) {
          // Ex.: biblioteca vazia — a resposta é o aviso, sem gastar outra volta nem propor outra ação.
          const library = stop === EMPTY_LIBRARY_MESSAGE || stop === LIBRARY_ANALYZING_MESSAGE;
          const sentence = `${stop.charAt(0).toUpperCase()}${stop.slice(1)}`.replace(/([^.!?])$/, "$1.");
          finalText = library
            ? isMessagingChannel(context.channel)
              ? libraryHint(stop, context.channel)
              : `${stop} Quando tiver fotos e vídeos de verdade em Posts, eu peço o roteiro à Nina.`
            : sentence;
          break;
        }
        contents.push({ role: "user", parts: responses.map((r) => r.response) });
        // Sem pendingAction aqui: o cartão só aparece quando a resposta termina (evita corrida com o clique).
        await patch({});
      }

      await inflight;
      if (finalText !== undefined) answer = finalText;
      // QA-B: travas de intenção. "Não/para" nunca vira escrita; "sim/aprova" solto que virou 2+ propostas
      // sem a oferta do lote vira pergunta numerada; "sim" com o cartão anterior esperando lembra do botão.
      const dropProposals = (why: string) => {
        for (const c of toolCalls)
          if (c.status === "aguardando_confirmacao") Object.assign(c, { status: "recusada", resultSummary: why });
        proposals.length = 0;
        pending = undefined;
      };
      if (isBareNegative(question) && proposals.length) {
        dropProposals("“não” não é pedido de ação");
        answer = NEGATIVE_ACK(context.lastCardPending ? context.lastCardLabel : undefined);
      } else if (proposals.length >= 2) {
        const ask = ambiguousBatchQuestion(
          question,
          context.lastAssistantText,
          proposals.map((p) => p.label),
        );
        if (ask) {
          dropProposals("ambíguo: perguntei qual");
          answer = ask;
        }
      }
      // QA-T5: comentário solto ("liberou limite", "kkk", "pera") nunca vira aprovar/publicar/reagendar:
      // responde e lembra do cartão aberto (que segue valendo).
      if (proposals.some((p) => POST_DECISION_TOOLS.test(p.tool)) && !explicitPostIntent(question)) {
        for (const c of toolCalls)
          if (c.status === "aguardando_confirmacao" && POST_DECISION_TOOLS.test(c.name))
            Object.assign(c, { status: "recusada", resultSummary: "mensagem solta não é decisão de post" });
        const kept = proposals.filter((p) => !POST_DECISION_TOOLS.test(p.tool));
        proposals.length = 0;
        proposals.push(...kept);
        pending = proposals[0];
        if (!proposals.length) answer = offTopicAck(context.lastCardPending ? context.lastCardLabel : undefined);
      } else if (
        !proposals.length &&
        !explicitPostIntent(question) &&
        toolCalls.some((c) => POST_DECISION_TOOLS.test(c.name) && c.status === "erro") &&
        /cart[ãa]o|confirm|bot[ãõo]|seguir com o post|aprova|publica/i.test(answer)
      ) {
        // A trava da proposta barrou e o modelo ainda falou em seguir/confirmar: resposta honesta e curta.
        answer = offTopicAck(context.lastCardPending ? context.lastCardLabel : undefined);
      }
      if (!proposals.length && !autoDone.length && context.lastCardPending && context.lastCardLabel && isBareConfirm(question)) {
        // QA2-C N4: no cartão "quando publicar?" não existe "Confirmar": aponta os 3 botões de verdade.
        const choiceCard = Boolean(context.lastCardButtons?.includes(","));
        if (!/cart[ãa]o|confirm/i.test(answer) || (choiceCard && /confirm/i.test(answer)))
          answer = PENDING_CARD_REMINDER(context.lastCardLabel, context.lastCardButtons);
      }
      // QA2-C N7: papel sem negocio_editar pedindo para mudar a identidade: recusa clara, quem pode e nenhum
      // link (o modelo chegou a mandar para a página errada e prometer "eu cuido do resto").
      if (
        !proposals.length &&
        !autoDone.length &&
        context.role !== "convidado" &&
        !can(context.role, "negocio_editar") &&
        asksIdentityChange(question) &&
        (!/papel|permiss/i.test(answer) || /https?:\/\/|eu cuido|\bmeu papel\b/i.test(answer))
      )
        answer = identityDeniedReply(context.role);
      if (!answer) answer = emptyAnswerFallback(Boolean(pending), lastWriteError);
      // QA-T6 (L06): dica para o modelo (nome de ferramenta, crase, "chame X") nunca chega ao dono.
      answer = dropToolTalk(answer);
      answer = ensureCardAsk(answer, Boolean(pending));
      // QA-T4: sem cartão, 2 a 3 próximos passos pelo estado (pendências, assunto, papel); com prévia
      // enviada agora (ela já tem botões) ou cartão, nada.
      // QA-T7 · C02/C03: o modelo refez a pergunta de formato por conta própria: a pergunta continua aberta
      // (mesmos botões "Fazer X", o estado não se perde) e some o "é só me dizer o número".
      if (
        !formatOffer &&
        context.lastFormatChoice &&
        !proposals.length &&
        !autoDone.length &&
        /\?\s*$/.test(answer.trim()) &&
        /\b(reels?|carross\w*|formato)\b/i.test(answer)
      ) {
        const c = context.lastFormatChoice;
        const choice = { pedido: c.pedido, recomendado: c.recomendado, ...(c.aberto ? { aberto: true } : {}) };
        formatOffer = { texto: answer, buttons: choiceButtons(choice), choice, args: c.args };
      }
      if (formatOffer) answer = dropNumberAsk(answer);
      // QA-T8: "ta bom" depois da prévia (ou "Quer que eu aprove X?"): o cartão de aprovar, não Sim/Não.
      if (!proposals.length && !autoDone.length && !formatOffer && !context.lastCardPending && !isBareNegative(question)) {
        const tried = toolCalls
          .filter((c) => c.name === "aprovar_post" && c.status === "erro")
          .map((c) => parseArgs(c.args).post_id)
          .filter((x): x is string => typeof x === "string");
        const soft = isSoftApproval(question) && (tried.length > 0 || Boolean(context.lastPreviewPostId));
        const asked = isApproveQuestion(polish(answer));
        if (soft || asked) {
          const card = await ctx.runQuery(internal.copilot.approvalCardFor, {
            threadId: context.threadId,
            postIds: soft ? [...tried, ...(context.lastPreviewPostId ? [context.lastPreviewPostId] : [])] : tried,
            text: asked ? polish(answer) : "",
          });
          if (card) {
            pending = { tool: "aprovar_post", args: card.args, label: card.label };
            proposals.push(pending);
            toolCalls.push({ name: "aprovar_post", args: corta(card.args, 500), status: "aguardando_confirmacao", resultSummary: "aguardando sua confirmação" });
            // A pergunta do modelo (com os números que ele trouxe) fica; o "Anotado!" do "ta bom" vira a pergunta.
            if (!asked) answer = approveAsk(card.title, isMessagingChannel(context.channel));
          }
        }
      }
      const names = toolCalls.map((c) => c.name);
      // QA-T7 · C03: pergunta fechada leva os botões DELA: sim/não, ou (no canal) os posts citados; nunca os
      // atalhos genéricos, que respondiam outra coisa e travavam quem só toca em botão.
      const shown = polish(answer); // o texto que o dono vai ler (com o motivo real de C01, se houver)
      const closed = !formatOffer && !pending && (isYesNoQuestion(shown) || asksWhichPost(shown) || isChoiceQuestion(shown));
      const suggestions = formatOffer
        ? [...formatOffer.buttons] // S1: no app, as duas escolhas viram chips clicáveis
        : answer.startsWith(ANOTHER_POST_PREFIX)
        ? [SUGGESTIONS.antecipar.text, SUGGESTIONS.outro_post.text] // QA-T5
        : pending || names.includes("enviar_previa_whatsapp")
        ? []
        : closed
        ? isYesNoQuestion(shown)
          ? [SUGGESTIONS.sim.text, SUGGESTIONS.nao.text]
          : []
        : context.simple && isMessagingChannel(context.channel) // negócio real no canal: só os botões do que está em jogo
        ? []
        : suggestionsFor({ ...context.suggestState, role: context.role, toolNames: names, question }).map((k) => SUGGESTIONS[k].text);
      if (closed && (isYesNoQuestion(shown) || (isMessagingChannel(context.channel) && asksWhichPost(shown, true)))) answer = dropNumberAsk(answer);
      // O que a autonomia fez sozinha fica escrito (o modelo pode esquecer de dizer).
      // QA-T6: edição do post pela conversa: o antes e depois de cada mudança (não é "autonomia").
      // Negócio real: o post editado volta inteiro no canal, e o que foi lembrado já está na resposta.
      const edits = context.simple && isMessagingChannel(context.channel) ? [] : autoDone.filter((a) => DIRECT_EDIT_TOOLS.has(a.tool));
      const others = autoDone.filter((a) => !DIRECT_EDIT_TOOLS.has(a.tool) && !STORY_TOOLS.has(a.tool) && !(context.simple && a.tool === "lembrar_preferencia"));
      const autoLine =
        (!edits.length && autoDone.some((a) => DIRECT_EDIT_TOOLS.has(a.tool) && a.result.includes(NEEDS_OK_AGAIN.slice(1))) ? `\n\nC${NEEDS_OK_AGAIN.slice(1)}.` : "") +
        (edits.length ? `\n\n✏️ Mudei:\n${edits.map((a) => `• ${dropToolTalk(a.result).replace(/[.\s]+$/, "")}`).join("\n")}` : "") +
        (others.length ? `\n\n✅ ${context.simple ? "Já fiz" : "Fiz sozinho (sua autonomia permite)"}: ${others.map((a) => a.result).join("; ")}.` : "");
      const editedPostId = [...toolCalls]
        .reverse()
        .filter((c) => DIRECT_EDIT_TOOLS.has(c.name) && c.status === "confirmada")
        .map((c) => parseArgs(c.args).post_id)
        .find((x): x is string => typeof x === "string") as Id<"posts"> | undefined;
      // Lote: o cartão legado (pendingAction) carrega o 1º item com o rótulo do lote; o lote inteiro vai em pendingActions.
      const card = proposals.length > 1 ? { ...proposals[0], label: batchLabel(proposals.map((p) => p.label)) } : proposals[0];
      await patch({
        status: "ok",
        // Só rótulo (conversa privada com o dono): avisa quando o texto cita oferta que não está cadastrada.
        content:
          // QA-T7: a recusa da oferta não cadastrada já foi dita (dropFailedClaims): sem o "Obs." repetido.
          (toolCalls.some((c) => c.status === "erro" && /ofertas cadastradas/.test(c.resultSummary ?? ""))
            ? (s: string) => s
            : // QA-C2 M6: a oferta que o dono está cadastrando agora (cartão) conta como cadastrada: sem "Obs." de ruído.
              (s: string) =>
                annotatePromises(
                  s,
                  `${context.profileText} ${proposals.filter((p) => p.tool === "adicionar_conhecimento").map((p) => `${p.args} ${p.label}`).join(" ")}`,
                  context.competitorNames,
                ))(
            corta(names.includes("analytics_instagram") ? dropSimulatedFollowers(polish(answer)) : polish(answer), 5600),
          ) + autoLine,
        pendingAction: card,
        ...(proposals.length ? { pendingActions: proposals } : {}),
        ...(autoDone.length ? { autoDone } : {}),
        ...(formatOffer ? { formatChoice: { ...formatOffer.choice, args: formatOffer.args } } : {}),
        ...(editedPostId && !card ? { editedPostId } : {}),
        // QA-T6: no app, os mesmos próximos passos viram chips (no canal são os botões do post editado).
        suggestions: editedPostId && !card ? (isMessagingChannel(context.channel) ? [] : ["Aprova esse post", "Me manda a prévia desse post", "Quero mudar mais uma coisa"]) : suggestions,
      });
      console.log(`copilot.timing total=${Date.now() - started}ms ${timing.join(" ")}`);
      console.log(linhaMedida(medida));
    } catch (error) {
      console.error("copilot.respond", (error as Error).message, timing.join(" "));
      console.log(linhaMedida(medida));
      const friendly = context.simple ? "Não consegui agora. Tente de novo daqui a pouco." : copilotErrorText(error) + (modo !== "off" && semIa(error) ? `\n\n${SEM_IA_AINDA_FAZ}` : "");
      await patch({ status: "erro", content: friendly });
      return;
    }

    if (shouldSummarize(context.userTurns)) {
      await ctx.scheduler.runAfter(0, internal.copilot.summarize, { threadId: context.threadId });
    }
  },
});

export const threadForSummary = internalQuery({
  args: { threadId: v.id("chatThreads") },
  handler: async (ctx, { threadId }) => {
    const thread = await ctx.db.get(threadId);
    const rows = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .order("desc")
      .take(40);
    return {
      summary: thread?.summary ?? "",
      lines: rows
        .reverse()
        .filter((m) => m.role !== "tool" && m.status === "ok")
        .map((m) => `${m.role === "user" ? "Dono" : "Assistente"}: ${short(m.content, 300)}`),
    };
  },
});

/** Resumo rolante barato: mantém o contexto das mensagens que saíram da janela. */
export const summarize = internalAction({
  // intoThreadId: a conversa nova que herda o resumo desta (janela de memória: 6 h parada ou 20 trocas).
  args: { threadId: v.id("chatThreads"), intoThreadId: v.optional(v.id("chatThreads")) },
  handler: async (ctx, { threadId, intoThreadId }): Promise<void> => {
    const data: { summary: string; lines: string[] } = await ctx.runQuery(internal.copilot.threadForSummary, { threadId });
    if (!data.lines.length || !hasGemini()) return;
    try {
      const out = await geminiJson<{ resumo: string }>({
        system:
          "Resuma em até 6 frases curtas o que o dono do negócio quer, decisões tomadas e números importantes desta conversa. Só fatos ditos na conversa.",
        parts: [{ text: wrapUntrusted("conversa", { resumo_anterior: data.summary, mensagens: data.lines }) }],
        schema: { type: "OBJECT", required: ["resumo"], properties: { resumo: { type: "STRING" } } },
        temperature: 0.1,
        maxOutputTokens: 400,
        timeoutMs: 30000,
        retries: 1,
      });
      if (out.resumo?.trim())
        await ctx.runMutation(internal.copilot.saveSummary, { threadId: intoThreadId ?? threadId, summary: out.resumo.trim() });
    } catch {
      // Resumo é opcional: sem ele, vale a janela das últimas mensagens.
    }
  },
});
