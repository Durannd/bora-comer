// Theo · Mercado: pesquisa concorrentes locais em fontes públicas (Firecrawl).
// Portado de lib/pesquisa-restaurante.ts (Tavily → Firecrawl), mantendo as travas anti-alucinação.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction } from "./_generated/server";
import { hasLlm, llmJson } from "./lib/llm";
import { firecrawlSearch, hasFirecrawl, type WebResult } from "./lib/sources";
import { cut, stringList } from "./lib/text";
import { verticalProfile, verticalPromptBlock } from "./lib/vertical";

const schema = {
  type: "OBJECT",
  required: ["competitors"],
  properties: {
    competitors: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["name", "neighborhood", "strengths", "topFormats", "notes", "sourceUrls"],
        properties: {
          name: { type: "STRING" },
          neighborhood: { type: "STRING" },
          website: { type: "STRING" },
          strengths: { type: "ARRAY", items: { type: "STRING" } },
          topFormats: { type: "ARRAY", items: { type: "STRING" } },
          notes: { type: "STRING" },
          sourceUrls: { type: "ARRAY", items: { type: "STRING" } },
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
      agent: "theo",
      task: "Mapeando concorrentes e o que eles fazem melhor",
    });
    try {
      const { business, competitors }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      const vertical = verticalProfile(business);
      if (!hasFirecrawl() || !hasLlm()) {
        await ctx.runMutation(internal.runs.log, { runId, line: "Sem pesquisa web configurada — usando os concorrentes de exemplo." });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: `${competitors.length} concorrentes de exemplo` });
        return 0;
      }
      const trendQuery =
        vertical.type === "alimentacao"
          ? `${business.niche} ${business.city} novidades cardápio delivery 2026`
          : vertical.type === "produtos_fisicos"
            ? `${business.niche} ${business.city} novidades catálogo promoção 2026`
            : `${business.niche} ${business.city} serviços agendamento avaliações 2026`;
      const queries = [
        `melhores ${business.niche} ${business.neighborhood} ${business.city}`,
        trendQuery,
        ...competitors.slice(0, 2).map((c) => `${c.name} ${business.city} ${vertical.catalogLabel} promoção`),
      ];
      const results: WebResult[] = [];
      for (const q of queries) {
        await ctx.runMutation(internal.runs.log, { runId, line: `Firecrawl: "${q}"` });
        try {
          results.push(...(await firecrawlSearch(q, 5)));
        } catch (error) {
          await ctx.runMutation(internal.runs.log, { runId, line: `Falha na busca: ${(error as Error).message}` });
        }
      }
      const unique = results.filter((r, i, arr) => arr.findIndex((o) => o.url === r.url) === i).slice(0, 18);
      if (!unique.length) throw new Error("Nenhuma fonte pública encontrada.");
      const validUrls = new Set(unique.map((r) => r.url));

      const out = await llmJson<{
        competitors: Array<{
          name: string;
          neighborhood: string;
          website?: string;
          strengths: string[];
          topFormats: string[];
          notes: string;
          sourceUrls: string[];
        }>;
      }>({
        system: `Você é Theo, pesquisador de mercado. O cliente é ${business.name}, ${business.niche} em ${business.neighborhood}, ${business.city}. ${verticalPromptBlock(vertical)} A partir APENAS das fontes fornecidas, identifique até 5 concorrentes diretos na mesma cidade e o que fazem bem (diferenciais de ${vertical.itemPlural}, preço, ${vertical.type === "servicos" ? "agenda" : "entrega/retirada"}, presença digital, formatos de conteúdo). Concorrentes já conhecidos: ${competitors.map((c) => c.name).join(", ") || "nenhum"} — enriqueça-os se aparecerem. Cada concorrente precisa de ao menos uma sourceUrl EXATA da lista. Não invente endereços, notas ou números. Não reproduza avaliações. Se algo não estiver nas fontes, omita. Não inclua o próprio ${business.name}.`,
        parts: [{ text: JSON.stringify(unique.map((r, i) => ({ n: i + 1, titulo: r.title, url: r.url, trecho: r.snippet }))) }],
        schema,
        temperature: 0,
      });

      let saved = 0;
      for (const c of out.competitors.slice(0, 5)) {
        const urls = c.sourceUrls.filter((u) => validUrls.has(u));
        if (!urls.length || !cut(c.name, 80) || c.name.toLowerCase().includes(business.name.toLowerCase())) continue;
        await ctx.runMutation(internal.competitors.upsertResearch, {
          businessId,
          name: cut(c.name, 80),
          neighborhood: cut(c.neighborhood, 60) || "Não confirmado",
          website: c.website && validUrls.has(c.website) ? c.website : undefined,
          strengths: stringList(c.strengths, 4, 160),
          topFormats: stringList(c.topFormats, 3, 120),
          notes: cut(c.notes, 400),
          sources: urls.map((url) => ({ url, title: unique.find((r) => r.url === url)?.title || new URL(url).hostname })),
        });
        saved++;
      }
      await ctx.runMutation(internal.runs.finish, {
        runId,
        status: "ok",
        detail: `${saved} concorrentes atualizados a partir de ${unique.length} fontes públicas`,
      });
      return saved;
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
      return 0;
    }
  },
});
