// Geometria pura do editor (sem Konva): caixa de cada camada em pixels do slide e a conversão do que o
// Transformer fez (escala/giro/posição) de volta para o modelo em frações. Testada em tests/slide-geometry.test.ts.
// (Import relativo: o vitest não resolve o alias "@/".)
import {
  BOX_RANGE,
  coverRect,
  DEFAULT_MAX_WIDTH,
  normalizeRotation,
  SIZE_RANGE,
  STICKER_RANGE,
  type Layer,
  type LayerPatch,
} from "../../../convex/lib/slides";

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number) => Math.round(n * 10000) / 10000;

/** A caixa da figurinha é um quadrado um pouco maior que o emoji (respiro para as alças). */
export const STICKER_BOX = 1.2;

/** Largura/altura da caixa da camada em pixels do slide. `textHeight` vem da medição do texto. */
export function layerBox(layer: Layer, W: number, H: number, textHeight = 0): { w: number; h: number } {
  switch (layer.kind) {
    case "texto":
      return { w: (layer.maxWidth ?? DEFAULT_MAX_WIDTH) * W, h: textHeight };
    case "forma":
    case "imagem":
      return { w: layer.w * W, h: layer.h * H };
    case "figurinha":
      return { w: layer.size * W * STICKER_BOX, h: layer.size * W * STICKER_BOX };
  }
}

export type NodeState = { x: number; y: number; scaleX: number; scaleY: number; rotation: number };

/** Alças laterais só mudam a largura; as de canto mudam o tamanho todo. */
export const isSideAnchor = (anchor: string | null | undefined) =>
  anchor === "middle-left" || anchor === "middle-right" || anchor === "top-center" || anchor === "bottom-center";

/**
 * Estado do nó depois de arrastar/transformar (centro em px, escala, giro) → patch do modelo.
 * A escala é "dobrada" para dentro dos tamanhos; o nó volta a escala 1.
 */
export function transformToPatch(layer: Layer, node: NodeState, W: number, H: number, anchor?: string | null): LayerPatch {
  const base: LayerPatch = { x: round(clamp(node.x / W, 0, 1)), y: round(clamp(node.y / H, 0, 1)) };
  const rotation = normalizeRotation(node.rotation);
  if (rotation !== 0 || layer.rotation !== undefined) base.rotation = rotation;
  const sx = Math.abs(node.scaleX);
  const sy = Math.abs(node.scaleY);
  switch (layer.kind) {
    case "texto": {
      const maxWidth = round(clamp((layer.maxWidth ?? DEFAULT_MAX_WIDTH) * sx, 0.2, 1));
      if (isSideAnchor(anchor) || Math.abs(sx - 1) < 1e-6) return Math.abs(sx - 1) < 1e-6 ? base : { ...base, maxWidth };
      // Texto da direção de arte cresce com a caixa dele.
      if (layer.estilo) return { ...base, maxWidth, size: round(clamp(layer.size * sx, 0.02, 0.5)), estilo: { ...layer.estilo, h: round(clamp(layer.estilo.h * sy, 0.02, 1)) } };
      return { ...base, maxWidth, size: round(clamp(layer.size * sx, SIZE_RANGE.min, SIZE_RANGE.max)) };
    }
    case "forma":
    case "imagem":
      if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return base;
      return { ...base, w: round(clamp(layer.w * sx, BOX_RANGE.min, BOX_RANGE.max)), h: round(clamp(layer.h * sy, BOX_RANGE.min, BOX_RANGE.max)) };
    case "figurinha":
      if (Math.abs(sx - 1) < 1e-6) return base;
      return { ...base, size: round(clamp(layer.size * Math.max(sx, sy), STICKER_RANGE.min, STICKER_RANGE.max)) };
  }
}

/** Ângulos em que o giro "gruda" (a cada 45°). */
export const ROTATION_SNAPS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Recorte (px da mídia) no formato do Konva.Image para preencher w×h como object-fit: cover. */
export function coverCrop(srcW: number, srcH: number, w: number, h: number) {
  const r = coverRect(srcW, srcH, w, h);
  return { x: r.sx, y: r.sy, width: r.sw, height: r.sh };
}
