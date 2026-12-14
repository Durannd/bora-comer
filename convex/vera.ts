// Vera · Visibilidade (GEO/AEO): o negócio aparece quando alguém pergunta a uma IA o que contratar ou onde comprar?
// Mede sem acesso ao site do cliente: pergunta a uma IA com busca web (Gemini/Google Search quando
// configurado; Anthropic web search como alternativa), repete N vezes por prompt, extrai quem foi
// citado e por quais fontes, e transforma as lacunas em tarefas para os outros agentes.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { profileTextFor, type BusinessContext } from "./businesses";
import { isExampleRun } from "./lib/demoExamples";
import { hasLlmGrounded, llmGrounded, llmGroundedEngine, llmGroundedProvider, llmJson, type LlmProvider } from "./lib/llm";
import { guardPlanItem, type GuardablePlanItem } from "./lib/guards";
import { consumeBudget } from "./lib/protect";
import { docMutation, tenantMutation, tenantQuery } from "./lib/tenancy";
import { cut } from "./lib/text";
import { ensureWhy, normalizeSteps, parseDelegate, type DelegateAgent, type PlanKind } from "./lib/plan";
import { buildPrompts, domainKind, mentions, summarize, type PromptResult, type VisibilitySummary } from "./lib/visibility";
import { usesIfood, verticalProfile } from "./lib/vertical";

const SAMPLES = () => Math.min(5, Math.max(1, Number(process.env.VISIBILITY_SAMPLES ?? 2)));

export async function latestData(ctx: QueryCtx, businessId: Id<"businesses">) {
  return ctx.db
    .query("visibilityRuns")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(6);
}

export const latest = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => latestData(ctx, businessId),
});

/** Abre uma medição da Vera (trava de execução + orçamento do negócio). */
async function startVisibility(ctx: MutationCtx, businessId: Id<"businesses">): Promise<Id<"visibilityRuns">> {
  {
    const running = await ctx.db
      .query("visibilityRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first();
    if (running?.status === "rodando" && running.createdAt > Date.now() - 10 * 60000) {
      throw new ConvexError("A Vera já está medindo — acompanhe na tela.");
    }
    await consumeBudget(ctx, businessId, 12);
    const runId = await ctx.db.insert("visibilityRuns", {
      businessId,
      engine: llmGroundedEngine(true),
      status: "rodando",
      samplesPerPrompt: SAMPLES(),
      prompts: [],
      createdAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.vera.run, { businessId, visibilityRunId: runId });
    return runId;
  }
}

export const start = tenantMutation({
  args: {},
  handler: async (ctx, { businessId }) => startVisibility(ctx, businessId),
});

/** "Fazer por mim" (actions.delegate) já verificou o tenant. */
export const startInternal = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => startVisibility(ctx, businessId),
});

export const patchRun = internalMutation({
  args: {
    visibilityRunId: v.id("visibilityRuns"),
    patch: v.any(),
  },
  handler: async (ctx, { visibilityRunId, patch }) => ctx.db.patch(visibilityRunId, patch as Partial<Doc<"visibilityRuns">>),
});

/**
 * "Adicionar ao plano" (botão e copiloto): a recomendação da Vera vira ação da semana, com passos, motivo e
 * quem pode fazer. Passa pela MESMA trava das ações da Maya (promessa fora das ofertas, tom) antes de gravar.
 */
