import { describe, expect, it } from "vitest";
import { actingBlinkAt, buildActing, headAt, MIN_HOLD, upperAt } from "../convex/lib/acting";
import { normalizeFaceKit } from "../convex/lib/characterCatalog";
import { faceFrame } from "../convex/lib/faceFrame";
import { bestShift, compositePatch, extractPatch, faceKitKind } from "../convex/lib/faceKit";
import { patchesFromVariants } from "../convex/lib/faceKitGen";
import type { Rgba } from "../convex/lib/portraitImage";
import { pcmToWav } from "../convex/lib/wav";
import { classifyWindow, CUE_MIN_MS, enforceMinimum, mouthCuesFromText, mouthCuesFromWav, shapeAtMs, voiceRange, visemeFeatures } from "../convex/lib/visemes";

const RATE = 24000;

function wavOf(parts: Array<{ ms: number; gen: (t: number) => number }>): Uint8Array {
  const total = parts.reduce((s, p) => s + Math.round((p.ms * RATE) / 1000), 0);
  const pcm = new Uint8Array(total * 2);
  const view = new DataView(pcm.buffer);
  let i = 0;
  for (const p of parts) {
    const n = Math.round((p.ms * RATE) / 1000);
    for (let k = 0; k < n; k++, i++) view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, p.gen(i / RATE))) * 32000), true);
  }
  return pcmToWav(pcm, RATE);
}

const silence = () => 0;
// Vogal sintética: fundamental 140 Hz + formantes (harmônicos fortes perto de f1/f2).
const vowel = (f1: number, f2: number, amp = 0.6) => (t: number) =>
  amp * (0.4 * Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * f1 * t) + 0.35 * Math.sin(2 * Math.PI * f2 * t));
let seed = 1;
const noise = (amp: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return amp * ((seed / 2147483647) * 2 - 1);
};

describe("visemas (PCM → formas de boca)", () => {
  it("silêncio é repouso, vogal abre, chiado é fricativa", () => {
    const wav = wavOf([
      { ms: 300, gen: silence },
      { ms: 300, gen: vowel(750, 1200) },
      { ms: 300, gen: noise(0.5) },
      { ms: 300, gen: silence },
    ]);
    const cues = mouthCuesFromWav(wav);
    expect(shapeAtMs(cues, 100)).toBe("repouso");
    expect(["aberta", "entreaberta", "ei", "o"]).toContain(shapeAtMs(cues, 450));
    expect(["entreaberta", "fv"]).toContain(shapeAtMs(cues, 750));
    expect(shapeAtMs(cues, 1100)).toBe("repouso");
    expect(cues[cues.length - 1].s).toBe("repouso");
  });

  it("vogal com formantes baixos vira 'o' e com formantes altos vira 'ei' (relativo à voz)", () => {
    const wav = wavOf([
      { ms: 400, gen: vowel(350, 700) },
      { ms: 400, gen: vowel(500, 1300) },
      { ms: 400, gen: vowel(320, 2400) },
    ]);
    const cues = mouthCuesFromWav(wav);
    expect(shapeAtMs(cues, 200)).toBe("o");
    expect(shapeAtMs(cues, 1000)).toBe("ei");
  });

  it("classificador: energia baixa sem agudos fecha a boca", () => {
    const range = voiceRange([]);
    expect(classifyWindow({ energy: 0.02, zcr: 0.01, centroid: 500, highRatio: 0 }, range)).toBe("repouso");
    expect(classifyWindow({ energy: 0.1, zcr: 0.02, centroid: 400, highRatio: 0.05 }, range)).toBe("fechada");
    expect(classifyWindow({ energy: 0.9, zcr: 0.05, centroid: 1000, highRatio: 0.05 }, range)).toBe("aberta");
    expect(classifyWindow({ energy: 0.2, zcr: 0.4, centroid: 3000, highRatio: 0.7 }, range)).toBe("fv");
  });

  it("nenhuma forma dura menos de 2 quadros e a boca fecha no fim", () => {
    const cues = enforceMinimum(
      [
        { t: 0, s: "aberta" },
        { t: 30, s: "o" },
        { t: 60, s: "ei" },
        { t: 300, s: "fechada" },
      ],
      500,
    );
    for (let i = 0; i + 1 < cues.length; i++) expect(cues[i + 1].t - cues[i].t).toBeGreaterThanOrEqual(CUE_MIN_MS);
    expect(cues[cues.length - 1].s).toBe("repouso");
  });

  it("sem áudio, as letras dão a forma: 'bora' fecha no b e abre no a", () => {
    const cues = mouthCuesFromText("bora", 600);
    expect(cues[0].s).toBe("fechada");
    expect(cues.map((c) => c.s)).toContain("o");
    expect(cues.map((c) => c.s)).toContain("aberta");
    expect(cues[cues.length - 1].s).toBe("repouso");
  });

  it("features ignoram cauda menor que uma janela", () => {
    expect(visemeFeatures(new Float32Array(100), RATE)).toEqual([]);
  });
});

