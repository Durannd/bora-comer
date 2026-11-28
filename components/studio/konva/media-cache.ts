// Mídia REAL da biblioteca pronta para desenhar no canvas (editor, miniaturas e exportação).
// Baixa como blob + URL.createObjectURL: o canvas nunca fica "tainted", mesmo se o storage não mandar
// CORS para <img>. Vídeo vira um quadro desenhado num <canvas> (o mesmo frameAt do slide).
// (Import relativo: o vitest não resolve o alias "@/".)
import { slideMediaIds, type Slide } from "../../../convex/lib/slides";
import type { MediaSource } from "../render-slide";

/** Ids de mídia do slide (fundo + fotos sobrepostas) que ainda não têm URL: exportar agora sairia sem elas. */
export const missingMedia = (slide: Slide, resolve: (mediaId: string) => MediaSource | undefined): string[] =>
  slideMediaIds(slide).filter((id) => !resolve(id)?.url);

export type Drawable = HTMLImageElement | HTMLCanvasElement;

const CAP = 40;
const cache = new Map<string, Promise<Drawable>>();

export const mediaKey = (source: MediaSource, frameAt?: number) =>
  `${source.kind}:${source.url}${source.kind === "video" ? `@${frameAt ?? 0.5}` : ""}`;

async function fetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`Não consegui baixar a mídia (HTTP ${res.status}).`);
  return res.blob();
}

async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("Não consegui ler a foto.");
  }
  // Depois de decodificada a imagem continua desenhável; o blob URL pode ir embora.
  URL.revokeObjectURL(url);
  return img;
}

async function loadVideoFrame(blob: Blob, frameAt: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => {
        video.currentTime = Math.min(frameAt, Math.max(0, (video.duration || 1) - 0.05));
      };
      video.onseeked = () => resolve();
      video.onerror = () => reject(new Error("Não consegui ler o quadro do vídeo."));
      video.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    return canvas;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Promessa (em cache) da mídia pronta para desenhar. Falhas saem do cache para tentar de novo depois. */
export function loadMedia(source: MediaSource, frameAt?: number): Promise<Drawable> {
  if (!source.url) return Promise.reject(new Error("Mídia sem URL."));
  const key = mediaKey(source, frameAt);
  const hit = cache.get(key);
  if (hit) {
    // LRU simples: reinsere no fim.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const url = source.url;
  const promise = fetchBlob(url).then(
    (blob): Promise<Drawable> => (source.kind === "image" ? loadImage(blob) : loadVideoFrame(blob, frameAt ?? 0.5)),
  );
  promise.catch(() => cache.delete(key));
  cache.set(key, promise);
  while (cache.size > CAP) cache.delete(cache.keys().next().value!);
  return promise;
}

export const drawableSize = (d: Drawable) =>
  d instanceof HTMLImageElement ? { w: d.naturalWidth, h: d.naturalHeight } : { w: d.width, h: d.height };
