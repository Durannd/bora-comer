import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { maybeCreateAlert } from "./alerts";
import { contaDaAvaliacao } from "./googleAvaliacoes";
import { markApproved } from "./lib/approve";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { businessAutonomy } from "./copilot";
import { profileTextFor } from "./businesses";
import { autoReplyDecision, autoReplyNotice, brDayKey, type AutonomyMode, type AutonomyType } from "./lib/autonomy";
import { publicReplyProblem } from "./lib/guards";
import { giftProblem, giftPromiseIn } from "./lib/giftPromise";
import { isPraise } from "./lib/triage";
import { computeStats, withOfficialRatings } from "./lib/stats";
import { hasFeature } from "./lib/features";
import { startReply } from "./lib/reply";
import { isInstagramComment } from "./lib/replyTarget";
import { isFoodNiche } from "./lib/niche";
import { newCode } from "./lib/clicks";
import { docMutation, tenantMutation, tenantQuery } from "./lib/tenancy";
import { BATCH_MAX, selectBatch, slaStats } from "./lib/triage";
import { sentimentValidator } from "./schema";

type SignalFilters = { source?: string; theme?: string; sentiment?: string };

/** Avaliações do próprio negócio (sem as dos concorrentes), mais novas primeiro. */
export async function listSignals(ctx: QueryCtx, businessId: Id<"businesses">, { source, theme, sentiment }: SignalFilters = {}) {
  const rows = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .collect();
  return rows
    .filter((s) => !s.competitorId)
    .filter((s) => !source || s.source === source)
    .filter((s) => !theme || (s.themes ?? []).includes(theme))
    .filter((s) => !sentiment || s.sentiment === sentiment);
}

export async function signalStats(ctx: QueryCtx, businessId: Id<"businesses">) {
  const rows = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .collect();
  // Fonte única da nota: a oficial de cada canal (última coleta) + a média das guardadas como reserva.
  const snaps = await ctx.db
    .query("reputationSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(100);
  const business = await ctx.db.get(businessId);
  return withOfficialRatings(computeStats(rows), snaps, isFoodNiche(business?.niche));
}

/** Nota única (oficial do canal + reserva) para actions internas: Davi, e-mail semanal. */
export const statsFor = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => signalStats(ctx, businessId),
});

export const list = tenantQuery({
  args: {
    source: v.optional(v.string()),
    theme: v.optional(v.string()),
    sentiment: v.optional(v.string()),
  },
  handler: async (ctx, { businessId, ...filters }) => listSignals(ctx, businessId, filters),
});

export const stats = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => signalStats(ctx, businessId),
});

export const pending = internalQuery({
  args: { businessId: v.id("businesses"), limit: v.number() },
  handler: async (ctx, { businessId, limit }) =>
    ctx.db
      .query("signals")
      .withIndex("by_business_analyzed", (q) => q.eq("businessId", businessId).eq("analyzed", false))
      .take(limit),
});

export const saveAnalysis = internalMutation({
  args: {
    items: v.array(
      v.object({ id: v.id("signals"), sentiment: sentimentValidator, themes: v.array(v.string()), replyDraft: v.optional(v.string()) }),
    ),
  },
  handler: async (ctx, { items }) => {
    const alerted = new Set<Id<"businesses">>();
    const urgent = new Map<Id<"businesses">, Id<"signals">[]>();
    for (const item of items) {
      // Texto que o dono já aprovou, que está indo ou que já foi publicado: o rascunho não passa por cima.
      const antes = await ctx.db.get(item.id);
      if (!antes) continue; // saiu enquanto a Lia lia (o dono desligou a fonte)
      const temTexto = Boolean(antes.repliedAt || antes.replySendingAt || antes.replyError || antes.replyStatus === "aprovada");
      await ctx.db.patch(item.id, {
        sentiment: item.sentiment,
        themes: item.themes,
        analyzed: true,
        ...(item.replyDraft && !temTexto ? { replyDraft: item.replyDraft, replyStatus: "rascunho" as const } : {}),
      });
      // Avaliação negativa nova e elegível vira alerta (regras contra tempestade em lib/alerts).
      const signal = await ctx.db.get(item.id);
      if (signal && (await maybeCreateAlert(ctx, signal))) {
        alerted.add(signal.businessId);
        urgent.set(signal.businessId, [...(urgent.get(signal.businessId) ?? []), signal._id]);
      }
      if (item.replyDraft && !temTexto) await autoApprove(ctx, item.id);
    }
    for (const businessId of alerted) await ctx.scheduler.runAfter(0, internal.alerts.notify, { businessId });
    // Urgente: avaliação negativa nova vai na hora para o WhatsApp de quem responde avaliações.
    for (const [businessId, signalIds] of urgent)
      await ctx.scheduler.runAfter(0, internal.messaging.urgentReviews, { businessId, signalIds: signalIds.slice(0, 3) });
  },
});

