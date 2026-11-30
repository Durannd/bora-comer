// Kit de rosto (frente D5): recorta de cada variação (edição do retrato neutro) só a região que mudou, com
// borda suave, para o Reel compor neutro + parte de cima + boca + piscar. Código puro, sem dependências
// (Convex Node, navegador e vitest); RGBA 8 bits, mesmo tamanho do neutro.
//   1. alinha a variação ao neutro por busca de deslocamento (±4 px) minimizando a diferença;
//   2. mapa de mudança (diferença borrada, com rampa) → caixa pela maior região conexa (em células);
//   3. máscara com feather, presa ao contorno do neutro, e casamento de cor num anel em volta;
//   4. devolve o recorte (só a caixa) e a caixa em px do retrato.
import type { FaceKitKind, KitBox } from "./contracts/character";
import { boxBlur, dilate, type Rgba } from "./portraitImage";
import { isFoodSpecies } from "./characterCatalog";

/** Achata sobre uma cor (o gerador de imagem recebe o neutro no fundo chapado do chroma key). */
export function flattenOver(img: Rgba, rgb: [number, number, number]): Rgba {
  const out = new Uint8ClampedArray(img.data.length);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255;
    out[i] = img.data[i] * a + rgb[0] * (1 - a);
    out[i + 1] = img.data[i + 1] * a + rgb[1] * (1 - a);
    out[i + 2] = img.data[i + 2] * a + rgb[2] * (1 - a);
    out[i + 3] = 255;
  }
  return { data: out, width: img.width, height: img.height };
}

const gray = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/** Deslocamento inteiro (dx, dy) que leva a variação ao neutro (amostra a cada 2 px, só onde os dois são opacos). */
export function bestShift(base: Rgba, variant: Rgba, maxShift = 4): { dx: number; dy: number } {
  const { width: w, height: h } = base;
  let best = { dx: 0, dy: 0, err: Infinity };
  for (let dy = -maxShift; dy <= maxShift; dy++)
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let err = 0;
      let cnt = 0;
      for (let y = maxShift; y < h - maxShift; y += 2)
        for (let x = maxShift; x < w - maxShift; x += 2) {
          const i = (y * w + x) * 4;
          const j = ((y - dy) * w + (x - dx)) * 4;
          if (base.data[i + 3] < 230 || variant.data[j + 3] < 230) continue;
          err += Math.abs(gray(base.data, i) - gray(variant.data, j));
          cnt++;
        }
      const e = cnt ? err / cnt : Infinity;
      // Empate (ou quase): prefere o menor deslocamento.
      if (e < best.err - 1e-6 || (Math.abs(e - best.err) < 1e-6 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.dx) + Math.abs(best.dy))) best = { dx, dy, err: e };
    }
  return { dx: best.dx, dy: best.dy };
}

