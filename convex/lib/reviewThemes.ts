// QA-L · N15: temas das avaliações por nicho. Comida mantém os temas de sempre (sabor, porção, embalagem…);
// salão/clínica falam de resultado, agendamento, higiene e profissional; loja fala de produto, variedade e
// troca; oficina/assistência de resultado e prazo. Nicho desconhecido: temas genéricos de qualquer comércio.
// TS puro: Lia (prompt e classificador sem modelo), rótulos da UI e testes.
import { isFoodNiche, normalizeNiche } from "./niche";

export type ThemeFamily = "comida" | "beleza" | "tecnico" | "varejo" | "geral";

const FAMILY_RE: Array<[Exclude<ThemeFamily, "comida" | "geral">, RegExp]> = [
  [
    "beleza",
    /sal[a-z]*o de beleza|\bsalao\b|cabelei|barbear|estetic|manicure|\bunhas?\b|nail|\bspa\b|depila|sobrancelha|cilios|maqui|beleza|tatu|piercing|massag|clinica|odonto|dentist|fisio|psicolog|nutricion|consultorio|veterin/,
  ],
  ["tecnico", /oficina|mecanic|assistencia|conserto|reparo|eletric|encanad|lava.?jato|lavanderia|costureir|chaveiro|grafica|funilaria|borracharia/],
  [
    "varejo",
    /\bloja\b|roupa|moda|boutique|otica|calcad|sapat|floricult|papelar|presente|brinqued|livrar|pet ?shop|perfum|cosmetic|joia|bijou|acessori|moveis|decora|farmac|armarinho|utilidades/,
  ],
];

/** Família de temas do nicho (comida vem do mesmo detector de lib/niche). */
export function themeFamily(niche: string | undefined | null): ThemeFamily {
  if (niche === undefined || niche === null) return "comida"; // quem ainda não passa o nicho: comportamento antigo
  if (isFoodNiche(niche)) return "comida";
  const n = normalizeNiche(niche);
  return FAMILY_RE.find(([, re]) => re.test(n))?.[0] ?? "geral";
}

// Palavras-chave (minúsculas, sem acento) de cada tema, para o classificador sem modelo e a trava da Lia.
export const THEME_KEYWORDS: Record<string, string[]> = {
  entrega: ["entrega", "delivery", "motoboy", "chegou", "atras", "demor", "frio", "fria", "gelad", "embalagem", "vazou"],
  atendimento: ["atendimento", "atendente", "vendedor", "garcom", "garcon", "recepcion", "educad", "grosso", "simpatic", "mal atendid", "ignorad"],
  sabor: ["sabor", "gostos", "delicios", "sem gosto", "tempero", "salgad", "insoss", "maravilh", "saboros"],
  preco: ["preco", "caro", "barato", "custo", "vale a pena", "valor", "promoc", "taxa"],
  porcao: ["porcao", "pouco", "pequen", "bem servid", "generos", "quantidade"],
  ambiente: ["ambiente", "lugar", "decor", "barulh", "aconcheg", "musica", "limp", "sujo"],
  tempo_espera: ["espera", "fila", "esperei", "minutos", "rapido", "lento", "demorou"],
  cardapio: ["cardapio", "opcao", "opcoes", "vegano", "vegetarian", "variedade", "faltou"],
  // Serviços (salão, clínica, oficina).
  resultado: ["resultado", "corte", "cabelo", "escova", "unha", "sobrancelha", "barba", "tintura", "luzes", "progressiva", "conserto", "mal feito", "bem feito", "caprich", "ficou otimo", "ficou lindo", "ficou horrivel", "ficou torto"],
  agendamento: ["agend", "horario marcado", "marquei", "marcado", "remarc", "desmarc", "cancelaram", "encaixe"],
  higiene: ["higien", "limp", "sujo", "suja", "esteriliz", "toalha", "alicate", "descartave"],
  profissional: ["profissional", "cabelei", "manicure", "barbeiro", "esteticista", "tecnico", "mecanico", "dentista", "doutor", "doutora"],
  // Loja.
  produto: ["produto", "qualidade", "tecido", "costura", "rasgou", "defeito", "material", "tamanho", "caimento", "veio errado", "quebrou", "desbotou"],
  variedade: ["variedade", "opcao", "opcoes", "modelos", "estoque", "tamanhos", "faltou", "nao tinha"],
  troca: ["troca", "trocar", "devolu", "devolv", "reembols", "garantia"],
  // Oficina e genérico.
  prazo: ["prazo", "demor", "atras", "ficou pronto", "semanas", "nao entregaram"],
  qualidade: ["qualidade", "defeito", "bem feito", "mal feito", "caprich", "durou", "quebrou"],
};

