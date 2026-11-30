// Imagem com IA (frente I2): "Melhorar esta foto" e "Gerar arte de fundo". Política "produto sempre real"
// (convex/lib/imageAi): a melhoria parte da foto REAL e mantém o produto idêntico; a arte é só contexto
// (fundo, cartão, ambiente), sem o produto. Cada imagem vira uma NOVA mídia da biblioteca (a original fica),
// com selo e apontando para a foto de origem. Custa orçamento e tem teto por dia.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { brandKitOf } from "./lib/contracts/brand";
import { hasGemini } from "./lib/gemini";
import {
  artDescription,
  artPrompt,
  artRequestPolicy,
  costText,
  dailyImageLimit,
  enhancePolicy,
  enhancePrompt,
  IMAGE_AI_UNITS,
  imageLimitMessage,
  imageSize,
  nearestAspect,
  productTermsOf,
  type ImageAspect,
} from "./lib/imageAi";
import { bytesToB64, generateImage, withRetry } from "./lib/portraitGen";
import { consumeBudget } from "./lib/protect";
import { docAction, tenantAction, tenantQuery, visibleToViewer } from "./lib/tenancy";
import { cut } from "./lib/text";
import { fetchDemoFile, mediaCap } from "./media";

const DAY_MS = 86400000;
/** Início do dia em Brasília (UTC-3), em ms. */
const dayStartBr = (now: number) => Math.floor((now - 3 * 3600000) / DAY_MS) * DAY_MS + 3 * 3600000;

type Mode = "melhorar" | "arte";

/** Quantas imagens com IA o negócio gerou hoje (as linhas da biblioteca com derivação). */
async function generatedToday(ctx: QueryCtx, businessId: Id<"businesses">): Promise<number> {
  const rows = await ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", dayStartBr(Date.now())))
    .collect();
  return rows.filter((m) => m.derivation === "melhorada_ia" || m.derivation === "arte_ia").length;
}

async function roleOf(ctx: QueryCtx, businessId: Id<"businesses">, userId: Id<"users"> | null) {
  if (!userId) return null;
  const m = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  return m?.role ?? null;
}

/** Foto de origem: a original (melhorar uma versão melhorada parte sempre da foto real). */
async function rootMedia(ctx: QueryCtx, m: Doc<"media">): Promise<Doc<"media">> {
  if (m.derivation === "melhorada_ia" && m.sourceMediaId) {
    const src = await ctx.db.get(m.sourceMediaId);
    if (src && src.businessId === m.businessId) return src;
  }
  return m;
}

/**
 * Tudo o que a geração precisa, conferido ANTES de cobrar: dono do arquivo, post, política do produto e
 * teto do dia. Erro em linguagem de dono (ConvexError).
 */
