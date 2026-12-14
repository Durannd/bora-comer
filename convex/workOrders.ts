// Ordem de serviço operacional: a ação do plano vira tarefa com responsável, turno e prazo, e o sistema
// confere depois (sem LLM) se as reclamações do tema caíram.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { mirrorStepsToAction } from "./actions";
import { consumeBudget } from "./lib/protect";
import { ANY_ROLE, docMutation, docQuery, requireOwned, tenantMutation, tenantQuery } from "./lib/tenancy";
import {
  baselineStats,
  canTransition,
  DAY,
  excerptOf,
  isOverdue,
  MAX_EVIDENCE,
  MAX_OPEN_WORK_ORDERS,
  REEVALUATE_OPTIONS,
  summaryText,
  verdict,
  windowStats,
  WO_THEMES,
} from "./lib/workOrders";
import { workOrderOwnerValidator, workOrderShiftValidator, workOrderStatusValidator } from "./tables/ops";
import { verticalProfile } from "./lib/vertical";

const RETRY_DAYS = 7;
export const NOTE_CONFIRMED_NO_STEPS = "Fechada sem nenhum passo marcado (confirmado na tela).";
export const NOTE_NO_STEPS = "Fechada sem nenhum passo marcado.";

const withFlags = (wo: Doc<"workOrders">, now: number) => ({ ...wo, overdue: isOverdue(wo, now) });

export const list = tenantQuery({
  roles: ANY_ROLE,
  args: { status: v.optional(workOrderStatusValidator) },
  handler: async (ctx, { businessId, status }) => {
    const rows = await ctx.db
      .query("workOrders")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200);
    const now = Date.now();
    return rows.filter((w) => !status || w.status === status).map((w) => withFlags(w, now));
  },
});

/** Uma OS (tela de impressão). O id vem da URL: o wrapper confere que ela é de um negócio do usuário. */
export const get = docQuery(
  "workOrders",
  "workOrderId",
)({
  roles: ANY_ROLE,
  args: {},
  handler: async (ctx) => ({ ...withFlags(ctx.doc, Date.now()), businessName: ctx.tenant.business.name }),
});

