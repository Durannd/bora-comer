// Biblioteca de mídia do dono: fotos e vídeos REAIS, entendidos pelo LLM disponível (imagem; vídeo só no Gemini).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { verticalProfile } from "./lib/vertical";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import { hasLlm, isLlmCapabilityError, llmJson } from "./lib/llm";
import { consumeBudget } from "./lib/protect";
import { authedMutation, docMutation, guestOwnerOf, STAFF, tenantMutation, tenantQuery, visibleToViewer } from "./lib/tenancy";
import { cut, normalizeTag, stringList } from "./lib/text";
import { DEMO_MEDIA, fallbackScenes, isDemoMediaPath, stockDescription } from "./lib/demoMedia";

// base64 cresce ~33% e o Gemini aceita ~20 MB por request inline → ~14 MB de arquivo.
const MAX_INLINE_BYTES = 14 * 1024 * 1024;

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
export async function libraryRows(ctx: QueryCtx, businessId: Id<"businesses">, viewer: Id<"users"> | null | undefined) {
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
    if (user?.isAnonymous) {
      const demo = memberships[0].businessId;
      const guest = memberships[0].role === "convidado" ? ctx.userId : undefined;
      assertDemoCaps(await mediaRows(ctx, demo, mediaCap(true)), guest);
      await consumeBudget(ctx, demo, 1);
    }
    return ctx.storage.generateUploadUrl();
  },
});

export const create = tenantMutation({
  args: {
    storageId: v.id("_storage"),
    filename: v.string(),
    contentType: v.string(),
    durationSec: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const kind = args.contentType.startsWith("video/") ? "video" : "image";
    if (!args.contentType.startsWith("video/") && !args.contentType.startsWith("image/"))
      throw new ConvexError("Envie apenas fotos ou vídeos.");
    // O arquivo precisa existir e não pode já pertencer a outro negócio.
    if (!(await ctx.db.system.get(args.storageId))) throw new ConvexError("Arquivo não encontrado — envie de novo.");
    const reused = await ctx.db
      .query("media")
      .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
      .first();
    if (reused && (reused.businessId !== args.businessId || !visibleToViewer(reused.uploaderUserId, ctx.tenant.userId)))
      throw new ConvexError("Arquivo não encontrado — envie de novo.");
    // O mesmo arquivo não vira duas mídias (cada mídia custa uma análise de LLM).
    if (reused) return reused._id;
    const isDemo = Boolean(ctx.tenant.business.isDemo);
    const guest = guestOwnerOf(ctx.tenant);
    const rows = await mediaRows(ctx, args.businessId, mediaCap(isDemo));
    if (isDemo) assertDemoCaps(rows, guest);
    else if (rows.length >= mediaCap(false)) throw new ConvexError(capMessage(false));
    await consumeBudget(ctx, args.businessId, 1);
    const mediaId = await ctx.db.insert("media", {
      businessId: args.businessId,
      storageId: args.storageId,
      filename: args.filename.slice(0, 200),
      contentType: args.contentType,
      durationSec: args.durationSec,
      kind,
      status: "pendente",
      createdAt: Date.now(),
      uploaderUserId: guest,
    });
    await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
    return mediaId;
  },
});

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await libraryRows(ctx, businessId, ctx.tenant.userId);
    return Promise.all(
      rows.map(async (m) => ({ ...m, url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.publicPath ?? null) })),
    );
  },
});

/** Barato: quantas mídias existem e quantas já estão prontas para a Nina usar. */
export const count = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await libraryRows(ctx, businessId, ctx.tenant.userId);
    const ready = rows.filter((m) => m.status === "pronto").length;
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

export const remove = docMutation(
  "media",
  "mediaId",
)({
  roles: STAFF,
  args: {},
  handler: async (ctx, { mediaId }) => {
    const m = ctx.doc;
    if (m.storageId) await ctx.storage.delete(m.storageId);
    await ctx.db.delete(mediaId);
  },
});

