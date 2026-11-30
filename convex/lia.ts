// Lia · Escuta: classifica sentimento e temas de cada sinal e rascunha respostas.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { knowledgeBlock } from "./lib/learning";
import { internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, withFallback } from "./lib/gemini";
import { classifyHeuristic, heuristicReply, replyIssues, replyRules, reviewExcerpt, sanitizeReply, type ReplyInput } from "./lib/heuristics";
import { themeLabelLower, themePromptHint, themesForNiche } from "./lib/reviewThemes";
import { cut, stringList } from "./lib/text";
import { plural } from "../lib/plural";

// N15: os temas dependem do nicho (salão: resultado, agendamento…; loja: produto, troca…); comida: os de sempre.
const schemaFor = (themes: string[]) => ({
  type: "OBJECT",
  required: ["items"],
  properties: {
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["index", "sentiment", "themes"],
        properties: {
          index: { type: "INTEGER" },
          sentiment: { type: "STRING", enum: ["positivo", "neutro", "negativo"] },
          themes: { type: "ARRAY", items: { type: "STRING", enum: themes } },
          replyDraft: { type: "STRING" },
        },
      },
    },
  },
});

/** T8 (L13): a regra que acompanha o `trecho` de cada avaliação no pedido ao modelo. */
const EXCERPT_RULE =
  'Cada avaliação traz "trecho": o problema (ou o elogio) concreto que a pessoa escreveu. O replyDraft PRECISA citar esse ponto com as palavras dela (ex.: "o lanche que chegou frio", "a escova que não durou"), nunca só "sua experiência" ou "o ocorrido".';

type Business = BusinessContext["business"];
type DraftItem = { id: Id<"signals">; input: ReplyInput; draft: string };

/**
 * T8 (L13): rascunho que não cita o caso concreto (replyIssues) ganha UMA reescrita pedindo o trecho; se
 * ainda não citar, a reclamação cai no determinístico (que cita o trecho) e o elogio fica como está.
 */
async function ensureConcrete(business: Business, items: DraftItem[]): Promise<Map<Id<"signals">, string>> {
  const polish = { name: business.name, menu: business.menuHighlights };
  const flagged = items.filter((i) => i.draft && replyIssues(i.draft, i.input, polish).includes("sem_caso_concreto"));
  const out = new Map<Id<"signals">, string>();
  if (!flagged.length) return out;
  let redone = new Map<number, string>();
  try {
    const res = await geminiJson<{ items: Array<{ index: number; replyDraft: string }> }>({
      system: `Você é Lia, do negócio ${business.name} (${business.niche}, ${business.city}). Os rascunhos abaixo ficaram genéricos: reescreva cada um citando o "trecho" da avaliação com as palavras da pessoa. ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, niche: business.niche, name: business.name })}`,
      parts: [
        {
          text: JSON.stringify(
            flagged.map((f, index) => ({ index, nota: f.input.rating ?? null, texto: cut(f.input.text, 600), trecho: reviewExcerpt(f.input.text, f.input.themes), rascunho: f.draft })),
          ),
        },
      ],
      schema: {
        type: "OBJECT",
        required: ["items"],
        properties: {
          items: {
            type: "ARRAY",
            items: { type: "OBJECT", required: ["index", "replyDraft"], properties: { index: { type: "INTEGER" }, replyDraft: { type: "STRING" } } },
          },
        },
      },
      temperature: 0.3,
    });
    redone = new Map(res.items.filter((i) => flagged[i.index]).map((i) => [i.index, i.replyDraft]));
  } catch {
    // sem modelo: vale o determinístico abaixo
  }
  flagged.forEach((f, index) => {
    const again = sanitizeReply(cut(redone.get(index), 600), f.input, business.ctas.whatsapp, polish);
    if (again && !replyIssues(again, f.input, polish).includes("sem_caso_concreto")) out.set(f.id, again);
    else if (f.input.sentiment !== "positivo" && !(typeof f.input.rating === "number" && f.input.rating >= 4))
      out.set(f.id, heuristicReply(f.input, business.ctas.whatsapp));
  });
  return out;
}

