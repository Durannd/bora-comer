// Classificador de fallback (sem LLM): garante que a demo funciona mesmo sem chave.
import { normalizeTag } from "./text";

export const THEMES: Record<string, string[]> = {
  entrega: ["entrega", "delivery", "motoboy", "chegou", "atras", "demor", "frio", "fria", "gelad", "embalagem", "vazou"],
  atendimento: ["atendimento", "atendente", "garcom", "garcon", "educad", "grosso", "simpatic", "mal atendid", "ignorad"],
  sabor: ["sabor", "gostos", "delicios", "sem gosto", "tempero", "salgad", "insoss", "maravilh", "saboros"],
  preco: ["preco", "caro", "barato", "custo", "vale a pena", "valor", "promoc", "taxa"],
  porcao: ["porcao", "pouco", "pequen", "bem servid", "generos", "quantidade"],
  ambiente: ["ambiente", "lugar", "decor", "barulh", "aconcheg", "musica", "limp", "sujo"],
  tempo_espera: ["espera", "fila", "esperei", "minutos", "rapido", "lento", "demorou"],
  cardapio: ["cardapio", "opcao", "opcoes", "vegano", "vegetarian", "variedade", "faltou"],
};

const POSITIVE = [
  "otimo",
  "excelente",
  "maravilh",
  "delicios",
  "amei",
  "adorei",
  "perfeit",
  "recomendo",
  "top",
  "melhor",
  "incrivel",
  "bom",
  "boa",
  "saboros",
  "rapido",
  "voltarei",
  "bem servid",
];
const NEGATIVE = [
  "ruim",
  "pessim",
  "horrivel",
  "frio",
  "fria",
  "demor",
  "atras",
  "caro",
  "nunca mais",
  "decepc",
  "grosso",
  "sujo",
  "errad",
  "faltou",
  "insoss",
  "vazou",
  "pior",
  "sem gosto",
  "lento",
];

export function classifyHeuristic(text: string, rating?: number): { sentiment: "positivo" | "neutro" | "negativo"; themes: string[] } {
  const t = normalizeTag(text);
  const themes = Object.entries(THEMES)
    .filter(([, keys]) => keys.some((k) => t.includes(k)))
    .map(([theme]) => theme);
  let score = 0;
  for (const p of POSITIVE) if (t.includes(p)) score += 1;
  for (const n of NEGATIVE) if (t.includes(n)) score -= 1.2;
  if (typeof rating === "number") score += (rating - 3) * 1.5;
  const sentiment = score > 0.5 ? "positivo" : score < -0.5 ? "negativo" : "neutro";
  return { sentiment, themes: themes.length ? themes : ["geral"] };
}
