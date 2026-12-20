// Slides editáveis do Estúdio (carrossel/capa): foto REAL da biblioteca + camadas (texto, forma,
// segunda foto, figurinha). A ordem do array é a ordem de desenho: a última camada fica por cima.
// Lógica pura, compartilhada pelo editor (navegador), pela exportação em PNG e pela mutation.
import { corta } from "./text";
import { v } from "convex/values";
import { shapeRoleValidator, slideLookValidator, textRoleValidator, type ShapeRole, type SlideLook, type TextRole } from "./lookTypes";
import { enquadramentoValidator, estiloValidator, parValidator, type Enquadramento, type Estilo, type Foco, type ParId } from "./direcao";
import { MAX_REALCES, realcesValidos, realceValidator, type Realce } from "./realce";
import { fitLines } from "./reelStyle";
import { slideThemeValidator, type SlideTheme } from "./contracts/brand";

export type Aspect = "1:1" | "4:5" | "9:16";
export type Align = "left" | "center" | "right";

/** Tipografia da direção de arte (lib/arte): a letra cresce até encher a caixa, sem passar dela. */
export type TextoEstilo = {
  familia: string;
  peso: number;
  italico?: boolean;
  /** Espaço entre letras, em em. */
  tracking?: number;
  /** Altura da linha, em relação ao tamanho. */
  linha?: number;
  alta?: boolean;
  /** Cada linha cresce até a largura da caixa. */
  cartaz?: boolean;
  ancora?: "topo" | "meio" | "base";
  /** Altura da caixa, fração da ALTURA do slide. */
  h: number;
  /** Quebra sem palavra órfã e margem óptica. Post antigo não tem, e sai como sempre saiu. */
  fina?: boolean;
};

/** Sombra de forma, foto ou letra. Distâncias em fração da LARGURA do slide; sem `blur`, sombra dura (chapada). */
export type Sombra = { x: number; y: number; blur?: number; cor: string; op?: number };
/** `w` em fração da LARGURA do slide. `dentro`: filete por dentro, a essa distância da beirada. */
export type Borda = { cor: string; w: number; dentro?: number };
export const PADROES = ["bolinhas", "listras", "grade", "xadrez", "pauta"] as const;
export type Padrao = { tipo: (typeof PADROES)[number]; cor: string; op?: number; /** Tamanho da repetição, fração da largura. */ passo?: number };
export const TEXTURAS = ["papel", "grao"] as const;
export type Textura = (typeof TEXTURAS)[number];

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
  /** Giro em graus (0–360), em torno do centro. */
  rotation?: number;
  /** Fonte da marca: "sans" (Inter, padrão) ou "display" (Fraunces). */
  font?: "sans" | "display";
  /** Travada: não arrasta, não redimensiona e não apaga pelo teclado. */
  locked?: boolean;
  /** Papel do texto derivado da Nina (título, número…): o estilo visual reposiciona por papel. */
  role?: TextRole;
  estilo?: TextoEstilo;
  /** Palavras com cor, marca-texto, traço... (lib/realce). */
  realces?: Realce[];
  /** O dono escolheu (ou tirou) o destaque: ninguém mexe nele depois. */
  realcesDoDono?: boolean;
  sombra?: Sombra;
  /** Texto em volta de um círculo do tamanho da caixa, repetido até fechar a volta. */
  anel?: boolean;
};

export const FORMAS = ["retangulo", "circulo", "selo", "faixa", "rasgado", "fita", "arco", "raios", "onda", "flor", "bilhete", "traco", "seta", "volta", "brilho"] as const;
export type ShapeKind = (typeof FORMAS)[number];