export async function insertVisibilityAction(ctx: MutationCtx, run: Doc<"visibilityRuns">, index: number): Promise<boolean> {
  const rec = run.recommendations?.[index];
  if (!rec || rec.addedToPlan) return false;
  const business = await ctx.db.get(run.businessId);
  const vertical = verticalProfile(business ?? {});
  const kind: PlanKind = rec.owner === "nina" ? "conteudo" : rec.owner === "lia" ? "reputacao" : "operacional";
  const score = typeof run.score === "number" ? Math.round(run.score) : null;
  const base: GuardablePlanItem & {
    kind: PlanKind;
    priority: number;
    dueLabel: string;
    estMinutes: number;
    delegateTo: DelegateAgent | null;
  } = {
    kind,
    title: rec.title,
    detail: `${rec.detail} (Visibilidade em IA)`,
    priority: Math.min(5, 2 + rec.impact),
    dueLabel: "esta semana",
    steps: normalizeSteps([], kind),
    estMinutes: Math.min(120, Math.max(10, rec.effort * 15)),
    why: isExampleRun(run)
      ? "Recomendação da medição de exemplo (demonstração)"
      : score !== null
        ? `Visibilidade em IA na última medição: ${score}/100`
        : "Recomendação da última medição de visibilidade em IA",
    expectedImpact: vertical.expectedImpact,
    delegateTo: parseDelegate(rec.owner, kind),
  };
  const out = guardPlanItem(base, {
    profileText: await profileTextFor(ctx.db, run.businessId),
    agentName: "Vera",
    itemSingular: vertical.itemSingular,
  });
  const now = Date.now();
  const rows = out.extra ? [out.item, { ...out.extra, delegateTo: null }] : [out.item];
  const open = out.extra
    ? await ctx.db
        .query("actions")
        .withIndex("by_business", (q) => q.eq("businessId", run.businessId))
        .collect()
    : [];
  for (const row of rows) {
    // A decisão "Decidir se vale oferecer …" não duplica se já estiver aberta no plano.
    if (row !== out.item && open.some((a) => a.status === "aberta" && a.title === row.title)) continue;
    await ctx.db.insert("actions", {
      businessId: run.businessId,
      ...row,
      why: ensureWhy(row.why, row.kind),
      status: "aberta",
      createdAt: now,
    });
  }
  const recommendations = run.recommendations!.map((r, i) => (i === index ? { ...r, addedToPlan: true } : r));
  await ctx.db.patch(run._id, { recommendations });
  return true;
}

export const addToPlan = docMutation(
  "visibilityRuns",
  "visibilityRunId",
)({
  args: { index: v.number() },
  handler: async (ctx, { index }) => {
    await insertVisibilityAction(ctx, ctx.doc, index);
  },
});

const extractSchema = {
  type: "OBJECT",
  required: ["samples"],
  properties: {
    samples: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["index", "position", "restaurants", "recognized"],
        properties: {
          index: { type: "INTEGER" },
          recognized: { type: "BOOLEAN" },
          position: { type: "INTEGER" },
          restaurants: {
            type: "ARRAY",
            items: { type: "OBJECT", required: ["name", "reason"], properties: { name: { type: "STRING" }, reason: { type: "STRING" } } },
          },
        },
      },
    },
  },
};

const recSchema = {
  type: "OBJECT",
  required: ["items"],
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["title", "detail", "owner", "impact", "effort"],
        properties: {
          title: { type: "STRING" },
          detail: { type: "STRING" },
          owner: { type: "STRING", enum: ["dono", "lia", "theo", "nina", "maya"] },
          impact: { type: "INTEGER" },
          effort: { type: "INTEGER" },
        },
      },
    },
  },
};

type Rec = { title: string; detail: string; owner: string; impact: number; effort: number };

/** Recomendações determinísticas (base e fallback) — todas executáveis SEM acesso ao site. */
export function ruleRecommendations(
  summary: Omit<VisibilitySummary, "topDomains"> & { topDomains: Array<{ domain: string; count: number; kind: string }> },
  business: Doc<"businesses">,
  recentReviews: number,
): Rec[] {
  const recs: Rec[] = [];
  const vertical = verticalProfile(business);
  const mainItem = business.menuHighlights[0] ?? vertical.mainItemFallback;
  const discovery = summary.byIntent.find((i) => i.intent === "descoberta")?.rate ?? 0;
  const top = summary.shareOfVoice.filter((s) => !s.own).slice(0, 3);
  const lists = summary.topDomains.filter((d) => d.kind === "blog/lista" || d.kind === "guia/avaliações" || d.kind === "imprensa");
  if (discovery < 0.5)
    recs.push({
      title: "Completar o Perfil da Empresa no Google",
      detail:
        vertical.type === "alimentacao"
          ? `Categoria principal "${business.niche}", bairro ${business.neighborhood}, horários, atributos (delivery, retirada) e cardápio com pratos e preços. É a fonte que o Gemini mais usa para local.`
          : vertical.type === "produtos_fisicos"
            ? `Categoria principal "${business.niche}", bairro ${business.neighborhood}, horários, entrega/retirada e catálogo com produtos e preços. É a fonte que o Gemini mais usa para local.`
            : `Categoria principal "${business.niche}", bairro ${business.neighborhood}, horários, área de atendimento e lista de serviços com preços ou faixa. É a fonte que o Gemini mais usa para local.`,
      owner: "dono",
      impact: 3,
      effort: 1,
    });
  if (lists.length)
    recs.push({
      title: `Entrar nas listas que a IA cita: ${lists
        .slice(0, 3)
        .map((d) => d.domain)
        .join(", ")}`,
      detail: `${top.map((t) => t.name).join(", ") || "Concorrentes"} aparecem nessas fontes. O Theo encontra o autor e prepara um convite para ${vertical.type === "servicos" ? "avaliar o serviço" : vertical.type === "produtos_fisicos" ? "conhecer a loja" : "provar a casa"}.`,
      owner: "theo",
      impact: 3,
      effort: 2,
    });
  if (recentReviews < 8)
    recs.push({
      title: `Pedir avaliações que citem ${mainItem} e o bairro`,
      detail: `Só ${recentReviews} avaliações nos últimos 30 dias. Recência e menções a ${vertical.itemPlural}/bairro alimentam as respostas de IA. A Lia manda o pedido a clientes satisfeitos (sem incentivo).`,
      owner: "lia",
      impact: 2,
      effort: 1,
    });
  if (summary.topDomains.some((d) => d.kind === "vídeo"))
    recs.push({
      title: "Publicar os Reels também como YouTube Shorts",
      detail: "YouTube aparece entre as fontes citadas. A Nina reaproveita os vídeos aprovados.",
      owner: "nina",
      impact: 2,
      effort: 1,
    });
  recs.push({
    title: `Responder avaliações citando ${vertical.itemSingular} e bairro`,
    detail: `Ex.: "Que bom que curtiu ${mainItem} aqui no ${business.neighborhood}!" — reforça o que a IA associa ao negócio.`,
    owner: "lia",
    impact: 1,
    effort: 1,
  });
  return recs.slice(0, 5);
}

