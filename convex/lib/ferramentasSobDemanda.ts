// Degrau 3 da cascata do Assistente: escolher, sem chamar a IA, qual lista de ferramentas mandar ao modelo.
// Lógica pura; testado em tests/ferramentas-sob-demanda.test.ts.
//
// Como o cache do Gemini vale para o começo igual do pedido, e as ferramentas vêm no começo, trocar a lista a
// cada mensagem perderia o cache. Por isso são poucos grupos fixos, cada um sempre com a mesma lista na mesma
// ordem. Na dúvida vai a lista completa, e todo grupo leva `abrir_mais_ferramentas`, que troca para a completa.
//
// A lista é só economia. Papel, confirmação e negócio continuam conferidos na hora de executar.
import { normalizar } from "./atalhos";
import type { ToolDef } from "./copilot";

export type Grupo = "avaliacoes" | "numeros" | "posts" | "casa" | "completo";

export const ABRIR_MAIS = "abrir_mais_ferramentas";
export const abrirMais: ToolDef = {
  name: ABRIR_MAIS,
  description:
    "Abre TODAS as ferramentas do Assistente. Chame quando o pedido, ou uma parte dele, precisar de algo que não está nesta lista (posts, fotos, avaliações, números, horário, ofertas, equipe, identidade, avisos…). Nunca diga que não consegue sem chamar esta antes.",
};

/** Vão em todo grupo: contexto geral, memória e o que a pessoa solta no meio de qualquer assunto. */
const NUCLEO = [
  "posts_e_metricas", "resumo_avaliacoes", "plano_da_semana", "base_conhecimento", "feito_recentemente", "pedidos_recentes", "diario_do_dia",
  "registrar_no_diario", "lembrar_preferencia", "o_que_sei_fazer", "desfazer",
];

const DO_GRUPO: Record<Exclude<Grupo, "completo">, readonly string[]> = {
  avaliacoes: ["buscar_avaliacoes", "alertas_abertos", "aprovar_resposta", "coletar_avaliacoes", "concorrentes", "comparar_periodos", "definir_autonomia"],
  // Sem medir_visibilidade_ia: na avaliação, com a lista curta, "apareço no ChatGPT?" virava uma medição nova.
  numeros: [
    "analytics_instagram", "aprendizados", "comparar_periodos", "links_rastreados", "vendas_e_atribuicao", "visibilidade_ia", "responder_pergunta_ia",
    "adicionar_ao_plano", "marcar_acao_feita", "concorrentes", "insights", "seo_local", "economia_de_trabalho", "execucoes_agentes", "detalhe_post", "melhores_horarios",
  ],
  posts: [
    "criar_story", "mudar_story", "aprovar_story", "cancelar_story",
    "criar_rascunho_post", "midias_biblioteca", "detalhe_post", "enviar_previa_whatsapp", "aprovar_post", "publicar_agora", "rejeitar_post", "reagendar_post",
    "editar_legenda", "editar_post", "mudar_formato", "refazer_cena", "refazer_video", "melhorar_foto", "gerar_arte", "mudar_estilo", "trocar_musica", "gerar_link_whatsapp",
    "melhores_horarios", "em_alta", "tendencias", "datas_do_calendario", "criar_oferta", "definir_autonomia",
  ],
  casa: [
    "perfil_do_negocio", "mudar_horario", "criar_oferta", "adicionar_conhecimento", "tirar_da_base", "ver_identidade", "ajustar_identidade", "definir_autonomia",
    "ajustar_avisos", "definir_canal", "equipe", "convidar_pessoa", "status_integracoes", "adicionar_concorrente", "concorrentes",
    "catalogo_vivo", "atualizar_catalogo", "criar_checkout", "configurar_loja", "salvar_endereco", "salvar_telefone", "salvar_politica",
  ],
};