export const prepare = internalQuery({
  args: {
    businessId: v.id("businesses"),
    userId: v.union(v.id("users"), v.null()),
    mode: v.union(v.literal("melhorar"), v.literal("arte")),
    mediaId: v.optional(v.id("media")),
    postId: v.optional(v.id("posts")),
    take: v.optional(v.number()),
    tema: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const business = await ctx.db.get(a.businessId);
    if (!business) throw new ConvexError("Negócio não encontrado.");
    const isDemo = Boolean(business.isDemo);
    const role = await roleOf(ctx, a.businessId, a.userId);
    const guest = role === "convidado" && a.userId ? a.userId : undefined;
    const limit = dailyImageLimit(isDemo);
    if ((await generatedToday(ctx, a.businessId)) >= limit) throw new ConvexError(imageLimitMessage(isDemo, limit));

    let post: Doc<"posts"> | null = null;
    if (a.postId) {
      post = await ctx.db.get(a.postId);
      if (!post || post.businessId !== a.businessId || !visibleToViewer(post.createdByUserId, a.userId))
        throw new ConvexError("Post não encontrado.");
      if (post.status !== "rascunho" && post.status !== "aprovacao" && post.status !== "agendado")
        throw new ConvexError("Esse post já saiu da fila: não dá para trocar a foto dele.");
      if (a.take !== undefined && !post.takes[a.take]) throw new ConvexError("Não achei essa cena no post.");
      // Mesma regra do editor: a imagem do visitante da demo só entra em post criado por ele.
      if (guest && post.createdByUserId !== guest) throw new ConvexError("Na demo, só dá para trocar fotos nos posts que você criou.");
    }

    const library = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", a.businessId))
      .order("desc")
      .take(300);
    const visible = library.filter((m) => visibleToViewer(m.uploaderUserId, a.userId));
    const owner = guest;
    if (visible.filter((m) => !owner || m.uploaderUserId === owner).length >= mediaCap(isDemo))
      throw new ConvexError("A biblioteca chegou ao limite. Apague algumas fotos antes de gerar outra.");
    const kit = brandKitOf(business);

    if (a.mode === "melhorar") {
      // Sem foto escolhida: a da cena do post.
      const id = a.mediaId ?? (post && a.take !== undefined ? post.takes[a.take].mediaId : undefined);
      const picked = id ? await ctx.db.get(id) : null;
      const ok = picked && picked.businessId === a.businessId && visibleToViewer(picked.uploaderUserId, a.userId) ? picked : null;
      const verdict = enhancePolicy(ok);
      if (!verdict.ok) throw new ConvexError(verdict.message);
      const src = await rootMedia(ctx, ok!);
      if (src.status !== "pronto") throw new ConvexError("A Nina ainda está olhando essa foto. Tente de novo em um minuto.");
      return {
        mode: "melhorar" as const,
        isDemo,
        owner: guest ?? null,
        source: {
          _id: src._id,
          storageId: src.storageId ?? null,
          publicPath: src.publicPath ?? null,
          contentType: src.contentType,
          filename: src.filename,
          description: src.description ?? "",
          tags: src.tags ?? [],
          dishes: src.dishes ?? [],
          shots: src.shots ?? [],
          quality: src.quality,
          issues: src.qualityIssues ?? [],
          uploaderUserId: src.uploaderUserId ?? null,
        },
        niche: business.niche,
        photoStyle: kit.photoStyle ?? null,
      };
    }

    // Arte: tema do pedido, ou o do post; dados reais da casa, do momento e do dia.
    const terms = productTermsOf([...business.menuHighlights, ...visible.flatMap((m) => m.dishes ?? [])]);
    const tema = cut((a.tema ?? "").trim(), 300) || (post ? `${post.title}. ${post.hook}` : "");
    if (a.tema) {
      const verdict = artRequestPolicy(a.tema, terms, (p) =>
        visible.some((m) => m.kind === "image" && m.derivation !== "arte_ia" && (m.dishes ?? []).some((d) => d.toLowerCase().includes(p.toLowerCase()))),
      );
      if (!verdict.ok) throw new ConvexError(verdict.message);
    }
    const trend = post?.trendId ? await ctx.db.get(post.trendId) : null;
    const day = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    const diary = await ctx.db
      .query("diaryEntries")
      .withIndex("by_business_day", (q) => q.eq("businessId", a.businessId).eq("day", day))
      .order("desc")
      .take(10);
    const weather = diary.find((d) => d.tags.clima)?.tags.clima;
    const aspect: ImageAspect = post ? (post.format === "reel" ? "9:16" : ((post.aspect as ImageAspect | undefined) ?? "4:5")) : "4:5";
    return {
      mode: "arte" as const,
      isDemo,
      owner: owner ?? null,
      aspect,
      tema,
      art: {
        businessName: business.name,
        niche: business.niche,
        city: business.city,
        neighborhood: business.neighborhood,
        brandKit: kit,
        theme: tema || undefined,
        trend: trend && trend.status === "ativa" ? trend.label : undefined,
        weather: weather || undefined,
        productTerms: terms,
      },
    };
  },
});

/** Cobra antes de chamar o gerador (o teto do dia é conferido de novo aqui, dentro da transação). */
export const charge = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new ConvexError("Negócio não encontrado.");
    const limit = dailyImageLimit(Boolean(business.isDemo));
    if ((await generatedToday(ctx, businessId)) >= limit) throw new ConvexError(imageLimitMessage(Boolean(business.isDemo), limit));
    await consumeBudget(ctx, businessId, IMAGE_AI_UNITS);
  },
});

