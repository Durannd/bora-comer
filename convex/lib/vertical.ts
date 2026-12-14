// Verticalização do produto: vocabulário, temas, operação e prompts por tipo de comércio.
// TS puro (sem runtime Convex): usado pelo backend, pela interface e pelos testes.
import { normalizeTag } from "./text";

export type BusinessType = "alimentacao" | "produtos_fisicos" | "servicos";

export const BUSINESS_TYPES: readonly BusinessType[] = ["produtos_fisicos", "servicos", "alimentacao"];

export const BUSINESS_TYPE_LABEL: Record<BusinessType, string> = {
  alimentacao: "Alimentação",
  produtos_fisicos: "Produtos físicos",
  servicos: "Serviços",
};

export const BUSINESS_TYPE_DESCRIPTION: Record<BusinessType, string> = {
  alimentacao: "Restaurante, lanchonete, pizzaria, padaria, café ou delivery de comida",
  produtos_fisicos: "Loja, boutique, petshop, mercado, brechó ou venda de produtos",
  servicos: "Salão, barbearia, manutenção, limpeza, estética, aulas ou serviços locais",
};

export type VerticalProfile = {
  type: BusinessType;
  label: string;
  businessNoun: string;
  itemSingular: string;
  itemPlural: string;
  catalogLabel: string;
  catalogFieldLabel: string;
  catalogPlaceholder: string;
  conversionSingular: string;
  conversionPlural: string;
  conversionCta: string;
  whatsappLabel: string;
  orderReference: string;
  operationAreas: string;
  operationLabel: string;
  goalDefault: string;
  onboardingNamePlaceholder: string;
  onboardingNichePlaceholder: string;
  nicheExamples: string[];
  audiencePlaceholder: string;
  mainItemFallback: string;
  expectedImpact: string;
  operationOverlay: string;
  operationCaption: string;
  ctaVisitLabel: string;
  ctaInstruction: string;
  soundDescription: string;
  themes: string[];
  ownerOptions: string[];
  shiftOptions: string[];
  visibility: {
    nearbyPrefix: string;
    itemPrefix: string;
    attributeSuffix: string;
    intentItemLabel: string;
    attributeLabel: string;
    questionHint: string;
  };
  trendPriors: Array<{ label: string; detail: string }>;
  mediaTagExamples: string;
  forbiddenFoodNote: string;
};

const FOOD_THEMES = [
  "entrega",
  "atendimento",
  "sabor",
  "preco",
  "porcao",
  "ambiente",
  "tempo_espera",
  "cardapio",
  "embalagem",
  "cobranca",
  "horario",
  "geral",
] as const;

const PRODUCT_THEMES = [
  "entrega",
  "atendimento",
  "qualidade",
  "preco",
  "estoque",
  "troca",
  "variedade",
  "embalagem",
  "tempo_espera",
  "cobranca",
  "horario",
  "ambiente",
  "geral",
] as const;

const SERVICE_THEMES = [
  "agendamento",
  "atendimento",
  "qualidade",
  "preco",
  "prazo",
  "execucao",
  "orcamento",
  "tempo_espera",
  "cobranca",
  "horario",
  "ambiente",
  "geral",
] as const;

export const ALL_THEMES = [...new Set([...FOOD_THEMES, ...PRODUCT_THEMES, ...SERVICE_THEMES])] as string[];

export const THEME_LABEL: Record<string, string> = {
  entrega: "entrega",
  atendimento: "atendimento",
  sabor: "sabor",
  preco: "preço",
  porcao: "porção",
  ambiente: "ambiente",
  tempo_espera: "tempo de espera",
  cardapio: "cardápio",
  embalagem: "embalagem",
  cobranca: "cobrança",
  horario: "horário",
  qualidade: "qualidade",
  estoque: "estoque",
  troca: "troca/devolução",
  variedade: "variedade",
  agendamento: "agendamento",
  prazo: "prazo",
  execucao: "execução",
  orcamento: "orçamento",
  geral: "geral",
};

