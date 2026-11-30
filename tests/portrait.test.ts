import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_PORTRAITS, demoConfig, normalizeConfig, normalizePortraits, portraitStorageIds } from "../convex/lib/characterCatalog";
import { decodePng, encodePng } from "../convex/lib/png";
import { mouthOpenAt, portraitAt } from "../convex/lib/portraitFrame";
import { chromaKey, cropResize, figureBox, mergeChanged, portraitCrop, sampleKey, type Rgba } from "../convex/lib/portraitImage";
import { colorName, isGreenish, keyColorFor, neutralPrompt } from "../convex/lib/portraitPrompt";
import { drawableCharacter } from "../convex/lib/render";
import { resolvePortraits } from "../convex/lib/reelCharacter";

/** Imagem w×h com fundo `bg` e um retângulo `fg` (x0..x1, y0..y1). */
function canvas(w: number, h: number, bg: number[], fg?: { color: number[]; x0: number; y0: number; x1: number; y1: number }): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = fg && x >= fg.x0 && x < fg.x1 && y >= fg.y0 && y < fg.y1;
      const c = inside ? fg.color : bg;
      data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
  return { data, width: w, height: h };
}
const px = (img: Rgba, x: number, y: number) => Array.from(img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

describe("chroma key", () => {
  const green = [8, 200, 12]; // verde "de JPEG": não é #00FF00 puro
  const skin = [198, 136, 99];

  it("amostra a cor do fundo pela borda", () => {
    const img = canvas(64, 64, green, { color: skin, x0: 20, y0: 10, x1: 44, y1: 64 });
    expect(sampleKey(img)).toEqual(green);
  });

  it("fundo vira transparente, personagem fica opaco e sem verde", () => {
    const img = canvas(64, 64, green, { color: skin, x0: 20, y0: 10, x1: 44, y1: 64 });
    const out = chromaKey(img);
    expect(px(out, 2, 2)[3]).toBe(0);
    expect(px(out, 32, 40)).toEqual([...skin, 255]);
  });

  it("despill: reflexo verde no cinza/branco é neutralizado, pele não muda", () => {
    const spill = [150, 190, 150]; // camisa clara com verde vazado
    const img = canvas(32, 32, green, { color: spill, x0: 8, y0: 8, x1: 24, y1: 32 });
    const [r, g, b, a] = px(chromaKey(img), 16, 20);
    expect(a).toBe(255);
    expect(g).toBeLessThanOrEqual(Math.max(r, b));
  });

  it("borda: alpha intermediário e cor desmisturada do fundo", () => {
    // Pixel de borda = 50% pele + 50% verde.
    const mix = skin.map((c, i) => Math.round((c + green[i]) / 2));
    const img = canvas(16, 16, green, { color: mix, x0: 6, y0: 6, x1: 10, y1: 16 });
    const [r, g, , a] = px(chromaKey(img, { key: green as [number, number, number] }), 8, 10);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(255);
    // A cor recuperada tende à pele (vermelho > verde), não ao verde.
    expect(g).toBeLessThanOrEqual(r);
  });

  it("fundo magenta também funciona (personagem de roupa verde)", () => {
    const magenta = [250, 4, 245];
    const shirt = [47, 125, 79];
    const out = chromaKey(canvas(32, 32, magenta, { color: shirt, x0: 8, y0: 8, x1: 24, y1: 32 }));
    expect(px(out, 1, 1)[3]).toBe(0);
    expect(px(out, 16, 20)).toEqual([...shirt, 255]);
  });
});

describe("expressões alinhadas e enquadramento", () => {
  it("mergeChanged: fora da região que mudou, os pixels são os do neutro", () => {
    const base = canvas(96, 96, [10, 200, 10], { color: [200, 140, 100], x0: 20, y0: 10, x1: 76, y1: 96 });
    const variant = canvas(96, 96, [10, 200, 10], { color: [200, 140, 100], x0: 20, y0: 10, x1: 76, y1: 96 });
    // "Boca aberta" no meio + ruído leve (JPEG) espalhado.
    for (let y = 40; y < 50; y++) for (let x = 40; x < 56; x++) variant.data.set([60, 20, 20], (y * 96 + x) * 4);
    for (let i = 0; i < variant.data.length; i += 4 * 7) variant.data[i] = Math.min(255, variant.data[i] + 6);
    const merged = mergeChanged(base, variant);
    expect(px(merged, 48, 45)[1]).toBe(20);
    expect(Math.abs(px(merged, 48, 45)[0] - 60)).toBeLessThanOrEqual(6);
    expect(px(merged, 5, 5)).toEqual(px(base, 5, 5));
    expect(px(merged, 70, 90)).toEqual(px(base, 70, 90));
  });

  it("figureBox + portraitCrop: topo da cabeça a 6% e cabeça centralizada", () => {
    const keyed = chromaKey(canvas(200, 200, [0, 255, 0], { color: [200, 140, 100], x0: 110, y0: 60, x1: 170, y1: 200 }));
    const box = figureBox(keyed)!;
    expect(box.top).toBe(60);
    const rect = portraitCrop(box, 200, 200);
    const out = cropResize(keyed, rect, 100);
    const top = figureBox(out)!;
    expect(top.top).toBeGreaterThanOrEqual(5);
    expect(top.top).toBeLessThanOrEqual(7);
    expect(Math.abs(top.headCx - 50)).toBeLessThanOrEqual(2);
    // Fora da imagem de origem (laterais) fica transparente.
    expect(px(out, 0, 50)[3]).toBe(0);
  });
});

describe("PNG", () => {
  it("encode → decode devolve os mesmos pixels (com alpha)", () => {
    const img = canvas(13, 7, [1, 2, 3], { color: [250, 128, 0], x0: 3, y0: 2, x1: 9, y1: 6 });
    img.data[3] = 0;
    img.data[7] = 77;
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(13);
    expect(back.height).toBe(7);
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });
});

describe("retrato por quadro", () => {
  const has = { feliz: true, falando: true, piscando: true };
  const series = (values: number[]) => (f: number) => values[f] ?? 0;

  it("histerese: abre em ≥ OPEN, segura e só fecha abaixo de CLOSE", () => {
    const m = series([0, 0.5, 0.25, 0.25, 0.1, 0.1, 0.1, 0.25]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((f) => mouthOpenAt(m, f))).toEqual([false, true, true, true, false, false, false, false]);
  });

  it("boca aberta → falando; pico forte em fala alegre → feliz; fechada → neutro", () => {
    const m = series([0, 0.5, 0.9, 0.1, 0, 0, 0, 0, 0, 0, 0]);
    expect(portraitAt({ mouthAt: m, frame: 1, blink: 0, expression: "neutro", has })).toBe("falando");
    expect(portraitAt({ mouthAt: m, frame: 2, blink: 0, expression: "feliz", has })).toBe("feliz");
    expect(portraitAt({ mouthAt: m, frame: 2, blink: 0, expression: "neutro", has })).toBe("falando");
    expect(portraitAt({ mouthAt: m, frame: 10, blink: 0, expression: "neutro", has })).toBe("neutro");
  });

  it("pisca só de boca fechada; piscadinha calada sorri; sem a variação, cai no neutro", () => {
    const quiet = series([]);
    expect(portraitAt({ mouthAt: quiet, frame: 5, blink: 1, expression: "feliz", has })).toBe("piscando");
    expect(portraitAt({ mouthAt: series([0.6, 0.6, 0.6]), frame: 1, blink: 1, expression: "feliz", has })).toBe("falando");
    expect(portraitAt({ mouthAt: quiet, frame: 10, blink: 0, expression: "piscadinha", has })).toBe("feliz");
    expect(portraitAt({ mouthAt: series([0.6, 0.6]), frame: 1, blink: 0, expression: "neutro", has: {} })).toBe("neutro");
    expect(portraitAt({ mouthAt: quiet, frame: 3, blink: 1, expression: "neutro", has: {} })).toBe("neutro");
  });
});

describe("prompt e contrato do retrato", () => {
  it("fundo magenta quando o personagem tem verde; verde no resto", () => {
    expect(isGreenish("#2f7d4f")).toBe(true);
    expect(isGreenish("#c68863")).toBe(false);
    expect(keyColorFor(demoConfig()).name).toBe("green");
    const verde = normalizeConfig({ ...demoConfig(), colors: { ...demoConfig().colors, avental: "#2f7d4f" } });
    expect(keyColorFor(verde).name).toBe("magenta");
    expect(neutralPrompt(verde, "estilizado", { hasRender: true, hasSelfie: false })).toContain("magenta (#FF00FF)");
  });

  it("descrição usa as cores e o bordado do config", () => {
    const p = neutralPrompt(demoConfig(), "realista", { hasRender: true, hasSelfie: true });
    expect(p).toContain('"BORA"');
    expect(p).toContain("#c2410c");
    expect(p).toContain("selfie");
    expect(colorName("#ffffff")).toBe("white");
  });

  it("avatar Avaturn feito a partir do Seu Bora não herda as peças dele no texto", () => {
    // Trocar o tipo para avatar realista mantém cabelo, bigode, avental e "BORA" no config (sobras do boneco).
    const avaturn = normalizeConfig({ ...demoConfig(), name: "Ricael", baseModel: "kg2abc123storageid" });
    for (const style of ["realista", "estilizado"] as const) {
      const p = neutralPrompt(avaturn, style, { hasRender: true, hasSelfie: false });
      expect(p).toContain('"Ricael"');
      expect(p).not.toContain("BORA");
      expect(p).not.toMatch(/bib apron|pencil|quiff|embroidered on the chest|#c2410c/i);
      expect(p).toContain("3D avatar made from a real person");
    }
  });

  it("boneco: a imagem manda nas proporções (cabeça redonda fica redonda)", () => {
    const p = neutralPrompt(demoConfig(), "estilizado", { hasRender: true, hasSelfie: false });
    expect(p).not.toMatch(/do not copy its toy proportions|head not oversized/i);
    expect(p).toContain("very round, it stays big and very round");
    expect(p).toContain("follow the image");
  });

  it("normalizeConfig guarda retratos válidos e descarta lixo", () => {
    const c = normalizeConfig({ ...demoConfig(), portraits: DEMO_PORTRAITS, portraitStyle: "estilizado" });
    expect(c.portraits).toEqual(DEMO_PORTRAITS);
    expect(c.portraitStyle).toBe("estilizado");
    expect(normalizePortraits({ neutro: "https://evil.example/x.png" })).toBeUndefined();
    expect(normalizePortraits({ feliz: "/characters/portraits/a/feliz.png" })).toBeUndefined();
    expect(normalizePortraits({ neutro: "kg2abcdefghijklmnopqrstu", feliz: "../x" })).toEqual({ neutro: "kg2abcdefghijklmnopqrstu" });
    expect(portraitStorageIds({ ...DEMO_PORTRAITS, falando: "kg2abcdefghijklmnopqrstu" })).toEqual(["kg2abcdefghijklmnopqrstu"]);
  });

  it("os PNGs do Seu Bora existem em public/", () => {
    for (const p of Object.values(DEMO_PORTRAITS)) expect(existsSync(join(__dirname, "..", "public", p!))).toBe(true);
  });

  it("Reel: retrato basta para desenhar; URLs resolvidas, sem neutro nada", () => {
    expect(drawableCharacter({ name: "x", lines: [], mode: "2d", portraits: { neutro: "https://a/n.png" } })).toBeTruthy();
    expect(resolvePortraits({ neutro: "/characters/portraits/seu-bora/neutro.png", feliz: null }, (u) => `https://site${u}`)).toEqual({
      neutro: "https://site/characters/portraits/seu-bora/neutro.png",
    });
    expect(resolvePortraits({ feliz: "/x.png" }, (u) => u)).toBeUndefined();
    expect(resolvePortraits({ neutro: "/x.png" }, () => undefined)).toBeUndefined();
  });
});
