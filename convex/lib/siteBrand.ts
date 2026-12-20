// Cores e logo de um site (Linktree, cardápio online, página da casa). Puro: só texto e endereço, sem rede.
// Quem busca a página é convex/siteFetchNode.ts (com os limites daqui); quem chama a visão é convex/brand.ts.
import { completeColors, isHex, normHex } from "./brandKit";
import type { BrandColors } from "./contracts/brand";

export const SITE_LIMITS = {
  /** Saltos de redirecionamento seguidos, cada um conferido de novo. */
  redirects: 4,
  timeoutMs: 8000,
  htmlBytes: 1_500_000,
  cssBytes: 400_000,
  stylesheets: 2,
  imageBytes: 1_500_000,
  images: 3,
} as const;

const BLOCKED_SUFFIX = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|invalid|example)$/i;

/**
 * Endereço que pode ser buscado: só http/https, sem usuário e senha, porta padrão, nome com ponto e
 * nada de IP solto ou nome interno. Aceita o link sem "https://", como o dono cola.
 */
export function publicUrlOf(raw: string): URL | null {
  const text = raw.trim().replace(/[.,;)]+$/, "");
  if (!text || text.length > 500 || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host) || /^0x/i.test(host) || BLOCKED_SUFFIX.test(host)) return null;
  url.hash = "";
  return url;
}

const v4 = (ip: string): number[] | null => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
};

/** IP de rede interna, local, reservado ou especial (o DNS do site não pode apontar para cá). Na dúvida, true. */
export function isPrivateAddress(ip: string): boolean {
  const a = v4(ip);
  if (a) {
    const [x, y] = a;
    return (
      x === 0 ||
      x === 10 ||
      x === 127 ||
      (x === 100 && y >= 64 && y <= 127) ||
      (x === 169 && y === 254) ||
      (x === 172 && y >= 16 && y <= 31) ||
      (x === 192 && y === 0) ||
      (x === 192 && y === 168) ||
      (x === 198 && (y === 18 || y === 19)) ||
      x >= 224
    );
  }
  const s = ip.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!s.includes(":")) return true;
  if (s === "::" || s === "::1") return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return isPrivateAddress(mapped[1]);
  // fc00::/7 (rede interna), fe80::/10 (local), ff00::/8 (multicast), 64:ff9b::/96 (NAT64), 2001:db8::/32 (exemplo).
  return /^(f[cd]|fe[89ab]|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8:") || s.startsWith("::ffff:");
}

// ---------- leitura da página ----------

