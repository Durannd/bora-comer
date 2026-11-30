import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { defaultDelegate, delegateCap, ensureWhy, markDelegatedStep, type DelegateAgent } from "./lib/plan";
import { can, deniedMessage } from "./lib/permissions";
import { plural } from "../lib/plural";
import { libraryProblem, toUserError } from "./lib/protect";
import { needsYouSignal } from "./lib/triage";
import { docAction, docMutation, guestOwnerOf, tenantQuery, viewerOf, visibleToViewer } from "./lib/tenancy";

const delegateValidator = v.union(
  v.literal("lia"),
  v.literal("nina"),
  v.literal("davi"),
  v.literal("theo"),
  v.literal("radar"),
  v.literal("vera"),
  v.null(),
);

const actionInput = v.object({
  kind: v.union(v.literal("operacional"), v.literal("conteudo"), v.literal("reputacao")),
  title: v.string(),
  detail: v.string(),
  priority: v.number(),
  dueLabel: v.string(),
  insightId: v.optional(v.id("insights")),
  trendId: v.optional(v.id("trends")),
  steps: v.optional(v.array(v.object({ text: v.string(), done: v.boolean() }))),
  estMinutes: v.optional(v.number()),
  why: v.optional(v.string()),
  expectedImpact: v.optional(v.string()),
  delegateTo: v.optional(delegateValidator),
  guard: v.optional(v.object({ flags: v.array(v.string()), fix: v.string() })),
});

/** Ações do plano. `viewer`: quem vê (sem ele, a identidade da chamada) — o "Fazer por mim" de um convidado é só dele. */
export async function listActions(ctx: QueryCtx, businessId: Id<"businesses">, viewer?: Id<"users"> | null) {
  const who = viewer === undefined ? await viewerOf(ctx) : viewer;
  {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const sorted = rows.sort((a, b) => Number(a.status === "feita") - Number(b.status === "feita") || b.priority - a.priority);
    // Evidência clicável: as avaliações reais que motivaram a ação (via insight do Davi).
    return Promise.all(
      sorted.map(async (a) => {
        const insight = a.insightId ? await ctx.db.get(a.insightId) : null;
        const trend = a.trendId ? await ctx.db.get(a.trendId) : null;
        const evidence = insight
          ? (await Promise.all(insight.evidence.slice(0, 4).map((id) => ctx.db.get(id))))
              .filter((s) => s !== null)
              .map((s) => ({
                id: s._id,
                source: s.source,
                rating: s.rating ?? null,
                text: s.text,
                author: s.author,
                url: s.url ?? null,
                themes: s.themes ?? [],
              }))
          : [];
        const linked = a.workOrderId ? await ctx.db.get(a.workOrderId) : null;
        const workOrder = linked && linked.businessId === businessId ? linked : null;
        const mine = visibleToViewer(a.delegatedByUserId, who);
        return {
          ...a,
          delegatedAt: mine ? a.delegatedAt : undefined,
          delegateHref: mine ? a.delegateHref : undefined,
          // Com OS ligada, os passos da OS são a fonte: o plano e o quadro de ordens mostram o mesmo checklist.
          steps: workOrder ? workOrder.steps : a.steps,
          workOrderNumber: workOrder?.number ?? null,
          workOrderStatus: workOrder?.status ?? null,
          evidence,
          insightTitle: insight?.title ?? null,
          insightMetric: insight?.metric ?? null,
          insightEvidenceCount: insight?.evidence.length ?? 0,
          trendLabel: trend?.label ?? null,
        };
      }),
    );
  }
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listActions(ctx, businessId, ctx.tenant.userId),
});

export const replace = internalMutation({
  args: { businessId: v.id("businesses"), items: v.array(actionInput) },
  handler: async (ctx, { businessId, items }) => {
    const old = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Fica: o que já foi feito e o que virou ordem de serviço (a OS segue viva entre os ciclos).
    for (const row of old) if (row.status === "aberta" && !row.workOrderId) await ctx.db.delete(row._id);
    const now = Date.now();
    // Toda ação tem "por quê": o que vier vazio cai no padrão do tipo.
    for (const item of items)
      await ctx.db.insert("actions", { businessId, ...item, why: ensureWhy(item.why, item.kind), status: "aberta", createdAt: now });
  },
});

type Step = { text: string; done: boolean };

/** OS ligada à ação (do mesmo negócio), ou null. */
async function linkedWorkOrder(ctx: MutationCtx, a: Doc<"actions">): Promise<Doc<"workOrders"> | null> {
  const wo = a.workOrderId ? await ctx.db.get(a.workOrderId) : null;
  return wo && wo.businessId === a.businessId ? wo : null;
}

