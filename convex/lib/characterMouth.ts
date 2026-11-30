// Boca e expressões do avatar 3D com morph targets (GLB realista: Avaturn com blendshapes, Ready Player Me,
// qualquer GLB com os nomes ARKit ou os visemas da Oculus). Lógica pura: formas de boca (as mesmas do kit de rosto,
// com pesos contínuos como em faceFrame.ts) e expressões viram pesos de morph por NOME canônico; o rig liga cada
// nome canônico ao índice do morph na malha (`bindMorphs`), aceitando as grafias comuns (_L/_R, Left/Right, maiúsculas).
import type { MouthKey, UpperKey, Weights } from "./faceFrame";

/** Nomes canônicos (ARKit, camelCase) e visemas Oculus que sabemos mover. */
export const ARKIT = [
  "jawOpen",
  "mouthClose",
  "mouthFunnel",
  "mouthPucker",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "mouthRollLower",
  "mouthPressLeft",
  "mouthPressRight",
  "cheekSquintLeft",
  "cheekSquintRight",
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "eyeWideLeft",
  "eyeWideRight",
  "eyeSquintLeft",
  "eyeSquintRight",
  "browInnerUp",
  "browOuterUpLeft",
  "browOuterUpRight",
  "browDownLeft",
  "browDownRight",
] as const;
export const VISEMES = ["viseme_sil", "viseme_PP", "viseme_FF", "viseme_DD", "viseme_aa", "viseme_E", "viseme_I", "viseme_O", "viseme_U"] as const;
export type MorphName = (typeof ARKIT)[number] | (typeof VISEMES)[number];
export const MORPH_NAMES: readonly MorphName[] = [...ARKIT, ...VISEMES];

/** Outros nomes do mesmo morph em exportadores comuns (já normalizados por `normMorph`). */
const EXTRA_ALIASES: Partial<Record<MorphName, string[]>> = {
  jawOpen: ["mouthopen", "jawopen"],
  viseme_aa: ["visemeaa", "aa"],
  viseme_O: ["visemeo", "visemeoh"],
  viseme_E: ["visemee", "visemeee"],
  viseme_I: ["visemei", "visemeih"],
  viseme_U: ["visemeu", "visemeou"],
};