export const run = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "lia",
      task: "Lendo avaliações, comentários e menções",
    });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      let processed = 0;
      let ownProcessed = 0;
      const themeList = themesForNiche(business.niche);
      for (let round = 0; round < 6; round++) {
        const batch: Doc<"signals">[] = await ctx.runQuery(internal.signals.pending, { businessId, limit: 25 });
        if (!batch.length) break;
        type Item = { id: Id<"signals">; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string };
        const heuristic = (): Item[] =>
          batch.map((s) => {
            const c = classifyHeuristic(s.text, s.rating, business.niche);
            const ownReview = !s.competitorId && s.kind === "review";
            return {
              id: s._id,
              ...c,
              replyDraft:
                ownReview && c.sentiment !== "positivo"
                  ? heuristicReply({ source: s.source, text: s.text, rating: s.rating, themes: c.themes, sentiment: c.sentiment }, business.ctas.whatsapp)
                  : undefined,
            };
          });
        const { value: items, usedLlm } = await withFallback<Item[]>(
          async () => {
            const out = await geminiJson<{
              items: Array<{ index: number; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string }>;
            }>({
              system: `Você é Lia, analista de escuta do negócio ${business.name} (${business.niche}, ${business.city}). Classifique cada sinal por sentimento e temas.${themePromptHint(business.niche)} Para avaliações e comentários do PRÓPRIO negócio (sem "concorrente": true) escreva replyDraft. ${EXCERPT_RULE} ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, niche: business.niche, name: business.name })}
Para concorrentes, sem replyDraft.${knowledgeBlock(knowledge, { serviceRules: true })}`,
              parts: [
                {
                  text: JSON.stringify(
                    batch.map((s, index) => ({
                      index,
                      fonte: s.source,
                      nota: s.rating ?? null,
                      texto: cut(s.text, 600),
                      concorrente: Boolean(s.competitorId),
                      ...(s.competitorId ? {} : { trecho: reviewExcerpt(s.text, classifyHeuristic(s.text, s.rating, business.niche).themes) }),
                    })),
                  ),
                },
              ],
              schema: schemaFor(themeList),
              temperature: 0.3,
            });
            const llmItems: Item[] = out.items
              .filter((i) => batch[i.index])
              .map((i) => ({
                id: batch[i.index]._id,
                sentiment: i.sentiment,
                themes: stringList(i.themes, 4, 30).filter((t) => themeList.includes(t)),
                replyDraft:
                  batch[i.index].competitorId || batch[i.index].kind === "mention"
                    ? undefined
                    : sanitizeReply(
                        cut(i.replyDraft, 600),
                        {
                          source: batch[i.index].source,
                          text: batch[i.index].text,
                          rating: batch[i.index].rating,
                          themes: i.themes,
                          sentiment: i.sentiment,
                        },
                        business.ctas.whatsapp,
                        { name: business.name, menu: business.menuHighlights },
                      ) || undefined,
              }));
            // T8 (L13): rascunho que não cita o caso concreto ganha uma reescrita (ou o determinístico).
            const fixes = await ensureConcrete(
              business,
              llmItems.flatMap((i) => {
                const s = batch.find((b) => b._id === i.id)!;
                return i.replyDraft
                  ? [{ id: i.id, draft: i.replyDraft, input: { source: s.source, text: s.text, rating: s.rating, themes: i.themes, sentiment: i.sentiment } }]
                  : [];
              }),
            );
            for (const i of llmItems) if (fixes.has(i.id)) i.replyDraft = fixes.get(i.id);
            // Sinais que o modelo pulou caem no classificador heurístico.
            const covered = new Set(llmItems.map((i) => i.id));
            return [...llmItems, ...heuristic().filter((h) => !covered.has(h.id))];
          },
          heuristic,
          (reason) => ctx.runMutation(internal.runs.log, { runId, line: reason }),
        );
        await ctx.runMutation(internal.signals.saveAnalysis, { items });
        processed += items.length;
        ownProcessed += batch.filter((b) => !b.competitorId).length;
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: `${processed} sinais classificados${usedLlm ? " (Gemini)" : " (heurística)"}`,
        });
      }
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: processed ? `${plural(ownProcessed, "avaliação ou comentário do seu negócio lido", "avaliações e comentários do seu negócio lidos")}` : "Nada novo para ler",
      });
      return processed;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});

