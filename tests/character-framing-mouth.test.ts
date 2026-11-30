import { describe, expect, it } from "vitest";
import { BASE_MODELS, baseModelOf, defaultConfig, normalizeConfig } from "../convex/lib/characterCatalog";
import { frameCharacter, headFromBone, safeMeasures } from "../convex/lib/characterFraming";
import { bindMorphs, morphWeights, mouthRigOf, normMorph, shapesFromOpen } from "../convex/lib/characterMouth";

const tan15 = Math.tan((15 * Math.PI) / 180);
/** Faixa vertical que a câmera vê no plano do alvo. */
const view = (f: ReturnType<typeof frameCharacter>) => ({ lo: f.target[1] - f.distance * tan15, hi: f.target[1] + f.distance * tan15 });

describe("enquadramento do personagem", () => {
  // Avatar realista (Avaturn normalizado para 1,25): osso Head a 1,095, topo do cabelo a 1,25.
  const real = { height: 1.25, ...headFromBone(1.095, 1.25) };
  const boneco = { height: 1.0, headY: 0.79, headR: 0.2 };

  it("mede a cabeça pelo osso Head: centro acima do osso e abaixo do topo", () => {
    expect(real.headY).toBeGreaterThan(1.095);
    expect(real.headY).toBeLessThan(1.25);
    expect(real.headY - real.headR).toBeLessThan(1.095);
    expect(real.headY + real.headR).toBeCloseTo(1.25, 5);
  });

  it("rosto do avatar realista mira a cabeça, não a barriga", () => {
    const f = frameCharacter(real, "rosto", 30, 1);
    const v = view(f);
    // Cabeça inteira (queixo ao topo) dentro do quadro; quadril (~0,6) bem fora.
    expect(v.hi).toBeGreaterThan(1.25);
    expect(v.lo).toBeLessThan(real.headY - real.headR);
    expect(v.lo).toBeGreaterThan(0.85);
  });

  it("corpo inteiro mostra dos pés ao topo, inclusive orelhas/chapéu acima da altura", () => {
    for (const m of [real, boneco, { ...boneco, top: 1.3, width: 0.9 }]) {
      const f = frameCharacter(m, "corpo", 30, 0.625);
      const v = view(f);
      expect(v.lo).toBeLessThan(0);
      expect(v.hi).toBeGreaterThan(Math.max(m.height, "top" in m ? (m.top as number) : 0));
    }
  });

  it("quadro estreito (celular) afasta a câmera para caber a largura", () => {
    const wide = frameCharacter(boneco, "rosto", 30, 1);
    const tall = frameCharacter(boneco, "rosto", 30, 0.5);
    expect(tall.distance).toBeGreaterThan(wide.distance);
  });

  it("distância proporcional ao tamanho (mesmo quadro para modelo 2x maior)", () => {
    const a = frameCharacter(boneco, "reel");
    const b = frameCharacter({ height: 2, headY: 1.58, headR: 0.4 }, "reel");
    expect(b.distance / a.distance).toBeCloseTo(2, 5);
    expect(b.target[1] / a.target[1]).toBeCloseTo(2, 5);
  });

  it("rosto abre para cima quando o cabelo/chapéu passa do topo da cabeça", () => {
    const plain = view(frameCharacter(boneco, "rosto"));
    const tall = view(frameCharacter({ ...boneco, top: 1.25 }, "rosto"));
    expect(plain.hi).toBeLessThan(1.25);
    expect(tall.hi).toBeGreaterThan(1.25);
    expect(tall.lo).toBeLessThanOrEqual(plain.lo + 1e-9);
  });

  it("peças novas do rosto têm padrão que reproduz o boneco de antes", () => {
    const c = normalizeConfig({ baseModel: "boneco" });
    expect(c.parts.formato).toBe("oval");
    expect(c.parts.olhosFormato).toBe("amendoado");
    expect(c.parts.sobrancelhaFormato).toBe("arqueada");
    expect(c.parts.marcas).toBe("nenhuma");
    expect(c.morphs.idade).toBe(0);
    expect(normalizeConfig({ parts: { formato: "triangulo" } }).parts.formato).toBe("oval");
  });

  it("sem medidas, cai na estimativa pela altura", () => {
    const m = safeMeasures({ height: 1.25, headY: Number.NaN });
    expect(m.headY).toBeGreaterThan(1.1);
    expect(Number.isFinite(frameCharacter({}, "rosto").distance)).toBe(true);
  });
});

