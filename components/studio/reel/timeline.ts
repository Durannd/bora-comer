// Linha do tempo do Reel (pura, testável): quadros de cada take a 30 fps, sem take abaixo de 0,8 s.
export const REEL_FPS = 30;
export const REEL_WIDTH = 1080;
export const REEL_HEIGHT = 1920;
/** Teto do Reel renderizado no navegador (memória do aparelho e limite prático do Instagram). */
export const REEL_MAX_SECONDS = 60;
/** Cartão final com a chamada (CTA). */
export const CTA_SECONDS = 2;

export type ReelTake = { src: string; kind: "image" | "video"; start: number; end: number; overlay: string };

export type TimelineItem = { from: number; frames: number };

export function takeSeconds(t: Pick<ReelTake, "start" | "end">): number {
  return Math.max(0.8, t.end - t.start);
}

export function buildTimeline(takes: Array<Pick<ReelTake, "start" | "end">>, fps = REEL_FPS): { items: TimelineItem[]; total: number } {
  const items: TimelineItem[] = [];
  let from = 0;
  for (const t of takes) {
    const frames = Math.round(takeSeconds(t) * fps);
    if (from + frames > REEL_MAX_SECONDS * fps) break;
    items.push({ from, frames });
    from += frames;
  }
  return { items, total: Math.max(1, from) };
}
