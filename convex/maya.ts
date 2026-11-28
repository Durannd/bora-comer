// Maya · Orquestradora: roda o ciclo dos agentes e monta o plano da semana.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { geminiJson, hasGemini } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { tenantMutation } from "./lib/tenancy";
import { knowledgeBlock } from "./lib/learning";
import { clampMinutes, ensureMetric, ensureWhy, normalizeSteps, parseDelegate, type DelegateAgent, type PlanStep } from "./lib/plan";
import { goalFromText, humanizePrinciple, playbookBlock, principleById, selectPrinciples } from "./lib/playbook";
import { cut } from "./lib/text";
import { guardPlanItem, type GuardInfo } from "./lib/guards";
import { profileTextOf } from "./lib/instagram";

type PlanItem = {
  kind: "operacional" | "conteudo" | "reputacao";
  title: string;
  detail: string;
  priority: number;
  dueLabel: string;
  insight?: number;
  trend?: number;
  steps?: string[];
  minutos?: number;
  porque?: string;
  impacto?: string;
  agente?: string;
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
          steps: { type: "ARRAY", items: { type: "STRING" } },
          minutos: { type: "INTEGER" },
          porque: { type: "STRING" },
          impacto: { type: "STRING" },
          agente: { type: "STRING", enum: ["nina", "lia", "davi", "theo", "radar", "vera", "nenhum"] },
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
        steps: PlanStep[];
        estMinutes: number;
        why: string;
        expectedImpact: string;
        delegateTo: DelegateAgent | null;
        guard?: GuardInfo;
      }> = [];
      let llmOk = false;
      if (hasGemini()) {
        try {
          const out = await geminiJson<{ items: PlanItem[] }>({
            system: `Você é Maya, gerente geral do ${business.name}. O dono tem POUCO tempo. Monte o plano desta semana com 5 a 8 ações priorizadas (priority 1–5, 5 = fazer hoje), misturando: operacional (o que mudar na cozinha/entrega/atendimento para corrigir os gaps — concreto, barato, com dono claro), reputacao (responder avaliações, pedir avaliação para clientes satisfeitos) e conteudo (posts a partir das tendências e forças). Cada ação: title até 70 caracteres no imperativo, detail com o passo a passo em até 2 frases e o resultado esperado, dueLabel curto e realista a partir de "hoje" informado ("hoje", "até sexta", "esta semana"); mudança de cardápio nunca é para o mesmo dia. Também: steps = 2 a 4 passos concretos e curtos (até 12 palavras); minutos = tempo do dono; porque = 1 frase com o número real do insight (métrica/avaliações) ou da tendência; impacto = resultado esperado em 1 frase curta, sem inventar números; agente = quem pode fazer por ele (nina p/ conteúdo, lia p/ respostas, vera p/ visibilidade em IA, nenhum se for operação do dono). Ligue cada ação ao índice do insight e/ou da tendência que a motivou. Objetivo do dono: ${business.goal}. Tom: descreva o que os clientes disseram, com contagem ("4 de 9 avaliações citam…"), sem julgar pessoas (nada de "péssimo", "descaso", "culpa da cozinha") e sem causalidade sem dado. Ações de conteúdo NÃO podem pressupor desconto, cupom ou brinde: se uma oferta fizer sentido, crie antes uma ação operacional para o dono decidir a oferta (a menos que já exista nas ofertas vigentes). Use o playbook abaixo para justificar a prioridade: quando uma ação aplicar um princípio, termine o detail com "(princípio: <id>)". Português simples para o dono: copie as métricas como vieram (não recalcule porcentagens) e nunca use jargão como "share", "share negativo", "lift" ou "ratio" (diga "das reclamações", "acima da média").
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
                  insights: topInsights.map((i, n) => ({
                    n,
                    tipo: i.kind,
                    titulo: i.title,
                    detalhe: i.detail,
                    metrica: i.metric,
                    avaliacoes: i.evidence.length,
                  })),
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
            maxOutputTokens: 6000,
          });
          items = out.items.slice(0, 8).map((i) => {
            const insight = typeof i.insight === "number" ? topInsights[i.insight] : undefined;
            const trend = typeof i.trend === "number" ? activeTrends[i.trend] : undefined;
            return {
              kind: i.kind,
              title: cut(i.title, 90),
              detail: humanizePrinciple(cut(i.detail, 400), i.kind),
              priority: Math.min(5, Math.max(1, Math.round(i.priority))),
              dueLabel: cut(i.dueLabel, 30) || "esta semana",
              insightId: insight?._id,
              trendId: trend?._id,
              steps: normalizeSteps(i.steps, i.kind),
              estMinutes: clampMinutes(i.minutos, i.kind),
              why: cut(
                ensureWhy(ensureMetric(humanizePrinciple(i.porque ?? "", i.kind), insight?.metric), i.kind, {
                  metric: insight?.metric,
                  insightTitle: insight?.title,
                  trendLabel: trend?.label,
                }),
                220,
              ),
              expectedImpact: cut(i.impacto, 160),
              delegateTo: parseDelegate(i.agente, i.kind),
            };
          });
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
              steps: normalizeSteps([], "operacional"),
              estMinutes: 30,
              why: ensureWhy(ensureMetric(`${i.evidence.length} avaliações apontam o problema`, i.metric), "operacional", {
                metric: i.metric,
                insightTitle: i.title,
              }),
              expectedImpact: "Menos reclamações sobre isso nas próximas avaliações",
              delegateTo: null,
            })),
          {
            kind: "reputacao" as const,
            title: "Aprovar respostas às avaliações negativas",
            detail: `A Lia deixou rascunhos na aba Escuta — revise e aprove (princípio: ${principleById("responder_avaliacao")?.nome ?? "responder avaliações"}).`,
            priority: 4,
            dueLabel: "hoje",
            steps: normalizeSteps([], "reputacao"),
            estMinutes: 15,
            why: "Avaliação negativa sem resposta pesa para quem está decidindo onde pedir",
            expectedImpact: "Cliente insatisfeito vê que você ouviu — e quem lê as avaliações também",
            delegateTo: "lia" as const,
          },
          ...activeTrends.slice(0, 2).map((t) => ({
            kind: "conteudo" as const,
            title: `Post: ${t.label}`,
            detail: t.angle,
            priority: 3,
            dueLabel: new Date(t.deadline).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }),
            trendId: t._id,
            steps: normalizeSteps([], "conteudo"),
            estMinutes: 20,
            why: `Tendência com força ${Math.round(t.score * 100)}/100, vale até ${new Date(t.deadline).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
            expectedImpact: "Post no assunto do momento, com a sua mídia real",
            delegateTo: "nina" as const,
          })),
        ];
      }
      // Trava (LLM e determinístico): conteúdo/reputação não prometem o que o dono não cadastrou; tom sem acusação.
      const profileText = profileTextOf(business, knowledge);
      const guarded: typeof items = [];
      let adjusted = 0;
      for (const item of items) {
        const out = guardPlanItem(item, {
          profileText,
          trendLabel: activeTrends.find((t) => t._id === item.trendId)?.label,
          insightTitle: topInsights.find((i) => i._id === item.insightId)?.title,
        });
        if (out.guard) adjusted++;
        guarded.push(out.item);
        if (out.extra && !guarded.some((g) => g.title === out.extra!.title)) guarded.push({ ...out.extra, delegateTo: null });
      }
      items = guarded;
      if (adjusted) {
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Trava: ${adjusted} ${adjusted === 1 ? "ação ajustada" : "ações ajustadas"} (promessa fora das ofertas ou tom)`,
        });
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

export const startCycle = tenantMutation({
  args: {},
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
    await consumeBudget(ctx, businessId, 10);
    await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId });
  },
});

/** Dispara um agente isolado pela UI. */
const agentArg = v.union(v.literal("lia"), v.literal("theo"), v.literal("davi"), v.literal("radar"), v.literal("maya"));
type SoloAgent = "lia" | "theo" | "davi" | "radar" | "maya";

async function runSoloAgent(ctx: MutationCtx, businessId: Id<"businesses">, agent: SoloAgent): Promise<void> {
  {
    const recent = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    if (recent.some((r) => r.agent === agent && r.status === "rodando")) throw new ConvexError("Esse agente já está trabalhando.");
    await consumeBudget(ctx, businessId, 2);
    const fn = {
      lia: internal.lia.run,
      theo: internal.theo.run,
      davi: internal.davi.run,
      radar: internal.radar.run,
      maya: internal.maya.plan,
    }[agent];
    await ctx.scheduler.runAfter(0, fn, { businessId });
  }
}

export const runAgent = tenantMutation({
  args: { agent: agentArg },
  handler: async (ctx, { businessId, agent }) => runSoloAgent(ctx, businessId, agent),
});

/** "Fazer por mim" (actions.delegate) já verificou o tenant. */
export const runAgentInternal = internalMutation({
  args: { businessId: v.id("businesses"), agent: agentArg },
  handler: async (ctx, { businessId, agent }) => runSoloAgent(ctx, businessId, agent),
});
