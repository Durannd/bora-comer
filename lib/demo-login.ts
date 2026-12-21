// Conta de demonstração compartilhada. As credenciais são públicas DE PROPÓSITO (tela de login, README e
// pitch): todo mundo que avalia o projeto entra no mesmo restaurante fictício, com papel de equipe.
// Só esta conta entra por senha; contas reais usam o link mágico.
export const DEMO_LOGIN = { email: "demo@bocaaboca.app", password: "boracomer2026" } as const;

export const isDemoEmail = (email?: string | null): boolean => (email ?? "").trim().toLowerCase() === DEMO_LOGIN.email;

export const isDemoPassword = (password: unknown): boolean => password === DEMO_LOGIN.password;

// Conta de quem analisa o app na Meta. Entra por senha como a demo, mas a senha NÃO é pública: fica só na
// variável REVISAO_SENHA do Convex (convex/revisao.ts cria a conta com ela). O e-mail nunca recebe nada.
export const REVISAO_EMAIL = "analise.meta@ravi-social.app";

export const isRevisaoEmail = (email?: string | null): boolean => (email ?? "").trim().toLowerCase() === REVISAO_EMAIL;
