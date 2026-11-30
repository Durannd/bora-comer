// Relatório semanal por e-mail via Resend (patrocinador). Sem chave, fica registrado como simulado.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { tenantAction, tenantQuery, viewerOf, visibleToViewer } from "./lib/tenancy";
import type { Doc } from "./_generated/dataModel";
import type { StatsWithRatings } from "./lib/stats";
import { reportHtml } from "./lib/reportHtml";

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("reports")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(10),
});

export const save = internalMutation({
  args: {
    businessId: v.id("businesses"),
    to: v.string(),
    subject: v.string(),
    html: v.string(),
    status: v.union(v.literal("enviado"), v.literal("simulado"), v.literal("erro")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => ctx.db.insert("reports", { ...args, createdAt: Date.now() }),
});

export const sendWeekly = internalAction({
  args: { businessId: v.id("businesses"), to: v.optional(v.string()) },
  handler: async (ctx, { businessId, to }) => {
    const { business, signals, insights, trends }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
    const actions: Doc<"actions">[] = await ctx.runQuery(internal.reports.openActions, { businessId });
    const posts: Doc<"posts">[] = await ctx.runQuery(internal.reports.recentPosts, { businessId });
    // A9: a mesma nota das telas (oficial do canal), não a média das guardadas nem o score 0 a 100.
    const stats: StatsWithRatings = await ctx.runQuery(internal.signals.statsFor, { businessId });
    // REPORT_DEFAULT_TO é da equipe: só vale para a demo (relatório de um cliente nunca cai em outra caixa).
    const recipient = to || business.reportEmail || (business.isDemo ? process.env.REPORT_DEFAULT_TO : "") || "";
    const subject = `${business.name}: ${actions.length} ${actions.length === 1 ? "ação" : "ações"} para esta semana`;
    const html = reportHtml({
      businessName: business.name,
      rating: stats.headline?.rating ?? null,
      totalSignals: signals.filter((s) => !s.competitorId).length,
      insights,
      actions,
      trends: trends.filter((t) => t.status === "ativa").sort((a, b) => b.score - a.score),
      posts: posts.map((p) => ({ title: p.title, status: p.status })),
      appUrl: process.env.APP_URL || "http://localhost:3000",
    });
    const key = process.env.RESEND_API_KEY;
    if (!key || !recipient) {
      await ctx.runMutation(internal.reports.save, {
        businessId,
        to: recipient || "(sem destinatário)",
        subject,
        html,
        status: "simulado",
      });
      return;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM || "Boca a Boca <onboarding@resend.dev>", to: [recipient], subject, html }),
    });
    if (res.ok) await ctx.runMutation(internal.reports.save, { businessId, to: recipient, subject, html, status: "enviado" });
    else
      await ctx.runMutation(internal.reports.save, {
        businessId,
        to: recipient,
        subject,
        html,
        status: "erro",
        error: (await res.text()).slice(0, 300),
      });
  },
});

// Sem destinatário vindo do cliente: o e-mail vai só para o reportEmail cadastrado (evita relay de spam).
export const sendNow = tenantAction({
  perm: "negocio_editar",
  args: {},
  handler: async (ctx, { businessId }): Promise<void> => {
    await ctx.runAction(internal.reports.sendWeekly, { businessId });
  },
});

export const openActions = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return rows.filter((a) => a.status === "aberta").sort((a, b) => b.priority - a.priority);
  },
});

export const recentPosts = internalQuery({
  args: { businessId: v.id("businesses") },
  // Biblioteca por visitante: só os posts que quem chamou pode ver (sem identidade, só os compartilhados).
  handler: async (ctx, { businessId }) => {
    const viewer = await viewerOf(ctx);
    const rows = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    return rows.filter((p) => visibleToViewer(p.createdByUserId, viewer)).slice(0, 8);
  },
});
