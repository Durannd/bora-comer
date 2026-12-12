// Conta de demonstração compartilhada. As credenciais são públicas DE PROPÓSITO (tela de login, README e
// pitch): todo mundo que avalia o projeto entra no mesmo restaurante fictício, com papel de equipe.
// Só esta conta entra por senha; contas reais usam o link mágico.
export const DEMO_LOGIN = { email: "demo@bocaaboca.app", password: "boracomer2026" } as const;

export const isDemoEmail = (email?: string | null): boolean => (email ?? "").trim().toLowerCase() === DEMO_LOGIN.email;

export const isDemoPassword = (password: unknown): boolean => password === DEMO_LOGIN.password;
