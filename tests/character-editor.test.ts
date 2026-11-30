// Criador passo a passo (D8): passos, histórico, sorteio, presets e texto dos sliders.
import { describe, expect, it } from "vitest";
import { baseModelOf, defaultConfig, demoConfig, MORPHS, normalizeConfig, speciesOf } from "../convex/lib/characterCatalog";
import {
  applyFacePreset,
  applySpecies,
  createHistory,
  endGesture,
  FACE_PRESETS,
  nextStep,
  pushHistory,
  randomConfig,
  redo,
  sliderText,
  slidersFor,
  stepsFor,
  undo,
} from "../convex/lib/characterEditor";

describe("passos", () => {
  it("gente e mascote passam por todos; avatar próprio pula rosto, cabelo e roupa", () => {
    expect(stepsFor("boneco").map((s) => s.id)).toEqual(["tipo", "rosto", "cabelo", "roupa", "voz", "pronto"]);
    expect(stepsFor("proprio").map((s) => s.id)).toEqual(["tipo", "voz", "pronto"]);
  });
  it("rosto e cabelo aproximam a câmera; roupa mostra o corpo", () => {
    const focus = Object.fromEntries(stepsFor("boneco").map((s) => [s.id, s.focus]));
    expect(focus).toMatchObject({ rosto: "rosto", cabelo: "rosto", roupa: "corpo" });
  });
  it("avançar e voltar param nas pontas", () => {
    expect(nextStep("boneco", "tipo", -1)).toBe("tipo");
    expect(nextStep("boneco", "tipo", 1)).toBe("rosto");
    expect(nextStep("boneco", "pronto", 1)).toBe("pronto");
    expect(nextStep("proprio", "tipo", 1)).toBe("voz");
  });
});

describe("histórico", () => {
  it("desfaz e refaz", () => {
    let h = createHistory(1);
    h = pushHistory(h, 2);
    h = pushHistory(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = undo(h);
    expect(h.present).toBe(1);
    expect(undo(h)).toBe(h);
    h = redo(h);
    expect(h.present).toBe(2);
    h = pushHistory(h, 9);
    expect(h.future).toEqual([]);
    expect(redo(h)).toBe(h);
  });
  it("arrastar um slider (mesmo gesto) vira um passo só", () => {
    let h = createHistory(0);
    for (const v of [0.1, 0.2, 0.3, 0.4]) h = pushHistory(h, v, "morph:altura");
    h = endGesture(h);
    h = pushHistory(h, 0.5, "morph:altura");
    expect(h.past).toEqual([0, 0.4]);
    expect(undo(h).present).toBe(0.4);
    expect(undo(undo(h)).present).toBe(0);
  });
});

describe("aleatório", () => {
  it("mesma semente, mesmo personagem; semente diferente muda", () => {
    const base = demoConfig();
    expect(randomConfig(base, 7)).toEqual(randomConfig(base, 7));
    expect(JSON.stringify(randomConfig(base, 7))).not.toBe(JSON.stringify(randomConfig(base, 8)));
  });
  it("mantém nome, voz, marca e cor do avental; o resultado já vem normalizado", () => {
    const base = demoConfig();
    for (let s = 1; s < 30; s++) {
      const r = randomConfig(base, s);
      expect(r).toEqual(normalizeConfig(r));
      expect(r).toMatchObject({ name: base.name, voice: base.voice, logoText: base.logoText });
      expect(r.colors.avental).toBe(base.colors.avental);
      expect(baseModelOf(r.baseModel).kind).toBe("boneco");
    }
  });
  it("mascote sorteia espécie com as cores dela", () => {
    const m = normalizeConfig({ ...demoConfig(), baseModel: "mascote" });
    const r = randomConfig(m, 3);
    expect(baseModelOf(r.baseModel).kind).toBe("mascote");
    expect(r.colors.pele).toBe(speciesOf(r.parts.especie).pele);
  });
});

describe("presets", () => {
  it("todo preset de rosto usa peças que existem e vira boneco", () => {
    const base = normalizeConfig({ ...defaultConfig(), baseModel: "mascote" });
    for (const p of FACE_PRESETS) {
      const c = applyFacePreset(base, p);
      expect(baseModelOf(c.baseModel).kind).toBe("boneco");
      const parts = (p.patch.parts ?? {}) as Record<string, string>;
      for (const [slot, id] of Object.entries(parts)) expect(c.parts[slot], `${p.id}.${slot}`).toBe(id);
    }
  });
  it("comece por um bicho: vira mascote da espécie com as cores e o avental", () => {
    const c = applySpecies(demoConfig(), "capivara");
    expect(baseModelOf(c.baseModel).kind).toBe("mascote");
    expect(c.parts).toMatchObject({ especie: "capivara", roupa: "avental", chapeu: "nenhum" });
    expect(c.colors.pele).toBe(speciesOf("capivara").pele);
  });
});

describe("sliders", () => {
  it("mostra número e a palavra da ponta", () => {
    const d = MORPHS.find((m) => m.key === "altura")!;
    expect(sliderText(d, 0.1)).toEqual({ value: 10, word: "baixinho" });
    expect(sliderText(d, 0.5)).toEqual({ value: 50, word: "médio" });
    expect(sliderText(d, 0.93)).toEqual({ value: 93, word: "alto" });
  });
  it("mascote não mostra sliders de rosto humano", () => {
    const keys = slidersFor("rosto", "mascote").map((m) => m.key);
    expect(keys).not.toContain("idade");
    expect(keys).toContain("olhosTamanho");
    expect(slidersFor("rosto", "boneco").map((m) => m.key)).toContain("idade");
  });
});
