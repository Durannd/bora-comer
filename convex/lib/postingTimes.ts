// Melhores horários de postagem por nicho de comércio local (Instagram: feed, Reels, Stories), no fuso
// de Brasília. Lógica pura (sem Convex), testada em tests/postingTimes.test.ts. Pesquisa e fontes em
// docs/horarios-por-nicho.md.
//
// Como ler a tabela: cada nicho tem 2–3 janelas por dia da semana, uma marcada como a melhor. A regra é
// postar ~1–2 h ANTES do pico de decisão de compra do nicho (ex.: o pedido do jantar se concentra das 18h
// às 22h, pico 20h, segundo o iFood; então o post vai às 17h30). `evidencia: "nicho"` = há dado publicado do setor; `"geral"` = só há dado
// geral de Instagram no Brasil, e a janela foi derivada do comportamento de consumo do nicho.
import { normalizeNiche } from "./niche";
import { fitsOpeningHours, preOpeningSlots, type OpeningHours } from "./openingHours";

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TZ_OFFSET = -3 * HOUR; // Brasília (sem horário de verão desde 2019)

export type NicheCategory =
  | "restaurante"
  | "hamburgueria"
  | "pizzaria"
  | "padaria_cafe"
  | "bar"
  | "doceria"
  | "acai_sorveteria"
  | "mercado"
  | "salao_barbearia"
  | "estetica"
  | "academia"
  | "pet_shop"
  | "moda"
  | "otica"
  | "farmacia"
  | "oficina"
  | "papelaria"
  | "floricultura"
  | "saude"
  | "comercio_local";

export type PostFormat = "reels" | "feed" | "carrossel" | "stories";
export type Evidence = "nicho" | "geral";

export type Window = {
  /** 0 = domingo … 6 = sábado. */
  days: number[];
  /** Minutos desde 00h00 no horário de Brasília. */
  minute: number;
  reason: string;
  best?: boolean;
  format?: PostFormat;
};

export type NicheProfile = {
  /** Plural usado no motivo: "melhor horário para hamburguerias: …". */
  plural: string;
  evidence: Evidence;
  /** Chaves de SOURCES. */
  sources: string[];
  windows: Window[];
};

/** Fontes citadas na tabela (detalhes e ano em docs/horarios-por-nicho.md). */
export const SOURCES: Record<string, string> = {
  sprout_ig_2026:
    "Sprout Social, Best times to post on Instagram (2026; setores Food & Beverage, Retail, Healthcare): https://sproutsocial.com/insights/best-time-to-post-on-instagram/",
  sprout_tiktok_2026: "Sprout Social, Best times to post on TikTok (2026): https://sproutsocial.com/insights/best-times-to-post-on-tiktok/",
  hootsuite_ig_2025:
    "Hootsuite, Best time to post on Instagram (nov/2025; dining/hospitality, retail): https://blog.hootsuite.com/best-time-to-post-on-instagram/",
  later_shopify: "Later via Shopify: varejo às 12h e 19h: https://www.shopify.com/blog/time-post-instagram",
  buffer_2026: "Buffer pt-BR, Melhor horário para postar no Instagram (jan/2026): https://buffer.com/pt/resources/melhor-horario-para-postar-no-instagram",
  metricool_2026: "Metricool pt, Melhor horário para postar no Instagram (jul/2026): https://metricool.com/pt/melhor-horario-para-postar-instagram/",
  mlabs_2026:
    "mLabs/Kiso Insights (fev/2026): 27% dos brasileiros acessam o Instagram das 20h à 0h: https://www.mlabs.com.br/blog/melhores-horarios-para-postar-nas-redes-sociais/",
  opinionbox_stone: "Opinion Box via Stone: ~47% usam o Instagram das 18h à 0h: https://conteudo.stone.com.br/melhor-horario-para-postar-no-instagram/",
  ifood_2026:
    "iFood (2024 a 2026): jantar é 43,7% dos pedidos; sexta a domingo ~37% acima dos outros dias: https://centraldovarejo.com.br/habitos-de-consumo-no-delivery-mudam-no-brasil-aponta-ifood/",
  ifood_goiania:
    "iFood Goiânia: 46,6% dos pedidos das 18h às 22h, pico 20h: https://www.maisgoias.com.br/cidades/sem-louca-suja-saiba-o-horario-em-que-o-goianiense-prefere-pedir-comida-por-aplicativo/",
  ifood_pizza:
    "iFood (2026): sábado tem mais de 21% das pizzas da semana: https://www.tribunadosertao.com.br/financas/2026/07/10/937347-ifood-entrega-cerca-de-195-pizzas-por-minuto-no-primeiro-semestre-deste-ano",
  abrasel_2025:
    "Abrasel (2025): datas fortes de bares e restaurantes: https://mercadoeconsumo.com.br/23/05/2025/foodservice/dia-dos-namorados-8-em-cada-10-bares-e-restaurantes-esperam-aumento-de-faturamento/amp/",
  booking_beleza: "Estudo de agendamento online de beleza (set/2026, fonte promocional): 44 a 51% à noite ou no domingo: https://www.uai.com.br/?p=174745",
  ibraflor:
    "Ibraflor (2025 a 2026): Dia das Mães ~16% e Namorados ~10% do ano, compra de última hora: https://www.band.com.br/agro/noticias/vendas-de-flores-no-dia-das-maes-devem-aumentar-10-em-2025-orquideas-e-rosas-sao-destaques-202505021050",
};

