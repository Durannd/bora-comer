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
import { isFoodNiche } from "./lib/niche";
import { cut } from "./lib/text";
import { trendExpired } from "./lib/trendJudge";
import { guardPlanItem, type GuardInfo } from "./lib/guards";
import { profileTextOf } from "./lib/instagram";
import { diaryContextBlock, guardSoldOut, usesDiary } from "./lib/diary";
import type { DossieResult } from "./dossie";
import { ETAPAS, nurtureSeries, type Etapa } from "./lib/nurture";
import { brtIso } from "./lib/copilot";
import { etapaValidator } from "./schema";

/** Título "Série n/4 · …" → etapa do funil (a trava pode reescrever o resto do título, nunca o prefixo). */
function etapaOfTitle(title: string): Etapa | undefined {
  const n = /^Série (\d)\/4/.exec(title)?.[1];
  return n ? ETAPAS[Number(n) - 1] : undefined;
}

/** Série de nutrição da semana (4 ações de conteúdo, uma por etapa), já no formato do plano. */
function seriesItems(dossie: DossieResult, business: { name: string; menuHighlights: string[]; niche?: string }) {
  return nurtureSeries(dossie, business).map((s) => ({
    kind: s.kind,
    title: s.title,
    detail: s.detail,
    priority: s.priority,
    dueLabel: s.dueLabel,
    steps: normalizeSteps(s.steps, "conteudo"),
    estMinutes: s.estMinutes,
    why: s.why,
    expectedImpact: s.expectedImpact,
    delegateTo: "nina" as DelegateAgent | null,
  }));
}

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
  // userId: quem pediu o plano (o diário de hoje dele entra no "Contexto do dia"; na demo, sem ele, nada).
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")) },
  handler: async (ctx, { businessId, userId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "maya", task: "Montando o plano da semana" });
    try {
      const { business, insights, trends, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const activeTrends = trends
        .filter((t) => t.status === "ativa" && !trendExpired(t, Date.now()))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      const topInsights = [...insights].sort((a, b) => b.severity - a.severity).slice(0, 7);
      // O plano é do negócio todo: o diário de um convidado da demo (privado dele) não entra no plano de todos.
      const read = await ctx.runQuery(internal.diary.forEngine, { businessId, userId });
      const diary = read.guestUserId ? { count: 0, tags: { disponivel: [], acabou: [], eventos: [] }, summary: "" } : read;
      if (diary.count) await ctx.runMutation(internal.runs.log, { runId, line: `Diário de hoje: ${cut(diary.summary, 140)}` });
      const diaryBlock = diaryContextBlock(diary.tags, business.niche);
      // Dossiê: Instagram, IA, concorrentes, avaliações, tendências e cliques num texto só.
      const dossie: DossieResult = await ctx.runQuery(internal.dossie.get, { businessId });
      // Playbook enxuto para planejar: reputação, frequência/horário e CTA.
      const food = isFoodNiche(business.niche);
      const playbook = playbookBlock(
        selectPrinciples({
          format: "plano",
          niche: business.niche,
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
            system: `Você é Maya, gerente geral do ${business.name}. O dono tem POUCO tempo. Monte o plano desta semana com 5 a 8 ações priorizadas (priority 1 a 5, 5 = fazer hoje), misturando: operacional (o que mudar na ${food ? "cozinha" : "operação"}/entrega/atendimento para corrigir os pontos fracos: concreto, barato, com dono claro), reputacao (responder avaliações, pedir avaliação para clientes satisfeitos) e conteudo (posts a partir das tendências e forças). Cada ação: title até 70 caracteres no imperativo, detail com o passo a passo em até 2 frases e o resultado esperado, dueLabel curto e realista a partir de "hoje" informado ("hoje", "até sexta", "esta semana"); mudança de ${food ? "cardápio" : "produto, serviço ou processo"} nunca é para o mesmo dia. Também: steps = 2 a 4 passos concretos e curtos (até 12 palavras); minutos = tempo do dono; porque = 1 frase com o número real do insight (métrica/avaliações) ou da tendência; impacto = resultado esperado em 1 frase curta, sem inventar números; agente = quem pode fazer por ele (nina p/ conteúdo, lia p/ respostas, vera p/ visibilidade em IA, nenhum se for operação do dono). Ligue cada ação ao índice do insight e/ou da tendência que a motivou. Objetivo do dono: ${business.goal}. Tom: descreva o que os clientes disseram, com contagem ("4 de 9 avaliações citam…"), sem julgar pessoas (nada de "péssimo", "descaso", "culpa da ${food ? "cozinha" : "equipe"}") e sem causalidade sem dado. Ações de conteúdo NÃO podem pressupor desconto, cupom ou brinde: se uma oferta fizer sentido, crie antes uma ação operacional para o dono decidir a oferta (a menos que já exista nas ofertas vigentes). Use o playbook abaixo para justificar a prioridade: quando uma ação aplicar um princípio, termine o detail com "(princípio: <id>)". Português simples para o dono: copie as métricas como vieram (não recalcule porcentagens) e nunca use jargão como "share", "share negativo", "lift" ou "ratio" (diga "das reclamações", "acima da média").
A série de nutrição dos seguidores (4 posts: descoberta, educação, prova social, oferta) já entra no plano à parte: gere no máximo 2 ações de conteudo fora dela. Use o DOSSIÊ para priorizar e cite os fatos dele no porque (copie o texto do fato; não invente número).
DOSSIÊ:
${dossie.texto || "sem dados ainda"}
${playbook}${knowledgeBlock(knowledge)}${diaryBlock ? `\n${diaryBlock}\nUse o contexto do dia nas ações de conteúdo de hoje: destaque o que está disponível e adapte o ângulo ao evento/clima; o que acabou só aparece numa ação operacional de repor.` : ""}`,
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
                    prazo: brtIso(t.deadline), // M9: horário de Brasília (UTC virava o dia seguinte)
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
        } catch {
          await ctx.runMutation(internal.runs.log, {
            runId,
            line: "A IA não respondeu agora; segui com o modo básico (sem IA)",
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
            detail: `A Lia deixou rascunhos na tela Avaliações. Revise e aprove (princípio: ${principleById("responder_avaliacao")?.nome ?? "responder avaliações"}).`,
            priority: 4,
            dueLabel: "hoje",
            steps: normalizeSteps([], "reputacao"),
            estMinutes: 15,
            why: "Avaliação negativa sem resposta pesa para quem está decidindo onde pedir",
            expectedImpact: "Cliente insatisfeito vê que você ouviu, e quem lê as avaliações também",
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
            why: `Assunto em alta agora, vale até ${new Date(t.deadline).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
            expectedImpact: "Post no assunto do momento, com a sua mídia real",
            delegateTo: "nina" as const,
          })),
        ];
      }
      // Nutrição dos seguidores: a série da semana entra sempre (actions.replace apaga o plano aberto anterior).
      items = [...items.filter((i) => !etapaOfTitle(i.title)), ...seriesItems(dossie, business)];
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
      // Trava do diário: conteúdo/reputação nunca promove o que o dono disse que acabou hoje.
      let soldOut = 0;
      items = guarded.map((item) => {
        const out = guardSoldOut(item, diary.tags.acabou, diary.tags.disponivel);
        if (out.flagged.length) soldOut++;
        return out.item;
      });
      if (soldOut) {
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Trava do diário: ${soldOut} ${soldOut === 1 ? "ação citava" : "ações citavam"} item que acabou hoje`,
        });
      }
      if (adjusted) {
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `Trava: ${adjusted} ${adjusted === 1 ? "ação ajustada" : "ações ajustadas"} (promessa fora das ofertas ou tom)`,
        });
      }
      await ctx.runMutation(internal.actions.replace, { businessId, items });
      await ctx.runMutation(internal.maya.markEtapas, { businessId });
      if (diary.count) {
        const titles = items
          .filter((i) => i.kind !== "operacional" && usesDiary(`${i.title} ${i.detail} ${i.why}`, diary.tags))
          .map((i) => i.title);
        if (titles.length) await ctx.runMutation(internal.maya.markUsedDiary, { businessId, titles });
      }
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `${items.length} ações priorizadas` });
      return items.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});

