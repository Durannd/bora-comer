// Rosto procedural (D8): formas de boca e parte de cima com peso viram alvos do rig.
import { describe, expect, it } from "vitest";
import { MOUTH_TARGETS, proceduralFace } from "../convex/lib/characterFace";

describe("proceduralFace", () => {
  it("repouso: boca fechada, olhos abertos, sobrancelhas no lugar", () => {
    const f = proceduralFace({});
    expect(f.open).toBe(0);
    expect(f.lids).toEqual([0, 0]);
    expect(f.brows.every((b) => b.lift === 0 && b.tilt === 0)).toBe(true);
  });

  it("forma cheia dá a abertura da forma; mistura dá a média ponderada", () => {
    expect(proceduralFace({ mouth: { aberta: 1 } }).open).toBeCloseTo(MOUTH_TARGETS.aberta.open);
    const mix = proceduralFace({ mouth: { aberta: 0.5, fechada: 0.5 } });
    expect(mix.open).toBeCloseTo(0.5);
    expect(proceduralFace({ mouth: { o: 1 } }).round).toBe(1);
    expect(proceduralFace({ mouth: { ei: 1 } }).wide).toBeGreaterThan(1.2);
    expect(proceduralFace({ mouth: { o: 1 } }).wide).toBeLessThan(0.8);
  });

  it("pergunta levanta uma sobrancelha só; franzir desce e aproxima as duas", () => {
    const q = proceduralFace({ upper: { pergunta: 1 } });
    expect(q.brows[0].lift).toBeGreaterThan(0.05);
    expect(q.brows[1].lift).toBeLessThan(0);
    const fr = proceduralFace({ upper: { franzir: 1 } });
    expect(fr.brows.every((b) => b.lift < 0 && b.inward > 0 && b.tilt < 0)).toBe(true);
    expect(fr.smile).toBeLessThan(proceduralFace({}).smile);
  });

  it("piscadinha fecha só o olho esquerdo; piscada fecha os dois; surpreso não pisca", () => {
    expect(proceduralFace({ piscadinha: 1 }).lids).toEqual([1, 0]);
    expect(proceduralFace({ blink: 1 }).lids).toEqual([1, 1]);
    expect(proceduralFace({ blink: 1, surpreso: 1 }).lids).toEqual([0, 0]);
  });

  it("olhar de lado e para cima mexe a íris dentro dos limites", () => {
    expect(proceduralFace({ upper: { olharD: 1 } }).look.x).toBe(1);
    expect(proceduralFace({ upper: { olharE: 1 }, look: { x: -0.8, y: 0 } }).look.x).toBe(-1);
    expect(proceduralFace({ upper: { olharCima: 1 } }).look.y).toBe(1);
  });

  it("surpreso sem fala vira boca em o; feliz abre um sorriso", () => {
    const s = proceduralFace({ surpreso: 1 });
    expect(s.open).toBeGreaterThan(0.5);
    expect(s.round).toBeGreaterThan(0.5);
    const h = proceduralFace({ feliz: 1 });
    expect(h.happyEyes).toBe(1);
    expect(h.smile).toBe(1);
    expect(h.round).toBe(0);
  });
});
