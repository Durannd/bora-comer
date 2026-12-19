// Prévia do Reel pelo WhatsApp: o agente manda um link com token aleatório (48 h). A página /previa/<token>
// toca a MESMA composição do Estúdio no celular de quem recebeu e deixa gerar o MP4 ali; o vídeo volta
// para o chat. Sem login: o token É a permissão, restrita a ver UM post e enviar o vídeo dele.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { applyVideoRender, VIDEO_LOCKED, videoOpen } from "./posts";
import { temAcesso } from "./lib/acesso";
import { consumeBudget } from "./lib/protect";
import { membershipOf, visibleToViewer } from "./lib/tenancy";

const TTL_MS = 48 * 3600 * 1000;
/** Cada link aceita poucos envios de vídeo (gerar de novo algumas vezes, nunca um depósito de arquivos). */
const MAX_UPLOADS = 4;
const TOKEN = /^[a-f0-9]{40}$/;

function randomToken(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Link válido + post ainda acessível para quem pediu a prévia (papel e visibilidade conferidos de novo). */
async function resolve(ctx: QueryCtx | MutationCtx, token: string) {
  if (!TOKEN.test(token)) return null;
  const link = await ctx.db
    .query("previewLinks")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  if (!link || link.expiresAt < Date.now()) return null;
  const post = await ctx.db.get(link.postId);
  const tenant = await membershipOf(ctx, link.userId, link.businessId);
  if (!post || !tenant || !temAcesso(tenant.business) || post.businessId !== link.businessId || !visibleToViewer(post.createdByUserId, link.userId)) return null;
  return { link, post, tenant };
}

/** O agente cria (ou reaproveita) o link de prévia de um post para quem pediu no WhatsApp. */
export const createLink = internalMutation({
  // telegramUserId (demo): o link é daquela conta do Telegram; o vídeo gerado volta só para ela.
  args: { businessId: v.id("businesses"), userId: v.id("users"), postId: v.id("posts"), telegramUserId: v.optional(v.string()) },
  handler: (ctx, args): Promise<string> => previewToken(ctx, args),
});

/** Link de prévia (cria ou reaproveita): também o "veja como ficou" do aviso de publicado (P1). */
export async function previewToken(
  ctx: MutationCtx,
  { businessId, userId, postId, telegramUserId }: { businessId: Id<"businesses">; userId: Id<"users">; postId: Id<"posts">; telegramUserId?: string },
): Promise<string> {
  {
    const now = Date.now();
    const existing = await ctx.db
      .query("previewLinks")
      .withIndex("by_post_user", (q) => q.eq("postId", postId).eq("userId", userId))
      .order("desc")
      .first();
    if (existing && existing.expiresAt > now + 3600 * 1000 && existing.telegramUserId === telegramUserId) return existing.token;
    const token = randomToken();
    await ctx.db.insert("previewLinks", {
      token,
      businessId,
      postId,
      userId,
      ...(telegramUserId ? { telegramUserId } : {}),
      expiresAt: now + TTL_MS,
      uploads: 0,
      createdAt: now,
    });
    return token;
  }
}

type Take = { src: string; kind: "image" | "video"; start: number; end: number; overlay: string };

/** Dados da página de prévia (só o necessário para tocar o Reel; nada do negócio além do nome). */
export const get = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const r = await resolve(ctx, token);
    if (!r) return null;
    const { post, tenant } = r;
    const takes: Take[] = [];
    for (const t of post.takes) {
      const m: Doc<"media"> | null = await ctx.db.get(t.mediaId);
      if (!m || !visibleToViewer(m.uploaderUserId, r.link.userId)) continue;
      const src = m.storageId ? await ctx.storage.getUrl(m.storageId) : m.publicPath ? publicUrl(m.publicPath) : null;
      if (src) takes.push({ src, kind: m.kind === "video" ? "video" : "image", start: t.start, end: t.end, overlay: t.overlay });
    }
    const slideImages = (await Promise.all((post.slideImages ?? []).map((id: Id<"_storage">) => ctx.storage.getUrl(id)))).filter(
      (u): u is string => Boolean(u),
    );
    return {
      businessName: tenant.business.name,
      handle: tenant.business.ctas.instagram ?? null,
      title: post.title,
      format: post.format,
      status: post.status,
      hook: post.hook,
      cta: post.cta.text,
      caption: post.caption,
      hashtags: post.hashtags,
      takes,
      slideImages,
      videoUrl: post.format === "reel" && post.render.status === "pronto" ? (post.render.url ?? null) : null,
      canSendVideo: post.format === "reel" && videoOpen(post) && r.link.uploads < MAX_UPLOADS,
      expiresAt: r.link.expiresAt,
    };
  },
});

/** Mídia do banco de imagens da demo mora no site (public/demo-media): endereço absoluto para o navegador. */
function publicUrl(path: string): string | null {
  const base = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
  return base ? `${base}${path}` : path;
}

/** URL de envio do MP4 gerado no celular (conta como 1 unidade do orçamento do dia). */
export const uploadUrl = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const r = await resolve(ctx, token);
    if (!r) throw new ConvexError("Este link de prévia expirou. Peça de novo no WhatsApp.");
    if (r.post.format !== "reel") throw new ConvexError("Só Reels têm vídeo para gerar.");
    if (!videoOpen(r.post)) throw new ConvexError(VIDEO_LOCKED);
    if (r.link.uploads >= MAX_UPLOADS) throw new ConvexError("Este link já gerou vídeos demais. Peça um novo no WhatsApp.");
    await consumeBudget(ctx, r.link.businessId, 1);
    await ctx.db.patch(r.link._id, { uploads: r.link.uploads + 1 });
    return ctx.storage.generateUploadUrl();
  },
});

/** Guarda o vídeo como o Reel do post e o agente manda o MP4 de volta no WhatsApp de quem pediu. */
export const saveVideo = mutation({
  args: { token: v.string(), storageId: v.id("_storage") },
  handler: async (ctx, { token, storageId }) => {
    const r = await resolve(ctx, token);
    if (!r) throw new ConvexError("Este link de prévia expirou. Peça de novo no WhatsApp.");
    // O link é só de quem o recebeu: depois do OK do dono, o vídeo não troca por aqui.
    if (!videoOpen(r.post)) throw new ConvexError(VIDEO_LOCKED);
    await applyVideoRender(ctx, r.post, storageId);
    await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, {
      businessId: r.link.businessId,
      userId: r.link.userId,
      postId: r.post._id,
      ...(r.link.telegramUserId ? { provider: "telegram" as const, to: r.link.telegramUserId } : {}),
    });
    return { ok: true };
  },
});
