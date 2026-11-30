// Lia · Escuta: classifica sentimento e temas de cada sinal e rascunha respostas.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { knowledgeBlock } from "./lib/learning";
import { internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, withFallback } from "./lib/gemini";
import { classifyHeuristic, heuristicReply, replyRules, sanitizeReply } from "./lib/heuristics";
import { isFoodNiche } from "./lib/niche";
import { cut, stringList } from "./lib/text";
import { plural } from "../lib/plural";

const THEME_LIST = [
  "entrega",
  "atendimento",
  "sabor",
  "preco",
  "porcao",
  "ambiente",
  "tempo_espera",
  "cardapio",
  "embalagem",
  "cobranca",
  "horario",
  "geral",
];

/** Fora de comida, os temas "sabor"/"porcao"/"cardapio" mudam de sentido (ou nem se aplicam). */
function themeHint(niche: string): string {
  return isFoodNiche(niche)
    ? ""
    : ' O negócio não é de comida: "cardapio" = variedade/estoque de produtos e serviços, "porcao" = tamanho ou quantidade, "sabor" quase nunca se aplica; "entrega" inclui frete e prazo do pedido.';
}

const schema = {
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
          themes: { type: "ARRAY", items: { type: "STRING", enum: THEME_LIST } },
          replyDraft: { type: "STRING" },
        },
      },
    },
  },
};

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
      for (let round = 0; round < 6; round++) {
        const batch: Doc<"signals">[] = await ctx.runQuery(internal.signals.pending, { businessId, limit: 25 });
        if (!batch.length) break;
        type Item = { id: Id<"signals">; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string };
        const heuristic = (): Item[] =>
          batch.map((s) => {
            const c = classifyHeuristic(s.text, s.rating);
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
              system: `Você é Lia, analista de escuta do negócio ${business.name} (${business.niche}, ${business.city}). Classifique cada sinal por sentimento e temas.${themeHint(business.niche)} Para avaliações e comentários do PRÓPRIO negócio (sem "concorrente": true) escreva replyDraft. ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, niche: business.niche, name: business.name })}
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
                themes: stringList(i.themes, 4, 30).filter((t) => THEME_LIST.includes(t)),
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
            system: `Você é Lia, do negócio ${business.name} (${business.niche}, ${business.city}). Para cada avaliação negativa do próprio negócio escreva replyDraft. ${replyRules({ tone: business.tone, menu: business.menuHighlights, whatsapp: business.ctas.whatsapp, niche: business.niche, name: business.name })}${knowledgeBlock(knowledge, { serviceRules: true })}`,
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
            replyDraft:
              sanitizeReply(cut(byIndex.get(i), 600), input(s), business.ctas.whatsapp, { name: business.name, menu: business.menuHighlights }) ||
              heuristicReply(input(s), business.ctas.whatsapp),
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
