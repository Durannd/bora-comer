// Alerta de avaliação negativa: nasce quando a Lia salva a análise (signals.saveAnalysis), aparece no Painel
// (card "Urgente") e na Escuta, e vira e-mail (Resend) só com opt-in do dono, com janela, horário silencioso
// e teto diário. A demo nunca manda e-mail para gente de verdade: só para DEMO_ALERT_TO (equipe) ou simulado.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { alertHtml, alertSubject, snippet, type AlertEmailItem } from "./lib/alertHtml";
import { DEFAULT_AUTO_SYNC, DEMO_ALERT_PREFIX, emailDecision, isAlertWorthy } from "./lib/alerts";
import { brDay } from "./lib/clicks";
import { sendEmail } from "./lib/email";
import { consumeBudget } from "./lib/protect";
import { isDemoUser, requireOwned, tenantMutation, tenantQuery } from "./lib/tenancy";

const DEFAULT_QUIET = { start: 22, end: 7 };
const SIMULATE_EVERY_MS = 3 * 60000;
const DEMO_EMAIL_WINDOW_MS = 10 * 60000;
const RETENTION_MS = 90 * 86400000;
export const ALERT_LOG_PREFIX = "[alerta] ";

/** Cria o alerta se o sinal merece (idempotente por sinal). Devolve true quando criou. */
export async function maybeCreateAlert(ctx: MutationCtx, signal: Doc<"signals">, now = Date.now()): Promise<boolean> {
  if (!isAlertWorthy(signal, now)) return false;
  const existing = await ctx.db
    .query("alerts")
    .withIndex("by_business_signal", (q) => q.eq("businessId", signal.businessId).eq("signalId", signal._id))
    .first();
  if (existing) return false;
  await ctx.db.insert("alerts", {
    businessId: signal.businessId,
    signalId: signal._id,
    kind: "avaliacao_negativa",
    source: signal.source,
    rating: signal.rating,
    status: "aberto",
    emailStatus: "pendente",
    isExample: signal.collectedVia === "seed",
    createdAt: now,
  });
  return true;
}

/** Aprovar a resposta (individual, lote ou copiloto) fecha o alerta do sinal. */
export async function resolveForSignal(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  signalId: Id<"signals">,
  userId?: Id<"users">,
): Promise<void> {
  const rows = await ctx.db
    .query("alerts")
    .withIndex("by_business_signal", (q) => q.eq("businessId", businessId).eq("signalId", signalId))
    .collect();
  for (const a of rows)
    if (a.status === "aberto") await ctx.db.patch(a._id, { status: "resolvido", resolvedAt: Date.now(), resolvedBy: userId });
}

// ---------- Leitura e ações do dono/equipe ----------

/** Alertas abertos (mais novos primeiro), com o essencial do sinal. Sinal apagado ou já aprovado some. */
export const open = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("alerts")
      .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "aberto"))
      .order("desc")
      .take(20);
    const out = [];
    for (const a of rows) {
      const s = await ctx.db.get(a.signalId);
      if (!s || s.businessId !== businessId || s.replyStatus === "aprovada") continue;
      out.push({
        _id: a._id,
        signalId: a.signalId,
        source: a.source,
        rating: a.rating,
        createdAt: a.createdAt,
        isExample: a.isExample,
        hasDraft: Boolean(s.replyDraft),
        snippet: snippet(s.text, 120),
      });
    }
    return out;
  },
});

export const dismiss = tenantMutation({
  perm: "avaliacoes_responder",
  args: { alertId: v.id("alerts") },
  handler: async (ctx, { alertId }) => {
    const alert = await requireOwned(ctx, "alerts", alertId, ctx.tenant);
    if (alert.status !== "aberto") return;
    await ctx.db.patch(alertId, { status: "dispensado", resolvedAt: Date.now(), resolvedBy: ctx.tenant.userId });
  },
});

const autoSyncValue = v.union(v.literal("6h"), v.literal("24h"), v.literal("off"));

