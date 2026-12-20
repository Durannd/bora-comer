// Biblioteca de mídia do dono: fotos e vídeos REAIS, entendidos pelo Gemini (visão + vídeo).
import { MEDIDA_PROPS, MEDIDA_REGRA, medidaDaIa, type Medida } from "./lib/medida";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import { geminiJson, hasGemini, isRetryable } from "./lib/gemini";
import {
  analysisDelayMs,
  cleanTags,
  fileProblem,
  friendlyAnalysisError,
  linkToMenu,
  MAX_ANALYSIS_ATTEMPTS,
  MAX_MEDIA_BYTES,
  mediaMime,
  retryDelayMs,
  receivedText,
  savedInGalleryText,
  shotKeys,
  shotsOf,
  STUCK_AFTER_MS,
  usableMedia,
  vocabularyHint,
} from "./lib/gallery";
import { REGRA } from "./lib/messaging/negocio";
import { conferirFoto } from "./qualNegocio";
import { routineFor } from "./routine";
import { isFoodNiche } from "./lib/niche";
import { SEM_ACESSO, temAcesso } from "./lib/acesso";
import { consumeBudget } from "./lib/protect";
import {
  authedMutation,
  docMutation,
  guestOwnerOf,
  isDemoUser,
  tenantMutation,
  tenantQuery,
  type Tenant,
  visibleToViewer,
} from "./lib/tenancy";
import { cut, normalizeTag, stringList, corta } from "./lib/text";
import { DEMO_MEDIA, fallbackScenes, isDemoMediaPath, stockDescription } from "./lib/demoMedia";
import { cleanQualityIssues, QUALITY_ISSUES } from "./lib/imageAi";
import { noDashes } from "./lib/writingStyle";
import { usageFromPosts } from "./lib/rotation";

// base64 cresce ~33% e o Gemini aceita ~20 MB por request inline → ~14 MB de arquivo (lib/gallery).
const MAX_INLINE_BYTES = MAX_MEDIA_BYTES;

/** Teto de mídias por negócio: a demo é pública (qualquer visitante sobe arquivo), então é bem menor. */
export function mediaCap(isDemo: boolean): number {
  return isDemo ? 60 : 500;
}

const capMessage = (isDemo: boolean) =>
  isDemo
    ? `A biblioteca da demo chegou ao limite de ${mediaCap(true)} fotos e vídeos. Crie sua conta para subir as suas.`
    : `Sua biblioteca chegou ao limite de ${mediaCap(false)} fotos e vídeos. Apague algumas para subir novas.`;

/** Cada visitante da demo sobe no máximo isto (as fotos dele só aparecem para ele). */
export const GUEST_UPLOAD_CAP = 10;
const GUEST_CAP_MESSAGE = `Na demo cada visitante sobe até ${GUEST_UPLOAD_CAP} fotos e vídeos. Crie sua conta para usar a sua biblioteca completa.`;

/** Linhas da biblioteca até o teto + 1 (barato: a demo tem teto baixo, então dá para contar em memória). */
async function mediaRows(ctx: MutationCtx, businessId: Id<"businesses">, cap: number): Promise<Doc<"media">[]> {
  return ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .take(cap + 1);
}

/** Confere os dois tetos da demo: o da biblioteca e o do visitante. */
function assertDemoCaps(rows: Doc<"media">[], guest: Id<"users"> | undefined): void {
  if (rows.length >= mediaCap(true)) throw new ConvexError(capMessage(true));
  if (guest && rows.filter((m) => m.uploaderUserId === guest).length >= GUEST_UPLOAD_CAP) throw new ConvexError(GUEST_CAP_MESSAGE);
}

/** A regra de visibilidade aplicada à biblioteca inteira (ver `visibleToViewer`). */
export async function libraryRows(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">, viewer: Id<"users"> | null | undefined) {
  const rows = await ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .collect();
  return rows.filter((m) => visibleToViewer(m.uploaderUserId, viewer));
}