/** Cria a OS a partir de uma ação operacional (idempotente: se a ação já tem OS, devolve a existente). */
export const createFromAction = tenantMutation({
  roles: ANY_ROLE,
  args: {
    actionId: v.id("actions"),
    owner: workOrderOwnerValidator,
    shift: workOrderShiftValidator,
    dueAt: v.number(),
    theme: v.string(),
    evidenceIds: v.array(v.id("signals")),
    reevaluateDays: v.number(),
  },
  handler: async (ctx, args): Promise<Id<"workOrders">> => {
    const { businessId } = args;
    const tenant = ctx.tenant;
    const action = await requireOwned(ctx, "actions", args.actionId, tenant);
    if (action.workOrderId) {
      const existing = await ctx.db.get(action.workOrderId);
      if (existing && existing.businessId === businessId) return existing._id;
    }
    if (action.kind !== "operacional") throw new ConvexError("Só ações de operação viram ordem de serviço.");
    const vertical = verticalProfile(ctx.tenant.business);
    if (!(WO_THEMES as readonly string[]).includes(args.theme) || !vertical.themes.includes(args.theme))
      throw new ConvexError("Tema inválido para este tipo de negócio.");
    if (!vertical.ownerOptions.includes(args.owner)) throw new ConvexError("Responsável inválido para este tipo de negócio.");
    if (!vertical.shiftOptions.includes(args.shift)) throw new ConvexError("Turno inválido para este tipo de negócio.");
    if (!(REEVALUATE_OPTIONS as readonly number[]).includes(args.reevaluateDays)) throw new ConvexError("Reavaliar em 7, 14 ou 30 dias.");
    const now = Date.now();
    if (!Number.isFinite(args.dueAt) || args.dueAt < now - DAY || args.dueAt > now + 120 * DAY)
      throw new ConvexError("Escolha um prazo entre hoje e os próximos meses.");
    if (args.evidenceIds.length > MAX_EVIDENCE) throw new ConvexError(`No máximo ${MAX_EVIDENCE} avaliações de evidência.`);

    const open = [
      ...(await ctx.db
        .query("workOrders")
        .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "aberta"))
        .take(MAX_OPEN_WORK_ORDERS + 1)),
      ...(await ctx.db
        .query("workOrders")
        .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "em_andamento"))
        .take(MAX_OPEN_WORK_ORDERS + 1)),
    ];
    if (open.length >= MAX_OPEN_WORK_ORDERS)
      throw new ConvexError(`Já há ${MAX_OPEN_WORK_ORDERS} ordens abertas. Conclua algumas antes de criar outra.`);
    // A demo pública é de todo mundo: cada OS consome 1 unidade do orçamento do dia.
    if (tenant.business.isDemo) await consumeBudget(ctx, businessId, 1);

    // Snapshot mínimo da evidência: trecho curto, fonte e nota (nunca o autor).
    const evidence = [];
    for (const id of [...new Set(args.evidenceIds)]) {
      const s = await requireOwned(ctx, "signals", id, tenant);
      if (s.competitorId) continue;
      evidence.push({ signalId: s._id, source: s.source, rating: s.rating, excerpt: excerptOf(s.text) });
    }

    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("date", now - 31 * DAY))
      .collect();
    const base = baselineStats(signals, now, args.reevaluateDays, args.theme);
    const last = await ctx.db
      .query("workOrders")
      .withIndex("by_business_number", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first();
    const id = await ctx.db.insert("workOrders", {
      businessId,
      number: (last?.number ?? 0) + 1,
      actionId: action._id,
      title: action.title.replace(/^Atacar:\s*/i, "").slice(0, 120),
      detail: action.detail.slice(0, 400),
      steps: (action.steps ?? []).map((s) => ({ text: s.text, done: false })),
      owner: args.owner,
      shift: args.shift,
      dueAt: args.dueAt,
      theme: args.theme,
      evidence,
      why: (action.why ?? "").slice(0, 240),
      status: "aberta",
      history: [{ status: "aberta", at: now, by: tenant.userId }],
      reevaluateDays: args.reevaluateDays,
      baseline: base,
      retries: 0,
      createdBy: tenant.userId,
      createdAt: now,
    });
    await ctx.db.patch(action._id, { workOrderId: id });
    return id;
  },
});

/** Move a OS no quadro. "Feita" agenda a reavaliação; voltar de "feita" cancela o agendamento. */
export const setStatus = docMutation(
  "workOrders",
  "workOrderId",
)({
  roles: ANY_ROLE,
  // A tela pede confirmação (no próprio cartão) antes de fechar uma OS sem nenhum passo marcado.
  args: { to: workOrderStatusValidator, confirmNoSteps: v.optional(v.boolean()) },
  handler: async (ctx, { workOrderId, to, confirmNoSteps }) => {
    const wo = ctx.doc;
    const check = canTransition(ctx.tenant.role, wo.status, to, Boolean(ctx.tenant.business.isDemo));
    if (!check.ok) throw new ConvexError(check.reason);
    const now = Date.now();
    // Fica registrado no histórico quando a OS foi fechada sem nenhum passo marcado.
    const noSteps = to === "feita" && wo.steps.length > 0 && !wo.steps.some((s) => s.done);
    const note = noSteps ? (confirmNoSteps ? NOTE_CONFIRMED_NO_STEPS : NOTE_NO_STEPS) : undefined;
    const history = [...wo.history, { status: to, at: now, by: ctx.tenant.userId, ...(note && { note }) }].slice(-30);
    if (to === "feita") {
      const steps = wo.steps.map((s) => ({ ...s, done: true }));
      if (wo.reevaluateJobId) await ctx.scheduler.cancel(wo.reevaluateJobId);
      const jobId = await ctx.scheduler.runAt(now + wo.reevaluateDays * DAY, internal.workOrders.reevaluate, {
        businessId: wo.businessId,
        workOrderId,
      });
      await ctx.db.patch(workOrderId, {
        status: to,
        history,
        doneAt: now,
        result: undefined,
        retries: 0,
        reevaluateJobId: jobId,
        steps,
      });
      await mirrorStepsToAction(ctx, wo, steps, false);
      return;
    }
    if (wo.status === "feita" && to !== "verificada") {
      // Reabrir: a medição recomeça quando ela for feita de novo.
      if (wo.reevaluateJobId) await ctx.scheduler.cancel(wo.reevaluateJobId);
      await ctx.db.patch(workOrderId, { status: to, history, doneAt: undefined, result: undefined, reevaluateJobId: undefined });
      return;
    }
    await ctx.db.patch(workOrderId, { status: to, history });
  },
});

