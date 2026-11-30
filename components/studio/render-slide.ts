// Exportação 1080 px feita no navegador com o MESMO desenho do editor (components/studio/konva/slide-stage):
// mídia da biblioteca (object-cover), formas, fotos sobrepostas, figurinhas e textos. Aqui nada é gerado por IA;
// o fundo pode ser uma foto real melhorada ou uma arte de fundo feitas antes, com selo (convex/imageAi.ts).
// O Konva só é carregado aqui, sob demanda (import dinâmico): este módulo pode ser importado em qualquer lugar.
import type { Aspect, Slide } from "@/convex/lib/slides";

export type MediaSource = { url: string | null; kind: "image" | "video" };
/** Resolve um id de mídia da biblioteca (fundo ou foto sobreposta) para URL + tipo. */
export type ResolveMedia = (mediaId: string) => MediaSource | undefined;

/** PNG para baixar; JPEG para publicar (a Graph API do Instagram só aceita JPEG). */
export async function renderSlide(
  slide: Slide,
  aspect: Aspect,
  resolve: ResolveMedia,
  type: "image/png" | "image/jpeg" = "image/png",
): Promise<Blob> {
  const { renderSlideBlob } = await import("./konva/render-offscreen");
  return renderSlideBlob(slide, aspect, resolve, type);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
