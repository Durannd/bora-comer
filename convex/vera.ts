// Vera · Visibilidade (GEO/AEO): o negócio aparece quando alguém pergunta a uma IA onde comer, comprar ou ser atendido?
// Mede sem acesso ao site do cliente: pergunta ao Gemini com Google Search grounding (o que um
// consumidor veria), repete N vezes por prompt, extrai quem foi citado e por quais fontes, e
// transforma as lacunas em tarefas para os outros agentes.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { profileTextFor, type BusinessContext } from "./businesses";
import { isExampleRun } from "./lib/demoExamples";
import { geminiGrounded, geminiJson, hasGemini } from "./lib/gemini";
import { guardPlanItem, inventedPromises, type GuardablePlanItem } from "./lib/guards";
import { profileTextOf } from "./lib/instagram";
import { isServiceRule } from "./lib/serviceRule";
import { noDashes } from "./lib/writingStyle";
import { consumeBudget, libraryProblem, toUserError } from "./lib/protect";
import { docMutation, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";
import { isFoodNiche, offerNoun } from "./lib/niche";
import { cut, corta } from "./lib/text";
import { ensureWhy, normalizeSteps, parseDelegate, type DelegateAgent, type PlanKind } from "./lib/plan";
import { buildPrompts, domainKind, mentions, summarize, type PromptResult, type VisibilitySummary } from "./lib/visibility";
import { plural } from "../lib/plural";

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
/** `schedule: false`: quem chama roda a Vera (ex.: job do copiloto, que devolve o resultado na conversa). */
export async function startVisibility(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  { schedule = true }: { schedule?: boolean } = {},
): Promise<Id<"visibilityRuns">> {
  {
    const running = await ctx.db
      .query("visibilityRuns")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first();
    if (running?.status === "rodando" && running.createdAt > Date.now() - 10 * 60000) {
      throw new ConvexError("A Vera já está medindo. Acompanhe na tela.");
    }
    await consumeBudget(ctx, businessId, 12);
    const runId = await ctx.db.insert("visibilityRuns", {
      businessId,
      engine: `Gemini + Google Search (${process.env.GEMINI_SEARCH_MODEL || process.env.GEMINI_MODEL || "gemini-3.1-flash-lite"})`,
      status: "rodando",
      samplesPerPrompt: SAMPLES(),
      prompts: [],
      createdAt: Date.now(),
    });
    if (schedule) await ctx.scheduler.runAfter(0, internal.vera.run, { businessId, visibilityRunId: runId });
    return runId;
  }
}

export const start = tenantMutation({
  perm: "agentes_rodar",
  args: {},
  handler: async (ctx, { businessId }) => startVisibility(ctx, businessId),
});

/** "Fazer por mim" (actions.delegate) já verificou o tenant. */
export const startInternal = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => startVisibility(ctx, businessId),
});

/**
 * Ciclo da Maya: mede de novo só se a última medição pronta tiver mais de 6 dias (respeita a cota).
 * Agenda a Vera (não espera: o ciclo tem teto de tempo). Devolve false quando pulou.
 */
export const startForCycle = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<boolean> => {
    // Sem chave do Gemini a medição falharia de qualquer jeito: não gasta orçamento.
    if (!hasGemini()) return false;
    const runs = await latestData(ctx, businessId);
    if (runs.some((r) => r.status === "pronto" && r.createdAt > Date.now() - 6 * 86400000)) return false;
    await startVisibility(ctx, businessId);
    return true;
  },
});

/** Perguntas da última medição pronta em que a marca não apareceu (mais a pedida, se for uma delas). */
export const missingQuestions = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<string[]> => {
    const run = (await latestData(ctx, businessId)).find((r) => r.status === "pronto");
    if (!run) return [];
    return run.prompts.filter((p) => p.intent !== "marca" && p.samples.length && p.samples.every((s) => !s.mentioned)).map((p) => p.prompt);
  },
});

