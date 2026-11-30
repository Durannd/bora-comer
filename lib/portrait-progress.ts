// Progresso do "Retrato para os Reels" (criador de personagem). O retrato e o kit de rosto chegam pelo banco
// (query reativa): a tela não depende da action responder (uma resposta perdida na reconexão travava o loading).

/** Quanto o cliente espera o retrato antes de dizer que demorou (a action pode seguir e o retrato ainda chegar). */
export const PORTRAIT_TIMEOUT_MS = 4 * 60_000;
/** Quanto esperar o kit de rosto (agendado logo depois do retrato) antes de oferecer "Fazer expressões". */
export const KIT_TIMEOUT_MS = 5 * 60_000;

/** O retrato novo chegou: há um neutro salvo e ele não é o que existia quando o pedido começou. */
export function portraitArrived(before: string | null | undefined, now: string | null | undefined): boolean {
  return Boolean(now) && now !== before;
}

export type KitStatus = "preparando" | "atrasado" | null;

/** Status do kit de rosto depois de um retrato feito nesta tela. `since` = quando o retrato chegou. */
export function kitStatus(since: number | null, hasKit: boolean, now: number): KitStatus {
  if (since === null || hasKit) return null;
  return now - since < KIT_TIMEOUT_MS ? "preparando" : "atrasado";
}