/**
 * Espelha os passos da OS na ação de origem (a OS é a fonte quando existe). Desmarcar um passo de uma
 * ação concluída a reabre, igual ao checklist do plano.
 */
export async function mirrorStepsToAction(ctx: MutationCtx, wo: Doc<"workOrders">, steps: Step[], unchecked: boolean): Promise<void> {
  if (!wo.actionId) return;
  const a = await ctx.db.get(wo.actionId);
  if (!a || a.businessId !== wo.businessId || a.workOrderId !== wo._id) return;
  const reopen = unchecked && a.status === "feita";
  await ctx.db.patch(a._id, reopen ? { steps, status: "aberta", completedAt: undefined } : { steps });
}

export const toggle = docMutation(
  "actions",
  "actionId",
)({
  perm: "acoes_gerir",
  args: {},
  handler: async (ctx, { actionId }) => {
    const a = ctx.doc;
    const done = a.status !== "feita";
    const wo = await linkedWorkOrder(ctx, a);
    const source = wo ? wo.steps : a.steps;
    // Concluir marca os passos; reabrir mantém o que o dono já tinha marcado.
    const steps = done && source ? source.map((s) => ({ ...s, done: true })) : source;
    if (wo && done && wo.status !== "verificada") await ctx.db.patch(wo._id, { steps: steps ?? [] });
    await ctx.db.patch(actionId, { status: done ? "feita" : "aberta", completedAt: done ? Date.now() : undefined, steps });
  },
});

/** Marca/desmarca um passo do checklist da ação (com OS ligada, marca o passo da OS — a fonte). */
export const toggleStep = docMutation(
  "actions",
  "actionId",
)({
  perm: "acoes_gerir",
  args: { index: v.number() },
  handler: async (ctx, { actionId, index }) => {
    const a = ctx.doc;
    const wo = await linkedWorkOrder(ctx, a);
    if (wo) {
      if (!wo.steps[index]) return;
      if (wo.status === "verificada") throw new ConvexError("Esta ordem de serviço já foi verificada: os passos ficam como estão.");
      const steps = wo.steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
      await ctx.db.patch(wo._id, { steps });
      const reopen = a.status === "feita" && !steps[index].done;
      await ctx.db.patch(actionId, reopen ? { steps, status: "aberta", completedAt: undefined } : { steps });
      return;
    }
    if (!a.steps?.[index]) return;
    const steps = a.steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
    // Desmarcar um passo de uma ação concluída a reabre.
    const reopen = a.status === "feita" && !steps[index].done;
    await ctx.db.patch(actionId, reopen ? { steps, status: "aberta", completedAt: undefined } : { steps });
  },
});

/** "Fazer por mim" entregou: marca o passo correspondente e guarda onde ver o resultado. */
export const markDelegated = internalMutation({
  args: { actionId: v.id("actions"), agent: delegateValidator, href: v.string(), byUserId: v.optional(v.id("users")) },
  handler: async (ctx, { actionId, agent, href, byUserId }) => {
    const a = await ctx.db.get(actionId);
    if (!a || !agent) return;
    const wo = await linkedWorkOrder(ctx, a);
    const source = wo ? wo.steps : a.steps;
    const steps = source?.length ? markDelegatedStep(source, agent) : source;
    if (wo && steps && wo.status !== "verificada") await ctx.db.patch(wo._id, { steps });
    await ctx.db.patch(actionId, { delegatedAt: Date.now(), delegateHref: href, delegatedByUserId: byUserId, steps });
  },
});

export const getInternal = internalQuery({
  args: { actionId: v.id("actions") },
  handler: async (ctx, { actionId }) => ctx.db.get(actionId),
});

export const pendingReplies = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    // Mesma regra do "precisa de você" do Painel e da Escuta (lib/counters → lib/triage).
    return rows.filter(needsYouSignal).length;
  },
});

type DelegateResult = { agent: DelegateAgent; message: string; href: string };

const AGENT_DONE: Record<"davi" | "theo" | "radar", { message: string; href: string }> = {
  davi: { message: "O Davi está refazendo o diagnóstico. Os pontos a melhorar aparecem na tela Hoje.", href: "/" },
  theo: { message: "O Theo está olhando os concorrentes. Acompanhe em Concorrentes.", href: "/mercado" },
  radar: { message: "O Radar está varrendo tendências. Veja em Assuntos em alta.", href: "/tendencias" },
};