/** Configuração do dono logado (o e-mail é o da conta; não existe campo livre de destinatário). */
export const getSettings = tenantQuery({
  perm: "integracoes_gerir",
  args: {},
  handler: async (ctx, { businessId }) => {
    const row = await ctx.db
      .query("alertSettings")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    const user = await ctx.db.get(ctx.tenant.userId);
    return {
      email: user?.email ?? null,
      emailNegative: row?.emailNegative ?? false,
      quietStart: row?.quietStart ?? DEFAULT_QUIET.start,
      quietEnd: row?.quietEnd ?? DEFAULT_QUIET.end,
      autoSync: { ...DEFAULT_AUTO_SYNC, ...(row?.autoSync ?? {}) },
    };
  },
});

export const saveSettings = tenantMutation({
  perm: "integracoes_gerir",
  args: {
    emailNegative: v.boolean(),
    quietStart: v.number(),
    quietEnd: v.number(),
    autoSync: v.object({ google_places: autoSyncValue, instagram: autoSyncValue, apify: autoSyncValue }),
  },
  handler: async (ctx, { businessId, emailNegative, quietStart, quietEnd, autoSync }) => {
    const hour = (h: number) => Math.min(23, Math.max(0, Math.round(h)));
    const user = await ctx.db.get(ctx.tenant.userId);
    if (emailNegative && !user?.email) throw new ConvexError("Sua conta não tem e-mail para receber o alerta.");
    const patch = { emailNegative, quietStart: hour(quietStart), quietEnd: hour(quietEnd), autoSync, updatedAt: Date.now() };
    const row = await ctx.db
      .query("alertSettings")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    if (row) await ctx.db.patch(row._id, patch);
    else await ctx.db.insert("alertSettings", { businessId, userId: ctx.tenant.userId, ...patch });
  },
});

/**
 * Demo (vídeo e demo ao vivo): insere uma avaliação 1★ de EXEMPLO e chama a Lia. Só no tenant demo,
 * 1 vez a cada 3 min por tenant, e consome o orçamento da demo (a Lia usa o Gemini).
 */
export const simulateNegative = tenantMutation({
  perm: "avaliacoes_responder",
  args: {},
  handler: async (ctx, { businessId }) => {
    if (!ctx.tenant.business.isDemo) throw new ConvexError("A simulação existe só no restaurante de exemplo.");
    const now = Date.now();
    const recent = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("date", now - SIMULATE_EVERY_MS))
      .collect();
    if (recent.some((s) => (s.externalId ?? "").startsWith(DEMO_ALERT_PREFIX))) {
      throw new ConvexError("Acabamos de simular uma avaliação. Espere uns minutos para simular de novo.");
    }
    await consumeBudget(ctx, businessId, 2);
    const signalId = await ctx.db.insert("signals", {
      businessId,
      source: "ifood",
      kind: "review",
      author: "Cliente iFood (exemplo)",
      rating: 1,
      text: "Pedido chegou frio e a batata murcha. Demorou mais de uma hora e ninguém avisou.",
      date: now,
      analyzed: false,
      collectedVia: "seed",
      externalId: `${DEMO_ALERT_PREFIX}${now}`,
      alertEligible: true,
    });
    const busy = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gt("startedAt", now - 10 * 60000))
      .collect();
    if (!busy.some((r) => r.agent === "lia" && r.status === "rodando" && !r.task.startsWith("Coletando"))) {
      await ctx.scheduler.runAfter(0, internal.lia.run, { businessId });
    }
    return { signalId };
  },
});

// ---------- E-mail ----------

export const notifyContext = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const business = await ctx.db.get(businessId);
    if (!business) return null;
    const open = await ctx.db
      .query("alerts")
      .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "aberto"))
      .order("desc")
      .take(30);
    const pending: Array<{ alertId: Id<"alerts">; item: AlertEmailItem; isExample: boolean }> = [];
    for (const a of open) {
      if (a.emailStatus !== "pendente") continue;
      const s = await ctx.db.get(a.signalId);
      if (!s || s.replyStatus === "aprovada") continue;
      pending.push({
        alertId: a._id,
        isExample: a.isExample,
        item: { source: s.source, rating: s.rating, author: s.author, text: s.text, draft: s.replyDraft, signalId: s._id },
      });
    }
    // Opt-in: o dono (papel conferido agora) com o alerta ligado; o e-mail vem da conta dele.
    let optIn: { email: string; quiet: { start: number; end: number } } | null = null;
    const settings = await ctx.db
      .query("alertSettings")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const row of settings) {
      if (!row.emailNegative) continue;
      const m = await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", row.userId))
        .unique();
      const user = await ctx.db.get(row.userId);
      if (m?.role === "dono" && user?.email && !isDemoUser(user)) {
        optIn = { email: user.email, quiet: { start: row.quietStart, end: row.quietEnd } };
        break;
      }
    }
    // Janela e teto derivados do log de envios (tabela reports): vale igual para a demo.
    const reports = await ctx.db
      .query("reports")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(60);
    const sent = reports.filter((r) => r.subject.startsWith(ALERT_LOG_PREFIX));
    const today = brDay(Date.now());
    return {
      business: { name: business.name, isDemo: Boolean(business.isDemo) },
      pending,
      optIn,
      lastEmailAt: sent[0]?.createdAt ?? null,
      emailsToday: sent.filter((r) => brDay(r.createdAt) === today).length,
    };
  },
});