const PROFILES: Record<BusinessType, Omit<VerticalProfile, "type" | "label" | "themes">> = {
  alimentacao: {
    businessNoun: "restaurante",
    itemSingular: "prato",
    itemPlural: "pratos",
    catalogLabel: "cardápio",
    catalogFieldLabel: "Destaques do cardápio",
    catalogPlaceholder: "Ex.: smash duplo, batata rústica, brownie",
    conversionSingular: "pedido",
    conversionPlural: "pedidos",
    conversionCta: "Peça pelo WhatsApp",
    whatsappLabel: "WhatsApp de pedidos",
    orderReference: "número do pedido",
    operationAreas: "cozinha, entrega e atendimento",
    operationLabel: "cozinha/entrega/atendimento",
    goalDefault: "Ser mais lembrado no bairro e receber mais pedidos diretos",
    onboardingNamePlaceholder: "Ex.: Lanchonete da Rosa",
    onboardingNichePlaceholder: "Ex.: hamburgueria artesanal",
    nicheExamples: ["hamburgueria artesanal", "pizzaria", "cafeteria", "marmitas caseiras"],
    audiencePlaceholder: "Ex.: famílias do bairro e pedidos de delivery no jantar",
    mainItemFallback: "prato principal",
    expectedImpact: "Mais chance de aparecer quando o cliente pergunta a uma IA onde comer",
    operationOverlay: "Feito na hora",
    operationCaption: "Do jeito de sempre, feito na hora",
    ctaVisitLabel: "Vem pra cá",
    ctaInstruction: "priorize WhatsApp quando o objetivo for pedido direto; iFood se for conveniência; reserva/visita para salão.",
    soundDescription: "som da chapa/salão",
    ownerOptions: ["cozinha", "entrega", "atendimento", "dono"],
    shiftOptions: ["almoco", "jantar", "todos"],
    visibility: {
      nearbyPrefix: "Onde comer",
      itemPrefix: "Onde comer o melhor",
      attributeSuffix: "com delivery bom e que chega quente",
      intentItemLabel: "“Onde comer o melhor [prato]?”",
      attributeLabel: "“Com delivery bom…”",
      questionHint: "perguntas de bairro, prato e delivery",
    },
    trendPriors: [
      { label: "Umami e sabores intensos", detail: "iFood Move 2026 (WGSN): umami em alta no delivery" },
      { label: "Premium acessível", detail: "iFood Move 2026: pequenos luxos com preço justo" },
      { label: "Bastidores reais da cozinha", detail: "Formato de maior retenção em Reels de food em 2026" },
      { label: "Pratos regionais e identidade local", detail: "iFood Move 2026: regionalidade ganha espaço" },
    ],
    mediaTagExamples: "chapa, smash, queijo derretendo, salão cheio, equipe, close, mãos, fachada, luz natural, bastidor",
    forbiddenFoodNote: "Vocabulário de alimentação é apropriado aqui.",
  },
  produtos_fisicos: {
    businessNoun: "loja",
    itemSingular: "produto",
    itemPlural: "produtos",
    catalogLabel: "catálogo",
    catalogFieldLabel: "Produtos em destaque",
    catalogPlaceholder: "Ex.: vestido midi, kit skincare, ração premium",
    conversionSingular: "compra",
    conversionPlural: "compras",
    conversionCta: "Chame no WhatsApp",
    whatsappLabel: "WhatsApp de vendas",
    orderReference: "número do pedido ou da compra",
    operationAreas: "estoque, expedição e atendimento",
    operationLabel: "estoque/expedição/atendimento",
    goalDefault: "Ser mais lembrado no bairro e vender mais pelo WhatsApp",
    onboardingNamePlaceholder: "Ex.: Loja da Rosa",
    onboardingNichePlaceholder: "Ex.: loja de roupas femininas",
    nicheExamples: ["loja de roupas", "petshop", "cosméticos", "papelaria"],
    audiencePlaceholder: "Ex.: mulheres do bairro que compram presentes e reposição pelo WhatsApp",
    mainItemFallback: "produto principal",
    expectedImpact: "Mais chance de aparecer quando o cliente pergunta a uma IA onde comprar",
    operationOverlay: "Produto real, sem filtro",
    operationCaption: "Seleção real da loja, do jeito que chega para o cliente",
    ctaVisitLabel: "Visite a loja",
    ctaInstruction: "priorize WhatsApp quando o objetivo for venda direta ou reserva de produto; use visita quando a conversão for conhecer a loja; nunca use iFood.",
    soundDescription: "som ambiente da loja",
    ownerOptions: ["operacao", "logistica", "atendimento", "dono"],
    shiftOptions: ["manha", "tarde", "todos"],
    visibility: {
      nearbyPrefix: "Onde encontrar",
      itemPrefix: "Onde comprar",
      attributeSuffix: "com bom atendimento e variedade",
      intentItemLabel: "“Onde comprar [produto]?”",
      attributeLabel: "“Com bom atendimento…”",
      questionHint: "perguntas de bairro, produto e atendimento",
    },
    trendPriors: [
      { label: "Achados locais e presentes", detail: "Prior editorial para varejo local: produto útil com cara de descoberta" },
      { label: "Pequenos luxos acessíveis", detail: "Prior editorial para varejo local: itens de desejo com preço justo" },
      { label: "Bastidores reais da loja", detail: "Prior editorial para varejo local: reposição, vitrine e bastidores reais" },
      { label: "Produtos com identidade local", detail: "Prior editorial para varejo local: seleção ligada ao bairro e à cidade" },
    ],
    mediaTagExamples: "produto, textura, embalagem, vitrine, estoque, equipe, close, mãos, fachada, luz natural, bastidor",
    forbiddenFoodNote: "Não use vocabulário de restaurante (prato, cardápio, cozinha, salão, chapa, iFood).",
  },
  servicos: {
    businessNoun: "negócio de serviços",
    itemSingular: "serviço",
    itemPlural: "serviços",
    catalogLabel: "serviços oferecidos",
    catalogFieldLabel: "Serviços oferecidos",
    catalogPlaceholder: "Ex.: corte feminino, limpeza residencial, instalação elétrica",
    conversionSingular: "orçamento",
    conversionPlural: "orçamentos",
    conversionCta: "Peça um orçamento pelo WhatsApp",
    whatsappLabel: "WhatsApp para orçamentos",
    orderReference: "protocolo ou horário agendado",
    operationAreas: "agenda, execução e atendimento",
    operationLabel: "agenda/execução/atendimento",
    goalDefault: "Ser mais lembrado no bairro e receber mais pedidos de orçamento",
    onboardingNamePlaceholder: "Ex.: Studio da Rosa",
    onboardingNichePlaceholder: "Ex.: salão de beleza",
    nicheExamples: ["salão de beleza", "barbearia", "eletricista", "limpeza residencial"],
    audiencePlaceholder: "Ex.: moradores do bairro que agendam pelo WhatsApp e valorizam pontualidade",
    mainItemFallback: "serviço principal",
    expectedImpact: "Mais chance de aparecer quando o cliente pergunta a uma IA quem contratar",
    operationOverlay: "Serviço real, sem filtro",
    operationCaption: "Bastidor real do serviço, do jeito que o cliente recebe",
    ctaVisitLabel: "Visite o espaço",
    ctaInstruction: "priorize WhatsApp quando o objetivo for orçamento ou agendamento; use visita quando a conversão for conhecer o espaço; nunca use iFood.",
    soundDescription: "som ambiente do atendimento",
    ownerOptions: ["equipe", "atendimento", "dono"],
    shiftOptions: ["manha", "tarde", "todos"],
    visibility: {
      nearbyPrefix: "Onde encontrar",
      itemPrefix: "Quem faz",
      attributeSuffix: "com bom atendimento e horário flexível",
      intentItemLabel: "“Quem faz [serviço]?”",
      attributeLabel: "“Com horário flexível…”",
      questionHint: "perguntas de bairro, serviço e atendimento",
    },
    trendPriors: [
      { label: "Antes e depois real", detail: "Prior editorial para serviços: transformação visível e verificável" },
      { label: "Bastidores do serviço", detail: "Prior editorial para serviços: processo, cuidado e execução reais" },
      { label: "Profissionais locais de confiança", detail: "Prior editorial para serviços: rosto, credencial e proximidade" },
      { label: "Organização e autocuidado", detail: "Prior editorial para serviços: rotina, casa, beleza e bem-estar" },
    ],
    mediaTagExamples: "serviço, antes e depois, resultado, equipamento, sala, equipe, close, mãos, fachada, luz natural, bastidor",
    forbiddenFoodNote: "Não use vocabulário de restaurante (prato, cardápio, cozinha, salão, chapa, iFood).",
  },
};