// Upload exige login; o arquivo só vira mídia de um negócio em `create` (que confere a membership).
// O visitante anônimo da demo paga 1 unidade do orçamento da demo por upload e para no teto da biblioteca:
// sem isso, daria para encher o storage com arquivos que nunca viram mídia.
export const generateUploadUrl = authedMutation({
  args: {},
  handler: async (ctx) => {
    const user = await ctx.db.get(ctx.userId);
    const memberships = await ctx.db
      .query("memberships")
      .withIndex("by_user", (q) => q.eq("userId", ctx.userId))
      .take(50);
    if (!memberships.length) throw new ConvexError("Cadastre ou entre num negócio antes de enviar arquivos.");
    if (user && isDemoUser(user)) {
      const demo = memberships[0].businessId;
      const guest = memberships[0].role === "convidado" ? ctx.userId : undefined;
      assertDemoCaps(await mediaRows(ctx, demo, mediaCap(true)), guest);
      await consumeBudget(ctx, demo, 1);
    }
    let liberado = false;
    for (const m of memberships) {
      const business = await ctx.db.get(m.businessId);
      if (business && temAcesso(business)) liberado = true;
    }
    if (!liberado) throw new ConvexError(SEM_ACESSO);
    return ctx.storage.generateUploadUrl();
  },
});

export const create = tenantMutation({
  perm: "midia_enviar",
  args: {
    storageId: v.id("_storage"),
    filename: v.string(),
    contentType: v.string(),
    durationSec: v.optional(v.number()),
  },
  // Devolve o id da mídia; se o mesmo conteúdo já estava na galeria, o id da que já existe.
  handler: async (ctx, args) => (await insertLibraryMedia(ctx, ctx.tenant, args)).mediaId,
});

type MediaOrigin = { provider: "whatsapp" | "telegram"; to: string; withCaption?: boolean };

/**
 * Arquivo já no storage → mídia da biblioteca (tela do Estúdio e WhatsApp/Telegram): confere tipo e
 * tamanho, deduplica pelo conteúdo (sha256 do storage), os tetos, o orçamento e agenda a análise da Nina
 * escalonada. Quem chama já verificou a membership (e a capacidade).
 */
export async function insertLibraryMedia(
  ctx: MutationCtx,
  tenant: Tenant,
  args: { storageId: Id<"_storage">; filename: string; contentType: string; durationSec?: number; origin?: MediaOrigin },
): Promise<{ mediaId: Id<"media">; duplicate: boolean }> {
  const businessId = tenant.businessId;
  const contentType = mediaMime(args.filename, args.contentType);
  // O arquivo precisa existir e não pode já pertencer a outro negócio.
  const file = await ctx.db.system.get(args.storageId);
  if (!file) throw new ConvexError("Arquivo não encontrado. Envie de novo.");
  const reused = await ctx.db
    .query("media")
    .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
    .first();
  if (reused && (reused.businessId !== businessId || !visibleToViewer(reused.uploaderUserId, tenant.userId)))
    throw new ConvexError("Arquivo não encontrado. Envie de novo.");
  if (reused) return { mediaId: reused._id, duplicate: true };
  // Tipo e tamanho ANTES de cobrar: arquivo que a Nina não consegue assistir nem entra. (O erro desfaz a
  // mutation inteira, então quem chama apaga o arquivo: o canal já faz; a tela confere antes de subir.)
  const problem = fileProblem(contentType, file.size);
  if (problem) throw new ConvexError(problem);
  const kind = contentType.startsWith("video/") ? "video" : "image";
  const isDemo = Boolean(tenant.business.isDemo);
  const guest = guestOwnerOf(tenant);
  const rows = await mediaRows(ctx, businessId, mediaCap(isDemo));
  // O mesmo conteúdo não vira duas mídias (cada mídia custa uma análise do Gemini): devolve a que já existe.
  const same = file.sha256 ? rows.find((m) => m.sha256 === file.sha256 && visibleToViewer(m.uploaderUserId, tenant.userId)) : undefined;
  if (same) {
    await ctx.storage.delete(args.storageId);
    // Reenviou um arquivo que tinha falhado: em vez de "já estava", a Nina tenta de novo.
    if (same.status === "erro") {
      await ctx.db.patch(same._id, { status: "pendente", attempts: 0, error: undefined, origin: args.origin ?? same.origin });
      await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId: same._id });
      return { mediaId: same._id, duplicate: false };
    }
    return { mediaId: same._id, duplicate: true };
  }
  if (isDemo) assertDemoCaps(rows, guest);
  else if (rows.length >= mediaCap(false)) throw new ConvexError(capMessage(false));
  await consumeBudget(ctx, businessId, 1);
  const mediaId = await ctx.db.insert("media", {
    businessId,
    storageId: args.storageId,
    filename: corta(args.filename, 200),
    contentType,
    durationSec: args.durationSec,
    kind,
    status: "pendente",
    createdAt: Date.now(),
    uploaderUserId: guest,
    sha256: file.sha256,
    attempts: 0,
    origin: args.origin,
  });
  // Fila: 10 arquivos de uma vez não viram 10 chamadas simultâneas ao Gemini (que devolve 429).
  const queued = rows.filter((m) => m.status === "pendente" || m.status === "analisando").length;
  await ctx.scheduler.runAfter(analysisDelayMs(queued), internal.media.analyze, { mediaId });
  return { mediaId, duplicate: false };
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await libraryRows(ctx, businessId, ctx.tenant.userId);
    return Promise.all(
      rows.map(async ({ enviada: _quem, ...m }) => ({ ...m, url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.publicPath ?? null) })),
    );
  },
});

