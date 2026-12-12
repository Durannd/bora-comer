import { describe, expect, it } from "vitest";
import { baseDoPost, escolherElogios, pedeAvaliacoes, type Avaliacao } from "../convex/lib/provaSocial";

const a = (_id: string, rating: number, text: string, source = "google"): Avaliacao => ({ _id, kind: "review", source, rating, text, date: Number(_id) });
const lista = [
  a("1", 5, "O melhor smash de Curitiba, sem exagero. Ponto da carne perfeito."),
  a("2", 5, "O smash duplo é absurdo de bom, crocante na borda e suculento."),
  a("3", 4, "Gostoso e bem servido, mas demorou um pouco mais que o previsto.", "ifood"),
  a("4", 1, "Atrasou 1h20 e chegou frio. Nunca mais peço por delivery.", "ifood"),
  a("5", 5, "Adorei o atendimento e o milkshake de doce de leite."),
];

describe("post a partir das avaliações", () => {
  it("reconhece o pedido, e prato não vira pedido de avaliação", () => {
    for (const t of ["faz um reel com o que eles elogiam", "o sabor do burger que os clientes elogiam", "post com as avaliações boas", "usa o que os clientes mais gostam"]) expect(pedeAvaliacoes(t), t).toBe(true);
    for (const t of ["faz um reel do smash", "promoção de sexta pros clientes", "avisa que fecho às 15h", undefined]) expect(pedeAvaliacoes(t), String(t)).toBe(false);
  });
  it("escolhe elogio sem ressalva, na frente o que as fotos mostram", () => {
    expect(escolherElogios(lista, "o que eles elogiam", "smash com carne na chapa").map((x) => x._id)).toEqual(["1", "2", "5"]);
    expect(escolherElogios(lista, "elogios do milkshake", "", 1)[0]._id).toBe("5");
    expect(escolherElogios(lista.slice(2, 4), "elogios")).toEqual([]);
  });
  it("o cartão mostra o trecho, a nota e de onde veio", () => {
    expect(baseDoPost([lista[0]])).toBe("Base: 1 avaliação. “O melhor smash de Curitiba, sem exagero. Ponto da carne perfeito.” (5★ Google)");
  });
});
