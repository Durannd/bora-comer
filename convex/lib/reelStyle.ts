// Sistema visual do Reel (lógica pura): cores derivadas da marca com contraste garantido, quebra de
// linha balanceada e a palavra-chave que ganha destaque no gancho e na legenda.

/** Cor padrão da marca quando o negócio não tem uma (mesma "Brasa" da paleta dos slides). */
export const DEFAULT_BRAND = "#c2410c";

const HEX6 = /^#?([0-9a-f]{6})$/i;

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = HEX6.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;

/** Luminância relativa (WCAG). */
export function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const mix = (a: [number, number, number], b: [number, number, number], t: number) => a.map((c, i) => c + (b[i] - c) * t);

export type ReelTheme = {
  /** Cor da marca (botão, marca-texto, barra de progresso). */
  accent: string;
  /** Texto por cima da cor da marca (preto ou branco, o que tiver mais contraste). */
  onAccent: string;
  /** Versão escura da marca (fundo do cartão final). */
  deep: string;
  /** Versão bem escura (degradê do cartão final). */
  ink: string;
};

/** Tema do Reel a partir da cor da marca; cor inválida cai na padrão. */
export function reelTheme(brand?: string | null): ReelTheme {
  const rgb = hexToRgb(brand ?? "") ?? hexToRgb(DEFAULT_BRAND)!;
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [17, 17, 17];
  // Marca muito clara (amarelo-claro, bege) não serve de marca-texto com letra branca: texto escuro.
  const onAccent = contrast(rgb, white) >= 3 ? "#ffffff" : "#111111";
  return {
    accent: toHex(rgb),
    onAccent,
    deep: toHex(mix(rgb, black, 0.55)),
    ink: toHex(mix(rgb, black, 0.82)),
  };
}

/** Cor com transparência (#rrggbb + alfa 0–1) para CSS. */
export function withAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex) ?? [0, 0, 0];
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.min(1, Math.max(0, alpha))})`;
}

/**
 * Quebra balanceada: divide as palavras em `lines` linhas com larguras (em caracteres) o mais parecidas
 * possível — evita a "viúva" (uma palavra sozinha na última linha). Programação dinâmica, poucas palavras.
 */
export function balanceLines(words: string[], lines: number): string[][] {
  const n = words.length;
  if (!n) return [];
  const k = Math.max(1, Math.min(lines, n));
  const len = words.map((w) => w.length);
  const width = (i: number, j: number) => len.slice(i, j).reduce((a, b) => a + b, 0) + (j - i - 1);
  // best[l][i]: menor "pior linha" (maior largura) para pôr words[i..] em l linhas.
  const memo = new Map<string, { cost: number; cut: number }>();
  const solve = (i: number, l: number): { cost: number; cut: number } => {
    const key = `${i}:${l}`;
    const hit = memo.get(key);
    if (hit) return hit;
    let res: { cost: number; cut: number };
    if (l === 1) res = { cost: width(i, n), cut: n };
    else {
      res = { cost: Infinity, cut: n };
      for (let j = i + 1; j <= n - (l - 1); j++) {
        const cost = Math.max(width(i, j), solve(j, l - 1).cost);
        if (cost < res.cost) res = { cost, cut: j };
      }
    }
    memo.set(key, res);
    return res;
  };
  const out: string[][] = [];
  let i = 0;
  for (let l = k; l >= 1 && i < n; l--) {
    const { cut } = solve(i, l);
    out.push(words.slice(i, cut));
    i = cut;
  }
  return out;
}

/** Quantas linhas um texto pede para caber em `maxChars` por linha, já balanceado. */
export function fitLines(text: string, maxChars: number): string[][] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const total = words.join(" ").length;
  let lines = Math.max(1, Math.ceil(total / maxChars));
  let out = balanceLines(words, lines);
  while (out.some((l) => l.join(" ").length > maxChars) && lines < words.length) out = balanceLines(words, ++lines);
  return out;
}

const STOP = new Set(
  "a o as os um uma uns umas de do da dos das no na nos nas em por para pra pro com sem e ou que se só mais muito muita bem já aqui ali hoje agora seu sua seus suas meu minha nosso nossa é tá vem vai foi ser ter tem isso esse essa este esta quem como quando onde porque mas até ao à às".split(
    " ",
  ),
);

/**
 * Palavra que ganha a cor da marca: a mais "forte" do texto (maior palavra que não é conectivo, com
 * bônus para números/preço e superlativos). Devolve o índice da palavra ou −1.
 */
export function keywordIndex(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let best = -1;
  let score = 0;
  for (const [i, raw] of words.entries()) {
    const w = raw.toLowerCase().replace(/[^\p{L}\p{N}$%]/gu, "");
    if (!w || STOP.has(w)) continue;
    let s = w.length;
    if (/\d|r\$|%/.test(w)) s += 6;
    if (/(íssim|ssim|ão$|ona$|aço$|zão$)/.test(w)) s += 2;
    if (s > score || (s === score && i > best)) {
      score = s;
      best = i;
    }
  }
  return score >= 4 ? best : -1;
}

/** Tamanho do gancho (px em 1080 de largura) pelo número de caracteres: curto = enorme. */
export function hookFontSize(text: string): number {
  const n = text.trim().length;
  return n <= 18 ? 128 : n <= 30 ? 112 : n <= 48 ? 96 : n <= 72 ? 82 : 70;
}

/** Iniciais para o selo da marca no cartão final ("Bora Comer" → "BC"). */
export function monogram(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((p) => p && !STOP.has(p.toLowerCase()));
  if (!parts.length) return "•";
  return (parts.length === 1 ? parts[0][0] : parts[0][0] + parts[1][0]).toUpperCase();
}
