"use client";

import { useEffect, useRef, useState } from "react";
import { AGENTS, type AgentKey } from "@/lib/agents";
import type { AgentState } from "./office-3d";

type Point = { x: number; y: number };
type Placement = { desk: Point; free: Point; done: Point; room: string };

const PLACES: Record<AgentKey, Placement> = {
  lia: { desk: { x: 148, y: 177 }, free: { x: 1009, y: 218 }, done: { x: 1260, y: 489 }, room: "Atendimento" },
  theo: { desk: { x: 318, y: 177 }, free: { x: 1107, y: 234 }, done: { x: 1380, y: 489 }, room: "Atendimento" },
  davi: { desk: { x: 612, y: 171 }, free: { x: 1015, y: 526 }, done: { x: 1260, y: 599 }, room: "Criação" },
  radar: { desk: { x: 790, y: 171 }, free: { x: 1110, y: 550 }, done: { x: 1380, y: 599 }, room: "Criação" },
  vera: { desk: { x: 142, y: 498 }, free: { x: 1240, y: 237 }, done: { x: 1250, y: 550 }, room: "Operações" },
  nina: { desk: { x: 314, y: 498 }, free: { x: 1405, y: 238 }, done: { x: 1370, y: 554 }, room: "Operações" },
  maya: { desk: { x: 784, y: 498 }, free: { x: 1330, y: 508 }, done: { x: 1320, y: 536 }, room: "Estratégia" },
};

const PIXEL_FONT = "'Courier New', monospace";
const APPEARANCE: Record<AgentKey, { hair: string; skin: string; silhouette: "long" | "short" | "neutral" }> = {
  lia: { hair: "#513322", skin: "#ca8d65", silhouette: "long" },
  theo: { hair: "#292735", skin: "#bd825a", silhouette: "short" },
  davi: { hair: "#362e31", skin: "#ecc3a5", silhouette: "short" },
  radar: { hair: "#5b3e2d", skin: "#c9916f", silhouette: "neutral" },
  vera: { hair: "#302733", skin: "#ad7357", silhouette: "long" },
  nina: { hair: "#9b5936", skin: "#edc09a", silhouette: "long" },
  maya: { hair: "#332537", skin: "#d69b79", silhouette: "long" },
};
const REST_SPOTS: Record<AgentKey, Point> = {
  lia: { x: 1125, y: 169 },
  theo: { x: 318, y: 183 },
  davi: { x: 612, y: 180 },
  radar: { x: 1000, y: 515 },
  vera: { x: 1240, y: 237 },
  nina: { x: 315, y: 492 },
  maya: { x: 789, y: 503 },
};

type Conversation = {
  room: string;
  participants: readonly [AgentKey, AgentKey];
  seats: Partial<Record<AgentKey, Point>>;
  greetings: readonly string[];
  topics: readonly (readonly [response: string, reaction: string])[];
  endings: readonly string[];
};