/** Avaliações negativas do próprio negócio, já lidas, sem resposta aprovada e sem rascunho. */
export const needingDraft = internalQuery({
  args: { businessId: v.id("businesses"), limit: v.number() },
  handler: async (ctx, { businessId, limit }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return rows
      .filter((s) => !s.competitorId && s.kind === "review" && s.analyzed)
      .filter((s) => s.sentiment === "negativo" || (typeof s.rating === "number" && s.rating <= 2))
      .filter((s) => s.replyStatus !== "aprovada" && !s.replyDraft)
      .sort((a, b) => b.date - a.date)
      .slice(0, limit);
  },
});

/** Grava só rascunhos (sem mexer na classificação). Nunca sobrescreve resposta aprovada. */
export const saveDrafts = internalMutation({
  args: { items: v.array(v.object({ id: v.id("signals"), replyDraft: v.string() })) },
  handler: async (ctx, { items }) => {
    for (const item of items) {
      const s = await ctx.db.get(item.id);
      if (!s || s.replyStatus === "aprovada" || !item.replyDraft.trim()) continue;
      await ctx.db.patch(item.id, { replyDraft: item.replyDraft.trim(), replyStatus: "rascunho" });
      await autoApprove(ctx, item.id);
    }
  },
});

/**
 * Autonomia de respostas (ownerPrefs): elogio e, se o dono deixou, reclamação são aprovados sozinhos
 * assim que o rascunho existe — só avaliação nova, sem promessa fora das ofertas nem tom acusatório
 * (lib/autonomy.autoReplyDecision). Marca o lote "auto-<dia>" (o resumo diário conta por ele).
 */
async function autoApprove(ctx: MutationCtx, signalId: Id<"signals">): Promise<void> {
  const signal = await ctx.db.get(signalId);
  if (!signal?.replyDraft) return;
  const modes = new Map<AutonomyType, { mode: AutonomyMode; since?: number }>();
  for (const t of ["resposta_positiva", "resposta_negativa"] as const) modes.set(t, await businessAutonomy(ctx, signal.businessId, t));
  // Barato primeiro: sem nenhuma resposta no automático, não lê o perfil.
  if (![...modes.values()].some((m) => m.mode === "automatico")) return;
  const profile = await profileTextFor(ctx.db, signal.businessId);
  // A2: brinde ("a próxima é por nossa conta") fora das ofertas nunca sai sozinho.
  const gift = giftPromiseIn(signal.replyDraft, profile);
  const problem = publicReplyProblem(signal.replyDraft, profile) ?? (gift ? giftProblem(gift) : null);
  const type = autoReplyDecision(signal, isPraise(signal), (t) => modes.get(t) ?? { mode: "so_com_ok" }, problem);
  if (!type) return;
  const business = await ctx.db.get(signal.businessId);
  const newInbox = Boolean(business && !business.isDemo && hasFeature(business, "avaliacoes"));
  if (signal.kind === "comment") {
    // Publica de verdade; o aviso sai depois que o Instagram confirma (convex/avaliacoes.finishReply).
    if (newInbox && isInstagramComment(signal)) await startReply(ctx, signal, signal.replyDraft, undefined, `auto-${brDayKey(Date.now())}`);
    return;
  }
  if (newInbox) {
    // Google: só elogio, e só se o dono entrou com a conta e autorizou isso lá. Reclamação espera o OK dele.
    const conta = type === "resposta_positiva" ? await contaDaAvaliacao(ctx, business!, signal) : null;
    if (conta?.sozinhoDesde && signal._creationTime >= conta.sozinhoDesde)
      await startReply(ctx, signal, signal.replyDraft, undefined, `auto-${brDayKey(Date.now())}`);
    // Sem isso, fica na fila até o dono colar: aprovar sozinho a esconderia sem publicar.
    return;
  }
  await markApproved(ctx, signal, signal.replyDraft, undefined, `auto-${brDayKey(Date.now())}`);
  await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
    businessId: signal.businessId,
    kind: "auto",
    // A4: nenhuma resposta é publicada sozinha hoje (Escuta mostra "Aprovada · falta publicar"): não dizer "respondi".
    text: autoReplyNotice(type, signal),
  });
}

