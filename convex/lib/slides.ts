// Slides editáveis do Estúdio (carrossel/capa): foto REAL da biblioteca + camadas de texto.
// Lógica pura, compartilhada pelo editor (navegador), pela exportação em PNG e pela mutation.
import { v } from "convex/values";

export type Aspect = "1:1" | "4:5" | "9:16";
export type Align = "left" | "center" | "right";

export type TextLayer = {
  id: string;
  kind: "texto";
  text: string;
  /** Centro da caixa de texto, relativo ao slide (0–1). */
  x: number;
  y: number;
  /** Tamanho da fonte como fração da LARGURA do slide (preview e exportação 1080px batem). */
  size: number;
  weight: number;
  color: string;
  align: Align;
  /** Fundo "pílula" atrás de cada linha (legibilidade sobre a foto). */
  bgColor?: string;
  /** Largura máxima da caixa como fração da largura do slide. */
  maxWidth?: number;
};

export type Slide = {
  mediaId?: string;
  /** Cache do caminho público da mídia; o servidor sempre recalcula a partir da biblioteca. */
  publicPath?: string;
  /** Segundo do vídeo usado como quadro (mídia de vídeo). */
  frameAt?: number;
  /** Cor de fundo quando não há foto (ou enquanto carrega). */
  bg?: string;
  layers: TextLayer[];
};

export const LIMITS = { slides: 10, layers: 6, text: 220, caption: 2200, hashtags: 30 } as const;

export const ASPECTS: Record<Aspect, { w: number; h: number; label: string }> = {
  "1:1": { w: 1080, h: 1080, label: "Quadrado 1:1" },
  "4:5": { w: 1080, h: 1350, label: "Feed 4:5" },
  "9:16": { w: 1080, h: 1920, label: "Story/Reel 9:16" },
};

/** Paleta segura da marca (contraste testado sobre foto com pílula escura/clara). */
export const PALETTE = [
  { name: "Branco", value: "#ffffff" },
  { name: "Papel", value: "#fbf7f2" },
  { name: "Café", value: "#23170f" },
  { name: "Brasa", value: "#c2410c" },
  { name: "Mostarda", value: "#e9a23b" },
  { name: "Manjericão", value: "#2f7d4f" },
] as const;

/** Fundos de pílula: escuros/claros translúcidos (#rrggbbaa). */
export const PILL_COLORS = ["#23170fcc", "#fbf7f2e6", "#c2410ce6", "#2f7d4fe6"] as const;

export const WEIGHTS = [500, 700, 800] as const;
export const SIZE_RANGE = { min: 0.03, max: 0.16 } as const;
export const DEFAULT_MAX_WIDTH = 0.84;
export const LINE_HEIGHT = 1.18;
/** Respiro da pílula em "em" (horizontal, vertical). */
export const PILL_PAD = { x: 0.28, y: 0.1 } as const;

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);

// Validators Convex (usados no schema e na mutation).
export const aspectValidator = v.union(v.literal("1:1"), v.literal("4:5"), v.literal("9:16"));
export const textLayerValidator = v.object({
  id: v.string(),
  kind: v.literal("texto"),
  text: v.string(),
  x: v.number(),
  y: v.number(),
  size: v.number(),
  weight: v.number(),
  color: v.string(),
  align: v.union(v.literal("left"), v.literal("center"), v.literal("right")),
  bgColor: v.optional(v.string()),
  maxWidth: v.optional(v.number()),
  font: v.optional(v.string()),
});
export const slideValidator = v.object({
  mediaId: v.optional(v.id("media")),
  publicPath: v.optional(v.string()),
  frameAt: v.optional(v.number()),
  bg: v.optional(v.string()),
  layers: v.array(textLayerValidator),
});

let seq = 0;
/** Id curto para camadas novas criadas no editor. */
export const newLayerId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function textLayer(text: string, patch: Partial<TextLayer> = {}, id = newLayerId()): TextLayer {
  return {
    id,
    kind: "texto",
    text,
    x: 0.5,
    y: 0.5,
    size: 0.068,
    weight: 800,
    color: "#ffffff",
    align: "center",
    bgColor: "#23170fcc",
    maxWidth: DEFAULT_MAX_WIDTH,
    ...patch,
  };
}

type DerivablePost = {
  format: "reel" | "carrossel" | "foto";
  hook: string;
  takes: Array<{ mediaId: string; start: number; overlay: string; kind?: "image" | "video" }>;
};

/** Slides iniciais a partir do roteiro da Nina: carrossel = 1 slide por corte; reel = capa com o gancho. */
export function deriveSlides(post: DerivablePost): { aspect: Aspect; slides: Slide[] } {
  const frame = (t: DerivablePost["takes"][number]) => (t.kind === "video" ? { frameAt: Math.max(0, t.start) } : {});
  const hook = post.hook.trim().slice(0, LIMITS.text);
  if (post.format === "reel") {
    const first = post.takes[0];
    return {
      aspect: "9:16",
      slides: [
        {
          ...(first ? { mediaId: first.mediaId, ...frame(first) } : { bg: "#23170f" }),
          layers: hook ? [textLayer(hook, { y: 0.42, size: 0.085 }, "l0-0")] : [],
        },
      ],
    };
  }
  const takes = post.takes.slice(0, LIMITS.slides);
  if (!takes.length) return { aspect: "4:5", slides: [{ bg: "#23170f", layers: hook ? [textLayer(hook, {}, "l0-0")] : [] }] };
  return {
    aspect: "4:5",
    slides: takes.map((t, i) => {
      // O 1º slide é a capa: sem texto de corte, usa o gancho.
      const text = (t.overlay.trim() || (i === 0 ? hook : "")).slice(0, LIMITS.text);
      return {
        mediaId: t.mediaId,
        ...frame(t),
        layers: text ? [textLayer(text, i === 0 ? { y: 0.5, size: 0.08 } : { y: 0.82, size: 0.06 }, `l${i}-0`)] : [],
      };
    }),
  };
}

