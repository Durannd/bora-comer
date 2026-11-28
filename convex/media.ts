// Biblioteca de mídia do dono: fotos e vídeos REAIS, entendidos pelo Gemini (visão + vídeo).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import { geminiJson, hasGemini } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { authedMutation, docMutation, STAFF, tenantMutation, tenantQuery } from "./lib/tenancy";
import { cut, normalizeTag, stringList } from "./lib/text";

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

async function mediaCount(ctx: MutationCtx, businessId: Id<"businesses">, cap: number): Promise<number> {
  return (
    await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .take(cap + 1)
  ).length;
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
      if ((await mediaCount(ctx, demo, mediaCap(true))) >= mediaCap(true)) throw new ConvexError(capMessage(true));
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
    if (reused && reused.businessId !== args.businessId) throw new ConvexError("Arquivo não encontrado — envie de novo.");
    // O mesmo arquivo não vira duas mídias (cada mídia custa uma análise do Gemini).
    if (reused) return reused._id;
    const isDemo = Boolean(ctx.tenant.business.isDemo);
    if ((await mediaCount(ctx, args.businessId, mediaCap(isDemo))) >= mediaCap(isDemo)) throw new ConvexError(capMessage(isDemo));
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
    });
    await ctx.scheduler.runAfter(0, internal.media.analyze, { mediaId });
    return mediaId;
  },
});

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .collect();
    return Promise.all(
      rows.map(async (m) => ({ ...m, url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.publicPath ?? null) })),
    );
  },
});

/** Barato: quantas mídias existem e quantas já estão prontas para a Nina usar. */
export const count = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const ready = rows.filter((m) => m.status === "pronto").length;
    return { total: rows.length, ready, hasMedia: ready > 0 };
  },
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

export const analyze = internalAction({
  args: { mediaId: v.id("media") },
  handler: async (ctx, { mediaId }) => {
    const media = await ctx.runQuery(internal.media.getInternal, { mediaId });
    if (!media) return;
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId: media.businessId,
      agent: "nina",
      task: `Assistindo "${media.filename}"`,
    });
    await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: { status: "analisando" } });
    try {
      if (!hasGemini() || !media.storageId) {
        const base = normalizeTag(media.filename.replace(/\.[a-z0-9]+$/i, ""))
          .split(" ")
          .filter((w) => w.length > 2);
        await ctx.runMutation(internal.media.patchInternal, {
          mediaId,
          patch: {
            status: "pronto",
            description: "Tags geradas pelo nome do arquivo (sem Gemini).",
            tags: base.length ? base : ["geral"],
            dishes: [],
            quality: 6,
            scenes:
              media.kind === "video"
                ? [{ start: 0, end: Math.min(media.durationSec ?? 5, 5), description: "Trecho inicial", score: 0.5 }]
                : [],
          },
        });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Tagueado pelo nome do arquivo" });
        return;
      }
      const blob = await ctx.storage.get(media.storageId);
      if (!blob) throw new Error("Arquivo não encontrado no storage.");
      if (blob.size > MAX_INLINE_BYTES) throw new Error("Arquivo acima de 14 MB — envie um corte menor do vídeo.");
      const data = arrayBufferToBase64(await blob.arrayBuffer());
      const out = await geminiJson<{
        description: string;
        tags: string[];
        dishes: string[];
        quality: number;
        scenes: Array<{ start: number; end: number; description: string; score: number }>;
      }>({
        system:
          "Você é Nina, editora de vídeo de um restaurante. Analise a mídia REAL enviada pelo dono para catalogar a biblioteca. description: 1 frase objetiva do que aparece. tags: 5–10 tags curtas em português minúsculo (ex.: chapa, smash, queijo derretendo, salão cheio, equipe, close, mãos, fachada, luz natural, bastidor). dishes: pratos/produtos visíveis. quality: 0–10 considerando foco, luz, enquadramento vertical e apetite visual. scenes: para VÍDEO, liste de 2 a 6 trechos com start/end em segundos e score 0–1 de potencial para Reels (movimento, close, momento 'uau' como queijo puxando); para FOTO, scenes = [].",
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
          description: cut(out.description, 300),
          tags: stringList(out.tags, 10, 40).map((t) => t.toLowerCase()),
          dishes: stringList(out.dishes, 6, 60),
          quality: Math.min(10, Math.max(0, Number(out.quality) || 0)),
          scenes,
        },
      });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: cut(out.description, 160) });
    } catch (error) {
      await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: { status: "erro", error: (error as Error).message } });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
    }
  },
});