/** A imagem nova entra na biblioteca já pronta (sem nova análise), com selo e origem. */
export const saveDerived = internalMutation({
  args: {
    businessId: v.id("businesses"),
    storageId: v.id("_storage"),
    contentType: v.string(),
    filename: v.string(),
    derivation: v.union(v.literal("melhorada_ia"), v.literal("arte_ia")),
    sourceMediaId: v.optional(v.id("media")),
    description: v.string(),
    tags: v.array(v.string()),
    dishes: v.array(v.string()),
    shots: v.array(v.string()),
    quality: v.number(),
    uploaderUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, a): Promise<Id<"media">> => {
    const file = await ctx.db.system.get(a.storageId);
    return ctx.db.insert("media", {
      businessId: a.businessId,
      storageId: a.storageId,
      filename: a.filename.slice(0, 200),
      contentType: a.contentType,
      kind: "image",
      status: "pronto",
      description: a.description,
      tags: a.tags,
      dishes: a.dishes,
      shots: a.shots,
      quality: a.quality,
      qualityIssues: [],
      createdAt: Date.now(),
      uploaderUserId: a.uploaderUserId,
      sha256: file?.sha256,
      attempts: 0,
      derivation: a.derivation,
      ...(a.sourceMediaId ? { sourceMediaId: a.sourceMediaId } : {}),
    });
  },
});

type DerivedRow = {
  businessId: Id<"businesses">;
  filename: string;
  derivation: "melhorada_ia" | "arte_ia";
  sourceMediaId?: Id<"media">;
  description: string;
  tags: string[];
  dishes: string[];
  shots: string[];
  quality: number;
  uploaderUserId?: Id<"users">;
};

export type AiImageInput = {
  businessId: Id<"businesses">;
  userId: Id<"users"> | null;
  mode: Mode;
  mediaId?: Id<"media">;
  postId?: Id<"posts">;
  take?: number;
  tema?: string;
};

export type AiImageResult = { mediaId: Id<"media">; sourceMediaId?: Id<"media">; swapped?: string };

/** Núcleo (tela e copiloto): confere, cobra, gera, salva e, se veio post + cena, troca a foto da cena. */
export async function createAiImage(ctx: ActionCtx, input: AiImageInput): Promise<AiImageResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !hasGemini()) throw new ConvexError("A imagem com IA precisa do Gemini configurado.");
  const prep = await ctx.runQuery(internal.imageAi.prepare, {
    businessId: input.businessId,
    userId: input.userId,
    mode: input.mode,
    ...(input.mediaId ? { mediaId: input.mediaId } : {}),
    ...(input.postId ? { postId: input.postId } : {}),
    ...(input.take !== undefined ? { take: input.take } : {}),
    ...(input.tema ? { tema: input.tema } : {}),
  });
  let out: { bytes: Uint8Array; mimeType: string };
  let row: DerivedRow;
  if (prep.mode === "melhorar") {
    const s = prep.source;
    // A foto original, em bytes, ANTES de cobrar: sem ela não há o que melhorar.
    let buf: ArrayBuffer | null = null;
    if (s.storageId) buf = (await (await ctx.storage.get(s.storageId))?.arrayBuffer()) ?? null;
    else if (s.publicPath) buf = await fetchDemoFile(s.publicPath);
    if (!buf)
      throw new ConvexError(
        s.publicPath ? "Essa foto de exemplo não está acessível agora. Suba uma foto sua para melhorar." : "Não achei o arquivo dessa foto. Envie de novo.",
      );
    const bytes = new Uint8Array(buf);
    await ctx.runMutation(internal.imageAi.charge, { businessId: input.businessId });
    try {
      out = await withRetry(
        () =>
          generateImage({
            apiKey,
            model: process.env.GEMINI_IMAGE_MODEL,
            refs: [{ mimeType: s.contentType, data: bytesToB64(bytes) }],
            prompt: enhancePrompt({ description: s.description, dishes: s.dishes, issues: s.issues, niche: prep.niche, brandKit: prep.photoStyle ? { photoStyle: prep.photoStyle } : null }),
            aspectRatio: nearestAspect(imageSize(bytes)),
          }),
        1,
      );
    } catch (error) {
      console.error("imageAi.melhorar", (error as Error).message);
      throw new ConvexError("Não consegui melhorar a foto agora. Tente de novo em instantes.");
    }
    row = {
      businessId: input.businessId,
      filename: `melhorada-${s.filename}`.replace(/\.[a-z0-9]+$/i, ""),
      derivation: "melhorada_ia",
      sourceMediaId: s._id,
      description: s.description,
      tags: [...new Set([...s.tags, "melhorada por ia"])].slice(0, 12),
      dishes: s.dishes,
      shots: s.shots,
      // Mesma foto com luz e nitidez melhores: a Nina passa a preferir esta à original.
      quality: Math.min(10, Math.max(7, (s.quality ?? 5) + 2)),
      // Visitante da demo: a versão melhorada é só dele (senão substituiria a foto compartilhada para todos).
      ...((prep.owner ?? s.uploaderUserId) ? { uploaderUserId: (prep.owner ?? s.uploaderUserId)! } : {}),
    };
  } else {
    await ctx.runMutation(internal.imageAi.charge, { businessId: input.businessId });
    try {
      out = await withRetry(
        () => generateImage({ apiKey, model: process.env.GEMINI_IMAGE_MODEL, refs: [], prompt: artPrompt(prep.art), aspectRatio: prep.aspect }),
        1,
      );
    } catch (error) {
      console.error("imageAi.arte", (error as Error).message);
      throw new ConvexError("Não consegui gerar a arte agora. Tente de novo em instantes.");
    }
    row = {
      businessId: input.businessId,
      filename: "arte-ia",
      derivation: "arte_ia",
      description: artDescription(prep.tema, prep.art.neighborhood, prep.art.productTerms),
      tags: ["arte ia", "fundo", "sem produto"],
      // Arte nunca conta como foto do produto (alerta de prato e tema pedido continuam valendo).
      dishes: [],
      shots: [],
      quality: 6,
      ...(prep.owner ? { uploaderUserId: prep.owner } : {}),
    };
  }
  const storageId = await ctx.storage.store(new Blob([out.bytes as Uint8Array<ArrayBuffer>], { type: out.mimeType }));
  const ext = out.mimeType.includes("png") ? "png" : out.mimeType.includes("webp") ? "webp" : "jpg";
  const mediaId: Id<"media"> = await ctx.runMutation(internal.imageAi.saveDerived, {
    ...row,
    filename: `${row.filename}.${ext}`,
    storageId,
    contentType: out.mimeType,
  });
  let swapped: string | undefined;
  if (input.postId && input.take !== undefined)
    swapped = await ctx.runMutation(internal.copilot.applyRedoScene, { postId: input.postId, onde: String(input.take + 1), mediaId });
  return { mediaId, ...(row.sourceMediaId ? { sourceMediaId: row.sourceMediaId } : {}), ...(swapped ? { swapped } : {}) };
}