/** Desloca a imagem (fora da borda: transparente). */
export function shiftRgba(img: Rgba, dx: number, dy: number): Rgba {
  if (!dx && !dy) return img;
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(img.data.length);
  for (let y = 0; y < h; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= w) continue;
      const o = (y * w + x) * 4;
      const s = (sy * w + sx) * 4;
      out[o] = img.data[s];
      out[o + 1] = img.data[s + 1];
      out[o + 2] = img.data[s + 2];
      out[o + 3] = img.data[s + 3];
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Mapa de mudança 0..1. Borra cada imagem ANTES de comparar (o gerador redesenha textura — pelo, poro, tecido —
 * com ruído fino que não é mudança de forma) e compara cor (pré-multiplicada) e alpha, com rampa entre
 * 0,5·limiar e o limiar.
 */
export function changeMap(base: Rgba, variant: Rgba, threshold = 18): Float32Array {
  const { width: w, height: h } = base;
  const n = w * h;
  const r = Math.max(2, Math.round(w / 170));
  const chan = (img: Rgba, c: number) => {
    const out = new Float32Array(n);
    for (let p = 0; p < n; p++) out[p] = c === 3 ? img.data[p * 4 + 3] : (img.data[p * 4 + c] * img.data[p * 4 + 3]) / 255;
    return boxBlur(out, w, h, r);
  };
  const diff = new Float32Array(n);
  for (let c = 0; c < 4; c++) {
    const a = chan(base, c);
    const b = chan(variant, c);
    for (let p = 0; p < n; p++) diff[p] = Math.max(diff[p], Math.abs(a[p] - b[p]) * (c === 3 ? 1 : 1));
  }
  const lo = threshold * 0.5;
  for (let p = 0; p < n; p++) diff[p] = diff[p] >= threshold ? 1 : diff[p] <= lo ? 0 : (diff[p] - lo) / (threshold - lo);
  return diff;
}

/**
 * Caixa da região que mudou: células de `cell` px com mudança média ≥ 15%, componentes 8-conexos; fica a maior e, com `secondary`, as que somam ≥ 25% dela (ex.: as duas orelhas do pet).
 */
export function changedBox(map: Float32Array, w: number, h: number, opts: { cell?: number; secondary?: boolean; exclude?: KitBox[] } = {}): KitBox | null {
  const cell = opts.cell ?? Math.max(8, Math.round(w / 64));
  const cw = Math.ceil(w / cell);
  const ch = Math.ceil(h / cell);
  const score = new Float32Array(cw * ch);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (opts.exclude?.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1)) continue;
      score[Math.floor(y / cell) * cw + Math.floor(x / cell)] += map[y * w + x];
    }
  for (let c = 0; c < score.length; c++) score[c] /= cell * cell;
  const active = (c: number) => score[c] >= 0.15;
  const label = new Int32Array(cw * ch).fill(-1);
  const comps: Array<{ sum: number; x0: number; y0: number; x1: number; y1: number }> = [];
  for (let c = 0; c < score.length; c++) {
    if (!active(c) || label[c] >= 0) continue;
    const comp = { sum: 0, x0: cw, y0: ch, x1: -1, y1: -1 };
    const stack = [c];
    label[c] = comps.length;
    while (stack.length) {
      const q = stack.pop()!;
      const qx = q % cw;
      const qy = (q - qx) / cw;
      comp.sum += score[q];
      comp.x0 = Math.min(comp.x0, qx);
      comp.y0 = Math.min(comp.y0, qy);
      comp.x1 = Math.max(comp.x1, qx);
      comp.y1 = Math.max(comp.y1, qy);
      for (let oy = -1; oy <= 1; oy++)
        for (let ox = -1; ox <= 1; ox++) {
          const nx = qx + ox;
          const ny = qy + oy;
          if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
          const r = ny * cw + nx;
          if (active(r) && label[r] < 0) {
            label[r] = comps.length;
            stack.push(r);
          }
        }
    }
    comps.push(comp);
  }
  if (!comps.length) return null;
  comps.sort((a, b) => b.sum - a.sum);
  const main = comps[0];
  // Mudança desprezível (ruído do gerador): sem recorte.
  if (main.sum < 2) return null;
  const keep = [main, ...(opts.secondary ? comps.slice(1).filter((c) => c.sum >= main.sum * 0.25) : [])];
  const x0 = Math.min(...keep.map((c) => c.x0)) * cell;
  const y0 = Math.min(...keep.map((c) => c.y0)) * cell;
  const x1 = Math.min(w, (Math.max(...keep.map((c) => c.x1)) + 1) * cell);
  const y1 = Math.min(h, (Math.max(...keep.map((c) => c.y1)) + 1) * cell);
  return [x0, y0, x1, y1];
}

export type PatchResult = { box: KitBox; patch: Rgba; fraction: number; shift: { dx: number; dy: number } };

/**
 * Recorte de uma variação: só a região que mudou, com borda suave, presa ao contorno do neutro (o recorte não
 * apaga pixels do neutro, então não pode desenhar fora dele), com a cor casada num anel em volta.
 * null quando não mudou nada ou quando mudou demais (`maxFraction` da área: a edição mexeu no quadro todo).
 */
export function extractPatch(
  base: Rgba,
  variant: Rgba,
  opts: { exclude?: KitBox[]; secondary?: boolean; threshold?: number; maxFraction?: number; maxShift?: number } = {},
): PatchResult | null {
  const { width: w, height: h } = base;
  if (variant.width !== w || variant.height !== h) return null;
  const shift = bestShift(base, variant, opts.maxShift ?? 4);
  // O gerador muda de leve a luz/cor do quadro todo: casa média e desvio por canal antes de comparar.
  const v = matchColors(base, shiftRgba(variant, shift.dx, shift.dy));
  const map = changeMap(base, v, opts.threshold ?? 18);
  const region = changedBox(map, w, h, { secondary: opts.secondary, exclude: opts.exclude });
  if (!region) return null;
  const fraction = ((region[2] - region[0]) * (region[3] - region[1])) / (w * h);
  if (fraction > (opts.maxFraction ?? 0.3)) return null;
  // Máscara: mudança dentro da região, dilatada e suavizada (feather).
  const r = Math.max(3, Math.round(w / 128));
  const m0 = new Float32Array(w * h);
  for (let y = region[1]; y < region[3]; y++)
    for (let x = region[0]; x < region[2]; x++) {
      if (opts.exclude?.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1)) continue;
      m0[y * w + x] = map[y * w + x];
    }
  const soft = boxBlur(dilate(m0, w, h, r), w, h, r * 2);
  // Contorno do neutro (erodido e suavizado): o recorte não pinta fora do personagem.
  const outside = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) outside[p] = 1 - base.data[p * 4 + 3] / 255;
  const inner = boxBlur(dilate(outside, w, h, 2), w, h, 2);
  const mask = new Float32Array(w * h);
  let bx0 = w;
  let by0 = h;
  let bx1 = -1;
  let by1 = -1;
  for (let p = 0; p < w * h; p++) {
    const m = Math.min(1, soft[p] * 1.6) * Math.max(0, 1 - inner[p]);
    mask[p] = m;
    if (m > 0.004) {
      const x = p % w;
      const y = (p - x) / w;
      if (x < bx0) bx0 = x;
      if (x > bx1) bx1 = x;
      if (y < by0) by0 = y;
      if (y > by1) by1 = y;
    }
  }
  if (bx1 < 0) return null;
  const box: KitBox = [bx0, by0, bx1 + 1, by1 + 1];
  // Casamento de cor (média por canal) num anel logo fora da máscara.
  const pad = r * 4;
  const sum = [0, 0, 0];
  let cnt = 0;
  for (let y = Math.max(0, by0 - pad); y < Math.min(h, by1 + pad); y++)
    for (let x = Math.max(0, bx0 - pad); x < Math.min(w, bx1 + pad); x++) {
      const p = y * w + x;
      if (mask[p] > 0.03 || map[p] > 0.05) continue;
      const i = p * 4;
      if (base.data[i + 3] < 245 || v.data[i + 3] < 245) continue;
      for (let c = 0; c < 3; c++) sum[c] += v.data[i + c] - base.data[i + c];
      cnt++;
    }
  const off = sum.map((s) => (cnt > 50 ? Math.max(-30, Math.min(30, s / cnt)) : 0));
  const pw = box[2] - box[0];
  const ph = box[3] - box[1];
  const data = new Uint8ClampedArray(pw * ph * 4);
  for (let y = 0; y < ph; y++)
    for (let x = 0; x < pw; x++) {
      const p = (y + box[1]) * w + (x + box[0]);
      const i = p * 4;
      const o = (y * pw + x) * 4;
      data[o] = v.data[i] - off[0];
      data[o + 1] = v.data[i + 1] - off[1];
      data[o + 2] = v.data[i + 2] - off[2];
      data[o + 3] = Math.round(mask[p] * v.data[i + 3]);
    }
  return { box, patch: { data, width: pw, height: ph }, fraction, shift };
}