const COMMON = ["atendimento", "preco", "ambiente", "tempo_espera", "cobranca", "horario"];

/** Temas que a Lia pode usar, na ordem do prompt (sempre termina em "geral"). */
export const THEMES_BY_FAMILY: Record<ThemeFamily, string[]> = {
  // Comida: exatamente a lista antiga (a demo e os testes de reputação dependem dela).
  comida: ["entrega", "atendimento", "sabor", "preco", "porcao", "ambiente", "tempo_espera", "cardapio", "embalagem", "cobranca", "horario", "geral"],
  beleza: ["resultado", "agendamento", "higiene", "profissional", ...COMMON, "geral"],
  tecnico: ["resultado", "prazo", "agendamento", "profissional", ...COMMON, "geral"],
  varejo: ["produto", "variedade", "troca", "entrega", ...COMMON, "geral"],
  geral: ["qualidade", "prazo", "entrega", ...COMMON, "geral"],
};

export function themesForNiche(niche: string | undefined | null): string[] {
  return THEMES_BY_FAMILY[themeFamily(niche)];
}

/** Palavras-chave só dos temas do nicho (o classificador sem modelo não acha "sabor" num salão). */
export function themeKeywordsFor(niche: string | undefined | null): Record<string, string[]> {
  return Object.fromEntries(themesForNiche(niche).flatMap((t) => (THEME_KEYWORDS[t] ? [[t, THEME_KEYWORDS[t]]] : [])));
}

/** Rótulos de todos os temas (avaliações antigas de outro nicho continuam com nome). */
export const THEME_LABELS: Record<string, string> = {
  entrega: "Entrega",
  atendimento: "Atendimento",
  sabor: "Sabor",
  preco: "Preço",
  porcao: "Porção",
  ambiente: "Ambiente",
  tempo_espera: "Espera",
  cardapio: "Cardápio/variedade",
  embalagem: "Embalagem",
  cobranca: "Cobrança",
  horario: "Horário",
  resultado: "Resultado",
  agendamento: "Agendamento",
  higiene: "Higiene",
  profissional: "Profissional",
  produto: "Produto/qualidade",
  variedade: "Variedade",
  troca: "Troca/devolução",
  prazo: "Prazo",
  qualidade: "Qualidade",
  geral: "Geral",
};

/** Rótulo em minúsculas, para o meio da frase ("reclamações de agendamento"). */
export const themeLabelLower = (t: string) => {
  const l = THEME_LABELS[t];
  if (!l) return t.replace(/_/g, " ");
  return t === "tempo_espera" ? "tempo de espera" : l.toLowerCase();
};

/** Dica do prompt da Lia: o que cada tema do nicho quer dizer (fora de comida). */
export function themePromptHint(niche: string | undefined | null): string {
  const family = themeFamily(niche);
  if (family === "comida") return "";
  const hints: Partial<Record<string, string>> = {
    resultado: family === "tecnico" ? "o serviço ficou bom ou mal feito" : "como ficou o corte, a unha, o tratamento",
    agendamento: "marcar, remarcar, atraso do horário marcado",
    higiene: "limpeza e cuidado com material",
    profissional: "a pessoa que atendeu e a habilidade dela",
    produto: "qualidade, tamanho, defeito do produto",
    variedade: "opções, modelos e estoque",
    troca: "troca, devolução e garantia",
    prazo: "tempo para ficar pronto ou chegar",
    qualidade: "qualidade do que foi vendido ou feito",
    entrega: "frete e prazo do pedido",
  };
  const list = themesForNiche(niche)
    .filter((t) => hints[t])
    .map((t) => `"${t}" = ${hints[t]}`)
    .join("; ");
  return ` O negócio não é de comida: use só os temas da lista (${list}); o que não couber vai em "geral".`;
}
