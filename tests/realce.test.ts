// Destaque de palavra: acha o trecho com acento e pontuação, some quando a palavra some, nunca pinta tudo.
import { describe, expect, it } from "vitest";
import { realcePorPalavra, realcesValidos, type Realce } from "../convex/lib/realce";

const r = (trecho: string, modo: Realce["modo"] = "cor", cor?: string): Realce => ({ trecho, modo, ...(cor ? { cor } : {}) });
describe("realce", () => {
  it("aponta para as palavras do trecho", () => {
    expect(realcePorPalavra(["Só", "hoje,", "burger", "duplo!"], [r("so hoje"), r("DUPLO")])).toEqual([0, 0, -1, 1]);
    expect(realcePorPalavra(["Leve", "por", "R$", "35,90."], [r("R$ 35,90")])).toEqual([-1, -1, 0, 0]);
    expect(realcePorPalavra(["pão", "com", "pão"], [r("pão")])).toEqual([0, -1, -1]);
  });
  it("trecho que saiu da frase não vira destaque, nem a frase inteira, nem cor inválida", () => {
    expect(realcesValidos("Queijo na brasa hoje", [r("carne"), r("brasa")])).toEqual([r("brasa")]);
    expect(realcesValidos("Queijo na brasa", [r("Queijo na brasa")])).toEqual([]);
    expect(realcesValidos("Queijo na brasa", [r("brasa", "cor", "vermelho")])).toEqual([r("brasa")]);
  });
});
