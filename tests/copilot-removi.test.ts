import { describe, expect, it } from "vitest";
import { dropPrematureDone } from "../convex/lib/copilot";

describe("não dá por feito o que ainda espera o OK", () => {
  it.each([
    "Removi o post do brunch da fila.",
    'Post "Smash duplo na chapa" retirado da agenda e voltou para a fila.',
    "Cancelei o agendamento.",
  ])("com cartão esperando, some: %s", (texto) => {
    expect(dropPrematureDone(texto, true)).toBe("Posso fazer isso por você? Confirme no cartão abaixo.");
    expect(dropPrematureDone(texto, false)).toBe(texto);
  });
  it("pergunta e proposta continuam", () => {
    for (const t of ["Quer que eu deixe o post removido da fila?", "Vou tirar o post da agenda."]) expect(dropPrematureDone(t, true)).toBe(t);
  });
});
