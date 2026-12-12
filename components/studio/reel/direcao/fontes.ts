// Pares tipográficos da direção de arte: só famílias com licença livre (SIL OFL), pelo @remotion/google-fonts.
// Carrega SÓ o par do vídeo, e mede o texto de verdade no canvas: é o que garante que nada corta.
import { loadFont as loadAnton } from "@remotion/google-fonts/Anton";
import { loadFont as loadArchivo } from "@remotion/google-fonts/Archivo";
import { loadFont as loadBodoni } from "@remotion/google-fonts/BodoniModa";
import { loadFont as loadCormorant } from "@remotion/google-fonts/CormorantGaramond";
import { loadFont as loadDmSans } from "@remotion/google-fonts/DMSans";
import { loadFont as loadFigtree } from "@remotion/google-fonts/Figtree";
import { loadFont as loadHanken } from "@remotion/google-fonts/HankenGrotesk";
import { loadFont as loadPlex } from "@remotion/google-fonts/IBMPlexMono";
import { loadFont as loadInstrument } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as loadJost } from "@remotion/google-fonts/Jost";
import { loadFont as loadLeague } from "@remotion/google-fonts/LeagueGothic";
import { loadFont as loadNewsreader } from "@remotion/google-fonts/Newsreader";
import { loadFont as loadOswald } from "@remotion/google-fonts/Oswald";
import { loadFont as loadPlayfair } from "@remotion/google-fonts/PlayfairDisplay";
import { loadFont as loadSpaceMono } from "@remotion/google-fonts/SpaceMono";
import { useEffect, useLayoutEffect, useState } from "react";
import { useDelayRender } from "remotion";
import type { ParId } from "../../../../convex/lib/direcao";
import { balanceLines } from "../../../../convex/lib/reelStyle";

export type Fonte = { familia: string; peso: number; italico?: boolean; /** Espaço entre letras, em em. */ tracking?: number };
export type Par = { titulo: Fonte; enfase: Fonte; corpo: Fonte };

const subsets: Array<"latin" | "latin-ext"> = ["latin", "latin-ext"];
type Carga = { fontFamily: string; waitUntilDone: () => Promise<unknown> };
const par = (titulo: Fonte, enfase: Partial<Fonte>, corpo: Fonte): Par => ({ titulo, enfase: { ...titulo, ...enfase }, corpo });

