// Segmento do negócio. O Boca a Boca serve a qualquer comércio local (comida, varejo, serviços);
// o que é específico de comida (cardápio, chapa, delivery, "onde comer") só entra quando o nicho é de comida.
// TS puro (sem Convex): usado nos prompts, nas travas e na UI.

/** Minúsculas e sem acento: "Café" → "cafe", "Salão" → "salao". */
export function normalizeNiche(niche: string | undefined | null): string {
  return (niche ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

// Palavras que indicam comida/bebida. "bar" exige palavra inteira (não casa "barbearia");
// "cozinha" sozinha não basta (loja de cozinhas planejadas não é restaurante).
const FOOD_RE = new RegExp(
  "\\b(" +
    [
      "restaurante",
      "lanchonete",
      "lanche",
      "hamburg",
      "burger",
      "pizz",
      "padaria",
      "panifica",
      "confeitaria",
      "doceria",
      "doces?\\b",
      "bolos?\\b",
      "cafe\\b",
      "cafeteria",
      "bar\\b",
      "bares\\b",
      "boteco",
      "botequim",
      "pub\\b",
      "choperia",
      "cervejaria",
      "adega",
      "bistro",
      "cantina",
      "trattoria",
      "sushi",
      "temaki",
      "comida",
      "food",
      "gastronom",
      "culinaria",
      "marmit",
      "acai",
      "sorvete",
      "sorveteria",
      "gelateria",
      "pastel",
      "churrasc",
      "espetinho",
      "salgad",
      "tapioca",
      "crepe",
      "rotisseria",
      "buffet",
      "hot ?dog",
      "cachorro.quente",
      "poke\\b",
      "esfiha",
      "kebab",
      "taqueria",
      "hortifruti",
      "acougue",
      "peixaria",
      "quitanda",
      "refeic",
      "petiscaria",
      "cozinha (caseira|mineira|japonesa|italiana|arabe|baiana|nordestina|vegana|vegetariana|brasileira)",
    ].join("|") +
    ")",
);

/** O nicho é de comida/bebida? Decide se exemplos de cardápio, chapa e delivery entram no prompt. */
export function isFoodNiche(niche: string | undefined | null): boolean {
  const n = normalizeNiche(niche);
  if (!n) return false;
  return FOOD_RE.test(n);
}

/** Como chamar o que o negócio vende, para prompts e rótulos: "pratos" (comida) ou "produtos ou serviços". */
export function offerNoun(niche: string | undefined | null): { plural: string; singular: string; list: string } {
  return isFoodNiche(niche)
    ? { plural: "pratos", singular: "prato", list: "cardápio" }
    : { plural: "produtos ou serviços", singular: "produto ou serviço", list: "produtos e serviços em destaque" };
}

/** Sugestões de segmento no cadastro: qualquer comércio local, não só comida. */
export const NICHE_SUGGESTIONS = [
  "restaurante",
  "hamburgueria artesanal",
  "padaria",
  "café",
  "pizzaria",
  "loja de roupas",
  "salão de beleza",
  "barbearia",
  "pet shop",
  "academia",
  "ótica",
  "oficina mecânica",
  "clínica odontológica",
  "floricultura",
] as const;