describe("quadro do rosto (kit)", () => {
  const base = {
    fps: 30,
    hasMouth: (s: string) => s !== "repouso" && s !== "fv",
    hasUpper: (s: string) => s !== "N" && s !== "pergunta",
    hasBlink: true,
    baseBlink: 0,
  };
  it("olhar de lado troca seco (sem íris em dobro) e o que falta no kit cai no mais próximo", () => {
    const acting = { track: [{ t: 0, s: "N" as const }, { t: 1000, s: "olharE" as const }, { t: 2000, s: "pergunta" as const }], nods: [], tilts: [], blinks: [] };
    const ff = faceFrame({ ...base, acting, frame: 30, shapeAt: () => "fv" });
    expect(ff.upper).toEqual([{ k: "olharE", o: 1 }]);
    expect(ff.mouth).toEqual([{ k: "entreaberta", o: 1 }]);
    const q = faceFrame({ ...base, acting, frame: 70, shapeAt: () => "repouso" });
    expect(q.upper.map((l) => l.k)).toEqual(["sobrancelhas"]);
    expect(q.mouth).toEqual([]);
  });
  it("depois da fala, volta a piscada de base (cartão final)", () => {
    const acting = { track: [{ t: 0, s: "N" as const }], nods: [], tilts: [], blinks: [500] };
    expect(faceFrame({ ...base, acting, frame: 200, shapeAt: () => "repouso", baseBlink: 1 }).blink).toBe("fechado");
    expect(faceFrame({ ...base, acting, frame: 30, shapeAt: () => "repouso", baseBlink: 1 }).blink).toBeNull();
  });
});

describe("direção de atuação", () => {
  const stateAt = (track: { t: number; s: string }[], ms: number) => [...track].reverse().find((x) => x.t <= ms)?.s ?? "N";

  it("pergunta levanta a sobrancelha e inclina a cabeça", () => {
    const a = buildActing({ text: "Já provou a coxinha de costela?", durationMs: 2400 });
    expect(a.track.some((x) => x.s === "pergunta")).toBe(true);
    expect(a.tilts.length).toBe(1);
    expect(headAt(a, Math.round((a.tilts[0].a / 1000) * 30) + 10, 30).tilt).toBeGreaterThan(0.5);
  });

  it("problema franze, positivo sorri, ênfase acena", () => {
    const p = buildActing({ text: "Fila demorada e comida fria, ninguém merece.", durationMs: 3000 });
    expect(p.track.some((x) => x.s === "franzir")).toBe(true);
    const g = buildActing({ text: "Saiu quentinho agora, uma delícia!", durationMs: 3000 });
    expect(g.track.some((x) => x.s === "sorriso")).toBe(true);
    expect(g.nods.length).toBeGreaterThan(0);
  });

  it("expressão da fala puxa o fim: feliz termina sorrindo", () => {
    const a = buildActing({ text: "Passa aqui na loja amanhã cedo", durationMs: 2500, expression: "feliz" });
    expect(stateAt(a.track, 2600)).toBe("sorriso");
  });

  it("nenhuma expressão dura menos de 0,6 s (exceto a última)", () => {
    const a = buildActing({
      text: "Zero fila? Nada de comida fria! Tudo quentinho, só hoje, sempre bom, demais, agora!",
      durationMs: 4200,
    });
    for (let i = 1; i + 1 < a.track.length; i++) expect(a.track[i + 1].t - a.track[i].t).toBeGreaterThanOrEqual(Math.floor((MIN_HOLD * 1000) / 30) - 1);
  });

  it("pausas reais (cues) viram olhar de lado e piscada", () => {
    const cues = [
      { t: 0, s: "repouso" as const },
      { t: 100, s: "aberta" as const },
      { t: 900, s: "repouso" as const },
      { t: 1300, s: "ei" as const },
      { t: 2200, s: "repouso" as const },
    ];
    const a = buildActing({ text: "Então pessoal. Tem pastel de carne.", durationMs: 2400, cues });
    expect(a.track.some((x) => x.s.startsWith("olhar"))).toBe(true);
    expect(a.blinks.some((b) => b >= 900 && b <= 1000)).toBe(true);
    const f = Math.round((a.blinks[0] * 30) / 1000) + 1;
    expect(actingBlinkAt(a, f, 30)).toBeGreaterThan(0);
  });

  it("crossfade da parte de cima vai de 0 a 1 em poucos quadros", () => {
    const track = [
      { t: 0, s: "N" as const },
      { t: 1000, s: "sorriso" as const },
    ];
    expect(upperAt(track, 30, 30)).toMatchObject({ cur: "sorriso", prev: "N" });
    expect(upperAt(track, 30, 30).blend).toBeLessThan(0.5);
    expect(upperAt(track, 35, 30).blend).toBe(1);
  });
});

function img(w: number, h: number, fill: (x: number, y: number) => [number, number, number, number]): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  return { data, width: w, height: h };
}

