// Tema da vitrine pública (/loja/[slug]): cor, contraste, fonte, agrupamento de catálogo e
// resolução de template. Os helpers de cor e catálogo são puros e cobertos por
// tests/storefront-theme.test.ts; só o carregamento de fontes toca o DOM.
//
// Regra central: a marca da loja nunca pode quebrar a leitura. Toda cor que carrega texto ou
// ação passa por garantia de contraste AA (4.5) sobre a superfície onde aparece; quando a cor
// da marca não alcança, ela é escurecida/clareada na direção que preserva o matiz, e o último
// fallback é a paleta da casa.
import type { PublicCatalogItem } from "./close-types";

export type StorefrontTemplateId = "balcao" | "editorial" | "vitrine";
export const STOREFRONT_TEMPLATE_IDS: readonly StorefrontTemplateId[] = ["balcao", "editorial", "vitrine"];

export type StorefrontMotion = "minimo" | "suave" | "expressivo";

// Paleta da casa (espelha app/globals.css): usada quando a marca falta ou é inválida.
export const HOUSE = {
  ember: "#C2410C",
  emberSoft: "#FDE8DA",
  mustard: "#E9A23B",
  basil: "#2F7D4F",
  paper: "#FBF7F2",
  ink: "#23170F",
  muted: "#66584B",
  dark: "#17110C",
  onDark: "#F6EFE6",
} as const;

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_RE.test(value.trim());
}

/** Hex válido normalizado para #RRGGBB maiúsculo; null quando inválido. */
export function normalizeHex(value: unknown): string | null {
  if (!isHexColor(value)) return null;
  let hex = value.trim().slice(1).toUpperCase();
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  return `#${hex}`;
}

function rgbOf(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) ?? "#000000";
  return [parseInt(norm.slice(1, 3), 16), parseInt(norm.slice(3, 5), 16), parseInt(norm.slice(5, 7), 16)];
}

function toHexChannel(channel: number): string {
  return Math.round(Math.min(255, Math.max(0, channel))).toString(16).padStart(2, "0").toUpperCase();
}

/** Mistura linear de duas cores em RGB: t=0 devolve a, t=1 devolve b. */
export function mixHex(a: string, b: string, t: number): string {
  const ratio = Math.min(1, Math.max(0, t));
  const ca = rgbOf(a);
  const cb = rgbOf(b);
  return `#${ca.map((channel, i) => toHexChannel(channel + (cb[i] - channel) * ratio)).join("")}`;
}

function luminanceChannel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Luminância relativa WCAG 2.x de uma cor hex. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = rgbOf(hex);
  return 0.2126 * luminanceChannel(r) + 0.7152 * luminanceChannel(g) + 0.0722 * luminanceChannel(b);
}

/** Razão de contraste WCAG (1 a 21). Ordem dos argumentos não importa. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [lighter, darker] = la >= lb ? [la, lb] : [lb, la];
  return (lighter + 0.05) / (darker + 0.05);
}

/** Melhor texto entre as opções para a superfície; empate resolve na primeira opção. */
export function bestTextOn(background: string, options: [string, string] = [HOUSE.ink, "#FFFFFF"]): string {
  return contrastRatio(options[1], background) > contrastRatio(options[0], background) ? options[1] : options[0];
}

function isLightSurface(hex: string): boolean {
  return relativeLuminance(hex) > 0.35;
}

/**
 * Ajusta `color` até alcançar contraste `min` sobre `surface`, misturando em direção ao preto
 * (superfície clara) ou ao branco (superfície escura) para preservar o matiz. Iterações fixas
 * e determinísticas; no limite devolve preto ou branco, que sempre alcançam AA.
 */
export function ensureContrast(color: string, surface: string, min = 4.5): string {
  const start = normalizeHex(color) ?? HOUSE.ink;
  if (contrastRatio(start, surface) >= min) return start;
  const target = isLightSurface(surface) ? "#000000" : "#FFFFFF";
  let current = start;
  for (let step = 0; step < 24; step += 1) {
    current = mixHex(current, target, 0.22);
    if (contrastRatio(current, surface) >= min) return current;
  }
  return target;
}

/**
 * Texto secundário: uma fração do texto principal sobre o fundo, nunca abaixo de AA.
 * Tenta misturas progressivamente mais fracas e para na primeira legível.
 */
export function mutedOnSurface(text: string, background: string, min = 4.5): string {
  for (const t of [0.34, 0.26, 0.18, 0.1]) {
    const candidate = mixHex(text, background, t);
    if (contrastRatio(candidate, background) >= min) return candidate;
  }
  return ensureContrast(text, background, min);
}

