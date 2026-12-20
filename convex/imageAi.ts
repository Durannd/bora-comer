// Imagem com IA (frente I2): "Melhorar esta foto", "Trocar o fundo" e "Gerar arte de fundo". Política "produto
// sempre real" (convex/lib/imageAi), revista no QA-C2 (G1): "Melhorar" ajusta luz, cor e nitidez nos pixels
// da foto real (sem IA generativa, mesmo enquadramento, de graça); trocar o fundo usa IA só quando o dono pede
// e o resultado é conferido contra a original (descartado se o produto mudou); a arte é só contexto, sem o
// produto. Cada imagem vira uma NOVA mídia da biblioteca (a original fica), com selo honesto e apontando para
// a foto de origem. Fundo e arte custam orçamento e têm teto por dia.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { brandKitOf } from "./lib/contracts/brand";
import { geminiJson, geminiKey, hasGemini } from "./lib/gemini";
import {
  artDescription,
  artPrompt,
  artRequestPolicy,
  backgroundPrompt,
  costText,
  countsAsAiImage,
  dailyImageLimit,
  enhancePolicy,
  FIDELITY_SCHEMA,
  FIDELITY_SYSTEM,
  fidelityRejectMessage,
  FIDELITY_CHECK_FAILED,
  fidelityVerdict,
  IMAGE_AI_UNITS,
  sceneOfMedia,
  STOCK_TAG,
  imageLimitMessage,
  imageSize,
  nearestAspect,
  productTermsOf,
  type ImageAspect,
} from "./lib/imageAi";
import { bytesToB64, generateImage, withRetry } from "./lib/portraitGen";
import { aiImagesToday, consumeBudget, countAiImage, refundBudget } from "./lib/protect";
import { docAction, tenantAction, tenantQuery, visibleToViewer } from "./lib/tenancy";
import { cut, corta } from "./lib/text";
import { fetchDemoFile, mediaCap } from "./media";

const DAY_MS = 86400000;
/** Início do dia em Brasília (UTC-3), em ms. */
const dayStartBr = (now: number) => Math.floor((now - 3 * 3600000) / DAY_MS) * DAY_MS + 3 * 3600000;

type Mode = "melhorar" | "arte";

/** A tela reconhece "não está disponível" (lib/errors) e para de oferecer a função por um tempo. */
const FORA_DO_AR = "Fazer imagem nova não está disponível no momento. Suas fotos continuam iguais e o resto funciona normalmente.";
/** Chave recusada, cobrança ou cota do gerador: tentar de novo não resolve. */
/**
 * Trocar fundo e gerar arte estão ligados? IMAGEM_GERADA=off desliga de vez (ex.: faturamento do Google
 * parado); as telas escondem as opções em vez de deixar a pessoa tentar e falhar. Luz e cor não dependem disso.
 */
export const imagemGeradaNoAr = (): boolean => process.env.IMAGEM_GERADA !== "off" && hasGemini();

const foraDoAr = (error: unknown) => /não foi aceita|HTTP (402|404|429)/i.test((error as Error).message);

/**
 * Quantas imagens com IA o negócio gerou hoje (fundo trocado e arte; o ajuste de luz e cor não conta). O maior
 * entre o contador do dia (apagar a imagem não devolve a vaga, QA-S S-07) e as mídias de hoje (dias antigos).
 */