// Conversas de ambientação: os trabalhos e registros reais continuam vindo do Convex.
const CONVERSATIONS: readonly Conversation[] = [
  {
    room: "Refeitório · papo no café",
    participants: ["theo", "davi"],
    seats: { theo: { x: 1320, y: 238 }, davi: { x: 1405, y: 238 } },
    greetings: [
      "E aí, Davi! Qual é a boa de hoje?",
      "Bom dia, Davi! O que tá pegando por aí?",
      "Fala, Davi! Já tomou o primeiro café?",
      "Davi, senta aí. Como tá o dia?",
      "Chegou cedo hoje, hein? Qual é o plano?",
      "Me conta, Davi: qual é a missão de hoje?",
    ],
    topics: [
      ["Tô cruzando uns dados e tentando não derrubar meu café. 😂", "Prioridades! O café fica na mesa, as métricas comigo."],
      ["Quero entender o que os clientes realmente valorizam.", "Boa. Posso procurar referências para dar mais contexto."],
      ["Preciso organizar os números antes de tirar conclusões.", "Manda ver! Pesquisa boa também começa com calma."],
      ["Tava pensando em como resumir um monte de informação.", "Podemos separar os pontos principais e conferir as fontes."],
      ["Hoje eu queria encontrar um padrão nos comentários.", "Se precisar comparar com o mercado, me chama."],
      ["Uma boa ideia só aparece depois de olhar os detalhes.", "Concordo. Sem pular etapas nem inventar resultado."],
      ["Só queria um café que não esfriasse durante a análise.", "Kkkkk esse desafio nem a nossa IA resolveu ainda."],
    ],
    endings: [
      "Fechado! Depois te conto o que encontrar.",
      "Combinado. A gente se fala daqui a pouco!",
      "Boa! Agora deixa eu salvar meu café. ☕",
      "Valeu! Bora fazer isso direito.",
      "Demorou! Te chamo quando tiver novidades.",
    ],
  },
  {
    room: "Sala de espera · ideias para conteúdo",
    participants: ["lia", "nina"],
    seats: { lia: { x: 1008, y: 230 }, nina: { x: 1112, y: 230 } },
    greetings: [
      "Nina, bora trocar uma ideia rapidinho?",
      "Nina, você tem um minuto pra pensar num conteúdo?",
      "Ei, Nina! Como andam as ideias pro estúdio?",
      "Posso te contar uma coisa que eu queria investigar?",
      "Nina! E se a gente partisse das dúvidas dos clientes?",
      "Fala, Nina! Quer pensar num próximo roteiro?",
    ],
    topics: [
      ["Quero transformar perguntas comuns em um vídeo útil.", "Perfeito. Eu separo as perguntas e confiro o contexto."],
      ["Tive uma ideia de mostrar os bastidores do restaurante.", "Gostei! Vamos ver primeiro se temos mídia real autorizada."],
      ["Um vídeo curto com respostas claras pode funcionar.", "Aí sim. Sem prometer nada que o restaurante não entrega."],
      ["Pensei num quadro de mitos e verdades sobre o cardápio.", "Boa! Antes preciso confirmar cada informação."],
      ["Eu queria uma abertura que prendesse nos primeiros segundos.", "Talvez começar com uma dúvida verdadeira dos clientes."],
      ["Se vier um elogio recorrente, dá pra criar uma história.", "Vou analisar se ele é mesmo recorrente antes de te passar."],
      ["A gente podia ter uma série semanal, né?", "Podia! Mas vamos validar os temas antes de gravar."],
    ],
    endings: [
      "Fechado! Informação boa rende roteiro bom.",
      "Adorei. Me chama quando tiver o material!",
      "Combinado! Nada de criar no escuro. 😄",
      "Boa, Lia! Vou anotar aqui.",
      "Perfeito. Primeiro a verdade, depois o vídeo.",
    ],
  },
  {
    room: "Sala de jogos · pausa para pebolim",
    participants: ["radar", "maya"],
    seats: { radar: { x: 1027, y: 556 }, maya: { x: 1117, y: 556 } },
    greetings: [
      "Maya, cinco minutinhos de pebolim liberados?",
      "Maya, desafio rápido: uma partida ou uma reunião?",
      "E aí, chefe! Aceita uma revanche?",
      "Maya! Aposto um café que ganho essa partida.",
      "Posso fazer uma pausa estratégica no pebolim? 😂",
      "Chefe, preciso testar meus reflexos nessa mesa.",
    ],
    topics: [
      ["Só se a sua próxima tendência não for de 2022! 😂", "Aí pegou pesado. Vou checar as datas direitinho."],
      ["Libero, mas depois quero ver as fontes da pesquisa.", "Negócio fechado. Sem tendência sem comprovação."],
      ["Uma partida e voltamos para as prioridades, combinado?", "Fechou! Já separei espaço na agenda imaginária."],
      ["Se perder, você explica seu último gráfico!", "Crueldade! Prefiro perder de goleada. 😂"],
      ["Tô precisando de uma pausa também, confesso.", "Então vamos jogar. Cabeça descansada trabalha melhor."],
      ["Tudo bem, mas nada de transformar isso em reunião.", "Prometo! No máximo um brainstorm entre os gols."],
      ["Aceito. Quem perder organiza o próximo café.", "Aposta ousada, Maya. Agora eu vou levar a sério."],
    ],
    endings: [
      "Aí sim! Depois a gente marca a revanche.",
      "Combinado. Mas hoje eu não vou facilitar!",
      "Kkkkk fechado. Vamos voltar pro trabalho depois.",
      "Boa sorte, Radar. Vai precisar! 😎",
      "Tá valendo! Só não reclama do placar.",
    ],
  },
  {
    room: "Reuniões · visibilidade em IA",
    participants: ["maya", "vera"],
    seats: { maya: { x: 1282, y: 540 }, vera: { x: 1380, y: 540 } },
    greetings: [
      "Vera, como estamos pensando em medir a visibilidade?",
      "Vera, me explica sua estratégia pra pesquisa nas IAs.",
      "Vamos alinhar os próximos passos, Vera?",
      "Vera, qual pergunta faz sentido testar primeiro?",
      "Quero entender nosso plano de visibilidade, Vera.",
      "Vera, como garantimos que a análise seja confiável?",
    ],
    topics: [
      ["Temos que fazer perguntas reais e registrar as respostas.", "Perfeito. Assim conseguimos comparar sem chute."],
      ["Preciso conferir as fontes citadas pelas IAs.", "Ótimo. Não basta aparecer: temos que entender por quê."],
      ["Podemos repetir perguntas e observar as diferenças.", "Boa! Isso ajuda a evitar conclusões apressadas."],
      ["Quero separar descoberta de restaurante e recomendação.", "Faz sentido. São experiências diferentes pro cliente."],
      ["Vou olhar se o nome aparece e em qual contexto.", "Excelente. O contexto importa tanto quanto a menção."],
      ["O ideal é guardar data, pergunta e resposta.", "Assim a gente cria um histórico que dá pra auditar."],
      ["Sem dados novos, eu não vou inventar resultado.", "É exatamente isso que espero. Primeiro as evidências."],
    ],
    endings: [
      "Fechado! Primeiro evidência, depois estratégia.",
      "Vou registrar tudo direitinho.",
      "Combinado, Maya. Te aviso quando houver resultado.",
      "Boa! Uma análise de cada vez.",
      "Perfeito. Assim fica mais fácil decidir.",
    ],
  },
  {
    room: "Sala de jogos · pesquisa e risadas",
    participants: ["theo", "radar"],
    seats: { theo: { x: 1117, y: 556 }, radar: { x: 1027, y: 556 } },
    greetings: [
      "Radar, qual a novidade? Além de perder no arcade. 😂",
      "E aí, Radar! Encontrou alguma coisa interessante?",
      "Bora jogar uma e depois comparar nossas pesquisas?",
      "Radar, qual é o assunto da vez?",
      "Me diz uma coisa: você trabalha ou mora nessa sala?",
      "Fala, Radar! Tá de olho no que acontece lá fora?",
    ],
    topics: [
      ["Tô olhando assuntos que podem ganhar força.", "Legal. Eu posso conferir se isso aparece nos concorrentes."],
      ["Queria descobrir o que é tendência e o que é modinha.", "Boa pergunta. Dá pra começar olhando a evolução."],
      ["Preciso cruzar datas com o calendário local.", "Faz sentido. Contexto vale mais que um pico solto."],
      ["Ainda não tenho sinal validado, só hipóteses.", "Melhor assim. A gente verifica antes de anunciar."],
      ["Tava pensando em eventos que mudam o movimento.", "Eu procuro referências pra comparar com o mercado."],
      ["Quero separar interesse real de barulho na internet.", "Se precisar de evidências externas, conta comigo."],
      ["Tenho certeza de que esse jogo foi programado contra mim.", "Kkkkk isso eu não consigo provar com a pesquisa."],
    ],
    endings: [
      "Fechado! A gente cruza os achados depois.",
      "Boa! Mas agora é minha vez de jogar.",
      "Combinado, Theo. Sem conclusões apressadas.",
      "Valeu! Me manda o que achar.",
      "Demorou! Primeiro a partida, depois o gráfico.",
    ],
  },
  {
    room: "Sala de espera · escuta e descoberta",
    participants: ["lia", "vera"],
    seats: { lia: { x: 1008, y: 230 }, vera: { x: 1112, y: 230 } },
    greetings: [
      "Vera, posso tirar uma dúvida com você?",
      "Vera, vem cá! Tô pensando numa coisa.",
      "Como a gente junta feedback com visibilidade em IA?",
      "Vera, quer conversar sobre a jornada do cliente?",
      "E aí, Vera! Tudo tranquilo na sua pesquisa?",
      "Vera, queria comparar duas formas de escutar o público.",
    ],
    topics: [
      ["Uma IA pode citar o restaurante por motivos diferentes.", "Boa. Nas avaliações também precisamos ler o contexto."],
      ["Vale comparar recomendações com opiniões de clientes.", "Isso! Uma coisa ajuda a interpretar a outra."],
      ["Não dá pra confundir aparecer na resposta com ser bem avaliado.", "Perfeito. São sinais distintos e ambos importam."],
      ["Eu começaria registrando as perguntas utilizadas.", "E eu organizo os temas dos comentários para cruzar."],
      ["O melhor é conferir várias fontes antes de decidir.", "Concordo. Um comentário isolado pode enganar."],
      ["Quero entender quais necessidades aparecem nas buscas.", "Eu posso olhar se as mesmas dúvidas chegam nos feedbacks."],
      ["Hoje só tenho hipóteses; preciso medir primeiro.", "Ótimo. É assim que evitamos falar coisa sem base."],
    ],
    endings: [
      "Combinado! Quando eu medir, te conto.",
      "Gostei dessa troca, Lia!",
      "Fechado. Vamos juntar as pistas com cuidado.",
      "Boa conversa. Depois cruzamos os registros.",
      "Perfeito! Uma evidência de cada vez.",
    ],
  },
  {
    room: "Refeitório · pausa do estúdio",
    participants: ["nina", "maya"],
    seats: { nina: { x: 1320, y: 238 }, maya: { x: 1405, y: 238 } },
    greetings: [
      "Maya, pausa do café! Posso te mostrar uma ideia?",
      "Chefe, nosso estúdio merece um lanche, né?",
      "Maya, bora pensar no próximo conteúdo?",
      "Trouxe café e uma pergunta sobre os vídeos.",
      "E aí, Maya! Como tá o plano de criação?",
      "Maya, posso ter dois minutos de brainstorm?",
    ],
    topics: [
      ["Quero trabalhar só com mídia real e aprovada.", "Perfeito. Eu não vou publicar nada sem autorização."],
      ["O roteiro precisa partir do que a pesquisa confirmar.", "Concordo. Primeiro insight, depois gravação."],
      ["Seria bom montar opções de abertura pro mesmo vídeo.", "Boa! A gente testa qual comunica melhor a mensagem."],
      ["Vamos manter as publicações aguardando aprovação.", "Com certeza. Você valida antes de qualquer postagem."],
      ["Um bom vídeo também precisa respeitar o público.", "Sim! Melhor ser útil do que exagerar na promessa."],
      ["Quero que cada peça tenha objetivo claro.", "Aí fica mais fácil escolher formato e duração."],
      ["Acho que a equipe merece uma pausa pro café.", "Isso eu apoio. Mas divide o bolo comigo. 😂"],
    ],
    endings: [
      "Fechou! Vou montar as opções com calma.",
      "Combinado, Maya. Te mostro antes de usar.",
      "Amei. Agora me passa o açúcar! ☕",
      "Pode deixar! Nada vai ao ar sem o seu sinal.",
      "Boa! Vou anotar enquanto lembro.",
    ],
  },
  {
    room: "Reuniões · análise de feedback",
    participants: ["davi", "lia"],
    seats: { davi: { x: 1282, y: 540 }, lia: { x: 1380, y: 540 } },
    greetings: [
      "Lia, me ajuda a entender os feedbacks?",
      "Lia, qual é o melhor jeito de organizar os comentários?",
      "Quero fazer uma análise útil. Por onde começo?",
      "Lia, bora alinhar como vamos ler os dados?",
      "Tem um minutinho pra falar de indicadores, Lia?",
      "Lia, preciso da sua visão sobre a experiência do cliente.",
    ],
    topics: [
      ["Eu começaria separando elogios, dúvidas e reclamações.", "Ótimo. Assim as métricas não misturam coisas diferentes."],
      ["É importante identificar temas que se repetem.", "Boa. Vou olhar a frequência e guardar exemplos."],
      ["Uma nota baixa isolada não conta a história toda.", "Concordo. Precisamos do texto e do contexto."],
      ["Tem que olhar o canal e a data do comentário.", "Sim. Isso evita comparar períodos incompatíveis."],
      ["Dúvidas sem resposta também merecem atenção.", "Perfeito. Posso sinalizar esses casos na análise."],
      ["Eu quero conferir as fontes antes de classificar.", "Pode deixar. Rastreabilidade vem primeiro."],
      ["Ainda não tenho novos comentários pra afirmar nada.", "Sem problema. Melhor aguardar dados do que inventar."],
    ],
    endings: [
      "Fechado! Te passo tudo quando estiver conferido.",
      "Boa! Vamos com calma e precisão.",
      "Combinado, Davi. Depois revisamos juntos.",
      "Perfeito. Assim ninguém interpreta errado.",
      "Fechou! Um bom diagnóstico começa na escuta.",
    ],
  },
  {
    room: "Operações · bastidores da equipe",
    participants: ["vera", "nina"],
    seats: { vera: { x: 214, y: 509 }, nina: { x: 401, y: 509 } },
    greetings: [
      "Nina, vamos organizar as pendências rapidinho?",
      "Nina, nosso checklist tá precisando de carinho. 😂",
      "Bora revisar o fluxo de aprovação, Nina?",
      "Como estão os bastidores do estúdio?",
      "Nina, deixa eu te perguntar sobre os arquivos.",
      "E aí, Nina! Tudo certo com o planejamento?",
    ],
    topics: [
      ["Quero separar mídia aprovada da que ainda falta validar.", "Ótimo. Isso evita usar material errado."],
      ["Preciso de nomes claros pros arquivos dos vídeos.", "Boa. Organização economiza tempo depois."],
      ["Tô preparando um roteiro, mas faltam informações.", "Vamos registrar o que falta antes de seguir."],
      ["Seria útil ter uma lista de tarefas por prioridade.", "Concordo. A gente deixa tudo visível no painel."],
      ["Não quero confundir revisão com aprovação final.", "Perfeito. São etapas diferentes mesmo."],
      ["Acho que uma rotina simples já resolve muita bagunça.", "Exatamente! Processo bom não precisa ser complicado."],
      ["A cafeteira devia ter manutenção preventiva também.", "Kkkkk esse item vai pro topo das prioridades."],
    ],
    endings: [
      "Combinado! Vou atualizar as anotações.",
      "Fechou. Assim ninguém se perde.",
      "Boa, Vera! Depois eu te mostro como ficou.",
      "Perfeito! Organização é metade do trabalho.",
      "Valeu! E não esquece o café. ☕",
    ],
  },
  {
    room: "Estratégia · ideias para a semana",
    participants: ["maya", "davi"],
    seats: { maya: { x: 638, y: 613 }, davi: { x: 768, y: 613 } },
    greetings: [
      "Davi, bora pensar nas prioridades da semana?",
      "Davi, me ajuda a enxergar o quadro geral?",
      "E aí, Davi! O que é mais importante analisar?",
      "Podemos alinhar a próxima decisão, Davi?",
      "Davi, senta aqui. Quero revisar nosso plano.",
      "Quero uma estratégia bem pé no chão. Topa, Davi?",
    ],
    topics: [
      ["Primeiro precisamos separar fatos de hipóteses.", "Concordo. Não vamos tratar suposição como resultado."],
      ["Eu olharia impacto e esforço antes de priorizar.", "Boa. Isso dá uma ordem clara às ações."],
      ["Quero conferir se os indicadores contam a mesma história.", "Perfeito. Se houver contradição, investigamos."],
      ["Talvez seja melhor começar com um problema bem definido.", "Sim. Plano gigante sem foco não ajuda ninguém."],
      ["Uma decisão só vale se pudermos explicar o motivo.", "Exatamente. Quero evidência em cada prioridade."],
      ["Podemos revisar o que aprendemos antes de criar mais tarefas.", "Ótimo. Melhor aproveitar o que já sabemos."],
      ["Ainda faltam dados para fechar uma recomendação.", "Sem pressa. Vamos deixar essa dependência explícita."],
    ],
    endings: [
      "Combinado, Maya. Eu organizo os pontos.",
      "Fechado. Te aviso quando puder concluir.",
      "Boa! Assim temos um plano defensável.",
      "Perfeito. Vamos decidir com cabeça fria.",
      "Pode deixar. Nada de números tirados do nada.",
    ],
  },
  {
    room: "Estratégia · voz dos clientes",
    participants: ["lia", "maya"],
    seats: { lia: { x: 638, y: 613 }, maya: { x: 768, y: 613 } },
    greetings: [
      "Maya, posso te contar uma ideia sobre os clientes?",
      "Chefe, tem um minutinho pra escuta?",
      "Maya, como a gente transforma feedback em melhoria?",
      "Bora pensar na experiência do cliente, Maya?",
      "Queria alinhar as prioridades com você.",
      "Maya, vamos conversar sobre como ouvir melhor?",
    ],
    topics: [
      ["Quero entender primeiro quais problemas são frequentes.", "Ótimo. Vou separar os temas antes de qualquer conclusão."],
      ["Precisamos distinguir reclamação urgente de sugestão.", "Perfeito. Posso organizar essa diferença na triagem."],
      ["Um elogio também pode mostrar o que vale preservar.", "Verdade. Não dá pra olhar só o que está ruim."],
      ["Quero dar atenção a perguntas que ficaram sem resposta.", "Boa! Esse tipo de sinal não pode se perder."],
      ["Sem dados recentes, não dá pra definir a prioridade.", "Concordo. Vamos deixar isso claro no relatório."],
      ["Uma mudança pequena pode melhorar muito o atendimento.", "Vamos investigar qual ajuste faria mais sentido."],
      ["Tô precisando de um café antes da próxima decisão. 😂", "Kkkkk eu registro isso como pausa da equipe."],
    ],
    endings: [
      "Fechado, Lia. Me avisa quando conferir.",
      "Boa conversa! Vamos acompanhar com cuidado.",
      "Perfeito. Assim decidimos com mais segurança.",
      "Combinado. Obrigada por trazer esse olhar.",
      "Valeu, Lia! Depois me mostra os pontos.",
    ],
  },
  {
    room: "Refeitório · ideias da tendência ao vídeo",
    participants: ["nina", "radar"],
    seats: { nina: { x: 1320, y: 238 }, radar: { x: 1405, y: 238 } },
    greetings: [
      "Radar, me conta: tem alguma ideia boa pro estúdio?",
      "E aí, Radar! Vamos pensar num conteúdo juntos?",
      "Radar, o que você anda observando por aí?",
      "Quero um assunto atual. Consegue me ajudar?",
      "Tem alguma tendência que vale investigar, Radar?",
      "Radar, me salva do bloqueio criativo! 😂",
    ],
    topics: [
      ["Tô acompanhando temas que podem ganhar interesse.", "Legal! Quando validar, a gente pensa num formato."],
      ["Queria cruzar assuntos em alta com o que o público busca.", "Boa. O roteiro fica melhor quando tem contexto."],
      ["Ainda preciso conferir se o assunto é relevante agora.", "Perfeito. Não vou criar vídeo em cima de modinha velha."],
      ["Podemos olhar datas e eventos da região.", "Amei! Só precisamos conectar isso ao restaurante."],
      ["Uma pergunta recorrente pode virar tendência de conteúdo.", "Concordo. Vou pedir os dados antes de roteirizar."],
      ["Tenho hipóteses, mas nenhuma oportunidade confirmada.", "Sem problema! Melhor pesquisar do que inventar."],
      ["Descobri que café e criatividade funcionam bem juntos.", "Kkkkk agora só falta provar com uma pesquisa."],
    ],
    endings: [
      "Fechado, Nina. Te aviso quando validar.",
      "Combinado! Vamos fazer algo útil.",
      "Boa! Depois a gente alinha com a Maya.",
      "Gostei. Vou continuar acompanhando os sinais.",
      "Demorou! Não esquece de me mostrar o roteiro.",
    ],
  },
  {
    room: "Reuniões · pesquisa e presença",
    participants: ["theo", "vera"],
    seats: { theo: { x: 1282, y: 540 }, vera: { x: 1380, y: 540 } },
    greetings: [
      "Vera, vamos comparar pesquisa de mercado e visibilidade?",
      "E aí, Vera! Como andam suas perguntas para as IAs?",
      "Quero entender uma coisa sobre recomendações, Vera.",
      "Vera, posso cruzar minhas fontes com as suas?",
      "Vamos conversar sobre o que os clientes encontram online?",
      "Vera, qual é a diferença entre ser citado e recomendado?",
    ],
    topics: [
      ["Ser citado não significa necessariamente ser indicado.", "Boa distinção. Vou observar isso nas fontes públicas."],
      ["Preciso registrar as respostas exatas das ferramentas.", "Ótimo. Assim podemos comparar com outras pesquisas."],
      ["Uma pergunta pode produzir resultados bem diferentes.", "Faz sentido. Vou anotar o contexto de cada uma."],
      ["Quero verificar se as fontes realmente falam do local.", "Eu também. Lugar com nome parecido pode confundir."],
      ["Uma boa análise precisa considerar mais de uma busca.", "Concordo. Um único resultado não basta."],
      ["Ainda não tenho medição nova para te mostrar.", "Tranquilo. A gente cruza quando houver dados."],
      ["O desafio é organizar informação sem inventar certeza.", "Exatamente! Vamos deixar os limites claros."],
    ],
    endings: [
      "Fechado! Te compartilho o que puder confirmar.",
      "Boa. Vamos manter as fontes organizadas.",
      "Combinado, Theo. Depois a gente compara.",
      "Perfeito! Mais evidência, menos achismo.",
      "Valeu. Agora cada um volta à sua pesquisa.",
    ],
  },
];