/** Forma sólida. `w` é fração da LARGURA do slide e `h` fração da ALTURA. */
export type ShapeLayer = {
  id: string;
  kind: "forma";
  shape: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  fill: string;
  opacity?: number;
  /** Cantos arredondados como fração do lado menor (0–0.5). Só no retângulo. */
  radius?: number;
  locked?: boolean;
  role?: ShapeRole;
  /** Degradê: cheio nessa ponta e transparente na outra. */
  grad?: "cima" | "baixo";
  /** Segunda cor: degradê de cor, no ângulo (graus, 0 = de cima para baixo). `radial`: luz que nasce no centro. */
  fill2?: string;
  angulo?: number;
  radial?: boolean;
  borda?: Borda;
  sombra?: Sombra;
  padrao?: Padrao;
  textura?: Textura;
  /** Sorteio do rasgo e do traço à mão: a mesma semente dá sempre o mesmo desenho. */
  semente?: number;
};

export const FORMAS_FOTO = ["circulo", "arco", "rasgado", "flor"] as const;
export type FormaFoto = (typeof FORMAS_FOTO)[number];

/** Segunda foto da biblioteca por cima do fundo (ex.: outro prato), recortada como object-fit: cover. */
export type ImageLayer = {
  id: string;
  kind: "imagem";
  mediaId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  radius?: number;
  locked?: boolean;
  /** Recorte em torno do assunto (lib/direcao). Sem ele, o centro da foto. */
  foco?: Foco;
  modo?: Enquadramento;
  /** Recorte em forma. Sem ele, retângulo. */
  forma?: FormaFoto;
  borda?: Borda;
  sombra?: Sombra;
  semente?: number;
  /** A foto inteira, sem recorte: a caixa encolhe até a proporção dela. */
  contida?: boolean;
  /** É a foto do slide: segue `slide.mediaId` (trocar a foto do slide troca esta junto). */
  principal?: boolean;
};

/** Figurinha (emoji). `size` é fração da largura do slide. */
export type StickerLayer = {
  id: string;
  kind: "figurinha";
  emoji: string;
  x: number;
  y: number;
  size: number;
  rotation?: number;
  locked?: boolean;
};

export type Layer = TextLayer | ShapeLayer | ImageLayer | StickerLayer;
export type LayerKind = Layer["kind"];
type Fields<L> = Omit<L, "id" | "kind">;
/** Patch genérico do editor: qualquer campo de qualquer tipo de camada (undefined remove a chave). */
export type LayerPatch = Partial<Fields<TextLayer> & Fields<ShapeLayer> & Fields<ImageLayer> & Fields<StickerLayer>>;

/** Ajuste que o dono pediu em palavras: "fundo mais claro", "mais escuro", "mais colorido". */
export const TONS = ["claro", "escuro", "vivo"] as const;
export type Tom = (typeof TONS)[number];

export type Slide = {
  mediaId?: string;
  /** Cache do caminho público da mídia; o servidor sempre recalcula a partir da biblioteca. */
  publicPath?: string;
  /** Segundo do vídeo usado como quadro (mídia de vídeo). */
  frameAt?: number;
  /** Cor de fundo quando não há foto (ou enquanto carrega). */
  bg?: string;
  /** Estilo visual (fundo, moldura da foto, tipografia). Sem ele: o Clássico (foto inteira + pílulas). */
  look?: SlideLook;
  /** Identidade da Casa aplicada (cores, fontes e logo). Sem ele: as fontes e cores padrão do app. */
  theme?: SlideTheme;
  /** Direção de arte: a foto do slide é desenhada pelas camadas, não no fundo. */
  arte?: { estilo: Estilo; par: ParId; semente: number; cor?: string; tom?: Tom; escala?: number };
  layers: Layer[];
};

export const LIMITS = { slides: 10, layers: 28, text: 220, caption: 2200, hashtags: 30 } as const;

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

