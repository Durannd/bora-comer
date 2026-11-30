// Theo · Mercado: pesquisa concorrentes locais em fontes públicas (Firecrawl).
// Portado de lib/pesquisa-restaurante.ts (protótipo; Tavily → Firecrawl), mantendo as travas anti-alucinação.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { BusinessContext } from "./businesses";
import { internalAction, type ActionCtx } from "./_generated/server";
import { isFoodNiche } from "./lib/niche";
import type { Id } from "./_generated/dataModel";
import type { DossieResult } from "./dossie";
import type { Formato } from "./lib/dossie";
import { libraryProblem, toUserError } from "./lib/protect";
import { tenantAction } from "./lib/tenancy";
import { geminiJson, hasGemini } from "./lib/gemini";
import { firecrawlSearch, hasFirecrawl, type WebResult } from "./lib/sources";
import { cut, stringList } from "./lib/text";
import { plural } from "../lib/plural";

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
      task: "Vendo o que os concorrentes fazem bem",
    });
    try {
      const { business, competitors }: BusinessContext = await ctx.runQuery(internal.businesses.context, { businessId });
      if (!hasFirecrawl() || !hasGemini()) {
        // BAIXA: concorrente cadastrado à mão é real; só o da semente (origin "seed") é de exemplo.
        const examples = competitors.filter((c) => c.origin === "seed").length;
        await ctx.runMutation(internal.runs.log, {
          runId,
          line: examples === competitors.length ? "Sem pesquisa web configurada. Usando os concorrentes de exemplo." : "Sem pesquisa web configurada. Mantive os concorrentes cadastrados.",
        });
        await ctx.runMutation(internal.runs.finish, {
          runId,
          status: "ok",
          detail: examples === competitors.length ? `${competitors.length} concorrentes de exemplo` : `${competitors.length} concorrentes cadastrados`,
        });
        return 0;
      }
      // Termos de busca do nicho: cardápio/delivery só para comida; para os demais, novidades e promoções.
      const food = isFoodNiche(business.niche);
      const queries = [
        `melhores ${business.niche} ${business.neighborhood} ${business.city}`,
        `${business.niche} ${business.city} ${food ? "novidades cardápio delivery" : "novidades serviços preços"} 2026`,
        ...competitors.slice(0, 2).map((c) => `${c.name} ${business.city} ${food ? "cardápio" : "serviços"} promoção`),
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

      const out = await geminiJson<{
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
        system: `Você é Theo, pesquisador de mercado. O cliente é ${business.name}, ${business.niche} em ${business.neighborhood}, ${business.city}. A partir APENAS das fontes fornecidas, identifique até 5 concorrentes diretos na mesma cidade e o que fazem bem (diferenciais de produto ou serviço, preço, ${food ? "delivery" : "atendimento e entrega"}, presença digital, formatos de conteúdo). Concorrentes já conhecidos: ${competitors.map((c) => c.name).join(", ") || "nenhum"}. Enriqueça-os se aparecerem. Cada concorrente precisa de ao menos uma sourceUrl EXATA da lista. Não invente endereços, notas ou números. Não reproduza avaliações. Se algo não estiver nas fontes, omita. Não inclua o próprio ${business.name}.`,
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

/** Formato citado pelo concorrente ("Reels de bastidor", "carrossel de cardápio") → formato do post. */
export function formatFromText(text: string | undefined): Formato | undefined {
  if (!text) return undefined;
  if (/carross/i.test(text)) return "carrossel";
  if (/reel|v[ií]deo|tiktok|shorts/i.test(text)) return "reel";
  if (/foto|imagem|post est[áa]tico/i.test(text)) return "foto";
  return undefined;
}

/**
 * "Contra-atacar" (card do concorrente em Mercado): o que funciona para ele + o ponto fraco dele + a
 * força do negócio viram um roteiro da Nina, com o motivo "por que isso te destaca".
 */
/** Corpo compartilhado: a tela (tenantAction) e o copiloto/WhatsApp (internalAction) chamam o mesmo. */
// `charge`: a tela cobra aqui; o copiloto já cobrou ao confirmar (executeWrite) e não cobra de novo.
async function counterAttackImpl(ctx: ActionCtx, businessId: Id<"businesses">, userId: Id<"users"> | undefined, competitorId: Id<"competitors">, charge: boolean): Promise<Id<"posts">> {
    await ctx.runQuery(internal.tenancy.assertOwned, { businessId, table: "competitors", id: competitorId });
    const problem = libraryProblem(await ctx.runQuery(internal.nina.libraryCounts, { businessId, userId: userId }));
    if (problem) throw new ConvexError(problem);
    if (charge) await ctx.runMutation(internal.nina.chargeBudget, { businessId });
    try {
      const dossie: DossieResult = await ctx.runQuery(internal.dossie.get, { businessId });
      const rival = dossie.concorrentes.find((c) => c.id === competitorId);
      if (!rival) throw new ConvexError("Concorrente não encontrado. Rode o Theo de novo.");
      const forca = dossie.avaliacoes.elogios[0];
      const works = rival.formatos[0] ?? rival.forcas[0];
      // Formato: o que funciona para ele (se der para traduzir); senão o que mais rende na sua página.
      const format = formatFromText(rival.formatos[0]) ?? dossie.instagram?.melhorFormato?.format;
      const objetivo = [
        works ? `O que funciona para ${rival.name}: ${works}.` : "",
        rival.pontoFraco ? `Ponto fraco deles: ${rival.pontoFraco}.` : "",
        forca ? `Sua força: ${plural(forca.count, "avaliação elogia", "avaliações elogiam")} o ${forca.tema}.` : "",
        `Por que isso te destaca: mostre${forca ? ` o ${forca.tema}` : " o que a casa faz melhor"}${rival.pontoFraco ? " justamente onde o concorrente é criticado" : ""}, sem citar o nome dele nem prometer o que não está cadastrado.`,
      ]
        .filter(Boolean)
        .join(" ");
      return await ctx.runAction(internal.nina.generate, {
        businessId,
        userId: userId,
        source: { kind: "contra_ataque", competitorId },
        objetivo,
        ...(format ? { format } : {}),
      });
    } catch (error) {
      throw toUserError(error, "Não deu para criar o post agora. Tente de novo em instantes.");
    }
}

export const counterAttack = tenantAction({
  perm: "conteudo_criar",
  args: { competitorId: v.id("competitors") },
  handler: async (ctx, { businessId, competitorId }): Promise<Id<"posts">> => counterAttackImpl(ctx, businessId, ctx.tenant.userId, competitorId, true),
});

/** Mesmo fluxo, chamado pelo copiloto (job): userId de quem pediu; o orçamento já saiu na confirmação. */
export const counterAttackFor = internalAction({
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")), competitorId: v.id("competitors") },
  handler: async (ctx, { businessId, userId, competitorId }): Promise<Id<"posts">> => counterAttackImpl(ctx, businessId, userId, competitorId, false),
});