type RoomKey = "espera" | "refeitorio" | "jogos" | "reunioes" | "operacoes" | "estrategia";
type SocialVenue = { room: string; seats: readonly [Point, Point]; seated: boolean };

const OTHER_ROOMS: Record<RoomKey, SocialVenue> = {
  espera: {
    room: "Sala de espera · conversa da equipe",
    seats: [{ x: 1008, y: 230 }, { x: 1112, y: 230 }],
    seated: true,
  },
  refeitorio: {
    room: "Refeitório · bate-papo",
    seats: [{ x: 1320, y: 238 }, { x: 1405, y: 238 }],
    seated: true,
  },
  jogos: {
    room: "Sala de jogos · pausa para jogar",
    seats: [{ x: 1070, y: 558 }, { x: 1152, y: 558 }],
    seated: false,
  },
  reunioes: {
    room: "Reuniões · alinhamento",
    seats: [{ x: 1282, y: 540 }, { x: 1380, y: 540 }],
    seated: true,
  },
  operacoes: {
    room: "Operações · organização",
    seats: [{ x: 214, y: 509 }, { x: 401, y: 509 }],
    seated: false,
  },
  estrategia: {
    room: "Estratégia · planejamento",
    seats: [{ x: 638, y: 613 }, { x: 768, y: 613 }],
    seated: true,
  },
};

