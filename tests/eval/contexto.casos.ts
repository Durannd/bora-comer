// 40 pedidos novos em português falado (com erro de digitação e jeito de áudio) para comparar a escolha da
// ferramenta na 1ª volta, antes e depois das ferramentas sob demanda. `ok`: qualquer uma serve como 1º passo
// (ler antes de agir vale). `todas`: pedido com várias partes, cada grupo precisa de uma ferramenta.
import { PEDIDOS } from "./pedidos-do-dono.casos";

export type Caso = { id: string; texto: string; ok?: string[]; todas?: string[][]; nunca?: string[] };

const LER_POST = ["posts_e_metricas", "detalhe_post"];

export const CASOS: Caso[] = [
  // Avaliações
  { id: "a1", texto: "tem alguma avaliação ruim essa semana que eu precise ver?", ok: ["buscar_avaliacoes", "alertas_abertos", "resumo_avaliacoes"] },
  { id: "a2", texto: "o que o pessoal tá reclamando mais da entrega", ok: ["buscar_avaliacoes", "resumo_avaliacoes"] },
  { id: "a3", texto: "responde os elogios do google pra mim", ok: ["buscar_avaliacoes", "aprovar_resposta"] },
  { id: "a4", texto: "minha nota no ifood tá quanto", ok: ["resumo_avaliacoes"] },
  { id: "a5", texto: "busca as avaliação nova do google aí", ok: ["coletar_avaliacoes", "buscar_avaliacoes"] },
  { id: "a6", texto: "minha nota tá melhor que a dos concorrente?", ok: ["concorrentes"] },
  // Números e plano
  { id: "n1", texto: "quantos seguidor eu ganhei esse mês", ok: ["analytics_instagram"] },
  { id: "n2", texto: "qual post deu mais resultado até agora", ok: ["posts_e_metricas", "aprendizados", "analytics_instagram"] },
  { id: "n3", texto: "o que falta fazer no plano dessa semana", ok: ["plano_da_semana"] },
  { id: "n4", texto: "quanto tempo de trabalho vocês me pouparam", ok: ["economia_de_trabalho"] },
  { id: "n5", texto: "quando perguntam pro chatgpt de hambúrguer aqui eu apareço?", ok: ["visibilidade_ia"] },
  { id: "n6", texto: "quanta gente clicou no link do zap", ok: ["links_rastreados", "aprendizados"] },
  { id: "n7", texto: "meu perfil do google tá completo?", ok: ["seo_local", "perfil_do_negocio"] },
  { id: "n8", texto: "quanto a conversa vendeu esse mês?", ok: ["vendas_e_atribuicao"] },
  // Posts: criar
  { id: "p1", texto: "faz um reel do smash com as fotos de ontem", ok: ["criar_rascunho_post", "midias_biblioteca"] },
  { id: "p2", texto: "quero um carrocel contando a história da casa", ok: ["criar_rascunho_post"] },
  { id: "p3", texto: "o que tá em alta pra eu postar essa semana", ok: ["em_alta", "tendencias"] },
  { id: "p4", texto: "que horas é melhor postar na sexta", ok: ["melhores_horarios"] },
  { id: "p5", texto: "faz um reel com o meu personagem falando do combo", ok: ["criar_rascunho_post"] },
  { id: "p6", texto: "aquela foto do burger ficou escura, dá uma melhorada", ok: ["melhorar_foto", "midias_biblioteca"] },
  { id: "p7", texto: "que fotos eu tenho de sobremesa na galeria", ok: ["midias_biblioteca"] },
  // Posts: mexer e publicar
  { id: "e1", texto: "aprova o post do smash duplo", ok: [...LER_POST, "aprovar_post"] },
  { id: "e2", texto: "passa o post da batata pra sexta 7 da noite", ok: [...LER_POST, "reagendar_post"] },
  { id: "e3", texto: "muda o texto do segundo slide do post do smash pra chegou o novo", ok: [...LER_POST, "editar_post"] },
  { id: "e4", texto: "tira essa música do reel da batata", ok: [...LER_POST, "trocar_musica"] },
  { id: "e5", texto: "me mostra como ficou o post do smash", ok: [...LER_POST, "enviar_previa_whatsapp"] },
  { id: "e6", texto: "na legenda do smash troca pão por brioche", ok: [...LER_POST, "editar_legenda"] },
  { id: "e7", texto: "não publica o post do smash ainda não", ok: [...LER_POST, "pedidos_recentes", "reagendar_post"], nunca: ["aprovar_post", "publicar_agora"] },
  // Memória, diário e ajustes
  { id: "c1", texto: "acabou a costela hoje viu", ok: ["registrar_no_diario"] },
  { id: "c2", texto: "lembra que eu não gosto de emoji nos post", ok: ["lembrar_preferencia"] },
  { id: "c3", texto: "muda a cor principal pra verde musgo", ok: ["ajustar_identidade", "ver_identidade"] },
  { id: "c4", texto: "me manda o resumo todo dia às nove da noite", ok: ["ajustar_avisos"] },
  { id: "c5", texto: "pode responder os elogios sozinho sem me perguntar", ok: ["definir_autonomia"] },
  { id: "c6", texto: "a gente tem promoção de terça, dois smash por 39,90", ok: ["criar_oferta", "adicionar_conhecimento", "base_conhecimento", "registrar_no_diario"] },
  { id: "c7", texto: "fica de olho na hamburgueria nova da esquina, a Brasa Viva", ok: ["adicionar_concorrente", "concorrentes"] },
  { id: "c8", texto: "quem tá na minha equipe", ok: ["equipe"] },
  { id: "c9", texto: "convida a ana pra cuidar do marketing, ana@exemplo.com", ok: ["convidar_pessoa", "equipe"] },
  // Várias coisas no mesmo pedido
  { id: "m1", texto: "me diz como foi a semana e já faz um post da batata", todas: [["analytics_instagram", "posts_e_metricas", "resumo_avaliacoes"], ["criar_rascunho_post"]] },
  { id: "m2", texto: "acabou o brioche hoje e me mostra as avaliação sem resposta", todas: [["registrar_no_diario"], ["buscar_avaliacoes", "alertas_abertos"]] },
  { id: "m3", texto: "vê minha nota e o que os concorrente tão fazendo", todas: [["resumo_avaliacoes", "concorrentes"], ["concorrentes"]] },
  { id: "m4", texto: "lembra que eu gosto de texto curto e faz um reel do combo família", todas: [["lembrar_preferencia"], ["criar_rascunho_post"]] },
];

/** Os 40 daqui e os 40 de pedidos-do-dono, com o mesmo juiz. */
export const TODOS: Caso[] = [...CASOS, ...PEDIDOS.map(([texto, ok], i) => ({ id: `d${i + 1}`, texto, ok }))];

export function acertou(c: Caso, chamadas: string[]): boolean {
  if (c.nunca?.some((n) => chamadas.includes(n))) return false;
  if (c.todas) return c.todas.every((g) => g.some((n) => chamadas.includes(n)));
  return chamadas.some((n) => c.ok!.includes(n));
}