export const toggleStep = docMutation(
  "workOrders",
  "workOrderId",
)({
  roles: ANY_ROLE,
  args: { index: v.number() },
  handler: async (ctx, { workOrderId, index }) => {
    const wo = ctx.doc;
    if (!wo.steps[index]) return;
    if (wo.status === "verificada") throw new ConvexError("Esta ordem de serviço já foi verificada: os passos ficam como estão.");
    const steps = wo.steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
    await ctx.db.patch(workOrderId, { steps });
    // Os passos da OS são a fonte: o checklist da ação no plano acompanha.
    await mirrorStepsToAction(ctx, wo, steps, !steps[index].done);
  },
});

/** Mede o antes × depois e grava o resultado (determinístico, sem LLM). */
async function evaluate(ctx: MutationCtx, wo: Doc<"workOrders">): Promise<void> {
  if (!wo.doneAt || (wo.status !== "feita" && wo.status !== "verificada")) return;
  const now = Date.now();
  const signals = await ctx.db
    .query("signals")
    .withIndex("by_business", (q) => q.eq("businessId", wo.businessId).gte("date", wo.doneAt!))
    .collect();
  const after = windowStats(signals, wo.doneAt, now + 1, wo.theme);
  const v = verdict(wo.baseline, after, wo.theme);
  const retry = v === "poucos_dados" && wo.retries < 1 && wo.theme !== "geral";
  const jobId = retry
    ? await ctx.scheduler.runAt(now + RETRY_DAYS * DAY, internal.workOrders.reevaluate, { businessId: wo.businessId, workOrderId: wo._id })
    : undefined;
  await ctx.db.patch(wo._id, {
    result: {
      from: after.from,
      to: after.to,
      reviews: after.reviews,
      mentions: after.mentions,
      complaints: after.complaints,
      verdict: v,
      summary: summaryText(wo.theme, wo.baseline, after, v, retry ? RETRY_DAYS : undefined),
      includesExamples: after.includesExamples || Boolean(wo.baseline.includesExamples),
      at: now,
    },
    retries: retry ? wo.retries + 1 : wo.retries,
    reevaluateJobId: jobId,
  });
}

/** Agendada por `setStatus(feita)`: sem usuário, recebe o negócio de quem agendou e confere a OS. */
export const reevaluate = internalMutation({
  args: { businessId: v.id("businesses"), workOrderId: v.id("workOrders") },
  handler: async (ctx, { businessId, workOrderId }) => {
    const wo = await ctx.db.get(workOrderId);
    // A OS pode ter sumido (reset da demo) ou ser de outro negócio: nada a fazer.
    if (!wo || wo.businessId !== businessId) return;
    await evaluate(ctx, wo);
  },
});

/** Só na demo: reavalia agora (para mostrar o fluxo sem esperar a semana). */
export const reevaluateNow = docMutation(
  "workOrders",
  "workOrderId",
)({
  roles: ANY_ROLE,
  args: {},
  handler: async (ctx) => {
    const wo = ctx.doc;
    if (!ctx.tenant.business.isDemo) throw new ConvexError("A reavaliação roda sozinha na data marcada.");
    if (wo.example) throw new ConvexError("Esta é a OS de exemplo: o resultado dela é fixo.");
    if (wo.status !== "feita") throw new ConvexError("Marque a OS como feita antes de reavaliar.");
    if (wo.reevaluateJobId) await ctx.scheduler.cancel(wo.reevaluateJobId);
    await evaluate(ctx, { ...wo, reevaluateJobId: undefined });
  },
});
