// Trava de fatos: o post só fala de material, nota ou elogio de cliente que esteja nos dados do negócio.
// Caso real (18/12): carteira de tecido virou "couro" no título e "5/5 no Google" sem nenhuma avaliação. Puro.

/** Materiais que mudam o que o cliente está comprando. Fora da lista o que tem outro sentido comum ("batata palha", "hora de ouro"). */
const MATERIALS = [
  "couro", "camurça", "tecido", "algodão", "linho", "seda", "veludo", "cetim", "feltro", "jeans", "crochê", "tricô", "macramê",
  "madeira", "bambu", "vidro", "cerâmica", "porcelana", "resina", "acrílico", "aço inox", "banhado a ouro", "folheado a ouro", "prata 925",
];
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const has = (text: string, word: string) => new RegExp(`(^|[^a-z])${norm(word)}s?(?![a-z])`).test(norm(text));

const RATING = /\b[1-5](?:[.,]\d)?\s*(?:\/|de)\s*5\b|\b(?:5|cinco)\s+estrelas|\bnota\s+(?:\d|máxima|maxima)|\bavaliaç(?:ão|ões)\b[^.!?\n]*\bgoogle\b/i;
const PRAISE = /\b(?:dizem|diz|contam|falam|elogiam|amam|aprovam)\s+(?:os\s+|as\s+|o\s+|a\s+)?(?:(?:nossos|nossas|meus|minhas)\s+)?client(?:es|e)\b|\bclientes\s+(?:dizem|contam|falam|elogiam|amam|aprovam)\b/i;

export type FactSources = { texts: string[]; hasReviews: boolean };

/** O que o texto afirma sem prova ("couro", "nota ou elogio de cliente"). */
export function unprovenFacts(text: string, sources: FactSources): string[] {
  const known = sources.texts.join("\n");
  const out = MATERIALS.filter((m) => has(text, m) && !has(known, m));
  if (!sources.hasReviews && (RATING.test(text) || PRAISE.test(text))) out.push("nota ou elogio de cliente");
  return out;
}

/** Tira as frases sem prova e guarda o resto do texto como estava. */
export function dropUnproven(text: string, sources: FactSources): string {
  if (!unprovenFacts(text, sources).length) return text;
  return text
    .split("\n")
    .map((line) => {
      // A citação com ponto dentro das aspas é uma frase só: "Impecável!", dizem nossos clientes.
      if (PRAISE.test(line) && unprovenFacts(line, sources).length && /["“”]/.test(line)) return null;
      const kept = line.split(/(?<=[.!?…])\s+/).filter((s) => !unprovenFacts(s, sources).length);
      return kept.length || !line.trim() ? kept.join(" ") : null;
    })
    .filter((line): line is string => line !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
