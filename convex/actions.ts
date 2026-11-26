import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";

const actionInput = v.object({
  kind: v.union(v.literal("operacional"), v.literal("conteudo"), v.literal("reputacao")),
  title: v.string(),
  detail: v.string(),
  priority: v.number(),
  dueLabel: v.string(),
  insightId: v.optional(v.id("insights")),
  trendId: v.optional(v.id("trends")),
});

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const sorted = rows.sort((a, b) => Number(a.status === "feita") - Number(b.status === "feita") || b.priority - a.priority);
    // Evidência clicável: as avaliações reais que motivaram a ação (via insight do Davi).
    return Promise.all(
      sorted.map(async (a) => {
        const insight = a.insightId ? await ctx.db.get(a.insightId) : null;
        const evidence = insight
          ? (await Promise.all(insight.evidence.slice(0, 4).map((id) => ctx.db.get(id))))
              .filter((s) => s !== null)
              .map((s) => ({ source: s.source, rating: s.rating ?? null, text: s.text, author: s.author }))
          : [];
        return { ...a, evidence, insightTitle: insight?.title ?? null, insightMetric: insight?.metric ?? null };
      }),
    );
  },
});

export const replace = internalMutation({
  args: { businessId: v.id("businesses"), items: v.array(actionInput) },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const row of old) if (row.status === "aberta") await ctx.db.delete(row._id);
    const now = Date.now();
    for (const item of items) await ctx.db.insert("actions", { businessId, ...item, status: "aberta", createdAt: now });
  },
});

export const toggle = mutation({
  args: { actionId: v.id("actions") },
  handler: async (ctx, { actionId }) => {
    const a = await ctx.db.get(actionId);
    if (a) await ctx.db.patch(actionId, { status: a.status === "feita" ? "aberta" : "feita" });
  },
});
