// S-03: o que foi aprovado é o que sai. Post da Nina sem slides recebe, na aprovação, os slides derivados
// do roteiro com o tema da casa daquele momento; o Reel guarda a marca (cor, fontes, logo). Mudar a
// Identidade da Casa depois não muda post aprovado/agendado. Usado por posts.approvePost e render.ensureSlides.
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { deriveThemedSlides, reelBrandOf } from "./brandKit";
import { normalizeSlides, validateSlides, type Slide } from "./slides";

/** Os slides do roteiro com o tema da casa, sem gravar: o mesmo desenho que o dono vê antes de mexer. */
export async function slidesDoRoteiro(db: QueryCtx["db"], post: Doc<"posts">): Promise<{ slides: Slide[]; aspect: "1:1" | "4:5" | "9:16" }> {
  // O tipo da mídia decide o quadro do vídeo (frameAt), como no Estúdio.
  const takes = await Promise.all(post.takes.map(async (t) => ({ ...t, kind: (await db.get(t.mediaId))?.kind === "video" ? ("video" as const) : ("image" as const) })));
  const business = await db.get(post.businessId);
  const derived = deriveThemedSlides({ ...post, takes }, business?.brandKit);
  return { slides: normalizeSlides(derived.slides), aspect: derived.aspect };
}

/** Grava em `post.slides` os slides derivados com o tema padrão da casa (o mesmo do editor e do render). */
export async function materializeThemedSlides(ctx: MutationCtx, post: Doc<"posts">): Promise<{ slides: Slide[]; aspect: "1:1" | "4:5" | "9:16" }> {
  const { slides: clean, aspect } = await slidesDoRoteiro(ctx.db, post);
  const error = validateSlides(clean);
  if (error) throw new ConvexError(error);
  const resolved: Slide[] = [];
  for (const s of clean) {
    const media = s.mediaId ? await ctx.db.get(s.mediaId as Id<"media">) : null;
    resolved.push(media?.publicPath ? { ...s, publicPath: media.publicPath } : s);
  }
  for (const id of post.slideImages ?? []) await ctx.storage.delete(id).catch(() => undefined);
  await ctx.db.patch(post._id, { slides: resolved as NonNullable<Doc<"posts">["slides"]>, aspect, slideImages: undefined });
  return { slides: resolved, aspect };
}

/** Na aprovação: congela o tema (slides do feed) ou a marca (Reel). Falha aqui nunca impede aprovar. */
export async function freezeBrandOnApprove(ctx: MutationCtx, post: Doc<"posts">): Promise<void> {
  try {
    if (post.format === "reel") {
      const business = await ctx.db.get(post.businessId);
      await ctx.db.patch(post._id, { reelBrand: reelBrandOf(business?.brandKit) });
    } else if (!post.slides?.length && post.takes.length) {
      await materializeThemedSlides(ctx, post);
    }
  } catch (error) {
    console.warn("freezeBrandOnApprove: tema não congelado", post._id, (error as Error).message);
  }
}
