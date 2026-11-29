// O que desenhar do kit de rosto em cada quadro do Reel (frentes D5/D6). Lógica pura e SEM estado (o Remotion
// renderiza quadros fora de ordem e em paralelo), a mesma no servidor e no navegador.
//
// D6: em vez de trocar camadas A→B, cada expressão da parte de cima e cada forma de boca tem um PESO contínuo
// w(t) ∈ [0, 1]: a sequência de estados (trilha de atuação / formas da fala, já trocadas pelo que o kit tem) é
// suavizada por um núcleo cuja integral é o smoothstep. Assim, a entrada e a saída são ease-in-out, as formas
// vizinhas se sobrepõem (coarticulação: a próxima sobe enquanto a anterior desce) e os pesos de uma região
// somam exatamente 1 com o neutro (N / repouso), que ocupa o resto. Para desenhar, os pesos viram opacidades
// pela técnica de alfa acumulado (`stackOpacities`): camadas empilhadas com "over" dão a média ponderada certa.
import { actingBlinkAt, blinkCurve, headAt, UPPER_FALLBACK } from "./acting";
import type { ActingTrack, MouthShape, UpperState } from "./contracts/character";
import { SHAPE_FALLBACK, SHAPE_OPEN } from "./visemes";

/** A boca antecipa o som em 1 quadro. */
export const MOUTH_LEAD_FRAMES = 1;
/** Duração da troca na parte de cima (entrada = saída): ~0,37 s a 30 fps. */
export const UPPER_BLEND_S = 0.36;
/** Duração da troca de forma da boca: 4 quadros a 30 fps. */
export const MOUTH_BLEND_S = 0.13;

export type UpperKey = Exclude<UpperState, "N">;
export type MouthKey = Exclude<MouthShape, "repouso">;
/** Ordem fixa de desenho (de baixo para cima): a ordem não muda no meio de uma troca, nada "pula". */
export const UPPER_ORDER: UpperKey[] = ["sobrancelhas", "pergunta", "franzir", "sorriso", "semicerrado", "olharCima", "olharE", "olharD"];
export const MOUTH_ORDER: MouthKey[] = ["fechada", "fv", "entreaberta", "ei", "o", "aberta"];

export type Weights<K extends string> = Partial<Record<K, number>>;
export type FaceFrame = {
  /** Peso de cada expressão da parte de cima (soma ≤ 1; o neutro fica com o resto). */
  upper: Weights<UpperKey>;
  mouth: Weights<MouthKey>;
  /** Opacidades de desenho (alfa acumulado, na ordem UPPER_ORDER / MOUTH_ORDER). */
  upperOpacity: Weights<UpperKey>;
  mouthOpacity: Weights<MouthKey>;
  /** Piscada por cima da parte de cima: semicerrado (pálpebra a meio) e recorte de olhos fechados. */
  blinkSemi: number;
  blinkClosed: number;
  /** Abertura da boca 0..1 (Σ peso × abertura da forma): balanço da cabeça sem degrau. */
  open: number;
  nod: number;
  tilt: number;
};

/** Forma disponível no kit (a pedida ou a substituta mais próxima); "repouso" = boca do neutro. */
export function availableShape(s: MouthShape, has: (s: MouthShape) => boolean): MouthShape {
  if (s === "repouso" || has(s)) return s;
  return SHAPE_FALLBACK[s].find((x) => x === "repouso" || has(x)) ?? "repouso";
}

export function availableUpper(s: UpperState, has: (s: UpperState) => boolean): UpperState {
  if (s === "N" || has(s)) return s;
  return UPPER_FALLBACK[s].find((x) => has(x)) ?? "N";
}

const kernels = new Map<number, number[]>();
/**
 * Núcleo discreto de `n` amostras com o formato da derivada do smoothstep (6x(1−x)), normalizado: a resposta a
 * um degrau é um ease-in-out de `n` quadros, sem overshoot.
 */
export function smoothKernel(n: number): number[] {
  const m = Math.max(1, Math.round(n));
  const hit = kernels.get(m);
  if (hit) return hit;
  const raw = Array.from({ length: m }, (_, i) => {
    const x = (i + 0.5) / m;
    return 6 * x * (1 - x);
  });
  const sum = raw.reduce((s, x) => s + x, 0);
  const k = raw.map((x) => x / sum);
  kernels.set(m, k);
  return k;
}

/** Pesos suavizados de um estado amostrado por quadro (`at`), centrados em `center`; o `rest` vira neutro. */
function smoothWeights<K extends string>(at: (frame: number) => K | null, center: number, n: number): Weights<K> {
  const k = smoothKernel(n);
  const off = Math.floor(k.length / 2);
  const w: Weights<K> = {};
  for (let i = 0; i < k.length; i++) {
    const s = at(center + i - off);
    if (s) w[s] = (w[s] ?? 0) + k[i];
  }
  // Arredonda o erro de ponto flutuante (0,9999999… → 1), para o "cheio" ser exatamente opaco.
  for (const key of Object.keys(w) as K[]) w[key] = Math.round(w[key]! * 1e9) / 1e9;
  return w;
}

const isGlance = (s: UpperState) => s.startsWith("olhar");
const odd = (n: number) => Math.max(1, Math.round(n) | 1);

/**
 * Pesos da parte de cima no quadro `frame` (quadros desde o início da fala, a `fps`). Expressões trocam com
 * ease-in-out de ~0,37 s centrado na marca da trilha. O olhar de lado é sacada (troca seca): com mistura, a íris
 * apareceria em dobro; por baixo dele, as expressões seguem suaves como se o olhar não existisse.
 */
