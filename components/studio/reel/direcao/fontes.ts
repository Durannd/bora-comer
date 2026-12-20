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
import { loadFont as loadAbril } from "@remotion/google-fonts/AbrilFatface";
import { loadFont as loadBowlby } from "@remotion/google-fonts/BowlbyOne";
import { loadFont as loadBricolage } from "@remotion/google-fonts/BricolageGrotesque";
import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";
import { loadFont as loadFamiljen } from "@remotion/google-fonts/FamiljenGrotesk";
import { loadFont as loadGloock } from "@remotion/google-fonts/Gloock";
import { loadFont as loadManrope } from "@remotion/google-fonts/Manrope";
import { loadFont as loadWorkSans } from "@remotion/google-fonts/WorkSans";
import { useEffect, useLayoutEffect, useState } from "react";
import { useDelayRender } from "remotion";
import { PAR_FONTES, type Fonte, type Par } from "../../../../convex/lib/arte";
import type { ParId } from "../../../../convex/lib/direcao";
import { balanceLines } from "../../../../convex/lib/reelStyle";

export type { Fonte, Par };

const subsets: Array<"latin" | "latin-ext"> = ["latin", "latin-ext"];
type Carga = { fontFamily: string; waitUntilDone: () => Promise<unknown> };

const PARES: Record<ParId, { cargas: () => Carga[] }> = {
  instrument: {
    cargas: () => [loadInstrument("normal", { weights: ["400"], subsets }), loadInstrument("italic", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["600"], subsets })],
  },
  bodoni: {
    cargas: () => [loadBodoni("normal", { weights: ["600"], subsets }), loadBodoni("italic", { weights: ["600"], subsets }), loadJost("normal", { weights: ["500"], subsets })],
  },
  playfair: {
    cargas: () => [loadPlayfair("normal", { weights: ["600"], subsets }), loadPlayfair("italic", { weights: ["600"], subsets }), loadDmSans("normal", { weights: ["600"], subsets })],
  },
  anton: {
    cargas: () => [loadAnton("normal", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  league: {
    cargas: () => [loadLeague("normal", { weights: ["400"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  oswald: {
    cargas: () => [loadOswald("normal", { weights: ["700"], subsets }), loadDmSans("normal", { weights: ["700"], subsets })],
  },
  hanken: {
    cargas: () => [loadHanken("normal", { weights: ["800"], subsets }), loadPlex("normal", { weights: ["600"], subsets })],
  },
  archivo: {
    cargas: () => [loadArchivo("normal", { weights: ["800"], subsets }), loadSpaceMono("normal", { weights: ["700"], subsets })],
  },
  cormorant: {
    cargas: () => [loadCormorant("normal", { weights: ["600"], subsets }), loadCormorant("italic", { weights: ["600"], subsets }), loadJost("normal", { weights: ["500"], subsets })],
  },
  newsreader: {
    cargas: () => [loadNewsreader("normal", { weights: ["500"], subsets }), loadNewsreader("italic", { weights: ["500"], subsets }), loadFigtree("normal", { weights: ["600"], subsets })],
  },
  gloock: {
    cargas: () => [loadGloock("normal", { weights: ["400"], subsets }), loadCaveat("normal", { weights: ["700"], subsets }), loadWorkSans("normal", { weights: ["600"], subsets })],
  },
  familjen: {
    cargas: () => [loadFamiljen("normal", { weights: ["700"], subsets }), loadCaveat("normal", { weights: ["700"], subsets }), loadWorkSans("normal", { weights: ["600"], subsets })],
  },
  bricolage: {
    cargas: () => [loadBricolage("normal", { weights: ["800"], subsets }), loadFigtree("normal", { weights: ["600"], subsets })],
  },
  manrope: {
    cargas: () => [loadManrope("normal", { weights: ["600", "800"], subsets })],
  },
  bowlby: {
    cargas: () => [loadBowlby("normal", { weights: ["400"], subsets: ["latin"] }), loadWorkSans("normal", { weights: ["600"], subsets })],
  },
  abril: {
    cargas: () => [loadAbril("normal", { weights: ["400"], subsets }), loadWorkSans("normal", { weights: ["600"], subsets })],
  },
};

export const parDe = (id: ParId): Par => PAR_FONTES[id];

const prontas = new Map<ParId, Promise<unknown>>();
/** Carrega as fontes de um par (uma vez só). */
export function garantir(id: ParId) {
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

const SOLTA = /^(?:r\$|a|o|e|é|as|os|de|da|do|das|dos|em|na|no|nas|nos|por|para|pra|com|sem|um|uma|ao|à)$/i;
/** Quebra de quem diagrama: "R$" nunca fica longe do número, e preposição não fica pendurada no fim da linha. */
function quebrar(ps: string[], k: number, cuidada?: boolean, /** A palavra i não se separa da seguinte. */ colada?: (i: number) => boolean): string[][] {
  const linhas = balanceLines(ps, k);
  if (!cuidada) return linhas;
  const saida = linhas.map((l) => [...l]);
  let fim = 0;
  for (let i = 0; i < saida.length - 1; i++) {
    fim += saida[i].length;
    while (saida[i].length && (SOLTA.test(saida[i][saida[i].length - 1]) || colada?.(fim - 1))) {
      saida[i + 1].unshift(saida[i].pop()!);
      fim--;
    }
  }
  return saida.filter((l) => l.length);
}

/** Maior tamanho em que o texto inteiro cabe na caixa, com linhas equilibradas. Nunca devolve texto que estoura. */
export function caber(texto: string, f: Fonte, caixa: { w: number; h: number }, o: { max: number; min?: number; linha?: number; linhas?: number; /** Largura e altura (em linhas) quando alguma palavra tem outra letra ou tamanho. */ medir?: (de: number, ps: string[], px: number) => { w: number; alto: number }; cuidada?: boolean; colada?: (i: number) => boolean }): { px: number; linhas: string[][] } {
  const ps = palavras(texto);
  if (!ps.length) return { px: o.min ?? 40, linhas: [] };
  const lh = o.linha ?? 1.05;
  for (let px = o.max; px > 18; px -= px > 60 ? 4 : 2) {
    const teto = Math.min(ps.length, px <= (o.min ?? 40) ? 12 : (o.linhas ?? 6));
    for (let k = 1; k <= teto; k++) {
      if (k * px * lh > caixa.h) break;
      const linhas = quebrar(ps, k, o.cuidada, o.colada);
      if (o.medir) {
        let de = 0;
        const ms = linhas.map((l) => {
          const m = o.medir!(de, l, px);
          de += l.length;
          return m;
        });
        if (ms.every((m) => m.w <= caixa.w) && ms.reduce((s, m) => s + m.alto, 0) * px * lh <= caixa.h) return { px, linhas };
        continue;
      }
      if (linhas.every((l) => largura(l.join(" "), f, px) <= caixa.w)) return { px, linhas };
    }
  }
  return { px: 18, linhas: quebrar(ps, 6, o.cuidada, o.colada) };
}

export type LinhaJusta = { texto: string; px: number; w: number; cima: number; h: number; base: number; /** Respiro em cima e embaixo da linha que tem destaque, em px. */ ar: number };

/** Letra de cartaz: cada linha cresce até a largura da caixa; escolhe a quebra que mais enche a área. */
export function justificar(texto: string, f: Fonte, caixa: { w: number; h: number }, o: { max: number; vao: number; placa?: boolean; /** Quebra já decidida (a palavra destacada numa linha só dela). */ fixas?: string[]; /** Quebra cuidada, e "DE" sozinho numa linha não vira a maior palavra do cartaz. */ evitaSolta?: boolean; colada?: (i: number) => boolean; /** Respiro do destaque na linha, em partes do corpo: dos lados e em cima/embaixo. */ folga?: (de: number, n: number) => { lado: number; ar: number } }): LinhaJusta[] {
  const ps = palavras(texto);
  let melhor: LinhaJusta[] = [];
  let nota = -1;
  for (let k = 1; k <= Math.min(5, ps.length); k++) {
    if (o.fixas && k > 1) break;
    const linhas = o.fixas ?? quebrar(ps, k, o.evitaSolta, o.colada).map((l) => l.join(" "));
    const folgas = linhas.map((t, i) => o.folga?.(linhas.slice(0, i).reduce((s, l) => s + palavras(l).length, 0), palavras(t).length) ?? { lado: 0, ar: 0 });
    const bruto = linhas.map((t, i) => Math.min(o.max, (caixa.w / (largura(t, f, 100) + folgas[i].lado * 100)) * 100));
    // "SÓ" sozinho numa linha é apoio: fica menor que o resto, nunca a maior palavra do cartaz.
    if (o.evitaSolta && k > 1) linhas.forEach((l, i) => l.length <= 3 && (bruto[i] = Math.min(bruto[i], 0.75 * Math.min(...bruto.filter((_, j) => j !== i)))));
    const medir = (e: number) =>
      linhas.map((t, i): LinhaJusta => {
        const px = bruto[i] * e;
        const a = alturas(t, f, px);
        // Com placa, o acento das linhas de baixo entra na folga da placa de cima (mesma cor): sem degrau.
        const cima = o.placa && i > 0 ? alturas("H", f, px).cima : a.cima;
        return { texto: t, px, w: largura(t, f, px) + folgas[i].lado * px, cima, h: cima + a.baixo, base: a.base, ar: folgas[i].ar * px };
      });
    let ls = medir(1);
    const vaos = o.vao * (linhas.length - 1);
    const soma = ls.reduce((s, l) => s + l.h + l.ar * 2, 0);
    if (soma + vaos > caixa.h) ls = medir((caixa.h - vaos) / soma);
    // Área cheia, com preferência pela quebra que encosta nas duas margens.
    const area = ls.reduce((s, l) => s + l.h * l.w * (l.w / caixa.w), 0) * (o.evitaSolta && k > 1 && ps.length > 3 && linhas.some((l) => l.length <= 3) ? 0.7 : 1);
    if (area > nota) [nota, melhor] = [area, ls];
  }
  return melhor;
}