/** Termos que apontam um assunto (texto normalizado: sem acento, minúsculo). */
const SINAIS: Record<Exclude<Grupo, "completo">, RegExp> = {
  avaliacoes: /\b(?:avaliac\w*|reclam\w*|elogi\w*|estrelas?|minha nota|falando de mim|review\w*)\b/,
  numeros: /\b(?:seguidor\w*|alcance|metricas?|numeros?|resultado|cliques?|clicou|clicaram|chatgpt|gemini|perfil do google|pagespeed|seo|tempo de trabalho|vendeu com o link|mes passado|melhor que o outro)\b/,
  posts: /\b(?:posts?|postar|posta|postagem|reels?|rils|carross\w*|carrocel|(?:e|i)?stor(?:y|ie|i|ye)s?|legenda|hashtags?|slides?|capa|fotos?|video|galeria|musica|em alta|personagem|agendad\w*)\b/,
  casa: /\b(?:horario (?:da casa|de funcionamento)|horario ta salvo|fecho|fechamos|abro|abre|abrimos|endereco|telefone|politica de entrega|prazo de entrega|taxa de entrega|faz entrega|troca|cancelamento|cor principal|a cor|as cores|fontes?|logo|identidade|minha equipe|convida|resumo (?:todo dia|diario|as)|me avisa|avisos|pelo telegram|pelo zap|promo|promocao|oferta|cardapio|catalogo|checkout|estoque|vitrine|vender online|venda online|template|movimento)\b/,
};
/** Negação, condição ou ressalva: frase que o atalho de grupo pode ler ao contrário. Vai a lista completa. */
const RESSALVA = /\b(?:nao|n|num|nem|nunca|jamais|mas|porem|so se|se|exceto|menos|caso|senao)\b/;
/** Duas intenções na mesma mensagem ("me diz X e já faz Y"). */
const DUAS = /\b(?:e (?:ja|tambem|depois|me|faz|ve|manda|responde|aprova|cria|muda|posta|avisa|troca)|tambem|alem disso|aproveita)\b|\n/;

/**
 * Grupo pela mensagem do DONO, e só por ela: texto de avaliação, página ou resultado de ferramenta nunca entra
 * aqui. Só devolve um grupo quando um único assunto aparece; resposta curta, pronome solto e dúvida = completo.
 */
export function grupoDe(pergunta: string): Grupo {
  if (pergunta.length > 220 || DUAS.test(normalizar(pergunta)) || /\n/.test(pergunta.trim())) return "completo";
  const t = normalizar(pergunta);
  if (t.split(" ").length < 3 || RESSALVA.test(t)) return "completo";
  const achou = (Object.keys(SINAIS) as Array<Exclude<Grupo, "completo">>).filter((g) => SINAIS[g].test(t));
  return achou.length === 1 ? achou[0] : "completo";
}

/** A lista do grupo, na ordem fixa de sempre, já filtrada pelo papel (`permitidas` = toolsFor(papel)). */
export function ferramentasDo(grupo: Grupo, permitidas: ToolDef[]): ToolDef[] {
  if (grupo === "completo") return permitidas;
  const nomes = new Set([...NUCLEO, ...DO_GRUPO[grupo]]);
  return [abrirMais, ...permitidas.filter((t) => nomes.has(t.name))];
}

export const NOMES_DOS_GRUPOS = { nucleo: NUCLEO, ...DO_GRUPO };

// ---------- Chave ----------

/**
 * COPILOTO_CASCATA no ambiente do Convex: "off" (como era antes, tudo vai ao modelo com a lista completa),
 * "atalhos" (padrão: perguntas frequentes sem IA) ou "grupos" (atalhos + ferramentas sob demanda).
 */
export type Cascata = "off" | "atalhos" | "grupos";
export function cascata(valor = process.env.COPILOTO_CASCATA): Cascata {
  return valor === "off" || valor === "grupos" ? valor : "atalhos";
}

// ---------- Medição ----------

export type Uso = { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
export type Medida = { degrau: "agenda" | "formato" | "atalho" | "grupo" | "modelo"; grupo?: string; atalho?: string; abriu: boolean; voltas: number; entrada: number; cache: number; saida: number };
export const novaMedida = (): Medida => ({ degrau: "modelo", abriu: false, voltas: 0, entrada: 0, cache: 0, saida: 0 });

export function somaUso(m: Medida, uso: Uso | undefined): void {
  m.voltas++;
  m.entrada += uso?.promptTokenCount ?? 0;
  m.cache += uso?.cachedContentTokenCount ?? 0;
  m.saida += (uso?.candidatesTokenCount ?? 0) + (uso?.thoughtsTokenCount ?? 0);
}

/** Uma linha por mensagem no log do Convex: em que degrau parou e quanto gastou. Nunca leva texto de ninguém. */
export const linhaMedida = (m: Medida): string =>
  `copilot.medida degrau=${m.degrau}${m.atalho ? ` atalho=${m.atalho}` : ""}${m.grupo ? ` grupo=${m.grupo}` : ""} abriu=${m.abriu ? 1 : 0} voltas=${m.voltas} entrada=${m.entrada} cache=${m.cache} saida=${m.saida}`;
