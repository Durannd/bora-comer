// QA-T4 · Botões de sugestão: em toda resposta do Assistente sem botão, 2 a 3 próximos passos possíveis
// (o que dá para fazer agora). Regra determinística a partir do estado (sem modelo): o que está pendente,
// o assunto da resposta, o papel da pessoa (só o que ela pode fazer) e o que ela acabou de fazer.
// Tocar no botão = mandar o `text` como mensagem do dono (mesmo fluxo e mesmas travas da conversa).
import { can, type Capability, type Role } from "./permissions";

export type SuggestionKey =
  | "fila"
  | "agendado"
  | "responder"
  | "avaliacoes"
  | "reel"
  | "post_hoje"
  | "numeros"
  | "hoje"
  | "horario"
  // QA-T5: "publica um agora também" com um agendado: antecipar o agendado ou fazer outro.
  | "antecipar"
  | "outro_post"
  // QA-T7: pergunta de sim/não do Assistente ("Quer que eu aprove?") leva Sim/Não, nunca atalhos genéricos.
  | "sim"
  | "nao";

/** text: o que vira mensagem (Telegram e chips do app); short: botão do WhatsApp (até 20 caracteres). */
export const SUGGESTIONS: Record<SuggestionKey, { text: string; short: string; cap: Capability }> = {
  fila: { text: "Ver posts esperando meu OK", short: "Posts esperando OK", cap: "conteudo_publicar" },
  agendado: { text: "Quando sai o próximo post?", short: "Próximo post", cap: "copiloto_usar" },
  responder: { text: "Responder avaliações sem resposta", short: "Responder avaliações", cap: "avaliacoes_responder" },
  avaliacoes: { text: "Ver avaliações novas", short: "Avaliações novas", cap: "copiloto_usar" },
  reel: { text: "Criar um Reel", short: "Criar um Reel", cap: "conteudo_criar" },
  post_hoje: { text: "Criar um post para hoje", short: "Post para hoje", cap: "conteudo_criar" },
  numeros: { text: "Como estão meus números?", short: "Meus números", cap: "copiloto_usar" },
  hoje: { text: "O que eu faço hoje?", short: "O que faço hoje?", cap: "copiloto_usar" },
  horario: { text: "Melhor horário para postar", short: "Melhor horário", cap: "copiloto_usar" },
  antecipar: { text: "Antecipar o agendado para agora", short: "Antecipar agendado", cap: "conteudo_publicar" },
  outro_post: { text: "Fazer outro post para agora", short: "Outro post agora", cap: "conteudo_criar" },
  sim: { text: "Sim", short: "Sim", cap: "copiloto_usar" },
  nao: { text: "Não", short: "Não", cap: "copiloto_usar" },
};
const KEYS = Object.keys(SUGGESTIONS) as SuggestionKey[];

export const isSuggestionKey = (k: string): k is SuggestionKey => (KEYS as string[]).includes(k);
/** O texto salvo na mensagem → a chave do botão (sugestão antiga/desconhecida: null). */
export const suggestionKeyOf = (text: string): SuggestionKey | null => KEYS.find((k) => SUGGESTIONS[k].text === text) ?? null;

export type SuggestionState = {
  role: Role;
  /** Posts esperando o OK do dono. */
  pendingPosts: number;
  /** Há post agendado. */
  scheduled: boolean;
  /** Avaliações negativas sem resposta aprovada. */
  unansweredReviews: number;
  /** Ferramentas desta resposta (o assunto e o que acabou de ser feito). */
  toolNames: string[];
  /** A mensagem do dono (não sugere o que ele acabou de pedir). */
  question: string;
};

const POST_TOOLS = /^(posts_e_metricas|detalhe_post|enviar_previa_whatsapp|aprovar_post|publicar_agora|reagendar_post|rejeitar_post|editar_legenda|mudar_estilo|trocar_musica)$/;
const REVIEW_TOOLS = /^(buscar_avaliacoes|resumo_avaliacoes|alertas_abertos|aprovar_resposta|coletar_avaliacoes)$/;
const NUMBER_TOOLS = /^(analytics_instagram|aprendizados|posts_e_metricas|resumo_avaliacoes|visibilidade_ia)$/;

/** O que cada sugestão "já cobre" (ferramenta chamada agora ou o pedido do dono): não sugere de novo. */
const DONE: Record<SuggestionKey, { tools?: RegExp; asked?: RegExp }> = {
  fila: { tools: /^(enviar_previa_whatsapp|aprovar_post|publicar_agora|rejeitar_post)$/, asked: /esperando|aprova|fila/i },
  agendado: { tools: /^(reagendar_post)$/, asked: /quando sai|agendad/i },
  responder: { tools: /^(aprovar_resposta)$/, asked: /respond/i },
  avaliacoes: { tools: REVIEW_TOOLS, asked: /avalia|reclama/i },
  reel: { tools: /^(criar_rascunho_post)$/, asked: /\breel\b/i },
  post_hoje: { tools: /^(criar_rascunho_post)$/, asked: /\b(faz|cria|monta)\b.*\bpost\b/i },
  numeros: { tools: /^(analytics_instagram|aprendizados)$/, asked: /n[úu]meros|m[ée]tricas|como (foi|t[áa]|est[áa])/i },
  hoje: { tools: /^(plano_da_semana|diario_do_dia)$/, asked: /hoje|plano/i },
  horario: { tools: /^(melhores_horarios)$/, asked: /hor[áa]rio/i },
  // QA-T5: só quando o servidor pede (pergunta "antecipar ou outro?"), nunca na ordem automática.
  antecipar: {},
  outro_post: {},
  sim: {},
  nao: {},
};

/**
 * 2 a 3 sugestões para esta resposta, na ordem: o que está pendente (posts esperando OK, avaliações sem
 * resposta), o assunto (posts → horário/Reel; avaliações → responder; números → post) e o básico. Só o
 * que o papel pode fazer e nada que ele acabou de fazer ou pedir.
 */
export function suggestionsFor(s: SuggestionState, max = 3): SuggestionKey[] {
  const tools = s.toolNames;
  const topic = (re: RegExp) => tools.some((t) => re.test(t));
  const order: SuggestionKey[] = [];
  if (topic(REVIEW_TOOLS)) order.push(...(s.unansweredReviews ? (["responder"] as const) : []), "post_hoje", "numeros");
  if (topic(POST_TOOLS)) order.push(...(s.pendingPosts ? (["fila"] as const) : []), ...(s.scheduled ? (["agendado"] as const) : []), "horario", "reel");
  if (topic(NUMBER_TOOLS)) order.push("post_hoje", "horario");
  if (s.pendingPosts) order.push("fila");
  if (s.unansweredReviews) order.push("responder", "avaliacoes");
  order.push("post_hoje", "hoje", "numeros", "reel", "avaliacoes");
  const out: SuggestionKey[] = [];
  for (const k of order) {
    if (out.length >= max || out.includes(k)) continue;
    if (!can(s.role, SUGGESTIONS[k].cap)) continue;
    const done = DONE[k];
    if (done.tools && tools.some((t) => done.tools!.test(t))) continue;
    if (done.asked?.test(s.question)) continue;
    out.push(k);
  }
  return out.length >= 2 ? out : [];
}
