// Relatório semanal por e-mail via Resend (patrocinador). Sem chave, fica registrado como simulado.
import { corta } from "./lib/text";
import { v } from "convex/values";
import { trendExpired } from "./lib/trendJudge";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { tenantAction, tenantQuery, viewerOf, visibleToViewer } from "./lib/tenancy";
import type { Doc } from "./_generated/dataModel";
import type { StatsWithRatings } from "./lib/stats";
import { reportHtml } from "./lib/reportHtml";
import { maskEmail } from "./lib/demoScope";

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) =>
    ctx.db
      .query("reports")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(10),
});

/**
 * Se o "Enviar agora" manda e-mail de verdade: precisa da chave do Resend e de um destinatário
 * (na demo, só DEMO_REPORT_TO; fora dela, o reportEmail do negócio). Não devolve o endereço.
 */
export const delivery = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<{ real: boolean }> => {
    const business = await ctx.db.get(businessId);
    if (!business) return { real: false };
    const recipient = business.isDemo ? demoReportTo() : business.reportEmail || "";
    return { real: Boolean(process.env.RESEND_API_KEY && recipient) };
  },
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
    // Demo: e-mail de verdade só para a caixa da equipe (DEMO_REPORT_TO, ou o antigo REPORT_DEFAULT_TO).
    // O que um convidado digitar em "e-mail do relatório" é ignorado (a demo não vira relay de spam), o
    // endereço fica mascarado no histórico (todo visitante vê) e há teto diário de envios.
    const recipient = business.isDemo ? demoReportTo() : to || business.reportEmail || "";
    const shownTo = (r: string) => (business.isDemo && r ? maskEmail(r) : r);
    const subject = `${business.name}: ${actions.length} ${actions.length === 1 ? "ação" : "ações"} para esta semana`;
    const html = reportHtml({
      businessName: business.name,
      rating: stats.headline?.rating ?? null,
      totalSignals: signals.filter((s) => !s.competitorId).length,
      insights,
      actions,
      trends: trends.filter((t) => t.status === "ativa" && !trendExpired(t, Date.now())).sort((a, b) => b.score - a.score),
      posts: posts.map((p) => ({ title: p.title, status: p.status })),
      appUrl: process.env.APP_URL || "http://localhost:3000",
    });
    const key = process.env.RESEND_API_KEY;
    const limit = business.isDemo ? DEMO_DAILY_REPORTS : DAILY_REPORTS;
    const capped = recipient && (await ctx.runQuery(internal.reports.sentToday, { businessId })) >= limit;
    if (!key || !recipient || capped) {
      await ctx.runMutation(internal.reports.save, {
        businessId,
        to: recipient ? shownTo(recipient) : "(sem destinatário)",
        subject,
        html,
        status: "simulado",
        ...(capped ? { error: `Limite de ${limit} envios por dia${business.isDemo ? " na demo" : ""}: este ficou só registrado.` } : {}),
      });
      return;
    }
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.RESEND_FROM || "Ravi <onboarding@resend.dev>", to: [recipient], subject, html }),
    });
    if (res.ok) await ctx.runMutation(internal.reports.save, { businessId, to: shownTo(recipient), subject, html, status: "enviado" });
    else
      await ctx.runMutation(internal.reports.save, {
        businessId,
        to: shownTo(recipient),
        subject,
        html,
        status: "erro",
        error: corta(await res.text(), 300),
      });
  },
});

/** Teto de relatórios realmente enviados por dia na demo (o resto fica registrado como simulado). */
const DEMO_DAILY_REPORTS = 5;
/** Negócio real: o endereço é escolhido pelo dono, então o teto evita usar o envio contra terceiros. */
const DAILY_REPORTS = 10;
const demoReportTo = () => (process.env.DEMO_REPORT_TO || process.env.REPORT_DEFAULT_TO || "").trim();

export const sentToday = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) =>
    (
      await ctx.db
        .query("reports")
        .withIndex("by_business", (q) => q.eq("businessId", businessId).gt("createdAt", Date.now() - 86400000))
        .filter((q) => q.eq(q.field("status"), "enviado"))
        .take(DAILY_REPORTS)
    ).length,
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