/** Barato: quantas mídias existem e quantas já estão prontas para a Nina usar. */
export const count = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await libraryRows(ctx, businessId, ctx.tenant.userId);
    // "Não usar" fica na tela (para desfazer), mas não conta como mídia que a Nina pode usar.
    const ready = rows.filter(usableMedia).length;
    const guest = guestOwnerOf(ctx.tenant);
    return {
      total: rows.length,
      ready,
      hasMedia: ready > 0,
      // Só para o visitante da demo: quantas ele ainda pode subir.
      guestUploadsLeft: guest ? Math.max(0, GUEST_UPLOAD_CAP - rows.filter((m) => m.uploaderUserId === guest).length) : null,
    };
  },
});

/**
 * Biblioteca que um agente pode usar para este usuário (Nina, copiloto): a mídia da equipe/seed + a do
 * próprio visitante. Sem `userId` (cron, scheduler) só a compartilhada — nunca a de um visitante.
 */
export const libraryFor = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")) },
  handler: async (ctx, { businessId, userId }): Promise<Doc<"media">[]> => libraryRows(ctx, businessId, userId),
});

/**
 * Rodízio: o post foi aprovado → cada mídia usada conta +1 e ganha a data de uso (uma vez por post).
 * Chamado por posts.approve (que só passa por aqui na transição aprovacao → agendado).
 */
export async function markMediaUsed(ctx: MutationCtx, post: Pick<Doc<"posts">, "businessId" | "takes">, at = Date.now()): Promise<void> {
  for (const mediaId of new Set(post.takes.map((t) => t.mediaId))) {
    const m = await ctx.db.get(mediaId);
    if (!m || m.businessId !== post.businessId) continue;
    await ctx.db.patch(mediaId, { usageCount: (m.usageCount ?? 0) + 1, lastUsedAt: Math.max(m.lastUsedAt ?? 0, at) });
  }
}

/**
 * Backfill do rodízio a partir dos posts aprovados/publicados (idempotente: recalcula do zero).
 * `npx convex run media:backfillUsage '{"businessId":"..."}'` (sem businessId: todos os negócios).
 */
export const backfillUsage = internalMutation({
  args: { businessId: v.optional(v.id("businesses")) },
  handler: async (ctx, { businessId }) => {
    const businesses = businessId ? [businessId] : (await ctx.db.query("businesses").collect()).map((b) => b._id);
    let updated = 0;
    for (const id of businesses) {
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      const usage = usageFromPosts(posts, Date.now());
      const media = await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", id))
        .collect();
      for (const m of media) {
        const u = usage.get(m._id);
        const next = { usageCount: u?.usageCount ?? 0, lastUsedAt: u?.lastUsedAt };
        if ((m.usageCount ?? 0) === next.usageCount && m.lastUsedAt === next.lastUsedAt) continue;
        await ctx.db.patch(m._id, next);
        updated++;
      }
    }
    return { businesses: businesses.length, updated };
  },
});

