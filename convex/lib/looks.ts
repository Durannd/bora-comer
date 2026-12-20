// Estilos visuais ("looks") dos posts: o que faz o carrossel e o Reel parecerem peça de designer, não
// template. Lógica PURA compartilhada pelo editor (Konva), pela exportação, pelo render no servidor e pelo
// Reel (Remotion): cada estilo vira uma lista de "marcas" (retângulos, caminhos, texturas, a foto com
// moldura) que dois desenhistas finos traduzem — Konva no carrossel e HTML/SVG no Reel.
//
// Regras: o texto sempre fica sobre uma área SÓLIDA (papel, bloco de cor, comanda, lousa) com contraste
// AA calculado; tudo que o estilo escreve sozinho é vocabulário fixo (nome do negócio, "Nº 01") ou o
// próprio título (já passou pela trava anti-promessa); aleatoriedade sempre semeada pelo número do slide
// (preview, exportação e servidor batem).
import { corta } from "./text";
import { contrast, DEFAULT_BRAND, fitLines, hexToRgb, keywordIndex } from "./reelStyle";
import { LOOK_IDS, type LookId, type LookPart, type SlideLook, type TextRole } from "./lookTypes";
import { comporArte, corViva, type EntradaArte } from "./arte";
import { sementeDe, type Foco } from "./direcao";
import { balanced, deriveSlides, LIMITS, shapeLayer, type Layer, type ShapeLayer, type Slide, type TextLayer, type Tom } from "./slides";

export { LOOK_IDS, type LookId, type LookPart, type SlideLook };

export const INK = "#23170f";
export const PAPER = "#fbf7f2";

export type LookMeta = { label: string; hint: string; when: string };

/**
 * Catálogo (seletor "Estilo" do Estúdio, ferramenta da Nina e o motivo registrado).
 * Pesquisa (nov/2026): o "anti-template" de 2025–26 é imperfeição tátil — grão/papel, colagem com fita e
 * polaroide, marcas à mão como acento (seta, sublinhado), color blocking com a paleta, adesivos e selos.
 * Canva Design Trends 2026 "Imperfect by Design" (colagem/DIY +90%, texturas táteis +30%):
 *   https://www.creativebloq.com/design/canvas-2026-trend-predictions-have-filled-me-with-hope
 * Texture/tactile 2026: https://www.creativebloq.com/design/graphic-design/texture-warmth-and-tactile-rebellion-the-big-graphic-design-trends-for-2026
 * Colagem e rabisco como acento: https://www.manypixels.co/blog/graphic-design/trends
 * Scrapbook (polaroide, washi tape, grão): https://pixlr.com/blog/handmade-scrapbooked-and-dopamine-bright-the-design-trend-bringing-back-the-human-touch/
 * Color blocking, papel rasgado, selos/adesivos: https://www.shopify.com/blog/graphic-design-trends
 *   e https://www.adobe.com/express/learn/blog/summer-creative-design-trends
 * Comanda e Quadro-negro vêm de templates de cardápio/recibo (sem relatório de tendência por trás):
 *   https://picsart.com/flow/templates/7709947f4d5379fefb13345a76b3c44e45f5cdc78bfdb91430c7c7da6701f55e
 */
export const LOOKS: Record<LookId, LookMeta> = {
  classico: { label: "Clássico", hint: "Foto inteira com texto em pílula", when: "quando a foto sozinha já vende" },
  editorial: { label: "Editorial", hint: "Grid de revista, serifada grande e fio fino", when: "conteúdo educativo, lista e passo a passo" },
  recorte: { label: "Recorte", hint: "Foto em adesivo com contorno branco sobre a cor da marca", when: "produto herói e lançamento" },
  risografia: { label: "Risografia", hint: "Papel com grão, foto em duas cores e impressão deslocada", when: "tendência e posts com cara de pôster" },
  colagem: { label: "Colagem", hint: "Polaroide, fita adesiva e papel rasgado", when: "bastidores, equipe e história da casa" },
  rabisco: { label: "Rabisco", hint: "Anotações à mão: círculo, seta e sublinhado", when: "chamar atenção para um detalhe do prato" },
  bloco: { label: "Bloco de cor", hint: "Blocos de cor da marca e palavra gigante atrás da foto", when: "alcance e anúncio de novidade" },
  comanda: { label: "Comanda", hint: "Comanda de papel com borda serrilhada e código de barras", when: "oferta, combo, preço e pedido" },
  quadro: { label: "Quadro-negro", hint: "Lousa de giz com moldura de madeira", when: "cardápio do dia e prato da casa" },
  autoral: { label: "Sob medida", hint: "Cada slide desenhado para a foto, com as cores dela", when: "quase tudo: é a escolha padrão" },
};

const HEX6 = /^#[0-9a-f]{6}$/i;
type RGB = [number, number, number];
const rgbOf = (hex: string): RGB => hexToRgb(hex) ?? [0, 0, 0];
const hex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => hex(rgbOf(a).map((c, i) => c + (rgbOf(b)[i] - c) * t));
export const contrastOf = (a: string, b: string) => contrast(rgbOf(a), rgbOf(b));
/** Entre as opções, a cor com mais contraste sobre `bg`. */
const bestOn = (bg: string, options = [PAPER, INK]) => options.reduce((best, c) => (contrastOf(c, bg) > contrastOf(best, bg) ? c : best), options[0]);

export type LookPalette = {
  accent: string;
  onAccent: string;
  /** Marca escurecida (fundo da comanda, tinta escura da risografia). */
  deep: string;
  /** Fundo geral do slide. */
  bg: string;
  /** Cor da área onde o texto principal fica e a cor do texto (contraste AA garantido pelos testes). */
  surface: string;
  text: string;
  /** Detalhe colorido sobre a superfície: a marca quando dá AA, senão a cor do texto. */
  pop: string;
};

export function lookPalette(id: LookId, accentIn?: string): LookPalette {
  const accent = accentIn && HEX6.test(accentIn) ? accentIn.toLowerCase() : DEFAULT_BRAND;
  const onAccent = bestOn(accent);
  const deep = mix(accent, "#000000", 0.55);
  const base = { accent, onAccent, deep };
  const on = (surface: string, bg = surface): LookPalette => {
    const text = bestOn(surface);
    return { ...base, bg, surface, text, pop: contrastOf(accent, surface) >= 4.5 ? accent : text };
  };
  switch (id) {
    case "editorial":
      return on("#f4eee4");
    case "recorte":
      return on(accent);
    case "risografia":
      return on("#f2eadb");
    case "colagem":
      return on("#fffdf7", "#d9c4a0");
    case "rabisco":
      return on(PAPER);
    case "bloco":
      // Título no bloco escuro de baixo; o de cima é a marca.
      return { ...on(INK, accent) };
    case "comanda":
      return on("#fdfaf3", mix(accent, "#000000", 0.62));
    case "quadro":
      return { ...on("#1f2925"), text: "#f4f1e6", pop: "#f2c96b" };
    default:
      return on(INK);
  }
}

// ---------------------------------------------------------------------------------------------
// Escolha da Nina (objetivo, nicho e conteúdo) — com o motivo em português para o card do post.
// ---------------------------------------------------------------------------------------------

const OFFER = /\b(promo|promoç|oferta|desconto|combo|cupom|r\$|preço|grátis|leve|compre|pague|só hoje|por apenas|%)/i;
const MENU = /\b(card[áa]pio|menu|prato do dia|do dia|sabores|op[çc][õo]es|lista)\b/i;
const DETAIL = /\b(olha|repara|detalhe|crosta|camada|recheio|derret|crocan|textura|segredo)/i;

