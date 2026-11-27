// Proteções da demo pública: orçamento diário de chamadas caras e token de admin.
import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";

const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia em Brasília

/** Consome unidades do orçamento diário (LLM/Firecrawl). Lança erro amigável quando esgota. */
export async function consumeBudget(ctx: MutationCtx, units: number): Promise<void> {
  const limit = Number(process.env.DAILY_BUDGET_UNITS ?? 300);
  const day = today();
  const row = await ctx.db
    .query("usage")
    .withIndex("by_day", (q) => q.eq("day", day))
    .unique();
  const used = row?.units ?? 0;
  if (used + units > limit) {
    throw new ConvexError("Limite diário da demo atingido para proteger os custos. Volte amanhã ou fale com a equipe.");
  }
  if (row) await ctx.db.patch(row._id, { units: used + units });
  else await ctx.db.insert("usage", { day, units });
}

/** Ações destrutivas exigem ADMIN_TOKEN quando ele está configurado (deploy público). */
export function requireAdmin(token: string | undefined): void {
  const expected = process.env.ADMIN_TOKEN;
  if (expected && token !== expected) {
    throw new ConvexError("Ação restrita à equipe nesta demo pública.");
  }
}

/** Mensagem da biblioteca vazia (Nina, copiloto e "Fazer por mim" usam a mesma). */
export const EMPTY_LIBRARY_MESSAGE = "Sua biblioteca está vazia — suba fotos e vídeos reais no Estúdio.";
export const LIBRARY_ANALYZING_MESSAGE = "Suas fotos e vídeos ainda estão sendo analisados — tente de novo em um minuto.";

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