const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, value]) => value !== undefined)) as T;

/** Normaliza o que vem do cliente: posições dentro do slide, tamanhos e pesos em faixas válidas. */
export function normalizeSlides<S extends Slide>(slides: S[]): S[] {
  // Sem chaves com valor undefined: o Convex não aceita undefined dentro de objetos aninhados.
  return slides.map((s) => ({
    ...defined(s),
    ...(s.frameAt !== undefined && { frameAt: clamp(s.frameAt, 0, 3600) }),
    layers: s.layers.map((l) => ({
      ...defined(l),
      text: l.text.replace(/\r/g, ""),
      x: clamp(l.x, 0, 1),
      y: clamp(l.y, 0, 1),
      size: clamp(l.size, SIZE_RANGE.min, SIZE_RANGE.max),
      weight: WEIGHTS.reduce((best, w) => (Math.abs(w - l.weight) < Math.abs(best - l.weight) ? w : best), WEIGHTS[0]),
      ...(l.maxWidth !== undefined && { maxWidth: clamp(l.maxWidth, 0.2, 1) }),
    })),
  }));
}

/** Erro legível (pt-BR) ou null se os slides são válidos. */
export function validateSlides(slides: Slide[]): string | null {
  if (slides.length === 0) return "O post precisa de pelo menos 1 slide.";
  if (slides.length > LIMITS.slides) return `No máximo ${LIMITS.slides} slides por post.`;
  for (const [i, s] of slides.entries()) {
    if (s.layers.length > LIMITS.layers) return `Slide ${i + 1}: no máximo ${LIMITS.layers} textos.`;
    if (s.bg && !HEX.test(s.bg)) return `Slide ${i + 1}: cor de fundo inválida.`;
    if (!s.mediaId && !s.bg) return `Slide ${i + 1}: escolha uma foto da biblioteca ou uma cor de fundo.`;
    const ids = new Set<string>();
    for (const l of s.layers) {
      if (l.text.length > LIMITS.text) return `Slide ${i + 1}: texto com mais de ${LIMITS.text} caracteres.`;
      if (!HEX.test(l.color) || (l.bgColor && !HEX.test(l.bgColor))) return `Slide ${i + 1}: cor inválida.`;
      if (ids.has(l.id)) return `Slide ${i + 1}: camadas com id repetido.`;
      ids.add(l.id);
    }
  }
  return null;
}

/** Ímã nas guias: encosta em 0.5 (centro) quando está a menos de `threshold`. */
export function snap(value: number, guides: number[] = [0.5], threshold = 0.02): { value: number; guide: number | null } {
  for (const g of guides) if (Math.abs(value - g) <= threshold) return { value: g, guide: g };
  return { value: clamp(value, 0, 1), guide: null };
}

/** Retângulo de origem para desenhar a mídia como object-fit: cover. */
export function coverRect(srcW: number, srcH: number, dstW: number, dstH: number) {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const w = dstW / scale;
  const h = dstH / scale;
  return { sx: (srcW - w) / 2, sy: (srcH - h) / 2, sw: w, sh: h };
}

/** Quebra de linha por palavra respeitando \n; palavra maior que a caixa fica sozinha na linha. */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push("");
      continue;
    }
    let line = words[0];
    for (const word of words.slice(1)) {
      const next = `${line} ${word}`;
      if (measure(next) <= maxWidth) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Cópia do slide com ids de camada novos (evita colisão no editor). */
export function duplicateSlide(slide: Slide, makeId: () => string = newLayerId): Slide {
  return { ...slide, layers: slide.layers.map((l) => ({ ...l, id: makeId() })) };
}

// Histórico simples para desfazer/refazer.
export type History<T> = { past: T[]; present: T; future: T[] };
export const HISTORY_CAP = 60;

export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [] });

export function pushHistory<T>(h: History<T>, next: T, cap = HISTORY_CAP): History<T> {
  if (Object.is(next, h.present)) return h;
  return { past: [...h.past, h.present].slice(-cap), present: next, future: [] };
}

/** Troca o presente sem criar passo de histórico (ex.: durante o arraste ou digitação contínua). */
export const replacePresent = <T>(h: History<T>, next: T): History<T> => ({ ...h, present: next });

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** Hashtags digitadas livremente → lista limpa com "#". */
export function parseHashtags(input: string): string[] {
  const tags = input
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean)
    .map((t) => `#${t}`);
  return [...new Set(tags)].slice(0, LIMITS.hashtags);
}