// As duplas mudam de sala ao se reencontrar; a sala original continua sendo a primeira.
const OTHER_ROOM_ROTATIONS: readonly (readonly RoomKey[])[] = [
  ["reunioes", "estrategia"],
  ["refeitorio", "operacoes"],
  ["jogos"],
  ["estrategia", "refeitorio"],
  ["jogos"],
  ["reunioes", "operacoes"],
  ["espera", "estrategia"],
  ["estrategia", "espera"],
  ["refeitorio", "reunioes"],
  ["operacoes", "reunioes"],
  ["espera", "operacoes"],
  ["jogos", "reunioes"],
  ["estrategia", "refeitorio"],
];

function conversationTurn(scene: Conversation, revisit: number, phase: number): { speaker: AgentKey; line: string } | undefined {
  const first = scene.participants[0];
  const second = scene.participants[1];
  if (phase === 2) return { speaker: first, line: scene.greetings[(revisit * 5) % scene.greetings.length] };
  const topic = scene.topics[(revisit * 3) % scene.topics.length];
  if (phase === 3) return { speaker: second, line: topic[0] };
  if (phase === 4) return { speaker: first, line: topic[1] };
  if (phase === 5) return { speaker: second, line: scene.endings[(revisit * 2) % scene.endings.length] };
  return undefined;
}

