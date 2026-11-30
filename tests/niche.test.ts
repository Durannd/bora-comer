import { describe, expect, it } from "vitest";
import { dishesWithoutMedia } from "../convex/lib/guards";
import { isFoodNiche, normalizeNiche, offerNoun } from "../convex/lib/niche";
import { nichePrior } from "../convex/radar";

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

describe("radar: prior de nicho", () => {
  it("comida usa o relatório de consumo; outros nichos, ganchos gerais sem fonte inventada", () => {
    expect(nichePrior("hamburgueria artesanal").source).toBe("iFood/WGSN");
    const other = nichePrior("salão de beleza");
    expect(other.source).not.toMatch(/ifood|wgsn/i);
    expect(other.items.length).toBeGreaterThanOrEqual(3);
    for (const p of other.items) expect(`${p.label} ${p.detail}`).not.toMatch(/\d|ifood|wgsn|cozinha|prato|comida/i);
  });
});

// T10: na fila da demo todo post dizia "fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso".
describe("travas: destaque × mídia sem falso positivo (T10)", () => {
  const MENU = ["Smash duplo", "Burger de costela", "Batata rústica", "Milkshake de doce de leite", "Pão brioche da casa"];
  const SMASH = ["Smash burger com queijo derretendo, tomate e rúcula, embrulhado em papel. smash close queijo derretendo burger smash burger"];
  const DUPLO = ["Hambúrguer duplo com queijo escorrendo, servido no prato. duplo close burger"];

  it("ingrediente de um prato que a foto mostra não pede foto própria", () => {
    expect(dishesWithoutMedia("Smash duplo no pão brioche da casa, crocante na chapa. Peça já!", MENU, SMASH)).toEqual([]);
    expect(dishesWithoutMedia("Nosso burger duplo, com brioche feito aqui todo dia.", MENU, DUPLO)).toEqual([]);
  });

  it("singular/plural, acento e sinônimo simples", () => {
    expect(dishesWithoutMedia("Batatas rústicas pra dividir", MENU, ["batata rustica com maionese"])).toEqual([]);
    expect(dishesWithoutMedia("Saiu o Burger de Costela", MENU, ["costelas desfiadas no pão"])).toEqual([]);
    expect(dishesWithoutMedia("Hambúrgueres na chapa", ["Hamburguer artesanal"], ["hamburgueres artesanais na grelha"])).toEqual([]);
    expect(dishesWithoutMedia("Milkshake gelado hoje", MENU, ["shake de chocolate na taça"])).toEqual([]);
  });

  it("continua avisando o caso verdadeiro", () => {
    // Post do pão de queijo só com fotos de hambúrguer (a foto tem queijo, mas não pão de queijo).
    expect(dishesWithoutMedia("Pão de queijo quentinho saindo agora!", ["Pão de queijo"], SMASH)).toEqual(["Pão de queijo"]);
    expect(dishesWithoutMedia("Café com pão de queijo no fim da tarde", ["Pão de queijo"], DUPLO)).toEqual(["Pão de queijo"]);
    // Pão brioche como assunto, sem prato nenhum na foto.
    expect(dishesWithoutMedia("O pão brioche da casa sai do forno às 7h", MENU, ["Salão pequeno e vazio, mesas de madeira"])).toEqual(["Pão brioche da casa"]);
    // Prato que LEVA ingrediente (não é o ingrediente) continua pedindo foto própria.
    expect(dishesWithoutMedia("Batata com cheddar e bacon pra dividir", ["Batata com cheddar e bacon"], SMASH)).toEqual(["Batata com cheddar e bacon"]);
    // Milkshake citado com foto só de batata.
    expect(dishesWithoutMedia("Milkshake de doce de leite voltou", MENU, ["batata rústica em gomos"])).toEqual(["Milkshake de doce de leite"]);
  });
});

