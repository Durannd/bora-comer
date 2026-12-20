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

type PostTexts = {
  title: string;
  caption: string;
  hook: string;
  takes: ReadonlyArray<{ overlay: string }>;
  slides?: ReadonlyArray<{ layers: ReadonlyArray<object> }>;
};

/** Todos os textos do post que o dono pode corrigir: título, legenda e o que está escrito em cima da foto. */
export function textPiecesOf(post: PostTexts): TextPiece[] {
  const onPhoto: TextPiece[] = post.slides?.length
    ? post.slides.flatMap((s, i) => s.layers.flatMap((l, j) => ("text" in l && typeof l.text === "string" ? [{ id: `slide${i}_${j}`, text: l.text }] : [])))
    : [{ id: "gancho", text: post.hook }, ...post.takes.map((t, i) => ({ id: `corte${i}`, text: t.overlay }))];
  return [{ id: "titulo", text: post.title }, { id: "legenda", text: post.caption }, ...onPhoto.filter((p) => p.text.trim())];
}

/** Só o que a IA mudou de verdade, em peças que existem, sem apagar nada por engano. */
export function changedPieces(before: TextPiece[], after: unknown): TextPiece[] {
  const list = Array.isArray(after) ? (after as Array<Partial<TextPiece> | null>) : [];
  return before.flatMap((b) => {
    const text = list.find((a) => a?.id === b.id)?.text;
    return typeof text === "string" && text.trim() && text.trim() !== b.text.trim() ? [{ id: b.id, text: text.trim() }] : [];
  });
}

/** Quantas fotos e vídeos cabem num post (o Instagram aceita 10 por carrossel). */
export const MAX_ESCOLHIDAS = 10;

/** Formato que sai do que a pessoa escolheu: tem vídeo, vira Reel; várias fotos, carrossel; uma, foto. */
export const formatoDe = (kinds: ReadonlyArray<"image" | "video">): "reel" | "carrossel" | "foto" =>
  kinds.includes("video") ? "reel" : kinds.length > 1 ? "carrossel" : "foto";
