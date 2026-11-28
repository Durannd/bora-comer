// Teto de envio de links mágicos: protege a reputação do domínio de e-mail e a conta da Resend.
import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";

const WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const PER_EMAIL_LIMIT = 3;
export const GLOBAL_DAILY_LIMIT = () => Number(process.env.AUTH_EMAIL_DAILY_LIMIT ?? 200);

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** Registra um envio ou recusa: até 3 por e-mail a cada 15 min e 200 por dia no total. */
export const consumeEmail = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const clean = email.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) throw new ConvexError("Confira o e-mail digitado.");
    const now = Date.now();
    const recent = await ctx.db
      .query("authEmailSends")
      .withIndex("by_email", (q) => q.eq("email", clean).gt("at", now - WINDOW_MS))
      .collect();
    if (recent.length >= PER_EMAIL_LIMIT) {
      throw new ConvexError("Já enviamos alguns links para este e-mail. Confira a caixa de entrada (e o spam) ou tente em 15 minutos.");
    }
    const today = await ctx.db
      .query("authEmailSends")
      .withIndex("by_at", (q) => q.gt("at", now - DAY_MS))
      .take(GLOBAL_DAILY_LIMIT() + 1);
    if (today.length >= GLOBAL_DAILY_LIMIT()) {
      throw new ConvexError("Muitos pedidos de acesso hoje. Tente de novo amanhã ou use a demo.");
    }
    await ctx.db.insert("authEmailSends", { email: clean, at: now });
    // Faxina: registros com mais de um dia não servem para nenhum dos dois limites.
    const old = await ctx.db
      .query("authEmailSends")
      .withIndex("by_at", (q) => q.lt("at", now - DAY_MS))
      .take(20);
    for (const row of old) await ctx.db.delete(row._id);
  },
});
