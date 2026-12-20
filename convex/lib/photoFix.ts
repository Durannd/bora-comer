// "Melhorar foto" FIEL (QA-C2 G1): ajuste determinístico sobre os pixels da foto real, sem IA generativa.
// Exposição, balanço de branco (parcial, para não esfriar a comida), níveis, contraste leve, redução de
// ruído e nitidez na luminância. Mesmo enquadramento, mesmo produto, mesma foto: só luz e cor.
// Lógica pura (testável); o arquivo é decodificado/codificado em convex/photoFixNode.ts (runtime Node).
import type { Rgba } from "./portraitImage";

/** Lado maior da saída: o Instagram usa 1080; 2048 sobra e mantém o processamento leve. */
export const MAX_SIDE = 2048;

const clamp255 = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : x);
const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** Orientação EXIF (tag 0x0112) de um JPEG; 1 = normal (também quando não há EXIF). */
export function jpegOrientation(bytes: Uint8Array): number {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xda) break; // início da imagem: sem EXIF antes disso
    if (marker === 0xe1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78 && bytes[i + 6] === 0x69 && bytes[i + 7] === 0x66) {
      const t = i + 10; // cabeçalho TIFF
      const le = bytes[t] === 0x49;
      const u16 = (o: number) => (le ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
      const u32 = (o: number) => (le ? u16(o) | (u16(o + 2) << 16) : (u16(o) << 16) | u16(o + 2)) >>> 0;
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 10 > bytes.length) break;
        if (u16(e) === 0x0112) {
          const o = u16(e + 8);
          return o >= 1 && o <= 8 ? o : 1;
        }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

/** Aplica a orientação EXIF nos pixels (a saída não leva EXIF, então a foto já sai de pé). */
export function applyOrientation(img: Rgba, o: number): Rgba {
  if (o <= 1 || o > 8) return img;
  const { width: w, height: h, data } = img;
  const swap = o >= 5;
  const W = swap ? h : w;
  const H = swap ? w : h;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let X = x;
      let Y = y;
      switch (o) {
        case 2: X = w - 1 - x; break;
        case 3: X = w - 1 - x; Y = h - 1 - y; break;
        case 4: Y = h - 1 - y; break;
        case 5: X = y; Y = x; break;
        case 6: X = h - 1 - y; Y = x; break;
        case 7: X = h - 1 - y; Y = w - 1 - x; break;
        case 8: X = y; Y = w - 1 - x; break;
      }
      const s = (y * w + x) * 4;
      const d = (Y * W + X) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  return { data: out, width: W, height: H };
}

/** Reduz por média de área até o lado maior caber em `max` (mesma proporção, mesmo enquadramento). */
export function downscale(img: Rgba, max = MAX_SIDE): Rgba {
  const { width: w, height: h, data } = img;
  const f = Math.max(w, h) / max;
  if (f <= 1) return img;
  const W = Math.max(1, Math.round(w / f));
  const H = Math.max(1, Math.round(h / f));
  const out = new Uint8ClampedArray(W * H * 4);
  for (let Y = 0; Y < H; Y++) {
    const y0 = Math.floor((Y * h) / H);
    const y1 = Math.max(y0 + 1, Math.floor(((Y + 1) * h) / H));
    for (let X = 0; X < W; X++) {
      const x0 = Math.floor((X * w) / W);
      const x1 = Math.max(x0 + 1, Math.floor(((X + 1) * w) / W));
      let r = 0, g = 0, b = 0, a = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const s = (y * w + x) * 4;
          r += data[s];
          g += data[s + 1];
          b += data[s + 2];
          a += data[s + 3];
        }
      const n = (y1 - y0) * (x1 - x0);
      const d = (Y * W + X) * 4;
      out[d] = r / n;
      out[d + 1] = g / n;
      out[d + 2] = b / n;
      out[d + 3] = a / n;
    }
  }
  return { data: out, width: W, height: H };
}

export type FixPlan = { low: number; high: number; gains: [number, number, number]; gamma: number; contrast: number };

