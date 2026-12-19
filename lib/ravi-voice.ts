// Para o dono simples quem fala é sempre "o Ravi": troca o nome do agente (e o artigo) no texto pronto. Puro.
const NAMES = "(?:Maya|Lia|Nina|Davi|Theo|Radar|Vera)";
const ARTICLE: Record<string, string> = {
  a: "o",
  o: "o",
  da: "do",
  do: "do",
  na: "no",
  no: "no",
  à: "ao",
  ao: "ao",
  pela: "pelo",
  pelo: "pelo",
};
const PATTERN = new RegExp(`(?<![\\p{L}])(?:(a|o|da|do|na|no|à|ao|pela|pelo) )?${NAMES}(?![\\p{L}])`, "giu");

export function asRavi(text: string): string {
  return text.replace(PATTERN, (match, article?: string) => {
    // A busca ignora maiúsculas só por causa do artigo; "radar" e "vera" minúsculos são palavras comuns.
    const name = match.slice(article ? article.length + 1 : 0);
    if (name[0] !== name[0].toUpperCase()) return match;
    if (!article) return "Ravi";
    const next = ARTICLE[article.toLowerCase()];
    return `${article[0] === article[0].toUpperCase() ? next[0].toUpperCase() + next.slice(1) : next} Ravi`;
  });
}
