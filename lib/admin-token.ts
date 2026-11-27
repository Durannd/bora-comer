// Token de administrador da demo pública: fica só no navegador de quem opera a demo.
export const ADMIN_TOKEN_KEY = "boca:adminToken";

export function getAdminToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage.getItem(ADMIN_TOKEN_KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function setAdminToken(token: string): void {
  if (token.trim()) window.localStorage.setItem(ADMIN_TOKEN_KEY, token.trim());
  else window.localStorage.removeItem(ADMIN_TOKEN_KEY);
}
