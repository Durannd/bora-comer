import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { GenericDatabaseReader } from "convex/server";
import { internalQuery, query } from "./_generated/server";
import type { DataModel, Doc, Id } from "./_generated/dataModel";
import { profileTextOf } from "./lib/instagram";
import { businessTypeValidator } from "./schema";
import { membershipOf, STAFF, tenantMutation, viewerOf, visibleToViewer } from "./lib/tenancy";

export type BusinessContext = {
  business: Doc<"businesses">;
  competitors: Doc<"competitors">[];
  signals: Doc<"signals">[];
  insights: Doc<"insights">[];
  trends: Doc<"trends">[];
  media: Doc<"media">[];
  knowledge: Doc<"knowledge">[];
  posts: Doc<"posts">[];
};

export const DEMO_SLUG = "bora-comer";

/** Ofertas que o dono cadastrou (mesma fonte da Nina, da publicação e da trava do plano), lidas do banco. */
export async function profileTextFor(db: GenericDatabaseReader<DataModel>, businessId: Id<"businesses">): Promise<string> {
  const business = await db.get(businessId);
  if (!business) return "";
  const knowledge = await db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const catalogRows = await db
    .query("catalogItems")
    .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
    .collect();
  const catalogText = catalogRows.slice(0, 40)
    .map((item) => {
      const price = item.priceCents === undefined ? "preço não informado" : `preço R$ ${(item.priceCents / 100).toFixed(2)}`;
      const stock = item.stockQuantity === undefined ? "" : ` estoque ${item.stockQuantity}`;
      return `${item.name}: ${price}, ${item.availability}.${stock} ${item.depositCents ? `sinal R$ ${(item.depositCents / 100).toFixed(2)}.` : ""}`;
    })
    .join(" ");
  return `${profileTextOf(business, knowledge)} ${catalogText}`;
}

/** Negócio pelo slug (padrão: a demo) — só se quem pergunta for membro dele; senão null. */
export const bySlug = query({
  args: { slug: v.optional(v.string()) },
  handler: async (ctx, { slug }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const business = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", slug ?? DEMO_SLUG))
      .unique();
    if (!business) return null;
    return (await membershipOf(ctx, userId, business._id))?.business ?? null;
  },
});

export const get = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    return business;
  },
});

export const update = tenantMutation({
  roles: STAFF,
  args: {
    patch: v.object({
      name: v.optional(v.string()),
      niche: v.optional(v.string()),
      businessType: v.optional(businessTypeValidator),
      neighborhood: v.optional(v.string()),
      audience: v.optional(v.string()),
      tone: v.optional(v.string()),
      goal: v.optional(v.string()),
      reportEmail: v.optional(v.string()),
      menuHighlights: v.optional(v.array(v.string())),
      ctas: v.optional(v.object({ whatsapp: v.optional(v.string()), ifood: v.optional(v.string()), instagram: v.optional(v.string()) })),
    }),
  },
  handler: async (ctx, { businessId, patch }) => {
    // Esses campos entram no prompt dos agentes: limitamos tamanho para conter abuso.
    const clip = (t: string | undefined, n: number) => (t === undefined ? undefined : t.slice(0, n));
    await ctx.db.patch(
      businessId,
      Object.fromEntries(
        Object.entries({
          ...patch,
          name: clip(patch.name, 60),
          niche: clip(patch.niche, 80),
          neighborhood: clip(patch.neighborhood, 60),
          audience: clip(patch.audience, 300),
          tone: clip(patch.tone, 200),
          goal: clip(patch.goal, 200),
          reportEmail: clip(patch.reportEmail, 120),
          menuHighlights: patch.menuHighlights?.slice(0, 12).map((m) => m.slice(0, 60)),
        }).filter(([, val]) => val !== undefined),
      ),
    );
  },
});

/** Contexto completo usado pelos agentes. */
export const context = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<BusinessContext> => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    const competitors = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const insights = await ctx.db
      .query("insights")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const trends = await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Biblioteca por visitante: o agente só usa a mídia compartilhada + a de quem pediu (sem identidade, só a compartilhada).
    const viewer = await viewerOf(ctx);
    const media = (
      await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect()
    ).filter((m) => visibleToViewer(m.uploaderUserId, viewer));
    const knowledge = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40)
      .then((rows) => rows.filter((p) => visibleToViewer(p.createdByUserId, viewer)));
    return { business, competitors, signals, insights, trends, media, knowledge, posts };
  },
});
