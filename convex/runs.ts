// Registro das execuções dos agentes: alimenta o "escritório virtual" em tempo real.
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { tenantQuery } from "./lib/tenancy";
import { agentValidator } from "./schema";

const RUN_LOG_CAP = 12;
const AGENT_IDS = ["maya", "theo", "lia", "davi", "nina", "radar", "vera"] as const;

export const start = internalMutation({
  args: { businessId: v.id("businesses"), agent: agentValidator, task: v.string() },
  handler: async (ctx, args) => ctx.db.insert("agentRuns", { ...args, status: "rodando", logs: [], startedAt: Date.now() }),
});

export const log = internalMutation({
  args: { runId: v.id("agentRuns"), line: v.string() },
  handler: async (ctx, { runId, line }) => {
    const run = await ctx.db.get(runId);
    if (!run) return;
    await ctx.db.patch(runId, { logs: [...run.logs, line].slice(-RUN_LOG_CAP) });
  },
});

export const finish = internalMutation({
  args: { runId: v.id("agentRuns"), status: v.union(v.literal("ok"), v.literal("erro")), detail: v.optional(v.string()) },
  handler: async (ctx, { runId, status, detail }) => {
    await ctx.db.patch(runId, { status, detail, finishedAt: Date.now() });
  },
});

export async function recentData(ctx: QueryCtx, businessId: Id<"businesses">, limit?: number) {
  return ctx.db
    .query("agentRuns")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(Math.min(100, Math.max(1, limit ?? 30)));
}

export const recent = tenantQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { businessId, limit }) => recentData(ctx, businessId, limit),
});

export const latest = tenantQuery({
  args: { agent: agentValidator },
  handler: async (ctx, { businessId, agent }) =>
    ctx.db
      .query("agentRuns")
      .withIndex("by_business_agent", (q) => q.eq("businessId", businessId).eq("agent", agent))
      .order("desc")
      .first(),
});

export const latestByAgent = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await Promise.all(
      AGENT_IDS.map((agent) =>
        ctx.db
          .query("agentRuns")
          .withIndex("by_business_agent", (q) => q.eq("businessId", businessId).eq("agent", agent))
          .order("desc")
          .first(),
      ),
    );
    return rows.filter((row): row is NonNullable<typeof row> => row !== null);
  },
});