/** O que ajustar, medido na própria foto (amostra de até ~250 mil pixels). */
export function planFix(img: Rgba, issues: readonly string[] = []): FixPlan {
  const { data } = img;
  const total = img.width * img.height;
  const step = Math.max(1, Math.floor(total / 250000));
  const hist = new Uint32Array(256);
  let n = 0;
  let sr = 0, sg = 0, sb = 0, mid = 0;
  for (let p = 0; p < total; p += step) {
    const s = p * 4;
    const r = data[s], g = data[s + 1], b = data[s + 2];
    const y = lum(r, g, b);
    hist[Math.round(y)]++;
    n++;
    // Balanço de branco só nos meios-tons (preto e branco estourado não dizem a cor da luz).
    if (y > 30 && y < 225) {
      sr += r;
      sg += g;
      sb += b;
      mid++;
    }
  }
  const pct = (q: number) => {
    const target = q * n;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i;
    }
    return 255;
  };
  // Níveis: estica o que a foto não usa, com limite (não vira foto "lavada" nem "queimada").
  const low = Math.min(pct(0.005), 40);
  const high = Math.max(pct(0.995), 200);

  // Balanço de branco parcial: só com dominante forte, metade da correção, ganho entre 0,88 e 1,15.
  let gains: [number, number, number] = [1, 1, 1];
  if (mid > 0) {
    const m = [sr / mid, sg / mid, sb / mid];
    const gray = (m[0] + m[1] + m[2]) / 3;
    const raw = m.map((c) => gray / Math.max(1, c));
    const cast = Math.max(...raw) / Math.min(...raw);
    // Luz quente (vermelho > azul) é o normal de comida: só corrige se for muito forte, e bem pouco.
    const warm = m[0] > m[2];
    const share = warm ? (cast > 1.35 ? 0.25 : 0) : cast > 1.12 ? 0.5 : 0;
    if (share > 0) gains = raw.map((g) => Math.min(1.15, Math.max(0.88, 1 + (g - 1) * share))) as [number, number, number];
  }

  // Exposição: leva a mediana (depois dos níveis) para perto de 46% sem exagerar.
  const med = pct(0.5);
  const m01 = Math.min(0.99, Math.max(0.01, (med - low) / Math.max(1, high - low)));
  const target = 0.46;
  let gamma = 1;
  if (m01 < 0.42) gamma = Math.max(0.6, Math.log(target) / Math.log(m01));
  // Escurecer só foto estourada de verdade (o dono pede "melhorar", quase sempre é falta de luz).
  else if (m01 > 0.72 || issues.includes("estourada")) gamma = Math.min(1.25, Math.max(1, Math.log(0.55) / Math.log(m01)));
  // O dono (ou a análise) disse que está escura: pelo menos um realce leve.
  if (issues.includes("escura")) gamma = Math.min(gamma, 0.85);
  // Contraste leve (curva em S), menor quando a foto já está escura para não fechar as sombras.
  const contrast = m01 < 0.25 ? 0.06 : 0.12;
  return { low, high, gains, gamma, contrast };
}

/** Tabela por canal: níveis → balanço de branco → exposição → curva em S. */
export function buildLuts(plan: FixPlan): [Uint8Array, Uint8Array, Uint8Array] {
  const luts: Uint8Array[] = [];
  for (let c = 0; c < 3; c++) {
    const lut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      let x = (i - plan.low) / Math.max(1, plan.high - plan.low);
      x = Math.min(1, Math.max(0, x * plan.gains[c]));
      x = Math.pow(x, plan.gamma);
      const s = x * x * (3 - 2 * x);
      x = x + plan.contrast * (s - x);
      lut[i] = Math.round(clamp255(x * 255));
    }
    luts.push(lut);
  }
  return luts as [Uint8Array, Uint8Array, Uint8Array];
}

/**
 * Redução de ruído leve e nitidez (máscara de nitidez) só na luminância: diferença pequena em relação ao
 * borrão 3x3 é ruído (suaviza um pouco); diferença grande é borda (realça). A cor não muda.
 */
