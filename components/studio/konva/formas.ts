// Desenho das formas da direção de arte: papel rasgado, fita, arco, raios, traço à mão. Tudo em px da caixa
// da forma (0,0 = canto) e sorteado por semente: prévia, editor e servidor saem iguais.
import { mulberry } from "./acaso";
import type { Padrao, ShapeKind, Textura } from "@/convex/lib/slides";

export type Caneta = {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(a: number, b: number, x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number): void;
  arc(x: number, y: number, r: number, a: number, b: number, anti?: boolean): void;
  closePath(): void;
};

const pontos = (c: Caneta, ps: number[], fecha = true) => {
  c.moveTo(ps[0], ps[1]);
  for (let i = 2; i < ps.length; i += 2) c.lineTo(ps[i], ps[i + 1]);
  if (fecha) c.closePath();
};

/** Beirada de papel rasgado: ondas largas com fiapo miúdo por cima, nunca serrilhado regular. */
function rasgo(n: number, r: () => number, forca: number): number[] {
  const fases = [r() * 6, r() * 6, r() * 6];
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const larga = Math.sin(t * 7 + fases[0]) * 0.45 + Math.sin(t * 17 + fases[1]) * 0.3 + Math.sin(t * 41 + fases[2]) * 0.15;
    return (larga + (r() - 0.5) * 0.55) * forca;
  });
}

/** Contorno de papel rasgado dentro da caixa. `sobra` desloca a beirada para fora (a fibra branca do papel). */
export function rasgado(w: number, h: number, semente: number, sobra = 0): number[] {
  const r = mulberry(semente);
  const passo = 9;
  const f = Math.min(13, Math.min(w, h) * 0.05);
  const [nx, ny] = [Math.max(6, Math.round(w / passo)), Math.max(6, Math.round(h / passo))];
  const [c, d, b, e] = [rasgo(nx, r, f), rasgo(ny, r, f * 0.6), rasgo(nx, r, f), rasgo(ny, r, f * 0.6)];
  const out: number[] = [];
  for (let i = 0; i <= nx; i++) out.push((w * i) / nx, c[i] + f - sobra);
  for (let i = 1; i < ny; i++) out.push(w + d[i] - f * 0.6 + sobra, (h * i) / ny);
  for (let i = nx; i >= 0; i--) out.push((w * i) / nx, h + b[i] - f + sobra);
  for (let i = ny - 1; i > 0; i--) out.push(e[i] + f * 0.6 - sobra, (h * i) / ny);
  return out;
}

/** Traço de caneta: começa fino, engrossa no meio, treme e termina afinando. Devolve o polígono cheio. */
export function pincelada(xs: Array<[number, number]>, espessura: number, semente: number): number[] {
  const r = mulberry(semente);
  const n = xs.length;
  const [f1, f2] = [r() * 6, r() * 6];
  const cima: number[] = [];
  const baixo: number[] = [];
  xs.forEach(([x, y], i) => {
    const [a, b] = [xs[Math.max(0, i - 1)], xs[Math.min(n - 1, i + 1)]];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
    const t = i / (n - 1);
    const ponta = Math.min(1, 0.35 + Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.06)) * 0.85);
    const e = (espessura / 2) * ponta * (1 + 0.16 * Math.sin(t * 13 + f1) + 0.1 * Math.sin(t * 29 + f2));
    cima.push(x + Math.cos(ang) * e, y + Math.sin(ang) * e);
    baixo.unshift(x - Math.cos(ang) * e, y - Math.sin(ang) * e);
  });
  return [...cima, ...baixo];
}

/** Linha à mão de (0,y) a (w,y): sobe de leve, com a curva que o pulso faz. */
export function linhaAMao(w: number, amplitude: number, semente: number): Array<[number, number]> {
  const r = mulberry(semente);
  const [a, b, c] = [r() * 6, 0.5 + r() * 0.5, (r() - 0.35) * 1.2];
  const n = 42;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [w * t, (Math.sin(t * Math.PI * b + a * 0.2) * 0.9 + Math.sin(t * 9 + a) * 0.22 - t * c) * amplitude] as [number, number];
  });
}