export const SHAPES: ReadonlyArray<{ value: ShapeKind; label: string }> = [
  { value: "retangulo", label: "Retângulo" },
  { value: "circulo", label: "Círculo" },
  { value: "selo", label: "Selo" },
  { value: "faixa", label: "Faixa" },
  { value: "rasgado", label: "Papel rasgado" },
  { value: "fita", label: "Fita" },
  { value: "arco", label: "Arco" },
  { value: "flor", label: "Flor" },
  { value: "raios", label: "Raios" },
  { value: "onda", label: "Onda" },
  { value: "bilhete", label: "Bilhete" },
  { value: "traco", label: "Traço à mão" },
  { value: "seta", label: "Seta à mão" },
  { value: "volta", label: "Volta à mão" },
  { value: "brilho", label: "Brilho" },
];
/** Cores de forma: paleta da marca + preto/branco. */
export const SHAPE_COLORS = ["#c2410c", "#e9a23b", "#2f7d4f", "#23170f", "#fbf7f2", "#ffffff", "#000000"] as const;
export const STICKERS = [
  "🍔", "🍟", "🌭", "🍕", "🌮", "🥤", "🧀", "🥓",
  "🔥", "⭐", "🌶️", "😋", "🤤", "🎉", "🥳", "👇",
  "👉", "💥", "🛵", "📍", "❤️", "✨", "💯", "🆕",
] as const;
/** Faixas por tipo (frações do slide). Formas/fotos podem passar da borda (ex.: faixa girada). */
export const BOX_RANGE = { min: 0.03, max: 1.6 } as const;
export const STICKER_RANGE = { min: 0.04, max: 0.6 } as const;
export const RADIUS_RANGE = { min: 0, max: 0.5 } as const;

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const clamp = (n: number, min: number, max: number) => (Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min);