function pathTo(start: Point, end: Point, lane = 0): Point[] {
  if (Math.hypot(start.x - end.x, start.y - end.y) < 2) return [];
  const sameArea = (p: Point, q: Point) => (p.x > 925) === (q.x > 925) &&
    (p.y < 340) === (q.y < 340) && (p.x < 1190) === (q.x < 1190);
  if (sameArea(start, end)) return [end];
  const hall = { x: 913 + lane * 5, y: 331 + lane * 3 };
  const door = (p: Point): Point => {
    if (p.x > 925) return { x: p.x < 1190 ? 1095 : 1300, y: p.y < 340 ? 321 : 375 };
    return { x: p.x < 480 ? 405 : 650, y: p.y < 340 ? 258 : 374 };
  };
  return [door(start), hall, door(end), end];
}

function Chair({ x, y, color = "#695a76" }: { x: number; y: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="-19" y="-27" width="38" height="29" fill="#433b52" />
      <rect x="-14" y="-23" width="28" height="21" fill={color} />
      <rect x="-22" y="-7" width="44" height="15" fill="#433b52" />
      <rect x="-17" y="-5" width="34" height="11" fill={color} />
      <rect x="-15" y="8" width="6" height="5" fill="#433b52" />
      <rect x="9" y="8" width="6" height="5" fill="#433b52" />
    </g>
  );
}

function Furniture({ x, y, monitor = true }: { x: number; y: number; monitor?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <Chair x={0} y={45} color="#758ab0" />
      <rect x="-42" y="-12" width="84" height="39" fill="#694735" />
      <rect x="-38" y="-18" width="76" height="37" fill="#d3a671" />
      <rect x="-32" y="17" width="9" height="16" fill="#694735" />
      <rect x="25" y="17" width="9" height="16" fill="#694735" />
      {monitor && (
        <g>
          <rect x="-25" y="-25" width="50" height="29" fill="#282a40" />
          <rect x="-21" y="-21" width="42" height="21" fill="#6cbcc6" />
          <rect x="-4" y="4" width="8" height="7" fill="#282a40" />
          <rect x="-18" y="11" width="36" height="4" fill="#f4e8cd" />
        </g>
      )}
    </g>
  );
}

