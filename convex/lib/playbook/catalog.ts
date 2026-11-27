// Playbook de estratégia de conteúdo para food: neuromarketing/ciência comportamental aplicada
// a restaurante pequeno. TS puro (sem Convex) — usado nos prompts e na UI (chips).
// Cada princípio respeita as travas de lib/guards.ts: nada de escassez falsa, oferta inventada,
// prova social fabricada ou pressão sobre público vulnerável.

export type Categoria =
  | "gancho"
  | "sensorial"
  | "prova_social"
  | "escassez_etica"
  | "aversao_perda"
  | "ancoragem_preco"
  | "pico_fim"
  | "reciprocidade"
  | "pertencimento"
  | "novidade"
  | "cta"
  | "formato_carrossel"
  | "formato_reels"
  | "horario_frequencia"
  | "food_styling"
  | "ugc_criadores"
  | "reputacao_resposta";

/** "plano" = tarefas de planejamento (Maya), não um formato de post. */
export type Formato = "reel" | "carrossel" | "foto" | "plano";
export type Objetivo = "pedido" | "alcance" | "reputacao" | "salao" | "fidelizar";
/** Tipos de tendência (trends.kind) e de insight (insights.kind) que tornam o princípio mais relevante. */
export type Gatilho =
  | "busca"
  | "data"
  | "clima"
  | "evento"
  | "nicho"
  | "social"
  | "gap"
  | "forca"
  | "oportunidade"
  | "ameaca";

export type Principle = {
  id: string;
  nome: string;
  categoria: Categoria;
  /** Formatos onde se aplica; vazio = qualquer post. */
  formatos: Formato[];
  /** Objetivos onde rende mais; vazio = qualquer objetivo. */
  objetivos: Objetivo[];
  gatilhos: Gatilho[];
  /** 1–3: peso base no desempate (3 = fundamental para food). */
  peso: number;
  comoAplicar: string;
  exemplo: string;
  evitar: string;
};

