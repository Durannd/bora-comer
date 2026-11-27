// Base de conhecimento do dono: o que os agentes podem afirmar, ofertas vigentes e o que nunca dizer.
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/protect";

const kind = v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia"));

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect(),
});

export const add = mutation({
  args: { businessId: v.id("businesses"), kind, text: v.string(), adminToken: v.optional(v.string()) },
  handler: async (ctx, { businessId, kind, text, adminToken }) => {
    requireAdmin(adminToken);
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const count = (
      await ctx.db
        .query("knowledge")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect()
    ).length;
    if (count >= 40) throw new ConvexError("Limite de 40 itens na base de conhecimento.");
    await ctx.db.insert("knowledge", { businessId, kind, text: clean, createdAt: Date.now() });
  },
});

export const remove = mutation({
  args: { id: v.id("knowledge"), adminToken: v.optional(v.string()) },
  handler: async (ctx, { id, adminToken }) => {
    requireAdmin(adminToken);
    await ctx.db.delete(id);
  },
});
