import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { tenantQuery } from "./lib/tenancy";

export async function listData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const competitors = await ctx.db
    .query("competitors")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  return competitors.sort((a, b) => b.rating - a.rating);
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId),
});

export const upsertResearch = internalMutation({
  args: {
    businessId: v.id("businesses"),
    name: v.string(),
    neighborhood: v.string(),
    website: v.optional(v.string()),
    strengths: v.array(v.string()),
    topFormats: v.array(v.string()),
    notes: v.string(),
    sources: v.array(v.object({ title: v.string(), url: v.string() })),
  },
  handler: async (ctx, args) => {
    const all = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", args.businessId))
      .collect();
    const existing = all.find((c) => c.name.toLowerCase() === args.name.toLowerCase());
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        strengths: [...new Set([...existing.strengths, ...args.strengths])].slice(0, 6),
        topFormats: args.topFormats.length ? args.topFormats : existing.topFormats,
        notes: args.notes || existing.notes,
        website: args.website ?? existing.website,
        sources: [...existing.sources, ...args.sources].filter((s, i, arr) => arr.findIndex((o) => o.url === s.url) === i).slice(0, 8),
        origin: "firecrawl",
        updatedAt: now,
      });
      return existing._id;
    }
    // Concorrente descoberto na web: nota/volume ficam 0 até a Places API (oficial) preencher.
    return ctx.db.insert("competitors", {
      businessId: args.businessId,
      name: args.name,
      neighborhood: args.neighborhood,
      website: args.website,
      rating: 0,
      reviewCount: 0,
      postsPerWeek: 0,
      topFormats: args.topFormats,
      strengths: args.strengths,
      notes: args.notes,
      origin: "firecrawl",
      sources: args.sources,
      updatedAt: now,
    });
  },
});

const recentItem = v.object({ kind: v.string(), text: v.string(), date: v.optional(v.string()), url: v.string(), title: v.string() });

/**
 * R1: novidades do concorrente nos últimos 30 dias (busca do Google via Gemini, só achado com fonte).
 * Junta com as anteriores que ainda estão na janela, sem repetir; `recentCheckedAt` é o cache de 24 h.
 */
export const saveRecent = internalMutation({
  args: { businessId: v.id("businesses"), competitorId: v.id("competitors"), recent: v.array(recentItem), cutoff: v.string() },
  handler: async (ctx, { businessId, competitorId, recent, cutoff }) => {
    const row = await ctx.db.get(competitorId);
    if (!row || row.businessId !== businessId) return;
    const old = (row.recent ?? []).filter((r) => r.date && r.date >= cutoff);
    const merged = [...recent, ...old].filter(
      (r, i, arr) => arr.findIndex((o) => o.url === r.url && o.text.slice(0, 60) === r.text.slice(0, 60)) === i,
    );
    merged.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    await ctx.db.patch(competitorId, { recent: merged.slice(0, 5), recentCheckedAt: Date.now() });
  },
});
