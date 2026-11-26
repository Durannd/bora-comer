import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { computeStats } from "./lib/stats";
import { sentimentValidator } from "./schema";

export const list = query({
  args: {
    businessId: v.id("businesses"),
    source: v.optional(v.string()),
    theme: v.optional(v.string()),
    sentiment: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, source, theme, sentiment }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .collect();
    return rows
      .filter((s) => !s.competitorId)
      .filter((s) => !source || s.source === source)
      .filter((s) => !theme || (s.themes ?? []).includes(theme))
      .filter((s) => !sentiment || s.sentiment === sentiment);
  },
});

export const stats = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return computeStats(rows);
  },
});

export const pending = internalQuery({
  args: { businessId: v.id("businesses"), limit: v.number() },
  handler: async (ctx, { businessId, limit }) =>
    ctx.db
      .query("signals")
      .withIndex("by_business_analyzed", (q) => q.eq("businessId", businessId).eq("analyzed", false))
      .take(limit),
});

export const saveAnalysis = internalMutation({
  args: {
    items: v.array(
      v.object({ id: v.id("signals"), sentiment: sentimentValidator, themes: v.array(v.string()), replyDraft: v.optional(v.string()) }),
    ),
  },
  handler: async (ctx, { items }) => {
    for (const item of items) {
      await ctx.db.patch(item.id, {
        sentiment: item.sentiment,
        themes: item.themes,
        analyzed: true,
        ...(item.replyDraft ? { replyDraft: item.replyDraft, replyStatus: "rascunho" as const } : {}),
      });
    }
  },
});

export const approveReply = mutation({
  args: { signalId: v.id("signals"), text: v.string() },
  handler: async (ctx, { signalId, text }) => {
    // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
    await ctx.db.patch(signalId, { replyDraft: text, replyStatus: "aprovada" });
  },
});