export type LookInput = {
  objective?: "alcance" | "engajamento" | "venda";
  /** Classificação do conteúdo (lib/reelCharacter.contentKind). */
  kind?: "bastidores" | "educativo" | "tendencia" | "vitrine";
  etapa?: "descoberta" | "educacao" | "prova_social" | "oferta";
  niche?: string;
  format?: "reel" | "carrossel" | "foto";
  /** Gancho + textos na tela + legenda. */
  text: string;
  /** Semente estável (ex.: id do post) para variar entre estilos equivalentes sem sorteio. */
  seed?: string;
};

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Estilo e motivo. Regras na ordem: oferta → comanda; cardápio → quadro; bastidor → colagem; educativo → editorial… */
export function pickLook(input: LookInput): { id: LookId; reason: string } {
  const t = input.text;
  const food = /restaur|lanch|hamb|burger|pizz|bar|caf|padar|confeit|doce|a[çc]a[íi]|sorvet|comida|marmit|food|cozinha/i.test(input.niche ?? "");
  const alt = (a: LookId, b: LookId) => ((hash(input.seed ?? t) & 1) === 0 ? a : b);
  if (input.etapa === "oferta" || OFFER.test(t))
    return { id: "comanda", reason: "Oferta e preço pedem leitura rápida: a comanda emoldura o valor como um pedido de verdade." };
  if (food && MENU.test(t)) return { id: "quadro", reason: "Cardápio do dia: a lousa de giz é a linguagem que o cliente já reconhece no balcão." };
  if (input.kind === "bastidores")
    return { id: "colagem", reason: "Bastidor pede calor humano: polaroide e fita adesiva dão cara de álbum da casa, nada de anúncio." };
  if (input.kind === "educativo" || input.etapa === "educacao")
    return { id: "editorial", reason: "Conteúdo que ensina rende salvamentos: o grid de revista organiza e passa autoridade." };
  if (DETAIL.test(t)) return { id: "rabisco", reason: "O gancho aponta um detalhe: o círculo e a seta à mão levam o olho direto pra ele." };
  if (input.kind === "tendencia" || input.etapa === "descoberta")
    return {
      id: alt("risografia", "bloco"),
      reason: "Tendência precisa parar o dedo no feed: textura de impressão e cor da marca fogem da cara de template.",
    };
  if (input.objective === "alcance")
    return { id: "bloco", reason: "Para alcance, contraste forte: blocos da cor da marca e a palavra-chave gigante se destacam no feed." };
  return { id: "recorte", reason: "Vitrine do produto: a foto vira adesivo sobre a cor da marca e o prato é o protagonista." };
}

// ---------------------------------------------------------------------------------------------
// Tipografia e posições por estilo, por parte do carrossel (capa, miolo, chamada).
// ---------------------------------------------------------------------------------------------

/** Família extra do estilo (carregada pelos desenhistas): impacto (Bricolage), mono (comanda) e mão (giz/rabisco). */
export type Face = "sans" | "display" | "impact" | "mono" | "hand";

export type Slot = {
  x: number;
  y: number;
  size: number;
  maxWidth: number;
  align: "left" | "center" | "right";
  color: string;
  face: Face;
  weight: 500 | 700 | 800;
  pill?: string;
  rotation?: number;
  /** Caixa alta (aplicada no texto pelos desenhistas, sem alterar o texto do dono). */
  upper?: boolean;
};

/** Largura média de caractere por família (fração do tamanho) para a quebra balanceada. */
const CHAR_W: Record<Face, number> = { sans: 0.58, display: 0.56, impact: 0.64, mono: 0.62, hand: 0.44 };
/** Caixa alta é mais larga que a média com minúsculas. */
const UPPER_W = 1.1;

/** Fator de encolhimento do título pelo comprimento: curto = enorme. */
const bySize = (text: string, base: number) => {
  const n = text.replace(/\s+/g, " ").trim().length;
  return base * (n <= 18 ? 1 : n <= 30 ? 0.86 : n <= 48 ? 0.74 : n <= 72 ? 0.64 : 0.56);
};

type SlotSet = Partial<Record<TextRole, Slot>>;

/** Posições e tipografia dos textos de cada papel. `text` decide o tamanho do título. */
export function lookSlots(id: LookId, part: LookPart, p: LookPalette, text = ""): SlotSet {
  const slots = rawSlots(id, part, p, text);
  // Palavra mais longa sempre cabe na largura (senão o canvas quebra a palavra no meio: "EXPERIMENT/E").
  const longest = Math.max(1, ...text.split(/\s+/).map((w) => w.length));
  for (const role of ["titulo", "corpo", "cta"] as const) {
    const slot = slots[role];
    if (!slot) continue;
    const fit = (slot.maxWidth * 0.94) / (longest * CHAR_W[slot.face] * (slot.upper ? UPPER_W : 1));
    let size = Math.min(slot.size, fit);
    // Teto de linhas do estilo (o título não invade a foto): encolhe até caber.
    const max = MAX_LINES[id]?.[role];
    if (max && text.trim())
      for (let i = 0; i < 8 && balancedFor(text, size, slot.maxWidth, slot.face, slot.upper).split("\n").length > max; i++) size *= 0.92;
    if (size !== slot.size) slots[role] = { ...slot, size: Math.round(size * 1000) / 1000 };
  }
  return slots;
}

const MAX_LINES: Partial<Record<LookId, Partial<Record<TextRole, number>>>> = {
  recorte: { titulo: 2, corpo: 2, cta: 3 },
  rabisco: { titulo: 2, corpo: 2 },
  quadro: { titulo: 2, corpo: 2, cta: 3 },
  colagem: { titulo: 3, corpo: 2 },
  editorial: { titulo: 3, corpo: 3 },
  risografia: { titulo: 3, corpo: 3 },
  bloco: { titulo: 3, corpo: 3 },
  comanda: { titulo: 3, corpo: 3, cta: 4 },
};