const FOOD_RE =
  /restaurante|lanchonete|hamburgueria|hamburguer|pizzaria|padaria|cafeteria|cafe\b|bar\b|comida|marmita|sushi|churrascaria|doceria|sorveteria|pastelaria|esfiharia|cozinha|food/;
const PRODUCT_RE =
  /loja|varejo|boutique|roupa|moda|vestuario|calcad|sapataria|eletronic|petshop|pet shop|mercado|mercearia|farmacia|floricultura|papelaria|produtos?|cosmetic|moveis|móveis|seminovos|brecho|livraria|presentes|joalheria|otica|óptica|brinquedos|decoracao|autopeças|autopecas/;
const SERVICE_RE =
  /salao|salão|barbearia|cabeleireir|manicure|estetica|estética|eletricista|encanador|mecanica|mecânica|oficina|advog|contab|academia|pilates|fisioterap|nutric|personal|consultoria|servicos?|serviços?|limpeza|manutencao|manutenção|fotograf|designer|clinica|clínica|dentista|psicolog|massag|estudio|estúdio|tatuagem|aula|professor|instalacao|instalação|lava jato|lava-jato|lavanderia|costureira|atelie|banho e tosa|veterinar|dedetiz|pintor|hidraul|ar condicionado|chaveiro|reparo|conserto|imobiliaria|seguros|podolog|depilacao/;

