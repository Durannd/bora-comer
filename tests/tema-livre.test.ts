import { describe, expect, it } from "vitest";
import { hasTheme } from "../convex/lib/theme";
import { capRatios } from "../convex/lib/dossie";

describe("pedido livre não vira tema", () => {
  it("qualquer coisa / personagem não são assunto", () => {
    expect(hasTheme("video sobre qualquer coisa, personagem deve apaecer")).toBe(false);
    expect(hasTheme("vídeo sobre qualquer coisa, personagem deve aparecer")).toBe(false);
    expect(hasTheme("faz um reel com o mascote")).toBe(false);
    expect(hasTheme("tanto faz, você escolhe")).toBe(false);
  });
  it("assunto de verdade continua", () => {
    expect(hasTheme("post do pão de queijo")).toBe(true);
    expect(hasTheme("vídeo do smash com o personagem aparecendo")).toBe(true);
  });
});

describe("teto das razões", () => {
  it("não repete 'mais de'", () => {
    expect(capRatios("Reel tem mais de 10x o alcance")).toBe("Reel tem mais de 10x o alcance");
    expect(capRatios("Reel tem 74,0x o alcance")).toBe("Reel tem mais de 10x o alcance");
    expect(capRatios("Reel tem 2,3x o alcance")).toBe("Reel tem 2,3x o alcance");
  });
});