/** Minúsculas, sem separadores; "_L"/"_R" no fim viram "left"/"right". */
export function normMorph(name: string): string {
  const side = /[_.\s-]?([LR])$/.exec(name);
  const base = side && !/(Left|Right)$/.test(name) ? name.slice(0, side.index) + (side[1] === "L" ? "left" : "right") : name;
  return base.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Nome canônico → índice no dicionário de morphs da malha (só os que existem). */
export function bindMorphs(dict: Record<string, number>): Map<MorphName, number> {
  const byNorm = new Map<string, number>();
  for (const [k, i] of Object.entries(dict)) {
    // "blendShape1.jawOpen" (Maya) e "ARKit/jawOpen": vale o último pedaço.
    const last = k.split(/[./|:]/).pop() ?? k;
    byNorm.set(normMorph(last), i);
  }
  const out = new Map<MorphName, number>();
  for (const name of MORPH_NAMES) {
    for (const alias of [normMorph(name), ...(EXTRA_ALIASES[name] ?? [])]) {
      const i = byNorm.get(alias);
      if (i !== undefined) {
        out.set(name, i);
        break;
      }
    }
  }
  return out;
}

export type MouthRig = "visemas" | "arkit" | "nenhuma";
/** O que a malha tem para falar: visemas (≥ 3), ARKit (jawOpen) ou nada. */
export function mouthRigOf(names: Iterable<MorphName>): MouthRig {
  const set = new Set(names);
  const visemes = VISEMES.filter((v) => v !== "viseme_sil" && set.has(v)).length;
  if (visemes >= 3) return "visemas";
  return set.has("jawOpen") ? "arkit" : "nenhuma";
}

type Table = Partial<Record<MorphName, number>>;
/** Cada forma do kit em ARKit: a mandíbula dá a abertura; funil/bico/esticar dão a vogal. */
export const SHAPE_ARKIT: Record<MouthKey, Table> = {
  aberta: { jawOpen: 0.72, mouthLowerDownLeft: 0.3, mouthLowerDownRight: 0.3, mouthUpperUpLeft: 0.12, mouthUpperUpRight: 0.12 },
  ei: { jawOpen: 0.34, mouthStretchLeft: 0.45, mouthStretchRight: 0.45, mouthSmileLeft: 0.18, mouthSmileRight: 0.18, mouthLowerDownLeft: 0.2, mouthLowerDownRight: 0.2 },
  o: { jawOpen: 0.4, mouthFunnel: 0.65, mouthPucker: 0.35 },
  entreaberta: { jawOpen: 0.22, mouthLowerDownLeft: 0.15, mouthLowerDownRight: 0.15 },
  fv: { jawOpen: 0.08, mouthRollLower: 0.55, mouthUpperUpLeft: 0.25, mouthUpperUpRight: 0.25 },
  fechada: { mouthClose: 0.25, mouthPressLeft: 0.35, mouthPressRight: 0.35 },
};
export const SHAPE_VISEME: Record<MouthKey, Table> = {
  aberta: { viseme_aa: 1 },
  ei: { viseme_E: 0.8, viseme_I: 0.3 },
  o: { viseme_O: 0.85, viseme_U: 0.3 },
  entreaberta: { viseme_DD: 0.6, viseme_aa: 0.25 },
  fv: { viseme_FF: 1 },
  fechada: { viseme_PP: 1 },
};
/** Parte de cima (trilha de atuação do Reel) em ARKit. */
export const UPPER_ARKIT: Partial<Record<UpperKey, Table>> = {
  sobrancelhas: { browInnerUp: 0.7, browOuterUpLeft: 0.5, browOuterUpRight: 0.5 },
  pergunta: { browOuterUpLeft: 0.6, browInnerUp: 0.25, browDownRight: 0.3 },
  franzir: { browDownLeft: 0.65, browDownRight: 0.65, eyeSquintLeft: 0.2, eyeSquintRight: 0.2 },
  sorriso: { mouthSmileLeft: 0.6, mouthSmileRight: 0.6, cheekSquintLeft: 0.35, cheekSquintRight: 0.35 },
  semicerrado: { eyeBlinkLeft: 0.4, eyeBlinkRight: 0.4 },
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (e0: number, e1: number, x: number) => {
  const k = clamp((x - e0) / (e1 - e0));
  return k * k * (3 - 2 * k);
};
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Mesmo ritmo da `talkCurve` do rig (sílabas a cada π/10,5 s). */
const SYLLABLE_S = Math.PI / 10.5;
const VOWELS: MouthKey[] = ["aberta", "ei", "o", "aberta", "ei", "aberta"];

/**
 * Fala sem cues (fala teste, legenda sem áudio, volume do áudio): a abertura 0..1 vira formas de boca com
 * pesos contínuos. Cada sílaba sorteia (de forma estável em `t`) uma vogal, e a troca entre sílabas vizinhas é
 * um smoothstep (coarticulação). Pouca abertura puxa para "entreaberta"; quase nada, para o repouso.
 */
export function shapesFromOpen(open: number, t: number): Weights<MouthKey> {
  const o = clamp(open);
  if (o < 0.02) return {};
  const s = Math.floor(t / SYLLABLE_S);
  const f = t / SYLLABLE_S - s;
  const cur = VOWELS[Math.floor(hash(s) * VOWELS.length)];
  const next = VOWELS[Math.floor(hash(s + 1) * VOWELS.length)];
  const mixNext = smooth(0.75, 1, f);
  const w: Weights<MouthKey> = {};
  const add = (k: MouthKey, v: number) => (w[k] = (w[k] ?? 0) + v);
  // Abertura pequena: a forma da vogal entra aos poucos sobre a "entreaberta".
  const vowelPart = smooth(0.15, 0.55, o);
  add(cur, o * vowelPart * (1 - mixNext));
  add(next, o * vowelPart * mixNext);
  add("entreaberta", o * (1 - vowelPart));
  return w;
}

export type MorphPose = {
  /** Formas de boca com peso (soma ≤ 1; o resto é repouso). */
  mouth: Weights<MouthKey>;
  upper?: Weights<UpperKey>;
  feliz?: number;
  surpreso?: number;
  piscadinha?: number;
  /** Piscar 0..1. */
  blink?: number;
};

/**
 * Pesos de todos os morphs canônicos (os não usados vêm em 0, para "desligar" o quadro anterior). Com visemas na
 * malha, a boca usa os visemas; senão, a tabela ARKit. Expressões e piscar sempre por ARKit.
 */
export function morphWeights(p: MorphPose, rig: MouthRig): Record<MorphName, number> {
  const out = Object.fromEntries(MORPH_NAMES.map((n) => [n, 0])) as Record<MorphName, number>;
  const add = (t: Table, k: number) => {
    if (k <= 0) return;
    for (const [n, v] of Object.entries(t) as Array<[MorphName, number]>) out[n] += v * k;
  };
  const table = rig === "visemas" ? SHAPE_VISEME : SHAPE_ARKIT;
  let speech = 0;
  for (const [shape, k] of Object.entries(p.mouth) as Array<[MouthKey, number]>) {
    add(table[shape], k);
    speech += k;
  }
  if (rig === "visemas") out.viseme_sil = clamp(1 - speech);
  for (const [u, k] of Object.entries(p.upper ?? {}) as Array<[UpperKey, number]>) add(UPPER_ARKIT[u] ?? {}, k);
  const feliz = clamp(p.feliz ?? 0);
  const surpreso = clamp(p.surpreso ?? 0);
  const pisc = clamp(p.piscadinha ?? 0);
  add({ mouthSmileLeft: 0.7, mouthSmileRight: 0.7, cheekSquintLeft: 0.35, cheekSquintRight: 0.35, eyeSquintLeft: 0.15, eyeSquintRight: 0.15 }, feliz);
  add({ browInnerUp: 0.8, browOuterUpLeft: 0.6, browOuterUpRight: 0.6, eyeWideLeft: 0.5, eyeWideRight: 0.5, jawOpen: 0.25 }, surpreso);
  add({ mouthSmileLeft: 0.45, mouthSmileRight: 0.2, cheekSquintLeft: 0.4, browDownLeft: 0.2 }, pisc);
  // Fala viva: a sobrancelha sobe um pouco nos picos de abertura.
  add({ browInnerUp: 0.18 }, speech * 0.6);
  // Piscar (a piscadinha fecha o olho esquerdo; surpreso segura o piscar).
  const blink = clamp(p.blink ?? 0) * (1 - surpreso * 0.8);
  out.eyeBlinkLeft = Math.max(out.eyeBlinkLeft, blink, pisc);
  out.eyeBlinkRight = Math.max(out.eyeBlinkRight, blink);
  for (const n of MORPH_NAMES) out[n] = clamp(out[n]);
  return out;
}