export const reanalyze = docMutation(
  "media",
  "mediaId",
)({
  args: {},
  handler: async (ctx, { mediaId }) => {
    if (!visibleToViewer(ctx.doc.uploaderUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
    await consumeBudget(ctx, ctx.doc.businessId, 1);
    await ctx.db.patch(mediaId, { status: "pendente", error: undefined });
    await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
  },
});

export const getInternal = internalQuery({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }) => ctx.db.get(mediaId),
});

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
  required: ["description", "tags", "dishes", "quality", "scenes"],
  properties: {
    description: { type: "STRING" },
    tags: { type: "ARRAY", items: { type: "STRING" } },
    dishes: { type: "ARRAY", items: { type: "STRING" } },
    quality: { type: "NUMBER" },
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
function siteBase(): string | null {
  const base = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
  // O Convex roda na nuvem: localhost (dev) não é alcançável — cai no catálogo curado.
  if (!/^https:\/\//.test(base) || /\/\/(localhost|127\.|0\.0\.0\.0)/.test(base)) return null;
  return base;
}

/** Baixa um arquivo de public/demo-media com teto de tamanho; null se não der (sem derrubar a análise). */
async function fetchDemoFile(publicPath: string): Promise<ArrayBuffer | null> {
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
    status: "pronto" as const,
    description,
    tags: item?.tags ?? media.tags ?? ["exemplo"],
    dishes: item?.dishes ?? media.dishes ?? [],
    quality: item?.quality ?? 6,
    scenes: media.kind === "video" ? fallbackScenes(media.durationSec, cut(description, 160)) : [],
  };
}

/** Catálogo determinístico pelo nome do arquivo quando nenhum LLM consegue ler a mídia. */
function filenameCatalogPatch(media: Doc<"media">, reason: string) {
  const base = normalizeTag(media.filename.replace(/\.[a-z0-9]+$/i, ""))
    .split(" ")
    .filter((w) => w.length > 2);
  return {
    status: "pronto" as const,
    description: `Tags geradas pelo nome do arquivo (${reason}).`,
    tags: base.length ? base : ["geral"],
    dishes: [],
    quality: 6,
    scenes: media.kind === "video" ? [{ start: 0, end: Math.min(media.durationSec ?? 5, 5), description: "Trecho inicial", score: 0.5 }] : [],
  };
}

export const analyze = internalAction({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }) => {
    const media = await ctx.runQuery(internal.media.getInternal, { mediaId });
    if (!media) return;
    const business = await ctx.runQuery(internal.businesses.get, { businessId: media.businessId });
    const vertical = verticalProfile(business);
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId: media.businessId,
      agent: "nina",
      task: `Assistindo "${media.filename}"`,
    });
    await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: { status: "analisando" } });
    try {
      // Banco de imagens da demo (public/demo-media): rotulado "exemplo" e, sem LLM ou sem como baixar
      // o arquivo, catalogado pelo que foi curado no seed (lib/demoMedia).
      const stock = !media.storageId && isDemoMediaPath(media.publicPath);
      const stockBytes = stock && hasLlm() ? await fetchDemoFile(media.publicPath!) : null;
      if (stock && !stockBytes) {
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: stockCatalogPatch(media) });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      if (!stockBytes && (!hasLlm() || !media.storageId)) {
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: filenameCatalogPatch(media, "sem LLM") });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Tagueado pelo nome do arquivo" });
        return;
      }
      let bytes = stockBytes;
      if (!bytes) {
        const blob = media.storageId ? await ctx.storage.get(media.storageId) : null;
        if (!blob) throw new Error("Arquivo não encontrado no storage.");
        if (blob.size > MAX_INLINE_BYTES) throw new Error("Arquivo acima de 14 MB — envie um corte menor do vídeo.");
        bytes = await blob.arrayBuffer();
      }
      const data = arrayBufferToBase64(bytes);
      const out = await llmJson<{
        description: string;
        tags: string[];
        dishes: string[];
        quality: number;
        scenes: Array<{ start: number; end: number; description: string; score: number }>;
      }>({
        system: `Você é Nina, editora de vídeo de um ${vertical.businessNoun}. Analise a mídia REAL enviada pelo dono para catalogar a biblioteca. description: 1 frase objetiva do que aparece. tags: 5–10 tags curtas em português minúsculo (ex.: ${vertical.mediaTagExamples}). dishes: ${vertical.itemPlural} visíveis (mantenha o nome do campo dishes por compatibilidade). quality: 0–10 considerando foco, luz, enquadramento vertical e clareza do que está sendo vendido. scenes: para VÍDEO, liste de 2 a 6 trechos com start/end em segundos e score 0–1 de potencial para Reels (movimento, close, momento de transformação ou demonstração); para FOTO, scenes = []. ${vertical.forbiddenFoodNote}`,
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
      await ctx.runMutation(internal.media.patchInternal, {
        mediaId,
        patch: {
          status: "pronto",
          description: stock ? stockDescription(cut(out.description, 260)) : cut(out.description, 300),
          tags: stringList(out.tags, 10, 40).map((t) => t.toLowerCase()),
          dishes: stringList(out.dishes, 6, 60),
          quality: Math.min(10, Math.max(0, Number(out.quality) || 0)),
          scenes,
        },
      });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: cut(out.description, 160) });
    } catch (error) {
      // Banco de imagens da demo nunca vira card de erro: se o LLM falhar, fica o catálogo curado.
      if (!media.storageId && isDemoMediaPath(media.publicPath)) {
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: stockCatalogPatch(media) });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      // Capability explícita (ex.: vídeo com Anthropic sem Gemini de apoio) cai no catálogo determinístico,
      // como já acontece quando não há LLM configurado — a biblioteca não fica presa em erro permanente.
      if (isLlmCapabilityError(error)) {
        const reason = media.kind === "video" ? "o LLM configurado não lê vídeo" : "tipo de mídia não suportado pelo LLM configurado";
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: filenameCatalogPatch(media, reason) });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Tagueado pelo nome do arquivo" });
        return;
      }
      await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: { status: "erro", error: (error as Error).message } });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
    }
  },
});
