import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";

const trendInput = v.object({
  label: v.string(),
  kind: v.union(v.literal("busca"), v.literal("data"), v.literal("clima"), v.literal("evento"), v.literal("nicho"), v.literal("social")),
  evidence: v.array(v.object({ source: v.string(), term: v.string(), detail: v.string(), url: v.optional(v.string()) })),
  scores: v.object({ velocity: v.number(), relevance: v.number(), mediaFit: v.number(), shelfLife: v.number(), safety: v.number() }),
  score: v.number(),
  deadline: v.number(),
  angle: v.string(),
  rationale: v.string(),
  status: v.union(v.literal("ativa"), v.literal("descartada")),
});

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .collect();
    return rows.sort((a, b) => Number(b.status !== "descartada") - Number(a.status !== "descartada") || b.score - a.score);
  },
});

export const replace = internalMutation({
  args: { businessId: v.id("businesses"), items: v.array(trendInput) },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Tendências já transformadas em post ficam no histórico.
    for (const row of old) if (row.status !== "usada") await ctx.db.delete(row._id);
    const now = Date.now();
    for (const item of items) await ctx.db.insert("trends", { businessId, ...item, createdAt: now });
  },
});

export const dismiss = mutation({
  args: { trendId: v.id("trends") },
  handler: async (ctx, { trendId }) => ctx.db.patch(trendId, { status: "descartada" }),
});
