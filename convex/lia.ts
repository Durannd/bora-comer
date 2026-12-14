// Lia · Escuta: classifica sentimento e temas de cada sinal e rascunha respostas.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { knowledgeBlock } from "./lib/learning";
import { internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { llmJson, llmLabel, withFallback } from "./lib/llm";
import { classifyHeuristic, heuristicReply, replyRules, sanitizeReply } from "./lib/heuristics";
import { cut, stringList } from "./lib/text";
import { businessTypeOf, verticalProfile } from "./lib/vertical";



const schemaFor = (themeList: string[]) => ({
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
          themes: { type: "ARRAY", items: { type: "STRING", enum: themeList } },
          replyDraft: { type: "STRING" },
        },
      },
    },
  },
});

export const run = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<number> => {
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId,
      agent: "lia",
      task: "Escutando avaliações, comentários e menções",
    });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const businessType = businessTypeOf(business);
      const vertical = verticalProfile(business);
      const themeList = [...vertical.themes];
      const schema = schemaFor(themeList);
      const rules = replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, businessType });
      const noun = businessType === "alimentacao" ? "restaurante" : vertical.businessNoun;
      let processed = 0;
      let ownProcessed = 0;
      for (let round = 0; round < 6; round++) {
        const batch: Doc<"signals">[] = await ctx.runQuery(internal.signals.pending, { businessId, limit: 25 });
        if (!batch.length) break;
        type Item = { id: Id<"signals">; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string };
        const heuristic = (): Item[] =>
          batch.map((s) => {
            const c = classifyHeuristic(s.text, s.rating, businessType);
            const ownReview = !s.competitorId && s.kind === "review";
            return {
              id: s._id,
              ...c,
              replyDraft:
                ownReview && c.sentiment !== "positivo"
                  ? heuristicReply({ source: s.source, text: s.text, rating: s.rating, themes: c.themes, sentiment: c.sentiment }, business.ctas.whatsapp, businessType)
                  : undefined,
            };
          });
        const { value: items, usedLlm } = await withFallback<Item[]>(
          async () => {
            const out = await llmJson<{
              items: Array<{ index: number; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string }>;
            }>({
              system: `Você é Lia, analista de escuta do ${noun} ${business.name} (${business.niche}, ${business.city}). Classifique cada sinal por sentimento e temas, usando somente estes temas: ${themeList.join(", ")}. Para avaliações e comentários do PRÓPRIO negócio (sem "concorrente": true) escreva replyDraft — ${rules}
Para concorrentes, sem replyDraft.${knowledgeBlock(knowledge)}`,
              parts: [
                {
                  text: JSON.stringify(
                    batch.map((s, index) => ({
                      index,
                      fonte: s.source,
                      nota: s.rating ?? null,
                      texto: cut(s.text, 600),
                      concorrente: Boolean(s.competitorId),
                    })),
                  ),
                },
              ],
              schema,
              temperature: 0.3,
            });
            const llmItems: Item[] = out.items
              .filter((i) => batch[i.index])
              .map((i) => ({
                id: batch[i.index]._id,
                sentiment: i.sentiment,
                themes: (() => {
                  const valid = stringList(i.themes, 4, 30).filter((t) => themeList.includes(t));
                  return valid.length ? valid : ["geral"];
                })(),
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
                        businessType,
                      ) || undefined,
              }));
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
          line: `${processed} sinais classificados${usedLlm ? ` (${llmLabel()})` : " (heurística)"}`,
        });
      }
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: processed ? `${ownProcessed} avaliações e comentários do seu negócio lidos` : "Nada novo para ler",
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
    const runId = await ctx.runMutation(internal.runs.start, { businessId, agent: "lia", task: "Rascunhando respostas pendentes" });
    try {
      const { business, knowledge }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const businessType = businessTypeOf(business);
      const vertical = verticalProfile(business);
      const noun = businessType === "alimentacao" ? "restaurante" : vertical.businessNoun;
      const input = (s: Doc<"signals">) => ({ source: s.source, text: s.text, rating: s.rating, themes: s.themes, sentiment: s.sentiment });
      const heuristic = () => batch.map((s) => ({ id: s._id, replyDraft: heuristicReply(input(s), business.ctas.whatsapp, businessType) }));
      const { value: drafts, usedLlm } = await withFallback(
        async () => {
          const out = await llmJson<{ items: Array<{ index: number; replyDraft: string }> }>({
            system: `Você é Lia, do ${noun} ${business.name} (${business.niche}, ${business.city}). Para cada avaliação negativa do próprio negócio escreva replyDraft — ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, businessType })}${knowledgeBlock(knowledge)}`,
            parts: [{ text: JSON.stringify(batch.map((s, index) => ({ index, fonte: s.source, nota: s.rating ?? null, texto: cut(s.text, 600) }))) }],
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
          return batch.map((s, i) => ({
            id: s._id,
            replyDraft: sanitizeReply(cut(byIndex.get(i), 600), input(s), business.ctas.whatsapp, businessType) || heuristicReply(input(s), business.ctas.whatsapp, businessType),
          }));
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
