import { describe, expect, it } from "vitest";
import { raviText } from "../convex/lib/ravi";

describe("voz do Ravi nas mensagens prontas", () => {
  it("tira nomes internos, roteiro e IA sem mudar o sentido", () => {
    expect(raviText("Trocar com IA o fundo da foto “x” por: praia.")).toBe("Trocar o fundo da foto “x” por: praia.");
    expect(raviText("Ajustar a luz (sem IA: mesma foto).")).toBe("Ajustar a luz (mesma foto).");
    expect(raviText("A foto com o fundo trocado por IA")).toBe("A foto com o fundo trocado");
    expect(raviText("A Nina terminou o roteiro.")).toBe("Terminei o post.");
    expect(raviText("Criar um post em que a IA não cita a casa (Vera + Nina)")).toBe("Criar um post em que o Google e o ChatGPT não citam a casa");
  });

  it("o que está entre aspas é do dono e não muda", () => {
    expect(raviText("Legenda “feito com IA pela Nina”")).toBe("Legenda “feito com IA pela Nina”");
  });
});
