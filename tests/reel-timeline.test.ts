import { describe, expect, it } from "vitest";
import { buildTimeline, REEL_FPS, REEL_MAX_SECONDS, takeSeconds } from "../components/studio/reel/timeline";

describe("linha do tempo do Reel", () => {
  it("encaixa os takes em sequência a 30 fps", () => {
    const { items, total } = buildTimeline([
      { start: 0, end: 2.5 },
      { start: 4, end: 7 },
    ]);
    expect(items).toEqual([
      { from: 0, frames: 75 },
      { from: 75, frames: 90 },
    ]);
    expect(total).toBe(165);
  });

  it("take curto vira 0,8 s e o total não passa do teto", () => {
    expect(takeSeconds({ start: 3, end: 3.1 })).toBe(0.8);
    const many = Array.from({ length: 40 }, () => ({ start: 0, end: 3 }));
    expect(buildTimeline(many).total).toBeLessThanOrEqual(REEL_MAX_SECONDS * REEL_FPS);
  });
});