function sharpenLuma(img: Rgba, amount = 0.55, noise = 3): void {
  const { width: w, height: h, data } = img;
  const Y = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) Y[p] = lum(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]);
  // Borrão separável [1 2 1]/4.
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = Y[y * w + Math.max(0, x - 1)];
      const r = Y[y * w + Math.min(w - 1, x + 1)];
      tmp[y * w + x] = (l + 2 * Y[y * w + x] + r) / 4;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = tmp[Math.max(0, y - 1) * w + x];
      const d = tmp[Math.min(h - 1, y + 1) * w + x];
      const blur = (u + 2 * tmp[y * w + x] + d) / 4;
      const p = y * w + x;
      const diff = Y[p] - blur;
      const delta = Math.abs(diff) < noise ? -0.35 * diff : amount * diff;
      if (delta === 0) continue;
      const s = p * 4;
      data[s] = clamp255(data[s] + delta);
      data[s + 1] = clamp255(data[s + 1] + delta);
      data[s + 2] = clamp255(data[s + 2] + delta);
    }
}

/**
 * Luz por região e cor: abre só os cantos escuros (pela luz média em volta, então a foto não fica lavada) e
 * aviva as cores apagadas; cor que já é forte quase não muda. O ganho é igual nos três canais: o tom não vira.
 */
function localLight(img: Rgba, lift = 0.45, vibrance = 0.22): void {
  const { width: w, height: h, data } = img;
  // Luz em volta: média em blocos, suavizada e interpolada (sem borda visível entre claro e escuro).
  const B = Math.max(4, Math.round(Math.max(w, h) / 48));
  const gw = Math.ceil(w / B);
  const gh = Math.ceil(h / B);
  let grid = new Float32Array(gw * gh);
  const count = new Uint32Array(gw * gh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const g = Math.floor(y / B) * gw + Math.floor(x / B);
      const s = (y * w + x) * 4;
      grid[g] += lum(data[s], data[s + 1], data[s + 2]);
      count[g]++;
    }
  for (let g = 0; g < grid.length; g++) grid[g] /= count[g] * 255;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(grid.length);
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        let sum = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx, Y = y + dy;
            if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
            sum += grid[Y * gw + X];
            n++;
          }
        next[y * gw + x] = sum / n;
      }
    grid = next;
  }
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.max(0, (y + 0.5) / B - 0.5));
    const y0 = Math.floor(gy), y1 = Math.min(gh - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1, Math.max(0, (x + 0.5) / B - 0.5));
      const x0 = Math.floor(gx), x1 = Math.min(gw - 1, x0 + 1), fx = gx - x0;
      const around =
        (grid[y0 * gw + x0] * (1 - fx) + grid[y0 * gw + x1] * fx) * (1 - fy) + (grid[y1 * gw + x0] * (1 - fx) + grid[y1 * gw + x1] * fx) * fy;
      const s = (y * w + x) * 4;
      const r = data[s], g = data[s + 1], b = data[s + 2];
      const Y = lum(r, g, b);
      // Só a região escura sobe; o que já é claro dentro dela sobe menos, e o preto de verdade continua preto.
      const dark = Math.max(0, 1 - around / 0.45);
      const own = Y / 255;
      const gain = 1 + lift * dark * (1 - own) * Math.min(1, own / 0.08);
      const max = Math.max(r, g, b);
      const sat = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
      // Cinza e branco (prato, parede) ficam neutros; a cor apagada é a que mais ganha.
      const color = 1 + vibrance * Math.min(1, sat / 0.15) * (1 - sat);
      const base = Y * gain;
      data[s] = clamp255(base + (r * gain - base) * color);
      data[s + 1] = clamp255(base + (g * gain - base) * color);
      data[s + 2] = clamp255(base + (b * gain - base) * color);
    }
  }
}

// ---------- Conferência do enquadramento (troca de fundo por IA) ----------

