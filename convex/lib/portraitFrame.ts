// Qual retrato de estúdio desenhar em cada quadro do Reel (frente D4). Lógica pura e SEM estado: o Remotion
// renderiza quadros fora de ordem e em paralelo, então a histerese olha os quadros vizinhos pela função
// `mouthAt` em vez de lembrar do quadro anterior.
import type { CharacterLine, PortraitKey } from "./contracts/character";

/** Boca abre acima deste nível e só fecha abaixo de CLOSE (histerese: sem tremer entre os dois). */
export const MOUTH_OPEN = 0.34;
export const MOUTH_CLOSE = 0.18;
/** Quadros mínimos com a boca aberta depois de abrir (a troca não pisca quadro a quadro). */
export const MOUTH_HOLD = 2;
/** Pico forte da fala vira o sorriso aberto (feliz) nas falas alegres. */
export const MOUTH_PEAK = 0.78;

export type PortraitPick = {
  /** Boca 0..1 no quadro (lip-sync). */
  mouthAt: (frame: number) => number;
  frame: number;
  /** Piscada 0..1 no quadro (blinkAt). */
  blink: number;
  expression: NonNullable<CharacterLine["expression"]>;
  /** Retratos que existem (neutro sempre). */
  has: Partial<Record<PortraitKey, boolean>>;
};

/** A boca está aberta neste quadro? Abre em ≥ OPEN; segura por HOLD quadros; continua aberta enquanto > CLOSE. */
export function mouthOpenAt(mouthAt: (f: number) => number, frame: number): boolean {
  const m = mouthAt(frame);
  if (m >= MOUTH_OPEN) return true;
  if (m <= MOUTH_CLOSE) {
    // Abriu há pouco (pico nos últimos HOLD quadros): ainda aberta.
    for (let k = 1; k <= MOUTH_HOLD; k++) if (mouthAt(frame - k) >= MOUTH_OPEN) return true;
    return false;
  }
  // Zona do meio: aberta se veio de um quadro aberto (procura para trás até achar um extremo).
  for (let k = 1; k <= 12; k++) {
    const prev = mouthAt(frame - k);
    if (prev >= MOUTH_OPEN) return true;
    if (prev <= MOUTH_CLOSE) return false;
  }
  return false;
}

/**
 * Retrato do quadro:
 * - falando com a boca aberta → "falando" (ou "feliz" no pico forte de uma fala alegre);
 * - boca fechada → piscada se for a hora dela (e não está no meio de uma palavra), senão o de repouso:
 *   "feliz" quando a fala é alegre/piscadinha e o personagem está calado, "neutro" no resto.
 * Retrato que não existe cai para o neutro.
 */
export function portraitAt(p: PortraitPick): PortraitKey {
  const ok = (k: PortraitKey): PortraitKey => (k === "neutro" || p.has[k] ? k : "neutro");
  const m = p.mouthAt(p.frame);
  if (mouthOpenAt(p.mouthAt, p.frame)) {
    const happy = p.expression === "feliz" || p.expression === "piscadinha";
    if (happy && m >= MOUTH_PEAK && p.has.feliz) return "feliz";
    return p.has.falando ? "falando" : ok("feliz");
  }
  if (p.blink >= 0.5 && p.has.piscando) return "piscando";
  // Calado há um tempinho (fora da fala): o sorriso aberto de repouso nas falas alegres.
  let quiet = true;
  for (let k = 0; k <= 6; k++) if (p.mouthAt(p.frame - k) > MOUTH_CLOSE) quiet = false;
  if (quiet && p.expression === "piscadinha" && p.has.feliz) return "feliz";
  return "neutro";
}
