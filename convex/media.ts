// Biblioteca de mídia do dono: fotos e vídeos REAIS, entendidos pelo Gemini (visão + vídeo).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import { geminiJson, hasGemini } from "./lib/gemini";
import { isFoodNiche } from "./lib/niche";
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
import { cut, normalizeTag, stringList } from "./lib/text";
import { DEMO_MEDIA, fallbackScenes, isDemoMediaPath, stockDescription } from "./lib/demoMedia";
import { usageFromPosts } from "./lib/rotation";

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
    if (user && isDemoUser(user)) {
      const demo = memberships[0].businessId;
      const guest = memberships[0].role === "convidado" ? ctx.userId : undefined;
      assertDemoCaps(await mediaRows(ctx, demo, mediaCap(true)), guest);
      await consumeBudget(ctx, demo, 1);
    }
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
  handler: async (ctx, args) => insertLibraryMedia(ctx, ctx.tenant, args),
});

/**
 * Arquivo já no storage → mídia da biblioteca (tela do Estúdio e WhatsApp): confere o arquivo, os tetos,
 * o orçamento e agenda a análise da Nina. Quem chama já verificou a membership (e a capacidade).
 */
export async function insertLibraryMedia(
  ctx: MutationCtx,
  tenant: Tenant,
  args: { storageId: Id<"_storage">; filename: string; contentType: string; durationSec?: number },
): Promise<Id<"media">> {
  const businessId = tenant.businessId;
  const kind = args.contentType.startsWith("video/") ? "video" : "image";
  if (!args.contentType.startsWith("video/") && !args.contentType.startsWith("image/"))
    throw new ConvexError("Envie apenas fotos ou vídeos.");
  // O arquivo precisa existir e não pode já pertencer a outro negócio.
  if (!(await ctx.db.system.get(args.storageId))) throw new ConvexError("Arquivo não encontrado. Envie de novo.");
  const reused = await ctx.db
    .query("media")
    .withIndex("by_storage", (q) => q.eq("storageId", args.storageId))
    .first();
  if (reused && (reused.businessId !== businessId || !visibleToViewer(reused.uploaderUserId, tenant.userId)))
    throw new ConvexError("Arquivo não encontrado. Envie de novo.");
  // O mesmo arquivo não vira duas mídias (cada mídia custa uma análise do Gemini).
  if (reused) return reused._id;
  const isDemo = Boolean(tenant.business.isDemo);
  const guest = guestOwnerOf(tenant);
  const rows = await mediaRows(ctx, businessId, mediaCap(isDemo));
  if (isDemo) assertDemoCaps(rows, guest);
  else if (rows.length >= mediaCap(false)) throw new ConvexError(capMessage(false));
  await consumeBudget(ctx, businessId, 1);
  const mediaId = await ctx.db.insert("media", {
    businessId,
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
}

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
    if (m.storageId) await ctx.storage.delete(m.storageId);
    await ctx.db.delete(mediaId);
  },
});

export const reanalyze = docMutation(
  "media",
  "mediaId",
)({
  perm: "midia_enviar",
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

/** Prompt de catalogação: exemplos de comida (chapa, queijo puxando) só para nicho de comida. */
function catalogPrompt(food: boolean): string {
  const tags = food
    ? "chapa, smash, queijo derretendo, salão cheio, equipe, close, mãos, fachada, luz natural, bastidor"
    : "produto em close, vitrine, equipe, atendimento, mãos, fachada, luz natural, bastidor, antes, depois";
  const wow = food ? "queijo puxando" : "antes e depois, produto em ação";
  return `Você é Nina, editora de vídeo de ${food ? "um restaurante" : "um pequeno negócio local"}. Analise a mídia REAL enviada pelo dono para catalogar a biblioteca. description: 1 frase objetiva do que aparece. tags: 5 a 10 tags curtas em português minúsculo (ex.: ${tags}). dishes: ${food ? "pratos/produtos" : "produtos ou serviços"} visíveis. quality: 0 a 10 considerando foco, luz, enquadramento vertical e ${food ? "apetite visual" : "apelo visual"}. scenes: para VÍDEO, liste de 2 a 6 trechos com start/end em segundos e score 0 a 1 de potencial para Reels (movimento, close, momento 'uau' como ${wow}); para FOTO, scenes = [].`;
}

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
      // Banco de imagens da demo (public/demo-media): rotulado "exemplo" e, sem Gemini ou sem como baixar
      // o arquivo, catalogado pelo que foi curado no seed (lib/demoMedia).
      const stock = !media.storageId && isDemoMediaPath(media.publicPath);
      const stockBytes = stock && hasGemini() ? await fetchDemoFile(media.publicPath!) : null;
      if (stock && !stockBytes) {
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: stockCatalogPatch(media) });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      if (!stockBytes && (!hasGemini() || !media.storageId)) {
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
      let bytes = stockBytes;
      if (!bytes) {
        const blob = media.storageId ? await ctx.storage.get(media.storageId) : null;
        if (!blob) throw new Error("Arquivo não encontrado no storage.");
        if (blob.size > MAX_INLINE_BYTES) throw new Error("Arquivo acima de 14 MB. Envie um corte menor do vídeo.");
        bytes = await blob.arrayBuffer();
      }
      const data = arrayBufferToBase64(bytes);
      const business = await ctx.runQuery(internal.businesses.get, { businessId: media.businessId }).catch(() => null);
      const food = isFoodNiche(business?.niche);
      const out = await geminiJson<{
        description: string;
        tags: string[];
        dishes: string[];
        quality: number;
        scenes: Array<{ start: number; end: number; description: string; score: number }>;
      }>({
        system: catalogPrompt(food),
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
      // Banco de imagens da demo nunca vira card de erro: se o Gemini falhar, fica o catálogo curado.
      if (!media.storageId && isDemoMediaPath(media.publicPath)) {
        await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: stockCatalogPatch(media) });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Banco de imagens: catálogo da demo" });
        return;
      }
      await ctx.runMutation(internal.media.patchInternal, { mediaId, patch: { status: "erro", error: (error as Error).message } });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
    }
  },
});
