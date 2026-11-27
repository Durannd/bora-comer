// Pergunta vinda de outra tela (ex.: "Perguntar ao copiloto" no plano): o chat envia sozinho ao abrir.
const KEY = "boca:copilotPrefill";

/** Tira os rabichos técnicos do plano ("(princípio: …)", "(Visibilidade em IA)") e espaços sobrando. */
export function cleanPrefill(text: string): string {
  return text
    .replace(/\s*\(princípio:[^)]*\)/gi, "")
    .replace(/\s*\(Visibilidade em IA\)/gi, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function setCopilotPrefill(text: string): void {
  try {
    window.sessionStorage.setItem(KEY, cleanPrefill(text));
  } catch {
    /* navegação privada: segue sem pré-preencher */
  }
}

/** Lê e consome a pergunta pendente (uma vez só). */
export function takeCopilotPrefill(): string {
  if (typeof window === "undefined") return "";
  try {
    const value = window.sessionStorage.getItem(KEY) ?? "";
    window.sessionStorage.removeItem(KEY);
    return cleanPrefill(value);
  } catch {
    return "";
  }
}