const SEG_QUI = [1, 2, 3, 4];
const UTEIS = [1, 2, 3, 4, 5];
const SEX = [5];
const SAB = [6];
const DOM = [0];
const FDS = [0, 6];

/** Janela: dias, "HH:MM", motivo; `*` no fim do motivo marca a melhor do dia. */
function w(days: number[], hhmm: string, reason: string, format?: PostFormat): Window {
  const [h, m] = hhmm.split(":").map(Number);
  const best = reason.endsWith("*");
  return { days, minute: h * 60 + (m || 0), reason: best ? reason.slice(0, -1) : reason, ...(best ? { best } : {}), ...(format ? { format } : {}) };
}

export const NICHE_TIMES: Record<NicheCategory, NicheProfile> = {
  restaurante: {
    plural: "restaurantes",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "sprout_tiktok_2026", "hootsuite_ig_2025", "ifood_2026", "ifood_goiania"],
    windows: [
      w(UTEIS, "10:30", "decisão do almoço*", "reels"),
      w(UTEIS, "17:30", "decisão do jantar", "reels"),
      w(SEG_QUI, "20:00", "rolagem da noite (cardápio de amanhã)", "stories"),
      w(SEX, "20:00", "jantar tardio de sexta", "stories"),
      w(SAB, "10:30", "almoço de sábado"),
      w(SAB, "17:30", "jantar de sábado: pico do delivery*", "reels"),
      w(DOM, "10:30", "almoço de domingo em família*", "reels"),
      w(DOM, "17:30", "jantar de domingo", "stories"),
    ],
  },
  hamburgueria: {
    plural: "hamburguerias",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "sprout_tiktok_2026", "ifood_2026", "ifood_goiania"],
    windows: [
      w(UTEIS, "10:30", "decisão do almoço", "stories"),
      w(SEG_QUI, "17:30", "decisão do jantar*", "reels"),
      w(SEG_QUI, "20:00", "fome da noite no delivery", "stories"),
      w(SEX, "17:00", "sextou: decisão do jantar*", "reels"),
      w(SEX, "20:00", "segunda onda do delivery", "stories"),
      w(SAB, "11:00", "almoço de sábado", "stories"),
      w(SAB, "17:30", "jantar de sábado: pico do delivery*", "reels"),
      w(DOM, "12:00", "almoço de domingo", "stories"),
      w(DOM, "17:30", "jantar de domingo: ninguém quer cozinhar*", "reels"),
    ],
  },
  pizzaria: {
    plural: "pizzarias",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "ifood_2026", "ifood_pizza"],
    windows: [
      w(SEG_QUI, "17:30", "decisão do jantar*", "reels"),
      w(SEG_QUI, "19:30", "pedido da noite", "stories"),
      w(SEX, "17:00", "sextou: decisão da pizza*", "reels"),
      w(SEX, "19:30", "pedido da noite", "stories"),
      w(SAB, "12:00", "plano da noite de sábado", "feed"),
      w(SAB, "17:00", "jantar de sábado: pico do delivery*", "reels"),
      w(SAB, "19:30", "pedido da noite", "stories"),
      w(DOM, "12:00", "plano da pizza de domingo", "feed"),
      w(DOM, "17:00", "pizza de domingo à noite*", "reels"),
      w(DOM, "19:30", "pedido da noite", "stories"),
    ],
  },
  padaria_cafe: {
    plural: "padarias e cafés",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "ifood_2026"],
    windows: [
      w(UTEIS, "06:30", "café da manhã a caminho do trabalho*", "stories"),
      w(UTEIS, "15:00", "lanche da tarde", "reels"),
      w(UTEIS, "18:00", "pão da volta para casa", "stories"),
      w(FDS, "07:30", "café da manhã sem pressa*", "reels"),
      w(FDS, "15:30", "café da tarde de fim de semana", "feed"),
    ],
  },
  bar: {
    plural: "bares",
    evidence: "geral",
    sources: ["sprout_ig_2026", "abrasel_2025", "mlabs_2026"],
    windows: [
      w(SEG_QUI, "12:00", "plano do happy hour", "feed"),
      w(SEG_QUI, "17:00", "fim de expediente: happy hour*", "reels"),
      w(SEG_QUI, "20:30", "quem ainda está decidindo a noite", "stories"),
      w(SEX, "12:00", "plano do sextou", "feed"),
      w(SEX, "16:30", "sextou: fim de expediente*", "reels"),
      w(SEX, "20:30", "a noite ainda está começando", "stories"),
      w(SAB, "11:30", "boteco de sábado à tarde*", "reels"),
      w(SAB, "18:00", "plano da noite de sábado", "stories"),
      w(DOM, "11:00", "almoço, feijoada e futebol*", "reels"),
      w(DOM, "16:00", "fim de tarde de domingo", "stories"),
    ],
  },
  doceria: {
    plural: "docerias e confeitarias",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "ifood_2026"],
    windows: [
      w(SEG_QUI, "14:30", "vontade de doce da tarde*", "reels"),
      w(SEG_QUI, "19:30", "sobremesa e encomendas da semana", "stories"),
      w(SEX, "10:00", "encomenda para o fim de semana", "feed"),
      w(SEX, "14:30", "vontade de doce da tarde*", "reels"),
      w(SEX, "19:30", "sobremesa de sexta", "stories"),
      w(SAB, "10:00", "bolo e doces para a festa de hoje*", "reels"),
      w(SAB, "15:00", "café da tarde de sábado", "stories"),
      w(DOM, "10:30", "sobremesa do almoço de domingo*", "reels"),
      w(DOM, "15:00", "café da tarde de domingo", "stories"),
    ],
  },
  acai_sorveteria: {
    plural: "açaiterias e sorveterias",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "ifood_2026"],
    windows: [
      w(UTEIS, "12:30", "sobremesa depois do almoço", "stories"),
      w(UTEIS, "15:30", "calor e lanche da tarde*", "reels"),
      w(UTEIS, "19:30", "açaí da noite no delivery", "stories"),
      w(FDS, "11:00", "plano do passeio", "feed"),
      w(FDS, "14:30", "tarde de calor no fim de semana*", "reels"),
      w(FDS, "19:00", "sobremesa da noite", "stories"),
    ],
  },
  mercado: {
    plural: "mercados e hortifrutis",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "07:30", "ofertas do dia antes de sair de casa", "stories"),
      w(UTEIS, "12:00", "lista de compras no intervalo do almoço", "feed"),
      w(UTEIS, "17:00", "compra a caminho de casa*", "reels"),
      w(SAB, "08:00", "compra grande do fim de semana*", "carrossel"),
      w(SAB, "16:00", "o que falta para o churrasco", "stories"),
      w(DOM, "08:00", "compra do almoço de domingo*", "stories"),
      w(DOM, "18:00", "lista da semana", "feed"),
    ],
  },
  salao_barbearia: {
    plural: "salões e barbearias",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026", "booking_beleza"],
    windows: [
      w(SEG_QUI, "12:00", "agendar no intervalo do almoço", "stories"),
      w(SEG_QUI, "19:30", "planejar o corte da semana*", "reels"),
      w(SEX, "10:00", "vagas para o fim de semana*", "stories"),
      w(SEX, "19:00", "antes da noite de sexta", "reels"),
      w(SAB, "08:00", "vagas de hoje*", "stories"),
      w(SAB, "14:00", "resultado do dia (antes e depois)", "reels"),
      w(DOM, "11:00", "inspiração de corte e cor", "feed"),
      w(DOM, "19:30", "agendar a semana*", "reels"),
    ],
  },
  estetica: {
    plural: "clínicas de estética",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026", "booking_beleza"],
    windows: [
      w(UTEIS, "12:30", "agendar no intervalo do almoço", "stories"),
      w(UTEIS, "20:00", "rolagem da noite: cuidado consigo*", "reels"),
      w(SAB, "10:00", "tempo livre de sábado*", "reels"),
      w(SAB, "16:00", "resultado (antes e depois)", "carrossel"),
      w(DOM, "11:00", "inspiração e dúvidas frequentes", "carrossel"),
      w(DOM, "19:30", "planejar a semana*", "reels"),
    ],
  },
  academia: {
    plural: "academias e estúdios",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "06:00", "antes do treino da manhã", "stories"),
      w(UTEIS, "12:00", "intervalo do almoço", "feed"),
      w(UTEIS, "17:00", "antes do treino da noite*", "reels"),
      w(SAB, "08:00", "treino de sábado*", "reels"),
      w(SAB, "12:00", "resultado da semana", "carrossel"),
      w(DOM, "10:00", "domingo ativo", "stories"),
      w(DOM, "19:00", "foco para a semana*", "reels"),
    ],
  },
  pet_shop: {
    plural: "pet shops",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "12:00", "intervalo do almoço", "stories"),
      w(UTEIS, "19:30", "em casa com o pet*", "reels"),
      w(SAB, "08:30", "banho e tosa de sábado*", "stories"),
      w(SAB, "15:00", "passeio com o pet", "reels"),
      w(DOM, "10:00", "passeio de domingo", "reels"),
      w(DOM, "19:30", "agendar o banho da semana*", "stories"),
    ],
  },
  moda: {
    plural: "lojas de roupa",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "hootsuite_ig_2025", "later_shopify", "mlabs_2026"],
    windows: [
      w(UTEIS, "12:00", "vitrine no intervalo do almoço", "carrossel"),
      w(SEG_QUI, "20:30", "rolagem da noite: hora de escolher*", "reels"),
      w(SEX, "18:00", "look para o fim de semana*", "reels"),
      w(SEX, "20:30", "rolagem da noite", "stories"),
      w(SAB, "10:00", "passeio e compras de sábado*", "reels"),
      w(SAB, "16:00", "novidades da tarde", "stories"),
      w(DOM, "11:00", "inspiração de look", "carrossel"),
      w(DOM, "20:00", "rolagem de domingo à noite*", "reels"),
    ],
  },
  otica: {
    plural: "óticas",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "12:00", "passar na loja no intervalo do almoço*", "carrossel"),
      w(UTEIS, "18:30", "saída do trabalho", "reels"),
      w(SAB, "09:30", "manhã de sábado no centro*", "reels"),
      w(SAB, "14:00", "tarde de compras", "stories"),
      w(DOM, "11:00", "inspiração de armação", "carrossel"),
      w(DOM, "19:00", "planejar a semana*", "reels"),
    ],
  },
  farmacia: {
    plural: "farmácias",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "08:00", "começo do dia (ofertas e serviços)", "stories"),
      w(UTEIS, "12:00", "intervalo do almoço", "feed"),
      w(UTEIS, "19:00", "em casa: dicas e entrega*", "reels"),
      w(FDS, "09:00", "plantão e entrega do fim de semana*", "stories"),
      w(FDS, "18:00", "cuidados para a semana", "reels"),
    ],
  },
  oficina: {
    plural: "oficinas mecânicas",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "07:00", "deixar o carro antes do trabalho*", "stories"),
      w(UTEIS, "12:00", "intervalo do almoço: dica e orçamento", "reels"),
      w(SAB, "08:00", "revisão de sábado*", "stories"),
      w(SAB, "11:00", "dica rápida de manutenção", "reels"),
      w(DOM, "10:00", "dica de manutenção para a semana", "reels"),
      w(DOM, "18:00", "agendar a revisão da semana*", "feed"),
    ],
  },
  papelaria: {
    plural: "papelarias",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026"],
    windows: [
      w(UTEIS, "12:00", "intervalo do almoço", "carrossel"),
      w(UTEIS, "19:00", "lição de casa e lista escolar*", "reels"),
      w(SAB, "09:00", "compras de sábado*", "reels"),
      w(SAB, "15:00", "novidades e presentes", "stories"),
      w(DOM, "11:00", "ideias para a semana", "carrossel"),
      w(DOM, "18:00", "o que falta para a escola*", "stories"),
    ],
  },
  floricultura: {
    plural: "floriculturas",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026", "ibraflor"],
    windows: [
      w(SEG_QUI, "11:00", "presente de última hora no almoço*", "reels"),
      w(SEG_QUI, "19:00", "planejar a surpresa", "stories"),
      w(SEX, "10:00", "presente para o fim de semana*", "reels"),
      w(SEX, "17:00", "flores para o jantar de sexta", "stories"),
      w(SAB, "08:00", "flores para hoje*", "stories"),
      w(SAB, "15:00", "arranjo da semana", "feed"),
      w(DOM, "08:00", "visita e almoço de domingo*", "reels"),
      w(DOM, "18:00", "planejar a semana", "feed"),
    ],
  },
  saude: {
    plural: "clínicas e consultórios",
    evidence: "nicho",
    sources: ["sprout_ig_2026", "sprout_tiktok_2026"],
    windows: [
      w(UTEIS, "12:00", "agendar no intervalo do almoço*", "carrossel"),
      w(UTEIS, "19:30", "dúvida resolvida em casa", "reels"),
      w(SAB, "10:00", "tempo para cuidar da saúde*", "reels"),
      w(SAB, "15:00", "dica rápida", "stories"),
      w(DOM, "11:00", "dúvidas frequentes", "carrossel"),
      w(DOM, "19:30", "agendar a consulta da semana*", "stories"),
    ],
  },
  comercio_local: {
    plural: "o comércio local",
    evidence: "geral",
    sources: ["sprout_ig_2026", "buffer_2026", "metricool_2026", "mlabs_2026", "opinionbox_stone"],
    windows: [
      w(UTEIS, "12:00", "intervalo do almoço", "carrossel"),
      w(UTEIS, "18:00", "saída do trabalho*", "reels"),
      w(UTEIS, "20:30", "rolagem da noite", "stories"),
      w(SAB, "10:00", "manhã de compras de sábado*", "reels"),
      w(SAB, "17:00", "fim de tarde", "stories"),
      w(DOM, "11:00", "manhã de domingo", "feed"),
      w(DOM, "19:00", "rolagem de domingo à noite*", "reels"),
    ],
  },
};

