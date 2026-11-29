// Retrato de estúdio do personagem (frente D4): processamento de imagem em código puro, sem I/O e sem
// dependências (roda no runtime padrão do Convex, no navegador e no vitest). Entrada/saída: RGBA 8 bits.
//   1. `mergeChanged`: as expressões são edições do retrato neutro; só a região que mudou (o rosto) entra,
//      o resto vem do neutro — os quadros ficam alinhados ao pixel e a troca no Reel não treme.
//   2. `chromaKey`: tira o fundo chapado (verde ou magenta) pela distância de croma (Cb/Cr) à cor amostrada
//      na borda, com rampa suave, despill e borda suavizada.
//   3. `framePortrait`: recorta/escala todos para o mesmo enquadramento (topo da cabeça e centro do rosto).

export type Rgba = { data: Uint8ClampedArray; width: number; height: number };

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Croma (Cb, Cr) BT.601 de um pixel. */
function cbcr(r: number, g: number, b: number): [number, number] {
  return [-0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b];
}

/** Cor do fundo: mediana dos pixels da borda (topo e laterais; a base costuma ter o corpo cortado). */
export function sampleKey(img: Rgba): [number, number, number] {
  const { data, width, height } = img;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const push = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    rs.push(data[i]);
    gs.push(data[i + 1]);
    bs.push(data[i + 2]);
  };
  const step = Math.max(1, Math.floor(Math.min(width, height) / 128));
  for (let x = 0; x < width; x += step) {
    push(x, 0);
    push(x, 1);
  }
  for (let y = 0; y < Math.floor(height * 0.6); y += step) {
    push(0, y);
    push(1, y);
    push(width - 1, y);
    push(width - 2, y);
  }
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

export type KeyOptions = {
  /** Cor do fundo; sem ela, amostrada da borda. */
  key?: [number, number, number];
  /** Distância de croma (0..~180) abaixo da qual é fundo puro e acima da qual é opaco. */
  inner?: number;
  outer?: number;
};

/**
 * Recorte por chroma key. Alpha = rampa suave da distância de croma ao fundo (fundo → 0, personagem → 255),
 * despill (o canal dominante do fundo não passa dos outros dois na borda) e 1 passada de suavização do alpha
 * só na borda (mata o serrilhado do JPEG sem borrar o interior).
 */
export function chromaKey(img: Rgba, opts: KeyOptions = {}): Rgba {
  const { width, height, data } = img;
  const key = opts.key ?? sampleKey(img);
  const [kcb, kcr] = cbcr(key[0], key[1], key[2]);
  const kmag = Math.hypot(kcb, kcr) || 1;
  const inner = opts.inner ?? kmag * 0.4;
  const outer = opts.outer ?? kmag * 0.7;
  // Canal dominante do fundo (verde → 1; magenta → 0 e 2; azul → 2).
  const greenKey = key[1] >= key[0] && key[1] >= key[2];
  const n = width * height;
  const alpha = new Float32Array(n);
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const [cb, cr] = cbcr(r, g, b);
    const d = Math.hypot(cb - kcb, cr - kcr);
    let a = d <= inner ? 0 : d >= outer ? 1 : (d - inner) / (outer - inner);
    a = a * a * (3 - 2 * a); // smoothstep
    alpha[p] = a * (data[i + 3] / 255);
    // Despill: tira o vazamento do fundo (reflexo verde no cabelo, na pele e na borda).
    let nr = r;
    let ng = g;
    let nb = b;
    // Borda (semitransparente): desmistura a cor do fundo — C = a·F + (1−a)·K ⇒ F = (C − (1−a)·K) / a.
    if (a > 0.04 && a < 1) {
      nr = clamp255((r - (1 - a) * key[0]) / a);
      ng = clamp255((g - (1 - a) * key[1]) / a);
      nb = clamp255((b - (1 - a) * key[2]) / a);
    }
    if (greenKey) {
      // Verde nunca acima do maior dos outros dois (o personagem não tem verde: o prompt proíbe).
      ng = Math.min(ng, Math.max(nr, nb));
    } else if (a < 1) {
      // Fundo magenta: só na borda, tira o excesso comum de vermelho e azul sobre o verde.
      const spill = Math.min(nr, nb) - ng;
      if (spill > 0) {
        nr -= spill;
        nb -= spill;
      }
    }
    out[i] = nr;
    out[i + 1] = clamp255(ng);
    out[i + 2] = nb;
  }
  // Perto do contorno (luz de recorte no cabelo e nos ombros), o reflexo do verde é mais forte e o limite
  // "max(R,B)" deixa um tom oliva: lá o verde vai até a média de R e B (no miolo, preserva amarelos/dourados).
  if (greenKey) {
    const near = boxBlur(alpha, width, height, Math.max(2, Math.round(width / 160)));
    for (let p = 0; p < n; p++) {
      const w = Math.min(1, (1 - near[p]) * 3);
      if (w <= 0 || alpha[p] <= 0) continue;
      const i = p * 4;
      const r = out[i];
      const b = out[i + 2];
      const limit = Math.max(r, b) - (Math.max(r, b) - (r + b) / 2) * w;
      if (out[i + 1] > limit) out[i + 1] = limit;
    }
  }
  // Pixels bem transparentes da borda: a desmistura amplifica o ruído do JPEG (pontinhos rosa/verdes).
  // Puxa a cor para o cinza de mesma luminância — no contorno fino só a luz importa.
  for (let p = 0; p < n; p++) {
    const a = alpha[p];
    if (a <= 0 || a >= 0.6) continue;
    const i = p * 4;
    const t = 1 - a / 0.6;
    const yv = 0.299 * out[i] + 0.587 * out[i + 1] + 0.114 * out[i + 2];
    out[i] += (yv - out[i]) * t;
    out[i + 1] += (yv - out[i + 1]) * t;
    out[i + 2] += (yv - out[i + 2]) * t;
  }
  // Suaviza o alpha só onde ele muda (borda): média 3x3.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = alpha[p];
      let edge = false;
      let sum = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          const v = alpha[yy * width + xx];
          if (Math.abs(v - a) > 0.02) edge = true;
          sum += v;
          cnt++;
        }
      }
      out[p * 4 + 3] = Math.round((edge ? sum / cnt : a) * 255);
    }
  }
  return { data: out, width, height };
}

