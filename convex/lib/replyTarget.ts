// Puro: a tela e o servidor usam a mesma regra de o que dá para responder pelo Ravi.
import type { Doc } from "../_generated/dataModel";

type Replyable = Pick<Doc<"signals">, "source" | "kind" | "collectedVia" | "externalId" | "competitorId">;

/** Id do comentário na API do Instagram, ou null se o sinal não veio de lá (exemplo, concorrente, avaliação). */
export function instagramCommentId(s: Replyable): string | null {
  if (s.competitorId || s.source !== "instagram" || s.kind !== "comment" || s.collectedVia !== "instagram_graph") return null;
  return /^ig:(\d{5,40})$/.exec(s.externalId ?? "")?.[1] ?? null;
}
/** Nome da avaliação na conta do Google do dono (locations/x/reviews/y), ou null se veio de outro lugar. */
export function googleReviewName(s: Replyable): string | null {
  if (s.competitorId || s.source !== "google" || s.kind !== "review" || s.collectedVia !== "google_business_api") return null;
  return /^gbp:(locations\/[^/\s]+\/reviews\/[^/\s]+)$/.exec(s.externalId ?? "")?.[1] ?? null;
}
export const isInstagramComment = (s: Replyable) => instagramCommentId(s) !== null;

/** Depois disso o envio é dado como perdido e o botão volta. Quem envia confere antes se a resposta já está lá. */
export const SENDING_MS = 2 * 60_000;
export const isSending = (s: Pick<Doc<"signals">, "replySendingAt" | "repliedAt">, now: number) =>
  !s.repliedAt && Boolean(s.replySendingAt && now - s.replySendingAt < SENDING_MS);
