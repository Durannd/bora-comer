import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";

export const radarAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const b of await ctx.db.query("businesses").collect()) await ctx.scheduler.runAfter(0, internal.radar.run, { businessId: b._id });
  },
});

export const weeklyAll = internalMutation({
  args: {},
  handler: async (ctx) => {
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
    const cutoff = Date.now() - 12 * 60 * 1000;
    for (const b of await ctx.db.query("businesses").collect()) {
      const runs = await ctx.db
        .query("agentRuns")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .take(100);
      for (const r of runs)
        if (r.status === "rodando" && r.startedAt < cutoff)
          await ctx.db.patch(r._id, { status: "erro", detail: "Tempo esgotado — tente de novo", finishedAt: Date.now() });
      // Coletas de avaliações (Apify/Places/Instagram) presas também liberam a trava de execução duplicada.
      const ingest = await ctx.db
        .query("ingestRuns")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .take(50);
      for (const r of ingest)
        if (r.status === "rodando" && r.startedAt < cutoff)
          await ctx.db.patch(r._id, { status: "erro", error: "Tempo esgotado — tente coletar de novo", finishedAt: Date.now() });
      // Publicação interrompida (action morta no meio): volta para "agendado" com aviso; quem clicar em
      // "Publicar agora" passa pela conferência de idempotência (nunca publica sozinho daqui).
      const posts = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .order("desc")
        .take(60);
      for (const p of posts)
        if (p.status === "publicando" && (p.publishAttempt?.at ?? p.scheduledFor) < cutoff)
          await ctx.db.patch(p._id, {
            status: "agendado",
            publishBlock: { reason: "A publicação foi interrompida — clique em Publicar agora para conferir.", at: Date.now() },
          });
      const media = await ctx.db
        .query("media")
        .withIndex("by_business", (q) => q.eq("businessId", b._id))
        .collect();
      for (const m of media)
        if ((m.status === "analisando" || m.status === "pendente") && m.createdAt < cutoff)
          await ctx.db.patch(m._id, { status: "erro", error: "A análise não terminou — clique em reanalisar" });
    }
  },
});
