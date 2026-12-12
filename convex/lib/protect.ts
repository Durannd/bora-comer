// Proteções de custo: orçamento diário de chamadas caras POR NEGÓCIO e token de operação (ops).
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { safeEqual } from "./clicks";

const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia em Brasília

/**
 * Teto diário do negócio. A demo pública tem teto próprio (DEMO_DAILY_BUDGET_UNITS, padrão 150) porque
 * qualquer pessoa cria sessões anônimas: o teto é do TENANT, não da sessão.
 */
export function dailyLimit(isDemo: boolean): number {
  const raw = isDemo ? process.env.DEMO_DAILY_BUDGET_UNITS : process.env.DAILY_BUDGET_UNITS;
  const n = Number(raw ?? (isDemo ? 150 : 300));
  return Number.isFinite(n) && n >= 0 ? n : isDemo ? 150 : 300;
}

/** Confere se cabem `units` no orçamento do dia, sem cobrar. Lança erro amigável quando não cabem. */
export async function assertBudget(ctx: MutationCtx, businessId: Id<"businesses">, units: number) {
  const business = await ctx.db.get(businessId);
  if (!business) throw new ConvexError("Negócio não encontrado.");
  const limit = dailyLimit(Boolean(business.isDemo));
  const day = today();
  const row = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", businessId).eq("day", day))
    .unique();
  const used = row?.units ?? 0;
  if (used + units > limit) {
    throw new ConvexError(
      business.isDemo
        ? "Limite diário da demo atingido para proteger os custos. Volte amanhã ou crie sua conta."
        : "Limite diário de análises deste negócio atingido. Volte amanhã ou fale com a equipe.",
    );
  }
  return { row, day, used };
}

/** Consome unidades do orçamento diário do negócio (LLM/Firecrawl). Lança erro amigável quando esgota. */
export async function consumeBudget(ctx: MutationCtx, businessId: Id<"businesses">, units: number): Promise<void> {
  const { row, day, used } = await assertBudget(ctx, businessId, units);
  if (row) await ctx.db.patch(row._id, { units: used + units });
  else await ctx.db.insert("usage", { businessId, day, units });
}

/**
 * Devolve unidades cobradas quando a chamada cara falhou antes de entregar algo (QA-C2 M1). `aiImage`: também
 * devolve a imagem contada no teto do dia.
 */
export async function refundBudget(ctx: MutationCtx, businessId: Id<"businesses">, units: number, aiImage = false): Promise<void> {
  const row = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", businessId).eq("day", today()))
    .unique();
  if (row)
    await ctx.db.patch(row._id, {
      units: Math.max(0, row.units - units),
      ...(aiImage ? { aiImages: Math.max(0, (row.aiImages ?? 0) - 1) } : {}),
    });
}

/** Imagens com IA geradas hoje (contador; apagar a imagem não devolve a vaga). QA-S S-07. */
export async function aiImagesToday(ctx: { db: MutationCtx["db"] | QueryCtx["db"] }, businessId: Id<"businesses">): Promise<number> {
  const row = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", businessId).eq("day", today()))
    .unique();
  return row?.aiImages ?? 0;
}

/** Conta uma imagem com IA no dia (logo depois de cobrar o orçamento). */
export async function countAiImage(ctx: MutationCtx, businessId: Id<"businesses">): Promise<void> {
  const row = await ctx.db
    .query("usage")
    .withIndex("by_business_day", (q) => q.eq("businessId", businessId).eq("day", today()))
    .unique();
  if (row) await ctx.db.patch(row._id, { aiImages: (row.aiImages ?? 0) + 1 });
  else await ctx.db.insert("usage", { businessId, day: today(), units: 0, aiImages: 1 });
}

/** Teto diário por PESSOA para o onboarding conversado antes de o negócio existir (O2). */
export const ONBOARDING_USER_DAILY_UNITS = 30;

/** Consome o orçamento da pessoa (ainda sem negócio). Mesmo dia de Brasília da tabela `usage`. */
export async function consumeUserBudget(ctx: MutationCtx, userId: Id<"users">, units: number): Promise<void> {
  const day = today();
  const row = await ctx.db
    .query("usage")
    .withIndex("by_user_day", (q) => q.eq("userId", userId).eq("day", day))
    .unique();
  const used = row?.units ?? 0;
  if (used + units > ONBOARDING_USER_DAILY_UNITS) {
    throw new ConvexError("Chegamos no limite de hoje para montar o perfil conversando. Preencha pelo formulário ou volte amanhã.");
  }
  if (row) await ctx.db.patch(row._id, { units: used + units });
  else await ctx.db.insert("usage", { userId, day, units });
}

/** Operações de manutenção (ops): exigem ADMIN_TOKEN e falham fechadas quando ele não está configurado. */
export function requireOpsToken(token: string | undefined): void {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected || !safeEqual(token ?? "", expected)) {
    throw new ConvexError("Operação restrita à equipe do Ravi.");
  }
}

/** Mensagem da biblioteca vazia (Nina, copiloto e "Fazer por mim" usam a mesma). */
export const EMPTY_LIBRARY_MESSAGE = "Sua biblioteca está vazia. Suba fotos e vídeos reais em Posts.";
export const LIBRARY_ANALYZING_MESSAGE = "Suas fotos e vídeos ainda estão sendo analisados. Tente de novo em um minuto.";

/** Mensagem certa para a biblioteca, ou null quando há mídia pronta. */
export function libraryProblem(counts: { total: number; ready: number }): string | null {
  if (counts.ready > 0) return null;
  return counts.total > 0 ? LIBRARY_ANALYZING_MESSAGE : EMPTY_LIBRARY_MESSAGE;
}

/**
 * Converte qualquer erro em ConvexError (a única mensagem que o Convex mostra ao cliente em produção).
 * ConvexError passa intacto; erro técnico vira o texto amigável (a mensagem crua pode ter HTTP/stack).
 */
export function toUserError(error: unknown, fallback: string): ConvexError<string> {
  if (error instanceof ConvexError) return error as ConvexError<string>;
  return new ConvexError(fallback);
}