/** Mapa de bordas (gradiente da luminância) em `w` colunas: não liga para luz nem cor, só para a forma. */
function edgeMap(img: Rgba, w: number): { e: Float32Array; w: number; h: number } {
  const h = Math.max(8, Math.round((img.height / img.width) * w));
  const g = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / w));
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / h));
      const s = (sy * img.width + sx) * 4;
      g[y * w + x] = lum(img.data[s], img.data[s + 1], img.data[s + 2]);
    }
  const e = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) e[y * w + x] = Math.abs(g[y * w + x + 1] - g[y * w + x - 1]) + Math.abs(g[(y + 1) * w + x] - g[(y - 1) * w + x]);
  return { e, w, h };
}

/** Correlação entre as bordas de A e as de B escalada (em torno do centro) e deslocada. */
function corrAt(a: { e: Float32Array; w: number; h: number }, b: { e: Float32Array; w: number; h: number }, scale: number, dx: number, dy: number): number {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0, n = 0;
  const cx = a.w / 2;
  const cy = a.h / 2;
  for (let y = 2; y < a.h - 2; y++)
    for (let x = 2; x < a.w - 2; x++) {
      const bx = Math.round(((x - cx) * scale + cx + dx) * (b.w / a.w));
      const by = Math.round(((y - cy) * scale + cy + dy) * (b.h / a.h));
      if (bx < 1 || by < 1 || bx >= b.w - 1 || by >= b.h - 1) continue;
      const va = a.e[y * a.w + x];
      const vb = b.e[by * b.w + bx];
      sa += va;
      sb += vb;
      saa += va * va;
      sbb += vb * vb;
      sab += va * vb;
      n++;
    }
  if (n < 50) return -1;
  const cov = sab / n - (sa / n) * (sb / n);
  const den = Math.sqrt(Math.max(1e-9, (saa / n - (sa / n) ** 2) * (sbb / n - (sb / n) ** 2)));
  return cov / den;
}

/**
 * A imagem gerada manteve o enquadramento? Procura a escala (0,8 a 1,25) e o deslocamento (até ~10%) que
 * melhor alinham as bordas da gerada com as da original. Troca só de fundo: o melhor alinhamento é o
 * próprio lugar (o produto não saiu do lugar). Recomposta (produto menor, maior ou deslocado): o melhor é
 * outro, bem acima do "no lugar".
 */
export function framingCheck(original: Rgba, generated: Rgba): { ok: boolean; identity: number; best: number; scale: number; dx: number; dy: number } {
  const a = edgeMap(original, 96);
  const b = edgeMap(generated, 96);
  const identity = corrAt(a, b, 1, 0, 0);
  let best = identity, bs = 1, bx = 0, by = 0;
  const span = Math.round(a.w * 0.1);
  for (const scale of [0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25])
    for (let dy = -span; dy <= span; dy += 2)
      for (let dx = -span; dx <= span; dx += 2) {
        const c = corrAt(a, b, scale, dx, dy);
        if (c > best) [best, bs, bx, by] = [c, scale, dx, dy];
      }
  const moved = bs !== 1 || Math.abs(bx) > 2 || Math.abs(by) > 2;
  // Abaixo de 0,5 no lugar, a imagem mudou demais (recomposta); na dúvida, descarta.
  return { ok: identity >= 0.5 && !(moved && best > identity + 0.05), identity, best, scale: bs, dx: bx, dy: by };
}

/** A melhoria inteira, determinística: mesma entrada, mesma saída; mesmo tamanho (até MAX_SIDE). */
export function autoFix(input: Rgba, issues: readonly string[] = []): { image: Rgba; plan: FixPlan } {
  const img = downscale(input);
  const plan = planFix(img, issues);
  const [lr, lg, lb] = buildLuts(plan);
  const out = new Uint8ClampedArray(img.data.length);
  for (let s = 0; s < img.data.length; s += 4) {
    out[s] = lr[img.data[s]];
    out[s + 1] = lg[img.data[s + 1]];
    out[s + 2] = lb[img.data[s + 2]];
    out[s + 3] = img.data[s + 3];
  }
  const image = { data: out, width: img.width, height: img.height };
  localLight(image);
  sharpenLuma(image);
  return { image, plan };
}