export type StorefrontPalette = {
  /** Cor principal da marca, sanitizada. Uso decorativo (gradientes, tintas). */
  primary: string;
  secondary: string;
  accent: string;
  /** Fundo da página. */
  background: string;
  /** Texto principal, AA garantido sobre background. */
  text: string;
  /** Texto secundário, AA garantido sobre background. */
  muted: string;
  /** primary ajustada para AA sobre background: links, selos, botões sobre fundo claro. */
  action: string;
  /** Texto sobre botões pintados com action. */
  onAction: string;
  /** Superfície escura do template (topo do balcão, fundo da vitrine). */
  darkSurface: string;
  /** Texto sobre darkSurface. */
  onDark: string;
  /** Texto secundário sobre darkSurface. */
  onDarkMuted: string;
  /** primary ajustada para AA sobre darkSurface: acentos e botões nas áreas escuras. */
  actionOnDark: string;
  /** Texto sobre botões pintados com actionOnDark. */
  onActionOnDark: string;
  /** Tintura clara da primary para selos e fundos suaves. */
  soft: string;
  /** Texto sobre soft. */
  onSoft: string;
};

/** Entrada frouxa de marca: tudo opcional, o resolver saneia e cai na casa no que faltar. */
export type StorefrontBrandInput = {
  colors?: {
    primary?: string;
    secondary?: string;
    accent?: string;
    background?: string;
    text?: string;
  } | null;
  fonts?: {
    heading: string;
    body: string;
  } | null;
  logoUrl?: string;
};

/**
 * Resolve a marca sanitizada da loja em uma paleta completa e legível. Sem marca (ou com cores
 * inválidas) devolve a paleta da casa, que é o que a vitrine sempre mostrou.
 */
export function resolveStorefrontPalette(brand?: StorefrontBrandInput | null): StorefrontPalette {
  const colors = brand?.colors;
  const primary = normalizeHex(colors?.primary) ?? HOUSE.ember;
  const secondary = normalizeHex(colors?.secondary) ?? HOUSE.mustard;
  const accent = normalizeHex(colors?.accent) ?? HOUSE.basil;
  const background = normalizeHex(colors?.background) ?? HOUSE.paper;

  const textBase = normalizeHex(colors?.text) ?? HOUSE.ink;
  const text = contrastRatio(textBase, background) >= 4.5 ? textBase : ensureContrast(textBase, background);
  const muted = mutedOnSurface(text, background);

  const action = ensureContrast(primary, background);
  const onAction = bestTextOn(action, [HOUSE.ink, "#FFFFFF"]);

  // Superfície escura: preto quente da casa com uma tintura da marca, para o escuro também ser dela.
  const darkSurface = mixHex(HOUSE.dark, primary, 0.14);
  const onDarkBase = mixHex(HOUSE.onDark, background, 0.4);
  const onDark = contrastRatio(onDarkBase, darkSurface) >= 4.5 ? onDarkBase : ensureContrast(onDarkBase, darkSurface);
  const onDarkMuted = mutedOnSurface(onDark, darkSurface);
  const actionOnDark = ensureContrast(primary, darkSurface);
  const onActionOnDark = bestTextOn(actionOnDark, [HOUSE.dark, "#FFFFFF"]);

  const soft = mixHex(primary, background, isLightSurface(background) ? 0.86 : 0.72);
  const onSoft = ensureContrast(text, soft);

  return { primary, secondary, accent, background, text, muted, action, onAction, darkSurface, onDark, onDarkMuted, actionOnDark, onActionOnDark, soft, onSoft };
}

/** Variáveis CSS da paleta + pontes para os utilitários da casa (ember) usados pelo chat. */
export function paletteCssVars(palette: StorefrontPalette): Record<string, string> {
  return {
    "--sf-primary": palette.primary,
    "--sf-secondary": palette.secondary,
    "--sf-accent": palette.accent,
    "--sf-bg": palette.background,
    "--sf-text": palette.text,
    "--sf-muted": palette.muted,
    "--sf-action": palette.action,
    "--sf-on-action": palette.onAction,
    "--sf-dark": palette.darkSurface,
    "--sf-on-dark": palette.onDark,
    "--sf-on-dark-muted": palette.onDarkMuted,
    "--sf-action-dark": palette.actionOnDark,
    "--sf-on-action-dark": palette.onActionOnDark,
    "--sf-soft": palette.soft,
    "--sf-on-soft": palette.onSoft,
    // Ponte: componentes compartilhados (assistente) pintados com ember passam a usar a ação da marca.
    "--ember": palette.action,
    "--ember-soft": palette.soft,
  };
}

