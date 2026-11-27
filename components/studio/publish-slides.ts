// Ao aprovar um post com slides: gera um JPEG por slide no navegador (mesma geometria do editor),
// sobe no storage do Convex e devolve os ids. A publicação no Instagram usa essas imagens.
import type { Id } from "@/convex/_generated/dataModel";
import type { Aspect, Slide } from "@/convex/lib/slides";
import { renderSlide, type MediaSource } from "./render-slide";

export async function renderAndUploadSlides(
  slides: Slide[],
  aspect: Aspect,
  sourceOf: (s: Slide) => MediaSource | undefined,
  generateUploadUrl: () => Promise<string>,
): Promise<Id<"_storage">[]> {
  const ids: Id<"_storage">[] = [];
  for (const slide of slides) {
    const blob = await renderSlide(slide, aspect, sourceOf(slide), "image/jpeg");
    const url = await generateUploadUrl();
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob });
    if (!res.ok) throw new Error(`Falha ao enviar a imagem do slide (HTTP ${res.status}).`);
    const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
    ids.push(storageId);
  }
  return ids;
}