export const approveReply = docMutation(
  "signals",
  "signalId",
)({
  perm: "avaliacoes_responder",
  args: { text: v.string() },
  handler: async (ctx, { text: raw }) => {
    // Só avaliações do próprio negócio recebem resposta (as dos concorrentes ficam de fora).
    if (ctx.doc.competitorId) return { batchId: null };
    // A3: mesma trava do chat, do lote e da autonomia (promessa fora das ofertas, brinde, tom acusatório).
    const text = corta(raw.trim(), 1200);
    if (!text) throw new ConvexError("A resposta está vazia. Escreva o texto antes de aprovar.");
    // Reaprovar sobrescreveria o anterior guardado e quebraria o Desfazer do lote de antes.
    if (ctx.doc.replyStatus === "aprovada") throw new ConvexError("Essa resposta já foi aprovada.");
    const profile = await profileTextFor(ctx.db, ctx.doc.businessId);
    const gift = giftPromiseIn(text, profile);
    const problem = publicReplyProblem(text, profile) ?? (gift ? giftProblem(gift) : null);
    if (problem) throw new ConvexError(`${problem.charAt(0).toUpperCase()}${problem.slice(1)}.`);
    // Na demo a resposta é registrada; em produção vai pela Business Profile API / iFood Merchant API.
    // markApproved guarda o anterior, grava approvedAt/approvedBy (SLA) e fecha o alerta do sinal.
    // L15: vira um "lote de 1" para o mesmo Desfazer (10 min) do aprovar em grupo.
    const batchId = `${Date.now().toString(36)}-${newCode()}`;
    await markApproved(ctx, ctx.doc, text, ctx.tenant.userId, batchId);
    await ctx.db.insert("approvalBatches", {
      businessId: ctx.doc.businessId,
      batchId,
      userId: ctx.tenant.userId,
      count: 1,
      source: ctx.doc.source,
      at: Date.now(),
    });
    return { batchId };
  },
});

const UNDO_WINDOW_MS = 10 * 60000;

/**
 * "Aprovar N elogios" numa mutation só (atômica). O cliente manda os ids, mas o servidor revalida cada um:
 * id de outro negócio, concorrente, não-elogio, sem rascunho, já aprovado ou com promessa inventada é PULADO
 * com o motivo (nunca derruba o lote). Negativas nunca entram: são uma a uma.
 */
export const approveBatch = tenantMutation({
  perm: "avaliacoes_responder",
  args: { ids: v.array(v.id("signals")), source: v.optional(v.string()) },
  handler: async (ctx, { businessId, ids, source }) => {
    if (ids.length > BATCH_MAX) throw new ConvexError(`No máximo ${BATCH_MAX} por lote.`);
    const rows = [];
    for (const id of ids) {
      const signal = await ctx.db.get(id);
      rows.push({ id: id as string, signal });
    }
    const knowledge = await ctx.db
      .query("knowledge")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const business = ctx.tenant.business;
    const profileText = `${business.goal} ${JSON.stringify(business.ctas)} ${knowledge.map((k) => k.text).join(" ")}`;
    const { approve, skipped } = selectBatch(rows, { businessId, profileText, source });
    if (!approve.length) return { batchId: null, approved: 0, skipped };
    const batchId = `${Date.now().toString(36)}-${newCode()}`;
    for (const signal of approve) await markApproved(ctx, signal, signal.replyDraft!, ctx.tenant.userId, batchId);
    await ctx.db.insert("approvalBatches", {
      businessId,
      batchId,
      userId: ctx.tenant.userId,
      count: approve.length,
      source,
      at: Date.now(),
    });
    return { batchId, approved: approve.length, skipped };
  },
});

/** Desfaz um lote em até 10 min (o autor ou o dono). Restaura rascunho e status anteriores exatamente. */
export const undoBatch = tenantMutation({
  perm: "avaliacoes_responder",
  args: { batchId: v.string() },
  handler: async (ctx, { businessId, batchId }) => {
    const batch = await ctx.db
      .query("approvalBatches")
      .withIndex("by_business_batch", (q) => q.eq("businessId", businessId).eq("batchId", batchId))
      .unique();
    if (!batch) throw new ConvexError("Item não encontrado.");
    if (batch.userId !== ctx.tenant.userId && ctx.tenant.role !== "dono")
      throw new ConvexError("Só quem aprovou (ou o dono) pode desfazer.");
    if (batch.undoneAt) return { restored: 0 };
    if (Date.now() - batch.at > UNDO_WINDOW_MS) throw new ConvexError("Passou o prazo para desfazer. Edite uma a uma.");
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business_batch", (q) => q.eq("businessId", businessId).eq("approvalBatchId", batchId))
      .collect();
    // Resposta já publicada no canal (ou saindo) não volta.
    let restored = 0;
    for (const s of signals) {
      if (s.repliedAt || s.replySendingAt) continue;
      const status = s.prevReply?.status === "rascunho" || s.prevReply?.status === "aprovada" ? s.prevReply.status : undefined;
      await ctx.db.patch(s._id, {
        replyDraft: s.prevReply?.draft,
        replyStatus: status,
        approvedAt: undefined,
        approvedBy: undefined,
        approvalBatchId: undefined,
        prevReply: undefined,
      });
      restored += 1;
    }
    await ctx.db.patch(batch._id, { undoneAt: Date.now() });
    return { restored };
  },
});

/** "Tempo até aprovar": mediana e % em até 24 h nos últimos N dias, com a comparação e as atrasadas. */
export const sla = tenantQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { businessId, days }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return slaStats(rows, Date.now(), Math.min(90, Math.max(1, Math.round(days ?? 30))));
  },
});
