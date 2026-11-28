import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { computeStats } from "./lib/stats";
import { docMutation, tenantQuery } from "./lib/tenancy";
import { sentimentValidator } from "./schema";

type SignalFilters = { source?: string; theme?: string; sentiment?: string };

/** Avaliações do próprio negócio (sem as dos concorrentes), mais novas primeiro. */
export async function listSignals(ctx: QueryCtx, businessId: Id<"businesses">, { source, theme, sentiment }: SignalFilters = {}) {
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
}

export async function signalStats(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  return computeStats(rows);
}

export const list = tenantQuery({
  args: {
    source: v.optional(v.string()),
    theme: v.optional(v.string()),
    sentiment: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, ...filters }) => listSignals(ctx, businessId, filters),
});

export const stats = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => signalStats(ctx, businessId),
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

/** Avaliações negativas do próprio negócio, já lidas, sem resposta aprovada e sem rascunho. */
export const needingDraft = internalQuery({
  args: { businessId: v.id("businesses"), limit: v.number() },
  handler: async (ctx, { businessId, limit }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return rows
      .filter((s) => !s.competitorId && s.kind === "review" && s.analyzed)
      .filter((s) => s.sentiment === "negativo" || (typeof s.rating === "number" && s.rating <= 2))
      .filter((s) => s.replyStatus !== "aprovada" && !s.replyDraft)
      .sort((a, b) => b.date - a.date)
      .slice(0, limit);
  },
});

/** Grava só rascunhos (sem mexer na classificação). Nunca sobrescreve resposta aprovada. */
export const saveDrafts = internalMutation({
  args: { items: v.array(v.object({ id: v.id("signals"), replyDraft: v.string() })) },
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const s = await ctx.db.get(item.id);
      if (!s || s.replyStatus === "aprovada" || !item.replyDraft.trim()) continue;
      await ctx.db.patch(item.id, { replyDraft: item.replyDraft.trim(), replyStatus: "rascunho" });
    }
  },
});

export const approveReply = docMutation(
  "signals",
  "signalId",
)({
  args: { text: v.string() },
  handler: async (ctx, { signalId, text }) => {
    // Só avaliações do próprio negócio recebem resposta (as dos concorrentes ficam de fora).
    if (ctx.doc.competitorId) return;
    // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
    await ctx.db.patch(signalId, { replyDraft: text.slice(0, 1200), replyStatus: "aprovada" });
  },
});
