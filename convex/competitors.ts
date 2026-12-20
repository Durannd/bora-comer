import { corta } from "./lib/text";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { activeCompetitors, seedCompetitorsToArchive } from "./lib/demoScope";
import { tenantQuery } from "./lib/tenancy";

/** Concorrentes ativos (lib/demoScope): sem arquivados e, havendo 3+ reais, sem os de exemplo. */
export async function activeData(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("competitors")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  return activeCompetitors(rows);
}

export async function listData(ctx: QueryCtx, businessId: Id<"businesses">) {
  return (await activeData(ctx, businessId)).sort((a, b) => b.rating - a.rating);
}

/** Arquiva (não apaga) os concorrentes de exemplo quando já há 3+ reais. Idempotente; devolve quantos arquivou. */
export async function archiveSeedCompetitors(ctx: MutationCtx, businessId: Id<"businesses">): Promise<number> {
  const rows = await ctx.db
    .query("competitors")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  const ids = seedCompetitorsToArchive(rows);
  const now = Date.now();
  for (const id of ids) await ctx.db.patch(id, { archivedAt: now });
  return ids.length;
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listData(ctx, businessId),
});

export const upsertResearch = internalMutation({
  args: {
    businessId: v.id("businesses"),
    name: v.string(),
    neighborhood: v.string(),
    website: v.optional(v.string()),
    strengths: v.array(v.string()),
    topFormats: v.array(v.string()),
    notes: v.string(),
    sources: v.array(v.object({ title: v.string(), url: v.string() })),
    /** Links que o Theo testou e não abriram (TLS, fora do ar): saem também dos que já estavam salvos. */
    brokenUrls: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const broken = new Set(args.brokenUrls ?? []);
    const all = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", args.businessId))
      .collect();
    const existing = all.find((c) => c.name.toLowerCase() === args.name.toLowerCase());
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        strengths: [...new Set([...existing.strengths, ...args.strengths])].slice(0, 6),
        topFormats: args.topFormats.length ? args.topFormats : existing.topFormats,
        notes: args.notes || existing.notes,
        website: args.website ?? (existing.website && broken.has(existing.website) ? undefined : existing.website),
        sources: [...existing.sources, ...args.sources]
          .filter((s, i, arr) => !broken.has(s.url) && arr.findIndex((o) => o.url === s.url) === i)
          .slice(0, 8),
        origin: "firecrawl",
        // Achado de novo na web: deixa de ser exemplo arquivado.
        archivedAt: undefined,
        updatedAt: now,
      });
      await archiveSeedCompetitors(ctx, args.businessId);
      return existing._id;
    }
    // Concorrente descoberto na web: nota/volume ficam 0 até a Places API (oficial) preencher.
    const id = await ctx.db.insert("competitors", {
      businessId: args.businessId,
      name: args.name,
      neighborhood: args.neighborhood,
      website: args.website,
      rating: 0,
      reviewCount: 0,
      postsPerWeek: 0,
      topFormats: args.topFormats,
      strengths: args.strengths,
      notes: args.notes,
      origin: "firecrawl",
      sources: args.sources,
      updatedAt: now,
    });
    // Com 3+ reais, os de exemplo saem de cena sozinhos (sem esperar comando de ops).
    await archiveSeedCompetitors(ctx, args.businessId);
    return id;
  },
});

const recentItem = v.object({ kind: v.string(), text: v.string(), date: v.optional(v.string()), url: v.string(), title: v.string() });

/**
 * R1: novidades do concorrente nos últimos 30 dias (busca do Google via Gemini, só achado com fonte).
 * Junta com as anteriores que ainda estão na janela, sem repetir; `recentCheckedAt` é o cache de 24 h.
 */
export const saveRecent = internalMutation({
  args: { businessId: v.id("businesses"), competitorId: v.id("competitors"), recent: v.array(recentItem), cutoff: v.string() },
  handler: async (ctx, { businessId, competitorId, recent, cutoff }) => {
    const row = await ctx.db.get(competitorId);
    if (!row || row.businessId !== businessId) return;
    const old = (row.recent ?? []).filter((r) => r.date && r.date >= cutoff);
    const merged = [...recent, ...old].filter(
      (r, i, arr) => arr.findIndex((o) => o.url === r.url && corta(o.text, 60) === corta(r.text, 60)) === i,
    );
    merged.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    await ctx.db.patch(competitorId, { recent: merged.slice(0, 5), recentCheckedAt: Date.now() });
  },
});