/** Executa o agente da ação e diz onde ver o resultado. */
async function runDelegate(ctx: ActionCtx, agent: DelegateAgent, a: Doc<"actions">, userId: Id<"users">): Promise<DelegateResult> {
  const { businessId } = a;
  if (agent === "nina") {
    // Biblioteca vazia: avisa sem cobrar o orçamento nem abrir execução.
    const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId, userId }));
    if (problem) throw new ConvexError(problem);
    await ctx.runMutation(internal.nina.chargeBudget, { businessId });
    // userId: o diário de hoje de quem pediu entra no roteiro, e o post (de convidado) fica só dele.
    // Ação da série de nutrição: a Nina escreve na etapa do funil certa.
    const source = a.etapa ? { kind: "nutricao" as const, etapa: a.etapa } : undefined;
    await ctx.runAction(internal.nina.generate, { businessId, trendId: a.trendId, insightId: a.insightId, userId, source });
    return { agent, message: "A Nina deixou o roteiro pronto para você aprovar em Posts.", href: "/estudio" };
  }
  if (agent === "vera") {
    await ctx.runMutation(internal.vera.startInternal, { businessId });
    return {
      agent,
      message: "A Vera está perguntando às IAs quem elas indicam no bairro. Veja em Presença nas IAs.",
      href: "/visibilidade",
    };
  }
  if (agent === "lia") {
    // Rascunha agora as negativas sem resposta e sem rascunho; o que chegou de novo a Lia lê em seguida.
    await ctx.runMutation(internal.nina.chargeBudget, { businessId });
    const drafted: number = await ctx.runAction(internal.lia.draftPending, { businessId });
    if (!(await ctx.runQuery(internal.ingest.store.liaBusy, { businessId }))) {
      await ctx.scheduler.runAfter(0, internal.lia.run, { businessId });
    }
    // Mesmo contador do Painel e da Escuta ("precisa de você"), não um número próprio.
    const pending: number = await ctx.runQuery(internal.actions.pendingReplies, { businessId });
    const message = drafted
      ? `A Lia rascunhou ${plural(drafted, "resposta", "respostas")} para avaliações negativas. ${pending} ${pending === 1 ? "precisa" : "precisam"} de você.`
      : pending
        ? `Nenhuma avaliação negativa estava sem rascunho. ${pending} ${pending === 1 ? "precisa" : "precisam"} de você.`
        : "Nenhuma avaliação negativa sem resposta agora. A Lia segue de olho no que chegar.";
    return { agent, message, href: "/escuta?filtro=pendentes" };
  }
  await ctx.runMutation(internal.maya.runAgentInternal, { businessId, agent });
  return { agent, ...AGENT_DONE[agent] };
}

/** "Fazer por mim": o agente certo executa a ação (respeita o orçamento diário da demo). */
export const delegate = docAction(
  "actions",
  "actionId",
)({
  perm: "acoes_gerir",
  args: {},
  handler: async (ctx, { actionId }): Promise<DelegateResult> => {
    // O wrapper já conferiu que a ação é de um negócio do usuário; relê para pegar o estado atual.
    const a = await ctx.runQuery(internal.actions.getInternal, { actionId });
    if (!a) throw new ConvexError("Ação não encontrada. O plano pode ter sido refeito.");
    if (a.status === "feita") throw new ConvexError("Essa ação já está concluída.");
    const agent = a.delegateTo === undefined ? defaultDelegate(a.kind) : a.delegateTo;
    if (!agent) {
      throw new ConvexError(
        "Essa é com você: é mudança na operação. Use “Virar ordem de serviço” para passar à equipe, ou pergunte ao Assistente.",
      );
    }
    // M6: "Fazer por mim" não abre a porta que o papel não tem (Novo post, Escuta, rodar agentes).
    const cap = delegateCap(agent);
    if (!can(ctx.tenant.role, cap)) throw new ConvexError(deniedMessage(ctx.tenant.role, cap));
    // Repetir só é bloqueado para quem já recebeu o roteiro (na demo, o de outro convidado é privado dele).
    if (agent === "nina" && a.delegatedAt && visibleToViewer(a.delegatedByUserId, ctx.tenant.userId))
      throw new ConvexError("A Nina já deixou o roteiro desta ação pronto. Veja em Posts.");
    try {
      const result = await runDelegate(ctx, agent, a, ctx.tenant.userId);
      // Entregou: o passo que o agente cumpriu fica marcado e o botão vira o link para o resultado.
      await ctx.runMutation(internal.actions.markDelegated, {
        actionId,
        agent,
        href: result.href,
        // Só o roteiro da Nina é privado do convidado; Lia/Theo/Radar/Vera/Davi entregam para todos.
        byUserId: agent === "nina" ? guestOwnerOf(ctx.tenant) : undefined,
      });
      return result;
    } catch (error) {
      throw toUserError(error, "Não deu para delegar agora. Tente de novo.");
    }
  },
});
