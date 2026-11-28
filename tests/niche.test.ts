import { describe, expect, it } from "vitest";
import { isFoodNiche, normalizeNiche, offerNoun } from "../convex/lib/niche";

describe("nicho: isFoodNiche", () => {
  it("reconhece comida e bebida, com ou sem acento", () => {
    for (const n of [
      "hamburgueria artesanal",
      "Restaurante",
      "padaria",
      "Café",
      "cafeteria",
      "pizzaria",
      "sorveteria",
      "food truck",
      "bar",
      "Bar e petiscaria",
      "açaí",
      "doceria",
      "cozinha mineira",
      "lanchonete",
      "marmitaria fitness",
    ])
      expect(isFoodNiche(n), n).toBe(true);
  });

  it("não confunde com outros comércios", () => {
    for (const n of [
      "barbearia",
      "salão de beleza",
      "cozinhas planejadas",
      "pet shop",
      "ótica",
      "academia",
      "clínica odontológica",
      "oficina mecânica",
      "loja de roupas",
      "publicidade",
      "cabeleireiro",
      "",
    ])
      expect(isFoodNiche(n), n).toBe(false);
    expect(isFoodNiche(undefined)).toBe(false);
  });

  it("normaliza e nomeia o que o negócio vende", () => {
    expect(normalizeNiche("  Salão de Beleza ")).toBe("salao de beleza");
    expect(offerNoun("pizzaria").plural).toBe("pratos");
    expect(offerNoun("pet shop").plural).toBe("produtos ou serviços");
  });
});