/**
 * "Fazer por mim" da reputação: rascunha resposta para avaliações negativas do próprio negócio que já
 * foram lidas mas ficaram sem rascunho (o `run` só olha sinais novos). Mesmas regras e travas do `run`.
 */
export const draftPending = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const batch: Doc<"signals">[] = await ctx.runQuery(internal.signals.needingDraft, { businessId, limit: 20 });
    if (!batch.length) return 0;
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "lia", task: "Escrevendo as respostas que faltam" });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const input = (s: Doc<"signals">) => ({ source: s.source, text: s.text, rating: s.rating, themes: s.themes, sentiment: s.sentiment });
      const heuristic = () => batch.map((s) => ({ id: s._id, replyDraft: heuristicReply(input(s), business.ctas.whatsapp) }));
      const { value: drafts, usedLlm } = await withFallback(
        async () => {
          const out = await geminiJson<{ items: Array<{ index: number; replyDraft: string }> }>({
            system: `Você é Lia, do negócio ${business.name} (${business.niche}, ${business.city}). Para cada avaliação negativa do próprio negócio escreva replyDraft. ${EXCERPT_RULE} ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, niche: business.niche, name: business.name })}${knowledgeBlock(knowledge, { serviceRules: true })}`,
            parts: [{ text: JSON.stringify(
                  batch.map((s, index) => ({
                    index,
                    fonte: s.source,
                    nota: s.rating ?? null,
                    texto: cut(s.text, 600),
                    trecho: reviewExcerpt(s.text, s.themes),
                    ...(s.themes?.length ? { tema: s.themes.map(themeLabelLower).join(", ") } : {}),
                  })),
                ) }],
            schema: {
              type: "OBJECT",
              required: ["items"],
              properties: {
                items: {
                  type: "ARRAY",
                  items: { type: "OBJECT", required: ["index", "replyDraft"], properties: { index: { type: "INTEGER" }, replyDraft: { type: "STRING" } } },
                },
              },
            },
            temperature: 0.3,
          });
          const byIndex = new Map(out.items.filter((i) => batch[i.index]).map((i) => [i.index, i.replyDraft]));
          const drafted = batch.map((s, i) => ({
            id: s._id,
            replyDraft:
              sanitizeReply(cut(byIndex.get(i), 600), input(s), business.ctas.whatsapp, { name: business.name, menu: business.menuHighlights }) ||
              heuristicReply(input(s), business.ctas.whatsapp),
          }));
          // T8 (L13): sem o caso concreto, uma reescrita (ou o determinístico, que cita o trecho).
          const fixes = await ensureConcrete(
            business,
            drafted.map((d, i) => ({ id: d.id, draft: d.replyDraft, input: input(batch[i]) })),
          );
          return drafted.map((d) => (fixes.has(d.id) ? { ...d, replyDraft: fixes.get(d.id)! } : d));
        },
        heuristic,
        (reason) => ctx.runMutation(internal.runs.log, { runId, line: reason }),
      );
      await ctx.runMutation(internal.signals.saveDrafts, { items: drafts });
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `${drafts.length} ${drafts.length === 1 ? "rascunho pronto" : "rascunhos prontos"} para você aprovar${usedLlm ? "" : " (modo determinístico)"}`,
      });
      return drafts.length;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});