/** Inferência só para dados antigos/ambiguidade: cadastro novo grava o tipo explicitamente. */
export function inferBusinessType(niche: string | null | undefined): BusinessType | null {
  const n = normalizeTag(niche ?? "");
  if (!n) return null;
  if (PRODUCT_RE.test(n)) return "produtos_fisicos";
  if (SERVICE_RE.test(n)) return "servicos";
  if (FOOD_RE.test(n)) return "alimentacao";
  return null;
}

export function isBusinessType(value: unknown): value is BusinessType {
  return value === "alimentacao" || value === "produtos_fisicos" || value === "servicos";
}

/**
 * Tipo efetivo do negócio. Legado sem campo: tenta inferir pelo nicho; se não reconhecer,
 * cai em alimentação porque o produto nasceu para restaurantes (a demo e os dados antigos não mudam).
 */
export function businessTypeOf(business: { businessType?: string | null; niche?: string | null }): BusinessType {
  if (isBusinessType(business.businessType)) return business.businessType;
  return inferBusinessType(business.niche) ?? "alimentacao";
}

export function verticalProfile(business: { businessType?: string | null; niche?: string | null } | BusinessType): VerticalProfile {
  const type = typeof business === "string" && isBusinessType(business) ? business : typeof business === "string" ? "alimentacao" : businessTypeOf(business);
  const base = PROFILES[type];
  return {
    type,
    label: BUSINESS_TYPE_LABEL[type],
    themes: type === "alimentacao" ? [...FOOD_THEMES] : type === "produtos_fisicos" ? [...PRODUCT_THEMES] : [...SERVICE_THEMES],
    ...base,
  };
}

/** Bloco curto injetado nos prompts dos agentes para impedir vocabulário da vertical errada. */
export function verticalPromptBlock(p: VerticalProfile): string {
  return `CONTEXTO DA VERTICAL: tipo de comércio = ${p.label}. Chame os itens vendidos de ${p.itemPlural}; os destaques cadastrados são o ${p.catalogLabel}; a conversão principal é ${p.conversionPlural}; a operação costuma envolver ${p.operationAreas}. ${p.forbiddenFoodNote}`;
}