export async function generatedToday(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">): Promise<number> {
  const rows = await ctx.db
    .query("media")
    .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", dayStartBr(Date.now())))
    .collect();
  return Math.max(await aiImagesToday(ctx, businessId), rows.filter(countsAsAiImage).length);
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
    /** Melhorar com troca de fundo por IA (pedido explícito do dono). Sem isso: ajuste de luz e cor, sem IA. */
    fundo: v.optional(v.boolean()),
  },
  handler: async (ctx, a) => {
    const business = await ctx.db.get(a.businessId);
    if (!business) throw new ConvexError("Negócio não encontrado.");
    const isDemo = Boolean(business.isDemo);
    const role = await roleOf(ctx, a.businessId, a.userId);
    const guest = role === "convidado" && a.userId ? a.userId : undefined;
    const limit = dailyImageLimit(isDemo);
    const generative = a.mode === "arte" || Boolean(a.fundo);
    if (generative && (await generatedToday(ctx, a.businessId)) >= limit) throw new ConvexError(imageLimitMessage(isDemo, limit));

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
      // QA-S S-06: a versão com luz e cor ajustadas da mesma foto já existe? Reusa (não gera outra cópia).
      const existing = a.fundo
        ? undefined
        : visible.find((m) => m.derivation === "melhorada_ia" && m.enhancement === "luz_cor" && m.sourceMediaId === src._id && (!guest || m.uploaderUserId === guest));
      return {
        mode: "melhorar" as const,
        isDemo,
        owner: guest ?? null,
        existingId: existing?._id ?? null,
        sceneMediaId: id ?? null,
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
          stock: Boolean(src.publicPath),
        },
        niche: business.niche,
        photoStyle: kit.photoStyle ?? null,
      };
    }

    // Arte: tema do pedido, ou o do post; dados reais da casa, do momento e do dia.
    // QA2-C N6: cardápio confirmado e o ainda "a confirmar" do perfil também travam (ex.: "onion rings").
    const terms = productTermsOf([...business.menuHighlights, ...(business.profilePending?.menu ?? []), ...visible.flatMap((m) => m.dishes ?? [])]);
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
      sceneMediaId: post && a.take !== undefined ? (post.takes[a.take]?.mediaId ?? null) : null,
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
    await countAiImage(ctx, businessId);
  },
});

/**
 * QA-S S-02: em que cena a foto pedida está AGORA (o dono pode ter reordenado enquanto gerava). A posição do
 * pedido vale se ainda tem a mesma foto; senão, a primeira cena com ela; nenhuma: null (não troca).
 */
export const sceneFor = internalQuery({
  args: { postId: v.id("posts"), take: v.number(), fromMediaId: v.string() },
  handler: async (ctx, { postId, take, fromMediaId }): Promise<string | null> => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const i = sceneOfMedia(post, take, fromMediaId);
    return i === null ? null : String(i + 1);
  },
});