function rawSlots(id: LookId, part: LookPart, p: LookPalette, text: string): SlotSet {
  const s = (o: Partial<Slot> & Pick<Slot, "y">): Slot => ({ x: 0.5, size: 0.04, maxWidth: 0.86, align: "left", color: p.text, face: "sans", weight: 700, ...o });
  const small = (o: Partial<Slot> & Pick<Slot, "y">) => s({ size: 0.03, weight: 700, ...o });
  switch (id) {
    case "editorial":
      return {
        titulo: s({ y: part === "capa" ? 0.79 : 0.78, size: bySize(text, 0.105), face: "display", weight: 800, maxWidth: 0.87 }),
        corpo: s({ y: 0.8, size: bySize(text, 0.072), face: "display", weight: 700, maxWidth: 0.87 }),
        numero: small({ x: 0.84, y: 0.048, maxWidth: 0.2, align: "right", size: 0.026, weight: 700 }),
        arrasta: small({ x: 0.7, y: 0.955, maxWidth: 0.46, align: "right", size: 0.028 }),
        cta: s({ y: 0.5, size: bySize(text, 0.11), face: "display", weight: 800, align: "left", maxWidth: 0.87 }),
        apoio: small({ y: 0.7, size: 0.034, weight: 500, maxWidth: 0.87 }),
      };
    case "recorte":
      return {
        titulo: s({ y: 0.17, size: bySize(text, 0.118), face: "impact", weight: 800, align: "center", maxWidth: 0.9, upper: true }),
        corpo: s({ y: 0.84, size: bySize(text, 0.07), face: "impact", weight: 800, align: "center", maxWidth: 0.88 }),
        numero: small({ x: 0.87, y: 0.05, maxWidth: 0.2, align: "right", size: 0.028, weight: 800, face: "impact" }),
        arrasta: small({ x: 0.5, y: 0.95, maxWidth: 0.8, align: "center", face: "impact", weight: 800 }),
        cta: s({ y: 0.44, size: bySize(text, 0.13), face: "impact", weight: 800, align: "center", maxWidth: 0.88, upper: true }),
        apoio: small({ y: 0.64, align: "center", size: 0.036, weight: 700, maxWidth: 0.8 }),
      };
    case "risografia":
      return {
        titulo: s({ y: 0.8, size: bySize(text, 0.112), face: "impact", weight: 800, maxWidth: 0.86, upper: true }),
        corpo: s({ y: 0.8, size: bySize(text, 0.088), face: "impact", weight: 800, maxWidth: 0.86 }),
        numero: small({ x: 0.85, y: 0.95, maxWidth: 0.2, align: "right", face: "mono", size: 0.026 }),
        arrasta: small({ x: 0.72, y: 0.95, maxWidth: 0.46, align: "right", face: "mono", size: 0.026 }),
        cta: s({ y: 0.42, size: bySize(text, 0.13), face: "impact", weight: 800, align: "center", maxWidth: 0.86, upper: true }),
        apoio: small({ y: 0.64, align: "center", face: "mono", size: 0.032, maxWidth: 0.8 }),
      };
    case "colagem":
      return {
        titulo: s({ y: 0.81, size: bySize(text, 0.09), face: "display", weight: 800, maxWidth: 0.78, rotation: 358.5 }),
        corpo: s({ y: 0.82, size: bySize(text, 0.064), face: "display", weight: 700, maxWidth: 0.78, rotation: 358.5 }),
        numero: small({ x: 0.86, y: 0.06, maxWidth: 0.2, align: "right", face: "hand", size: 0.05, color: p.surface === PAPER ? INK : INK }),
        arrasta: small({ x: 0.72, y: 0.955, maxWidth: 0.5, align: "right", face: "hand", size: 0.05, color: INK }),
        cta: s({ y: 0.47, size: bySize(text, 0.1), face: "display", weight: 800, align: "center", maxWidth: 0.74, rotation: 358.5 }),
        apoio: small({ y: 0.7, align: "center", face: "hand", size: 0.055, color: INK, maxWidth: 0.8 }),
      };
    case "rabisco":
      return {
        titulo: s({ y: 0.83, size: bySize(text, 0.1), face: "impact", weight: 800, maxWidth: 0.86 }),
        corpo: s({ y: 0.84, size: bySize(text, 0.068), face: "impact", weight: 800, maxWidth: 0.86 }),
        numero: small({ x: 0.87, y: 0.05, maxWidth: 0.2, align: "right", face: "hand", size: 0.05, color: PAPER }),
        arrasta: small({ x: 0.74, y: 0.955, maxWidth: 0.46, align: "right", face: "hand", size: 0.05, color: p.pop }),
        cta: s({ y: 0.44, size: bySize(text, 0.12), face: "impact", weight: 800, align: "center", maxWidth: 0.86 }),
        apoio: small({ y: 0.66, align: "center", face: "hand", size: 0.06, color: p.pop, maxWidth: 0.8 }),
      };
    case "bloco":
      return {
        titulo: s({ y: 0.815, size: bySize(text, 0.1), face: "impact", weight: 800, maxWidth: 0.9, color: PAPER }),
        corpo: s({ y: 0.82, size: bySize(text, 0.072), face: "impact", weight: 800, maxWidth: 0.9, color: PAPER }),
        numero: small({ x: 0.14, y: 0.05, maxWidth: 0.2, align: "left", face: "impact", weight: 800, color: p.onAccent }),
        arrasta: small({ x: 0.72, y: 0.955, maxWidth: 0.46, align: "right", face: "impact", weight: 800, color: PAPER }),
        cta: s({ y: 0.6, size: bySize(text, 0.12), face: "impact", weight: 800, align: "left", maxWidth: 0.86, color: PAPER, upper: true }),
        apoio: small({ y: 0.8, size: 0.036, color: PAPER, maxWidth: 0.86 }),
      };
    case "comanda":
      return {
        titulo: s({ y: 0.705, size: bySize(text, 0.07), face: "mono", weight: 700, align: "center", maxWidth: 0.7, upper: true }),
        corpo: s({ y: 0.72, size: bySize(text, 0.054), face: "mono", weight: 700, align: "center", maxWidth: 0.7 }),
        numero: small({ x: 0.5, y: 0.935, maxWidth: 0.4, align: "center", face: "mono", size: 0.026 }),
        arrasta: small({ x: 0.5, y: 0.935, maxWidth: 0.6, align: "center", face: "mono", size: 0.026 }),
        cta: s({ y: 0.42, size: bySize(text, 0.08), face: "mono", weight: 700, align: "center", maxWidth: 0.68, upper: true }),
        apoio: small({ y: 0.64, align: "center", face: "mono", size: 0.03, maxWidth: 0.66 }),
      };
    case "quadro":
      return {
        titulo: s({ y: 0.78, size: bySize(text, 0.13), face: "hand", weight: 700, align: "center", maxWidth: 0.8 }),
        corpo: s({ y: 0.79, size: bySize(text, 0.09), face: "hand", weight: 700, align: "center", maxWidth: 0.8 }),
        numero: small({ x: 0.85, y: 0.075, maxWidth: 0.2, align: "right", face: "hand", size: 0.05 }),
        arrasta: small({ x: 0.7, y: 0.93, maxWidth: 0.46, align: "right", face: "hand", size: 0.052, color: p.pop }),
        cta: s({ y: 0.44, size: bySize(text, 0.15), face: "hand", weight: 700, align: "center", maxWidth: 0.8 }),
        apoio: small({ y: 0.66, align: "center", face: "hand", size: 0.06, color: p.pop, maxWidth: 0.8 }),
      };
    default:
      return {};
  }
}

// ---------------------------------------------------------------------------------------------
// Cena: marcas desenhadas por baixo (e por cima) dos textos. Coordenadas em px (largura 1080).
// ---------------------------------------------------------------------------------------------

export type Shadow = { dx: number; dy: number; blur: number; color: string };
export type TextureKey = "grao" | "fibras" | "giz" | "pontos";
export type PhotoFilter = { kind: "duotone"; dark: string; light: string } | { kind: "mono" };

export type Mark =
  | { t: "rect"; x: number; y: number; w: number; h: number; fill?: string; r?: number; stroke?: string; sw?: number; dash?: number[]; rot?: number; opacity?: number; shadow?: Shadow }
  | { t: "path"; pts: number[]; closed?: boolean; fill?: string; stroke?: string; sw?: number; opacity?: number; shadow?: Shadow; /** Ordem do traço animado no Reel (desenha à mão). */ draw?: number; dash?: number[] }
  | { t: "tex"; tex: TextureKey; x: number; y: number; w: number; h: number; color: string; alpha: number; seed: number }
  | { t: "label"; text: string; x: number; y: number; size: number; face: Face; weight: number; color: string; align: "left" | "center" | "right"; w: number; spacing?: number; stroke?: number; opacity?: number }
  | { t: "photo"; x: number; y: number; w: number; h: number; shape: "rect" | "circle"; r?: number; rot?: number; filter?: PhotoFilter; border?: { w: number; color: string }; shadow?: Shadow };

export type Scene = { under: Mark[]; over: Mark[] };

