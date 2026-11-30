// Rosto do personagem procedural (boneco e mascotes, frente D8): lógica pura. Recebe o MESMO que move o kit de
// rosto e o GLB (formas de boca com peso de faceFrame.ts, parte de cima da trilha de atuação, expressão, piscada)
// e devolve alvos do rig: abertura e formato da boca, sobrancelhas por lado, pálpebras e olhar. Assim a fala do
// boneco e do bicho no criador e no Reel segue as cues da voz, não só um "abre e fecha".
import type { MouthKey, UpperKey, Weights } from "./faceFrame";

/** Abertura, largura (1 = repouso), arredondado (bico do "o") e dentes à mostra de cada forma de boca. */
export const MOUTH_TARGETS: Record<MouthKey, { open: number; wide: number; round: number; teeth: number }> = {
  fechada: { open: 0, wide: 0.88, round: 0, teeth: 0 },
  fv: { open: 0.14, wide: 1.02, round: 0, teeth: 1 },
  entreaberta: { open: 0.32, wide: 0.96, round: 0, teeth: 0.4 },
  ei: { open: 0.42, wide: 1.32, round: 0, teeth: 1 },
  o: { open: 0.6, wide: 0.62, round: 1, teeth: 0 },
  aberta: { open: 1, wide: 1.08, round: 0, teeth: 0.7 },
};

/**
 * Sobrancelha por estado da parte de cima: subida (× raio da cabeça), giro (rad, + = ponta de fora sobe) e
 * aproximação (× raio, + = para o meio). Índice 0 = lado esquerdo do personagem.
 */
const BROWS: Partial<Record<UpperKey, Array<{ lift: number; tilt: number; inward: number }>>> = {
  sobrancelhas: [
    { lift: 0.075, tilt: 0.08, inward: 0 },
    { lift: 0.075, tilt: 0.08, inward: 0 },
  ],
  pergunta: [
    { lift: 0.09, tilt: 0.16, inward: 0 },
    { lift: -0.015, tilt: -0.08, inward: 0.01 },
  ],
  franzir: [
    { lift: -0.04, tilt: -0.3, inward: 0.03 },
    { lift: -0.04, tilt: -0.3, inward: 0.03 },
  ],
  sorriso: [
    { lift: 0.02, tilt: 0.05, inward: 0 },
    { lift: 0.02, tilt: 0.05, inward: 0 },
  ],
  semicerrado: [
    { lift: -0.012, tilt: 0, inward: 0.008 },
    { lift: -0.012, tilt: 0, inward: 0.008 },
  ],
  olharCima: [
    { lift: 0.04, tilt: 0.04, inward: 0 },
    { lift: 0.04, tilt: 0.04, inward: 0 },
  ],
};

export type FaceInput = {
  feliz?: number;
  surpreso?: number;
  piscadinha?: number;
  /** Formas da boca com peso (faceFrame); sem elas, só a abertura `open`. */
  mouth?: Weights<MouthKey>;
  open?: number;
  upper?: Weights<UpperKey>;
  /** Piscada 0..1 (0 = aberto). */
  blink?: number;
  /** Sorriso de repouso do personagem (slider). */
  smileBase?: number;
  look?: { x: number; y: number };
};

export type FaceTargets = {
  /** Abertura da boca 0..1 (mandíbula / bico). */
  open: number;
  /** Largura da boca (1 = repouso). */
  wide: number;
  /** 0..1: boca em "o" (bico). */
  round: number;
  /** 0..1: dentes de cima à mostra. */
  teeth: number;
  /** Curva do sorriso 0..1 (cantos para cima). */
  smile: number;
  /** Sobrancelhas [esquerda, direita]. */
  brows: Array<{ lift: number; tilt: number; inward: number }>;
  /** Fechamento da pálpebra de cima por olho, 0..1. */
  lids: [number, number];
  /** Pálpebra de baixo sobe (olho sorrindo), 0..1. */
  happyEyes: number;
  /** Olho arregalado, 0..1. */
  wideEyes: number;
  look: { x: number; y: number };
  /** Bochecha corada extra, 0..1. */
  blush: number;
};

