// Resposta que sai de verdade no canal. Hoje só o Instagram deixa publicar pela conexão do dono; no Google a
// resposta é copiada e colada (a API de resposta depende de aprovação do Google).
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { markApproved } from "./approve";

/** Aprova o texto e agenda a publicação. Quem chama já conferiu as travas do texto. */
export async function startReply(ctx: MutationCtx, signal: Doc<"signals">, text: string, userId: Id<"users"> | undefined, batchId?: string) {
  await markApproved(ctx, signal, text, userId, batchId);
  await ctx.db.patch(signal._id, { replySendingAt: Date.now(), replyError: undefined });
  await ctx.scheduler.runAfter(0, internal.avaliacoes.enviarResposta, { signalId: signal._id, auto: !userId });
}
