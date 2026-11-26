// Lia · Escuta: classifica sentimento e temas de cada sinal e rascunha respostas.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { knowledgeBlock } from "./lib/learning";
import { internalAction } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { geminiJson, withFallback } from "./lib/gemini";
import { classifyHeuristic } from "./lib/heuristics";
import { cut, stringList } from "./lib/text";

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
      task: "Escutando avaliações, comentários e menções",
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
                  ? s.source === "reclameaqui" || c.themes.includes("cobranca")
                    ? `Sentimos muito pelo transtorno. Por favor, nos chame no WhatsApp ${business.ctas.whatsapp ?? ""} com o número do pedido para resolvermos isso hoje.`
                    : `Obrigado por contar como foi — ${c.themes[0] === "geral" ? "isso" : c.themes[0].replace("_", " ")} não é o padrão que queremos. Já passamos para a equipe e vamos ajustar.`
                  : undefined,
            };
          });
        const { value: items, usedLlm } = await withFallback<Item[]>(
          async () => {
            const out = await geminiJson<{
              items: Array<{ index: number; sentiment: "positivo" | "neutro" | "negativo"; themes: string[]; replyDraft?: string }>;
            }>({
              system: `Você é Lia, analista de escuta do restaurante ${business.name} (${business.niche}, ${business.city}). Classifique cada sinal por sentimento e temas. Para avaliações e comentários do PRÓPRIO restaurante (sem "concorrente": true) escreva replyDraft — resposta pública curta (máx. 3 frases) no tom "${business.tone}", com estas regras:
- Responda só ao que a pessoa escreveu; NUNCA acrescente fatos (dia da semana, motivo, número) que não estejam no texto. NUNCA afirme nada sobre cardápio, horário, preço ou políticas além do cardápio conhecido: ${business.menuHighlights.join(", ")}.
- Regionalismo no máximo em 1 de cada 4 respostas; nunca "bah"/"tchê". Nada de "piá" em reclamação.
- Reclamação de cobrança, pedido errado ou Reclame Aqui: peça desculpas sem rodeio, peça o número do pedido e um contato (ex.: "nos chama no WhatsApp ${business.ctas.whatsapp ?? ""} com o número do pedido") e diga que vai resolver. NÃO convide a voltar.
- Atraso/comida fria: reconheça o problema concreto e diga o que muda, sem prometer prazo.
- Fonte Google ou iFood não tem "direct": não mande ninguém para o direct; use WhatsApp. Instagram pode usar direct.
- Nunca prometa reembolso, brinde ou desconto.
- Elogio: agradecimento curto e caloroso, citando o prato mencionado.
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
                themes: stringList(i.themes, 4, 30).filter((t) => THEME_LIST.includes(t)),
                replyDraft:
                  batch[i.index].competitorId || batch[i.index].kind === "mention" ? undefined : cut(i.replyDraft, 600) || undefined,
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
        detail: processed ? `${ownProcessed} avaliações e comentários do seu negócio lidos` : "Nada novo para ler",
      });
      return processed;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      throw error;
    }
  },
});