/**
 * Junta uma variação (edição do neutro) com o neutro: onde a diferença (borrada) passa do limiar, vale a
 * variação; no resto, o neutro. Máscara com borda suave (rampa), dilatada para pegar a pele em volta da boca/olhos.
 * Variação de tamanho diferente: devolve a própria variação.
 */
export function mergeChanged(base: Rgba, variant: Rgba, opts: { threshold?: number; radius?: number } = {}): Rgba {
  const { width, height } = base;
  if (variant.width !== width || variant.height !== height) return variant;
  const threshold = opts.threshold ?? 22;
  const radius = opts.radius ?? Math.max(2, Math.round(width / 96));
  const n = width * height;
  const diff = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    diff[p] =
      (Math.abs(base.data[i] - variant.data[i]) + Math.abs(base.data[i + 1] - variant.data[i + 1]) + Math.abs(base.data[i + 2] - variant.data[i + 2])) / 3;
  }
  // Borra (caixa separável) para que o ruído do JPEG não vire máscara e a borda fique suave.
  const blurred = boxBlur(diff, width, height, radius);
  const mask = new Float32Array(n);
  for (let p = 0; p < n; p++) mask[p] = blurred[p] >= threshold ? 1 : blurred[p] <= threshold * 0.4 ? 0 : (blurred[p] - threshold * 0.4) / (threshold * 0.6);
  // Dilata e suaviza: rampa larga na borda da máscara.
  const soft = boxBlur(dilate(mask, width, height, radius * 2), width, height, radius * 2);
  const out = new Uint8ClampedArray(n * 4);
  for (let p = 0; p < n; p++) {
    const m = Math.min(1, soft[p] * 1.6);
    const i = p * 4;
    for (let c = 0; c < 4; c++) out[i + c] = base.data[i + c] * (1 - m) + variant.data[i + c] * m;
  }
  return { data: out, width, height };
}

/** Fração da imagem que a variação mudou (diagnóstico: > ~0,35 = a edição mexeu no quadro inteiro). */
export function changedFraction(base: Rgba, variant: Rgba, threshold = 22): number {
  if (variant.width !== base.width || variant.height !== base.height) return 1;
  const n = base.width * base.height;
  const diff = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    diff[p] = (Math.abs(base.data[i] - variant.data[i]) + Math.abs(base.data[i + 1] - variant.data[i + 1]) + Math.abs(base.data[i + 2] - variant.data[i + 2])) / 3;
  }
  const b = boxBlur(diff, base.width, base.height, Math.max(2, Math.round(base.width / 96)));
  let c = 0;
  for (let p = 0; p < n; p++) if (b[p] >= threshold) c++;
  return c / n;
}

export function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    const row = y * w;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / win;
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / win;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

export function dilate(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) if (src[y * w + k] > m) m = src[y * w + k];
      tmp[y * w + x] = m;
    }
  for (let x = 0; x < w; x++)
    for (let y = 0; y < h; y++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) if (tmp[k * w + x] > m) m = tmp[k * w + x];
      out[y * w + x] = m;
    }
  return out;
}

