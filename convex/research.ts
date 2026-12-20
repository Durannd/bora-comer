// Pesquisa "últimos 30 dias" (R1): cache de 7 dias por negócio, orçamento diário e a rodada do Radar.
// Só funções internas; a tela lê pelo trends.research (tenantQuery).
import { corta } from "./lib/text";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type ActionCtx, type QueryCtx } from "./_generated/server";
import { hasGemini } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { mergeFindings, radarQueries, researchPrompt, RESEARCH_TTL_MS, type Finding } from "./lib/research";
import { groundedResearch } from "./lib/sources";

export const RADAR_SCOPE = "radar";
/** Novidades dos concorrentes (Theo): guarda as sugestões de busca do Google para a tela Concorrentes. */
export const COMPETITORS_SCOPE = "concorrentes";

const findingValidator = v.object({
  date: v.optional(v.string()),
  kind: v.optional(v.string()),
  text: v.string(),
  sources: v.array(v.object({ title: v.string(), url: v.string() })),
});

export async function cacheFor(ctx: QueryCtx, businessId: Id<"businesses">, scope: string): Promise<Doc<"researchCache"> | null> {
  return ctx.db
    .query("researchCache")
    .withIndex("by_business_scope", (q) => q.eq("businessId", businessId).eq("scope", scope))
    .first();
}

export const getCache = internalQuery({
  args: { businessId: v.id("businesses"), scope: v.string() },
  handler: async (ctx, { businessId, scope }) => cacheFor(ctx, businessId, scope),
});

export const putCache = internalMutation({
  args: {
    businessId: v.id("businesses"),
    scope: v.string(),
    queries: v.array(v.string()),
    findings: v.array(findingValidator),
    searchEntryPoint: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const old = await cacheFor(ctx, args.businessId, args.scope);
    const row = { ...args, fetchedAt: Date.now() };
    if (old) await ctx.db.replace(old._id, row);
    else await ctx.db.insert("researchCache", row);
  },
});

/** Cobra o orçamento diário do negócio (1 unidade por consulta de grounding). Lança quando esgota. */
export const charge = internalMutation({
  args: { businessId: v.id("businesses"), units: v.number() },
  handler: async (ctx, { businessId, units }) => consumeBudget(ctx, businessId, units),
});

type BusinessLike = { name: string; niche: string; city: string; neighborhood: string; menuHighlights: string[] };

/**
 * Achados dos últimos 30 dias para o Radar: usa o cache de 7 dias; senão roda até 4 consultas com grounding
 * (cobrando o orçamento antes). Qualquer falha devolve o que houver (ou nada): o ciclo segue sem a pesquisa.
 */
export async function radarResearch(
  ctx: ActionCtx,
  businessId: Id<"businesses">,
  business: BusinessLike,
  log: (line: string) => Promise<unknown>,
  now = Date.now(),
): Promise<{ findings: Finding[]; cached: boolean }> {
  const cached: Doc<"researchCache"> | null = await ctx.runQuery(internal.research.getCache, { businessId, scope: RADAR_SCOPE });
  if (cached && now - cached.fetchedAt < RESEARCH_TTL_MS) {
    await log(`Pesquisa dos últimos 30 dias (Google): ${cached.findings.length} achados guardados desta semana, sem nova busca`);
    return { findings: cached.findings, cached: true };
  }
  if (!hasGemini()) return { findings: cached?.findings ?? [], cached: true };
  const queries = radarQueries(business);
  try {
    await ctx.runMutation(internal.research.charge, { businessId, units: queries.length });
  } catch {
    await log("Orçamento do dia esgotado: segui sem a pesquisa na web");
    return { findings: cached?.findings ?? [], cached: true };
  }
  const lists: Finding[][] = [];
  let searchEntryPoint: string | undefined;
  for (const q of queries) {
    try {
      const r = await groundedResearch(researchPrompt(q, now), now);
      lists.push(r.findings);
      searchEntryPoint ??= r.searchEntryPoint;
      await log(
        `Busca do Google: "${q}" · ${r.findings.length} achados com fonte${r.withoutSource ? ` (${r.withoutSource} sem fonte ou fora dos 30 dias, descartados)` : ""}`,
      );
    } catch (error) {
      await log(`Busca do Google indisponível em "${q}": ${corta((error as Error).message, 120)}`);
    }
  }
  const findings = mergeFindings(lists);
  // Só grava quando alguma consulta respondeu: falha geral não apaga a pesquisa anterior.
  if (lists.length) await ctx.runMutation(internal.research.putCache, { businessId, scope: RADAR_SCOPE, queries, findings, searchEntryPoint });
  return { findings: lists.length ? findings : (cached?.findings ?? []), cached: false };
}