/** FAQ da casa (Vera → página pública): uma linha por pergunta; refazer só atualiza a resposta. */
export const upsertFaq = internalMutation({
  args: { businessId: v.id("businesses"), question: v.string(), answer: v.string(), postId: v.optional(v.id("posts")) },
  handler: async (ctx, { businessId, question, answer, postId }): Promise<Id<"faqEntries">> => {
    const rows = await ctx.db
      .query("faqEntries")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    const found = rows.find((r) => r.question.trim().toLowerCase() === question.trim().toLowerCase());
    // M4: a resposta vai para /n/[slug], llms.txt e JSON-LD: sem travessão.
    const patch = { answer: noDashes(answer), updatedAt: Date.now(), ...(postId ? { postId } : {}) };
    if (found) {
      // Resposta já publicada pelo dono não volta a rascunho sozinha: só ganha o post novo.
      await ctx.db.patch(found._id, found.status === "publicada" ? { updatedAt: patch.updatedAt, ...(postId ? { postId } : {}) } : patch);
      return found._id;
    }
    return ctx.db.insert("faqEntries", { businessId, question, source: "vera", status: "rascunho", ...patch });
  },
});

/** Resposta de FAQ sem IA: só fatos do perfil (bairro, pratos, como pedir). */
export function fallbackAnswer(business: Doc<"businesses">): string {
  const dishes = business.menuHighlights.slice(0, 3).join(", ");
  // M5: "Peça" só para comida.
  const food = isFoodNiche(business.niche);
  const how = business.ctas.whatsapp
    ? food
      ? "Peça pelo WhatsApp da casa"
      : "Fale com a gente pelo WhatsApp"
    : business.ctas.ifood && food
      ? "Peça pelo iFood"
      : "Venha conhecer";
  return `${business.name} é ${business.niche} no ${business.neighborhood}, ${business.city}.${dishes ? ` Destaques: ${dishes}.` : ""} ${how}.`;
}

/**
 * "Gerar conteúdo-resposta" (Visibilidade): pega uma pergunta em que a IA não cita a casa, escreve a
 * resposta só com fatos do perfil (vira FAQ em rascunho) e pede à Nina um post-resposta.
 */
/** Corpo compartilhado: a tela (tenantAction) e o copiloto/WhatsApp (internalAction) chamam o mesmo. */
// `charge`: a tela cobra aqui; o copiloto já cobrou ao confirmar (executeWrite) e não cobra de novo.
async function answerContentImpl(ctx: ActionCtx, businessId: Id<"businesses">, userId: Id<"users"> | undefined, question: string | undefined, charge: boolean): Promise<{ postId: Id<"posts">; faqId: Id<"faqEntries">; question: string }> {
    const missing: string[] = await ctx.runQuery(internal.vera.missingQuestions, { businessId });
    const asked = question?.trim().slice(0, 200);
    // Só perguntas medidas pela Vera (o FAQ vai para a página pública: texto livre do cliente não entra).
    const q = (asked && missing.find((m) => m.toLowerCase() === asked.toLowerCase())) || missing[0];
    if (!q) throw new ConvexError("A IA já cita a casa em todas as perguntas da última medição. Meça de novo para achar novas lacunas.");
    const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId, userId: userId }));
    if (problem) throw new ConvexError(problem);
    if (charge) await ctx.runMutation(internal.nina.chargeBudget, { businessId });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      let answer = fallbackAnswer(business);
      if (hasGemini()) {
        try {
          const out = await geminiJson<{ answer: string }>({
            system: `Você escreve a resposta oficial de ${business.name} para uma pergunta que clientes fazem a IAs. Responda em até 3 frases, em português simples, SOMENTE com os fatos fornecidos (perfil, pratos, CTAs e base de conhecimento). Cite o bairro e pelo menos um prato quando fizer sentido. Não invente horário, preço, prazo, desconto ou atributo (ex.: delivery) que não esteja nos fatos; se o fato não existir, diga como perguntar à casa.`,
            parts: [
              {
                text: JSON.stringify({
                  pergunta: q,
                  perfil: { nome: business.name, nicho: business.niche, bairro: business.neighborhood, cidade: business.city, pratos: business.menuHighlights, ctas: business.ctas },
                  // M3: a regra de atendimento (cortesia) não vai para o FAQ público.
                  conhecimento: knowledge.filter((k) => !isServiceRule(k)).slice(0, 20).map((k) => ({ tipo: k.kind, texto: cut(k.text, 200) })),
                }),
              },
            ],
            schema: { type: "OBJECT", required: ["answer"], properties: { answer: { type: "STRING" } } },
            temperature: 0.2,
          });
          // Mesma trava das ações: nada de oferta que o dono não cadastrou.
          if (out.answer && !inventedPromises(out.answer, profileTextOf(business, knowledge)).length) answer = cut(out.answer, 500);
        } catch {
          // Fica a resposta por regra.
        }
      }
      const faqId: Id<"faqEntries"> = await ctx.runMutation(internal.vera.upsertFaq, { businessId, question: q, answer });
      const postId: Id<"posts"> = await ctx.runAction(internal.nina.generate, {
        businessId,
        userId: userId,
        source: { kind: "vera", question: q },
        objetivo: `Responder a pergunta "${q}" com esta resposta da casa: ${answer}`,
      });
      await ctx.runMutation(internal.vera.upsertFaq, { businessId, question: q, answer, postId });
      return { postId, faqId, question: q };
    } catch (error) {
      throw toUserError(error, "Não deu para criar o post agora. Tente de novo em instantes.");
    }
}