/** Devolve o orçamento quando o gerador falhou (nada foi entregue). */
export const refund = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => refundBudget(ctx, businessId, IMAGE_AI_UNITS, true),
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
    qualityIssues: v.optional(v.array(v.string())),
    enhancement: v.optional(v.union(v.literal("luz_cor"), v.literal("fundo_ia"))),
    uploaderUserId: v.optional(v.id("users")),
  },
  handler: async (ctx, a): Promise<Id<"media">> => {
    // QA-S S-05: dois cliques no mesmo instante: o ajuste de luz e cor da mesma foto vira uma mídia só.
    if (a.enhancement === "luz_cor" && a.sourceMediaId) {
      const recent = await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", a.businessId).gte("createdAt", Date.now() - 120000))
        .collect();
      const twin = recent.find((m) => m.enhancement === "luz_cor" && m.sourceMediaId === a.sourceMediaId && m.uploaderUserId === a.uploaderUserId);
      if (twin) {
        await ctx.storage.delete(a.storageId);
        return twin._id;
      }
    }
    const file = await ctx.db.system.get(a.storageId);
    return ctx.db.insert("media", {
      businessId: a.businessId,
      storageId: a.storageId,
      filename: corta(a.filename, 200),
      contentType: a.contentType,
      kind: "image",
      status: "pronto",
      description: a.description,
      tags: a.tags,
      dishes: a.dishes,
      shots: a.shots,
      quality: a.quality,
      qualityIssues: a.qualityIssues ?? [],
      createdAt: Date.now(),
      uploaderUserId: a.uploaderUserId,
      sha256: file?.sha256,
      attempts: 0,
      derivation: a.derivation,
      ...(a.sourceMediaId ? { sourceMediaId: a.sourceMediaId } : {}),
      ...(a.enhancement ? { enhancement: a.enhancement } : {}),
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
  qualityIssues?: string[];
  enhancement?: "luz_cor" | "fundo_ia";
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
  /** Só com mode "melhorar": troca o fundo por IA (o que o dono pediu, ex.: "mesa de madeira"). */
  fundo?: string;
  /** Versão já pronta dessa foto que a pessoa escolheu: só põe no post, sem gerar de novo. */
  versao?: Id<"media">;
};

export type AiImageResult = { mediaId: Id<"media">; sourceMediaId?: Id<"media">; swapped?: string };

/** Arquivo da foto real, em bytes (storage ou arquivo de exemplo da demo). */
async function sourceBytes(ctx: ActionCtx, s: { storageId: Id<"_storage"> | null; publicPath: string | null }): Promise<Uint8Array> {
  let buf: ArrayBuffer | null = null;
  if (s.storageId) buf = (await (await ctx.storage.get(s.storageId))?.arrayBuffer()) ?? null;
  else if (s.publicPath) buf = await fetchDemoFile(s.publicPath);
  if (!buf)
    throw new ConvexError(
      s.publicPath ? "Essa foto de exemplo não está acessível agora. Suba uma foto sua para melhorar." : "Não achei o arquivo dessa foto. Envie de novo.",
    );
  return new Uint8Array(buf);
}

/** Problemas que o ajuste de luz e cor não resolve (a versão nova continua com eles). */
const UNFIXABLE = ["borrada", "baixa_resolucao"];

const storeBytes = (ctx: ActionCtx, bytes: Uint8Array, type: string) => ctx.storage.store(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));

/** Núcleo (tela, copiloto e Nina): confere, (cobra), gera, salva e, se veio post + cena, troca a foto da cena. */
export async function createAiImage(ctx: ActionCtx, input: AiImageInput): Promise<AiImageResult> {
  const apiKey = geminiKey() ?? "";
  const fundo = input.mode === "melhorar" ? corta((input.fundo ?? "").trim(), 200) : "";
  const generative = input.mode === "arte" || Boolean(fundo);
  if (generative && (!apiKey || !imagemGeradaNoAr())) throw new ConvexError(FORA_DO_AR);
  const prep = await ctx.runQuery(internal.imageAi.prepare, {
    businessId: input.businessId,
    userId: input.userId,
    mode: input.mode,
    ...(input.mediaId ? { mediaId: input.mediaId } : {}),
    ...(input.postId ? { postId: input.postId } : {}),
    ...(input.take !== undefined ? { take: input.take } : {}),
    ...(input.tema ? { tema: input.tema } : {}),
    ...(fundo ? { fundo: true } : {}),
  });
  let stored: { storageId: Id<"_storage">; contentType: string };
  let row: DerivedRow;
  if (prep.mode === "melhorar") {
    const s = prep.source;
    // Visitante da demo: a versão melhorada é só dele (senão substituiria a foto compartilhada para todos).
    const uploaderId = prep.owner ?? s.uploaderUserId;
    const uploader = uploaderId ? { uploaderUserId: uploaderId } : {};
    if (input.versao) {
      const pronta = await ctx.runQuery(internal.media.getInternal, { mediaId: input.versao });
      if (!pronta || pronta.businessId !== input.businessId || pronta.sourceMediaId !== s._id || !visibleToViewer(pronta.uploaderUserId, input.userId))
        throw new ConvexError("Item não encontrado.");
      return finish(pronta._id, s._id);
    }
    if (!fundo && prep.existingId) {
      // QA-S S-06: a versão ajustada dessa foto já existe: usa ela (sem gerar outra cópia).
      return finish(prep.existingId, s._id);
    }
    if (!fundo) {
      // G1: ajuste determinístico nos pixels (sem IA generativa): mesma foto, mesmo enquadramento, de graça.
      let srcId = s.storageId;
      let temp: Id<"_storage"> | null = null;
      if (!srcId) {
        temp = srcId = await storeBytes(ctx, await sourceBytes(ctx, s), s.contentType);
      }
      try {
        stored = await ctx.runAction(internal.photoFixNode.enhance, { storageId: srcId, issues: s.issues });
      } catch (error) {
        console.error("imageAi.luz_cor", (error as Error).message);
        throw error instanceof ConvexError ? error : new ConvexError("Não consegui ajustar a foto agora. Tente de novo em instantes.");
      } finally {
        if (temp) await ctx.storage.delete(temp);
      }
      const stuck = s.issues.filter((i) => UNFIXABLE.includes(i));
      row = {
        businessId: input.businessId,
        filename: `ajustada-${s.filename}`.replace(/\.[a-z0-9]+$/i, ""),
        derivation: "melhorada_ia",
        enhancement: "luz_cor",
        sourceMediaId: s._id,
        description: s.description,
        tags: [...new Set([...s.tags, "luz e cor ajustadas", ...(s.stock ? [STOCK_TAG] : [])])].slice(0, 12),
        dishes: s.dishes,
        shots: s.shots,
        // Luz e cor melhores; borrada ou com pouca resolução continua assim (não sobe a nota à toa).
        quality: stuck.length ? (s.quality ?? 5) : Math.min(10, Math.max(7, (s.quality ?? 5) + 1)),
        qualityIssues: stuck,
        ...uploader,
      };
    } else {
      // Troca de fundo por IA (pedido explícito): gera, confere contra a original e descarta se o produto mudou.
      const bytes = await sourceBytes(ctx, s);
      await ctx.runMutation(internal.imageAi.charge, { businessId: input.businessId });
      let out: { bytes: Uint8Array; mimeType: string };
      try {
        out = await withRetry(
          () =>
            generateImage({
              apiKey,
              model: process.env.GEMINI_IMAGE_MODEL,
              refs: [{ mimeType: s.contentType, data: bytesToB64(bytes) }],
              prompt: backgroundPrompt({ fundo, description: s.description, dishes: s.dishes, niche: prep.niche }),
              aspectRatio: nearestAspect(imageSize(bytes)),
            }),
          1,
        );
      } catch (error) {
        console.error("imageAi.fundo", (error as Error).message);
        // M1: o gerador falhou, nada foi entregue: o orçamento volta.
        await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
        throw new ConvexError(foraDoAr(error) ? FORA_DO_AR : "Não consegui trocar o fundo agora (não cobrei nada). Tente de novo em instantes.");
      }
      // Conferência (Gemini visão) contra a original; resposta fora do formato reprova. QA2-C N5: erro técnico
      // da conferência (quota, timeout) não é "a IA mexeu no produto": descarta, devolve o orçamento e diz isso.
      let verdict: { ok: boolean; motivo: string } | null = null;
      // QA N-04: descarte por culpa do gerador devolve unidades e a vaga do dia (limiar calibrado com imagens reais).
      try {
        verdict = fidelityVerdict(
          await geminiJson<unknown>({
            system: FIDELITY_SYSTEM,
            parts: [
              { text: "FOTO 1 (original):" },
              { inlineData: { mimeType: s.contentType, data: bytesToB64(bytes) } },
              { text: "FOTO 2 (editada):" },
              { inlineData: { mimeType: out.mimeType, data: bytesToB64(out.bytes) } },
            ],
            schema: FIDELITY_SCHEMA,
            temperature: 0,
            timeoutMs: 60000,
          }),
        );
      } catch (error) {
        console.error("imageAi.fundo.conferir", (error as Error).message);
      }
      if (!verdict) {
        await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
        throw new ConvexError(FIDELITY_CHECK_FAILED);
      }
      if (!verdict.ok) {
        await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
        throw new ConvexError(fidelityRejectMessage(verdict.motivo));
      }
      // Segunda conferência, sem IA: as bordas da gerada batem com as da original no mesmo lugar? (o juiz de
      // visão deixou passar uma foto recomposta no teste real.)
      const genId = await storeBytes(ctx, out.bytes, out.mimeType);
      const origId = s.storageId ?? (await storeBytes(ctx, bytes, s.contentType));
      const framing = await ctx.runAction(internal.photoFixNode.checkFraming, { originalId: origId, generatedId: genId }).catch((error) => {
        console.error("imageAi.fundo.enquadramento", (error as Error).message);
        return null;
      });
      if (!s.storageId) await ctx.storage.delete(origId);
      if (!framing) {
        await ctx.storage.delete(genId);
        await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
        throw new ConvexError(FIDELITY_CHECK_FAILED);
      }
      if (!framing.ok) {
        await ctx.storage.delete(genId);
        await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
        throw new ConvexError(fidelityRejectMessage("o enquadramento ou o tamanho do produto mudou"));
      }
      stored = { storageId: genId, contentType: out.mimeType };
      row = {
        businessId: input.businessId,
        filename: `fundo-ia-${s.filename}`.replace(/\.[a-z0-9]+$/i, ""),
        derivation: "melhorada_ia",
        enhancement: "fundo_ia",
        sourceMediaId: s._id,
        description: s.description,
        tags: [...new Set([...s.tags, "fundo trocado por ia", ...(s.stock ? [STOCK_TAG] : [])])].slice(0, 12),
        dishes: s.dishes,
        shots: s.shots,
        quality: Math.min(10, Math.max(7, (s.quality ?? 5) + 1)),
        ...uploader,
      };
    }
  } else {
    await ctx.runMutation(internal.imageAi.charge, { businessId: input.businessId });
    let out: { bytes: Uint8Array; mimeType: string };
    try {
      out = await withRetry(
        () => generateImage({ apiKey, model: process.env.GEMINI_IMAGE_MODEL, refs: [], prompt: artPrompt(prep.art), aspectRatio: prep.aspect }),
        1,
      );
    } catch (error) {
      console.error("imageAi.arte", (error as Error).message);
      // M1: o gerador falhou, nada foi entregue: o orçamento volta.
      await ctx.runMutation(internal.imageAi.refund, { businessId: input.businessId });
      throw new ConvexError(foraDoAr(error) ? FORA_DO_AR : "Não consegui gerar a arte agora (não cobrei nada). Tente de novo em instantes.");
    }
    stored = { storageId: await storeBytes(ctx, out.bytes, out.mimeType), contentType: out.mimeType };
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
  const ext = stored.contentType.includes("png") ? "png" : stored.contentType.includes("webp") ? "webp" : "jpg";
  const mediaId: Id<"media"> = await ctx.runMutation(internal.imageAi.saveDerived, {
    ...row,
    filename: `${row.filename}.${ext}`,
    storageId: stored.storageId,
    contentType: stored.contentType,
  });
  return finish(mediaId, row.sourceMediaId);

  /** Troca na cena onde a foto pedida está AGORA (não pela posição do clique); sumiu: não troca. */
  async function finish(mediaId: Id<"media">, sourceMediaId?: Id<"media">): Promise<AiImageResult> {
    let swapped: string | undefined;
    if (input.postId && input.take !== undefined) {
      const from = input.mediaId ?? prep.sceneMediaId;
      const onde = from ? await ctx.runQuery(internal.imageAi.sceneFor, { postId: input.postId, take: input.take, fromMediaId: from }) : String(input.take + 1);
      if (onde) swapped = await ctx.runMutation(internal.copilot.applyRedoScene, { postId: input.postId, onde, mediaId });
    }
    return { mediaId, ...(sourceMediaId ? { sourceMediaId } : {}), ...(swapped ? { swapped } : {}) };
  }
}

const postArgs = { postId: v.optional(v.id("posts")), take: v.optional(v.number()) };

/**
 * "Melhorar esta foto" (biblioteca e editor): luz, cor e nitidez nos pixels (sem IA). Com `fundo`, troca o
 * fundo por IA (conferido contra a original). Nova mídia, a original fica. Com post + cena, troca nela.
 */
export const enhance = docAction("media", "mediaId")({
  perm: "conteudo_criar",
  args: { ...postArgs, fundo: v.optional(v.string()), versao: v.optional(v.id("media")) },
  handler: async (ctx, { mediaId, postId, take, fundo, versao }): Promise<AiImageResult> =>
    createAiImage(ctx, { businessId: ctx.doc.businessId, userId: ctx.tenant.userId, mode: "melhorar", mediaId, postId, take, fundo: fundo?.slice(0, 200), versao }),
});

/** "Gerar arte de fundo" com a identidade da casa (sem produto). Com post + cena, troca nela. */
export const generateArt = tenantAction({
  perm: "conteudo_criar",
  args: { tema: v.optional(v.string()), ...postArgs },
  handler: async (ctx, { businessId, tema, postId, take }): Promise<AiImageResult> =>
    createAiImage(ctx, { businessId, userId: ctx.tenant.userId, mode: "arte", tema: tema?.slice(0, 300), postId, take }),
});

/**
 * Legado (jobs agendados antes do QA-C2): a Nina agora ajusta a foto ANTES de gravar o post (nina.ts) e o
 * "por quê" diz o que foi feito. Aqui só o ajuste de luz e cor, sem custo; falha fica no log.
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
    return { used, limit, left: Math.max(0, limit - used), units: IMAGE_AI_UNITS, cost: costText(), noAr: imagemGeradaNoAr() };
  },
});