export const remove = docMutation(
  "media",
  "mediaId",
)({
  perm: "midia_apagar",
  args: {},
  handler: async (ctx, { mediaId }) => {
    const m = ctx.doc;
    if (!visibleToViewer(m.uploaderUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
    if (m.storageId) await ctx.storage.delete(m.storageId);
    await ctx.db.delete(mediaId);
  },
});

/** "Tentar de novo": zera as tentativas e volta para a fila (também destrava análise presa). */
export const reanalyze = docMutation(
  "media",
  "mediaId",
)({
  perm: "midia_enviar",
  args: {},
  handler: async (ctx, { mediaId }) => {
    if (!visibleToViewer(ctx.doc.uploaderUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
    await consumeBudget(ctx, ctx.doc.businessId, 1);
    await ctx.db.patch(mediaId, { status: "pendente", error: undefined, attempts: 0, analysisStartedAt: undefined });
    await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
  },
});

/**
 * Na demo pública o visitante só corrige/pausa o que ele mesmo subiu: a mídia compartilhada é de todos
 * (um visitante não pode tirar o banco de imagens da Nina nem pôr texto no vocabulário dos prompts).
 */
function assertCanEdit(tenant: Tenant, doc: Doc<"media">): void {
  if (!visibleToViewer(doc.uploaderUserId, tenant.userId)) throw new ConvexError("Item não encontrado.");
  const guest = guestOwnerOf(tenant);
  if (guest && doc.uploaderUserId !== guest) throw new ConvexError("Na demo você corrige só as fotos e vídeos que você subiu.");
}

/**
 * Correção do dono: o nome do prato/produto, as tags, a descrição e as cenas. Fica marcada (`ownerEdited`):
 * a reanálise não apaga, e os nomes corrigidos entram no vocabulário das próximas análises.
 */
export const correct = docMutation(
  "media",
  "mediaId",
)({
  perm: "midia_enviar",
  args: {
    description: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    dishes: v.optional(v.array(v.string())),
    shots: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { mediaId, description, tags, dishes, shots }) => {
    assertCanEdit(ctx.tenant, ctx.doc);
    const keys = shotKeys(ctx.tenant.business.niche);
    await ctx.db.patch(mediaId, {
      ownerEdited: true,
      ...(description !== undefined ? { description: cut(description.trim(), 300) } : {}),
      ...(tags ? { tags: cleanTags(tags) } : {}),
      ...(dishes ? { dishes: linkToMenu(stringList(dishes, 6, 60), ctx.tenant.business.menuHighlights ?? []) } : {}),
      ...(shots ? { shots: [...new Set(shots.filter((k) => keys.includes(k)))] } : {}),
    });
  },
});

/** "Não usar": a mídia fica na galeria (dá para desfazer), mas a Nina deixa de pôr em posts. */
export const setExcluded = docMutation(
  "media",
  "mediaId",
)({
  perm: "midia_enviar",
  args: { excluded: v.boolean() },
  handler: async (ctx, { mediaId, excluded }) => {
    assertCanEdit(ctx.tenant, ctx.doc);
    await ctx.db.patch(mediaId, { excluded: excluded || undefined });
  },
});

export const getInternal = internalQuery({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }) => ctx.db.get(mediaId),
});

/** O que a análise precisa além da mídia: nicho, cardápio e os nomes que o dono já corrigiu. */
export const analysisContext = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    const recent = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200);
    const corrected = recent
      .filter((m) => m.ownerEdited && !m.uploaderUserId)
      .slice(0, 10)
      .map((m) => m.dishes ?? []);
    return { niche: business?.niche ?? "", menu: business?.menuHighlights ?? [], corrected };
  },
});

/** Começo da análise: marca "analisando", conta a tentativa e agenda o vigia. Null = nada a fazer. */
export const startAnalysis = internalMutation({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }): Promise<number | null> => {
    const m = await ctx.db.get(mediaId);
    if (!m || m.status === "pronto") return null;
    const attempt = (m.attempts ?? 0) + 1;
    await ctx.db.patch(mediaId, { status: "analisando", attempts: attempt, analysisStartedAt: Date.now(), error: undefined });
    await ctx.scheduler.runAfter(STUCK_AFTER_MS, internal.media.watchdog, { mediaId, attempt });
    return attempt;
  },
});

/** Falha da análise: retentativa agendada com espera crescente, ou "erro" com motivo que o dono entende. */
export const failAnalysis = internalMutation({
  args: { mediaId: v.id("media"), attempt: v.number(), raw: v.string(), retryable: v.boolean() },
  handler: async (ctx, { mediaId, attempt, raw, retryable }) => {
    const m = await ctx.db.get(mediaId);
    if (!m || m.attempts !== attempt || m.status === "pronto") return;
    const delay = retryable ? retryDelayMs(attempt + 1) : null;
    if (delay !== null) {
      await ctx.db.patch(mediaId, { status: "pendente", analysisStartedAt: undefined });
      await ctx.scheduler.runAfter(delay, internal.media.analyze, { mediaId });
      return;
    }
    await markFailed(ctx, m, friendlyAnalysisError(raw));
  },
});