/** Caixa do personagem (alpha ≥ 50%) e o centro horizontal da cabeça (faixa de cima da silhueta). */
export function figureBox(img: Rgba): { top: number; bottom: number; left: number; right: number; headCx: number } | null {
  const { data, width, height } = img;
  let top = -1;
  let bottom = -1;
  let left = width;
  let right = -1;
  // Linha conta como "do personagem" com uma fração mínima de pixels opacos (ignora poeira do recorte).
  const minRun = Math.max(2, Math.round(width / 256));
  for (let y = 0; y < height; y++) {
    let cnt = 0;
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] >= 128) {
        cnt++;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    if (cnt >= minRun) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  if (top < 0) return null;
  // Cabeça: 18% de cima da silhueta.
  const headEnd = Math.min(height, top + Math.round((bottom - top) * 0.18));
  let sx = 0;
  let c = 0;
  for (let y = top; y < headEnd; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] >= 128) {
        sx += x;
        c++;
      }
  return { top, bottom, left, right, headCx: c ? sx / c : (left + right) / 2 };
}

/** Enquadramento padrão do retrato (fração do lado do quadrado de saída). */
export const PORTRAIT_FRAME = { headTop: 0.06, size: 1024 } as const;

/**
 * Retângulo de recorte (no espaço da imagem de origem) que põe o topo da cabeça a `headTop` do alto e a
 * cabeça no centro horizontal, num quadrado que vai até a base da imagem (o corpo sai pela borda de baixo).
 */
export function portraitCrop(box: { top: number; headCx: number }, width: number, height: number, headTop: number = PORTRAIT_FRAME.headTop) {
  // Lado L: topo da cabeça em headTop*L e base do quadrado na base da imagem → L*(1-headTop) = height - top.
  const side = Math.max(16, Math.round((height - box.top) / (1 - headTop)));
  const y = height - side;
  const x = Math.round(box.headCx - side / 2);
  return { x, y, side };
}

/**
 * Recorta e escala para um quadrado `size` (bilinear). Fora da imagem fica transparente — exceto na base,
 * onde o corpo continua (repete a última linha) para não aparecer um corte reto acima da borda.
 */
export function cropResize(img: Rgba, rect: { x: number; y: number; side: number }, size: number): Rgba {
  const { data, width, height } = img;
  const out = new Uint8ClampedArray(size * size * 4);
  const s = rect.side / size;
  for (let oy = 0; oy < size; oy++) {
    const sy = rect.y + (oy + 0.5) * s - 0.5;
    for (let ox = 0; ox < size; ox++) {
      const sx = rect.x + (ox + 0.5) * s - 0.5;
      const o = (oy * size + ox) * 4;
      if (sx < -0.5 || sx > width - 0.5 || sy < -0.5) continue;
      const yy = Math.min(height - 1, Math.max(0, sy));
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(sx)));
      const y0 = Math.floor(yy);
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = Math.min(1, Math.max(0, sx - x0));
      const fy = yy - y0;
      // Bilinear com alpha pré-multiplicado (sem halo escuro na borda).
      let ar = 0;
      let ag = 0;
      let ab = 0;
      let aa = 0;
      const taps: Array<[number, number]> = [
        [y0 * width + x0, (1 - fx) * (1 - fy)],
        [y0 * width + x1, fx * (1 - fy)],
        [y1 * width + x0, (1 - fx) * fy],
        [y1 * width + x1, fx * fy],
      ];
      for (const [p, wgt] of taps) {
        const a = (data[p * 4 + 3] / 255) * wgt;
        ar += data[p * 4] * a;
        ag += data[p * 4 + 1] * a;
        ab += data[p * 4 + 2] * a;
        aa += a;
      }
      if (aa > 0) {
        out[o] = ar / aa;
        out[o + 1] = ag / aa;
        out[o + 2] = ab / aa;
        out[o + 3] = aa * 255;
      }
    }
  }
  return { data: out, width: size, height: size };
}

/** Pipeline completo: [neutro, ...variações] crus → recortados, alinhados e no enquadramento padrão. */
export function processPortraitSet(raw: Rgba[], size: number = PORTRAIT_FRAME.size): Rgba[] {
  if (!raw.length) return [];
  const base = raw[0];
  const key = sampleKey(base);
  const merged = [base, ...raw.slice(1).map((v) => mergeChanged(base, v))];
  const keyed = merged.map((m) => chromaKey(m, { key }));
  const box = figureBox(keyed[0]);
  if (!box) return keyed;
  const rect = portraitCrop(box, base.width, base.height);
  return keyed.map((k) => cropResize(k, rect, size));
}