/** PRNG semeado (mulberry32): mesmo slide, mesmos rabiscos em qualquer render. */
export function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rotPts = (pts: number[], cx: number, cy: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const out: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const [x, y] = [pts[i] - cx, pts[i + 1] - cy];
    out.push(cx + x * c - y * s, cy + x * s + y * c);
  }
  return out;
};

/** Círculo feito à mão: elipse com raio tremido dando 1,15 volta (as pontas se cruzam). */
export function handCircle(cx: number, cy: number, rx: number, ry: number, seed: number): number[] {
  const r = rng(seed);
  const pts: number[] = [];
  const start = -0.6 + r() * 0.3;
  const n = 64;
  const j1 = r() * 6;
  for (let i = 0; i <= n; i++) {
    const t = start + (i / n) * Math.PI * 2 * 1.14;
    const wob = 1 + 0.035 * Math.sin(t * 3 + j1) + (i / n) * 0.06;
    pts.push(cx + Math.cos(t) * rx * wob, cy + Math.sin(t) * ry * wob);
  }
  return pts;
}

/** Linha ondulada (sublinhado à mão). */
export function handLine(x1: number, y: number, x2: number, amp: number, seed: number): number[] {
  const r = rng(seed);
  const pts: number[] = [];
  const n = 24;
  const ph = r() * 6;
  for (let i = 0; i <= n; i++) {
    const x = x1 + ((x2 - x1) * i) / n;
    pts.push(x, y + Math.sin(i * 0.9 + ph) * amp * (0.6 + 0.4 * r()) - (i / n) * amp * 1.4);
  }
  return pts;
}

/** Seta curva desenhada à mão (corpo + ponta), de (x1,y1) até (x2,y2). Duas marcas: corpo e ponta. */
export function handArrow(x1: number, y1: number, x2: number, y2: number, bend: number): { body: number[]; head: number[] } {
  const mx = (x1 + x2) / 2 + (y2 - y1) * bend;
  const my = (y1 + y2) / 2 - (x2 - x1) * bend;
  const body: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    body.push((1 - t) ** 2 * x1 + 2 * (1 - t) * t * mx + t * t * x2, (1 - t) ** 2 * y1 + 2 * (1 - t) * t * my + t * t * y2);
  }
  const ang = Math.atan2(y2 - my, x2 - mx);
  const L = Math.hypot(x2 - x1, y2 - y1) * 0.18 + 18;
  const a1 = ang + Math.PI * 0.82;
  const a2 = ang - Math.PI * 0.82;
  const head = [x2 + Math.cos(a1) * L, y2 + Math.sin(a1) * L, x2, y2, x2 + Math.cos(a2) * L, y2 + Math.sin(a2) * L];
  return { body, head };
}

/** Estrela/brilho de 4 pontas (rabisco). */
export function sparkle(cx: number, cy: number, r: number): number[] {
  return [cx, cy - r, cx + r * 0.18, cy - r * 0.18, cx + r, cy, cx + r * 0.18, cy + r * 0.18, cx, cy + r, cx - r * 0.18, cy + r * 0.18, cx - r, cy, cx - r * 0.18, cy - r * 0.18];
}

/** Retângulo com borda de cima e/ou de baixo serrilhada (comanda). */
export function zigzagRect(x: number, y: number, w: number, h: number, tooth: number, top = true, bottom = true): number[] {
  const n = Math.max(4, Math.round(w / tooth));
  const step = w / n;
  const pts: number[] = [];
  if (top) for (let i = 0; i <= n; i++) pts.push(x + i * step, y + (i % 2 ? tooth * 0.55 : 0));
  else pts.push(x, y, x + w, y);
  if (bottom) for (let i = n; i >= 0; i--) pts.push(x + i * step, y + h - (i % 2 ? tooth * 0.55 : 0));
  else pts.push(x + w, y + h, x, y + h);
  return pts;
}

/** Faixa de papel rasgado (bordas de cima e de baixo irregulares). */
export function tornRect(x: number, y: number, w: number, h: number, seed: number, rough = 10): number[] {
  const r = rng(seed);
  const n = Math.round(w / 18);
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) pts.push(x + (w * i) / n, y + (r() - 0.5) * rough);
  for (let i = n; i >= 0; i--) pts.push(x + (w * i) / n, y + h + (r() - 0.5) * rough);
  return pts;
}

/** Fita adesiva: retângulo com as pontas picotadas, girado. */
export function tape(cx: number, cy: number, w: number, h: number, deg: number, seed: number): number[] {
  const r = rng(seed);
  const pts: number[] = [];
  const x = cx - w / 2;
  const y = cy - h / 2;
  pts.push(x, y, x + w, y);
  for (let i = 1; i < 6; i++) pts.push(x + w + (i % 2 ? -6 : 0) * (0.5 + r()), y + (h * i) / 6);
  pts.push(x + w, y + h, x, y + h);
  for (let i = 5; i > 0; i--) pts.push(x + (i % 2 ? 6 : 0) * (0.5 + r()), y + (h * i) / 6);
  return rotPts(pts, cx, cy, deg);
}