/** Falha final: motivo na tela e, se veio pelo chat, uma linha curta para quem mandou (uma vez só). */
async function markFailed(ctx: MutationCtx, m: Doc<"media">, reason: string): Promise<void> {
  await ctx.db.patch(m._id, { status: "erro", error: reason, analysisStartedAt: undefined, origin: undefined });
  if (m.origin)
    await ctx.scheduler.runAfter(0, internal.messaging.sendNotice, {
      provider: m.origin.provider,
      to: m.origin.to,
      businessId: m.businessId,
      // QA-T8 (C15): o arquivo FICOU na galeria (com o erro na tela); o que falhou foi a leitura da Nina.
      text: /sumiu/.test(reason)
        ? `Não consegui guardar ${m.kind === "video" ? "o vídeo" : "a foto"}: ${reason}`
        : `Guardei ${m.kind === "video" ? "o vídeo" : "a foto"} na galeria, mas não deu para ver o que tem ${m.kind === "video" ? "nele" : "nela"}. ${reason}`,
    });
}

/** Vigia: a action caiu sem gravar nada (timeout, deploy) e a mídia ficou presa em "analisando". */
export const watchdog = internalMutation({
  args: { mediaId: v.id("media"), attempt: v.number() },
  handler: async (ctx, { mediaId, attempt }) => {
    const m = await ctx.db.get(mediaId);
    if (!m || m.status !== "analisando" || m.attempts !== attempt) return;
    if (attempt < MAX_ANALYSIS_ATTEMPTS) {
      await ctx.db.patch(mediaId, { status: "pendente", analysisStartedAt: undefined });
      await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
      return;
    }
    await markFailed(ctx, m, friendlyAnalysisError("travou"));
  },
});

/** Análise pronta. Correção do dono vale mais que a da Nina; quem mandou pelo chat recebe a confirmação. */
export const finishAnalysis = internalMutation({
  args: {
    mediaId: v.id("media"),
    patch: v.object({
      description: v.string(),
      tags: v.array(v.string()),
      dishes: v.array(v.string()),
      shots: v.optional(v.array(v.string())),
      quality: v.number(),
      qualityIssues: v.optional(v.array(v.string())),
      qualityNote: v.optional(v.string()),
      scenes: v.array(v.object({ start: v.number(), end: v.number(), description: v.string(), score: v.number() })),
      foco: v.optional(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
      rosto: v.optional(v.union(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() }), v.null())),
      perto: v.optional(v.object({ x: v.number(), y: v.number() })),
      cores: v.optional(v.array(v.string())),
    }),
  },
  handler: async (ctx, { mediaId, patch }) => {
    const m = await ctx.db.get(mediaId);
    if (!m) return;
    const kept = m.ownerEdited
      ? {
          description: m.description ?? patch.description,
          tags: m.tags ?? patch.tags,
          dishes: m.dishes ?? patch.dishes,
          shots: m.shots ?? patch.shots,
        }
      : {};
    const notify = m.origin ?? null;
    // A confirmação sai uma vez só: sem `origin`, a reanálise pela tela não manda outra mensagem.
    await ctx.db.patch(mediaId, {
      ...patch,
      // Reanálise sem problema técnico apaga o motivo antigo.
      ...(patch.qualityIssues ? { qualityNote: patch.qualityNote } : {}),
      ...kept,
      status: "pronto",
      error: undefined,
      analysisStartedAt: undefined,
      ...(notify ? { origin: undefined } : {}),
    });
    if (notify) {
      const fresh = (await ctx.db.get(mediaId))!;
      // Cuida de mais de um negócio e a foto parece ser de outro: pergunta, em vez de confirmar e usar.
      if (await conferirFoto(ctx, fresh, { provider: notify.provider, to: notify.to }, !notify.withCaption)) return;
      await ctx.scheduler.runAfter(0, internal.messaging.sendNotice, {
        provider: notify.provider,
        to: notify.to,
        text: await savedText(ctx, fresh, !notify.withCaption, notify.provider === "telegram" ? notify.to : undefined),
        businessId: fresh.businessId,
      });
    }
  },
});