// Validators Convex (usados no schema e na mutation).
export const aspectValidator = v.union(v.literal("1:1"), v.literal("4:5"), v.literal("9:16"));
const lit = <T extends string>(xs: readonly T[]) => v.union(...xs.map((x) => v.literal(x))) as ReturnType<typeof v.union<[ReturnType<typeof v.literal<T>>]>>;
const sombraValidator = v.object({ x: v.number(), y: v.number(), blur: v.optional(v.number()), cor: v.string(), op: v.optional(v.number()) });
const bordaValidator = v.object({ cor: v.string(), w: v.number(), dentro: v.optional(v.number()) });
export const tomValidator = lit(TONS);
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
  rotation: v.optional(v.number()),
  font: v.optional(v.union(v.literal("sans"), v.literal("display"))),
  locked: v.optional(v.boolean()),
  role: v.optional(textRoleValidator),
  estilo: v.optional(
    v.object({
      familia: v.string(),
      peso: v.number(),
      italico: v.optional(v.boolean()),
      tracking: v.optional(v.number()),
      linha: v.optional(v.number()),
      alta: v.optional(v.boolean()),
      cartaz: v.optional(v.boolean()),
      ancora: v.optional(v.union(v.literal("topo"), v.literal("meio"), v.literal("base"))),
      h: v.number(),
      fina: v.optional(v.boolean()),
    }),
  ),
  realces: v.optional(v.array(realceValidator)),
  realcesDoDono: v.optional(v.boolean()),
  sombra: v.optional(sombraValidator),
  anel: v.optional(v.boolean()),
});
export const shapeLayerValidator = v.object({
  id: v.string(),
  kind: v.literal("forma"),
  shape: lit(FORMAS),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  rotation: v.optional(v.number()),
  fill: v.string(),
  opacity: v.optional(v.number()),
  radius: v.optional(v.number()),
  locked: v.optional(v.boolean()),
  role: v.optional(shapeRoleValidator),
  grad: v.optional(v.union(v.literal("cima"), v.literal("baixo"))),
  fill2: v.optional(v.string()),
  angulo: v.optional(v.number()),
  radial: v.optional(v.boolean()),
  borda: v.optional(bordaValidator),
  sombra: v.optional(sombraValidator),
  padrao: v.optional(v.object({ tipo: lit(PADROES), cor: v.string(), op: v.optional(v.number()), passo: v.optional(v.number()) })),
  textura: v.optional(lit(TEXTURAS)),
  semente: v.optional(v.number()),
});
export const imageLayerValidator = v.object({
  id: v.string(),
  kind: v.literal("imagem"),
  mediaId: v.id("media"),
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  rotation: v.optional(v.number()),
  radius: v.optional(v.number()),
  locked: v.optional(v.boolean()),
  foco: v.optional(v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() })),
  modo: v.optional(enquadramentoValidator),
  forma: v.optional(lit(FORMAS_FOTO)),
  borda: v.optional(bordaValidator),
  sombra: v.optional(sombraValidator),
  semente: v.optional(v.number()),
  contida: v.optional(v.boolean()),
  principal: v.optional(v.boolean()),
});
export const stickerLayerValidator = v.object({
  id: v.string(),
  kind: v.literal("figurinha"),
  emoji: v.string(),
  x: v.number(),
  y: v.number(),
  size: v.number(),
  rotation: v.optional(v.number()),
  locked: v.optional(v.boolean()),
});
export const layerValidator = v.union(textLayerValidator, shapeLayerValidator, imageLayerValidator, stickerLayerValidator);
export const slideValidator = v.object({
  mediaId: v.optional(v.id("media")),
  publicPath: v.optional(v.string()),
  frameAt: v.optional(v.number()),
  bg: v.optional(v.string()),
  look: v.optional(slideLookValidator),
  theme: v.optional(slideThemeValidator),
  arte: v.optional(v.object({ estilo: estiloValidator, par: parValidator, semente: v.number(), cor: v.optional(v.string()), tom: v.optional(tomValidator), escala: v.optional(v.number()) })),
  layers: v.array(layerValidator),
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

export function shapeLayer(shape: ShapeKind, patch: Partial<Fields<ShapeLayer>> = {}, id = newLayerId()): ShapeLayer {
  const box = shape === "faixa" ? { w: 0.8, h: 0.1 } : shape === "retangulo" ? { w: 0.5, h: 0.16 } : { w: 0.32, h: 0.32 };
  return { id, kind: "forma", shape, x: 0.5, y: 0.5, ...box, fill: "#c2410c", ...(shape === "retangulo" && { radius: 0.15 }), ...patch };
}

export function imageLayer(mediaId: string, patch: Partial<Fields<ImageLayer>> = {}, id = newLayerId()): ImageLayer {
  return { id, kind: "imagem", mediaId, x: 0.68, y: 0.68, w: 0.42, h: 0.42, radius: 0.08, ...patch };
}

export function stickerLayer(emoji: string, patch: Partial<Fields<StickerLayer>> = {}, id = newLayerId()): StickerLayer {
  return { id, kind: "figurinha", emoji, x: 0.75, y: 0.25, size: 0.16, ...patch };
}

export const isText = (l: Layer): l is TextLayer => l.kind === "texto";

/** Textos visíveis do slide (trava anti-promessa e afins). */
export const slideTexts = (s: Pick<Slide, "layers">): string[] => s.layers.filter(isText).map((l) => l.text);

/** Mídias usadas por um slide: fundo + fotos sobrepostas, sem repetição. */
export function slideMediaIds(s: Pick<Slide, "mediaId" | "layers">): string[] {
  const ids = s.mediaId ? [s.mediaId] : [];
  for (const l of s.layers) if (l.kind === "imagem") ids.push(l.mediaId);
  return [...new Set(ids)];
}

/** Giro em [0, 360), com 2 casas. */
export function normalizeRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const r = Math.round((((deg % 360) + 360) % 360) * 100) / 100;
  return r >= 360 ? 0 : r;
}

/** Cópia da camada só com os campos do seu tipo, em faixas válidas e sem chaves undefined. */
export function normalizeLayer<L extends Layer>(layer: L): L {
  const l = layer as Layer;
  const common = {
    id: l.id,
    x: clamp(l.x, 0, 1),
    y: clamp(l.y, 0, 1),
    ...(l.rotation !== undefined && { rotation: normalizeRotation(l.rotation) }),
    ...(l.locked && { locked: true }),
  };
  // Fio da direção de arte tem milímetros: o mínimo de 3% é para a forma que o dono precisa conseguir pegar.
  const menor = "role" in l && l.role === "arte" ? 0.001 : BOX_RANGE.min;
  const box = (b: { w: number; h: number }) => ({ w: clamp(b.w, menor, BOX_RANGE.max), h: clamp(b.h, menor, BOX_RANGE.max) });
  const sombra = (s: Sombra | undefined) => (s ? { sombra: { x: clamp(s.x, -0.1, 0.1), y: clamp(s.y, -0.1, 0.1), cor: s.cor, ...(s.blur !== undefined && { blur: clamp(s.blur, 0, 0.2) }), ...(s.op !== undefined && { op: clamp(s.op, 0, 1) }) } } : {});
  const borda = (b: Borda | undefined) => (b ? { borda: { cor: b.cor, w: clamp(b.w, 0, 0.1), ...(b.dentro !== undefined && { dentro: clamp(b.dentro, 0, 0.1) }) } } : {});
  const semente = (n: number | undefined) => (n !== undefined && Number.isFinite(n) ? { semente: Math.abs(Math.trunc(n)) } : {});
  const radius = (r: number | undefined) => (r !== undefined ? { radius: clamp(r, RADIUS_RANGE.min, RADIUS_RANGE.max) } : {});
  let out: Layer;
  switch (l.kind) {
    case "texto":
      out = {
        ...common,
        kind: "texto",
        text: l.text.replace(/\r/g, ""),
        // Na direção de arte o tamanho é só o teto: a letra se ajusta à caixa.
        size: l.estilo ? clamp(l.size, 0.02, 0.5) : clamp(l.size, SIZE_RANGE.min, SIZE_RANGE.max),
        weight: WEIGHTS.reduce((best, w) => (Math.abs(w - l.weight) < Math.abs(best - l.weight) ? w : best), WEIGHTS[0]),
        color: l.color,
        align: l.align,
        ...(l.bgColor !== undefined && { bgColor: l.bgColor }),
        ...(l.maxWidth !== undefined && { maxWidth: clamp(l.maxWidth, 0.2, 1) }),
        ...(l.font === "display" && { font: "display" as const }),
        ...(l.role && { role: l.role }),
        ...(l.estilo && { estilo: { ...l.estilo, h: clamp(l.estilo.h, 0.02, 1) } }),
        // Só o destaque que aponta para palavra que ainda está na frase.
        ...(l.realces && { realces: realcesValidos(l.text, l.realces).map((x) => defined({ ...x })) }),
        ...(l.realcesDoDono && { realcesDoDono: true }),
        ...sombra(l.sombra),
        ...(l.anel && { anel: true }),
      };
      break;
    case "forma":
      out = {
        ...common,
        kind: "forma",
        shape: l.shape,
        ...box(l),
        fill: l.fill,
        ...(l.opacity !== undefined && { opacity: clamp(l.opacity, 0.05, 1) }),
        ...radius(l.radius),
        ...(l.role && { role: l.role }),
        ...(l.grad && { grad: l.grad }),
        ...(l.fill2 && { fill2: l.fill2 }),
        ...(l.angulo !== undefined && { angulo: normalizeRotation(l.angulo) }),
        ...(l.radial && { radial: true }),
        ...borda(l.borda),
        ...sombra(l.sombra),
        ...(l.padrao && { padrao: defined({ ...l.padrao, ...(l.padrao.passo !== undefined && { passo: clamp(l.padrao.passo, 0.005, 0.5) }) }) }),
        ...(l.textura && { textura: l.textura }),
        ...semente(l.semente),
      };
      break;
    case "imagem":
      out = { ...common, kind: "imagem", mediaId: l.mediaId, ...box(l), ...radius(l.radius), ...(l.foco && { foco: l.foco }), ...(l.modo && { modo: l.modo }), ...(l.forma && { forma: l.forma }), ...borda(l.borda), ...sombra(l.sombra), ...semente(l.semente), ...(l.contida && { contida: true }), ...(l.principal && { principal: true }) };
      break;
    case "figurinha":
      out = { ...common, kind: "figurinha", emoji: l.emoji.trim(), size: clamp(l.size, STICKER_RANGE.min, STICKER_RANGE.max) };
      break;
    default:
      // Tipo desconhecido: devolve como veio e deixa o validateSlides recusar.
      return layer;
  }
  return out as L;
}

type DerivablePost = {
  format: "reel" | "carrossel" | "foto";
  hook: string;
  takes: Array<{ mediaId: string; start: number; overlay: string; kind?: "image" | "video" }>;
  /** Chamada do post: vira o último slide do carrossel. */
  cta?: { text: string };
};

/** Fundo escuro translúcido das pílulas de texto (padrão dos slides derivados). */
const INK_PILL = "#23170fd9";
const BRAND_PILL = "#c2410cf2";
/**
 * Quebra balanceada (sem palavra órfã na última linha) estimando quantos caracteres cabem por linha
 * pela fonte e pela largura da caixa. O Konva respeita o "\n"; o dono pode editar depois.
 */
export function balanced(text: string, size: number, maxWidth = DEFAULT_MAX_WIDTH, display = false): string {
  if (text.includes("\n")) return text;
  const perLine = Math.max(6, Math.floor(maxWidth / (size * (display ? 0.56 : 0.58))) - 1);
  return fitLines(text, perLine)
    .map((l) => l.join(" "))
    .join("\n");
}

/** Texto sem pílula (sobre fundo já escurecido): sem a chave bgColor, nem como undefined. */
const noPill = (layer: TextLayer): TextLayer => {
  const { bgColor: _bg, ...rest } = layer;
  void _bg;
  return rest;
};

/**
 * Slides iniciais a partir do roteiro da Nina (o dono edita depois no Estúdio).
 * - carrossel: capa com título forte (Fraunces) + "arrasta" ; 1 slide por corte com o texto embaixo e a
 *   numeração no canto; último slide com a chamada (CTA) sobre a 1ª foto escurecida. Até 10 slides.
 * - foto: só a capa (sem numeração/CTA: 2+ imagens virariam carrossel).
 * - reel: capa 9:16 com o gancho.
 * Ids de camada determinísticos (`l<slide>-<n>`): derivar de novo dá o mesmo resultado.
 */
export function deriveSlides(post: DerivablePost): { aspect: Aspect; slides: Slide[] } {
  const frame = (t: DerivablePost["takes"][number]) => (t.kind === "video" ? { frameAt: Math.max(0, t.start) } : {});
  const hook = corta(post.hook.trim(), LIMITS.text);
  const title = (text: string, id: string, patch: Partial<TextLayer> = {}) => {
    const size = patch.size ?? (text.length > 48 ? 0.078 : text.length > 26 ? 0.092 : 0.11);
    return textLayer(balanced(text, size, DEFAULT_MAX_WIDTH, true), { font: "display", weight: 800, bgColor: INK_PILL, align: "left", x: 0.5, y: 0.7, role: "titulo", ...patch, size }, id);
  };
  if (post.format === "reel") {
    const first = post.takes[0];
    return {
      aspect: "9:16",
      slides: [
        {
          ...(first ? { mediaId: first.mediaId, ...frame(first) } : { bg: "#23170f" }),
          layers: hook ? [title(hook, "l0-0", { align: "center", y: 0.42, size: hook.length > 40 ? 0.085 : 0.1 })] : [],
        },
      ],
    };
  }
  const cta = post.format === "carrossel" ? corta(post.cta?.text.trim() ?? "", LIMITS.text) : "";
  const takes = post.takes.slice(0, cta ? LIMITS.slides - 1 : LIMITS.slides);
  if (!takes.length) return { aspect: "4:5", slides: [{ bg: "#23170f", layers: hook ? [title(hook, "l0-0", { align: "center", y: 0.5 })] : [] }] };
  const many = post.format === "carrossel" && takes.length > 1;
  const total = takes.length + (cta && many ? 1 : 0);
  const slides: Slide[] = takes.map((t, i) => {
    if (i === 0) {
      // Capa: o gancho é o título (o texto do corte só entra se não houver gancho).
      const text = corta(hook || t.overlay.trim(), LIMITS.text);
      const layers: Layer[] = text ? [title(text, "l0-0")] : [];
      if (many) layers.push(textLayer("Arrasta pro lado →", { size: 0.036, weight: 700, bgColor: BRAND_PILL, align: "right", x: 0.69, y: 0.92, maxWidth: 0.5, role: "arrasta" }, "l0-1"));
      return { mediaId: t.mediaId, ...frame(t), layers };
    }
    const text = corta(t.overlay.trim(), LIMITS.text);
    const layers: Layer[] = text ? [textLayer(balanced(text, 0.064), { size: 0.064, weight: 800, bgColor: INK_PILL, align: "left", x: 0.5, y: 0.84, role: "corpo" }, `l${i}-0`)] : [];
    if (many) layers.push(textLayer(`${i + 1}/${total}`, { size: 0.032, weight: 700, bgColor: INK_PILL, x: 0.885, y: 0.055, maxWidth: 0.2, role: "numero" }, `l${i}-1`));
    return { mediaId: t.mediaId, ...frame(t), layers };
  });
  if (cta && many) {
    const first = takes[0];
    const i = slides.length;
    slides.push({
      mediaId: first.mediaId,
      ...frame(first),
      layers: [
        // Foto da capa escurecida por inteiro (sem bordas de faixa) + chamada grande no centro.
        shapeLayer("retangulo", { x: 0.5, y: 0.5, w: 1.02, h: 1.02, fill: "#23170f", opacity: 0.74, radius: 0, role: "veu" }, `l${i}-0`),
        noPill(textLayer(balanced(cta, cta.length > 30 ? 0.085 : 0.105, 0.86, true), { font: "display", size: cta.length > 30 ? 0.085 : 0.105, weight: 800, y: 0.46, maxWidth: 0.86, role: "cta" }, `l${i}-1`)),
        shapeLayer("retangulo", { x: 0.5, y: 0.6, w: 0.16, h: 0.008, fill: "#e9a23b", radius: 0.5, role: "fio" }, `l${i}-2`),
        noPill(textLayer("Salva este post pra não esquecer", { size: 0.036, weight: 700, color: "#fbf7f2", y: 0.67, maxWidth: 0.8, role: "apoio" }, `l${i}-3`)),
        textLayer(`${total}/${total}`, { size: 0.032, weight: 700, bgColor: INK_PILL, x: 0.885, y: 0.055, maxWidth: 0.2, role: "numero" }, `l${i}-4`),
      ],
    });
  }
  return { aspect: "4:5", slides };
}

const defined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, value]) => value !== undefined)) as T;