// ---------------------------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------------------------

const HOUSE_HEADING = "Fraunces";
const HOUSE_BODY = "Inter";
const FONT_NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} .'-]{0,58}$/u;

function cleanFontName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  return name && FONT_NAME_RE.test(name) ? name : null;
}

export type StorefrontFonts = {
  heading: string;
  body: string;
  /** Família completa com fallbacks, pronta para font-family. */
  headingStack: string;
  bodyStack: string;
  /** Famílias que o app ainda não carrega (Fraunces/Inter já vêm do next/font). */
  external: string[];
};

/** Fontes da marca com fallback na pilha da casa. Família inválida cai na fonte padrão do papel. */
export function resolveStorefrontFonts(brand?: StorefrontBrandInput | null): StorefrontFonts {
  const heading = cleanFontName(brand?.fonts?.heading) ?? HOUSE_HEADING;
  const body = cleanFontName(brand?.fonts?.body) ?? HOUSE_BODY;
  const headingStack =
    heading === HOUSE_HEADING ? "var(--font-fraunces), Georgia, serif" : `"${heading}", var(--font-fraunces), Georgia, serif`;
  const bodyStack =
    body === HOUSE_BODY ? "var(--font-inter), ui-sans-serif, system-ui, sans-serif" : `"${body}", var(--font-inter), ui-sans-serif, system-ui, sans-serif`;
  const external = [...new Set([heading, body].filter((name) => name !== HOUSE_HEADING && name !== HOUSE_BODY))];
  return { heading, body, headingStack, bodyStack, external };
}

export function fontsCssVars(fonts: StorefrontFonts): Record<string, string> {
  return { "--sf-font-heading": fonts.headingStack, "--sf-font-body": fonts.bodyStack };
}

const fontLinks = new Set<string>();

/**
 * Carrega as famílias externas da marca no navegador (Google Fonts, display=swap). Nunca falha:
 * se a rede ou a família não existir, o fallback da pilha já está no lugar. Idempotente.
 */
