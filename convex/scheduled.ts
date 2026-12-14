import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { AUTO_MIN_UNITS, autoKeyOf } from "./ingest/sync";
import { consecutiveErrorsByKey, providersDue } from "./lib/alerts";
import { brDay } from "./lib/clicks";
import { cronsDisabled } from "./lib/crons";
import { dailyLimit } from "./lib/protect";

export const radarAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    for (const b of await ctx.db.query("businesses").collect()) await ctx.scheduler.runAfter(0, internal.radar.run, { businessId: b._id });
  },
});

export const weeklyAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    for (const b of await ctx.db.query("businesses").collect()) {
      await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId: b._id, withPost: true });
      await ctx.scheduler.runAfter(10 * 60 * 1000, internal.reports.sendWeekly, { businessId: b._id });
    }
  },
});

/** Vigia: execuções presas (action morta por timeout/memória) viram erro para o escritório não girar para sempre. */
export const watchdog = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    const cutoff = Date.now() - 12 * 60 * 1000;
    for (const b of await ctx.db.query("businesses").collect()) {
      const runs = await ctx.db
        .query("agentRuns")
        .withIndex("by_business_status", (q) => q.eq("businessId", b._id).eq("status", "rodando"))
        .take(100);
      for (const r of runs)
        if (r.startedAt < cutoff)
          await ctx.db.patch(r._id, { status: "erro", detail: "Tempo esgotado — tente de novo", finishedAt: Date.now() });
      // Coletas de avaliações (Apify/Places/Instagram) presas também liberam a trava de execução duplicada.
      const ingest = await ctx.db
        .query("ingestRuns")
        .withIndex("by_business_status", (q) => q.eq("businessId", b._id).eq("status", "rodando"))
        .take(50);
      for (const r of ingest)
        if (r.startedAt < cutoff)
          await ctx.db.patch(r._id, { status: "erro", error: "Tempo esgotado — tente coletar de novo", finishedAt: Date.now() });
      // Publicação interrompida (action morta no meio): volta para "agendado" com aviso; quem clicar em
      // "Publicar agora" passa pela conferência de idempotência (nunca publica sozinho daqui).
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business_status", (q) => q.eq("businessId", b._id).eq("status", "publicando"))
        .take(60);
      for (const p of posts)
        if ((p.publishAttempt?.at ?? p.scheduledFor) < cutoff)
          await ctx.db.patch(p._id, {
            status: "agendado",
            publishBlock: { reason: "A publicação foi interrompida — clique em Publicar agora para conferir.", at: Date.now() },
          });
      for (const status of ["analisando", "pendente"] as const) {
        const media = await ctx.db
          .query("media")
          .withIndex("by_business_status", (q) => q.eq("businessId", b._id).eq("status", status))
          .take(100);
        for (const m of media)
          if (m.createdAt < cutoff) await ctx.db.patch(m._id, { status: "erro", error: "A análise não terminou — clique em reanalisar" });
      }
    }
  },
});

/**
 * Coleta automática (cron a cada 6 h): só negócios reais com fonte conectada e coleta automática ligada.
 * Confere o orçamento do dia ANTES de agendar (a coleta e a Lia que ela acorda custam) e escalona 30 s entre negócios.
 * A demo nunca entra (os dados dela são de exemplo).
 */
export const ingestAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    const now = Date.now();
    let i = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (b.isDemo) continue;
      const integrations = await ctx.db
        .query("integrations")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .collect();
      if (!integrations.some((r) => r.cipherText)) continue;
      const settings = await ctx.db
        .query("alertSettings")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .first();
      const runs = await ctx.db
        .query("ingestRuns")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .take(40);
      const keys = providersDue(
        settings?.autoSync,
        integrations.filter((r) => r.cipherText).map((r) => ({ provider: r.provider, status: r.status, lastSyncAt: r.lastSyncAt })),
        now,
        consecutiveErrorsByKey(runs, autoKeyOf),
      );
      if (!keys.length) continue;
      const usage = await ctx.db
        .query("usage")
        .withIndex("by_business_day", (q) => q.eq("businessId", b._id).eq("day", brDay(now)))
        .unique();
      if (dailyLimit(false) - (usage?.units ?? 0) < AUTO_MIN_UNITS) {
        await ctx.db.insert("ingestRuns", {
          businessId: b._id,
          provider: "coleta automática",
          status: "erro",
          fetched: 0,
          inserted: 0,
          error: "Coleta automática pulada: orçamento do dia esgotado",
          startedAt: now,
          finishedAt: now,
        });
        continue;
      }
      await ctx.scheduler.runAfter(i * 30000, internal.ingest.sync.autoRun, { businessId: b._id, keys });
      i += 1;
    }
  },
});

/** Retenção (LGPD): cliques individuais, alertas fechados e eventos do funil com mais de 90 dias. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return;
    await ctx.scheduler.runAfter(0, internal.links.purgeOld, {});
    await ctx.scheduler.runAfter(0, internal.alerts.purgeOld, {});
    await ctx.scheduler.runAfter(0, internal.funnel.purgeOld, {});
  },
});