/** Normaliza o que vem do cliente: posições dentro do slide, tamanhos e pesos em faixas válidas. */
export function normalizeSlides<S extends Slide>(slides: S[]): S[] {
  // Sem chaves com valor undefined: o Convex não aceita undefined dentro de objetos aninhados.
  return slides.map((s) => ({
    ...defined(s),
    ...(s.frameAt !== undefined && { frameAt: clamp(s.frameAt, 0, 3600) }),
    layers: s.layers.map((l) => normalizeLayer(l)),
  }));
}

/** Cores dos acabamentos (sombra, borda, estampa, segunda cor). */
const coresDe = (l: TextLayer | ShapeLayer | ImageLayer): string[] =>
  [l.sombra?.cor, "borda" in l ? l.borda?.cor : undefined, "fill2" in l ? l.fill2 : undefined, "padrao" in l ? l.padrao?.cor : undefined].filter((c): c is string => c !== undefined);

/** Erro legível (pt-BR) ou null se os slides são válidos. */
export function validateSlides(slides: Slide[]): string | null {
  if (slides.length === 0) return "O post precisa de pelo menos 1 slide.";
  if (slides.length > LIMITS.slides) return `No máximo ${LIMITS.slides} slides por post.`;
  for (const [i, s] of slides.entries()) {
    if (s.layers.length > LIMITS.layers) return `Slide ${i + 1}: no máximo ${LIMITS.layers} elementos (textos, formas, fotos e figurinhas).`;
    if (s.bg && !HEX.test(s.bg)) return `Slide ${i + 1}: cor de fundo inválida.`;
    if (!s.mediaId && !s.bg) return `Slide ${i + 1}: escolha uma foto da biblioteca ou uma cor de fundo.`;
    if (s.theme) {
      const c = s.theme.colors;
      if (![c.primary, c.secondary, c.accent, c.background, c.text].every((x) => x === undefined || HEX.test(x))) return `Slide ${i + 1}: cor do tema inválida.`;
      if (s.theme.logoUrl && !/^https:\/\//.test(s.theme.logoUrl)) return `Slide ${i + 1}: endereço da logo inválido.`;
    }
    const ids = new Set<string>();
    for (const l of s.layers as Layer[]) {
      if (l.kind === "texto") {
        if (l.text.length > LIMITS.text) return `Slide ${i + 1}: texto com mais de ${LIMITS.text} caracteres.`;
        if ((l.realces?.length ?? 0) > MAX_REALCES) return `Slide ${i + 1}: no máximo ${MAX_REALCES} destaques por texto.`;
        if (!HEX.test(l.color) || (l.bgColor && !HEX.test(l.bgColor)) || !coresDe(l).every((c) => HEX.test(c))) return `Slide ${i + 1}: cor inválida.`;
      } else if (l.kind === "forma") {
        if (!SHAPES.some((sh) => sh.value === l.shape)) return `Slide ${i + 1}: forma desconhecida.`;
        if (!HEX.test(l.fill) || !coresDe(l).every((c) => HEX.test(c))) return `Slide ${i + 1}: cor inválida.`;
      } else if (l.kind === "imagem") {
        if (!coresDe(l).every((c) => HEX.test(c))) return `Slide ${i + 1}: cor inválida.`;
        if (!l.mediaId) return `Slide ${i + 1}: foto sobreposta sem mídia da biblioteca.`;
      } else if (l.kind === "figurinha") {
        // Só as figurinhas da grade: texto livre aqui escaparia da trava anti-promessa (que lê só os textos).
        if (!(STICKERS as readonly string[]).includes(l.emoji)) return `Slide ${i + 1}: figurinha inválida.`;
      } else {
        return `Slide ${i + 1}: tipo de camada desconhecido.`;
      }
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

/** Renumera os "2/5" dos slides depois de mover, remover ou arrastar no editor (QA N-17). */
export function renumberSlides(slides: Slide[]): Slide[] {
  const total = slides.length;
  return slides.map((s, i) => {
    // O número grande da arte ("02") continua no formato dele.
    const certo = (l: TextLayer) => (/^\d{2}$/.test(l.text) ? String(i + 1).padStart(2, "0") : `${i + 1}/${total}`);
    if (!s.layers.some((l) => isText(l) && l.role === "numero" && l.text !== certo(l))) return s;
    return { ...s, layers: s.layers.map((l) => (isText(l) && l.role === "numero" ? ({ ...l, text: certo(l) } as Layer) : l)) };
  });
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
