// L10 · O personagem novo não nasce com o mesmo nome do botão "+".
import { describe, expect, it } from "vitest";
import { nextCharacterName } from "../lib/character-name";

describe("nome padrão do personagem", () => {
  it("conta os que já existem e pula nome ocupado", () => {
    expect(nextCharacterName([])).toBe("Personagem 1");
    expect(nextCharacterName(["Seu Bora"])).toBe("Personagem 2");
    expect(nextCharacterName(["Seu Bora", "Personagem 2"])).toBe("Personagem 3");
    expect(nextCharacterName(["Seu Bora", "personagem 3", "Capivara"])).toBe("Personagem 4");
  });
});