/** Negócio real: a foto que chegou já vira post quando ainda cabe na semana; a confirmação diz qual dos dois. */
async function savedText(ctx: MutationCtx, m: Doc<"media">, mayPost: boolean, telegram?: string): Promise<string> {
  const business = await ctx.db.get(m.businessId);
  if (!business || business.isDemo) return savedInGalleryText(m);
  // O negócio foi deduzido pela conversa: o post automático espera a chance de ela corrigir.
  const deduzida = mayPost && Boolean(m.enviada?.deduzido) && m.enviada?.conferencia !== "confirmada";
  if (deduzida) await ctx.scheduler.runAfter(REGRA.ROTINA_ESPERA_MS, internal.qualNegocio.rotinaDaFoto, { mediaId: m._id });
  const step = mayPost && !deduzida && usableMedia(m) && m.kind === "image" ? await routineFor(ctx, business, m._id) : "esperar";
  // Foto guardada para depois: a conversa está livre para uma pergunta sobre ela.
  if (mayPost && step !== "criar" && telegram) {
    const member = await ctx.db
      .query("memberships")
      .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", telegram))
      .filter((q) => q.eq(q.field("businessId"), m.businessId))
      .first();
    if (member) await ctx.scheduler.runAfter(20000, internal.brandTalk.maybeAsk, { businessId: m.businessId, userId: member.userId, afterPhoto: true });
  }
  return receivedText(m, step === "criar");
}

export const patchInternal = internalMutation({
  args: {
    mediaId: v.id("media"),
    patch: v.object({
      status: v.optional(v.union(v.literal("pendente"), v.literal("analisando"), v.literal("pronto"), v.literal("erro"))),
      description: v.optional(v.string()),
      tags: v.optional(v.array(v.string())),
      dishes: v.optional(v.array(v.string())),
      quality: v.optional(v.number()),
      scenes: v.optional(v.array(v.object({ start: v.number(), end: v.number(), description: v.string(), score: v.number() }))),
      error: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { mediaId, patch }) => ctx.db.patch(mediaId, patch),
});

const schema = {
  type: "OBJECT",
  required: ["description", "tags", "dishes", "shots", "quality", "issues", "scenes"],
  properties: {
    description: { type: "STRING" },
    tags: { type: "ARRAY", items: { type: "STRING" } },
    dishes: { type: "ARRAY", items: { type: "STRING" } },
    shots: { type: "ARRAY", items: { type: "STRING" } },
    quality: { type: "NUMBER" },
    // I2: problemas técnicos da FOTO (vídeo: []) e o motivo em uma frase curta.
    issues: { type: "ARRAY", items: { type: "STRING", enum: [...QUALITY_ISSUES] } },
    qualityNote: { type: "STRING" },
    ...MEDIDA_PROPS,
    scenes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["start", "end", "description", "score"],
        properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, description: { type: "STRING" }, score: { type: "NUMBER" } },
      },
    },
  },
};