/** Volta à mão em torno da caixa: quase uma elipse, passa do ponto de partida e não fecha certinho. */
export function voltaAMao(w: number, h: number, semente: number): Array<[number, number]> {
  const r = mulberry(semente);
  const ini = -2.5 + r() * 0.5;
  const [f, cresce] = [r() * 6, 0.05 + r() * 0.05];
  const n = 84;
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const a = ini + t * Math.PI * 2 * 1.1;
    const k = 1 - cresce + t * cresce * 2 + 0.022 * Math.sin(a * 2 + f);
    // Superelipse: abraça a palavra sem cortar os cantos.
    const [cs, sn] = [Math.cos(a), Math.sin(a)];
    const p = 0.74;
    return [w / 2 + (Math.sign(cs) * Math.abs(cs) ** p * w * k) / 2, h / 2 + (Math.sign(sn) * Math.abs(sn) ** p * h * k) / 2] as [number, number];
  });
  // O traço abre enquanto gira: de volta ao centro, para sobrar igual à esquerda e à direita.
  const xs = pts.map(([x]) => x);
  const [a, b] = [Math.min(...xs), Math.max(...xs)];
  return pts.map(([x, y]) => [((x - a) / (b - a)) * w, y]);
}

/** Seta à mão da esquerda para a direita, com barriga. */
export function setaAMao(w: number, h: number, semente: number, e: number): number[][] {
  const r = mulberry(semente);
  const barriga = h * (0.75 + r() * 0.2);
  const corpo = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    return [w * t * 0.97, (1 - t) ** 2 * h * 0.35 + 2 * (1 - t) * t * (h * 0.5 - barriga) + t * t * h * 0.55 + Math.sin(t * 8) * e * 0.25] as [number, number];
  });
  const [x, y] = corpo[40];
  const [ax, ay] = corpo[35];
  const ang = Math.atan2(y - ay, x - ax);
  const L = Math.min(w, h * 2) * 0.24 + e * 2;
  const perna = (d: number, k: number) =>
    Array.from({ length: 12 }, (_, i) => {
      const t = i / 11;
      return [x + Math.cos(ang + d) * L * k * t, y + Math.sin(ang + d) * L * k * t + Math.sin(t * 3) * e * 0.4] as [number, number];
    });
  return [pincelada(corpo, e, semente), pincelada(perna(Math.PI * 0.8, 1), e, semente + 1), pincelada(perna(-Math.PI * 0.83, 0.9), e, semente + 2)];
}

/** Caminho da forma dentro de uma caixa w×h. As formas antigas continuam desenhadas no próprio Konva. */
export function caminho(c: Caneta, forma: ShapeKind, w: number, h: number, semente = 1): void {
  switch (forma) {
    case "rasgado":
      return pontos(c, rasgado(w, h, semente));
    case "fita": {
      const r = mulberry(semente);
      const n = Math.max(4, Math.round(h / 11));
      const d = Math.min(7, h * 0.12);
      const lado = (x: number, s: number) => Array.from({ length: n + 1 }, (_, i) => [x + (i % 2 ? s * d * (0.7 + r() * 0.5) : 0), (h * i) / n]);
      return pontos(c, [...lado(w, -1).flat(), ...lado(0, 1).reverse().flat()]);
    }
    case "arco": {
      const raio = Math.min(w / 2, h);
      c.moveTo(0, h);
      c.lineTo(0, raio);
      c.arc(w / 2, raio, w / 2, Math.PI, 0);
      c.lineTo(w, h);
      return c.closePath();
    }
    case "raios": {
      const n = 18;
      const R = Math.hypot(w, h);
      const giro = mulberry(semente)() * 0.2;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + giro;
        c.moveTo(w / 2, h / 2);
        c.lineTo(w / 2 + Math.cos(a) * R, h / 2 + Math.sin(a) * R);
        c.lineTo(w / 2 + Math.cos(a + Math.PI / n) * R, h / 2 + Math.sin(a + Math.PI / n) * R);
        c.closePath();
      }
      return;
    }
    case "onda": {
      const n = Math.max(2, Math.round(w / 260));
      const a = Math.min(h * 0.22, 46);
      const fase = (semente % 2) * Math.PI;
      const y = (t: number, base: number) => base + Math.sin(t * Math.PI * 2 * (n / 2) + fase) * a;
      const m = 60;
      const cima = Array.from({ length: m + 1 }, (_, i) => [(w * i) / m, y(i / m, a)]);
      const baixo = Array.from({ length: m + 1 }, (_, i) => [w - (w * i) / m, y(1 - i / m, h - a)]);
      return pontos(c, [...cima, ...baixo].flat());
    }
    case "flor": {
      // Beirada de bolacha: gomos redondos.
      const n = 14;
      const m = n * 12;
      const ps: number[] = [];
      for (let i = 0; i < m; i++) {
        const a = (i / m) * Math.PI * 2;
        const k = 0.93 + 0.07 * Math.abs(Math.cos((a * n) / 2)) ** 0.7;
        ps.push(w / 2 + (Math.cos(a) * w * k) / 2, h / 2 + (Math.sin(a) * h * k) / 2);
      }
      return pontos(c, ps);
    }
    case "bilhete": {
      const r = Math.min(h * 0.16, w * 0.06);
      c.moveTo(0, 0);
      c.lineTo(w, 0);
      c.lineTo(w, h / 2 - r);
      c.arc(w, h / 2, r, -Math.PI / 2, Math.PI / 2, true);
      c.lineTo(w, h);
      c.lineTo(0, h);
      c.lineTo(0, h / 2 + r);
      c.arc(0, h / 2, r, Math.PI / 2, -Math.PI / 2, true);
      return c.closePath();
    }
    case "traco":
      return pontos(c, pincelada(linhaAMao(w, h * 0.35, semente).map(([x, y]) => [x, y + h / 2]), Math.max(5, h * 0.3), semente));
    case "seta":
      return setaAMao(w, h, semente, Math.max(6, Math.min(w, h) * 0.11)).forEach((p) => pontos(c, p));
    case "volta":
      return pontos(c, pincelada(voltaAMao(w, h, semente), Math.max(5, Math.min(w, h) * 0.035), semente));
    case "brilho": {
      const [x, y] = [w / 2, h / 2];
      const k = 0.1;
      c.moveTo(x, 0);
      c.quadraticCurveTo(x + w * k, y - h * k, w, y);
      c.quadraticCurveTo(x + w * k, y + h * k, x, h);
      c.quadraticCurveTo(x - w * k, y + h * k, 0, y);
      c.quadraticCurveTo(x - w * k, y - h * k, x, 0);
      return c.closePath();
    }
    case "circulo":
    case "selo":
    case "faixa":
    case "retangulo":
      return pontos(c, [0, 0, w, 0, w, h, 0, h]);
  }
}