const PARES: Record<ParId, { par: Par; cargas: () => Carga[] }> = {
  instrument: {
    par: par({ familia: "Instrument Serif", peso: 400, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
    cargas: () => [loadInstrument("normal", { weights: ["400"], subsets }), loadInstrument("italic", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["600"], subsets })],
  },
  bodoni: {
    par: par({ familia: "Bodoni Moda", peso: 600, tracking: -0.025 }, { italico: true }, { familia: "Jost", peso: 500 }),
    cargas: () => [loadBodoni("normal", { weights: ["600"], subsets }), loadBodoni("italic", { weights: ["600"], subsets }), loadJost("normal", { weights: ["500"], subsets })],
  },
  playfair: {
    par: par({ familia: "Playfair Display", peso: 600, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
    cargas: () => [loadPlayfair("normal", { weights: ["600"], subsets }), loadPlayfair("italic", { weights: ["600"], subsets }), loadDmSans("normal", { weights: ["600"], subsets })],
  },
  anton: {
    par: par({ familia: "Anton", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
    cargas: () => [loadAnton("normal", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  league: {
    par: par({ familia: "League Gothic", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
    cargas: () => [loadLeague("normal", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  oswald: {
    par: par({ familia: "Oswald", peso: 700 }, {}, { familia: "DM Sans", peso: 700 }),
    cargas: () => [loadOswald("normal", { weights: ["700"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  hanken: {
    par: par({ familia: "Hanken Grotesk", peso: 800, tracking: -0.025 }, {}, { familia: "IBM Plex Mono", peso: 600 }),
    cargas: () => [loadHanken("normal", { weights: ["800"], subsets }), loadPlex("normal", { weights: ["600"], subsets })],
  },
  archivo: {
    par: par({ familia: "Archivo", peso: 800, tracking: -0.02 }, {}, { familia: "Space Mono", peso: 700 }),
    cargas: () => [loadArchivo("normal", { weights: ["800"], subsets }), loadSpaceMono("normal", { weights: ["700"], subsets })],
  },
  cormorant: {
    par: par({ familia: "Cormorant Garamond", peso: 600, tracking: -0.01 }, { italico: true }, { familia: "Jost", peso: 500 }),
    cargas: () => [loadCormorant("normal", { weights: ["600"], subsets }), loadCormorant("italic", { weights: ["600"], subsets }), loadJost("normal", { weights: ["500"], subsets })],
  },
  newsreader: {
    par: par({ familia: "Newsreader", peso: 500, tracking: -0.02 }, { italico: true }, { familia: "Figtree", peso: 600 }),
    cargas: () => [loadNewsreader("normal", { weights: ["500"], subsets }), loadNewsreader("italic", { weights: ["500"], subsets }), loadFigtree("normal", { weights: ["600"], subsets })],
  },
};

export const parDe = (id: ParId): Par => PARES[id].par;

const prontas = new Map<ParId, Promise<unknown>>();
function garantir(id: ParId) {
  let p = prontas.get(id);
  if (!p) {
    try {
      p = Promise.all(PARES[id].cargas().map((c) => c.waitUntilDone().catch(() => undefined)));
    } catch {
      p = Promise.resolve();
    }
    prontas.set(id, p);
  }
  return p;
}

/** Segura o quadro até o par carregar: medir antes daria o tamanho da fonte errada. */
/**
 * Segura o quadro enquanto `falta` for verdade. O aviso nasce e morre com o componente: se a cena sai da tela
 * antes de carregar, o render não fica esperando por ela até estourar o tempo.
 */
export function useSegura(falta: boolean, motivo: string) {
  const { delayRender, continueRender } = useDelayRender();
  useLayoutEffect(() => {
    if (!falta) return;
    const aviso = delayRender(motivo);
    return () => continueRender(aviso);
  }, [falta, motivo, delayRender, continueRender]);
}

export function useParPronto(id: ParId): boolean {
  const [ok, setOk] = useState<ParId | null>(null);
  useSegura(ok !== id, "Carregando as fontes da direção de arte");
  useEffect(() => {
    let vivo = true;
    garantir(id).finally(() => {
      if (vivo) setOk(id);
    });
    return () => {
      vivo = false;
    };
  }, [id]);
  return ok === id;
}

export const css = (f: Fonte) => ({ fontFamily: `"${f.familia}"`, fontWeight: f.peso, fontStyle: f.italico ? ("italic" as const) : ("normal" as const), letterSpacing: `${f.tracking ?? 0}em` });

let ctx2d: CanvasRenderingContext2D | null = null;
function pincel(f: Fonte, px: number) {
  ctx2d ??= document.createElement("canvas").getContext("2d")!;
  ctx2d.font = `${f.italico ? "italic " : ""}${f.peso} ${px}px "${f.familia}"`;
  return ctx2d;
}
export const largura = (texto: string, f: Fonte, px: number) => pincel(f, px).measureText(texto).width + (f.tracking ?? 0) * px * texto.length;
/** Altura real das letras (com acento e cedilha) e onde fica a linha de base numa linha de altura = tamanho. */
export function alturas(texto: string, f: Fonte, px: number) {
  const m = pincel(f, px).measureText(texto);
  const [A, D] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent];
  return { cima: m.actualBoundingBoxAscent, baixo: Math.max(0, m.actualBoundingBoxDescent), base: (px - (A + D)) / 2 + A };
}

const palavras = (t: string) => t.trim().split(/\s+/).filter(Boolean);

/** Maior tamanho em que o texto inteiro cabe na caixa, com linhas equilibradas. Nunca devolve texto que estoura. */
export function caber(texto: string, f: Fonte, caixa: { w: number; h: number }, o: { max: number; min?: number; linha?: number; linhas?: number }): { px: number; linhas: string[][] } {
  const ps = palavras(texto);
  if (!ps.length) return { px: o.min ?? 40, linhas: [] };
  const lh = o.linha ?? 1.05;
  for (let px = o.max; px > 18; px -= px > 60 ? 4 : 2) {
    const teto = Math.min(ps.length, px <= (o.min ?? 40) ? 12 : (o.linhas ?? 6));
    for (let k = 1; k <= teto; k++) {
      if (k * px * lh > caixa.h) break;
      const linhas = balanceLines(ps, k);
      if (linhas.every((l) => largura(l.join(" "), f, px) <= caixa.w)) return { px, linhas };
    }
  }
  return { px: 18, linhas: balanceLines(ps, 6) };
}

export type LinhaJusta = { texto: string; px: number; w: number; cima: number; h: number; base: number };

/** Letra de cartaz: cada linha cresce até a largura da caixa; escolhe a quebra que mais enche a área. */
export function justificar(texto: string, f: Fonte, caixa: { w: number; h: number }, o: { max: number; vao: number; placa?: boolean }): LinhaJusta[] {
  const ps = palavras(texto);
  let melhor: LinhaJusta[] = [];
  let nota = -1;
  for (let k = 1; k <= Math.min(5, ps.length); k++) {
    const linhas = balanceLines(ps, k).map((l) => l.join(" "));
    const bruto = linhas.map((t) => Math.min(o.max, (caixa.w / largura(t, f, 100)) * 100));
    const medir = (e: number) =>
      linhas.map((t, i): LinhaJusta => {
        const px = bruto[i] * e;
        const a = alturas(t, f, px);
        // Com placa, o acento das linhas de baixo entra na folga da placa de cima (mesma cor): sem degrau.
        const cima = o.placa && i > 0 ? alturas("H", f, px).cima : a.cima;
        return { texto: t, px, w: largura(t, f, px), cima, h: cima + a.baixo, base: a.base };
      });
    let ls = medir(1);
    const vaos = o.vao * (k - 1);
    const soma = ls.reduce((s, l) => s + l.h, 0);
    if (soma + vaos > caixa.h) ls = medir((caixa.h - vaos) / soma);
    // Área cheia, com preferência pela quebra que encosta nas duas margens.
    const area = ls.reduce((s, l) => s + l.h * l.w * (l.w / caixa.w), 0);
    if (area > nota) [nota, melhor] = [area, ls];
  }
  return melhor;
}