export const answerContent = tenantAction({
  perm: "conteudo_criar",
  args: { question: v.optional(v.string()) },
  handler: async (ctx, { businessId, question }): Promise<{ postId: Id<"posts">; faqId: Id<"faqEntries">; question: string }> => answerContentImpl(ctx, businessId, ctx.tenant.userId, question, true),
});

/** Mesmo fluxo, chamado pelo copiloto (job): userId de quem pediu; o orçamento já saiu na confirmação. */
export const answerContentFor = internalAction({
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")), question: v.optional(v.string()) },
  handler: async (ctx, { businessId, userId, question }): Promise<{ postId: Id<"posts">; faqId: Id<"faqEntries">; question: string }> => answerContentImpl(ctx, businessId, userId, question, false),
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
    expectedImpact: "Mais chance de aparecer quando o cliente pergunta a uma IA onde ir",
    delegateTo: parseDelegate(rec.owner, kind),
  };
  const out = guardPlanItem(base, { profileText: await profileTextFor(ctx.db, run.businessId), agentName: "Vera" });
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
  perm: "acoes_gerir",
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
  const food = isFoodNiche(business.niche);
  const offer = offerNoun(business.niche);
  const discovery = summary.byIntent.find((i) => i.intent === "descoberta")?.rate ?? 0;
  const top = summary.shareOfVoice.filter((s) => !s.own).slice(0, 3);
  const lists = summary.topDomains.filter((d) => d.kind === "blog/lista" || d.kind === "guia/avaliações" || d.kind === "imprensa");
  if (discovery < 0.5)
    recs.push({
      title: "Completar o Perfil da Empresa no Google",
      detail: `Categoria principal "${business.niche}", bairro ${business.neighborhood}, horários, ${food ? "atributos (delivery, retirada) e cardápio com pratos e preços" : "atributos (agendamento, entrega, retirada) e produtos ou serviços com preços"}. É a fonte que o Gemini mais usa para local.`,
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
      detail: `${top.map((t) => t.name).join(", ") || "Concorrentes"} aparecem nessas fontes. O Theo encontra o autor e prepara um convite para ${food ? "provar a casa" : "conhecer a casa"}.`,
      owner: "theo",
      impact: 3,
      effort: 2,
    });
  if (recentReviews < 8)
    recs.push({
      title: `Pedir avaliações que citem o ${business.menuHighlights[0] ?? `${offer.singular} principal`} e o bairro`,
      detail: `Só ${plural(recentReviews, "avaliação", "avaliações")} nos últimos 30 dias. Recência e menções a ${offer.plural}/bairro alimentam as respostas de IA. A Lia manda o pedido a clientes satisfeitos (sem incentivo).`,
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
    title: `Responder avaliações citando ${offer.singular} e bairro`,
    detail: `Ex.: "Que bom que curtiu o ${business.menuHighlights[0] ?? `nosso ${food ? "prato" : "atendimento"}`} aqui no ${business.neighborhood}!". Reforça o que a IA associa à casa.`,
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
      task: "Perguntando às IAs quem elas indicam no bairro",
    });
    const log = (line: string) => ctx.runMutation(internal.runs.log, { runId, line });
    try {
      if (!hasGemini()) throw new Error("Configure GEMINI_API_KEY para medir a visibilidade em IA.");
      const { business, competitors, signals }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const specs = buildPrompts(business);
      const n = SAMPLES();
      const results: Array<PromptResult & { samples: Array<PromptResult["samples"][number] & { excerpt: string }> }> = [];
      let searchEntryPoint: string | undefined;
      // Motor: Gemini com busca do Google; se a cota de busca acabar, mede a "memória do modelo" (sem busca).
      let useSearch = true;
      try {
        await geminiGrounded(specs[0].prompt, 60000, true);
      } catch (error) {
        if (!/429|cota|quota|PERMISSION|403/i.test((error as Error).message)) throw error;
        useSearch = false;
        await log("Cota de busca do Google esgotada. Medindo o que o modelo sabe sem busca");
        await ctx.runMutation(internal.vera.patchRun, {
          visibilityRunId,
          patch: { engine: `Gemini sem busca. Memória do modelo (${process.env.GEMINI_MODEL || "gemini-3.1-flash-lite"})` },
        });
      }

      for (const spec of specs) {
        await log(`Pergunta: “${spec.prompt}” (${n}x)`);
        const answers = [];
        for (let i = 0; i < n; i++) answers.push(await geminiGrounded(spec.prompt, 60000, useSearch));
        searchEntryPoint ??= answers.find((a) => a.searchEntryPoint)?.searchEntryPoint;

        // Extração estruturada: quem foi citado, em que ordem e por quê.
        let extracted: Array<{
          index: number;
          position: number;
          recognized: boolean;
          restaurants: Array<{ name: string; reason: string }>;
        }> = [];
        try {
          const out = await geminiJson<{ samples: typeof extracted }>({
            system: `Extraia de cada resposta os estabelecimentos recomendados, na ordem em que aparecem, com o motivo citado (até 12 palavras). position = posição em que "${business.name}" aparece (1 = primeiro), ou 0 se não aparece. recognized = true SOMENTE se a resposta traz informação específica e verificável sobre "${business.name}" (endereço, ${offerNoun(business.niche).plural}, opiniões de clientes); false se diz não ter informações, confunde com outro lugar ou responde de forma genérica. Não invente estabelecimentos que não estão no texto.`,
            parts: [{ text: JSON.stringify(answers.map((a, index) => ({ index, resposta: cut(a.text, 3000) }))) }],
            schema: extractSchema,
            temperature: 0,
          });
          extracted = out.samples;
        } catch (error) {
          await log(`Extração falhou (${corta((error as Error).message, 80)}). Usando detecção por nome`);
        }
        const samples = answers.map((a, i) => {
          const ex = extracted.find((e) => e.index === i);
          // Na pergunta de marca o nome já está no prompt: conta só se a IA realmente reconhece o negócio.
          const mentioned =
            spec.intent === "marca"
              ? // Checagem contra a realidade: precisa citar um destaque real (prato, produto ou serviço) que não está na pergunta.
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
        const out = await geminiJson<{ items: Rec[] }>({
          system: `Você é Vera, especialista em fazer pequenos comércios do Brasil aparecerem nas buscas e nas respostas das IAs. O negócio NÃO tem acesso a mexer em site: recomende só ações fora do site (Perfil da Empresa no Google, avaliações e respostas, listas e blogs locais, imprensa, ${isFoodNiche(business.niche) ? "iFood/TripAdvisor/Instagram" : "Instagram e guias do segmento"} consistentes, vídeos curtos, YouTube Shorts). Gere de 4 a 6 ações concretas para ${business.name} (${business.niche}, ${business.neighborhood}, ${business.city}) com base na medição. owner: dono, lia (avaliações), theo (pesquisa/listas/parcerias), nina (conteúdo), maya (plano). impact e effort de 1 a 3. Nada de avaliações falsas, pagas ou incentivadas. Cite os concorrentes e fontes reais da medição quando ajudar.`,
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
        await log(`Recomendações por regra (${corta((error as Error).message, 80)})`);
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
