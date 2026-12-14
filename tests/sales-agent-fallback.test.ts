import { describe, expect, it } from "vitest";
import { fallbackAnswer } from "../convex/salesAgent";

const items = [
  { id: "1", name: "Smash duplo", kind: "produto", priceCents: 3200, unit: "un", availability: "disponivel", stockQuantity: 24, active: true },
  { id: "2", name: "Burger de costela", kind: "produto", priceCents: 4200, unit: "un", availability: "disponivel", stockQuantity: 16, active: true },
  { id: "3", name: "Batata rústica", kind: "produto", priceCents: 1800, unit: "porção", availability: "disponivel", stockQuantity: 30, active: true },
  { id: "4", name: "Burger vegetariano", kind: "produto", priceCents: 3400, unit: "un", availability: "acabou", stockQuantity: 0, active: true },
] as const;

describe("fallback factual do agente comprador", () => {
  it("não troca o item acabou por outro item com token parecido", () => {
    const answer = fallbackAnswer("tem burger vegetariano? quanto custa?", [...items], "Bora Comer");
    expect(answer).toContain("Burger vegetariano");
    expect(answer).toContain("R$\u00a034,00");
    expect(answer).toContain("acabou");
    expect(answer).not.toContain("Burger de costela está");
  });

  it("entende menção curta sem inventar disponibilidade", () => {
    const answer = fallbackAnswer("quanto custa o smash?", [...items], "Bora Comer");
    expect(answer).toContain("Smash duplo");
    expect(answer).toContain("R$\u00a032,00");
    expect(answer).toContain("disponível");
  });

  it("não escolhe arbitrariamente quando a menção é ambígua", () => {
    const answer = fallbackAnswer("quanto custa o burger?", [...items], "Bora Comer");
    expect(answer).toContain("Não entendi a qual item");
    expect(answer).toContain("Burger de costela");
    expect(answer).not.toContain("está disponível no catálogo atual");
  });
});