// Ordem importa: o mais específico vem antes ("pizzaria" antes de "restaurante", "barbearia" antes de "bar",
// "estética automotiva" é oficina, clínica veterinária é pet shop, "café" casa só como palavra inteira).
const RULES: Array<[NicheCategory, RegExp]> = [
  ["oficina", /\b(oficina|mecanic|auto ?center|autopecas|funilaria|borracharia|lava.?(jato|rapido)|estetica automotiva|martelinho|retifica)/],
  ["pet_shop", /\b(pets?\b|pet ?shop|veterinari|banho e tosa|agropet|racao|aquario)/],
  ["otica", /\b(otica|oculos|optometr)/],
  ["farmacia", /\b(farmacia|drogaria|manipulacao)/],
  ["salao_barbearia", /\b(barbearia|barber|barbeiro|salao|cabeleireir|cabelo|manicure|unhas?\b|nail|esmalteria|trancas)/],
  // Antes de saude: "clínica de estética" é estética.
  ["estetica", /\b(estetica|depilac|sobrancelha|cilios|lash|spa\b|massag|harmonizacao|skincare|micropigment)/],
  ["saude", /\b(clinica|odonto|dentista|dentario|consultorio|fisioterap|psicolog|nutricionist|medic|laboratorio|ortodont|fono)/],
  ["academia", /\b(academia|fitness|crossfit|pilates|funcional|yoga|ioga|personal|muay|jiu|luta|danca|box\b|gym|treino|studio fit)/],
  ["floricultura", /\b(flores|floricultura|floristas?|plantas|garden|jardinagem|orquidea)/],
  ["papelaria", /\b(papelaria|livraria|material escolar|grafica|copiadora|presentes)/],
  ["moda", /\b(moda|roupas?|boutique|brecho|confeccao|calcados|sapataria|lingerie|moda praia|biquini|camisaria|vestuario|loja de (roupa|tenis)|acessorios|bijuteria)/],
  ["mercado", /\b(mercado|supermercado|minimercado|mercearia|mercadinho|hortifruti|sacolao|quitanda|emporio|acougue|peixaria|atacad)/],
  ["pizzaria", /\b(pizz)/],
  ["acai_sorveteria", /\b(acai|sorvet|gelat|gelado|picole|frozen|milk ?shake)/],
  // "Padaria e confeitaria" é padaria; "doceria e café" é doceria.
  ["padaria_cafe", /\b(padaria|panificadora|panifica)/],
  ["doceria", /\b(doceria|confeitaria|doces?\b|bolos?\b|brigadeir|brownie|cupcake|chocolat|bombon|cake)/],
  ["padaria_cafe", /\b(cafe\b|cafeteria|coffee|bistro|brunch)/],
  ["bar", /\b(bar\b|bares\b|boteco|botequim|pub\b|choperia|cervejaria|chopp|adega|drinks|petiscaria)/],
  ["hamburgueria", /\b(hamburg|burger|burguer|smash|lanchonete|lanches?\b|hot ?dog|cachorro.quente|pastel|pastelaria|espetinho)/],
  [
    "restaurante",
    /\b(restaurante|comida|delivery|marmit|self.?service|buffet|churrasc|sushi|japones|temaki|cantina|trattoria|rotisseria|culinaria|gastronom|food|cozinha (caseira|mineira|nordestina|japonesa|italiana|arabe)|tapiocaria|creperia|poke|parrilla|frango|esfiha|arabe)/,
  ],
];

