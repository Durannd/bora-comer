import { describe, expect, it } from "vitest";
import { FEATURES, hasFeature } from "../convex/lib/features";

describe("feature flags", () => {
  it("negócio real começa simples e a demo mostra tudo", () => {
    for (const f of FEATURES) {
      expect(hasFeature({}, f)).toBe(false);
      expect(hasFeature({ isDemo: true }, f)).toBe(f !== "personagem");
    }
  });
  it("personagem: desligado para todos, inclusive a demo; a exceção do negócio religa", () => {
    expect(hasFeature({ isDemo: true, features: { personagem: true } }, "personagem")).toBe(true);
    expect(hasFeature({ features: { personagem: true } }, "personagem")).toBe(true);
  });
  it("a exceção do negócio vence o padrão, inclusive na demo", () => {
    expect(hasFeature({ features: { vendas: true } }, "vendas")).toBe(true);
    expect(hasFeature({ features: { vendas: true } }, "hoje")).toBe(false);
    expect(hasFeature({ isDemo: true, features: { vendas: false } }, "vendas")).toBe(false);
  });
  it("sem negócio carregado, nada escondido aparece", () => {
    expect(hasFeature(undefined, "vendas")).toBe(false);
  });
});