export const PRINCIPLES: Principle[] = [
  {
    id: "gancho_1_5s",
    nome: "Primeiro 1,5s",
    categoria: "gancho",
    formatos: ["reel"],
    objetivos: [],
    gatilhos: [],
    peso: 3,
    comoAplicar: "Abra com o take mais forte já em movimento (queijo, corte, chama); nada de logo ou fachada no início.",
    exemplo: "Frame 1: o smash batendo na chapa, com o texto “Ouve esse barulho”.",
    evitar: "Gancho que promete algo que o vídeo não mostra.",
  },
  {
    id: "lacuna_curiosidade",
    nome: "Lacuna de curiosidade",
    categoria: "gancho",
    formatos: ["reel", "carrossel"],
    objetivos: ["alcance"],
    gatilhos: ["busca", "social"],
    peso: 2,
    comoAplicar: "Texto na tela abre uma pergunta que o próprio post responde até o fim.",
    exemplo: "“Por que a gente prensa o blend duas vezes?”",
    evitar: "Mistério sem resposta (clickbait).",
  },
  {
    id: "close_macro",
    nome: "Close/macro",
    categoria: "sensorial",
    formatos: ["reel", "foto", "carrossel"],
    objetivos: [],
    gatilhos: [],
    peso: 3,
    comoAplicar: "Câmera a um palmo do prato, textura ocupando o quadro: crosta, gergelim, molho escorrendo.",
    exemplo: "Macro da crosta caramelizada do smash.",
    evitar: "Filtro que muda a cor real da comida.",
  },
  {
    id: "vapor_queijo",
    nome: "Vapor e queijo puxando",
    categoria: "sensorial",
    formatos: ["reel", "foto"],
    objetivos: ["pedido", "alcance"],
    gatilhos: ["clima"],
    peso: 3,
    comoAplicar: "Mostre calor e elasticidade: burger aberto ao meio, cheddar escorrendo, fumaça subindo.",
    exemplo: "Mão abrindo o duplo e o cheddar esticando em câmera lenta.",
    evitar: "Truque de food styling que engana (cola, comida crua).",
  },
  {
    id: "asmr_som",
    nome: "Som real (ASMR)",
    categoria: "sensorial",
    formatos: ["reel"],
    objetivos: [],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Use o som da chapa e da crocância; deixe 1–2s sem música para o som aparecer.",
    exemplo: "Chiado do blend na chapa + crocância da batata.",
    evitar: "Efeito sonoro falso sobreposto.",
  },
  {
    id: "mao_em_quadro",
    nome: "Mão em quadro",
    categoria: "sensorial",
    formatos: ["reel", "foto", "carrossel"],
    objetivos: ["pedido"],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Mão pegando, apertando ou mordendo dá escala e faz o público se imaginar comendo.",
    exemplo: "Mão apertando o pão brioche até o molho escorrer.",
    evitar: "Mão de modelo com produto que não é o da casa.",
  },
  {
    id: "rosto_dono",
    nome: "Rosto do dono",
    categoria: "pertencimento",
    formatos: ["reel"],
    objetivos: ["salao", "fidelizar", "reputacao"],
    gatilhos: ["forca"],
    peso: 2,
    comoAplicar: "Dono ou chapeiro diz uma frase olhando para a câmera: rosto humano gera confiança.",
    exemplo: "Chapeiro: “O blend a gente mói aqui toda manhã.”",
    evitar: "Ator, cliente fictício ou frase que o dono não disse.",
  },
  {
    id: "bastidores",
    nome: "Bastidores",
    categoria: "pertencimento",
    formatos: ["reel", "carrossel"],
    objetivos: ["fidelizar", "alcance"],
    gatilhos: ["nicho", "forca"],
    peso: 2,
    comoAplicar: "Mostre o preparo real antes de abrir: moer carne, cortar batata, acender a chapa.",
    exemplo: "17h, a chapa esquentando e a equipe montando a linha.",
    evitar: "Encenar processo que não acontece.",
  },
  {
    id: "antes_depois",
    nome: "Antes/depois do preparo",
    categoria: "formato_reels",
    formatos: ["reel", "carrossel"],
    objetivos: ["alcance", "pedido"],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Do ingrediente cru ao prato pronto em 3–4 cortes rápidos (efeito transformação).",
    exemplo: "Bolinha de carne → smash na chapa → cheddar → burger montado.",
    evitar: "Mostrar ingrediente que não vai no prato.",
  },
  {
    id: "avaliacao_real",
    nome: "Avaliação real",
    categoria: "prova_social",
    formatos: ["carrossel", "reel", "foto"],
    objetivos: ["pedido", "reputacao"],
    gatilhos: ["forca"],
    peso: 3,
    comoAplicar: "Cite um trecho curto de avaliação real (sem nome do cliente) junto da nota e da plataforma.",
    exemplo: "“O cheddar mais cremoso de Curitiba” — avaliação 5★ no Google.",
    evitar: "Inventar, editar ou pagar avaliação.",
  },
  {
    id: "casa_cheia",
    nome: "Casa cheia real",
    categoria: "prova_social",
    formatos: ["reel"],
    objetivos: ["salao"],
    gatilhos: ["evento"],
    peso: 1,
    comoAplicar: "Mostre salão, fila ou chapa cheia reais no pico — movimento sinaliza que vale a pena.",
    exemplo: "Plano aberto do salão numa sexta às 20h.",
    evitar: "Figurantes ou imagem de outro dia apresentada como de hoje.",
  },
  {
    id: "escassez_honesta",
    nome: "Escassez honesta",
    categoria: "escassez_etica",
    formatos: ["reel", "carrossel", "foto"],
    objetivos: ["pedido"],
    gatilhos: ["data", "evento"],
    peso: 1,
    comoAplicar: "Só fale em “só hoje”/“até acabar” se for fato definido pelo dono (lote do dia, prato sazonal).",
    exemplo: "“O de costela é só às sextas.” (se o dono cadastrou isso)",
    evitar: "Contagem regressiva ou “últimas unidades” inventadas.",
  },
  {
    id: "perda_momento",
    nome: "Não perder o momento",
    categoria: "aversao_perda",
    formatos: ["reel", "carrossel", "foto"],
    objetivos: ["pedido", "salao"],
    gatilhos: ["clima", "data", "evento"],
    peso: 2,
    comoAplicar: "Ligue o prato a um momento real que passa: o frio de hoje, o jogo, o feriado.",
    exemplo: "“8°C em Curitiba pede um duplo com cheddar quente.”",
    evitar: "Medo, culpa ou pressão (“você vai se arrepender”).",
  },
  {
    id: "ancoragem_combo",
    nome: "Ancoragem de valor",
    categoria: "ancoragem_preco",
    formatos: ["carrossel", "foto"],
    objetivos: ["pedido"],
    gatilhos: [],
    peso: 1,
    comoAplicar: "Mostre o combo completo e a porção (gramatura, batata cheia) antes de qualquer preço.",
    exemplo: "Slide com burger 180g + batata + bebida lado a lado.",
    evitar: "Preço “de/por” ou valor que o dono não cadastrou.",
  },
  {
    id: "pico_fim",
    nome: "Pico e fim",
    categoria: "pico_fim",
    formatos: ["reel", "carrossel"],
    objetivos: [],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Feche com o melhor momento (a mordida, o queijo) colado no CTA: o fim é o que fica na memória.",
    exemplo: "Último take: mordida em câmera lenta + “Chama no WhatsApp”.",
    evitar: "Terminar em tela de texto longa ou logo parado.",
  },
  {
    id: "reciprocidade_dica",
    nome: "Reciprocidade",
    categoria: "reciprocidade",
    formatos: ["carrossel", "reel"],
    objetivos: ["alcance", "fidelizar"],
    gatilhos: ["busca"],
    peso: 1,
    comoAplicar: "Entregue algo útil sem pedir nada em troca: dica de harmonização, como reaquecer o delivery.",
    exemplo: "“Batata do delivery murchou? 3 min na airfryer a 200°C.”",
    evitar: "Brinde ou sorteio que o dono não autorizou.",
  },
  {
    id: "orgulho_local",
    nome: "Orgulho local",
    categoria: "pertencimento",
    formatos: [],
    objetivos: ["alcance", "salao"],
    gatilhos: ["evento", "nicho", "clima"],
    peso: 2,
    comoAplicar: "Fale do bairro, do time, do clima da cidade: o público local se reconhece e compartilha.",
    exemplo: "“Dia de clássico no Couto: o telão tá ligado e a chapa também.”",
    evitar: "Caricatura regional; gíria mais de uma vez por legenda.",
  },
  {
    id: "novidade_real",
    nome: "Novidade real",
    categoria: "novidade",
    formatos: [],
    objetivos: ["alcance"],
    gatilhos: ["busca", "social", "nicho"],
    peso: 1,
    comoAplicar: "Lançamento, ingrediente novo ou assunto do momento ganham atenção: diga o que mudou.",
    exemplo: "“Chegou o pão de fermentação natural no clássico.”",
    evitar: "Chamar de novo o que já existia.",
  },
  {
    id: "tendencia_rapida",
    nome: "Tendência com a cara da casa",
    categoria: "novidade",
    formatos: ["reel"],
    objetivos: ["alcance"],
    gatilhos: ["social", "busca"],
    peso: 2,
    comoAplicar: "Entre na tendência em até 48h, mas com a mídia e a voz da casa, não copiando o original.",
    exemplo: "Formato do meme da semana gravado na chapa da casa.",
    evitar: "Copiar concorrente ou meme ofensivo.",
  },
  {
    id: "cta_unico",
    nome: "Um CTA, um caminho",
    categoria: "cta",
    formatos: ["reel", "carrossel", "foto", "plano"],
    objetivos: ["pedido", "salao"],
    gatilhos: [],
    peso: 3,
    comoAplicar: "Peça uma ação só, com o caminho exato (número do WhatsApp, nome no iFood).",
    exemplo: "“Chama no WhatsApp e já pede o seu.”",
    evitar: "Vários CTAs ou urgência falsa na chamada.",
  },
  {
    id: "cta_micro",
    nome: "Micro-CTA",
    categoria: "cta",
    formatos: ["reel", "carrossel"],
    objetivos: ["alcance", "fidelizar"],
    gatilhos: [],
    peso: 1,
    comoAplicar: "Para alcance, peça um gesto pequeno: “salva pra sexta”, “marca quem divide contigo”.",
    exemplo: "“Marca aqui quem te deve um burger.”",
    evitar: "Sorteio falso para gerar comentário.",
  },
  {
    id: "carrossel_estrutura",
    nome: "Carrossel capa→valor→prova→CTA",
    categoria: "formato_carrossel",
    formatos: ["carrossel"],
    objetivos: [],
    gatilhos: [],
    peso: 3,
    comoAplicar: "Slide 1 gancho visual; 2–4 valor (ingrediente, preparo); penúltimo prova real; último CTA.",
    exemplo: "Capa close → blend → cheddar → avaliação 5★ → WhatsApp.",
    evitar: "Slides repetidos sem informação nova.",
  },
  {
    id: "carrossel_capa",
    nome: "Capa que para o scroll",
    categoria: "formato_carrossel",
    formatos: ["carrossel", "foto"],
    objetivos: ["alcance"],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Capa com close do prato e até 6 palavras grandes; o 2º slide também precisa prender.",
    exemplo: "Capa: “O duplo que virou fila” sobre o close do burger.",
    evitar: "Capa só com texto ou logo.",
  },
  {
    id: "reels_ritmo",
    nome: "Ritmo de Reels",
    categoria: "formato_reels",
    formatos: ["reel"],
    objetivos: [],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Cortes de 1–3s, 7–20s no total, texto na tela legível sem som.",
    exemplo: "5 takes de 2s com overlay curto em cada um.",
    evitar: "Take parado longo ou texto pequeno demais.",
  },
  {
    id: "luz_natural",
    nome: "Luz natural, prato real",
    categoria: "food_styling",
    formatos: ["foto", "carrossel"],
    objetivos: ["pedido", "reputacao"],
    gatilhos: ["gap"],
    peso: 2,
    comoAplicar: "Luz lateral de janela, fundo limpo; mostre o prato como chega ao cliente.",
    exemplo: "Burger na bandeja de delivery, perto da janela.",
    evitar: "Foto mais bonita que o prato real (frustra e vira avaliação ruim).",
  },
  {
    id: "ugc_cliente",
    nome: "Conteúdo de cliente real",
    categoria: "ugc_criadores",
    formatos: ["reel", "foto", "carrossel"],
    objetivos: ["alcance", "reputacao"],
    gatilhos: ["forca", "social"],
    peso: 1,
    comoAplicar: "Repost (com permissão) de cliente marcando a casa; incentive a marcação no balcão.",
    exemplo: "Story de cliente repostado com “valeu pela visita!”.",
    evitar: "Usar foto de cliente sem autorização.",
  },
  {
    id: "criador_local",
    nome: "Criador local com #publi",
    categoria: "ugc_criadores",
    formatos: ["reel", "plano"],
    objetivos: ["alcance", "salao"],
    gatilhos: ["oportunidade"],
    peso: 1,
    comoAplicar: "Microcriador do bairro grava a experiência real, sempre sinalizado com #publi.",
    exemplo: "Criador de Curitiba provando o cardápio no salão.",
    evitar: "Esconder parceria paga ou mirar público infantil.",
  },
  {
    id: "horario_fome",
    nome: "Postar antes da fome",
    categoria: "horario_frequencia",
    formatos: ["reel", "carrossel", "foto", "plano"],
    objetivos: ["pedido"],
    gatilhos: [],
    peso: 2,
    comoAplicar: "Publique 1–2h antes do pico (11h almoço, 17–18h jantar/delivery); qui–dom rendem mais.",
    exemplo: "Reel do duplo às 18h de sexta.",
    evitar: "Postar de madrugada só para “manter a frequência”.",
  },
  {
    id: "constancia",
    nome: "Constância > volume",
    categoria: "horario_frequencia",
    formatos: ["plano"],
    objetivos: [],
    gatilhos: [],
    peso: 2,
    comoAplicar: "3–4 posts por semana e stories diários vencem rajadas seguidas de semanas vazias.",
    exemplo: "Qui Reel, sex carrossel, sáb Reel, dom foto.",
    evitar: "Encher a semana de posts fracos.",
  },
  {
    id: "responder_avaliacao",
    nome: "Responder toda avaliação",
    categoria: "reputacao_resposta",
    formatos: ["plano"],
    objetivos: ["reputacao"],
    gatilhos: ["gap", "ameaca"],
    peso: 3,
    comoAplicar: "Responda em até 24h, reconheça a falha específica e diga o que mudou; agradeça os elogios.",
    exemplo: "“Você tem razão sobre a batata fria — trocamos a embalagem.”",
    evitar: "Resposta copiada ou brinde em troca de mudar a nota.",
  },
  {
    id: "pedir_avaliacao",
    nome: "Pedir avaliação no pico",
    categoria: "reputacao_resposta",
    formatos: ["plano"],
    objetivos: ["reputacao"],
    gatilhos: ["forca"],
    peso: 2,
    comoAplicar: "Peça avaliação logo após uma experiência boa (elogio no balcão ou no WhatsApp).",
    exemplo: "“Que bom que gostou! Conta lá no Google? Ajuda muito a casa.”",
    evitar: "Desconto em troca de 5 estrelas (proibido pelas plataformas).",
  },
  {
    id: "critica_vira_conteudo",
    nome: "Crítica corrigida vira conteúdo",
    categoria: "reputacao_resposta",
    formatos: ["reel", "carrossel", "plano"],
    objetivos: ["reputacao", "fidelizar"],
    gatilhos: ["gap"],
    peso: 1,
    comoAplicar: "Depois de corrigir a reclamação recorrente, mostre a mudança (embalagem nova, ponto da carne).",
    exemplo: "“Vocês pediram, a gente mudou: embalagem que segura o calor.”",
    evitar: "Anunciar melhora que ainda não aconteceu.",
  },
];

export const PRINCIPLE_BY_ID: ReadonlyMap<string, Principle> = new Map(PRINCIPLES.map((p) => [p.id, p]));

export function principleById(id: string): Principle | undefined {
  return PRINCIPLE_BY_ID.get(id);
}
