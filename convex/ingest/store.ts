// Persistência da coleta real: sinais deduplicados, execuções, snapshots de reputação e SEO local.
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { consumeBudget } from "../lib/protect";
import { tenantQuery } from "../lib/tenancy";

const DAY = 86400000;

const signalItem = v.object({
  source: v.union(v.literal("google"), v.literal("ifood"), v.literal("instagram"), v.literal("reclameaqui")),
  kind: v.union(v.literal("review"), v.literal("comment"), v.literal("mention")),
  author: v.string(),
  rating: v.optional(v.number()),
  text: v.string(),
  url: v.optional(v.string()),
  date: v.number(),
  externalId: v.string(),
  collectedVia: v.string(),
  /** A casa já respondeu no próprio canal. */
  answered: v.optional(v.boolean()),
});

/** Abre uma execução de coleta (com trava contra cliques repetidos) e debita o orçamento diário. */
export const startRun = internalMutation({
  args: { businessId: v.id("businesses"), provider: v.string(), units: v.number() },
  handler: async (ctx, { businessId, provider, units }) => {
    const recent = await ctx.db
      .query("ingestRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gt("startedAt", Date.now() - 5 * 60000))
      .collect();
    if (recent.some((r) => r.provider === provider && r.status === "rodando")) {
      throw new ConvexError("Essa fonte já está sincronizando. Aguarde terminar.");
    }
    await consumeBudget(ctx, businessId, units);
    return ctx.db.insert("ingestRuns", { businessId, provider, status: "rodando", fetched: 0, inserted: 0, startedAt: Date.now() });
  },
});

/** Já houve coleta OK desta fonte antes? (sem ela, a rodada atual é backfill) */
export const hasOkRun = internalQuery({
  args: { businessId: v.id("businesses"), provider: v.string() },
  handler: async (ctx, { businessId, provider }) => {
    const runs = await ctx.db
      .query("ingestRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(300);
    return runs.some((r) => r.provider === provider && r.status === "ok");
  },
});

export const finishRun = internalMutation({
  args: {
    runId: v.id("ingestRuns"),
    status: v.union(v.literal("ok"), v.literal("erro")),
    fetched: v.number(),
    inserted: v.number(),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { runId, ...rest }) => ctx.db.patch(runId, { ...rest, finishedAt: Date.now() }),
});

/** Insere só o que é novo (chave externId por negócio). analyzed=false → a Lia processa. */
export const insertSignals = internalMutation({
  // backfill = primeira coleta OK desta fonte: nada do que chega agora alerta (evita tempestade de alerta).
  args: { businessId: v.id("businesses"), items: v.array(signalItem), backfill: v.optional(v.boolean()) },
  handler: async (ctx, { businessId, items, backfill }) => {
    let inserted = 0;
    for (const { answered, ...item } of items) {
      const dupe = await ctx.db
        .query("signals")
        .withIndex("by_business_external", (q) => q.eq("businessId", businessId).eq("externalId", item.externalId))
        .first();
      if (dupe) {
        // O dono respondeu direto no Instagram: sai da fila.
        if (answered && !dupe.repliedAt && !dupe.replySendingAt) await ctx.db.patch(dupe._id, { repliedAt: Date.now(), replyError: undefined });
        continue;
      }
      // A mesma avaliação pode chegar pela API oficial e pela raspagem com ids diferentes: compara texto ± 1 dia.
      // Comentário tem id próprio: dois clientes podem escrever "Lindo!" no mesmo dia.
      const near = item.kind === "comment" ? [] : await ctx.db
        .query("signals")
        .withIndex("by_business", (q) =>
          q
            .eq("businessId", businessId)
            .gte("date", item.date - DAY)
            .lte("date", item.date + DAY),
        )
        .collect();
      if (near.some((s) => !s.competitorId && s.source === item.source && s.text === item.text)) continue;
      await ctx.db.insert("signals", { businessId, ...item, analyzed: false, alertEligible: backfill === false, ...(answered ? { repliedAt: Date.now() } : {}) });
      inserted += 1;
    }
    return inserted;
  },
});

export const snapshot = internalMutation({
  args: {
    businessId: v.id("businesses"),
    source: v.string(),
    rating: v.number(),
    count: v.number(),
    scale: v.number(),
    collectedVia: v.string(),
  },
  handler: async (ctx, args) => ctx.db.insert("reputationSnapshots", { ...args, at: Date.now() }),
});

export const setPlaceId = internalMutation({
  args: { businessId: v.id("businesses"), placeId: v.string() },
  handler: async (ctx, { businessId, placeId }) => ctx.db.patch(businessId, { placeId }),
});

export const saveSeo = internalMutation({
  args: {
    businessId: v.id("businesses"),
    score: v.number(),
    items: v.array(v.object({ key: v.string(), label: v.string(), ok: v.boolean(), detail: v.string(), weight: v.number() })),
    website: v.optional(v.string()),
    pageSpeed: v.optional(v.object({ performance: v.union(v.number(), v.null()), seo: v.union(v.number(), v.null()) })),
    error: v.optional(v.string()),
    scope: v.optional(v.literal("site")),
  },
  handler: async (ctx, args) => ctx.db.insert("seoChecks", { ...args, createdAt: Date.now() }),
});

/** Contexto da coleta: negócio e notas dos concorrentes (para o checklist de SEO). */
export const context = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) throw new Error("Negócio não encontrado.");
    const competitors = await ctx.db
      .query("competitors")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Concorrentes de exemplo (seed) não servem de régua para uma nota real.
    const real = competitors.filter((c) => c.origin !== "seed" && c.rating > 0);
    return { business, competitorRatings: real.map((c) => c.rating) };
  },
});

/** Há uma Lia classificando agora? (as coletas também rodam como "lia", mas com tarefa "Coletando…"). */
export const liaBusy = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const recent = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gt("startedAt", Date.now() - 10 * 60000))
      .collect();
    return recent.some((r) => r.agent === "lia" && r.status === "rodando" && !r.task.startsWith("Coletando"));
  },
});

// ---------- Leitura para a interface ----------

const CHANNELS = ["google", "ifood", "reclameaqui", "instagram"] as const;

/** Reputação por canal: última nota oficial (snapshot), evolução e média das avaliações guardadas. */
export const reputation = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const snaps = await ctx.db
      .query("reputationSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200);
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const own = signals.filter((s) => !s.competitorId);
    return CHANNELS.map((source) => {
      const history = snaps
        .filter((s) => s.source === source)
        .slice(0, 12)
        .reverse()
        .map((s) => ({ rating: s.rating, count: s.count, at: s.at }));
      const latest = snaps.find((s) => s.source === source);
      const rows = own.filter((s) => s.source === source);
      const real = rows.filter((s) => s.collectedVia && s.collectedVia !== "seed");
      const rated = rows.filter((s) => typeof s.rating === "number");
      return {
        source,
        official: latest
          ? { rating: latest.rating, count: latest.count, scale: latest.scale ?? 5, at: latest.at, collectedVia: latest.collectedVia }
          : null,
        history,
        stored: rows.length,
        realCount: real.length,
        exampleCount: rows.length - real.length,
        avgStored: rated.length ? rated.reduce((a, s) => a + (s.rating ?? 0), 0) / rated.length : null,
        negative: rows.filter((s) => s.sentiment === "negativo").length,
      };
    });
  },
});

export const recentRuns = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("ingestRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(10),
});

export const latestSeo = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("seoChecks")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first(),
});
