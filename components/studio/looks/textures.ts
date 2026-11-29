// Texturas procedurais dos estilos (grão, fibras de papel, pó de giz, retícula de meio-tom) e o duotone da
// foto, geradas num <canvas> no navegador — sem asset externo, sem licença a conferir. Tudo semeado e em
// cache: o editor, a exportação, o render no servidor e o Reel recebem o MESMO pixel, sem espera
// (síncrono: a exportação pinta logo depois do flushSync).
import { rng, type TextureKey } from "../../../convex/lib/looks";

const TILE = 512;
const cache = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

const canvasOf = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

function rgba(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Grão fino (ruído de filme/papel): pixels com alfa aleatório, ladrilhável. */
function grain(color: string, seed: number) {
  const c = canvasOf(TILE, TILE);
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(TILE, TILE);
  const [r, g, b] = rgba(color);
  const rand = rng(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rand();
    img.data[i] = r;
    img.data[i + 1] = g;
    img.data[i + 2] = b;
    // Distribuição puxada para o zero: muitos pontos quase invisíveis, poucos mais fortes.
    img.data[i + 3] = Math.round(v * v * v * 255);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Fibras de papel: traços curtos e finos em ângulos variados + manchas suaves, ladrilhável. */
function fibers(color: string, seed: number) {
  const c = canvasOf(TILE, TILE);
  const ctx = c.getContext("2d")!;
  const rand = rng(seed);
  const [r, g, b] = rgba(color);
  for (let i = 0; i < 14; i++) {
    const x = rand() * TILE;
    const y = rand() * TILE;
    const rad = 40 + rand() * 120;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(${r},${g},${b},${0.08 + rand() * 0.1})`);
    grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, TILE, TILE);
  }
  ctx.lineCap = "round";
  for (let i = 0; i < 520; i++) {
    const x = rand() * TILE;
    const y = rand() * TILE;
    const a = rand() * Math.PI * 2;
    const len = 4 + rand() * 18;
    ctx.strokeStyle = `rgba(${r},${g},${b},${0.15 + rand() * 0.45})`;
    ctx.lineWidth = 0.5 + rand() * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a + 0.6) * len * 0.5, y + Math.sin(a + 0.6) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  return c;
}

/** Pó de giz: borrões grandes e passadas de apagador (horizontais), em meia resolução. */
function chalk(w: number, h: number, color: string, seed: number) {
  const c = canvasOf(w / 2, h / 2);
  const ctx = c.getContext("2d")!;
  const rand = rng(seed);
  const [r, g, b] = rgba(color);
  for (let i = 0; i < 26; i++) {
    const x = rand() * c.width;
    const y = rand() * c.height;
    const rad = 30 + rand() * 160;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(${r},${g},${b},${0.12 + rand() * 0.22})`);
    grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  for (let i = 0; i < 9; i++) {
    const y = rand() * c.height;
    const x = rand() * c.width * 0.6;
    ctx.fillStyle = `rgba(${r},${g},${b},${0.05 + rand() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(x + 120, y, 80 + rand() * 200, 10 + rand() * 22, (rand() - 0.5) * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < img.data.length; i += 4) if (rand() < 0.12) img.data[i] = Math.min(255, img.data[i] + 40 * rand());
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Retícula de meio-tom em 45°: pontos crescem na diagonal (do topo-esquerdo ao canto de baixo). */
function halftone(w: number, h: number, color: string) {
  const c = canvasOf(w, h);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = color;
  const step = Math.max(14, Math.round(w / 46));
  const diag = w + h;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(Math.PI / 4);
  const R = Math.hypot(w, h) / 2 + step;
  for (let y = -R; y < R; y += step)
    for (let x = -R; x < R; x += step) {
      // Volta para as coordenadas do slide para saber o "peso" do ponto.
      const ax = (x - y) * Math.SQRT1_2 + w / 2;
      const ay = (x + y) * Math.SQRT1_2 + h / 2;
      if (ax < -step || ay < -step || ax > w + step || ay > h + step) continue;
      const t = Math.min(1, Math.max(0, (ax + ay) / diag - 0.35) / 0.65);
      const rad = step * 0.5 * Math.pow(t, 1.4);
      if (rad < 0.6) continue;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  ctx.restore();
  return c;
}

export type TextureCanvas = { canvas: HTMLCanvasElement; tile: boolean };

/** Textura pronta (em cache). Ladrilháveis voltam com `tile: true` (o desenhista repete). */
export function textureCanvas(tex: TextureKey, w: number, h: number, color: string, seed: number): TextureCanvas {
  const tile = tex === "grao" || tex === "fibras";
  const key = tile ? `${tex}:${color}:${seed}` : `${tex}:${Math.round(w)}x${Math.round(h)}:${color}:${seed}`;
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = tex === "grao" ? grain(color, seed) : tex === "fibras" ? fibers(color, seed) : tex === "giz" ? chalk(w, h, color, seed) : halftone(w, h, color);
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
    cache.set(key, canvas);
  }
  return { canvas, tile };
}

/** A mesma textura como data URL (Reel: <Img>). */
export function textureUrl(tex: TextureKey, w: number, h: number, color: string, seed: number): string {
  const { canvas } = textureCanvas(tex, w, h, color, seed);
  const key = `${tex}:${canvas.width}x${canvas.height}:${color}:${seed}`;
  let url = urls.get(key);
  if (!url) {
    url = canvas.toDataURL("image/png");
    if (urls.size > 40) urls.delete(urls.keys().next().value!);
    urls.set(key, url);
  }
  return url;
}

const duo = new WeakMap<object, Map<string, HTMLCanvasElement>>();

/** Foto em duas cores (tinta escura → papel), com curva de contraste: a "chapa" da risografia. */
export function duotone(src: HTMLImageElement | HTMLCanvasElement, dark: string, light: string): HTMLCanvasElement {
  const key = `${dark}:${light}`;
  const hit = duo.get(src)?.get(key);
  if (hit) return hit;
  const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
  const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
  const scale = Math.min(1, 1200 / Math.max(sw, sh));
  const c = canvasOf(sw * scale, sh * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const [dr, dg, db] = rgba(dark);
  const [lr, lg, lb] = rgba(light);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let t = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    t = Math.min(1, Math.max(0, (t - 0.12) / 0.8));
    t = t * t * (3 - 2 * t);
    d[i] = dr + (lr - dr) * t;
    d[i + 1] = dg + (lg - dg) * t;
    d[i + 2] = db + (lb - db) * t;
  }
  ctx.putImageData(img, 0, 0);
  const map = duo.get(src) ?? new Map<string, HTMLCanvasElement>();
  map.set(key, c);
  duo.set(src, map);
  return c;
}

/** Duotone como data URL (Reel com foto). */
export function duotoneUrl(src: HTMLImageElement, dark: string, light: string): string {
  return duotone(src, dark, light).toDataURL("image/jpeg", 0.9);
}
