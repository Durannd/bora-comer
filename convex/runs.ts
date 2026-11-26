// Registro das execuções dos agentes: alimenta o "escritório virtual" em tempo real.
import { v } from "convex/values";
import { internalMutation, query } from "./_generated/server";
import { agentValidator } from "./schema";

export const start = internalMutation({
  args: { businessId: v.id("businesses"), agent: agentValidator, task: v.string() },
  handler: async (ctx, args) => ctx.db.insert("agentRuns", { ...args, status: "rodando", logs: [], startedAt: Date.now() }),
});

export const log = internalMutation({
  args: { runId: v.id("agentRuns"), line: v.string() },
  handler: async (ctx, { runId, line }) => {
    const run = await ctx.db.get(runId);
    if (!run) return;
    await ctx.db.patch(runId, { logs: [...run.logs, line].slice(-40) });
  },
});

export const finish = internalMutation({
  args: { runId: v.id("agentRuns"), status: v.union(v.literal("ok"), v.literal("erro")), detail: v.optional(v.string()) },
  handler: async (ctx, { runId, status, detail }) => {
    await ctx.db.patch(runId, { status, detail, finishedAt: Date.now() });
  },
});

export const recent = query({
  args: { businessId: v.id("businesses"), limit: v.optional(v.number()) },
  handler: async (ctx, { businessId, limit }) =>
    ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(limit ?? 30),
});