/** Texto livre de `business.niche` → categoria da tabela (fallback: comercio_local). */
export function nicheCategory(niche: string | undefined | null): NicheCategory {
  const text = normalizeNiche(niche);
  if (!text) return "comercio_local";
  for (const [category, re] of RULES) if (re.test(text)) return category;
  return "comercio_local";
}

export type SuggestedSlot = {
  at: number;
  /** "hoje 18h30", "amanhã 11h", "sexta 17h30". */
  label: string;
  reason: string;
  format?: PostFormat;
  best: boolean;
  source: "nicho" | "perfil";
  evidence: Evidence | "conta";
};

export type SuggestOptions = {
  /** Quantas sugestões (padrão 3). */
  count?: number;
  /** Antecedência mínima em minutos (padrão 30). */
  minLeadMin?: number;
  /** Horários já ocupados por posts agendados. */
  occupied?: number[];
  /** Distância mínima de um post ocupado, em ms (padrão: nenhuma). */
  minGapMs?: number;
  /** Prazo (tendência): nenhuma sugestão depois dele. */
  deadline?: number;
  /** Dias à frente para procurar (padrão 7). */
  horizonDays?: number;
  /** Horário de funcionamento (Fatos da casa): nada com a casa fechada (QA L03). */
  hours?: OpeningHours | null;
};

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Dia local (Brasília) à meia-noite, em ms UTC. */
const localMidnight = (ts: number) => {
  const local = new Date(ts + TZ_OFFSET);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET;
};