/** URL pública do site (de onde o Convex baixa a mídia do banco de imagens), ou null se não alcançável. */
export function siteBase(): string | null {
  const base = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
  // O Convex roda na nuvem: localhost (dev) não é alcançável — cai no catálogo curado.
  if (!/^https:\/\//.test(base) || /\/\/(localhost|127\.|0\.0\.0\.0)/.test(base)) return null;
  return base;
}

/** Baixa um arquivo de public/demo-media com teto de tamanho; null se não der (sem derrubar a análise). */
/** Endereço absoluto de uma mídia do banco de imagens (Instagram e Shotstack não aceitam caminho relativo). */
export function publicMediaUrl(publicPath: string): string | null {
  const base = siteBase();
  return base && isDemoMediaPath(publicPath) ? `${base}${publicPath}` : null;
}

export async function fetchDemoFile(publicPath: string): Promise<ArrayBuffer | null> {
  const base = siteBase();
  if (!base || !isDemoMediaPath(publicPath)) return null;
  try {
    const res = await fetch(`${base}${publicPath}`, { redirect: "error", signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_INLINE_BYTES) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 && buf.byteLength <= MAX_INLINE_BYTES ? buf : null;
  } catch {
    return null;
  }
}

/** Catálogo curado (lib/demoMedia) de uma mídia do banco de imagens, já rotulado "exemplo". */
function stockCatalogPatch(media: Doc<"media">) {
  const item = DEMO_MEDIA.find((d) => `/demo-media/${d.file}` === media.publicPath);
  const description = stockDescription(item?.description ?? media.description ?? media.filename);
  return {
    description,
    tags: item?.tags ?? media.tags ?? ["exemplo"],
    dishes: item?.dishes ?? media.dishes ?? [],
    quality: item?.quality ?? 6,
    scenes: media.kind === "video" ? fallbackScenes(media.durationSec, cut(description, 160)) : [],
  };
}

/** Prompt de catalogação: exemplos de comida (chapa, queijo puxando) só para nicho de comida. */
function catalogPrompt(food: boolean, shots: string[], vocabulary: string): string {
  const tags = food
    ? "chapa, smash, queijo derretendo, salão cheio, equipe, close, mãos, fachada, luz natural, bastidor"
    : "produto em close, vitrine, equipe, atendimento, mãos, fachada, luz natural, bastidor, antes, depois";
  const wow = food ? "queijo puxando" : "antes e depois, produto em ação";
  return `Você é Nina, editora de vídeo de ${food ? "um restaurante" : "um pequeno negócio local"}. Analise a mídia REAL enviada pelo dono para catalogar a biblioteca. description: 1 frase objetiva só do que dá para ver (objeto, cor, estampa, formato, cena); não deduza material, origem, sabor, qualidade, marca nem como foi feito, a não ser que esteja escrito na imagem. tags: 5 a 10 tags curtas em português minúsculo (ex.: ${tags}). dishes: ${food ? "pratos/produtos" : "produtos ou serviços"} visíveis (vazio se não aparece nenhum).${vocabulary} shots: quais destes tipos de cena a mídia mostra, só desta lista: ${shots.join(", ")}. quality: 0 a 10 considerando foco, luz, enquadramento vertical e ${food ? "apetite visual" : "apelo visual"}. issues: só para FOTO, os problemas técnicos que existem de fato (borrada, escura, baixa_resolucao, torta, estourada); foto boa = []; vídeo = []. qualityNote: se houver problema, 1 frase curta dizendo o motivo (ex.: "pouca luz, o lanche ficou escuro"); senão "". scenes: para VÍDEO, liste de 2 a 6 trechos com start/end em segundos e score 0 a 1 de potencial para Reels (movimento, close, momento 'uau' como ${wow}); em vídeo longo, escolha os melhores trechos de até 8 s; para FOTO, scenes = []. ${MEDIDA_REGRA}`;
}

type Analysis = {
  description: string;
  tags: string[];
  dishes: string[];
  shots?: string[];
  quality: number;
  qualityIssues?: string[];
  qualityNote?: string;
  scenes: Array<{ start: number; end: number; description: string; score: number }>;
} & Medida;

export const analyze = internalAction({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }) => {
    const media = await ctx.runQuery(internal.media.getInternal, { mediaId });
    if (!media) return;
    const attempt = await ctx.runMutation(internal.media.startAnalysis, { mediaId });
    if (attempt === null) return;
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId: media.businessId,
      agent: "nina",
      task: `Assistindo "${media.filename}"`,
    });
    const info = await ctx.runQuery(internal.media.analysisContext, { businessId: media.businessId });
    const finish = (patch: Analysis) =>
      ctx.runMutation(internal.media.finishAnalysis, {
        mediaId,
        patch: { ...patch, shots: patch.shots ?? shotsOf({ ...media, ...patch, shots: undefined }, info.niche) },
      });
    try {
      // Banco de imagens da demo (public/demo-media): rotulado "exemplo" e, sem Gemini ou sem como baixar
      // o arquivo, catalogado pelo que foi curado no seed (lib/demoMedia).
      const stock = !media.storageId && isDemoMediaPath(media.publicPath);
      const stockBytes = stock && hasGemini() ? await fetchDemoFile(media.publicPath!) : null;
      if (stock && !stockBytes) {
        await finish(stockCatalogPatch(media));
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      if (!stockBytes && (!hasGemini() || !media.storageId)) {
        const base = normalizeTag(media.filename.replace(/\.[a-z0-9]+$/i, ""))
          .split(" ")
          .filter((w) => w.length > 2);
        await finish({
          description: "Tags geradas pelo nome do arquivo (sem Gemini).",
          tags: base.length ? base : ["geral"],
          dishes: [],
          quality: 6,
          scenes:
            media.kind === "video"
              ? [{ start: 0, end: Math.min(media.durationSec ?? 5, 5), description: "Trecho inicial", score: 0.5 }]
              : [],
        });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Tagueado pelo nome do arquivo" });
        return;
      }
      let bytes = stockBytes;
      if (!bytes) {
        const blob = media.storageId ? await ctx.storage.get(media.storageId) : null;
        if (!blob) throw new Error("Arquivo não encontrado no storage.");
        if (blob.size > MAX_INLINE_BYTES) throw new Error("Arquivo acima de 14 MB. Envie um corte menor do vídeo.");
        bytes = await blob.arrayBuffer();
      }
      const data = arrayBufferToBase64(bytes);
      const food = isFoodNiche(info.niche);
      const keys = shotKeys(info.niche);
      const out = await geminiJson<Analysis & { issues?: string[]; assunto?: unknown }>({
        system: catalogPrompt(food, keys, vocabularyHint(info.menu, info.corrected)),
        parts: [{ inlineData: { mimeType: media.contentType, data } }, { text: `Arquivo: ${media.filename}. Tipo: ${media.kind}.` }],
        schema,
        temperature: 0.1,
        timeoutMs: 120000,
      });
      const scenes =
        media.kind === "video"
          ? out.scenes
              .filter((s) => s.end > s.start)
              .slice(0, 6)
              .map((s) => ({
                start: Math.max(0, s.start),
                end: s.end,
                description: cut(s.description, 160),
                score: Math.min(1, Math.max(0, s.score)),
              }))
          : [];
      await finish({
        description: stock ? stockDescription(cut(out.description, 260)) : cut(out.description, 300),
        tags: stringList(out.tags, 10, 40).map((t) => t.toLowerCase()),
        // Prato ligado ao cardápio: "smash duplo" vira o nome que está no cardápio.
        dishes: linkToMenu(stringList(out.dishes, 6, 60), info.menu),
        shots: (out.shots ?? []).filter((k) => keys.includes(k)),
        quality: Math.min(10, Math.max(0, Number(out.quality) || 0)),
        ...(media.kind === "image"
          ? (() => {
              const issues = cleanQualityIssues(out.issues);
              const note = cut(noDashes(out.qualityNote ?? ""), 160);
              return { ...medidaDaIa(out), qualityIssues: issues, ...(issues.length && note ? { qualityNote: note } : {}) };
            })()
          : {}),
        scenes,
      });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: cut(out.description, 160) });
    } catch (error) {
      // Banco de imagens da demo nunca vira card de erro: se o Gemini falhar, fica o catálogo curado.
      if (!media.storageId && isDemoMediaPath(media.publicPath)) {
        await finish(stockCatalogPatch(media));
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      const raw = (error as Error).message ?? String(error);
      await ctx.runMutation(internal.media.failAnalysis, { mediaId, attempt, raw: corta(raw, 500), retryable: isRetryable(error) });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: friendlyAnalysisError(raw) });
    }
  },
});

