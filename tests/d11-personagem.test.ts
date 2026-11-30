import { describe, expect, it } from "vitest";
import { defaultConfig, lookChanged, normalizeConfig } from "../convex/lib/characterCatalog";
import { frameCharacter, headFromBone } from "../convex/lib/characterFraming";
import { KIT_TIMEOUT_MS, kitStatus, portraitArrived } from "../lib/portrait-progress";

describe("retrato chegando pelo banco (D11)", () => {
  it("só conta como pronto quando aparece um neutro novo", () => {
    expect(portraitArrived(null, null)).toBe(false);
    expect(portraitArrived(null, "https://x/neutro-novo")).toBe(true);
    expect(portraitArrived("https://x/antigo", "https://x/antigo")).toBe(false);
    expect(portraitArrived("https://x/antigo", "https://x/novo")).toBe(true);
    // A cara mudou no meio: o retrato some (null) e isso não é "pronto".
    expect(portraitArrived("https://x/antigo", null)).toBe(false);
  });

  it("kit de rosto: preparando, depois atrasado; some quando o kit chega", () => {
    expect(kitStatus(null, false, 1000)).toBeNull();
    expect(kitStatus(1000, false, 1000 + 30_000)).toBe("preparando");
    expect(kitStatus(1000, false, 1000 + KIT_TIMEOUT_MS)).toBe("atrasado");
    expect(kitStatus(1000, true, 1000 + 30_000)).toBeNull();
  });
});

describe("palco do criador com controles por cima (D11)", () => {
  const tan15 = Math.tan((15 * Math.PI) / 180);
  /** Faixa livre (entre a barra de cima e as expressões) no plano do alvo. */
  const band = (f: ReturnType<typeof frameCharacter>, top: number, bottom: number) => {
    const half = f.distance * tan15;
    return { lo: f.target[1] - half + 2 * half * bottom, hi: f.target[1] + half - 2 * half * top };
  };
  const insets = { top: 56 / 330, bottom: 100 / 330 };

  it("corpo: cabeça (cabelo incluído) e pés dentro da faixa livre, para qualquer altura", () => {
    for (const height of [1.25, 0.6, 2.4]) {
      const m = { height, ...headFromBone(height * 0.876, height), top: height * 1.02, width: height * 0.3 };
      const v = band(frameCharacter(m, "corpo", 30, 1.2, insets), insets.top, insets.bottom);
      expect(v.hi).toBeGreaterThan(m.top);
      expect(v.lo).toBeLessThan(0);
    }
  });

  it("rosto do avatar realista: cabeça no centro da faixa livre", () => {
    const m = { height: 1.25, ...headFromBone(1.095, 1.25) };
    const v = band(frameCharacter(m, "rosto", 30, 1.2, insets), insets.top, insets.bottom);
    expect(v.hi).toBeGreaterThan(m.headY + m.headR);
    expect(v.lo).toBeLessThan(m.headY - m.headR);
    expect(Math.abs((v.lo + v.hi) / 2 - m.headY)).toBeLessThan(m.headR * 0.5);
  });

  it("sem faixas cobertas, o enquadramento não muda", () => {
    const m = { height: 1, headY: 0.79, headR: 0.2 };
    expect(frameCharacter(m, "reel", 30, 1, {})).toEqual(frameCharacter(m, "reel", 30, 1));
  });
});

describe("retrato continua valendo quando só a forma do config muda (D11)", () => {
  it("logo com espaço no fim, cor em maiúscula e ordem das chaves não contam como cara nova", () => {
    const saved = normalizeConfig({ ...defaultConfig(), logoText: "BORA" });
    const screen = {
      ...saved,
      logoText: "BORA ",
      colors: Object.fromEntries(Object.entries(saved.colors).reverse().map(([k, v]) => [k, v.toUpperCase()])),
    };
    expect(lookChanged(saved, screen)).toBe(false);
    expect(lookChanged(saved, { ...screen, logoText: "OUTRA" })).toBe(true);
  });
});
