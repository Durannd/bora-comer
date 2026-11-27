// Pergunta pré-preenchida para o copiloto, vinda de outra tela (ex.: "Perguntar ao copiloto" no plano).
const KEY = "boca:copilotPrefill";

export function setCopilotPrefill(text: string): void {
  try {
    window.sessionStorage.setItem(KEY, text);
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
    return value;
  } catch {
    return "";
  }
}