/** Variação com média e desvio de cada canal iguais aos do neutro (onde os dois são opacos). */
export function matchColors(base: Rgba, variant: Rgba): Rgba {
  const n = base.width * base.height;
  const sb = [0, 0, 0];
  const sv = [0, 0, 0];
  const qb = [0, 0, 0];
  const qv = [0, 0, 0];
  let cnt = 0;
  for (let p = 0; p < n; p += 2) {
    const i = p * 4;
    if (base.data[i + 3] < 250 || variant.data[i + 3] < 250) continue;
    for (let c = 0; c < 3; c++) {
      sb[c] += base.data[i + c];
      sv[c] += variant.data[i + c];
      qb[c] += base.data[i + c] ** 2;
      qv[c] += variant.data[i + c] ** 2;
    }
    cnt++;
  }
  if (cnt < 100) return variant;
  const gain = [0, 1, 2].map((c) => {
    const vb = Math.sqrt(Math.max(1, qb[c] / cnt - (sb[c] / cnt) ** 2));
    const vv = Math.sqrt(Math.max(1, qv[c] / cnt - (sv[c] / cnt) ** 2));
    return Math.min(1.25, Math.max(0.8, vb / vv));
  });
  const out = new Uint8ClampedArray(variant.data);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    for (let c = 0; c < 3; c++) out[i + c] = (variant.data[i + c] - sv[c] / cnt) * gain[c] + sb[c] / cnt;
  }
  return { data: out, width: variant.width, height: variant.height };
}

/** Compõe um recorte sobre o retrato (prévia, testes e conferência). */
export function compositePatch(base: Rgba, patch: Rgba, box: KitBox): Rgba {
  const out = new Uint8ClampedArray(base.data);
  for (let y = 0; y < patch.height; y++)
    for (let x = 0; x < patch.width; x++) {
      const bx = x + box[0];
      const by = y + box[1];
      if (bx < 0 || by < 0 || bx >= base.width || by >= base.height) continue;
      const o = (by * base.width + bx) * 4;
      const i = (y * patch.width + x) * 4;
      const a = patch.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) out[o + c] = patch.data[i + c] * a + out[o + c] * (1 - a);
      out[o + 3] = Math.max(out[o + 3], patch.data[i + 3]);
    }
  return { data: out, width: base.width, height: base.height };
}

/** Une caixas e cresce `pad` px (limitado ao retrato). */
export function unionBox(boxes: KitBox[], pad: number, size: number): KitBox | null {
  if (!boxes.length) return null;
  return [
    Math.max(0, Math.min(...boxes.map((b) => b[0])) - pad),
    Math.max(0, Math.min(...boxes.map((b) => b[1])) - pad),
    Math.min(size, Math.max(...boxes.map((b) => b[2])) + pad),
    Math.min(size, Math.max(...boxes.map((b) => b[3])) + pad),
  ];
}

/** Tipo de personagem para os prompts do kit (gente, bicho/mascote ou objeto animado). */
export function faceKitKind(config: { style?: string; parts?: Record<string, string> }, portraitStyle?: string): FaceKitKind {
  if (portraitStyle !== "mascote" && config.style !== "mascote") return "humano";
  return isFoodSpecies(config.parts?.especie) ? "objeto" : "mascote";
}
