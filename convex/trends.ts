import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { docMutation, tenantQuery } from "./lib/tenancy";
import { trendExpired } from "./lib/trendJudge";
import { cacheFor, COMPETITORS_SCOPE, RADAR_SCOPE } from "./research";

const trendInput = v.object({
  key: v.string(),
  label: v.string(),
  kind: v.union(v.literal("busca"), v.literal("data"), v.literal("clima"), v.literal("evento"), v.literal("nicho"), v.literal("social")),
  evidence: v.array(
    v.object({ source: v.string(), term: v.string(), detail: v.string(), url: v.optional(v.string()), date: v.optional(v.string()) }),
  ),
  scores: v.object({ velocity: v.number(), relevance: v.number(), mediaFit: v.number(), shelfLife: v.number(), safety: v.number() }),
  score: v.number(),
  deadline: v.number(),
  angle: v.string(),
  rationale: v.string(),
  status: v.union(v.literal("ativa"), v.literal("descartada")),
  momentum: v.optional(v.union(v.literal("subindo"), v.literal("no_pico"), v.literal("esfriando"))),
  why: v.optional(v.string()),
  pauta: v.optional(v.boolean()),
});

export async function listData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("trends")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .collect();
  // QA2: pauta vencida (prazo ou dia do evento passou) nunca aparece como ativa, mesmo antes do ciclo limpar.
  const now = Date.now();
  return rows
    .map((t) => (t.status === "ativa" && trendExpired(t, now) ? { ...t, status: "descartada" as const } : t))
    .sort((a, b) => Number(b.status !== "descartada") - Number(a.status !== "descartada") || b.score - a.score);
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId),
});

/**
 * Pesquisa "últimos 30 dias" do Radar (R1): quando rodou, as consultas e as sugestões de busca do Google
 * (os termos do grounding pedem exibi-las junto do resultado). Os achados em si viram tendências.
 */
export const research = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const row = await cacheFor(ctx, businessId, RADAR_SCOPE);
    const rivals = await cacheFor(ctx, businessId, COMPETITORS_SCOPE);
    return {
      fetchedAt: row?.fetchedAt ?? null,
      queries: row?.queries ?? [],
      findings: row?.findings.length ?? 0,
      searchEntryPoint: row?.searchEntryPoint ?? null,
      competitorsSearchEntryPoint: rivals?.searchEntryPoint ?? null,
    };
  },
});

/** Upsert por chave do sinal: o _id da tendência fica estável entre rodadas do Radar. */
export const replace = internalMutation({
  args: { businessId: v.id("businesses"), items: v.array(trendInput) },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("trends")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const byKey = new Map(old.filter((t) => t.key).map((t) => [t.key!, t]));
    const keep = new Set<string>();
    const now = Date.now();
    for (const item of items) {
      const existing = byKey.get(item.key);
      if (existing) {
        keep.add(existing._id);
        // Preserva decisões: post já criado ("usada") e descarte manual do dono.
        const status = existing.status === "usada" ? "usada" : existing.dismissedByUser || trendExpired(item, now) ? "descartada" : item.status;
        // Campos opcionais explícitos: o que saiu nesta rodada (ex.: deixou de ser pauta) é apagado.
        await ctx.db.patch(existing._id, { ...item, momentum: item.momentum, why: item.why, pauta: item.pauta, status });
      } else {
        keep.add(await ctx.db.insert("trends", { businessId, ...item, status: trendExpired(item, now) ? "descartada" : item.status, createdAt: now }));
      }
    }
    // Remove o que saiu do radar, mantendo o histórico do que virou post.
    for (const row of old) if (!keep.has(row._id) && row.status !== "usada") await ctx.db.delete(row._id);
  },
});

/**
 * QA2: no ciclo (cron de hora em hora), pauta "ativa" com prazo vencido ou evento que já passou vira
 * "descartada". Idempotente; não mexe em "usada" nem no que o dono descartou.
 */
export const expireStale = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let expired = 0;
    for (const business of await ctx.db.query("businesses").collect()) {
      const rows = await ctx.db
        .query("trends")
        .withIndex("by_business", (q) => q.eq("businessId", business._id))
        .collect();
      for (const t of rows)
        if (t.status === "ativa" && trendExpired(t, now)) {
          await ctx.db.patch(t._id, { status: "descartada" });
          expired++;
        }
    }
    return { expired };
  },
});

export const dismiss = docMutation(
  "trends",
  "trendId",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { trendId }) => ctx.db.patch(trendId, { status: "descartada", dismissedByUser: true }),
});

/** "Desfazer" do descarte: a tendência volta para o radar (o Radar não a descarta sozinho por isso). */
export const restore = docMutation(
  "trends",
  "trendId",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx, { trendId }) => {
    if (!ctx.doc.dismissedByUser) return;
    await ctx.db.patch(trendId, { status: "ativa", dismissedByUser: undefined });
  },
});
