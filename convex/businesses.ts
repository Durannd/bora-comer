import { v } from "convex/values";
import { internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

export type BusinessContext = {
  business: Doc<"businesses">;
  competitors: Doc<"competitors">[];
  signals: Doc<"signals">[];
  insights: Doc<"insights">[];
  trends: Doc<"trends">[];
  media: Doc<"media">[];
};

export const DEMO_SLUG = "bora-comer";

export const bySlug = query({
  args: { slug: v.optional(v.string()) },
  handler: async (ctx, { slug }) =>
    ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", slug ?? DEMO_SLUG))
      .unique(),
});

export const get = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    return business;
  },
});

export const update = mutation({
  args: {
    businessId: v.id("businesses"),
    patch: v.object({
      name: v.optional(v.string()),
      niche: v.optional(v.string()),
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
    await ctx.db.patch(businessId, patch);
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
    const media = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return { business, competitors, signals, insights, trends, media };
  },
});