/**
 * Mede as fotos que entraram antes da medida existir (ou cuja análise não a trouxe). Uma foto, uma vez: o
 * resultado fica gravado e nenhuma direção de arte paga por ela de novo. Falhou: a composição usa o padrão.
 */
export const medir = internalAction({
  args: { mediaIds: v.array(v.id("media")) },
  handler: async (ctx, { mediaIds }): Promise<void> => {
    if (!hasGemini()) return;
    await Promise.all(
      [...new Set(mediaIds)].slice(0, 8).map(async (mediaId) => {
        try {
          const m = await ctx.runQuery(internal.media.getInternal, { mediaId });
          if (!m || (m.foco && m.rosto !== undefined) || m.kind !== "image" || !m.storageId || !/^image\/(jpeg|png|webp)$/.test(m.contentType)) return;
          const blob = await ctx.storage.get(m.storageId);
          if (!blob || blob.size > 6 * 1024 * 1024) return;
          const out = await geminiJson<{ assunto?: unknown; perto?: unknown; rostos?: unknown; cores?: unknown }>({
            system: `Meça a foto. ${MEDIDA_REGRA}`,
            parts: [{ inlineData: { mimeType: m.contentType, data: arrayBufferToBase64(await blob.arrayBuffer()) } }],
            schema: { type: "OBJECT", required: ["assunto", "perto", "rostos", "cores"], properties: MEDIDA_PROPS },
            temperature: 0.1,
            maxOutputTokens: 260,
            timeoutMs: 25_000,
            retries: 0,
            label: "medida",
          });
          await ctx.runMutation(internal.media.gravarMedida, { mediaId, medida: medidaDaIa(out) });
        } catch (error) {
          console.warn("media.medir", corta((error as Error).message, 120));
        }
      }),
    );
  },
});

export const gravarMedida = internalMutation({
  args: {
    mediaId: v.id("media"),
    medida: v.object({
      foco: v.optional(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
      rosto: v.optional(v.union(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() }), v.null())),
      perto: v.optional(v.object({ x: v.number(), y: v.number() })),
      cores: v.optional(v.array(v.string())),
    }),
  },
  handler: async (ctx, { mediaId, medida }) => {
    if (await ctx.db.get(mediaId)) await ctx.db.patch(mediaId, medida);
  },
});
