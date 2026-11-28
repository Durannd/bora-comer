import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { defaultDelegate, ensureWhy, type DelegateAgent } from "./lib/plan";
import { libraryProblem, toUserError } from "./lib/protect";
import { docAction, docMutation, tenantQuery } from "./lib/tenancy";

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

export async function listActions(ctx: QueryCtx, businessId: Id<"businesses">) {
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
        const workOrder = a.workOrderId ? await ctx.db.get(a.workOrderId) : null;
        return {
          ...a,
          workOrderNumber: workOrder && workOrder.businessId === businessId ? workOrder.number : null,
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
  handler: async (ctx, { businessId }) => listActions(ctx, businessId),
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

export const toggle = docMutation(
  "actions",
  "actionId",
)({
  args: {},
  handler: async (ctx, { actionId }) => {
    const a = ctx.doc;
    const done = a.status !== "feita";
    await ctx.db.patch(actionId, {
      status: done ? "feita" : "aberta",
      completedAt: done ? Date.now() : undefined,
      // Concluir marca os passos; reabrir mantém o que o dono já tinha marcado.
      steps: done && a.steps ? a.steps.map((s) => ({ ...s, done: true })) : a.steps,
    });
  },
});

/** Marca/desmarca um passo do checklist da ação. */
export const toggleStep = docMutation(
  "actions",
  "actionId",
)({
  args: { index: v.number() },
  handler: async (ctx, { actionId, index }) => {
    const a = ctx.doc;
    if (!a.steps?.[index]) return;
    const steps = a.steps.map((s, i) => (i === index ? { ...s, done: !s.done } : s));
    // Desmarcar um passo de uma ação concluída a reabre.
    const reopen = a.status === "feita" && !steps[index].done;
    await ctx.db.patch(actionId, reopen ? { steps, status: "aberta", completedAt: undefined } : { steps });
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
    return rows.filter((s) => !s.competitorId && s.replyDraft && s.replyStatus !== "aprovada").length;
  },
});

type DelegateResult = { agent: DelegateAgent; message: string; href: string };

const AGENT_DONE: Record<"davi" | "theo" | "radar", { message: string; href: string }> = {
  davi: { message: "O Davi está refazendo o diagnóstico — os gaps aparecem no Painel.", href: "/" },
  theo: { message: "O Theo está olhando os concorrentes — acompanhe em Mercado.", href: "/mercado" },
  radar: { message: "O Radar está varrendo tendências — veja em Tendências.", href: "/tendencias" },
};

/** "Fazer por mim": o agente certo executa a ação (respeita o orçamento diário da demo). */
export const delegate = docAction(
  "actions",
  "actionId",
)({
  args: {},
  handler: async (ctx, { actionId }): Promise<DelegateResult> => {
    // O wrapper já conferiu que a ação é de um negócio do usuário; relê para pegar o estado atual.
    const a = await ctx.runQuery(internal.actions.getInternal, { actionId });
    if (!a) throw new ConvexError("Ação não encontrada — o plano pode ter sido refeito.");
    if (a.status === "feita") throw new ConvexError("Essa ação já está concluída.");
    const agent = a.delegateTo === undefined ? defaultDelegate(a.kind) : a.delegateTo;
    if (!agent) {
      throw new ConvexError(
        "Essa é com você: é mudança na operação. Use “Virar ordem de serviço” para passar à equipe, ou pergunte ao copiloto.",
      );
    }
    const { businessId } = a;
    try {
      if (agent === "nina") {
        // Biblioteca vazia: avisa sem cobrar o orçamento nem abrir execução.
        const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId }));
        if (problem) throw new ConvexError(problem);
        await ctx.runMutation(internal.nina.chargeBudget, { businessId });
        await ctx.runAction(internal.nina.generate, { businessId, trendId: a.trendId, insightId: a.insightId });
        return { agent, message: "A Nina deixou o roteiro pronto para você aprovar no Estúdio.", href: "/estudio" };
      }
      if (agent === "vera") {
        await ctx.runMutation(internal.vera.startInternal, { businessId });
        return { agent, message: "A Vera está perguntando às IAs onde comer — veja em Visibilidade.", href: "/visibilidade" };
      }
      if (agent === "lia") {
        // Rascunha agora as negativas sem resposta e sem rascunho; o que chegou de novo a Lia lê em seguida.
        await ctx.runMutation(internal.nina.chargeBudget, { businessId });
        const drafted: number = await ctx.runAction(internal.lia.draftPending, { businessId });
        if (!(await ctx.runQuery(internal.ingest.store.liaBusy, { businessId }))) {
          await ctx.scheduler.runAfter(0, internal.lia.run, { businessId });
        }
        const pending = await ctx.runQuery(internal.actions.pendingReplies, { businessId });
        const message = drafted
          ? `A Lia rascunhou ${drafted} ${drafted === 1 ? "resposta" : "respostas"} para avaliações negativas. ${pending} ${pending === 1 ? "espera" : "esperam"} sua aprovação.`
          : pending
            ? `Nenhuma avaliação negativa estava sem rascunho. ${pending} ${pending === 1 ? "resposta espera" : "respostas esperam"} sua aprovação.`
            : "Nenhuma avaliação negativa sem resposta agora. A Lia segue de olho no que chegar.";
        return { agent, message, href: "/escuta?filtro=pendentes" };
      }
      await ctx.runMutation(internal.maya.runAgentInternal, { businessId, agent });
      return { agent, ...AGENT_DONE[agent] };
    } catch (error) {
      throw toUserError(error, "Não deu para delegar agora. Tente de novo.");
    }
  },
});
