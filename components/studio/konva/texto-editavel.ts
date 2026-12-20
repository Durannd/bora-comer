// Contas de quem muda o texto em cima da foto: onde está a letra na tela, qual texto o dedo quis e como a
// frase nova cabe no lugar da antiga. Puro (a medida vem de fora). Testado em tests/texto-na-foto.test.ts.
import { realcesValidos } from "../../../convex/lib/realce";
import { balanceLines } from "../../../convex/lib/reelStyle";
import { isText, LINE_HEIGHT, SIZE_RANGE, type Layer, type Slide, type TextLayer } from "../../../convex/lib/slides";
import type { TextMetrics } from "./slide-stage";

export type Retangulo = { x: number; y: number; w: number; h: number };

/** Número da foto ("2/6", "02") não é texto para corrigir. */
export const podeMexer = (l: Layer): l is TextLayer => isText(l) && Boolean(l.text.trim()) && l.role !== "numero" && !/^\d+\/\d+$/.test(l.text.trim());

const emUmaLinha = (t: string) => t.trim().split(/\s+/).join(" ");

/** O texto como a pessoa escreveu: a quebra que o desenho pôs sozinho não aparece no campo. */
export const textoDoCampo = (l: TextLayer) => (l.estilo || l.role === "titulo" || l.role === "corpo" || l.role === "cta" ? emUmaLinha(l.text) : l.text.trim());

/** Retângulo da letra dentro da caixa do texto, em px do desenho (1080 de largura). */
export function areaDaLetra(m: TextMetrics, l: Pick<TextLayer, "align" | "anel">): Retangulo {
  if (l.anel || !m.lines.length) return { x: 0, y: 0, w: m.boxW, h: m.height };
  if (m.rico?.linhas.length) {
    const ls = m.rico.linhas;
    const x = Math.min(...ls.map((r) => r.x));
    const y = Math.min(...ls.map((r) => r.base - r.alto));
    const fim = ls[ls.length - 1];
    return { x: x + m.padX, y, w: Math.max(...ls.map((r) => r.x + r.w)) - x, h: fim.base + fim.px * 0.22 - y };
  }
  const w = Math.min(m.boxW, Math.max(...m.lines.map((r) => r.width)) + m.padX * 2);
  const x = l.align === "left" ? 0 : l.align === "right" ? m.boxW - w : (m.boxW - w) / 2;
  if (!m.arte) return { x, y: 0, w, h: m.height };
  const [de, ate] = [m.arte[0], m.arte[m.arte.length - 1]];
  return { x, y: de.y, w, h: ate.y + ate.px - de.y };
}

export type Alvo = { id: string; /** Centro da caixa, tamanho dela e giro. */ cx: number; cy: number; w: number; h: number; giro: number; letra: Retangulo };

/** O texto que o dedo quis: o mais perto do toque e, se um está dentro do outro, o menor. */
export function textoNoPonto(alvos: Alvo[], x: number, y: number): string | null {
  const nota = (a: Alvo) => {
    const g = (-a.giro * Math.PI) / 180;
    const [dx, dy] = [x - a.cx, y - a.cy];
    const px = dx * Math.cos(g) - dy * Math.sin(g) + a.w / 2;
    const py = dx * Math.sin(g) + dy * Math.cos(g) + a.h / 2;
    const fora = (p: number, de: number, tam: number) => Math.max(de - p, 0, p - de - tam);
    return { id: a.id, longe: Math.hypot(fora(px, a.letra.x, a.letra.w), fora(py, a.letra.y, a.letra.h)), area: a.letra.w * a.letra.h };
  };
  return alvos.map(nota).sort((a, b) => a.longe - b.longe || a.area - b.area)[0]?.id ?? null;
}

/** Menor letra que ainda se lê no celular, em px do desenho. */
const LEGIVEL = 28;
const tamanhos = (m: TextMetrics) => (m.rico ? m.rico.linhas.map((l) => l.px) : (m.arte?.map((l) => l.px) ?? [m.fontSize]));
/** A menor letra do texto, em px do desenho. */
export const menorLetra = (m: TextMetrics) => Math.min(...tamanhos(m), m.fontSize);

/**
 * A frase nova no lugar da antiga. Na direção de arte a letra já se ajusta à caixa; nos outros visuais a quebra
 * e o tamanho se acertam aqui, sem sair da foto nem subir muito além do espaço que o texto já ocupava.
 * `origem` é o texto antes das mudanças desta visita: quem encurta a frase tem de volta a letra grande.
 * `cabe` falso: ficaria pequeno demais ou para fora.
 */
export function encaixar(p: { camada: TextLayer; texto: string; origem?: TextLayer; medir: (l: TextLayer) => TextMetrics; W: number; H: number }): { camada: TextLayer; cabe: boolean } {
  const { camada, medir, W, H } = p;
  const origem = p.origem ?? camada;
  const texto = p.texto.trim();
  const { realces, ...resto } = camada;
  const ficam = realcesValidos(texto, realces);
  const base: TextLayer = { ...resto, text: texto, ...(ficam.length && { realces: ficam }) };
  if (camada.anel) {
    const volta = Math.PI * (medir(base).boxW - camada.size * W * 1.8);
    return { camada: base, cabe: texto.length * camada.size * W * 0.62 <= volta };
  }
  if (camada.estilo) {
    const m = medir(base);
    const letra = areaDaLetra(m, base);
    return { camada: base, cabe: letra.h <= m.height * 1.08 && letra.w <= m.boxW * 1.08 && menorLetra(m) >= Math.min(LEGIVEL, menorLetra(medir(origem))) };
  }
  const antes = medir(origem);
  const palavras = emUmaLinha(texto).split(" ");
  const aMao = texto.includes("\n");
  const folga = camada.role === "titulo" || camada.role === "corpo" || camada.role === "cta" ? 3 : 2;
  const teto = Math.min(2 * Math.min(camada.y, 1 - camada.y) * H, Math.max(antes.height, folga * origem.size * W * LINE_HEIGHT)) + 1;
  // Trocar uma palavra não muda a quebra; frase de outro tamanho usa o mínimo de linhas que couber.
  const mudou = emUmaLinha(texto).length / Math.max(1, emUmaLinha(origem.text).length);
  const minimo = Math.min(palavras.length, mudou > 0.75 && mudou < 1.25 ? antes.lines.length : 1);
  let ultima: TextLayer = { ...base, size: origem.size };
  for (let size = origem.size; size >= Math.min(origem.size, SIZE_RANGE.min); size *= 0.95) {
    const tentativas = aMao ? [texto] : Array.from({ length: Math.max(1, Math.min(8, palavras.length) - minimo + 1) }, (_, i) => balanceLines(palavras, minimo + i).map((l) => l.join(" ")).join("\n"));
    for (const text of tentativas) {
      const c = { ...base, text, size: Math.round(size * 10000) / 10000 };
      const m = medir(c);
      ultima = c;
      // Com quebra feita aqui, linha a mais quer dizer que alguma não coube na largura.
      if (m.height <= teto && (aMao || m.lines.length <= text.split("\n").length)) return { camada: c, cabe: true };
    }
  }
  return { camada: ultima, cabe: false };
}

/** Troca (ou tira, com null) um texto de uma das fotos, sem mexer no resto. */
export const comTexto = (slides: Slide[], i: number, id: string, nova: TextLayer | null): Slide[] =>
  slides.map((s, k) => (k === i ? { ...s, layers: nova ? s.layers.map((l) => (l.id === id ? nova : l)) : s.layers.filter((l) => l.id !== id) } : s));
