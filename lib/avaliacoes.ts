// Regras da tela Avaliações do dono simples: uma fila só, do mais urgente ao elogio.
import { signalUrgency } from "@/convex/lib/triage";
import type { Doc } from "@/convex/_generated/dataModel";

export type Avaliacao = Pick<
  Doc<"signals">,
  "source" | "kind" | "collectedVia" | "externalId" | "rating" | "text" | "date" | "sentiment" | "themes" | "replyDraft" | "replyStatus" | "repliedAt"
>;

/** Comentário do Instagram só sai da fila quando a resposta foi publicada; o resto, quando o dono copiou. */
export function respondida(s: Avaliacao): boolean {
  if (s.repliedAt) return true;
  return s.replyStatus === "aprovada" && !(s.source === "instagram" && s.collectedVia === "instagram_graph");
}

export function separar<T extends Avaliacao>(signals: T[]): { responder: T[]; respondidas: T[] } {
  const responder = signals.filter((s) => !respondida(s)).sort((a, b) => signalUrgency(a) - signalUrgency(b) || b.date - a.date);
  const respondidas = signals.filter(respondida).sort((a, b) => b.date - a.date);
  return { responder, respondidas };
}