export function hourLabel(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** "hoje 18h30", "amanhã 11h", "sexta 17h30" (até 6 dias), ou "dd/mm 11h". */
export function slotLabel(at: number, now: number): string {
  const days = Math.round((localMidnight(at) - localMidnight(now)) / DAY);
  const local = new Date(at + TZ_OFFSET);
  const time = hourLabel(local.getUTCHours() * 60 + local.getUTCMinutes());
  const day =
    days === 0
      ? "hoje"
      : days === 1
        ? "amanhã"
        : days < 7
          ? WEEKDAYS[local.getUTCDay()]
          : `${String(local.getUTCDate()).padStart(2, "0")}/${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
  return `${day} ${time}`;
}

type Candidate = { at: number; reason: string; format?: PostFormat; best: boolean };

function pick(candidates: Candidate[], now: number, opts: SuggestOptions, base: Pick<SuggestedSlot, "source" | "evidence">): SuggestedSlot[] {
  const lead = now + (opts.minLeadMin ?? 30) * MIN;
  const gap = opts.minGapMs ?? 0;
  const out: SuggestedSlot[] = [];
  for (const c of candidates.sort((a, b) => a.at - b.at)) {
    if (out.length >= (opts.count ?? 3)) break;
    if (c.at < lead) continue;
    if (!fitsOpeningHours(c.at, opts.hours)) continue;
    if (opts.deadline !== undefined && c.at > opts.deadline) continue;
    if (gap && (opts.occupied ?? []).some((o) => Math.abs(o - c.at) < gap)) continue;
    out.push({ ...c, label: slotLabel(c.at, now), ...base });
  }
  return out;
}

/** Próximos horários sugeridos para o nicho (fuso de Brasília), cada um com o motivo citando a fonte. */
export function suggestSlots(niche: string | undefined | null, now: number, opts: SuggestOptions = {}): SuggestedSlot[] {
  const category = nicheCategory(niche);
  const profile = NICHE_TIMES[category];
  const start = localMidnight(now);
  const candidates: Candidate[] = [];
  for (let d = 0; d <= (opts.horizonDays ?? 7); d++) {
    const midnight = start + d * DAY;
    const weekday = new Date(midnight + 12 * HOUR + TZ_OFFSET).getUTCDay();
    for (const win of profile.windows)
      if (win.days.includes(weekday))
        candidates.push({
          at: midnight + win.minute * MIN,
          reason: `melhor horário para ${profile.plural}: ${win.reason}`,
          ...(win.format ? { format: win.format } : {}),
          best: Boolean(win.best),
        });
  }
  return withPreOpening(candidates, now, opts, { source: "nicho", evidence: profile.evidence });
}

/** Sem janela que caiba no horário da casa: completa com "1 h antes de abrir" nos dias abertos. */
function withPreOpening(candidates: Candidate[], now: number, opts: SuggestOptions, base: Pick<SuggestedSlot, "source" | "evidence">): SuggestedSlot[] {
  const out = pick(candidates, now, opts, base);
  if (!opts.hours || out.length >= (opts.count ?? 3)) return out;
  const extra = preOpeningSlots(opts.hours, now, opts.horizonDays ?? 7)
    .filter((x) => !candidates.some((c) => c.at === x.at))
    .map((x) => ({ at: x.at, reason: x.reason, best: false }));
  return pick([...candidates, ...extra], now, opts, base);
}

/** Mínimo de posts analisados no Instagram para confiar nos horários da própria conta. */
export const OWN_DATA_MIN_POSTS = 12;

/** A conta tem dado próprio suficiente? (horas com amostra mínima + volume total de posts analisados). */
export function hasOwnHourData(preferredHours: number[], mediaAnalyzed: number | undefined): boolean {
  return preferredHours.length > 0 && (mediaAnalyzed ?? 0) >= OWN_DATA_MIN_POSTS;
}

/** Próximos horários a partir das horas que mais engajaram na própria página (todos os dias). */
export function suggestFromOwnHours(preferredHours: number[], now: number, opts: SuggestOptions = {}): SuggestedSlot[] {
  const start = localMidnight(now);
  const candidates: Candidate[] = [];
  for (let d = 0; d <= (opts.horizonDays ?? 7); d++)
    preferredHours.forEach((hour, i) =>
      candidates.push({ at: start + d * DAY + hour * HOUR, reason: `público mais ativo na sua página (seus posts das ${hour}h recebem mais curtidas e comentários)`, best: i === 0 }),
    );
  return withPreOpening(candidates, now, opts, { source: "perfil", evidence: "conta" });
}

export type PostingPlan = { source: "perfil" | "nicho"; category: NicheCategory; evidence: Evidence | "conta"; slots: SuggestedSlot[] };

/** Dado próprio suficiente → horários da conta; senão, a tabela do nicho. */
export function postingPlan(
  input: { niche: string | undefined | null; now: number; preferredHours?: number[]; mediaAnalyzed?: number },
  opts: SuggestOptions = {},
): PostingPlan {
  const category = nicheCategory(input.niche);
  const own = input.preferredHours ?? [];
  if (hasOwnHourData(own, input.mediaAnalyzed)) {
    const slots = suggestFromOwnHours(own, input.now, opts);
    if (slots.length) return { source: "perfil", category, evidence: "conta", slots };
  }
  return { source: "nicho", category, evidence: NICHE_TIMES[category].evidence, slots: suggestSlots(input.niche, input.now, opts) };
}