/** Nome da execução do ciclo: a trava de "um ciclo por vez" (startCycle) procura por ele. */
const CYCLE_TASK = "Organizando a semana dos agentes";

/** Ciclo completo: escutar → mercado → diagnóstico → tendências → plano → primeiro roteiro. */
export const cycle = internalAction({
  args: { businessId: v.id("businesses"), withPost: v.optional(v.boolean()), userId: v.optional(v.id("users")) },
  handler: async (ctx, { businessId, withPost, userId }) => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "maya",
      task: CYCLE_TASK,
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
    // Vera só agenda a medição (roda em paralelo, com o orçamento do negócio) se a última tiver mais de 6 dias.
    await step("Vera confere a visibilidade em IA", async () => {
      const started = await ctx.runMutation(internal.vera.startForCycle, { businessId });
      if (!started) await ctx.runMutation(internal.runs.log, { runId, line: "Vera: medição recente (ou IA não configurada), fica para depois" });
    });
    await step("Davi diagnostica", () => ctx.runAction(internal.davi.run, { businessId }));
    await step("Radar varre tendências", () => ctx.runAction(internal.radar.run, { businessId }));
    await step("Maya prioriza o plano", () => ctx.runAction(internal.maya.plan, { businessId, userId }));
    if (withPost !== false) {
      const { trends, media }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const top = trends.filter((t) => t.status === "ativa" && !trendExpired(t, Date.now())).sort((a, b) => b.score - a.score)[0];
      if (top && media.some((m) => m.status === "pronto")) {
        await step(`Nina roteiriza "${top.label}"`, () => ctx.runAction(internal.nina.generate, { businessId, trendId: top._id, userId }));
      } else {
        await ctx.runMutation(internal.runs.log, { runId, line: "Nina aguardando mídia na biblioteca para roteirizar" });
      }
    }
    await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Tudo atualizado. Veja o plano da semana" });
  },
});

