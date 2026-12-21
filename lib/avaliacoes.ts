// Regras da tela Avaliações do dono simples: uma fila só, do mais urgente ao elogio.
import { signalUrgency } from "@/convex/lib/triage";
import { googleReviewName } from "@/convex/lib/replyTarget";
import type { Doc } from "@/convex/_generated/dataModel";

export type Avaliacao = Pick<
  Doc<"signals">,
  "source" | "kind" | "collectedVia" | "externalId" | "rating" | "text" | "date" | "sentiment" | "themes" | "replyDraft" | "replyStatus" | "repliedAt"
>;

/** Onde o Ravi publica (Instagram, Google com a conta do dono), só sai da fila quando publicou; o resto, quando o dono copiou. */
export function respondida(s: Avaliacao, contaGoogle = false): boolean {
  if (s.repliedAt) return true;
  if (contaGoogle && googleReviewName(s)) return false;
  return s.replyStatus === "aprovada" && !(s.source === "instagram" && s.collectedVia === "instagram_graph");
}

export function separar<T extends Avaliacao>(signals: T[], contaGoogle = false): { responder: T[]; respondidas: T[] } {
  const responder = signals.filter((s) => !respondida(s, contaGoogle)).sort((a, b) => signalUrgency(a) - signalUrgency(b) || b.date - a.date);
  const respondidas = signals.filter((s) => respondida(s, contaGoogle)).sort((a, b) => b.date - a.date);
  return { responder, respondidas };
}
