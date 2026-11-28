import { describe, expect, it } from "vitest";
import { dishesWithoutMedia } from "../convex/lib/guards";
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

describe("travas: destaque citado precisa aparecer na mídia (qualquer nicho)", () => {
  it("vale para prato e para produto/serviço", () => {
    expect(dishesWithoutMedia("O smash duplo está demais", ["Smash duplo"], ["smash na chapa"])).toEqual([]);
    expect(dishesWithoutMedia("Corte degradê com navalha", ["Corte degradê", "Barba"], ["barba feita"])).toEqual(["Corte degradê"]);
    // Palavra genérica ("kit", "combo") não prova nem acusa nada.
    expect(dishesWithoutMedia("Leve o kit", ["Kit banho"], [])).toEqual([]);
  });
});
