// O que desenhar do kit de rosto em cada quadro do Reel (frente D5). Lógica pura e SEM estado (o Remotion
// renderiza quadros fora de ordem e em paralelo): camadas da parte de cima com crossfade, boca pelas cues
// com 1 quadro de antecipação e crossfade curto, piscada, aceno e inclinação de cabeça.
import { actingBlinkAt, headAt, UPPER_FALLBACK, upperAt } from "./acting";
import type { ActingTrack, MouthShape, UpperState } from "./contracts/character";
import { SHAPE_FALLBACK } from "./visemes";

/** A boca antecipa o som em 1 quadro. */
export const MOUTH_LEAD_FRAMES = 1;

export type FaceLayer<K extends string> = { k: K; o: number };
export type FaceFrame = {
  upper: Array<FaceLayer<Exclude<UpperState, "N">>>;
  mouth: Array<FaceLayer<Exclude<MouthShape, "repouso">>>;
  /** "fechado" = recorte de olhos fechados; "meio" = semicerrado (início/fim da piscada). */
  blink: "fechado" | "meio" | null;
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

export function faceFrame(p: {
  /** Forma da boca no quadro da fala (já com a antecipação aplicada por quem chama, ou não). */
  shapeAt: (frame: number) => MouthShape;
  acting: ActingTrack;
  frame: number;
  fps: number;
  hasMouth: (s: MouthShape) => boolean;
  hasUpper: (s: UpperState) => boolean;
  hasBlink: boolean;
  /** Piscada de base (fora da fala ou sem trilha): 0..1. */
  baseBlink: number;
}): FaceFrame {
  const { frame, fps } = p;
  // Parte de cima: atual por cima da anterior, entrando com smoothstep.
  const raw = upperAt(p.acting.track, frame, fps);
  // Olhar de lado é troca seca (sacada): com crossfade, a íris apareceria em dobro.
  const u = raw.cur.startsWith("olhar") || raw.prev.startsWith("olhar") ? { ...raw, blend: 1 } : raw;
  const cur = availableUpper(u.cur, p.hasUpper);
  const prev = availableUpper(u.prev, p.hasUpper);
  const upper: FaceFrame["upper"] = [];
  if (u.blend < 1 && prev !== "N" && prev !== cur) upper.push({ k: prev, o: cur === "N" ? 1 - u.blend : 1 });
  if (cur !== "N") upper.push({ k: cur, o: prev === cur ? 1 : u.blend });
  // Boca: forma do quadro (com antecipação) e, na troca, meio quadro de mistura com a anterior.
  const f = frame + MOUTH_LEAD_FRAMES;
  const m = availableShape(p.shapeAt(f), p.hasMouth);
  const mp = availableShape(p.shapeAt(f - 1), p.hasMouth);
  const mouth: FaceFrame["mouth"] = [];
  if (mp !== m && mp !== "repouso") mouth.push({ k: mp, o: m === "repouso" ? 0.5 : 1 });
  if (m !== "repouso") mouth.push({ k: m, o: mp !== m ? 0.5 : 1 });
  // Piscada: a da trilha (pausas e ritmo) na fala; a de base fora dela.
  // Depois da última piscada da trilha (+1,5 s, ex.: o personagem fica no cartão final), volta a de base.
  const lastBlink = p.acting.blinks.length ? p.acting.blinks[p.acting.blinks.length - 1] : -Infinity;
  const past = (frame * 1000) / fps > Math.max(lastBlink + 1500, p.acting.track[p.acting.track.length - 1]?.t ?? 0);
  const b = Math.max(actingBlinkAt(p.acting, frame, fps), !p.acting.blinks.length || past ? p.baseBlink : 0);
  const blink = !p.hasBlink ? null : b >= 0.9 ? "fechado" : b >= 0.4 ? (p.hasUpper("semicerrado") ? "meio" : "fechado") : null;
  const { nod, tilt } = headAt(p.acting, frame, fps);
  return { upper, mouth, blink, nod, tilt };
}