export type SitePage = {
  title?: string;
  themeColor?: string;
  /** Cores do CSS (da página e das folhas de estilo lidas), da mais usada para a menos. */
  colors: string[];
  /** Candidatas a logo, da melhor para a pior (ícone grande, apple-touch-icon, og:image, favicon). */
  logos: string[];
  /** Imagem de capa (og:image), que ajuda a visão a ver o estilo. */
  cover?: string;
  stylesheets: string[];
};

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  const value = m ? (m[1] ?? m[2] ?? m[3]) : undefined;
  return value?.trim() || undefined;
};

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const absolute = (href: string | undefined, base: string): string | undefined => {
  if (!href || /^data:/i.test(href)) return undefined;
  try {
    const url = new URL(decode(href), base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
};

const maxSize = (sizes: string | undefined): number => {
  if (!sizes) return 0;
  if (/any/i.test(sizes)) return 512;
  return Math.max(0, ...[...sizes.matchAll(/(\d+)x(\d+)/gi)].map((m) => Math.min(Number(m[1]), Number(m[2]))));
};

/** Lê o HTML da página: cor do tema, cores do CSS embutido, logo e folhas de estilo. */
export function parseSitePage(html: string, baseUrl: string): SitePage {
  const head = html.slice(0, 400_000);
  const tags = (name: string) => [...head.matchAll(new RegExp(`<${name}\\b[^>]*>`, "gi"))].map((m) => m[0]);
  const metas = tags("meta");
  const links = tags("link");
  const meta = (key: string) => metas.find((t) => (attr(t, "name") ?? attr(t, "property"))?.toLowerCase() === key);

  const themeRaw = meta("theme-color");
  const themeColor = themeRaw ? cssColorToHex(attr(themeRaw, "content") ?? "") : undefined;
  const titleTag = /<title[^>]*>([^<]{1,200})<\/title>/i.exec(head)?.[1];
  const ogTitle = meta("og:site_name") ?? meta("og:title");
  const title = (ogTitle && attr(ogTitle, "content")) || (titleTag ? decode(titleTag).trim() : undefined);

  const icons: Array<{ href: string; score: number }> = [];
  const sheets: string[] = [];
  for (const t of links) {
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    const href = absolute(attr(t, "href"), baseUrl);
    if (!href) continue;
    if (/\bstylesheet\b/.test(rel)) sheets.push(href);
    else if (/apple-touch-icon/.test(rel)) icons.push({ href, score: 1000 + (maxSize(attr(t, "sizes")) || 180) });
    else if (/\bicon\b/.test(rel)) {
      const size = maxSize(attr(t, "sizes"));
      // SVG não entra na visão; favicon pequeno só no fim da fila.
      if (/\.svg(\?|$)/i.test(href) || /svg/i.test(attr(t, "type") ?? "")) continue;
      icons.push({ href, score: size >= 96 ? 1000 + size : size });
    }
  }
  const og = meta("og:image") ?? meta("og:image:url") ?? meta("twitter:image");
  const cover = og ? absolute(attr(og, "content"), baseUrl) : undefined;
  const big = icons.filter((i) => i.score >= 1000).sort((a, b) => b.score - a.score).map((i) => i.href);
  const small = icons.filter((i) => i.score < 1000).sort((a, b) => b.score - a.score).map((i) => i.href);
  const logos = [...new Set([...big, ...(cover ? [cover] : []), ...small, absolute("/favicon.ico", baseUrl)!])];

  const inline = [...head.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  const styleAttrs = [...html.slice(0, 1_000_000).matchAll(/\bstyle\s*=\s*"([^"]{1,400})"/gi)].map((m) => m[1]).join(";");
  return {
    ...(title && { title: title.slice(0, 120) }),
    ...(themeColor && { themeColor }),
    colors: rankCssColors(`${inline}\n${styleAttrs}`),
    logos: logos.slice(0, 6),
    ...(cover && { cover }),
    stylesheets: [...new Set(sheets)].slice(0, SITE_LIMITS.stylesheets),
  };
}

const HEX_RE = /#([0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const RGB_RE = /rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)/gi;

/** "#abc", "#aabbcc" ou "rgb(…)" → "#AABBCC". Outro formato: undefined. */
export function cssColorToHex(raw: string): string | undefined {
  const s = raw.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  if (short) return normHex(`#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`);
  if (isHex(s)) return normHex(s);
  const m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i.exec(s);
  if (m) return normHex(`#${[m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`);
  return undefined;
}

/** Cinza, quase branco ou quase preto: está em todo site e não diz nada da marca. */
const isNeutral = (hex: string): boolean => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min < 24 || max < 40 || min > 235;
};

/** Cores de marca no CSS, da mais repetida para a menos (sem cinzas, brancos e pretos; transparentes não contam). */
export function rankCssColors(css: string, max = 8): string[] {
  const count = new Map<string, number>();
  const add = (hex: string | undefined) => {
    if (hex && !isNeutral(hex)) count.set(hex, (count.get(hex) ?? 0) + 1);
  };
  for (const m of css.matchAll(HEX_RE)) add(cssColorToHex(m[0]));
  for (const m of css.matchAll(RGB_RE)) {
    const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
    if (alpha >= 0.5) add(cssColorToHex(m[0]));
  }
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([hex]) => hex);
}

/** Junta as cores do HTML com as das folhas de estilo (a cor do tema vem primeiro: o dono escolheu). */
export function siteColors(page: Pick<SitePage, "themeColor" | "colors">, sheetsCss: string[] = []): string[] {
  const fromSheets = rankCssColors(sheetsCss.join("\n"), 8);
  const all = [...(page.themeColor && !isNeutral(page.themeColor) ? [page.themeColor] : []), ...page.colors, ...fromSheets];
  return [...new Set(all)].slice(0, 8);
}

/** Paleta só com o que o site declara (quando a visão não responde). Sem cor de marca: null. */
export function colorsFromSite(colors: string[]): Required<BrandColors> | null {
  if (!colors.length) return null;
  return completeColors({ primary: colors[0], ...(colors[1] && { secondary: colors[1] }), ...(colors[2] && { accent: colors[2] }) });
}

/** O que o site diz, para a visão confirmar com as imagens (texto curto, só dados). */
export function siteHint(url: string, page: Pick<SitePage, "title" | "themeColor">, colors: string[]): string {
  return [
    `Site: ${new URL(url).hostname}${page.title ? ` (${page.title.replace(/[<>]/g, "")})` : ""}.`,
    page.themeColor ? `Cor do tema declarada pelo site: ${page.themeColor}.` : "",
    colors.length ? `Cores mais usadas no código do site: ${colors.join(", ")}.` : "O código do site não mostrou cores de marca.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Primeiro link de site numa mensagem (ignora Instagram, WhatsApp, Google Maps e iFood, que têm caminho próprio). */
export function siteLinkIn(text: string): string | null {
  for (const m of text.matchAll(/\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>"']*)?)/gi)) {
    const url = publicUrlOf(m[1]);
    if (!url) continue;
    const host = url.hostname.replace(/^www\./, "");
    if (/(^|\.)(instagram\.com|wa\.me|whatsapp\.com|ifood\.com\.br|google\.com|google\.com\.br|goo\.gl|g\.page)$/.test(host)) continue;
    // "ex.: obrigado.ok" ou um e-mail não são site.
    if (new RegExp(`@${host.replace(/\./g, "\\.")}`, "i").test(text)) continue;
    return url.toString();
  }
  return null;
}
