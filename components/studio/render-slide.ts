// Exportação PNG 1080px feita no navegador com <canvas>: desenha a foto REAL (object-cover) e os textos
// com a mesma geometria do preview (tamanhos relativos à largura). Nenhum pixel gerado por IA.
import { ASPECTS, coverRect, DEFAULT_MAX_WIDTH, LINE_HEIGHT, PILL_PAD, wrapLines, type Aspect, type Slide } from "@/convex/lib/slides";

export type MediaSource = { url: string | null; kind: "image" | "video" };

/** Família da fonte de texto do app (next/font gera nomes com hash; lemos o valor computado). */
export function textFontFamily(): string {
  return getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
}

type Drawable = { source: CanvasImageSource; width: number; height: number; cleanup?: () => void };

// Busca como blob: evita "canvas tainted" mesmo quando o storage não manda cabeçalho CORS para <img>.
async function loadDrawable(media: MediaSource, frameAt = 0.5): Promise<Drawable> {
  if (!media.url) throw new Error("Mídia sem URL.");
  const res = await fetch(media.url, { mode: "cors" });
  if (!res.ok) throw new Error(`Não consegui baixar a mídia (HTTP ${res.status}).`);
  const blob = await res.blob();
  if (media.kind === "image") {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close() };
  }
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => {
      video.currentTime = Math.min(frameAt, Math.max(0, (video.duration || 1) - 0.05));
    };
    video.onseeked = () => resolve();
    video.onerror = () => reject(new Error("Não consegui ler o quadro do vídeo."));
  });
  return { source: video, width: video.videoWidth, height: video.videoHeight, cleanup: () => URL.revokeObjectURL(url) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

/** PNG para baixar; JPEG para publicar (a Graph API do Instagram só aceita JPEG). */
export async function renderSlide(
  slide: Slide,
  aspect: Aspect,
  media: MediaSource | undefined,
  type: "image/png" | "image/jpeg" = "image/png",
): Promise<Blob> {
  const { w: W, h: H } = ASPECTS[aspect];
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Navegador sem suporte a canvas.");
  ctx.fillStyle = slide.bg ?? "#23170f";
  ctx.fillRect(0, 0, W, H);

  if (slide.mediaId && media?.url) {
    const d = await loadDrawable(media, slide.frameAt);
    try {
      const r = coverRect(d.width, d.height, W, H);
      ctx.drawImage(d.source, r.sx, r.sy, r.sw, r.sh, 0, 0, W, H);
    } finally {
      d.cleanup?.();
    }
  }

  const family = textFontFamily();
  await document.fonts.ready;
  for (const layer of slide.layers) {
    if (!layer.text.trim()) continue;
    const size = layer.size * W;
    const font = `${layer.weight} ${size}px ${family}`;
    await document.fonts.load(font, layer.text).catch(() => undefined);
    ctx.font = font;
    ctx.textBaseline = "middle";
    const boxW = (layer.maxWidth ?? DEFAULT_MAX_WIDTH) * W;
    const padX = layer.bgColor ? PILL_PAD.x * size : 0;
    const lines = wrapLines(layer.text, boxW - padX * 2, (s) => ctx.measureText(s).width);
    const lineH = size * LINE_HEIGHT;
    const top = layer.y * H - (lines.length * lineH) / 2;
    const left = layer.x * W - boxW / 2;
    lines.forEach((line, i) => {
      const tw = ctx.measureText(line).width;
      const cy = top + lineH * (i + 0.5);
      const tx = layer.align === "left" ? left + padX : layer.align === "right" ? left + boxW - padX - tw : layer.x * W - tw / 2;
      if (layer.bgColor && line) {
        ctx.fillStyle = layer.bgColor;
        roundRect(ctx, tx - padX, cy - lineH / 2 - PILL_PAD.y * size * 0.5, tw + padX * 2, lineH + PILL_PAD.y * size, size * 0.22);
      }
      ctx.fillStyle = layer.color;
      if (!layer.bgColor) {
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = size * 0.25;
      }
      ctx.fillText(line, tx, cy);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
    });
  }

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Falha ao gerar a imagem do slide."))), type, type === "image/jpeg" ? 0.92 : undefined),
  );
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
