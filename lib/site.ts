// Textos e endereços públicos do site: a página inicial, os metadados, o JSON-LD e o llms.txt leem daqui,
// para o que a pessoa vê e o que buscadores e IAs leem ser sempre a mesma coisa. Puro, sem React.

/** Endereço canônico. Fixo (sem ler o request) para a página inicial sair estática do CDN. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://ravi-social.vercel.app").replace(/\/+$/, "");

export const SITE_TITLE = "Ravi: posts e respostas prontos para o pequeno negócio";
export const SITE_DESCRIPTION =
  "O Ravi cria os posts, deixa pronta a resposta das avaliações e publica no Instagram do seu negócio. Você pede por mensagem e dá o ok.";

/** Última revisão do conteúdo da página inicial (metadados e sitemap). */
export const CONTENT_UPDATED_AT = "2026-12-12T10:00:00-03:00";

export const LINKS = {
  repo: "https://github.com/Durannd/bora-comer",
  video: "https://youtu.be/fTac3-hsELc",
  instagram: "https://www.instagram.com/boracomer.demo/",
  instagramPost: "https://www.instagram.com/p/DgTPkDPDAiF/",
} as const;

/** Páginas de privacidade, termos e exclusão: quem responde e por onde a pessoa fala com a gente. */
export const LEGAL = {
  updatedAt: "18 de dezembro de 2026",
  owner: "GRIO APOIO A EDUCACAO LTDA (Griô), CNPJ 69.045.719/0001-45, de São Paulo, SP",
  contactLabel: "privacidade@edugrio.com",
  contactHref: "mailto:privacidade@edugrio.com",
  answerDays: 15,
} as const;

export type Plan = { name: string; price: number; unit: string; audience: string; items: string[]; featured?: boolean };

/** Planos previstos para depois do piloto (docs/modelo-de-negocio.md). Hoje o uso é gratuito. */
export const PLANS: Plan[] = [
  {
    name: "Essencial",
    price: 89,
    unit: "por mês",
    audience: "Para quem toca o negócio sozinho.",
    items: ["Até 12 posts por mês", "Respostas de avaliações sem limite", "Telegram e WhatsApp", "Página para o Google e as IAs"],
  },
  {
    name: "Profissional",
    price: 199,
    unit: "por mês",
    audience: "Para restaurante, salão ou loja com equipe.",
    items: ["Até 30 posts por mês", "12 vídeos com o personagem da marca", "5 pessoas na equipe", "Concorrentes e assuntos em alta"],
    featured: true,
  },
  {
    name: "Rede",
    price: 149,
    unit: "por unidade, por mês",
    audience: "Para quem tem três lojas ou mais.",
    items: ["Tudo do Profissional em cada loja", "Todas as lojas no mesmo login", "Cada loja com a sua fila de posts"],
  },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: "O que é o Ravi?",
    a: "O Ravi é um programa de IA que faz o trabalho de social media do pequeno negócio. Ele lê as avaliações, escreve as respostas, cria os posts e publica no Instagram. O dono confere e dá o ok.",
  },
  {
    q: "Para quem é?",
    a: "Para o comércio de bairro: restaurante, lanchonete, salão, barbearia, pet shop, academia, loja. É para quem atende o dia todo e não tem tempo nem equipe para cuidar das redes.",
  },
  {
    q: "O Ravi publica sem eu ver?",
    a: "Não. No começo, nada sai sem o seu ok. Se quiser, você libera tarefa por tarefa. Exemplo: postar sozinho, mas pedir ok nas respostas a críticas.",
  },
  {
    q: "Preciso instalar ou aprender algo?",
    a: "Não. Você fala com o Ravi pelo Telegram ou pelo WhatsApp, como fala com um amigo. O site serve para ver a agenda, as fotos e os números. No piloto, o WhatsApp funciona com números que a gente cadastra.",
  },
  {
    q: "As fotos são inventadas pela IA?",
    a: "O Ravi usa as fotos que você manda. Ele escolhe, corrige a luz, corta e escreve a legenda. O prato que aparece no post é o seu.",
  },
  {
    q: "Quanto custa?",
    a: "Agora, na fase piloto, o uso é grátis. Depois, os planos previstos vão de R$ 89 a R$ 199 por mês.",
  },
  {
    q: "Como as respostas das avaliações são publicadas?",
    a: "O Ravi escreve a resposta no seu tom e avisa quando a nota é baixa. Um botão copia a resposta e abre o Google ou o iFood no mesmo toque. Você só cola. A publicação direta no Google está nos próximos passos.",
  },
];

/** Conversas de descoberta com donos (dezembro de 2026). Ninguém aqui usou ou aprovou o produto: não é depoimento. */
export const RESEARCH = {
  title: "O que ouvimos de 10 donos",
  intro:
    "Em dezembro de 2026, conversamos com 10 donos de negócio, pessoalmente e por mensagem. Foram 5 conversas detalhadas e 5 rápidas, sobre pedir avaliação no Google.",
  note: "São conversas para entender o problema. Essas pessoas não usaram o Ravi.",
  findings: [
    {
      who: "Dona de restaurante, 15 meses de casa",
      text: "O cliente dela chega pelo Google, e ela pede avaliação a cada um. Uma avaliação ruim, por um mal-entendido, tirou a nota de 5,0 para 4,9. Sobre o Instagram, ela disse: “eu não tenho tempo pra usar muito”.",
    },
    {
      who: "Dona de loja de cosméticos",
      text: "Ela mesma cuida do Instagram, horas por dia. Paga R$ 950 ou mais por mês: de R$ 350 a R$ 400 a uma designer e R$ 600 por 4 vídeos a uma videomaker. Os anúncios são à parte.",
    },
    {
      who: "As 5 conversas rápidas",
      text: "A maioria desses donos nem tinha página no Google.",
    },
  ],
} as const;

export const ONE_LINER =
  "O Ravi é um social media com IA para o pequeno negócio. Ele cria os posts, responde às avaliações e publica no Instagram. O dono pede por mensagem e dá o ok.";
