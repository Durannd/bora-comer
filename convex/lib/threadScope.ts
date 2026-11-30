// Escopo da conversa do Assistente na web da demo. Todo visitante entra com a mesma conta, então o
// usuário não basta para separar conversas: vale a sessão de login (authSessions) de quem abriu.

/**
 * A conversa pertence a este escopo? Sem escopo (fora da demo, WhatsApp, Telegram), vale qualquer conversa
 * do usuário, como antes. Com escopo, só a conversa aberta nesta mesma sessão (a de outro visitante, ou uma
 * antiga sem sessão, fica de fora).
 */
export function threadInWebScope(thread: { webSessionId?: string }, webSessionId: string | undefined): boolean {
  return !webSessionId || thread.webSessionId === webSessionId;
}