export function verticalPromptContext(business: { businessType?: string | null; niche?: string | null }): string {
  return verticalPromptBlock(verticalProfile(business));
}

export type ThemeKeywords = Record<string, string[]>;

const COMMON_THEMES: ThemeKeywords = {
  atendimento: ["atendimento", "atendente", "garcom", "garcon", "vendedor", "recepcao", "educad", "grosso", "simpatic", "mal atendid", "ignorad", "responderam", "demorou para responder"],
  preco: ["preco", "caro", "barato", "custo", "vale a pena", "valor", "promoc", "taxa"],
  ambiente: ["ambiente", "lugar", "decor", "barulh", "aconcheg", "musica", "limp", "sujo"],
  tempo_espera: ["espera", "fila", "esperei", "minutos", "rapido", "lento", "demorou"],
  cobranca: ["cobranca", "cobrou", "cobrado", "estorno", "reembolso", "duplicada", "em dobro"],
  horario: ["horario", "aberto", "fechado", "funcionamento", "atende domingo", "atende sabado"],
};

export const FOOD_THEME_KEYWORDS: ThemeKeywords = {
  ...COMMON_THEMES,
  entrega: ["entrega", "delivery", "motoboy", "chegou", "atras", "demor", "frio", "fria", "gelad", "embalagem", "vazou"],
  sabor: ["sabor", "gostos", "delicios", "sem gosto", "tempero", "salgad", "insoss", "maravilh", "saboros"],
  porcao: ["porcao", "pouco", "pequen", "bem servid", "generos", "quantidade"],
  cardapio: ["cardapio", "opcao", "opcoes", "vegano", "vegetarian", "variedade", "faltou"],
  embalagem: ["embalagem", "vazou", "vazamento", "murcha", "amassada", "lacrada"],
};

export const PRODUCT_THEME_KEYWORDS: ThemeKeywords = {
  ...COMMON_THEMES,
  entrega: ["entrega", "envio", "correio", "transportadora", "chegou", "atras", "demor", "frete", "rastreio", "danificad"],
  qualidade: ["qualidade", "defeito", "quebrad", "estragad", "material", "acabamento", "durou", "original", "falsificad", "bem feit"],
  estoque: ["estoque", "disponivel", "esgotad", "faltou", "sem o produto", "reposicao", "tamanho", "cor", "modelo", "numero"],
  troca: ["troca", "trocar", "devolucao", "devolver", "garantia", "arrependimento"],
  variedade: ["variedade", "opcao", "opcoes", "modelos", "marcas", "tamanhos", "cores", "catalogo", "produtos"],
  embalagem: ["embalagem", "caixa", "pacote", "lacre", "protecao", "amassad", "danificad"],
};

export const SERVICE_THEME_KEYWORDS: ThemeKeywords = {
  ...COMMON_THEMES,
  agendamento: ["agenda", "agendamento", "marcar", "remarcar", "desmarc", "horario marcado", "cancelou", "confirmacao", "encaixe", "vaga"],
  qualidade: ["qualidade", "resultado", "mal feito", "bem feito", "profissional", "tecnica", "capricho", "defeito", "refazer", "resolveu", "nao resolveu"],
  prazo: ["prazo", "atrasou", "demorou", "no prazo", "prometeu", "previsao", "entrega do servico"],
  execucao: ["execucao", "instalacao", "conserto", "reparo", "procedimento", "obra", "sessao", "corte", "tratamento"],
  orcamento: ["orcamento", "proposta", "valor cobrado", "preco fechado", "orcar", "orcamentos", "contrato", "condicoes"],
};

export function themeKeywordsFor(type: BusinessType): ThemeKeywords {
  return type === "alimentacao" ? FOOD_THEME_KEYWORDS : type === "produtos_fisicos" ? PRODUCT_THEME_KEYWORDS : SERVICE_THEME_KEYWORDS;
}

/** Rótulos de fonte por vertical: iFood só aparece onde é canal de venda real. */
export function usesIfood(input: BusinessType | { businessType?: string | null; niche?: string | null }): boolean {
  return verticalProfile(input).type === "alimentacao";
}