export const markEmail = internalMutation({
  args: {
    items: v.array(
      v.object({
        alertId: v.id("alerts"),
        status: v.union(v.literal("enviado"), v.literal("agrupado"), v.literal("simulado"), v.literal("desligado"), v.literal("erro")),
      }),
    ),
  },
  handler: async (ctx, { items }) => {
    for (const { alertId, status } of items) {
      const a = await ctx.db.get(alertId);
      if (a && a.emailStatus === "pendente") await ctx.db.patch(alertId, { emailStatus: status });
    }
  },
});

/** Decide e envia (ou adia/agrupa) o e-mail dos alertas pendentes do negócio. Reentrante: reconfere tudo. */
export const notify = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<void> => {
    const c = await ctx.runQuery(internal.alerts.notifyContext, { businessId });
    if (!c || !c.pending.length) return;
    const { business } = c;
    if (!business.isDemo && !c.optIn) {
      await ctx.runMutation(internal.alerts.markEmail, {
        items: c.pending.map((p) => ({ alertId: p.alertId, status: "desligado" as const })),
      });
      return;
    }
    const now = Date.now();
    const decision = emailDecision({
      lastEmailAt: c.lastEmailAt,
      emailsToday: c.emailsToday,
      now,
      // Demo: a caixa é da equipe (sem horário silencioso) e a janela é curta para o vídeo.
      quiet: business.isDemo ? null : (c.optIn?.quiet ?? DEFAULT_QUIET),
      windowMs: business.isDemo ? DEMO_EMAIL_WINDOW_MS : undefined,
    });
    if (decision.kind === "teto") return; // os alertas seguem no Painel; o e-mail fica para amanhã
    if (decision.kind !== "enviar") {
      await ctx.scheduler.runAt(decision.at, internal.alerts.notify, { businessId });
      return;
    }
    // Demo: nunca um endereço digitado por convidado; só a caixa da equipe (env) ou simulado.
    const to = business.isDemo ? (process.env.DEMO_ALERT_TO ?? "") : c.optIn!.email;
    const items = c.pending.map((p) => p.item);
    const subject = alertSubject(business.name, items);
    const html = alertHtml({
      businessName: business.name,
      items,
      appUrl: process.env.APP_URL || process.env.SITE_URL || "http://localhost:3000",
      isExample: c.pending.every((p) => p.isExample),
    });
    const result = to ? await sendEmail({ to, subject, html }) : { status: "simulado" as const, error: undefined };
    await ctx.runMutation(internal.reports.save, {
      businessId,
      to: to || "modo demonstração: o e-mail não é enviado",
      subject: `${ALERT_LOG_PREFIX}${subject}`,
      html,
      status: result.status,
      error: result.error,
    });
    await ctx.runMutation(internal.alerts.markEmail, {
      items: c.pending.map((p, i) => ({
        alertId: p.alertId,
        status: result.status === "enviado" && i > 0 ? ("agrupado" as const) : result.status,
      })),
    });
  },
});

/** Retenção: alertas fechados há mais de 90 dias saem. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    for (const b of await ctx.db.query("businesses").collect()) {
      for (const status of ["resolvido", "dispensado"] as const) {
        const old = await ctx.db
          .query("alerts")
          .withIndex("by_business_status", (q) => q.eq("businessId", b._id).eq("status", status).lt("createdAt", cutoff))
          .take(500);
        for (const row of old) await ctx.db.delete(row._id);
      }
    }
  },
});
