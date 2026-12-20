// Aprovação de resposta num lugar só (Escuta individual, lote de elogios e copiloto `aprovar_resposta`):
// guarda o estado anterior (desfazer), quem aprovou e quando (SLA) e fecha o alerta do sinal.
import { corta } from "./text";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { resolveForSignal } from "../alerts";

export async function markApproved(
  ctx: MutationCtx,
  signal: Doc<"signals">,
  text: string,
  userId: Id<"users"> | undefined,
  batchId?: string,
): Promise<void> {
  await ctx.db.patch(signal._id, {
    prevReply: { draft: signal.replyDraft, status: signal.replyStatus },
    replyDraft: corta(text, 1200),
    replyStatus: "aprovada",
    approvedAt: Date.now(),
    approvedBy: userId,
    approvalBatchId: batchId,
  });
  await resolveForSignal(ctx, signal.businessId, signal._id, userId);
}