/** Código de barras decorativo (só barras, sem número). */
function barcode(x: number, y: number, w: number, h: number, seed: number, color: string): Mark[] {
  const r = rng(seed);
  const out: Mark[] = [];
  let cx = x;
  while (cx < x + w) {
    const bw = 2 + Math.floor(r() * 3) * 2;
    if (r() > 0.35) out.push({ t: "rect", x: cx, y, w: bw, h, fill: color });
    cx += bw + 3;
  }
  return out;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

export type SceneInput = {
  look: SlideLook;
  W: number;
  H: number;
  /** Título/texto principal do slide (palavra gigante do Bloco, faixa da Colagem). */
  title?: string;
  /** Tamanho e linhas estimadas do texto principal (para o papel rasgado/caixa por trás). */
  titleBox?: { y: number; h: number };
  hasPhoto: boolean;
};

/** Parte do slide no carrossel: a capa, a chamada final (texto com papel "cta") ou o miolo. */
export function partOf(slide: Pick<Slide, "layers" | "look">, index: number): LookPart {
  if (slide.look?.part) return slide.look.part;
  if (slide.layers.some((l) => l.kind === "texto" && l.role === "cta")) return "cta";
  return index === 0 ? "capa" : "miolo";
}

/** Retângulo da foto (px) por estilo e parte: o mesmo no carrossel e no Reel. */
export function photoBox(id: LookId, part: LookPart, W: number, H: number): { x: number; y: number; w: number; h: number; rot: number } | null {
  const box = (x: number, y: number, w: number, h: number, rot = 0) => ({ x: x * W, y: y * H, w: w * W, h: h * H, rot });
  if (part === "cta" && id !== "comanda") return null;
  switch (id) {
    case "editorial":
      return box(0.065, 0.1, 0.87, part === "capa" ? 0.53 : 0.55);
    case "recorte": {
      const d = (part === "capa" ? 0.72 : 0.66) * W;
      const cy = (part === "capa" ? 0.585 : 0.44) * H;
      return { x: W / 2 - d / 2, y: cy - d / 2, w: d, h: d, rot: -4 };
    }
    case "risografia":
      return box(0.07, 0.07, 0.86, 0.58);
    case "colagem":
      return box(0.17, 0.09, 0.66, 0.5, -3.5);
    case "rabisco":
      return box(0, 0, 1, 0.67);
    case "bloco":
      return box(0.4, 0.08, 0.53, 0.5, 3);
    case "comanda":
      return part === "cta" ? null : box(0.18, 0.165, 0.64, 0.39);
    case "quadro":
      return box(0.13, 0.11, 0.74, 0.48, -1.5);
    default:
      return null;
  }
}

/** Marcas do estilo para um slide. O desenhista põe a foto onde está a marca "photo". */
export function lookScene({ look, W, H, title = "", titleBox, hasPhoto }: SceneInput): Scene {
  const id = look.id;
  const p = lookPalette(id, look.accent);
  const part = look.part ?? "capa";
  const seed = (look.n ?? 1) * 7919 + id.length * 31;
  const r = rng(seed);
  const under: Mark[] = [];
  const over: Mark[] = [];
  const box = hasPhoto ? photoBox(id, part, W, H) : null;
  const bg = (fill: string) => under.push({ t: "rect", x: 0, y: 0, w: W, h: H, fill });
  const grain = (alpha: number, color = INK, list = over) => list.push({ t: "tex", tex: "grao", x: 0, y: 0, w: W, h: H, color, alpha, seed });
  const photo = (extra: Partial<Extract<Mark, { t: "photo" }>> = {}) => {
    if (box) under.push({ t: "photo", x: box.x, y: box.y, w: box.w, h: box.h, rot: box.rot, shape: "rect", ...extra });
  };
  const brand = look.brand?.trim();
  const n = look.n ?? 1;
  switch (id) {
    case "editorial": {
      bg(p.bg);
      under.push({ t: "tex", tex: "fibras", x: 0, y: 0, w: W, h: H, color: "#8a7a62", alpha: 0.12, seed });
      const mx = 0.065 * W;
      // Cabeçalho de revista: marca à esquerda, número à direita, fio fino.
      if (brand) under.push({ t: "label", text: brand.toUpperCase(), x: mx, y: 0.036 * H, size: 0.024 * W, face: "sans", weight: 700, color: p.text, align: "left", w: 0.6 * W, spacing: 0.16 });
      if (part === "capa") under.push({ t: "label", text: `Nº ${pad2(n)}`, x: W - mx - 0.3 * W, y: 0.036 * H, size: 0.024 * W, face: "sans", weight: 700, color: p.text, align: "right", w: 0.3 * W, spacing: 0.08 });
      under.push({ t: "rect", x: mx, y: 0.072 * H, w: W - mx * 2, h: 2, fill: p.text });
      photo();
      if (box) under.push({ t: "rect", x: mx, y: box.y + box.h + 0.022 * H, w: 0.12 * W, h: 0.008 * W, fill: p.pop });
      if (part === "cta") {
        under.push({ t: "rect", x: mx, y: 0.36 * H, w: 0.12 * W, h: 0.008 * W, fill: p.pop });
        under.push({ t: "rect", x: mx, y: 0.645 * H, w: W - mx * 2, h: 2, fill: p.text });
      }
      under.push({ t: "rect", x: mx, y: 0.925 * H, w: W - mx * 2, h: 2, fill: p.text });
      grain(0.07);
      break;
    }
    case "recorte": {
      bg(p.accent);
      // Retícula de pontos (meio-tom) em degradê no canto: textura de impressão sem asset externo.
      under.push({ t: "tex", tex: "pontos", x: 0, y: 0, w: W, h: H, color: p.deep, alpha: 0.5, seed });
      if (box) {
        under.push({
          t: "photo",
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          rot: box.rot,
          shape: "circle",
          border: { w: 0.03 * W, color: "#ffffff" },
          shadow: { dx: 0.022 * W, dy: 0.026 * W, blur: 0, color: "rgba(20,10,5,0.45)" },
        });
        // Brilhos de adesivo ao redor do recorte.
        const cx = box.x + box.w * 0.94;
        const cy = box.y + box.h * 0.1;
        under.push({ t: "path", pts: sparkle(cx, cy, 0.05 * W), closed: true, fill: p.onAccent, draw: 1 });
        under.push({ t: "path", pts: sparkle(box.x + box.w * 0.04, box.y + box.h * 0.86, 0.032 * W), closed: true, fill: p.onAccent, draw: 2 });
      }
      grain(0.08, "#000000");
      break;
    }
    case "risografia": {
      bg(p.bg);
      under.push({ t: "tex", tex: "fibras", x: 0, y: 0, w: W, h: H, color: "#7b6a50", alpha: 0.16, seed });
      if (box) {
        // Registro deslocado: a "chapa" da cor da marca vazou para o lado, como na impressão de risografia.
        under.push({ t: "rect", x: box.x + 0.016 * W, y: box.y + 0.014 * W, w: box.w, h: box.h, fill: p.accent, opacity: 0.92 });
        photo({ filter: { kind: "duotone", dark: mix(p.deep, INK, 0.35), light: p.bg } });
        under.push({ t: "tex", tex: "pontos", x: box.x, y: box.y, w: box.w, h: box.h, color: p.accent, alpha: 0.22, seed: seed + 1 });
      }
      if (part === "cta") under.push({ t: "rect", x: 0.07 * W, y: 0.12 * H, w: 0.86 * W, h: 0.76 * H, stroke: p.accent, sw: 0.012 * W });
      grain(0.18, "#2a1c10");
      break;
    }
    case "colagem": {
      bg(p.bg);
      under.push({ t: "tex", tex: "fibras", x: 0, y: 0, w: W, h: H, color: "#6b5332", alpha: 0.3, seed });
      if (box) {
        const m = 0.035 * W;
        const cx = box.x + box.w / 2;
        // Polaroide: moldura branca com a base mais larga, sombra suave, girada.
        under.push({
          t: "rect",
          x: box.x - m,
          y: box.y - m,
          w: box.w + m * 2,
          h: box.h + m * 2 + 0.11 * W,
          fill: "#fdfcf8",
          rot: box.rot,
          shadow: { dx: 6, dy: 16, blur: 30, color: "rgba(40,25,10,0.38)" },
        });
        // A foto gira em torno do próprio centro (a diferença para o centro da moldura é de ~4 px).
        under.push({ t: "photo", x: box.x, y: box.y, w: box.w, h: box.h, rot: box.rot, shape: "rect" });
        const tapeColor = "rgba(233,162,59,0.72)";
        over.push({ t: "path", pts: tape(cx - box.w * 0.36, box.y - m * 0.6, 0.26 * W, 0.055 * W, -38 + r() * 6, seed), closed: true, fill: tapeColor });
        over.push({ t: "path", pts: tape(cx + box.w * 0.4, box.y - m * 0.2, 0.24 * W, 0.055 * W, 32 + r() * 6, seed + 3), closed: true, fill: tapeColor });
      }
      // Faixa de papel rasgado atrás do título (o texto fica sobre papel branco: contraste AA).
      const tb = titleBox ?? { y: (part === "cta" ? 0.47 : 0.81) * H, h: 0.16 * H };
      const ph = tb.h + 0.07 * W;
      const strip = tornRect(0.06 * W, tb.y - ph / 2, 0.88 * W, ph, seed + 5, 14);
      under.push({ t: "path", pts: rotPts(strip, W / 2, tb.y, -1.5), closed: true, fill: p.surface, shadow: { dx: 0, dy: 8, blur: 18, color: "rgba(40,25,10,0.3)" } });
      grain(0.1, "#2a1a0a");
      break;
    }
    case "rabisco": {
      bg(p.bg);
      photo();
      if (box) {
        const cx = W * (0.48 + r() * 0.06);
        const cy = box.h * 0.5;
        over.push({ t: "path", pts: handCircle(cx, cy, 0.37 * W, 0.235 * H, seed), stroke: "#ffffff", sw: 0.014 * W, draw: 1, shadow: { dx: 0, dy: 3, blur: 8, color: "rgba(0,0,0,0.35)" } });
        const arrow = handArrow(0.84 * W, 0.74 * H, 0.76 * W, box.h * 0.83, -0.35);
        over.push({ t: "path", pts: arrow.body, stroke: p.pop, sw: 0.012 * W, draw: 2 });
        over.push({ t: "path", pts: arrow.head, stroke: p.pop, sw: 0.012 * W, draw: 3 });
        over.push({ t: "path", pts: sparkle(0.12 * W, 0.12 * H, 0.04 * W), closed: true, fill: "#ffffff", draw: 4 });
        over.push({ t: "path", pts: sparkle(0.2 * W, 0.075 * H, 0.022 * W), closed: true, fill: "#ffffff", draw: 4 });
      }
      const tb = titleBox ?? { y: (part === "cta" ? 0.44 : 0.83) * H, h: 0.12 * H };
      over.push({ t: "path", pts: handLine(0.07 * W, tb.y + tb.h / 2 + 0.018 * H, 0.6 * W, 0.008 * H, seed + 2), stroke: p.pop, sw: 0.011 * W, draw: 5 });
      grain(0.06);
      break;
    }
    case "bloco": {
      bg(p.accent);
      const split = (part === "cta" ? 0.4 : 0.62) * H;
      under.push({ t: "rect", x: 0, y: split, w: W, h: H - split, fill: INK });
      // Palavra gigante vazada atrás da foto (a palavra-chave do próprio título).
      const words = title.replace(/\n/g, " ").split(/\s+/).filter(Boolean);
      const k = keywordIndex(words.join(" "));
      const word = (words[k >= 0 ? k : 0] ?? "").replace(/[^\p{L}\p{N}]/gu, "").toUpperCase();
      if (word) {
        // Linhas da palavra vazada preenchendo o bloco de cima, cada vez mais apagadas (padrão tipográfico).
        const size = Math.min(0.36 * W, (1.12 * W) / (Math.max(3, word.length) * 0.62));
        const rows = Math.max(1, Math.min(4, Math.floor((split - 0.04 * H) / (size * 0.9))));
        for (let i = 0; i < rows; i++)
          under.push({ t: "label", text: word, x: 0.03 * W, y: 0.035 * H + i * size * 0.9, size, face: "impact", weight: 800, color: p.onAccent, align: "left", w: 2 * W, stroke: 0.005 * W, opacity: 0.6 - i * 0.14 });
      }
      if (box) under.push({ t: "photo", ...box, shape: "rect", r: 0.02 * W, shadow: { dx: -0.03 * W, dy: 0.03 * W, blur: 0, color: "rgba(20,10,5,0.55)" } });
      const tb = titleBox ?? { y: 0.8 * H, h: 0.12 * H };
      under.push({ t: "rect", x: 0.07 * W, y: Math.max(split + 0.025 * H, tb.y - tb.h / 2 - 0.035 * H), w: 0.14 * W, h: 0.012 * W, fill: p.accent === INK ? PAPER : p.accent });
      grain(0.08, "#000000");
      break;
    }
    case "comanda": {
      bg(p.bg);
      under.push({ t: "tex", tex: "grao", x: 0, y: 0, w: W, h: H, color: "#000000", alpha: 0.25, seed: seed + 9 });
      const x = 0.1 * W;
      const w = 0.8 * W;
      const y = 0.045 * H;
      const h = 0.91 * H;
      under.push({ t: "path", pts: zigzagRect(x, y, w, h, 0.03 * W), closed: true, fill: p.surface, shadow: { dx: 0, dy: 18, blur: 40, color: "rgba(0,0,0,0.45)" } });
      under.push({ t: "tex", tex: "fibras", x, y, w, h, color: "#9a8a70", alpha: 0.12, seed });
      const dash = [0.012 * W, 0.01 * W];
      const head = brand ? brand.toUpperCase() : "COMANDA";
      under.push({ t: "label", text: head, x, y: 0.085 * H, size: 0.034 * W, face: "mono", weight: 700, color: p.text, align: "center", w, spacing: 0.12 });
      under.push({ t: "label", text: `PEDIDO Nº ${String(n).padStart(3, "0")}`, x, y: 0.12 * H, size: 0.022 * W, face: "mono", weight: 500, color: p.text, align: "center", w, spacing: 0.1 });
      under.push({ t: "rect", x: x + 0.06 * W, y: 0.15 * H, w: w - 0.12 * W, h: 0, stroke: p.text, sw: 3, dash });
      if (box) photo({ filter: undefined });
      under.push({ t: "rect", x: x + 0.06 * W, y: (part === "cta" ? 0.27 : 0.585) * H, w: w - 0.12 * W, h: 0, stroke: p.text, sw: 3, dash });
      under.push({ t: "rect", x: x + 0.06 * W, y: (part === "cta" ? 0.76 : 0.825) * H, w: w - 0.12 * W, h: 0, stroke: p.text, sw: 3, dash });
      under.push(...barcode(x + 0.2 * W, 0.845 * H, w - 0.4 * W, 0.055 * H, seed, p.text));
      grain(0.06);
      break;
    }
    case "quadro": {
      bg("#5a3b22");
      under.push({ t: "tex", tex: "fibras", x: 0, y: 0, w: W, h: H, color: "#2b1a0c", alpha: 0.55, seed });
      const f = 0.035 * W;
      under.push({ t: "rect", x: f, y: f, w: W - f * 2, h: H - f * 2, fill: p.surface, shadow: { dx: 0, dy: 0, blur: 18, color: "rgba(0,0,0,0.6)" } });
      under.push({ t: "tex", tex: "giz", x: f, y: f, w: W - f * 2, h: H - f * 2, color: "#e9efe8", alpha: 0.16, seed });
      if (box) {
        photo({ r: 0.01 * W });
        // Contorno de giz tremido em volta da foto.
        const pad = 0.018 * W;
        const pts = [box.x - pad, box.y - pad, box.x + box.w + pad, box.y - pad * 0.6, box.x + box.w + pad * 0.7, box.y + box.h + pad, box.x - pad * 0.8, box.y + box.h + pad * 0.7];
        under.push({ t: "path", pts: rotPts(pts, box.x + box.w / 2, box.y + box.h / 2, box.rot), closed: true, stroke: "rgba(244,241,230,0.8)", sw: 0.006 * W, draw: 1 });
      }
      const tb = titleBox ?? { y: (part === "cta" ? 0.44 : 0.78) * H, h: 0.12 * H };
      under.push({ t: "path", pts: handLine(0.3 * W, tb.y + tb.h / 2 + 0.02 * H, 0.7 * W, 0.006 * H, seed + 1), stroke: p.pop, sw: 0.008 * W, draw: 2 });
      under.push({ t: "path", pts: sparkle(0.16 * W, tb.y - tb.h / 2 - 0.01 * H, 0.03 * W), closed: true, stroke: "rgba(244,241,230,0.85)", sw: 4, draw: 3 });
      under.push({ t: "path", pts: sparkle(0.85 * W, tb.y + tb.h / 2, 0.022 * W), closed: true, stroke: p.pop, sw: 4, draw: 3 });
      break;
    }
    default:
      break;
  }
  return { under, over };
}

// ---------------------------------------------------------------------------------------------
// Aplicar/trocar o estilo nos slides (Nina ao criar, dono no Estúdio, "muda o estilo" no chat).
// ---------------------------------------------------------------------------------------------

const CLASSIC_PILL = "#23170fd9";

/** Estilo Clássico por papel: as mesmas posições do deriveSlides (voltar ao Clássico desfaz a troca). */
function classicPatch(role: TextRole, text: string): Partial<TextLayer> {
  switch (role) {
    case "titulo": {
      const size = text.length > 48 ? 0.078 : text.length > 26 ? 0.092 : 0.11;
      return { font: "display", weight: 800, bgColor: CLASSIC_PILL, align: "left", x: 0.5, y: 0.7, size, maxWidth: 0.84, color: "#ffffff", rotation: undefined };
    }
    case "corpo":
      return { font: undefined, size: 0.064, weight: 800, bgColor: CLASSIC_PILL, align: "left", x: 0.5, y: 0.84, maxWidth: 0.84, color: "#ffffff", rotation: undefined };
    case "numero":
      return { font: undefined, size: 0.032, weight: 700, bgColor: CLASSIC_PILL, align: "center", x: 0.885, y: 0.055, maxWidth: 0.2, color: "#ffffff", rotation: undefined };
    case "arrasta":
      return { font: undefined, size: 0.036, weight: 700, bgColor: "#c2410cf2", align: "right", x: 0.69, y: 0.92, maxWidth: 0.5, color: "#ffffff", rotation: undefined };
    case "cta":
      return { font: "display", size: text.length > 30 ? 0.085 : 0.105, weight: 800, bgColor: undefined, align: "center", x: 0.5, y: 0.46, maxWidth: 0.86, color: "#ffffff", rotation: undefined };
    case "apoio":
    case "assinatura":
      return { font: undefined, size: 0.036, weight: 700, bgColor: undefined, align: "center", x: 0.5, y: 0.67, maxWidth: 0.8, color: "#fbf7f2", rotation: undefined };
  }
}

const unbreak = (t: string) => t.replace(/\s*\n\s*/g, " ").trim();

function setPatch<L extends Layer>(layer: L, patch: Partial<TextLayer>): L {
  const next: Record<string, unknown> = { ...layer, ...patch };
  for (const [k, value] of Object.entries(patch)) if (value === undefined) delete next[k];
  return next as L;
}

/** Face do estilo para um texto (os desenhistas trocam a família; "sans"/"display" ficam no campo `font`). */
export function lookFace(look: SlideLook | undefined, layer: Pick<TextLayer, "role" | "font">): Face {
  if (!look || look.id === "classico" || !layer.role) return layer.font === "display" ? "display" : "sans";
  const slot = lookSlots(look.id, look.part ?? "capa", lookPalette(look.id, look.accent))[layer.role];
  return slot?.face ?? (layer.font === "display" ? "display" : "sans");
}

/** Caixa alta do papel neste estilo. */
export function lookUpper(look: SlideLook | undefined, role: TextRole | undefined): boolean {
  if (!look || look.id === "classico" || !role) return false;
  return Boolean(lookSlots(look.id, look.part ?? "capa", lookPalette(look.id, look.accent))[role]?.upper);
}

/** Efeito do texto no estilo: sombra (Clássico, sobre foto), registro deslocado (Risografia) ou nada. */
export function lookTextFx(
  look: SlideLook | undefined,
  role?: TextRole,
): { kind: "sombra" } | { kind: "registro"; color: string; dx: number; dy: number } | null {
  if (!look || look.id === "classico") return { kind: "sombra" };
  // Registro só no texto grande (no pequeno vira borrão).
  if (look.id === "risografia" && (role === "titulo" || role === "corpo" || role === "cta")) return { kind: "registro", color: lookPalette("risografia", look.accent).accent, dx: 0.006, dy: 0.005 };
  return null;
}

/** O que a direção de arte sabe além dos slides: estilo, assunto de cada foto e cor tirada delas. */
export type OpcoesArte = Partial<Pick<EntradaArte, "estilo" | "par" | "semente" | "capa" | "miolos" | "handle" | "destaques" | "escala">> & { /** null: volta ao normal. Sem o campo, fica o tom que os slides já têm. */ tom?: Tom | null } & { focos?: Record<string, Foco>; rostos?: Record<string, Foco>; pertos?: Record<string, { x: number; y: number }>; cor?: string };
export type RestyleOptions = { accent?: string; brand?: string; aspect?: "1:1" | "4:5" | "9:16"; arte?: OpcoesArte };

/** Slides com direção de arte (lib/arte), a partir dos textos e fotos que eles já têm. */
function arteDosSlides(slides: Slide[], opts: RestyleOptions): Slide[] {
  const atual = slides[0]?.arte;
  const principal = (s: Slide) => s.layers.find((l): l is TextLayer => l.kind === "texto" && (l.role === "titulo" || l.role === "corpo" || l.role === "cta"));
  const focos: Record<string, Foco> = { ...opts.arte?.focos };
  // O recorte do detalhe é um pedaço do assunto: vale a maior caixa já usada para a foto.
  const area = (f?: Foco) => (f ? f.w * f.h : 0);
  for (const s of slides)
    for (const l of s.layers)
      if (l.kind === "imagem" && l.foco && !opts.arte?.focos?.[l.mediaId] && area(l.foco) > area(focos[l.mediaId])) focos[l.mediaId] = l.foco;
  const arroba = slides.flatMap((s) => s.layers).find((l): l is TextLayer => l.kind === "texto" && l.role === "apoio" && l.text.startsWith("@"))?.text;
  const ultimo = slides.length > 1 && principal(slides[slides.length - 1])?.role === "cta" ? slides[slides.length - 1] : undefined;
  const miolo = ultimo ? slides.slice(0, -1) : slides;
  const textos = miolo.map((s) => unbreak(principal(s)?.text ?? ""));
  const novos = comporArte({
    ...(opts.arte ?? {}),
    estilo: opts.arte?.estilo ?? atual?.estilo ?? "revista",
    par: opts.arte?.par ?? atual?.par,
    semente: opts.arte?.semente ?? atual?.semente ?? sementeDe(textos.join("|")),
    // Cor neutra da casa (preto, branco) não manda: vale a que arteDoPost escolheu.
    cor: corViva([opts.accent]) ?? opts.arte?.cor ?? opts.accent ?? atual?.cor,
    handle: opts.arte?.handle ?? arroba,
    marca: opts.brand?.slice(0, 60),
    aspecto: opts.aspect,
    tom: (opts.arte?.tom === undefined ? atual?.tom : opts.arte.tom) ?? undefined,
    escala: opts.arte?.escala ?? atual?.escala,
    cta: ultimo ? unbreak(principal(ultimo)!.text) : undefined,
    cenas: miolo.map((s, i) => ({ mediaId: s.mediaId, frameAt: s.frameAt, video: s.frameAt !== undefined, foco: s.mediaId ? focos[s.mediaId] : undefined, perto: s.mediaId ? opts.arte?.pertos?.[s.mediaId] : undefined, rosto: s.mediaId ? opts.arte?.rostos?.[s.mediaId] : undefined, texto: textos[i] })),
  });
  const total = novos.length;
  return novos.map((s, i) => {
    const antes = slides[i];
    // O que o dono acrescentou à mão continua no slide.
    const doDono = semArte(antes).layers.filter((l) => !("role" in l && l.role));
    const look: SlideLook = { id: "autoral", part: partOf({ layers: s.layers }, i), n: i + 1, total, ...(opts.accent && { accent: opts.accent }), ...(opts.brand && { brand: corta(opts.brand, 60) }) };
    return { ...(antes.publicPath && antes.mediaId === s.mediaId ? { publicPath: antes.publicPath } : {}), ...(antes.theme ? { theme: antes.theme } : {}), ...s, look, layers: [...s.layers.map((l) => comDestaqueDoDono(l, principal(antes))), ...doDono].slice(0, LIMITS.layers) };
  });
}

/** O destaque que o dono escolheu (ou tirou) vale mais que o automático, seja qual for o estilo novo. */
function comDestaqueDoDono(l: Layer, antes: TextLayer | undefined): Layer {
  if (!antes?.realcesDoDono || l.kind !== "texto" || !(l.role === "titulo" || l.role === "corpo" || l.role === "cta")) return l;
  return setPatch(l, { realcesDoDono: true, realces: antes.realces?.length ? antes.realces : undefined });
}

/** Tira as camadas da direção de arte; ficam os textos do post e o que o dono pôs à mão. */
function semArte(slide: Slide): Slide {
  if (!slide.arte) return slide;
  const { arte: _arte, ...resto } = slide;
  void _arte;
  return {
    ...resto,
    layers: slide.layers
      .filter((l) => !(l.kind === "imagem" && l.modo) && !(l.kind === "forma" && l.role === "arte") && !(l.kind === "texto" && l.role === "assinatura"))
      .map((l) => (l.kind === "texto" && l.estilo ? setPatch(l, { estilo: undefined, ...(l.realcesDoDono ? {} : { realces: undefined }) }) : l)),
  };
}

/**
 * Área da "capa" do estilo dentro do slide (frações da altura). No 9:16 a cena 4:5 fica centrada: é o
 * recorte da grade do perfil e o título fica fora da zona da legenda/botões do Instagram.
 */
export function lookCard(aspect?: string): { top: number; h: number } {
  return aspect === "9:16" ? { top: 285 / 1920, h: 1350 / 1920 } : { top: 0, h: 1 };
}

/**
 * Aplica o estilo a todos os slides: grava `look` em cada um e reposiciona/retipografa só os textos com
 * papel (os que a Nina criou). Camadas que o dono acrescentou ficam como estão; o texto nunca muda (só a
 * quebra de linha), e camada travada mantém posição e tamanho.
 */
export function restyleSlides(slides: Slide[], id: LookId, opts: RestyleOptions = {}): Slide[] {
  if (id === "autoral") return arteDosSlides(slides, opts);
  const total = slides.length;
  return slides.map(semArte).map((slide, i) => {
    const part = partOf({ ...slide, look: undefined }, i);
    const look: SlideLook = { id, part, n: i + 1, total, ...(opts.accent && { accent: opts.accent }), ...(opts.brand && { brand: corta(opts.brand, 60) }) };
    const p = lookPalette(id, opts.accent);
    const main = slide.layers.find((l): l is TextLayer => l.kind === "texto" && (l.role === "titulo" || l.role === "corpo" || l.role === "cta"));
    const slots = lookSlots(id, part, p, main ? unbreak(main.text) : "");
    let layers: Layer[] = slide.layers.filter((l) => id === "classico" || !(l.kind === "forma" && (l as ShapeLayer).role));
    layers = layers.map((l) => {
      if (l.kind !== "texto" || !l.role) return l;
      const text = unbreak(l.text);
      if (id === "classico") {
        const patch = classicPatch(l.role, text);
        const size = patch.size ?? l.size;
        const keep = l.locked ? { x: l.x, y: l.y, size: l.size, maxWidth: l.maxWidth } : {};
        const wrapped = l.role === "numero" || l.role === "arrasta" || l.role === "apoio" ? l.text : balanced(text, size, patch.maxWidth ?? 0.84, patch.font === "display");
        return setPatch(l, { ...patch, ...keep, text: wrapped });
      }
      const slot = slots[l.role];
      if (!slot) return l;
      const wrapped =
        l.role === "numero" || l.role === "arrasta" || l.role === "apoio"
          ? l.text
          : balancedFor(text, slot.size, slot.maxWidth, slot.face, slot.upper);
      const card = lookCard(opts.aspect);
      const place = l.locked ? {} : { x: slot.x, y: Math.round((card.top + slot.y * card.h) * 10000) / 10000, size: slot.size, maxWidth: slot.maxWidth };
      return setPatch(l, {
        ...place,
        text: wrapped,
        align: slot.align,
        color: slot.color,
        weight: slot.weight,
        font: slot.face === "display" ? "display" : undefined,
        bgColor: slot.pill,
        rotation: slot.rotation,
      });
    });
    if (id === "classico" && part === "cta" && !layers.some((l) => l.kind === "forma" && l.role === "veu")) {
      layers = [
        shapeLayer("retangulo", { x: 0.5, y: 0.5, w: 1.02, h: 1.02, fill: "#23170f", opacity: 0.74, radius: 0, role: "veu" }, `l${i}-veu`),
        ...layers,
      ];
      const ctaAt = layers.findIndex((l) => l.kind === "texto" && l.role === "cta");
      layers.splice(ctaAt + 1, 0, shapeLayer("retangulo", { x: 0.5, y: 0.6, w: 0.16, h: 0.008, fill: "#e9a23b", radius: 0.5, role: "fio" }, `l${i}-fio`));
    }
    const out: Slide = { ...slide, layers, bg: p.bg };
    if (id === "classico") {
      delete out.look;
      out.bg = slide.mediaId ? (slide.bg ?? "#23170f") : "#23170f";
      if (!slide.bg) delete out.bg;
    } else out.look = look;
    return out;
  });
}

/** Quebra balanceada com a largura média de caractere da família do estilo. */
export function balancedFor(text: string, size: number, maxWidth: number, face: Face, upper = false): string {
  // Caixa alta é ~20% mais larga que a média com minúsculas.
  const perLine = Math.max(5, Math.floor(maxWidth / (size * CHAR_W[face] * (upper ? UPPER_W : 1))) - 1);
  return fitLines(text, perLine)
    .map((l) => l.join(" "))
    .join("\n");
}

type StyledPost = Parameters<typeof deriveSlides>[0] & { look?: { id: LookId; brand?: string; arte?: OpcoesArte } | null };

/** Slides derivados do roteiro já com o estilo do post (Clássico quando não há). */
export function deriveStyledSlides(post: StyledPost, opts: RestyleOptions = {}) {
  const derived = deriveSlides(post);
  const id = post.look?.id;
  if (!id || id === "classico") return derived;
  return { ...derived, slides: restyleSlides(derived.slides, id, { brand: post.look?.brand, aspect: derived.aspect, arte: post.look?.arte, ...opts }) };
}

/** Estilo atual dos slides (o do primeiro), ou Clássico. */
export const slidesLook = (slides: Pick<Slide, "look">[] | undefined): LookId => slides?.[0]?.look?.id ?? "classico";

/** "deixa mais moderno", "muda o estilo": o próximo estilo da lista quando o dono não diz qual. */
export function nextLook(current: LookId, wish = ""): LookId {
  const w = wish.toLowerCase();
  const named = LOOK_IDS.find((id) => w.includes(id) || w.includes(LOOKS[id].label.toLowerCase()));
  if (named) return named;
  if (/moderno|ousad|forte|chamativ|impact/.test(w)) return current === "bloco" ? "recorte" : "bloco";
  if (/sob medida|autoral|profission|designer|personaliz/.test(w)) return "autoral";
  if (/revista|elegant|sofistic|limp|clean/.test(w)) return "editorial";
  if (/retr[ôo]|vintage|antig|papel|textura/.test(w)) return current === "risografia" ? "colagem" : "risografia";
  if (/divertid|descontra|leve|à m[ãa]o|rabisc/.test(w)) return "rabisco";
  if (/oferta|pre[çc]o|promo/.test(w)) return "comanda";
  if (/card[áa]pio|lousa|giz/.test(w)) return "quadro";
  const order = LOOK_IDS.filter((id) => id !== "classico");
  return order[(order.indexOf(current as (typeof order)[number]) + 1) % order.length];
}