// ---------- texturas e estampas (azulejos repetidos, guardados) ----------

const guardadas = new Map<string, HTMLCanvasElement>();
function azulejo(chave: string, lado: number, desenha: (g: CanvasRenderingContext2D, n: number) => void): HTMLCanvasElement {
  const pronto = guardadas.get(chave);
  if (pronto) return pronto;
  const c = document.createElement("canvas");
  c.width = c.height = Math.max(2, Math.round(lado));
  const g = c.getContext("2d");
  if (g) desenha(g, c.width);
  guardadas.set(chave, c);
  return c;
}

/** Grão fino ou fibra de papel: pontos escuros e claros com pouca opacidade, por cima da cor. */
export const texturaDe = (t: Textura) =>
  azulejo(`tex:${t}`, 512, (g, n) => {
    const r = mulberry(t === "papel" ? 41 : 97);
    const img = g.createImageData(n, n);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r();
      const claro = v > 0.5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = claro ? 255 : 30;
      img.data[i + 3] = Math.abs(v - 0.5) * (t === "papel" ? 30 : 58);
    }
    g.putImageData(img, 0, 0);
    if (t !== "papel") return;
    g.lineCap = "round";
    for (let i = 0; i < 260; i++) {
      const [x, y, a, l] = [r() * n, r() * n, r() * Math.PI, 8 + r() * 26];
      g.strokeStyle = r() > 0.45 ? "rgba(90,66,40,0.07)" : "rgba(255,255,255,0.1)";
      g.lineWidth = 0.6 + r() * 1.1;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 6, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
  });

export function estampaDe(p: Padrao, W: number): HTMLCanvasElement {
  const passo = Math.max(4, Math.round((p.passo ?? 0.04) * W));
  return azulejo(`pad:${p.tipo}:${p.cor}:${passo}`, passo * (p.tipo === "bolinhas" || p.tipo === "xadrez" ? 2 : 1), (g, n) => {
    g.fillStyle = g.strokeStyle = p.cor;
    const meio = n / 2;
    if (p.tipo === "bolinhas")
      for (const [x, y] of [[meio / 2, meio / 2], [meio * 1.5, meio * 1.5]]) {
        g.beginPath();
        g.arc(x, y, n * 0.11, 0, Math.PI * 2);
        g.fill();
      }
    else if (p.tipo === "xadrez") {
      g.fillRect(0, 0, meio, meio);
      g.fillRect(meio, meio, meio, meio);
    } else if (p.tipo === "listras") g.fillRect(0, 0, n / 2, n);
    else {
      g.lineWidth = Math.max(1, n * 0.03);
      g.beginPath();
      g.moveTo(0, n - 1);
      g.lineTo(n, n - 1);
      if (p.tipo === "grade") {
        g.moveTo(n - 1, 0);
        g.lineTo(n - 1, n);
      }
      g.stroke();
    }
  });
}