export const run = internalAction({
  args: { businessId: v.id("businesses"), visibilityRunId: v.id("visibilityRuns") },
  handler: async (ctx, { businessId, visibilityRunId }) => {
    const runId: Id<"agentRuns"> = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "vera",
      task: "Perguntando às IAs sobre negócios do bairro",
    });
    const log = (line: string) => ctx.runMutation(internal.runs.log, { runId, line });
    try {
      if (!hasLlmGrounded()) throw new Error("Configure Anthropic ou Gemini para medir a visibilidade em IA.");
      const { business, competitors, signals }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const vertical = verticalProfile(business);
      const specs = buildPrompts(business);
      const n = SAMPLES();
      const results: Array<PromptResult & { samples: Array<PromptResult["samples"][number] & { excerpt: string }> }> = [];
      let searchEntryPoint: string | undefined;
      // Motor: Gemini com Google Search quando há Gemini; sem ele, Anthropic com web search.
      // Se a cota de busca acabar, mede a "memória do modelo" (sem ferramenta de busca).
      let useSearch = true;
      let groundedProvider: LlmProvider | null = llmGroundedProvider();
      try {
        const probe = await llmGrounded(specs[0].prompt, 60000, true);
        if (probe.provider) {
          groundedProvider = probe.provider;
          await ctx.runMutation(internal.vera.patchRun, { visibilityRunId, patch: { engine: llmGroundedEngine(true, groundedProvider) } });
        }
      } catch (error) {
        if (!/429|cota|quota|PERMISSION|403/i.test((error as Error).message)) throw error;
        useSearch = false;
        await log("Cota de busca web esgotada — medindo o que o modelo sabe sem busca");
        await ctx.runMutation(internal.vera.patchRun, {
          visibilityRunId,
          patch: { engine: llmGroundedEngine(false, groundedProvider) },
        });
      }

      for (const spec of specs) {
        await log(`Pergunta: “${spec.prompt}” (${n}x)`);
        const answers = [];
        for (let i = 0; i < n; i++) answers.push(await llmGrounded(spec.prompt, 60000, useSearch, groundedProvider ?? undefined));
        searchEntryPoint ??= answers.find((a) => a.searchEntryPoint)?.searchEntryPoint;

        // Extração estruturada: quem foi citado, em que ordem e por quê.
        let extracted: Array<{
          index: number;
          position: number;
          recognized: boolean;
          restaurants: Array<{ name: string; reason: string }>;
        }> = [];
        try {
          const out = await llmJson<{ samples: typeof extracted }>({
            system: `Extraia de cada resposta os negócios recomendados, na ordem em que aparecem, com o motivo citado (até 12 palavras). position = posição em que "${business.name}" aparece (1 = primeiro), ou 0 se não aparece. recognized = true SOMENTE se a resposta traz informação específica e verificável sobre "${business.name}" (endereço, ${vertical.itemPlural}, opiniões de clientes); false se diz não ter informações, confunde com outro lugar ou responde de forma genérica. Não invente negócios que não estão no texto.`,
            parts: [{ text: JSON.stringify(answers.map((a, index) => ({ index, resposta: cut(a.text, 3000) }))) }],
            schema: extractSchema,
            temperature: 0,
          });
          extracted = out.samples;
        } catch (error) {
          await log(`Extração falhou (${(error as Error).message.slice(0, 80)}) — usando detecção por nome`);
        }
        const samples = answers.map((a, i) => {
          const ex = extracted.find((e) => e.index === i);
          // Na pergunta de marca o nome já está no prompt: conta só se a IA realmente reconhece o negócio.
          const mentioned =
            spec.intent === "marca"
              ? // Checagem contra a realidade: precisa citar um item real do catálogo/serviços (que não está na pergunta).
                Boolean(ex?.recognized) && business.menuHighlights.some((dish) => mentions(a.text, dish))
              : mentions(a.text, business.name) || (ex?.position ?? 0) > 0;
          return {
            mentioned,
            position: mentioned ? Math.max(1, ex?.position ?? 1) : 0,
            restaurants: (ex?.restaurants ?? []).slice(0, 10).map((r) => ({ name: cut(r.name, 60), reason: cut(r.reason, 120) })),
            domains: [...new Set(a.sources.map((s) => (s.title || s.uri).replace(/^www\./, "").toLowerCase()))].slice(0, 10),
            excerpt: cut(a.text, 600),
          };
        });
        results.push({ ...spec, samples });
        await ctx.runMutation(internal.vera.patchRun, { visibilityRunId, patch: { prompts: results } });
        await log(`${samples.filter((s) => s.mentioned).length}/${n} respostas citaram ${business.name}`);
      }

      const summary = summarize(
        results,
        business.name,
        competitors.map((c) => c.name),
      );
      const topDomains = summary.topDomains.map((d) => ({ ...d, kind: domainKind(d.domain) }));
      const recentReviews = signals.filter((s) => !s.competitorId && s.kind === "review" && s.date > Date.now() - 30 * 86400000).length;
      let recommendations = ruleRecommendations({ ...summary, topDomains }, business, recentReviews);
      try {
        const out = await llmJson<{ items: Rec[] }>({
          system: `Você é Vera, especialista em visibilidade local em buscas e IAs (GEO/AEO) para pequenos negócios no Brasil. O negócio NÃO tem acesso a mexer em site: recomende só alavancas fora do site (Perfil da Empresa no Google, avaliações e respostas, listas e blogs locais, imprensa, ${usesIfood(business) ? "iFood/TripAdvisor/Instagram consistentes" : "Instagram, Reclame Aqui e guias locais consistentes"}, vídeos curtos, YouTube Shorts). Gere de 4 a 6 ações concretas para ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}) com base na medição. owner: dono, lia (avaliações), theo (pesquisa/listas/parcerias), nina (conteúdo), maya (plano). impact e effort de 1 a 3. Nada de avaliações falsas, pagas ou incentivadas. Cite os concorrentes e fontes reais da medição quando ajudar. ${vertical.forbiddenFoodNote}`,
          parts: [
            {
              text: JSON.stringify({
                score: summary.score,
                porIntencao: summary.byIntent,
                quemAparece: summary.shareOfVoice,
                fontesCitadas: topDomains,
                motivosDosConcorrentes: results.flatMap((r) => r.samples.flatMap((s) => s.restaurants.slice(0, 3))).slice(0, 25),
                avaliacoesUltimos30Dias: recentReviews,
                sugestoesBase: recommendations,
              }),
            },
          ],
          schema: recSchema,
          temperature: 0.3,
        });
        if (out.items.length >= 3)
          recommendations = out.items.slice(0, 6).map((r) => ({
            title: cut(r.title, 90),
            detail: cut(r.detail, 300),
            owner: r.owner,
            impact: Math.min(3, Math.max(1, r.impact)),
            effort: Math.min(3, Math.max(1, r.effort)),
          }));
      } catch (error) {
        await log(`Recomendações por regra (${(error as Error).message.slice(0, 80)})`);
      }

      await ctx.runMutation(internal.vera.patchRun, {
        visibilityRunId,
        patch: {
          status: "pronto",
          score: summary.score,
          brandRecognition: summary.brandRecognition,
          mentionRate: summary.mentionRate,
          interval: summary.interval,
          byIntent: summary.byIntent,
          shareOfVoice: summary.shareOfVoice,
          topDomains,
          recommendations,
          searchEntryPoint,
        },
      });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `Visibilidade ${summary.score}/100 · aparece em ${Math.round(summary.mentionRate * 100)}% das respostas`,
      });
    } catch (error) {
      const msg = (error as Error).message;
      await ctx.runMutation(internal.vera.patchRun, { visibilityRunId, patch: { status: "erro", error: msg } });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: msg });
    }
  },
});
