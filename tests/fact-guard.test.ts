import { describe, expect, it } from "vitest";
import { dropUnproven, unprovenFacts } from "../convex/lib/factGuard";
import { textPiecesOf } from "../convex/lib/firstPostText";

const quimie = { texts: ["Várias carteiras de tecido com estampas florais", "artesanato em tecido", "Carteiras feitas à mão"], hasReviews: false };

describe("trava de fatos (caso da carteira de tecido)", () => {
  it("material que não está nos dados é invenção; o que está, passa", () => {
    expect(unprovenFacts("A beleza do couro feito à mão", quimie)).toEqual(["couro"]);
    expect(unprovenFacts("Nossas carteiras de tecido japonês", quimie)).toEqual([]);
    expect(unprovenFacts("Batata palha e hora de ouro no balcão", quimie)).toEqual([]);
  });
  it("nota e elogio de cliente só com avaliação de verdade", () => {
    expect(unprovenFacts("Avaliação: 5/5 no Google", quimie)).toHaveLength(1);
    expect(dropUnproven("Avaliação: 5/5 no Google", quimie)).toBe("");
    expect(unprovenFacts("Avaliação: 5/5 no Google", { ...quimie, hasReviews: true })).toEqual([]);
    expect(unprovenFacts("Presente para os nossos clientes", quimie)).toEqual([]);
  });
  it("tira só a frase inventada e preserva o resto da legenda", () => {
    const caption = 'Carteiras de tecido japonês para o Natal.\n\n"O acabamento é impecável!", dizem nossos clientes.\n\nChama no Zap: 11 99999-0000.';
    expect(dropUnproven(caption, quimie)).toBe("Carteiras de tecido japonês para o Natal.\n\nChama no Zap: 11 99999-0000.");
  });
});

it("corrigir o texto alcança título, legenda e as frases da foto", () => {
  const post = { title: "Couro", caption: "Legenda", hook: "Gancho", takes: [{ overlay: "Couro legítimo" }, { overlay: "" }] };
  expect(textPiecesOf(post).map((p) => p.id)).toEqual(["titulo", "legenda", "gancho", "corte0"]);
  expect(textPiecesOf({ ...post, slides: [{ layers: [{ kind: "image" }, { text: "Oi" }] }] }).map((p) => p.id)).toEqual(["titulo", "legenda", "slide0_1"]);
});