describe("visemas → morphs", () => {
  it("aceita as grafias comuns dos exportadores", () => {
    expect(normMorph("mouthSmile_L")).toBe(normMorph("mouthSmileLeft"));
    expect(normMorph("eyeBlink_R")).toBe("eyeblinkright");
    const m = bindMorphs({ "blendShape1.jawOpen": 0, mouthSmile_L: 1, mouthSmileRight: 2, viseme_aa: 3, EyeBlinkLeft: 4 });
    expect(m.get("jawOpen")).toBe(0);
    expect(m.get("mouthSmileLeft")).toBe(1);
    expect(m.get("mouthSmileRight")).toBe(2);
    expect(m.get("viseme_aa")).toBe(3);
    expect(m.get("eyeBlinkLeft")).toBe(4);
  });

  it("detecta o que a malha tem para falar", () => {
    expect(mouthRigOf(bindMorphs({ viseme_aa: 0, viseme_O: 1, viseme_E: 2, jawOpen: 3 }).keys())).toBe("visemas");
    expect(mouthRigOf(bindMorphs({ jawOpen: 0 }).keys())).toBe("arkit");
    expect(mouthRigOf(bindMorphs({ mouthOpen: 0 }).keys())).toBe("arkit");
    expect(mouthRigOf(bindMorphs({ Fcl_ALL_Joy: 0 }).keys())).toBe("nenhuma");
  });

  it("boca aberta abre a mandíbula; 'o' faz funil; fechada não abre", () => {
    const aberta = morphWeights({ mouth: { aberta: 1 } }, "arkit");
    const o = morphWeights({ mouth: { o: 1 } }, "arkit");
    const fechada = morphWeights({ mouth: { fechada: 1 } }, "arkit");
    expect(aberta.jawOpen).toBeGreaterThan(0.6);
    expect(o.mouthFunnel).toBeGreaterThan(0.5);
    expect(fechada.jawOpen).toBe(0);
    expect(fechada.mouthPressLeft).toBeGreaterThan(0);
  });

  it("com visemas, usa os visemas e o silêncio fica com o resto", () => {
    const w = morphWeights({ mouth: { aberta: 0.6, o: 0.2 } }, "visemas");
    expect(w.viseme_aa).toBeCloseTo(0.6, 5);
    expect(w.viseme_O).toBeCloseTo(0.17, 5);
    expect(w.viseme_sil).toBeCloseTo(0.2, 5);
    expect(w.jawOpen).toBe(0);
  });

  it("expressões e piscar por ARKit, sempre entre 0 e 1", () => {
    const w = morphWeights({ mouth: { aberta: 1 }, feliz: 1, surpreso: 1, piscadinha: 1, blink: 1, upper: { sorriso: 1, sobrancelhas: 1 } }, "arkit");
    for (const v of Object.values(w)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(w.eyeBlinkLeft).toBe(1);
    expect(w.mouthSmileLeft).toBeGreaterThan(0.5);
    expect(w.browInnerUp).toBeGreaterThan(0.5);
  });

  it("fala teste: a abertura vira formas contínuas que somam a abertura", () => {
    let opened = 0;
    for (let i = 0; i < 90; i++) {
      const t = 1 + i / 30;
      const open = Math.abs(Math.sin(t * 10.5));
      const shapes = shapesFromOpen(open, t);
      const total = Object.values(shapes).reduce((a, b) => a + (b ?? 0), 0);
      if (open >= 0.02) expect(total).toBeCloseTo(open, 5);
      if (morphWeights({ mouth: shapes }, "arkit").jawOpen > 0.3) opened++;
    }
    // A boca abre de verdade em boa parte dos quadros (e fecha nos outros).
    expect(opened).toBeGreaterThan(20);
    expect(opened).toBeLessThan(85);
    expect(shapesFromOpen(0, 1)).toEqual({});
  });

  it("é determinística em t (Remotion renderiza fora de ordem)", () => {
    expect(shapesFromOpen(0.7, 2.345)).toEqual(shapesFromOpen(0.7, 2.345));
  });
});

describe("estilos anime aposentados", () => {
  it("personagem salvo com VRoid abre como boneco, sem virar GLB próprio", () => {
    expect(BASE_MODELS.some((m) => m.id.startsWith("vroid"))).toBe(false);
    for (const id of ["vroid-shibu", "vroid-fumiriya"]) {
      expect(baseModelOf(id).kind).toBe("boneco");
      const c = normalizeConfig({
        ...defaultConfig(),
        baseModel: id,
        colors: { ...defaultConfig().colors, cabelo: "#a5432a" },
        thumbnailStorageId: "kg2anime",
        portraits: { neutro: "kg2anime" },
      });
      expect(c.thumbnailStorageId).toBeUndefined();
      expect(c.portraits).toBeUndefined();
      expect(c.baseModel).toBe("boneco");
      expect(c.style).toBe("estilizado");
      expect(c.colors.cabelo).toBe("#a5432a");
    }
  });
});