const postArgs = { postId: v.optional(v.id("posts")), take: v.optional(v.number()) };

/** "Melhorar esta foto" (biblioteca e editor): nova mídia, a original fica. Com post + cena, troca nela. */
export const enhance = docAction("media", "mediaId")({
  perm: "conteudo_criar",
  args: postArgs,
  handler: async (ctx, { mediaId, postId, take }): Promise<AiImageResult> =>
    createAiImage(ctx, { businessId: ctx.doc.businessId, userId: ctx.tenant.userId, mode: "melhorar", mediaId, postId, take }),
});

/** "Gerar arte de fundo" com a identidade da casa (sem produto). Com post + cena, troca nela. */
export const generateArt = tenantAction({
  perm: "conteudo_criar",
  args: { tema: v.optional(v.string()), ...postArgs },
  handler: async (ctx, { businessId, tema, postId, take }): Promise<AiImageResult> =>
    createAiImage(ctx, { businessId, userId: ctx.tenant.userId, mode: "arte", tema: tema?.slice(0, 300), postId, take }),
});

/**
 * A Nina escolheu sozinha: a única foto do tema estava ruim, então ela pede a versão melhorada e troca na
 * cena quando fica pronta. Falha (teto do dia, orçamento, gerador fora) só no log: o post segue com a original
 * e o "por quê" já diz como melhorar na mão.
 */
export const autoEnhance = internalAction({
  args: { businessId: v.id("businesses"), userId: v.union(v.id("users"), v.null()), postId: v.id("posts"), take: v.number(), mediaId: v.id("media") },
  handler: async (ctx, a): Promise<void> => {
    try {
      await createAiImage(ctx, { businessId: a.businessId, userId: a.userId, mode: "melhorar", mediaId: a.mediaId, postId: a.postId, take: a.take });
    } catch (error) {
      console.warn("imageAi.autoEnhance", (error as Error).message);
    }
  },
});

/** Para a tela: quanto custa e quantas ainda dá para gerar hoje. */
export const quota = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const limit = dailyImageLimit(Boolean(ctx.tenant.business.isDemo));
    const used = await generatedToday(ctx, businessId);
    return { used, limit, left: Math.max(0, limit - used), units: IMAGE_AI_UNITS, cost: costText() };
  },
});