export function ensureBrandFonts(fonts: StorefrontFonts | null | undefined): void {
  if (!fonts || typeof document === "undefined") return;
  for (const family of fonts.external) {
    if (fontLinks.has(family)) continue;
    fontLinks.add(family);
    try {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, "+")}:wght@400;600;700;800&display=swap`;
      document.head.appendChild(link);
    } catch {
      // Sem head ou ambiente restrito: fica o fallback da pilha.
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Catálogo: campos futuros lidos com defesa, agrupamento e visuais determinísticos
// ---------------------------------------------------------------------------------------------

/** Categoria do item se vier como texto não vazio; null no resto. */
export function itemCategory(item: PublicCatalogItem): string | null {
  const raw = (item as { category?: unknown }).category;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed.slice(0, 60) : null;
}

/** URL de imagem http(s) ou caminho local absoluto. Sem data:, javascript: nem //host externo implícito. */
export function itemImageUrl(item: PublicCatalogItem): string | null {
  const raw = (item as { imageUrl?: unknown }).imageUrl;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

export function itemFeatured(item: PublicCatalogItem): boolean {
  return (item as { featured?: unknown }).featured === true;
}

/** Até 3 etiquetas de texto curto, sem vazias nem repetidas. */
export function itemTags(item: PublicCatalogItem): string[] {
  const raw = (item as { tags?: unknown }).tags;
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const tag of raw) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed || out.includes(trimmed)) continue;
    out.push(trimmed.slice(0, 24));
    if (out.length >= 3) break;
  }
  return out;
}

function itemSortOrder(item: PublicCatalogItem): number | null {
  const raw = (item as { sortOrder?: unknown }).sortOrder;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

export type CatalogGroup = {
  /** null agrupa os itens sem categoria. */
  category: string | null;
  items: PublicCatalogItem[];
};

function byDeclaredOrder(items: PublicCatalogItem[]): PublicCatalogItem[] {
  return items
    .map((item, index) => ({ item, index, order: itemSortOrder(item) }))
    .sort((a, b) => {
      const ao = a.order ?? Number.POSITIVE_INFINITY;
      const bo = b.order ?? Number.POSITIVE_INFINITY;
      if (ao !== bo) return ao - bo;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/**
 * Agrupa o catálogo para os templates. Sem nenhuma categoria declarada, devolve um grupo só
 * (category null) e a listagem segue como hoje. Com categorias, elas aparecem na ordem em que
 * surgem no catálogo e os itens sem categoria vão para o grupo final. Dentro de cada grupo
 * vale sortOrder quando existir; o resto preserva a ordem de chegada.
 */
export function groupCatalogItems(items: PublicCatalogItem[]): CatalogGroup[] {
  if (!items.some((item) => itemCategory(item))) {
    return [{ category: null, items: byDeclaredOrder(items) }];
  }
  const groups = new Map<string, PublicCatalogItem[]>();
  const loose: PublicCatalogItem[] = [];
  for (const item of items) {
    const category = itemCategory(item);
    if (!category) {
      loose.push(item);
      continue;
    }
    const bucket = groups.get(category) ?? [];
    bucket.push(item);
    groups.set(category, bucket);
  }
  const out: CatalogGroup[] = [...groups.entries()].map(([category, groupItems]) => ({ category, items: byDeclaredOrder(groupItems) }));
  if (loose.length) out.push({ category: null, items: byDeclaredOrder(loose) });
  return out;
}

/** Hash FNV-1a estável do texto, reduzido a um matiz 0-359. */
export function hueFromString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 360;
}

/** Iniciais para o azulejo visual de fallback: primeira letra de até duas palavras. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0].charAt(0);
  const second = words.length > 1 ? words[1].charAt(0) : "";
  return (first + second).toUpperCase();
}

// ---------------------------------------------------------------------------------------------
// Template, motion e prévia por hash
// ---------------------------------------------------------------------------------------------

/** Template declarado pela loja; qualquer valor estranho cai no balcão. */
export function resolveTemplate(value: unknown): StorefrontTemplateId {
  return typeof value === "string" && (STOREFRONT_TEMPLATE_IDS as readonly string[]).includes(value) ? (value as StorefrontTemplateId) : "balcao";
}

/** Motion declarado pela loja; ausente ou estranho cai no suave, mesmo padrão do backend. */
export function resolveMotion(value: unknown): StorefrontMotion {
  return value === "minimo" || value === "suave" || value === "expressivo" ? value : "suave";
}

export type StorefrontPreview = {
  template?: StorefrontTemplateId;
  motion?: StorefrontMotion;
  checkoutEnabled?: boolean;
  brand?: {
    colors?: { primary: string; secondary?: string; accent?: string; background?: string; text?: string };
    fonts?: { heading: string; body: string };
  };
};

function previewHex(params: URLSearchParams, key: string): string | undefined {
  const raw = params.get(key);
  if (!raw) return undefined;
  return normalizeHex(raw.startsWith("#") ? raw : `#${raw}`) ?? undefined;
}

/**
 * Prévia por hash da URL (#template=vitrine&primary=aa3300&heading=Oswald&body=Lato&checkout=off).
 * Só roda no navegador, nunca vai ao servidor: serve para comparar templates e marcas na loja
 * real sem tocar o backend. Tudo é validado; chave estranha é ignorada.
 */
export function parseStorefrontPreview(hash: string): StorefrontPreview {
  const out: StorefrontPreview = {};
  const text = hash.replace(/^#/, "");
  if (!text) return out;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(text);
  } catch {
    return out;
  }

  const template = params.get("template");
  if (template && (STOREFRONT_TEMPLATE_IDS as readonly string[]).includes(template)) out.template = template as StorefrontTemplateId;
  const motion = params.get("motion");
  if (motion === "minimo" || motion === "suave" || motion === "expressivo") out.motion = motion;
  const checkout = params.get("checkout");
  if (checkout === "off") out.checkoutEnabled = false;
  if (checkout === "on") out.checkoutEnabled = true;

  const primary = previewHex(params, "primary");
  const secondary = previewHex(params, "secondary");
  const accent = previewHex(params, "accent");
  const background = previewHex(params, "background");
  const textColor = previewHex(params, "text");
  const colors = primary
    ? { primary, ...(secondary ? { secondary } : {}), ...(accent ? { accent } : {}), ...(background ? { background } : {}), ...(textColor ? { text: textColor } : {}) }
    : undefined;

  const heading = cleanFontName(params.get("heading"));
  const body = cleanFontName(params.get("body"));
  const fonts = heading && body ? { heading, body } : undefined;

  if (colors || fonts) {
    out.brand = { ...(colors ? { colors } : {}), ...(fonts ? { fonts } : {}) };
  }

  return out;
}
