// Texto do primeiro post. Puro: o cadastro curto não pergunta o bairro, e a legenda básica (sem IA) conta com ele.

/** Sem bairro, "aqui no ." vira "aqui em <cidade>." e a hashtag vazia sai. */
export function fillPlace(caption: string, hashtags: string[], place: { neighborhood: string; city: string }): { caption: string; hashtags: string[] } {
  if (place.neighborhood.trim()) return { caption, hashtags };
  const city = place.city.split(",")[0].trim();
  return {
    caption: caption.replace(/ aqui no (?=\.)/g, city ? ` aqui em ${city}` : " aqui"),
    hashtags: hashtags.filter((h) => h.replace(/^#/, "").trim()),
  };
}

export type TextPiece = { id: string; text: string };

/** Só o que a IA mudou de verdade, em peças que existem, sem apagar nada por engano. */
export function changedPieces(before: TextPiece[], after: unknown): TextPiece[] {
  const list = Array.isArray(after) ? (after as Array<Partial<TextPiece> | null>) : [];
  return before.flatMap((b) => {
    const text = list.find((a) => a?.id === b.id)?.text;
    return typeof text === "string" && text.trim() && text.trim() !== b.text.trim() ? [{ id: b.id, text: text.trim() }] : [];
  });
}
