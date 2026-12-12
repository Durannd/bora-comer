// Base de conhecimento do dono: o que os agentes podem afirmar, ofertas vigentes e o que nunca dizer.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { docMutation, tenantMutation, tenantQuery } from "./lib/tenancy";

const kind = v.union(v.literal("oferta"), v.literal("fato"), v.literal("nao_fazer"), v.literal("historia"));

export async function listKnowledge(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">) {
  return ctx.db
    .query("knowledge")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
}

/** Tira um item da base sem apagar o histórico (mesmo arquivo do perfil revisado). Quem chama já conferiu o acesso. */
export async function archiveKnowledge(ctx: MutationCtx, row: Doc<"knowledge">, reason: string): Promise<void> {
  await ctx.db.insert("knowledgeArchive", {
    businessId: row.businessId,
    kind: row.kind,
    text: row.text,
    ...(row.audience ? { audience: row.audience } : {}),
    createdAt: row.createdAt,
    endedAt: Date.now(),
    reason,
  });
  await ctx.db.delete(row._id);
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listKnowledge(ctx, businessId),
});

export const add = tenantMutation({
  perm: "conhecimento_editar",
  // W11: `audience` opcional ("atendimento" = regra interna, fora da página pública e dos posts).
  args: { kind, text: v.string(), audience: v.optional(v.union(v.literal("publico"), v.literal("atendimento"))) },
  handler: async (ctx, { businessId, kind, text, audience }) => {
    const clean = text.trim().slice(0, 240);
    if (!clean) return;
    const count = (await listKnowledge(ctx, businessId)).length;
    if (count >= 40) throw new ConvexError("Limite de 40 itens na base de conhecimento.");
    await ctx.db.insert("knowledge", { businessId, kind, text: clean, ...(audience ? { audience } : {}), createdAt: Date.now() });
  },
});

export const remove = docMutation(
  "knowledge",
  "id",
)({
  perm: "conhecimento_editar",
  args: {},
  handler: async (ctx, { id }) => {
    await ctx.db.delete(id);
  },
});