export function upperWeights(track: ActingTrack["track"], frame: number, fps: number, has: (s: UpperState) => boolean = () => true): Weights<UpperKey> {
  const map = track.map((e) => ({ t: (e.t * fps) / 1000, s: availableUpper(e.s, has) }));
  const stateAt = (f: number, skipGlance: boolean): UpperState => {
    let s: UpperState = "N";
    for (const e of map) {
      if (e.t > f) break;
      if (!skipGlance || !isGlance(e.s)) s = e.s;
    }
    return s;
  };
  const now = stateAt(frame, false);
  if (isGlance(now)) return { [now]: 1 } as Weights<UpperKey>;
  return smoothWeights<UpperKey>(
    (f) => {
      const s = stateAt(f, true);
      return s === "N" ? null : (s as UpperKey);
    },
    frame,
    odd(UPPER_BLEND_S * fps),
  );
}

/**
 * Pesos da boca: as formas da fala (com 1 quadro de antecipação) suavizadas em ~4 quadros. Forma curta (2
 * quadros) não chega a 100%: é a coarticulação natural.
 */
export function mouthWeights(shapeAt: (frame: number) => MouthShape, frame: number, fps: number, has: (s: MouthShape) => boolean = () => true): Weights<MouthKey> {
  const n = Math.max(2, Math.round(MOUTH_BLEND_S * fps));
  // Núcleo par: amostras f+lead−n/2 … f+lead+n/2−1 (centro meio quadro antes do som).
  return smoothWeights<MouthKey>(
    (f) => {
      const s = availableShape(shapeAt(f), has);
      return s === "repouso" ? null : (s as MouthKey);
    },
    frame + MOUTH_LEAD_FRAMES,
    n,
  );
}

/**
 * Alfa acumulado: opacidade de cada camada empilhada (de baixo para cima, na `order`) sobre o neutro para que o
 * resultado seja Σ wₖ·camadaₖ + (1 − Σw)·neutro. αₖ = wₖ / (1 − Σ dos pesos acima de k).
 */
export function stackOpacities<K extends string>(order: readonly K[], w: Weights<K>): Weights<K> {
  const out: Weights<K> = {};
  let above = 0;
  for (let i = order.length - 1; i >= 0; i--) {
    const k = order[i];
    const wk = w[k] ?? 0;
    if (wk <= 0) continue;
    const room = 1 - above;
    out[k] = room <= 1e-6 ? 0 : Math.min(1, wk / room);
    above += wk;
  }
  return out;
}

/**
 * Piscada em camadas: até a metade, o semicerrado (pálpebra a meio, opaco) entra por cima; da metade em diante,
 * os olhos fechados entram por cima dele (nunca íris aparecendo através da pálpebra fechada).
 */
export function blinkLayers(b: number, hasSemi: boolean): { semi: number; closed: number } {
  if (b <= 0) return { semi: 0, closed: 0 };
  if (!hasSemi) return { semi: 0, closed: b >= 0.4 ? 1 : 0 };
  return { semi: Math.min(1, 2 * b), closed: Math.max(0, 2 * b - 1) };
}

/** Início da piscada de base mais recente (olhando até 8 quadros para trás), pela curva 0..1 que a define. */
function baseBlinkPhase(at: (frame: number) => number, frame: number): number | null {
  for (let d = 0; d <= 8; d++) if (at(frame - d) > 0 && !(at(frame - d - 1) > 0)) return d;
  return null;
}

export function layerWeights(p: {
  /** Forma da boca no quadro da fala. */
  shapeAt: (frame: number) => MouthShape;
  acting: ActingTrack;
  frame: number;
  fps: number;
  hasMouth: (s: MouthShape) => boolean;
  hasUpper: (s: UpperState) => boolean;
  hasBlink: boolean;
  /** Piscada de base (fora da fala ou sem trilha) por quadro: 0..1 (ex.: blinkAt). */
  baseBlinkAt?: (frame: number) => number;
}): FaceFrame {
  const { frame, fps } = p;
  const upper = upperWeights(p.acting.track, frame, fps, p.hasUpper);
  const mouth = mouthWeights(p.shapeAt, frame, fps, p.hasMouth);
  const open = (Object.entries(mouth) as Array<[MouthKey, number]>).reduce((s, [k, w]) => s + w * SHAPE_OPEN[k], 0);
  // Piscada: a da trilha (pausas e ritmo) na fala; a de base fora dela.
  // Depois da última piscada da trilha (+1,5 s, ex.: o personagem fica no cartão final), volta a de base.
  const lastBlink = p.acting.blinks.length ? p.acting.blinks[p.acting.blinks.length - 1] : -Infinity;
  const past = (frame * 1000) / fps > Math.max(lastBlink + 1500, p.acting.track[p.acting.track.length - 1]?.t ?? 0);
  let b = actingBlinkAt(p.acting, frame, fps);
  if (p.baseBlinkAt && (!p.acting.blinks.length || past)) {
    const d = baseBlinkPhase(p.baseBlinkAt, frame);
    if (d !== null) b = Math.max(b, blinkCurve(d));
  }
  const bl = p.hasBlink ? blinkLayers(b, p.hasUpper("semicerrado")) : { semi: 0, closed: 0 };
  const { nod, tilt } = headAt(p.acting, frame, fps);
  return {
    upper,
    mouth,
    upperOpacity: stackOpacities(UPPER_ORDER, upper),
    mouthOpacity: stackOpacities(MOUTH_ORDER, mouth),
    blinkSemi: bl.semi,
    blinkClosed: bl.closed,
    open,
    nod,
    tilt,
  };
}
