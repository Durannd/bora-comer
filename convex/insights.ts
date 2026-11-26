import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";

const insightInput = v.object({
  kind: v.union(v.literal("gap"), v.literal("forca"), v.literal("oportunidade"), v.literal("ameaca")),
  title: v.string(),
  detail: v.string(),
  severity: v.number(),
  evidence: v.array(v.id("signals")),
  metric: v.optional(v.string()),
});

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("insights")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return rows.sort((a, b) => b.severity - a.severity);
  },
});

export const replace = internalMutation({
  args: { businessId: v.id("businesses"), items: v.array(insightInput) },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("insights")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const row of old) await ctx.db.delete(row._id);
    const now = Date.now();
    for (const item of items) await ctx.db.insert("insights", { businessId, ...item, createdAt: now });
  },
});