describe("recorte por diferença", () => {
  const W = 256;
  // Personagem: disco opaco com textura (para o alinhamento ter o que casar).
  const tex = (x: number, y: number): [number, number, number, number] => {
    const inside = (x - 128) ** 2 + (y - 128) ** 2 < 110 ** 2;
    return inside ? [150 + ((x * 7 + y * 3) % 40), 110 + ((x * 5) % 30), 90 + ((y * 11) % 25), 255] : [0, 0, 0, 0];
  };
  const base = img(W, W, tex);
  // Variação: a "boca" (retângulo 60..110 × 160..190) mudou de cor, e a imagem veio deslocada 2 px para a direita.
  const variant = img(W, W, (x, y) => {
    const sx = x - 2;
    const t = tex(sx, y);
    if (sx >= 100 && sx < 160 && y >= 160 && y < 190 && t[3]) return [40, 20, 20, 255];
    return t;
  });

  it("acha o deslocamento", () => {
    expect(bestShift(base, variant, 4)).toEqual({ dx: -2, dy: 0 });
  });

  it("recorta só a região que mudou, com borda suave", () => {
    const r = extractPatch(base, variant)!;
    expect(r).not.toBeNull();
    const [x0, y0, x1, y1] = r.box;
    expect(x0).toBeLessThanOrEqual(100);
    expect(x1).toBeGreaterThanOrEqual(160);
    expect(y0).toBeLessThanOrEqual(160);
    expect(y1).toBeGreaterThanOrEqual(190);
    expect((x1 - x0) * (y1 - y0)).toBeLessThan(W * W * 0.25);
    // Centro opaco e escuro; borda do recorte transparente.
    const cx = 130 - x0;
    const cy = 175 - y0;
    const c = (cy * r.patch.width + cx) * 4;
    expect(r.patch.data[c + 3]).toBeGreaterThan(240);
    expect(r.patch.data[c]).toBeLessThan(70);
    expect(r.patch.data[3]).toBeLessThan(10);
    // Composto: fora da caixa, igual ao neutro.
    const comp = compositePatch(base, r.patch, r.box);
    const far = (40 * W + 128) * 4;
    expect(comp.data[far]).toBe(base.data[far]);
  });

  it("sem mudança, sem recorte; mudança no quadro todo, recusa", () => {
    expect(extractPatch(base, base)).toBeNull();
    const all = img(W, W, (x, y) => (tex(x, y)[3] ? [20, 200, 20, 255] : [0, 0, 0, 0]));
    expect(extractPatch(base, all)).toBeNull();
  });

  it("boca que mexeu nos olhos é recortada da linha da boca para baixo; a parte de cima não pega a boca", () => {
    const paint = (rects: Array<[number, number, number, number, [number, number, number]]>) =>
      img(W, W, (x, y) => {
        const t = tex(x, y);
        if (!t[3]) return t;
        for (const [x0, y0, x1, y1, c] of rects) if (x >= x0 && x < x1 && y >= y0 && y < y1) return [...c, 255];
        return t;
      });
    const MOUTH: [number, number, number, number, [number, number, number]] = [100, 160, 160, 190, [40, 20, 20]];
    const EYES: [number, number, number, number, [number, number, number]] = [90, 80, 170, 100, [250, 250, 250]];
    const out = patchesFromVariants(base, {
      mouth: { fechada: paint([MOUTH]), o: paint([[110, 165, 150, 195, [60, 20, 30]]]), aberta: paint([[100, 160, 160, 200, [30, 10, 10]], EYES]) },
      upper: { sobrancelhas: paint([EYES, [100, 170, 160, 185, [0, 0, 0]]]) },
    });
    expect(out.rejected).toEqual([]);
    // A boca aberta não leva os olhos junto.
    expect(out.mouth.aberta!.box[1]).toBeGreaterThan(120);
    // A parte de cima não leva a boca.
    expect(out.upper.sobrancelhas!.box[3]).toBeLessThan(190);
    expect(out.upper.sobrancelhas!.box[1]).toBeLessThanOrEqual(80);
  });

  it("tipo do personagem para os prompts", () => {
    expect(faceKitKind({ style: "estilizado" }, "estilizado")).toBe("humano");
    expect(faceKitKind({ style: "mascote", parts: { especie: "cachorro" } }, "mascote")).toBe("mascote");
    expect(faceKitKind({ style: "mascote", parts: { especie: "coxinha" } }, "mascote")).toBe("objeto");
  });

  it("kit: só recortes válidos (caminho público do kit ou storageId) e caixas dentro do retrato", () => {
    const kit = normalizeFaceKit({
      size: 1024,
      kind: "humano",
      mouth: { aberta: { src: "/characters/portraits/seu-bora/kit/mouth-aberta.png", box: [362, 314, 669, 551] }, o: { src: "https://evil/x.png", box: [0, 0, 10, 10] } },
      upper: { sorriso: { src: "kg2abcdefabcdefabcdef", box: [343, 134, 689, 391] }, franzir: { src: "kg2abcdefabcdefabcdef", box: [0, 0, 5000, 10] } },
    });
    expect(kit?.mouth.aberta?.box).toEqual([362, 314, 669, 551]);
    expect(kit?.mouth.o).toBeUndefined();
    expect(kit?.upper.sorriso).toBeDefined();
    expect(kit?.upper.franzir).toBeUndefined();
    expect(normalizeFaceKit({ size: 1024, mouth: {}, upper: {} })).toBeUndefined();
  });
});
