// Maya · Orquestradora: roda o ciclo dos agentes e monta o plano da semana.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { knowledgeBlock } from "./lib/learning";
import { goalFromText, playbookBlock, principleById, selectPrinciples } from "./lib/playbook";
import { cut } from "./lib/text";

type PlanItem = {
  kind: "operacional" | "conteudo" | "reputacao";
  title: string;
  detail: string;
  priority: number;
  dueLabel: string;
  insight?: number;
  trend?: number;
};

const schema = {
  type: "OBJECT",
  required: ["items"],
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["kind", "title", "detail", "priority", "dueLabel"],
        properties: {
          kind: { type: "STRING", enum: ["operacional", "conteudo", "reputacao"] },
          title: { type: "STRING" },
          detail: { type: "STRING" },
          priority: { type: "INTEGER" },
          dueLabel: { type: "STRING" },
          insight: { type: "INTEGER" },
          trend: { type: "INTEGER" },
        },
      },
    },
  },
};

export const plan = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "maya", task: "Montando o plano da semana" });
    try {
      const { business, insights, trends, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const activeTrends = trends
        .filter((t) => t.status === "ativa")
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      const topInsights = [...insights].sort((a, b) => b.severity - a.severity).slice(0, 7);
      // Playbook enxuto para planejar: reputação, frequência/horário e CTA.
      const playbook = playbookBlock(
        selectPrinciples({
          format: "plano",
          goal: goalFromText(business.goal),
          insightKind: topInsights[0]?.kind,
          focus: ["reputacao_resposta", "horario_frequencia", "cta"],
          max: 5,
        }),
        850,
        "cite o id no detail da ação que o aplicar",
      );
      let items: Array<{
        kind: PlanItem["kind"];
        title: string;
        detail: string;
        priority: number;
        dueLabel: string;
        insightId?: Id<"insights">;
        trendId?: Id<"trends">;
      }> = [];
      let llmOk = false;
      if (hasGemini()) {
        try {
          const out = await geminiJson<{ items: PlanItem[] }>({
            system: `Você é Maya, gerente geral do ${business.name}. O dono tem POUCO tempo. Monte o plano desta semana com 5 a 8 ações priorizadas (priority 1–5, 5 = fazer hoje), misturando: operacional (o que mudar na cozinha/entrega/atendimento para corrigir os gaps — concreto, barato, com dono claro), reputacao (responder avaliações, pedir avaliação para clientes satisfeitos) e conteudo (posts a partir das tendências e forças). Cada ação: title até 70 caracteres no imperativo, detail com o passo a passo em até 2 frases e o resultado esperado, dueLabel curto e realista a partir de "hoje" informado ("hoje", "até sexta", "esta semana"); mudança de cardápio nunca é para o mesmo dia. Ligue cada ação ao índice do insight e/ou da tendência que a motivou. Objetivo do dono: ${business.goal}. Ações de conteúdo NÃO podem pressupor desconto, cupom ou brinde: se uma oferta fizer sentido, crie antes uma ação operacional para o dono decidir a oferta (a menos que já exista nas ofertas vigentes). Use o playbook abaixo para justificar a prioridade: quando uma ação aplicar um princípio, termine o detail com "(princípio: <id>)".
${playbook}${knowledgeBlock(knowledge)}`,
            parts: [
              {
                text: JSON.stringify({
                  hoje: new Date().toLocaleString("pt-BR", {
                    timeZone: "America/Sao_Paulo",
                    weekday: "long",
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                  insights: topInsights.map((i, n) => ({ n, tipo: i.kind, titulo: i.title, detalhe: i.detail, metrica: i.metric })),
                  tendencias: activeTrends.map((t, n) => ({
                    n,
                    assunto: t.label,
                    angulo: t.angle,
                    prazo: new Date(t.deadline).toISOString(),
                    score: t.score,
                  })),
                }),
              },
            ],
            schema,
            temperature: 0.3,
          });
          items = out.items.slice(0, 8).map((i) => ({
            kind: i.kind,
            title: cut(i.title, 90),
            detail: humanizePrinciple(cut(i.detail, 400)),
            priority: Math.min(5, Math.max(1, Math.round(i.priority))),
            dueLabel: cut(i.dueLabel, 30) || "esta semana",
            insightId: typeof i.insight === "number" ? topInsights[i.insight]?._id : undefined,
            trendId: typeof i.trend === "number" ? activeTrends[i.trend]?._id : undefined,
          }));
          llmOk = items.length > 0;
        } catch (error) {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: `LLM indisponível (${(error as Error).message.slice(0, 120)}) — usando modo determinístico`,
          });
        }
      }
      if (!llmOk) {
        items = [
          ...topInsights
            .filter((i) => i.kind === "gap" || i.kind === "ameaca")
            .slice(0, 3)
            .map((i) => ({
              kind: "operacional" as const,
              title: `Atacar: ${i.title}`,
              detail: i.detail,
              priority: i.severity,
              dueLabel: "esta semana",
              insightId: i._id,
            })),
          {
            kind: "reputacao" as const,
            title: "Aprovar respostas às avaliações negativas",
            detail: `A Lia deixou rascunhos na aba Escuta — revise e aprove (princípio: ${principleById("responder_avaliacao")?.nome ?? "responder avaliações"}).`,
            priority: 4,
            dueLabel: "hoje",
          },
          ...activeTrends.slice(0, 2).map((t) => ({
            kind: "conteudo" as const,
            title: `Post: ${t.label}`,
            detail: t.angle,
            priority: 3,
            dueLabel: new Date(t.deadline).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
            trendId: t._id,
          })),
        ];
      }
      await ctx.runMutation(internal.actions.replace, { businessId, items });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `${items.length} ações priorizadas` });
      return items.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});

