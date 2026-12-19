import { describe, expect, it } from "vitest";
import { dropUnproven, fixYears, safeHashtags, unprovenFacts } from "../convex/lib/factGuard";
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

describe("textos reais que saíram errados em dezembro de 2026", () => {
  const at = Date.UTC(2026, 11, 18, 15);
  const casa = { at, city: "São Paulo, SP", neighborhood: "Itaquera", niche: "Presentes artesanais", known: ["Quimie", "Presentes artesanais", "carteira de tecido japonês"] };

  it("ano passado sai da hashtag e do texto; ano do post e o seguinte ficam", () => {
    expect(safeHashtags(["#itaquera", "#artesanatosp", "#presenteartesanal", "#natal2025"], casa)).toEqual(["#itaquera", "#artesanatosp", "#presenteartesanal", "#natal"]);
    expect(fixYears("Seu Natal de 2025 começa aqui!", at)).toBe("Seu Natal começa aqui!");
    expect(fixYears("Natal 2026 e verão 2027", at)).toBe("Natal 2026 e verão 2027");
    expect(fixYears("Coleção 2025", at, "a coleção 2025 voltou")).toBe("Coleção 2025");
    expect(fixYears("Kit por R$ 2050, caixa com 2030 unidades", at)).toBe("Kit por R$ 2050, caixa com 2030 unidades");
  });

  it("hashtag com promessa, material sem prova ou genérica não entra; faltou, vem do lugar e do ramo", () => {
    expect(safeHashtags(["#fretegratis", "#bolsadecouro", "#love", "#melhordesp"], casa)).toEqual(["#itaquera", "#saopaulo", "#presentesartesanais"]);
    expect(safeHashtags(["#a1b", "#b2c", "#c3d", "#d4e", "#e5f", "#f6g"], casa)).toHaveLength(5);
  });

  it("com avaliações, a nota escrita é a nota real", () => {
    const casa = { texts: ["pizzaria"], hasReviews: true, nota: 4.2 };
    expect(unprovenFacts("Avaliação: 5/5 no Google", casa)).toHaveLength(1);
    expect(unprovenFacts("Cinco estrelas no Google", casa)).toHaveLength(1);
    expect(unprovenFacts("Nota 4,2 no Google", casa)).toEqual([]);
    expect(unprovenFacts("Nossos clientes contam", casa)).toEqual([]);
    expect(unprovenFacts("Todo mundo elogia", casa)).toEqual(["elogio exagerado"]);
  });

  it("elogio sem dono: frases que saíram num post da Tina", () => {
    const tina = { texts: ["Tina Pizzaria", "pizza de calabresa"], hasReviews: false };
    for (const t of ["O prato que todo mundo elogia", "Sabe aquele sabor que todo mundo comenta aqui na Tina?", "Qual a melhor pizza de Itaquera?", "Quem já provou a nossa não tem dúvida e sempre volta", "O queridinho da casa", "Massa artesanal"])
      expect(unprovenFacts(t, tina), t).toHaveLength(1);
    const comElogio = { texts: ["a pizza mais famosa da rua"], hasReviews: true };
    for (const t of ["A pizza que todo mundo comenta em Itaquera", "A favorita da galera"]) expect(unprovenFacts(t, comElogio), t).toHaveLength(1);
    for (const t of ["O melhor presente de Natal", "Pizza para todo mundo da mesa", "Quem já provou a de calabresa?", "Qual é a sua favorita?"]) expect(unprovenFacts(t, tina), t).toEqual([]);
  });

  it("afirmação que só o dono pode fazer precisa estar nos dados, com o mesmo número", () => {
    const nada = { texts: ["pizzaria no centro"], hasReviews: false };
    for (const t of ["A melhor pizza de São Paulo", "Nossa pizza premiada", "A mais pedida da casa", "Há 20 anos fazendo pizza", "Mais de 5 mil clientes", "Massa sem glúten", "Tudo feito à mão"])
      expect(unprovenFacts(t, nada), t).toHaveLength(1);
    expect(unprovenFacts("Há 20 anos fazendo pizza", { texts: ["estamos aqui há 12 anos"], hasReviews: false })).toEqual(["tempo de casa"]);
    expect(unprovenFacts("Há 12 anos fazendo pizza", { texts: ["estamos aqui há 12 anos"], hasReviews: false })).toEqual([]);
    expect(unprovenFacts("O melhor presente para quem você ama, na melhor hora", nada)).toEqual([]);
    expect(unprovenFacts("Peça única, feita à mão", { texts: ["ateliê de costura"], hasReviews: false })).toEqual([]);
  });
});
