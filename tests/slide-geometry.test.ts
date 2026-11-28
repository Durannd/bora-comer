import { describe, expect, it } from "vitest";
import { coverCrop, isSideAnchor, layerBox, STICKER_BOX, transformToPatch } from "../components/studio/konva/geometry";
import { missingMedia } from "../components/studio/konva/media-cache";
import { imageLayer, shapeLayer, stickerLayer, textLayer } from "../convex/lib/slides";

const W = 1080;
const H = 1350;
const still = (x: number, y: number, rotation = 0) => ({ x, y, scaleX: 1, scaleY: 1, rotation });

describe("layerBox", () => {
  it("forma/imagem usam w da largura e h da altura; figurinha é quadrada", () => {
    expect(layerBox(shapeLayer("retangulo", { w: 0.5, h: 0.2 }), W, H)).toEqual({ w: 540, h: 270 });
    expect(layerBox(imageLayer("m", { w: 0.4, h: 0.4 }), W, H)).toEqual({ w: 432, h: 540 });
    const s = layerBox(stickerLayer("🔥", { size: 0.1 }), W, H);
    expect(s.w).toBeCloseTo(108 * STICKER_BOX);
    expect(s.h).toBeCloseTo(s.w);
    expect(layerBox(textLayer("x", { maxWidth: 0.5 }), W, H, 80)).toEqual({ w: 540, h: 80 });
  });
});

describe("transformToPatch", () => {
  it("arrastar só muda o centro (em frações) e não cria rotation à toa", () => {
    expect(transformToPatch(shapeLayer("selo"), still(270, 675), W, H)).toEqual({ x: 0.25, y: 0.5 });
  });

  it("giro vai para 0–360 e fica registrado", () => {
    const p = transformToPatch(stickerLayer("🔥"), still(540, 675, -45), W, H);
    expect(p.rotation).toBe(315);
    // Voltar a 0 numa camada já girada grava 0 (não deixa o giro antigo).
    expect(transformToPatch(stickerLayer("🔥", { rotation: 30 }), still(540, 675, 0), W, H).rotation).toBe(0);
  });

  it("forma: escala vira w/h e respeita os limites", () => {
    const p = transformToPatch(shapeLayer("retangulo", { w: 0.5, h: 0.2 }), { x: 540, y: 675, scaleX: 2, scaleY: 0.5, rotation: 0 }, W, H);
    expect([p.w, p.h]).toEqual([1, 0.1]);
    const big = transformToPatch(shapeLayer("faixa", { w: 1.2 }), { x: 540, y: 675, scaleX: 3, scaleY: 1, rotation: 0 }, W, H);
    expect(big.w).toBe(1.6);
  });

  it("texto: alça lateral muda só a largura; alça de canto muda fonte e largura", () => {
    const t = textLayer("Oi", { size: 0.06, maxWidth: 0.5 });
    const side = transformToPatch(t, { x: 540, y: 675, scaleX: 1.5, scaleY: 1, rotation: 0 }, W, H, "middle-right");
    expect(side.maxWidth).toBe(0.75);
    expect(side.size).toBeUndefined();
    const corner = transformToPatch(t, { x: 540, y: 675, scaleX: 2, scaleY: 2, rotation: 0 }, W, H, "bottom-right");
    expect(corner.size).toBe(0.12);
    expect(corner.maxWidth).toBe(1);
  });

  it("figurinha escala pelo tamanho e fica na faixa", () => {
    expect(transformToPatch(stickerLayer("⭐", { size: 0.2 }), { x: 0, y: 0, scaleX: 1.5, scaleY: 1.5, rotation: 0 }, W, H).size).toBeCloseTo(0.3);
    expect(transformToPatch(stickerLayer("⭐", { size: 0.2 }), { x: 0, y: 0, scaleX: 9, scaleY: 9, rotation: 0 }, W, H).size).toBe(0.6);
  });

  it("centro fora do slide é preso em 0–1", () => {
    expect(transformToPatch(imageLayer("m"), still(-50, 99999), W, H)).toMatchObject({ x: 0, y: 1 });
  });
});

describe("auxiliares", () => {
  it("isSideAnchor reconhece só as alças do meio", () => {
    expect(isSideAnchor("middle-left")).toBe(true);
    expect(isSideAnchor("top-left")).toBe(false);
    expect(isSideAnchor(null)).toBe(false);
  });

  it("missingMedia aponta fundo e foto sobreposta sem URL (exportar agora sairia sem elas)", () => {
    const slide = { mediaId: "m1", layers: [imageLayer("m2"), imageLayer("m3")] };
    const known = new Map([
      ["m1", { url: "https://x/1.jpg", kind: "image" as const }],
      ["m2", { url: null, kind: "image" as const }],
    ]);
    expect(missingMedia(slide, (id) => known.get(id))).toEqual(["m2", "m3"]);
    expect(missingMedia({ bg: "#000000", layers: [] }, () => undefined)).toEqual([]);
  });

  it("coverCrop recorta como object-fit: cover", () => {
    expect(coverCrop(2000, 1000, 500, 500)).toEqual({ x: 500, y: 0, width: 1000, height: 1000 });
  });
});