export const startCycle = tenantMutation({
  perm: "agentes_rodar",
  args: {},
  handler: async (ctx, { businessId }) => {
    // Trava: um ciclo por vez (o ciclo leva ~2 min; cliques repetidos não duplicam custo nem posts).
    const recent = await ctx.db
      .query("agentRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(40);
    if (recent.some((r) => r.agent === "maya" && r.status === "rodando" && r.task === CYCLE_TASK)) {
      throw new ConvexError("Os agentes já estão trabalhando. Acompanhe no escritório virtual.");
    }
    await consumeBudget(ctx, businessId, 10);
    await ctx.scheduler.runAfter(0, internal.maya.cycle, { businessId, userId: ctx.tenant.userId });
  },
});

/** Dispara um agente isolado pela UI. */
const agentArg = v.union(v.literal("lia"), v.literal("theo"), v.literal("davi"), v.literal("radar"), v.literal("maya"));
type SoloAgent = "lia" | "theo" | "davi" | "radar" | "maya";

async function runSoloAgent(ctx: MutationCtx, businessId: Id<"businesses">, agent: SoloAgent, userId?: Id<"users">): Promise<void> {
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
    // A Maya lê o diário de hoje de quem pediu; os outros agentes não usam o diário.
    await ctx.scheduler.runAfter(0, fn, agent === "maya" && userId ? { businessId, userId } : { businessId });
  }
}

export const runAgent = tenantMutation({
  perm: "agentes_rodar",
  args: { agent: agentArg },
  handler: async (ctx, { businessId, agent }) => runSoloAgent(ctx, businessId, agent, ctx.tenant.userId),
});

/** Marca "baseado no diário de hoje" nas ações recém-criadas que usam o que o dono anotou. */
export const markUsedDiary = internalMutation({
  args: { businessId: v.id("businesses"), titles: v.array(v.string()) },
  handler: async (ctx, { businessId, titles }) => {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const since = Date.now() - 10 * 60000;
    for (const a of rows)
      if (a.status === "aberta" && a.createdAt >= since && titles.includes(a.title)) await ctx.db.patch(a._id, { usedDiary: true });
  },
});

/** Marca a etapa do funil nas ações abertas da série ("Série n/4 · …"). */
export const markEtapas = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const a of rows) {
      const etapa = etapaOfTitle(a.title);
      if (a.status === "aberta" && etapa && a.etapa !== etapa) await ctx.db.patch(a._id, { etapa });
    }
  },
});

/** Só a série de nutrição (botão em Tendências): troca a série aberta sem mexer no resto do plano. */
export const replaceSeries = internalMutation({
  args: {
    businessId: v.id("businesses"),
    items: v.array(
      v.object({
        etapa: etapaValidator,
        title: v.string(),
        detail: v.string(),
        priority: v.number(),
        dueLabel: v.string(),
        steps: v.array(v.object({ text: v.string(), done: v.boolean() })),
        estMinutes: v.number(),
        why: v.string(),
        expectedImpact: v.string(),
        guard: v.optional(v.object({ flags: v.array(v.string()), fix: v.string() })),
      }),
    ),
  },
  handler: async (ctx, { businessId, items }) => {
    const rows = await ctx.db
      .query("actions")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    for (const a of rows) if (a.status === "aberta" && !a.workOrderId && (a.etapa || etapaOfTitle(a.title))) await ctx.db.delete(a._id);
    const now = Date.now();
    for (const item of items)
      await ctx.db.insert("actions", { businessId, kind: "conteudo", ...item, delegateTo: "nina", status: "aberta", createdAt: now });
    return items.length;
  },
});

/** Monta a série da semana a partir do dossiê (sem LLM: barato e sem número inventado). */
export const nurture = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "maya", task: "Montando os posts da semana para quem já segue você" });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const dossie: DossieResult = await ctx.runQuery(internal.dossie.get, { businessId });
      const profileText = profileTextOf(business, knowledge);
      const items = seriesItems(dossie, business).map((i) => {
        const out = guardPlanItem(i, { profileText });
        const g = out.item;
        return {
          etapa: etapaOfTitle(i.title)!,
          title: g.title,
          detail: g.detail,
          priority: g.priority,
          dueLabel: g.dueLabel,
          steps: g.steps,
          estMinutes: g.estMinutes,
          why: g.why,
          expectedImpact: g.expectedImpact,
          ...(g.guard ? { guard: g.guard } : {}),
        };
      });
      const n = await ctx.runMutation(internal.maya.replaceSeries, { businessId, items });
      await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `Série de ${n} posts no plano (descoberta → oferta)` });
      return n;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});

export const startNurture = tenantMutation({
  perm: "agentes_rodar",
  args: {},
  handler: async (ctx, { businessId }) => {
    await consumeBudget(ctx, businessId, 1);
    await ctx.scheduler.runAfter(0, internal.maya.nurture, { businessId });
  },
});

/** "Fazer por mim" (actions.delegate) já verificou o tenant. */
export const runAgentInternal = internalMutation({
  args: { businessId: v.id("businesses"), agent: agentArg },
  handler: async (ctx, { businessId, agent }) => runSoloAgent(ctx, businessId, agent),
});