function Character({
  agent,
  position,
  selected,
  reducedMotion,
  seated,
  startDelayMs,
  lane,
  speech,
  speechOrigin,
  onSelect,
}: {
  agent: AgentState;
  position: Point;
  selected: boolean;
  reducedMotion: boolean;
  seated: boolean;
  startDelayMs: number;
  lane: number;
  speech?: string;
  speechOrigin?: "real" | "ambiental";
  onSelect: (key: AgentKey) => void;
}) {
  const [hover, setHover] = useState(false);
  const busy = agent.status === "rodando";
  const shade = AGENTS[agent.key].color;
  const [currentPosition, setCurrentPosition] = useState(position);
  const currentRef = useRef(position);
  const destinationX = position.x;
  const destinationY = position.y;
  useEffect(() => {
    if (reducedMotion) {
      currentRef.current = { x: destinationX, y: destinationY };
      return;
    }
    const stops = pathTo(currentRef.current, { x: destinationX, y: destinationY }, lane);
    if (stops.length === 0) return;
    let stopIndex = 0;
    let frame = 0;
    let lastTime = 0;
    const step = (time: number) => {
      const seconds = Math.min((time - (lastTime || time)) / 1000, 0.05);
      lastTime = time;
      let distanceLeft = seconds * 190;
      let current = currentRef.current;
      while (distanceLeft > 0 && stopIndex < stops.length) {
        const next = stops[stopIndex];
        const remaining = Math.hypot(next.x - current.x, next.y - current.y);
        if (remaining <= distanceLeft) {
          current = next;
          distanceLeft -= remaining;
          stopIndex += 1;
        } else {
          const ratio = distanceLeft / remaining;
          current = { x: current.x + (next.x - current.x) * ratio, y: current.y + (next.y - current.y) * ratio };
          distanceLeft = 0;
        }
      }
      currentRef.current = current;
      setCurrentPosition(current);
      if (stopIndex < stops.length) frame = window.requestAnimationFrame(step);
    };
    // A pequena pausa permite ver o personagem levantar antes de caminhar.
    const departure = window.setTimeout(() => { frame = window.requestAnimationFrame(step); }, startDelayMs);
    return () => {
      window.clearTimeout(departure);
      window.cancelAnimationFrame(frame);
    };
  }, [destinationX, destinationY, reducedMotion, lane, startDelayMs]);
  const look = APPEARANCE[agent.key];
  const walking = Math.hypot(currentPosition.x - destinationX, currentPosition.y - destinationY) > 3;
  const isSeated = seated && (reducedMotion || !walking);
  const bubbleLeft = destinationX > 675;
  const bubbleX = bubbleLeft ? -390 : 36;
  const bubbleY = destinationY < 265 ? -176 : -190;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${AGENTS[agent.key].name}: ${busy ? "executando tarefa" : agent.status === "erro" ? "erro" : "disponível"}`}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(agent.key);
        }
      }}
      onClick={() => onSelect(agent.key)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        transform: `translate(${reducedMotion ? position.x : currentPosition.x}px, ${reducedMotion ? position.y : currentPosition.y}px)`,
        cursor: "pointer",
        outline: "none",
      }}
    >
      <title>{`${AGENTS[agent.key].name} — ${agent.task ?? "Disponível"}`}</title>
      <g className={busy && !reducedMotion && !walking ? "pixel-working" : walking && !reducedMotion ? "pixel-walk" : speech && !reducedMotion ? "pixel-speaking" : isSeated && !reducedMotion ? "pixel-sit" : ""}>
        <ellipse cy="4" rx="15" ry="5" fill="#372b40" opacity=".22" />
        <g transform={isSeated ? "translate(0 5)" : undefined}>
        <rect x={look.silhouette === "long" ? -12 : -10} y="-29" width={look.silhouette === "long" ? 24 : 20} height="20" fill={shade} />
        {look.silhouette === "long" && <path d="M-12 -13H12L16 0H-16Z" fill={shade} />}
        {look.silhouette === "neutral" && <rect x="-13" y="-21" width="26" height="4" fill="#e3b75e" />}
        <rect x="-13" y="-25" width="5" height="14" fill={shade} />
        <rect x="8" y="-25" width="5" height="14" fill={shade} />
        <rect x="-8" y="-9" width={isSeated ? 9 : 6} height={isSeated ? 6 : 12} fill="#343454" />
        <rect x={isSeated ? 1 : 2} y="-9" width={isSeated ? 9 : 6} height={isSeated ? 6 : 12} fill="#343454" />
        <rect x="-11" y="-49" width="22" height="21" fill={look.skin} />
        {look.silhouette === "long" && <><rect x="-16" y="-50" width="6" height="28" fill={look.hair} /><rect x="10" y="-50" width="6" height="28" fill={look.hair} /></>}
        <rect x="-13" y="-51" width="26" height={look.silhouette === "short" ? 7 : 10} fill={look.hair} />
        <rect x="-6" y="-39" width="3" height="3" fill="#41302e" />
        <rect x="4" y="-39" width="3" height="3" fill="#41302e" />
        </g>
      </g>
      {(selected || hover) && <rect x="-20" y="-56" width="40" height="59" fill="none" stroke="#ffcf55" strokeWidth="3" strokeDasharray="6 3" />}
      <g transform="translate(0 -66)">
        <rect x="-31" y="-13" width="62" height="20" rx="4" fill="#27243f" />
        <text textAnchor="middle" y="1" fill="#fff" fontSize="11" fontFamily={PIXEL_FONT} fontWeight="bold">
          {AGENTS[agent.key].name}{busy ? " ⚡" : agent.status === "erro" ? " !" : ""}
        </text>
      </g>
      {speech && (reducedMotion || !walking) && (
        <g pointerEvents="none">
          <path
            d={bubbleLeft ? "M-36 -105L-13 -86L-36 -94Z" : "M36 -105L13 -86L36 -94Z"}
            fill="#fffdf5"
            stroke="#35304c"
            strokeWidth="2"
          />
          <foreignObject x={bubbleX} y={bubbleY} width="354" height="166">
            <div
              style={{
                boxSizing: "border-box",
                width: "100%",
                minHeight: "80px",
                maxHeight: "162px",
                overflowWrap: "anywhere",
                whiteSpace: "normal",
                padding: "10px 12px",
                border: "3px solid #35304c",
                borderRadius: "10px",
                background: "#fffdf5",
                boxShadow: "4px 4px 0 #35304c",
                color: "#322c47",
                fontFamily: "system-ui, sans-serif",
                fontSize: "14px",
                lineHeight: "1.35",
              }}
            >
              <div style={{ fontWeight: 700, marginBottom: "4px" }}>
                {AGENTS[agent.key].name}
                <span style={{ color: "#756e85", marginLeft: "8px", fontWeight: 400, fontSize: "10px" }}>
                  {speechOrigin === "real" ? "Registro do Convex" : "Conversa de ambientação"}
                </span>
              </div>
              {speech}
            </div>
          </foreignObject>
        </g>
      )}
    </g>
  );
}

export default function OfficePixel({
  agents,
  selected,
  onSelect,
  reducedMotion,
}: {
  agents: AgentState[];
  selected: AgentKey | null;
  onSelect: (key: AgentKey | null) => void;
  reducedMotion: boolean;
}) {
  const working = agents.filter((agent) => agent.status === "rodando").length;
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (reducedMotion) return;
    const interval = window.setInterval(() => setTick((current) => current + 1), 5400);
    return () => window.clearInterval(interval);
  }, [reducedMotion]);
  const phase = tick % 8;
  const sceneNumber = Math.floor(tick / 8);
  const sceneIndex = sceneNumber % CONVERSATIONS.length;
  const scene = CONVERSATIONS[sceneIndex];
  const revisit = Math.floor(sceneNumber / CONVERSATIONS.length);
  const extraRooms = OTHER_ROOM_ROTATIONS[sceneIndex];
  const placeInRotation = (revisit + sceneIndex) % (extraRooms.length + 1);
  const venue: SocialVenue = placeInRotation === 0
    ? {
      room: scene.room,
      seats: [
        scene.seats[scene.participants[0]] ?? REST_SPOTS[scene.participants[0]],
        scene.seats[scene.participants[1]] ?? REST_SPOTS[scene.participants[1]],
      ],
      seated: !scene.room.startsWith("Sala de jogos") && !scene.room.startsWith("Operações"),
    }
    : OTHER_ROOMS[extraRooms[placeInRotation - 1]];
  const participantsIdle = scene.participants.every((key) => agents.find((agent) => agent.key === key)?.status === "idle");
  const sceneActive = participantsIdle && phase <= 5;
  const turn = sceneActive ? conversationTurn(scene, revisit, phase) : undefined;
  const busySpeaker = agents.find((agent) => agent.key === selected && (agent.status === "rodando" || agent.status === "erro")) ??
    agents.find((agent) => agent.status === "rodando" || agent.status === "erro");
  const speakerKey = turn?.speaker ?? busySpeaker?.key;
  const realSpeech = busySpeaker?.status === "erro"
    ? "Minha última execução teve um erro. Clique em mim para conferir os detalhes."
    : busySpeaker?.line
      ? `${busySpeaker.line.length > 115 ? `${busySpeaker.line.slice(0, 112)}… Clique para ler tudo.` : busySpeaker.line}`
      : "Estou executando uma tarefa real. Clique em mim para acompanhar os registros.";
  return (
    <div className="relative h-full w-full overflow-auto bg-[#21283e]">
      <style>{`
        @keyframes pixel-type { 0%,100% { transform: translateY(0); } 50% { transform: translateY(2px); } }
        @keyframes pixel-step { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
        @keyframes pixel-settle { from { transform: translateY(-5px); } to { transform: translateY(0); } }
        @keyframes pixel-chat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-2px); } }
        .pixel-working { animation: pixel-type .9s steps(2) infinite; }
        .pixel-walk { animation: pixel-step .7s steps(2) infinite; }
        .pixel-sit { animation: pixel-settle .45s steps(3) both; }
        .pixel-speaking { animation: pixel-chat 1.1s steps(2) infinite; }
        @media (prefers-reduced-motion: reduce) { .pixel-working, .pixel-walk, .pixel-sit, .pixel-speaking { animation: none; } }
      `}</style>
      <svg viewBox="0 0 1500 680" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Escritório panorâmico pixel art do Bora Comer com salas de trabalho à esquerda e convivência à direita" className="h-full min-h-[400px] w-full" style={{ imageRendering: "pixelated" }}>
        <defs>
          <pattern id="floor-pixels" width="32" height="32" patternUnits="userSpaceOnUse">
            <rect width="32" height="32" fill="#e6d7bc" />
            <path d="M32 0H0V32" fill="none" stroke="#d5c3a7" strokeWidth="2" />
          </pattern>
        </defs>
        <rect width="1500" height="680" fill="#28364d" />
        <rect x="28" y="31" width="1444" height="620" fill="url(#floor-pixels)" stroke="#192c3d" strokeWidth="15" />
        <rect x="44" y="49" width="420" height="214" fill="#f1dfbc" />
        <rect x="496" y="49" width="418" height="214" fill="#ddeddf" />
        <rect x="44" y="378" width="420" height="257" fill="#e9d7ea" />
        <rect x="496" y="378" width="418" height="257" fill="#f7dfce" />
        <path d="M480 32V262 M480 379V525 M480 590V635 M28 278H355 M690 278H932 M28 365H355 M690 365H932" stroke="#594f66" strokeWidth="15" />
        <path d="M42 42H1458 M42 645H1458 M42 42V645 M1458 42V645 M932 42V293 M932 371V645" stroke="#394458" strokeWidth="18" fill="none" />
        <g fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="15" fill="#47405d">
          <text x="67" y="80">ATENDIMENTO &amp; FEEDBACK</text>
          <text x="522" y="80">CRIACAO &amp; TENDENCIAS</text>
          <text x="68" y="404">OPERACOES</text>
          <text x="523" y="404">SALA DE ESTRATEGIA</text>
        </g>
        <rect x="947" y="48" width="242" height="244" fill="#f0d9e7" />
        <rect x="1201" y="48" width="252" height="244" fill="#fbe6b9" />
        <rect x="947" y="385" width="242" height="250" fill="#d4eae2" />
        <rect x="1201" y="385" width="252" height="250" fill="#d9daf1" />
        <path d="M1195 48V292 M1195 385V635 M947 337H1453" stroke="#55465d" strokeWidth="12" />
        <path d="M956 302H1061 M1140 302H1258 M1365 302H1453 M956 373H1060 M1140 373H1256 M1367 373H1453" stroke="#55465d" strokeWidth="10" />
        <g fontFamily={PIXEL_FONT} fontWeight="bold" fontSize="19" fill="#47405d">
          <text x="978" y="79">SALA DE ESPERA</text>
          <text x="1230" y="79">REFEITORIO</text>
          <text x="981" y="417">SALA DE JOGOS</text>
          <text x="1230" y="417">REUNIOES</text>
        </g>
        {/* Recepção: sofá com almofadas, quadro de avisos, mesa e plantas */}
        <rect x="981" y="94" width="168" height="6" fill="#c6a0b5" />
        <rect x="986" y="103" width="36" height="28" fill="#7a5b88" />
        <rect x="992" y="108" width="24" height="16" fill="#f3d1d9" />
        <rect x="1112" y="105" width="35" height="27" fill="#8c709a" />
        <rect x="1118" y="111" width="23" height="15" fill="#f0d9e7" />
        <rect x="987" y="121" width="153" height="24" fill="#835a8f" />
        <rect x="994" y="113" width="139" height="20" fill="#c89ad2" />
        <rect x="1000" y="118" width="34" height="21" fill="#f0c5d4" />
        <rect x="1044" y="118" width="34" height="21" fill="#e6b1cc" />
        <rect x="1088" y="118" width="35" height="21" fill="#f0c5d4" />
        <Chair x={1125} y={169} color="#b18bc0" />
        <rect x="1030" y="169" width="78" height="22" fill="#a97757" />
        <rect x="1037" y="163" width="64" height="22" fill="#d7ac7e" />
        <rect x="1054" y="166" width="29" height="14" fill="#fff3c4" />
        <path d="M1061 169H1077M1061 174H1077" stroke="#b37a58" strokeWidth="2" />
        <rect x="1154" y="232" width="18" height="20" fill="#b27a5c" />
        <rect x="1150" y="211" width="25" height="22" fill="#5a9b72" />
        <rect x="1155" y="201" width="16" height="16" fill="#85ba81" />
        <rect x="995" y="257" width="150" height="13" fill="#a77c5a" />
        <Chair x={1008} y={230} color="#a880aa" />
        <Chair x={1112} y={230} color="#a880aa" />
        {/* Refeitório: cozinha na parede superior, mesas separadas e cadeiras fixas */}
        <rect x="1218" y="101" width="47" height="74" fill="#9eafba" />
        <rect x="1223" y="105" width="37" height="65" fill="#e7f2ed" />
        <path d="M1223 143H1260" stroke="#a5bac0" strokeWidth="4" />
        <rect x="1253" y="132" width="4" height="9" fill="#738d98" />
        <rect x="1253" y="150" width="4" height="9" fill="#738d98" />
        <rect x="1275" y="111" width="117" height="42" fill="#a67050" />
        <rect x="1281" y="104" width="105" height="39" fill="#e4b887" />
        <rect x="1293" y="111" width="23" height="19" fill="#f8e9cd" />
        <rect x="1298" y="115" width="13" height="7" fill="#bf8057" />
        <rect x="1331" y="116" width="17" height="15" fill="#f8f7e9" />
        <rect x="1335" y="112" width="8" height="5" fill="#b5d9e2" />
        <rect x="1360" y="113" width="17" height="17" fill="#f8f7e9" />
        <rect x="1364" y="116" width="9" height="7" fill="#7b5441" />
        <rect x="1402" y="104" width="36" height="55" fill="#895f4c" />
        <rect x="1407" y="110" width="26" height="26" fill="#f6e7ce" />
        <rect x="1412" y="115" width="16" height="14" fill="#4c5568" />
        <rect x="1416" y="136" width="8" height="8" fill="#8ac4cd" />
        <rect x="1215" y="193" width="63" height="26" fill="#986746" />
        <rect x="1219" y="188" width="55" height="27" fill="#dfb07b" />
        <rect x="1237" y="190" width="17" height="15" fill="#f7f2df" />
        <rect x="1241" y="187" width="9" height="6" fill="#90bdc9" />
        <rect x="1286" y="174" width="143" height="89" fill="#f6d4a8" stroke="#e7b778" strokeWidth="4" />
        <rect x="1296" y="188" width="128" height="35" fill="#9b674e" />
        <rect x="1302" y="182" width="116" height="37" fill="#e9b57d" />
        <rect x="1310" y="188" width="27" height="16" fill="#f9eed7" />
        <rect x="1317" y="190" width="13" height="7" fill="#b0cfd7" />
        <rect x="1357" y="193" width="21" height="16" fill="#f9eed7" />
        <rect x="1363" y="196" width="9" height="5" fill="#bb8054" />
        <rect x="1390" y="188" width="20" height="16" fill="#f9eed7" />
        <rect x="1394" y="190" width="12" height="8" fill="#b0cfd7" />
        <Chair x={1240} y={237} color="#a66f64" />
        <Chair x={1320} y={238} color="#a66f64" />
        <Chair x={1405} y={238} color="#a66f64" />
        {/* Jogos: duas máquinas arcade, tela brilhante, tapete e mesa de pebolim */}
        <rect x="985" y="433" width="181" height="176" fill="#b3d7cc" opacity="0.35" />
        <rect x="971" y="435" width="54" height="75" fill="#54436e" />
        <rect x="977" y="442" width="42" height="35" fill="#293d5c" />
        <rect x="984" y="449" width="29" height="21" fill="#f6b45d" />
        <rect x="984" y="485" width="10" height="9" fill="#e95d89" />
        <rect x="1000" y="485" width="10" height="9" fill="#82cecb" />
        <rect x="1120" y="434" width="51" height="76" fill="#7959a1" />
        <rect x="1126" y="442" width="39" height="35" fill="#2a4161" />
        <rect x="1132" y="447" width="27" height="25" fill="#9edf89" />
        <rect x="1132" y="487" width="10" height="8" fill="#efc25c" />
        <rect x="1147" y="487" width="10" height="8" fill="#e95d89" />
        <rect x="1040" y="500" width="85" height="36" fill="#354c5e" />
        <rect x="1046" y="505" width="73" height="25" fill="#65c3b5" />
        <rect x="1055" y="513" width="19" height="6" fill="#fff3ad" />
        <rect x="1092" y="513" width="18" height="6" fill="#fff3ad" />
        <rect x="1032" y="591" width="92" height="33" fill="#6c5e99" />
        <rect x="1038" y="586" width="80" height="25" fill="#a890c4" />
        <rect x="1063" y="592" width="26" height="12" fill="#fff4d0" />
        <Chair x={1000} y={515} color="#698e9e" />
        {/* Reuniões: quadro de planejamento, mesa, cadeiras e notebook */}
        <rect x="1240" y="424" width="168" height="12" fill="#665975" />
        <rect x="1260" y="426" width="40" height="6" fill="#94b5d8" />
        <rect x="1313" y="426" width="42" height="6" fill="#e8b6cb" />
        <rect x="1367" y="426" width="30" height="6" fill="#e5d4a3" />
        <rect x="1263" y="501" width="145" height="33" fill="#af7b59" />
        <rect x="1273" y="494" width="125" height="25" fill="#e0b47f" />
        <rect x="1314" y="496" width="31" height="17" fill="#3e4767" />
        <rect x="1318" y="499" width="23" height="11" fill="#90b9d8" />
        <Chair x={1282} y={540} color="#8773a4" />
        <Chair x={1380} y={540} color="#8773a4" />
        {/* Operações: tapete, painel de tarefas, arquivos e armário de equipamentos */}
        <rect x="66" y="526" width="367" height="99" fill="#d8bfd8" stroke="#c4a5c9" strokeWidth="5" />
        <path d="M79 534H418M79 616H418" stroke="#efddec" strokeWidth="3" strokeDasharray="14 8" />
        <rect x="83" y="539" width="139" height="72" fill="#2d4055" stroke="#5c718a" strokeWidth="5" />
        <rect x="92" y="546" width="121" height="17" fill="#6488a0" />
        <text x="152" y="558" textAnchor="middle" fontFamily={PIXEL_FONT} fontSize="12" fontWeight="bold" fill="#fff1d3">ROTINAS</text>
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x="95" y={571 + i * 12} width="92" height="7" fill={i === 1 ? "#f5c887" : "#d4e5eb"} />
            <rect x="197" y={571 + i * 12} width="9" height="7" fill={i === 2 ? "#f3a49a" : "#91d3a1"} />
          </g>
        ))}
        <rect x="267" y="539" width="145" height="72" fill="#755b72" />
        <rect x="273" y="545" width="133" height="58" fill="#ad869f" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x={278 + i * 43} y="552" width="36" height="44" fill="#e1c1d6" stroke="#71566b" strokeWidth="3" />
            <rect x={286 + i * 43} y="563" width="20" height="7" fill="#748fa9" />
            <rect x={288 + i * 43} y="581" width="16" height="5" fill="#8f6a86" />
          </g>
        ))}
        <rect x="281" y="606" width="115" height="8" fill="#664f63" />
        {/* Estratégia: mesa de planejamento, cadeiras, mural e estante de referências */}
        <rect x="529" y="525" width="359" height="101" fill="#f0c7ad" stroke="#dfaf99" strokeWidth="5" />
        <path d="M540 533H875M540 619H875" stroke="#ffe3cb" strokeWidth="3" strokeDasharray="13 8" />
        <rect x="538" y="541" width="65" height="67" fill="#4b526b" />
        <rect x="544" y="547" width="53" height="55" fill="#f9ebc5" />
        <rect x="548" y="551" width="20" height="13" fill="#9ec8d1" />
        <rect x="572" y="551" width="20" height="13" fill="#f1b99a" />
        <rect x="548" y="569" width="20" height="13" fill="#d5c2e7" />
        <rect x="572" y="569" width="20" height="13" fill="#f4d579" />
        <rect x="550" y="590" width="40" height="4" fill="#9d9d91" />
        <rect x="632" y="535" width="30" height="17" fill="#946b67" />
        <rect x="744" y="535" width="30" height="17" fill="#946b67" />
        <rect x="632" y="593" width="30" height="16" fill="#946b67" />
        <rect x="744" y="593" width="30" height="16" fill="#946b67" />
        <rect x="613" y="554" width="179" height="42" fill="#8e624b" />
        <rect x="620" y="547" width="165" height="42" fill="#edbc86" />
        <rect x="641" y="555" width="32" height="22" fill="#a2cfd7" />
        <rect x="651" y="558" width="12" height="4" fill="#eaf4e5" />
        <rect x="692" y="558" width="24" height="24" fill="#fff0c5" />
        <rect x="698" y="562" width="12" height="3" fill="#c18b78" />
        <rect x="698" y="570" width="12" height="3" fill="#c18b78" />
        <rect x="739" y="554" width="28" height="21" fill="#f7d97e" />
        <rect x="826" y="535" width="50" height="76" fill="#765861" />
        <rect x="832" y="541" width="38" height="63" fill="#e2bd9e" />
        {[0, 1, 2].map((i) => (
          <g key={i}>
            <rect x="836" y={548 + i * 19} width="10" height="13" fill={i === 0 ? "#75b7ab" : "#b795d0"} />
            <rect x="849" y={550 + i * 19} width="7" height="11" fill="#efb26f" />
            <rect x="858" y={546 + i * 19} width="8" height="15" fill="#859dc6" />
          </g>
        ))}
        <Chair x={638} y={613} color="#ad7d71" />
        <Chair x={768} y={613} color="#ad7d71" />
        {[{ x: 148, y: 133 }, { x: 318, y: 133 }, { x: 612, y: 127 }, { x: 790, y: 127 }, { x: 142, y: 453 }, { x: 314, y: 453 }, { x: 784, y: 453 }].map((p, i) => <Furniture key={i} x={p.x} y={p.y} />)}
        <g>
          <rect x="560" y="447" width="122" height="31" rx="3" fill="#a86c48" />
          <rect x="568" y="441" width="106" height="25" fill="#f1c282" />
          <rect x="579" y="447" width="28" height="10" fill="#b1d1dc" />
          <rect x="627" y="447" width="28" height="10" fill="#b1d1dc" />
        </g>
        {[{ x: 81, y: 222 }, { x: 876, y: 100 }, { x: 75, y: 476 }, { x: 870, y: 470 }].map((p, i) => (
          <g key={i} transform={`translate(${p.x} ${p.y})`}>
            <rect x="-11" y="1" width="22" height="15" fill="#b97753" />
            <rect x="-17" y="-17" width="34" height="24" fill="#5b9c75" />
            <rect x="-10" y="-26" width="20" height="18" fill="#80ba80" />
          </g>
        ))}
        {agents.map((agent) => {
          const place = PLACES[agent.key];
          const joiningConversation = sceneActive && scene.participants.includes(agent.key);
          const position = agent.status !== "idle" ? place.desk
            : joiningConversation ? venue.seats[scene.participants[0] === agent.key ? 0 : 1]
              : REST_SPOTS[agent.key];
          const seated = agent.status !== "idle" ? agent.status !== "erro" : joiningConversation ? venue.seated : true;
          const startDelayMs = joiningConversation && scene.participants[1] === agent.key ? 1550 : 420;
          const speech = speakerKey === agent.key ? (turn ? turn.line : realSpeech) : undefined;
          return <Character key={agent.key} agent={agent} position={position} seated={seated} startDelayMs={startDelayMs} selected={selected === agent.key} reducedMotion={reducedMotion} lane={(Object.keys(PLACES) as AgentKey[]).indexOf(agent.key) - 3} speech={speech} speechOrigin={turn ? "ambiental" : "real"} onSelect={onSelect} />;
        })}
        <rect x="40" y="656" width="1420" height="1" fill="#5f7381" />
      </svg>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-[#222b43]/90 px-3 py-1.5 font-mono text-xs text-white">
        {working > 0 ? `${working} agente(s) executando tarefas reais · ` : "Equipe disponível · "}
        {sceneActive ? venue.room : "clique em um agente"}
      </div>
    </div>
  );
}