const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : 0));
const sumW = <K extends string>(w: Weights<K> | undefined) => (w ? (Object.values(w) as number[]).reduce((s, x) => s + (x ?? 0), 0) : 0);

/** Alvos do rosto procedural num instante. Puro e sem estado (o Remotion pede quadros fora de ordem). */
export function proceduralFace(i: FaceInput): FaceTargets {
  const feliz = clamp(i.feliz ?? 0);
  const surpreso = clamp(i.surpreso ?? 0);
  const pisca = clamp(i.piscadinha ?? 0);
  const up = i.upper ?? {};
  const u = (k: UpperKey) => clamp(up[k] ?? 0);

  // Boca: média ponderada das formas; o resto do peso é a boca de repouso.
  let open = 0;
  let wide = 1;
  let round = 0;
  let teeth = 0;
  if (i.mouth && sumW(i.mouth) > 0) {
    for (const [k, w] of Object.entries(i.mouth) as Array<[MouthKey, number]>) {
      const t = MOUTH_TARGETS[k];
      if (!t || !(w > 0)) continue;
      open += w * t.open;
      wide += w * (t.wide - 1);
      round += w * t.round;
      teeth += w * t.teeth;
    }
  } else {
    open = clamp(i.open ?? 0);
    teeth = open > 0.15 ? 0.6 : 0;
  }
  // Expressões abrem a boca por cima da fala: o surpreso em "o", o feliz num sorriso aberto.
  open = Math.max(open, surpreso * 0.55, feliz * 0.42);
  round = Math.max(round, surpreso * (1 - clamp(open * 1.2 - surpreso * 0.6)));
  wide = wide * (1 + feliz * 0.22 - surpreso * 0.25) + u("sorriso") * 0.12;
  const smile = clamp((i.smileBase ?? 0.6) * (1 - surpreso) * (1 - u("franzir") * 0.6) + feliz * 0.6 + pisca * 0.4 + u("sorriso") * 0.5);

  // Sobrancelhas: estados da trilha somados por peso + expressões.
  const brows = [0, 1].map((side) => {
    let lift = surpreso * 0.08 + feliz * 0.015 + open * 0.008;
    let tilt = surpreso * 0.1 - feliz * 0.03;
    let inward = 0;
    for (const [k, w] of Object.entries(up) as Array<[UpperKey, number]>) {
      const b = BROWS[k]?.[side];
      if (!b || !(w > 0)) continue;
      lift += w * b.lift;
      tilt += w * b.tilt;
      inward += w * b.inward;
    }
    // Piscadinha: a do olho que fecha desce, a outra sobe.
    lift += side === 0 ? -pisca * 0.03 : pisca * 0.025;
    return { lift, tilt, inward };
  });

  const blink = clamp(i.blink ?? 0) * (1 - surpreso);
  const semi = u("semicerrado") * 0.45 + u("franzir") * 0.15;
  const lids: [number, number] = [clamp(Math.max(blink, pisca, semi)), clamp(Math.max(blink, semi))];
  const happyEyes = clamp(feliz + pisca * 0.6 + u("sorriso") * 0.8);
  const wideEyes = clamp(surpreso + u("sobrancelhas") * 0.35);

  const lx = (i.look?.x ?? 0) + u("olharD") - u("olharE");
  const ly = (i.look?.y ?? 0) + u("olharCima");
  return {
    open: clamp(open),
    wide: clamp(wide, 0.5, 1.6),
    round: clamp(round),
    teeth: clamp(teeth),
    smile,
    brows,
    lids,
    happyEyes,
    wideEyes,
    look: { x: clamp(lx, -1, 1), y: clamp(ly, -1, 1) },
    blush: clamp(feliz * 0.3 + u("sorriso") * 0.25),
  };
}