/** Ciclo completo: escutar → mercado → diagnóstico → tendências → plano → primeiro roteiro. */
export const cycle = internalAction({
  args: { businessId: v.id("businesses"), withPost: v.optional(v.boolean()) },
  handler: async (ctx, { businessId, withPost }) => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "maya",
      task: "Coordenando o ciclo semanal dos agentes",
    });
    const step = async (label: string, fn: () => Promise<unknown>) => {
      await ctx.runMutation(internal.runs.log, { runId, line: `→ ${label}` });
      try {
        await fn();
      } catch (error) {
        await ctx.runMutation(internal.runs.log, { runId, line: `✗ ${label}: ${(error as Error).message}` });
      }
    };
    await step("Lia escuta os canais", () => ctx.runAction(internal.lia.run, { businessId }));
    await step("Theo pesquisa concorrentes", () => ctx.runAction(internal.theo.run, { businessId }));
    await step("Davi diagnostica", () => ctx.runAction(internal.davi.run, { businessId }));
    await step("Radar varre tendências", () => ctx.runAction(internal.radar.run, { businessId }));
    await step("Maya prioriza o plano", () => ctx.runAction(internal.maya.plan, { businessId }));
    if (withPost !== false) {
      const { trends, media }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const top = trends.filter((t) => t.status === "ativa").sort((a, b) => b.score - a.score)[0];
      if (top && media.some((m) => m.status === "pronto")) {
        await step(`Nina roteiriza "${top.label}"`, () => ctx.runAction(internal.nina.generate, { businessId, trendId: top._id }));
      } else {
        await ctx.runMutation(internal.runs.log, { runId, line: "Nina aguardando mídia na biblioteca para roteirizar" });
      }
    }
    await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Ciclo concluído — veja o plano da semana" });
  },
});

export const startCycle = mutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    // Trava: um ciclo por vez (o ciclo leva ~2 min; cliques repetidos não duplicam custo nem posts).
    const recent = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    if (recent.some((r) => r.agent === "maya" && r.status === "rodando" && r.task.startsWith("Coordenando"))) {
      throw new ConvexError("Os agentes já estão trabalhando — acompanhe no escritório virtual.");
    }
    await consumeBudget(ctx, 10);
    await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId });
  },
});

/** Dispara um agente isolado pela UI. */
export const runAgent = mutation({
  args: {
    businessId: v.id("businesses"),
    agent: v.union(v.literal("lia"), v.literal("theo"), v.literal("davi"), v.literal("radar"), v.literal("maya")),
  },
  handler: async (ctx, { businessId, agent }) => {
    const recent = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    if (recent.some((r) => r.agent === agent && r.status === "rodando")) throw new ConvexError("Esse agente já está trabalhando.");
    await consumeBudget(ctx, 2);
    const fn = {
      lia: internal.lia.run,
      theo: internal.theo.run,
      davi: internal.davi.run,
      radar: internal.radar.run,
      maya: internal.maya.plan,
    }[agent];
    await ctx.scheduler.runAfter(0, fn, { businessId });
  },
});

/** Troca "(princípio: id_tecnico)" pelo nome legível; remove ids desconhecidos. */
function humanizePrinciple(detail: string): string {
  return detail.replace(/\s*\(princípio:\s*([a-z0-9_]+)\)/gi, (_m, id: string) => {
    const p = principleById(id);
    return p ? ` (princípio: ${p.nome})` : "";
  });
}
