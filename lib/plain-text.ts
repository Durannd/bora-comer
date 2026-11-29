// Texto que vem dos agentes (LLM) às vezes traz jargão interno. Aqui ele vira português de dono.
// Lista curta e conhecida — não é um tradutor genérico.

const REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bshare of voice\b/gi, "participação nas respostas"],
  [/\bshare negativo\b/gi, "percentual de avaliações negativas"],
  [/\bshare positivo\b/gi, "percentual de avaliações positivas"],
  [/\bgrounding\b/gi, "busca do Google"],
  [/\bO dono executa\b/g, "Você executa"],
  [/\bo dono executa\b/g, "você executa"],
  [/\b([oO])s gaps\b/g, "$1s pontos a melhorar"],
  [/\bgaps\b/gi, "pontos a melhorar"],
  // Travessão no meio da frase vira vírgula; o dono lê melhor e o app inteiro já escreve assim.
  [/\s+[—–]\s+/g, ", "],
];

export function plainText(text: string | undefined | null): string {
  let out = text ?? "";
  for (const [re, to] of REPLACEMENTS) out = out.replace(re, to);
  return out;
}

/** "(princípio: Nome)" no fim do texto do plano: separa o texto dos nomes dos princípios. */
const PRINCIPLE_RE = /\s*\(princ[ií]pio:\s*([^)]+)\)\s*([.!]?)/gi;

export function splitPrinciples(detail: string | undefined | null): { text: string; principles: string[] } {
  const principles: string[] = [];
  const text = plainText(detail)
    .replace(PRINCIPLE_RE, (_m, name: string, punct: string) => {
      const clean = name.trim().replace(/_/g, " ");
      if (clean && !principles.some((p) => p.toLowerCase() === clean.toLowerCase())) principles.push(clean);
      return punct;
    })
    .replace(/\s+([.!?,])/g, "$1")
    .trim();
  return { text, principles };
}
