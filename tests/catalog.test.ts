// Catálogo vivo: normalização/casamento de nomes, validação com clamp, parse e formato de
// dinheiro pt-BR, tipo e resumo de fatos, projeção pública e as travas do agente vendedor.
import { describe, expect, it } from "vitest";
import {
  MAX_FACT_ITEMS,
  MAX_NAME_CHARS,
  MAX_PRICE_CENTS,
  answerLeakCheck,
  availabilityLabel,
  catalogFactsPrompt,
  catalogTokens,
  eventKindForPatch,
  findCatalogMatch,
  formatBrl,
  matchCatalogItems,
  normalizeCatalogName,
  parseBrlCents,
  publicItem,
  sanitizeItemInput,
  summarizePatch,
  tokensMatch,
  type CatalogItemLike,
} from "../convex/lib/catalog";

const item = (over: Partial<CatalogItemLike> & { name: string }): CatalogItemLike => ({
  kind: "produto",
  availability: "disponivel",
  active: true,
  ...over,
});

// Catálogo de exemplo usado nas travas e no casamento.
const CATALOG: CatalogItemLike[] = [
  item({ name: "Smash duplo", priceCents: 3200, stockQuantity: 15 }),
  item({ name: "Batata rústica", priceCents: 1500, stockQuantity: 20 }),
  item({ name: "Costela 12h", priceCents: 4500, availability: "acabou" }),
  item({ name: "Pão de alho", priceCents: 1200, availability: "pausado" }),
  item({ name: "Corte masculino", kind: "servico", durationMinutes: 40, depositCents: 2000 }),
];

describe("normalizeCatalogName", () => {
  it("minúsculo, sem acento, sem pontuação, espaços simples", () => {
    expect(normalizeCatalogName("  Pão de Alho  ")).toBe("pao de alho");
    expect(normalizeCatalogName("Smash-Duplo da Casa!")).toBe("smash duplo da casa");
    expect(normalizeCatalogName("AÇÃO  Graças çÇ")).toBe("acao gracas cc");
    expect(normalizeCatalogName("combo   2\ncom\trefrigerante")).toBe("combo 2 com refrigerante");
  });
  it("mantém dígitos (combo 2 depende deles)", () => {
    expect(normalizeCatalogName("Combo 2")).toBe("combo 2");
  });
});

describe("tokensMatch / catalogTokens", () => {
  it("casa plural simples e -es", () => {
    expect(tokensMatch("lanche", "lanches")).toBe(true);
    expect(tokensMatch("hamburguer", "hamburgueres")).toBe(true);
    expect(tokensMatch("batata", "batatas")).toBe(true);
  });
  it("não casa diminutivo nem palavra diferente", () => {
    expect(tokensMatch("batata", "batatinha")).toBe(false);
    expect(tokensMatch("coca", "cocacola")).toBe(false);
    expect(tokensMatch("pao", "paes")).toBe(false); // irregular fica de fora, como no diário
  });
  it("número só casa exato", () => {
    expect(tokensMatch("2", "2")).toBe(true);
    expect(tokensMatch("2", "21")).toBe(false);
  });
  it("catalogTokens tira ligações e palavras curtas, mantém dígitos", () => {
    expect(catalogTokens("Smash de Frango com Bacon")).toEqual(["smash", "frango", "bacon"]);
    expect(catalogTokens("Combo 2")).toEqual(["combo", "2"]);
  });
});

describe("findCatalogMatch / matchCatalogItems", () => {
  it("exata vale 1, ignorando caso/acento/pontuação", () => {
    const m = findCatalogMatch("smash duplo", CATALOG);
    expect(m?.item.name).toBe("Smash duplo");
    expect(m?.via).toBe("exata");
    expect(m?.score).toBe(1);
    expect(findCatalogMatch("SMASH DUPLO!", CATALOG)?.via).toBe("exata");
  });
  it("contida nas duas direções", () => {
    const parcial = findCatalogMatch("smash", CATALOG);
    expect(parcial?.item.name).toBe("Smash duplo");
    expect(parcial?.via).toBe("contida");
    const maior = findCatalogMatch("o smash duplo da casa", CATALOG);
    expect(maior?.item.name).toBe("Smash duplo");
  });
  it("tokens fora de ordem ou separados", () => {
    expect(findCatalogMatch("duplo smash", CATALOG)?.item.name).toBe("Smash duplo");
    expect(findCatalogMatch("batata bem rustica", CATALOG)?.item.name).toBe("Batata rústica");
  });
  it("plural de palavra única casa por token", () => {
    const cat = [item({ name: "Hambúrguer artesanal", priceCents: 2500 })];
    expect(findCatalogMatch("hamburgueres artesanais", cat)?.item.name).toBe("Hambúrguer artesanal");
  });
  it("melhor casamento vence: cobertura maior primeiro, empate com o primeiro da lista", () => {
    const cat = [item({ name: "Smash simples" }), item({ name: "Smash duplo" })];
    expect(findCatalogMatch("smash duplo", cat)?.item.name).toBe("Smash duplo"); // exata domina
    // "smash" cobre mais do nome mais curto: "smash duplo" (5/11) antes de "smash simples" (5/13).
    const ranked = matchCatalogItems("smash", cat);
    expect(ranked.map((r) => r.item.name)).toEqual(["Smash duplo", "Smash simples"]);
    // Mesma cobertura em nomes do mesmo tamanho → ordem estável da lista.
    const tie = matchCatalogItems("smash", [item({ name: "Smash duplo" }), item({ name: "Smash bacon" })]);
    expect(tie.map((r) => r.item.name)).toEqual(["Smash duplo", "Smash bacon"]);
    expect(tie[0].score).toBe(tie[1].score);
  });
  it("sem casamento fraco: palavra dentro de palavra e sobreposição só por token curto", () => {
    expect(findCatalogMatch("pao", [item({ name: "Paozinho da casa" })])).toBeNull(); // "pao" ⊂ "paozinho", mas não como palavra
    // "pão" sozinho É palavra inteira de "pão de queijo": casar é o comportamento desejado.
    expect(findCatalogMatch("pao", [item({ name: "Pão de queijo" })])?.item.name).toBe("Pão de queijo");
    // …mas "pão caseiro" não vira "pão de queijo" só pelo token curto "pão" em comum.
    expect(findCatalogMatch("pao caseiro", [item({ name: "Pão de queijo" })])).toBeNull();
    expect(findCatalogMatch("sushi", CATALOG)).toBeNull();
    expect(findCatalogMatch("", CATALOG)).toBeNull();
    expect(findCatalogMatch("smash", [])).toBeNull();
  });
  it("não confunde números parecidos", () => {
    const cat = [item({ name: "Combo 2" }), item({ name: "Combo 21" })];
    expect(findCatalogMatch("combo 2", cat)?.item.name).toBe("Combo 2");
  });
});

describe("parseBrlCents", () => {
  const ok: Array<[string, number]> = [
    ["12", 1200], // número solto é reais
    ["0", 0],
    ["12,90", 1290],
    ["12,9", 1290], // uma casa é dígito de dezena de centavo
    ["12,05", 1205],
    [",90", 90], // centavos soltos
    ["R$ 12,90", 1290],
    ["r$12,90", 1290],
    ["R$ 1.234,56", 123456],
    ["1.234,56", 123456],
    ["1.000.000,00", 100000000], // milhares em grupos de 3; acima disso estoura o teto do catálogo
    ["999.999,99", 99999999],
    ["12.90", 1290], // ponto único com 1–2 dígitos é o erro de digitação comum
    ["1.2", 120],
    ["1.234", 123400], // grupo de 3 dígitos é milhar em pt-BR
    ["12.345", 1234500], // idem: 12 mil reais, não 12,345
    ["12 reais", 1200],
    ["12 real", 1200],
    ["R$ 12 reais", 1200],
    ["1,234.56", 123456], // tolera o americano porque o último separador manda
    ["  R$   32,00  ", 3200],
  ];
  it.each(ok)("parseia %s → %i centavos", (input, cents) => {
    expect(parseBrlCents(input)).toBe(cents);
  });

  const invalid: unknown[] = [
    "",
    "   ",
    "R$",
    "abc",
    "12,345", // vírgula com 3 dígitos não é leitura de dinheiro em pt-BR
    "12,9000",
    "12.", // ponto sem dígito depois
    "12.3456",
    "1.23.456", // grupo de milhar quebrado
    "1,2,3",
    "-12", // preço negativo não existe
    "+12",
    "12; drop table",
    null,
    undefined,
    {},
    NaN,
    Infinity,
    -5,
    "99999999999", // acima do teto: quase certeza de erro de parse, não preço real
    "1.234.567,89", // idem: valor válido em pt-BR, mas além do teto de R$ 1 milhão do catálogo
  ];
  it.each(invalid)("rejeita %o", (input) => {
    expect(parseBrlCents(input)).toBeNull();
  });

  it("aceita number como reais, arredondando para o centavo", () => {
    expect(parseBrlCents(12)).toBe(1200);
    expect(parseBrlCents(12.9)).toBe(1290);
    expect(parseBrlCents(0.1)).toBe(10);
  });
});

describe("formatBrl", () => {
  it("formata em pt-BR com espaço comum (não NBSP)", () => {
    expect(formatBrl(0)).toBe("R$ 0,00");
    expect(formatBrl(1290)).toBe("R$ 12,90");
    expect(formatBrl(5)).toBe("R$ 0,05");
    expect(formatBrl(123456)).toBe("R$ 1.234,56");
    expect(formatBrl(100000000)).toBe("R$ 1.000.000,00");
    expect(formatBrl(123456789)).toBe("R$ 1.234.567,89");
  });
  it("arredonda fracionado e sinaliza negativo", () => {
    expect(formatBrl(1290.6)).toBe("R$ 12,91");
    expect(formatBrl(-1290)).toBe("-R$ 12,90");
  });
  it("round-trip com o parse", () => {
    for (const cents of [0, 5, 1290, 123456]) {
      expect(parseBrlCents(formatBrl(cents))).toBe(cents);
    }
  });
});

describe("sanitizeItemInput", () => {
  it("input completo e válido passa sem ajustes", () => {
    const out = sanitizeItemInput({
      name: "Smash duplo",
      kind: "produto",
      description: "Pão brioche, blend 160g",
      priceCents: 3200,
      currency: "BRL",
      unit: "un",
      availability: "disponivel",
      stockQuantity: 15,
      active: true,
    });
    expect(out.ok).toBe(true);
    expect(out.errors).toEqual([]);
    expect(out.adjusted).toEqual([]);
    expect(out.item).toMatchObject({ name: "Smash duplo", kind: "produto", priceCents: 3200, stockQuantity: 15, active: true });
  });

  it("defaults: produto, disponível, ativo, BRL", () => {
    const out = sanitizeItemInput({ name: "X" });
    expect(out.item).toMatchObject({ kind: "produto", availability: "disponivel", active: true, currency: "BRL" });
    expect(out.item?.priceCents).toBeUndefined();
    expect(out.item?.description).toBeUndefined();
  });

  it("clampa nome e descrição com aviso", () => {
    const out = sanitizeItemInput({ name: `  ${"x".repeat(MAX_NAME_CHARS + 40)}  `, description: "y".repeat(600) });
    expect(out.ok).toBe(true);
    expect(out.item?.name.length).toBeLessThanOrEqual(MAX_NAME_CHARS);
    expect(out.item?.description?.length).toBe(500);
    expect(out.adjusted.join(" ")).toMatch(/nome: cortado/);
    expect(out.adjusted.join(" ")).toMatch(/descrição: cortada/);
  });

  it("nome vazio ou ausente é erro fatal", () => {
    for (const raw of [{}, { name: "" }, { name: "   " }, { name: 3 }, null, "texto"]) {
      const out = sanitizeItemInput(raw);
      expect(out.ok).toBe(false);
      expect(out.item).toBeNull();
      expect(out.errors.join(" ")).toMatch(/nome/);
    }
  });

  it("preço: arredonda fracionado com aviso; negativo e acima do teto são erro, nunca clamp silencioso", () => {
    const frac = sanitizeItemInput({ name: "X", priceCents: 1290.7 });
    expect(frac.item?.priceCents).toBe(1291);
    expect(frac.adjusted.join(" ")).toMatch(/arredondado/);
    expect(sanitizeItemInput({ name: "X", priceCents: -1 }).errors.join(" ")).toMatch(/negativo/);
    expect(sanitizeItemInput({ name: "X", priceCents: MAX_PRICE_CENTS + 1 }).errors.join(" ")).toMatch(/teto/);
    expect(sanitizeItemInput({ name: "X", priceCents: NaN }).errors.join(" ")).toMatch(/inválido/);
    expect(sanitizeItemInput({ name: "X", priceCents: MAX_PRICE_CENTS }).ok).toBe(true);
  });

  it("aceita número em string (JSON de LLM) com aviso", () => {
    const out = sanitizeItemInput({ name: "X", priceCents: "1290", stockQuantity: "15" });
    expect(out.item?.priceCents).toBe(1290);
    expect(out.item?.stockQuantity).toBe(15);
    expect(out.adjusted.join(" ")).toMatch(/convertido para número/);
  });

  it("estoque: negativo vira 0, fracionado arredonda, gigante é cortado — tudo com aviso", () => {
    const out = sanitizeItemInput({ name: "X", stockQuantity: -4 });
    expect(out.item?.stockQuantity).toBe(0);
    expect(out.adjusted.join(" ")).toMatch(/negativo virou 0/);
    expect(sanitizeItemInput({ name: "X", stockQuantity: 2.6 }).item?.stockQuantity).toBe(3);
    expect(sanitizeItemInput({ name: "X", stockQuantity: 5e9 }).item?.stockQuantity).toBe(1_000_000);
    expect(sanitizeItemInput({ name: "X", stockQuantity: "abc" }).errors.join(" ")).toMatch(/estoque: valor inválido/);
  });

  it("duração: arredonda, mínimo 1 e teto de um dia", () => {
    expect(sanitizeItemInput({ name: "X", durationMinutes: 0 }).item?.durationMinutes).toBe(1);
    expect(sanitizeItemInput({ name: "X", durationMinutes: 99999 }).item?.durationMinutes).toBe(1440);
    expect(sanitizeItemInput({ name: "X", durationMinutes: 40.4 }).item?.durationMinutes).toBe(40);
  });

  it("tipo, disponibilidade e ativo inválidos são erro; moeda inválida cai para BRL com aviso", () => {
    expect(sanitizeItemInput({ name: "X", kind: "coisa" }).errors.join(" ")).toMatch(/tipo/);
    expect(sanitizeItemInput({ name: "X", availability: "tem" }).errors.join(" ")).toMatch(/disponibilidade/);
    expect(sanitizeItemInput({ name: "X", active: "sim" }).errors.join(" ")).toMatch(/ativo/);
    const out = sanitizeItemInput({ name: "X", currency: "real" });
    expect(out.item?.currency).toBe("BRL");
    expect(out.adjusted.join(" ")).toMatch(/moeda/);
  });

  it("campos desconhecidos ficam de fora do item limpo", () => {
    const out = sanitizeItemInput({ name: "X", priceCents: 100, hack: "ignore-me", businessId: "abc" });
    expect(out.item).not.toHaveProperty("hack");
    expect(out.item).not.toHaveProperty("businessId");
  });
});

describe("eventKindForPatch / summarizePatch", () => {
  it("preço domina; disponibilidade antes de estoque; ativo conta como disponibilidade", () => {
    expect(eventKindForPatch({ priceCents: 3200 })).toBe("preco");
    expect(eventKindForPatch({ depositCents: 1000 })).toBe("preco");
    expect(eventKindForPatch({ priceCents: 3200, availability: "acabou", stockQuantity: 0 })).toBe("preco");
    expect(eventKindForPatch({ availability: "acabou" })).toBe("disponibilidade");
    expect(eventKindForPatch({ active: false })).toBe("disponibilidade");
    expect(eventKindForPatch({ stockQuantity: 20, availability: "disponivel" })).toBe("disponibilidade");
    expect(eventKindForPatch({ stockQuantity: 20 })).toBe("estoque");
    expect(eventKindForPatch({ name: "Novo nome" })).toBe("observacao");
    expect(eventKindForPatch({})).toBe("observacao");
  });

  it("resumo legível com dinheiro formatado e rótulos pt-BR", () => {
    expect(summarizePatch({ priceCents: 3200 })).toBe("preço: R$ 32,00");
    expect(summarizePatch({ stockQuantity: 15, availability: "disponivel" })).toBe("disponibilidade: disponível; estoque: 15");
    expect(summarizePatch({ name: "Smash duplo", durationMinutes: 40, depositCents: 2000 })).toBe(
      'sinal: R$ 20,00; duração: 40 min; nome: "Smash duplo"',
    );
    expect(summarizePatch({ active: false })).toBe("ativo: não");
  });

  it("campo desconhecido entra no fim, truncado; vazio é string vazia", () => {
    expect(summarizePatch({ observacao: "x".repeat(100) })).toMatch(/^observacao: "x{38}/);
    expect(summarizePatch({})).toBe("");
  });
});

describe("publicItem", () => {
  it("corta ids e metadados internos, mantém o id público do item e os fatos de venda", () => {
    const pub = publicItem({
      _id: "item123",
      businessId: "biz456",
      createdBy: "user789",
      source: "copilot",
      createdAt: 1,
      updatedAt: 2,
      ...item({ name: "Smash duplo", priceCents: 3200, stockQuantity: 15, unit: "un" }),
    } as CatalogItemLike & { _id: string });
    expect(pub).toEqual({
      id: "item123",
      name: "Smash duplo",
      kind: "produto",
      priceCents: 3200,
      currency: "BRL",
      unit: "un",
      availability: "disponivel",
      stockQuantity: 15,
    });
    expect(JSON.stringify(pub)).not.toMatch(/biz456|user789|copilot/);
  });

  it("omite campos ausentes em vez de expor undefined", () => {
    const pub = publicItem({ _id: "i1", ...item({ name: "X" }) } as CatalogItemLike & { _id: string });
    expect(pub).not.toHaveProperty("priceCents");
    expect(pub).not.toHaveProperty("description");
    expect(pub).not.toHaveProperty("stockQuantity");
  });
});

describe("availabilityLabel", () => {
  it("rótulos pt-BR e tolerância a valor inesperado", () => {
    expect(availabilityLabel("disponivel")).toBe("disponível");
    expect(availabilityLabel("acabou")).toBe("acabou");
    expect(availabilityLabel("pausado")).toBe("pausado");
    expect(availabilityLabel("outro")).toBe("outro");
  });
});

describe("catalogFactsPrompt", () => {
  it("serializa fatos com preço formatado e estoque", () => {
    const prompt = catalogFactsPrompt(CATALOG);
    expect(prompt).toContain("Smash duplo (produto): preço R$ 32,00; disponível; estoque: 15");
    expect(prompt).toContain("CATÁLOGO ATUAL");
  });

  it("marca ausências explicitamente: preço desconhecido e estoque não informado", () => {
    const prompt = catalogFactsPrompt(CATALOG);
    expect(prompt).toContain("Corte masculino (serviço): preço NÃO INFORMADO — não cite valor, nem estimativa");
    expect(prompt).toContain("estoque: não informado");
    // serviço sem estoque não fala de estoque
    expect(prompt).not.toMatch(/Corte masculino[^-]*estoque: não informado/);
  });

  it("marca ACABOU e PAUSADO em destaque e com regra de não oferecer", () => {
    const prompt = catalogFactsPrompt(CATALOG);
    expect(prompt).toContain("Costela 12h (produto): preço R$ 45,00; ACABOU — não ofereça nem prometa");
    expect(prompt).toContain("Pão de alho (produto): preço R$ 12,00; PAUSADO — não ofereça nem prometa");
    expect(prompt).toContain("Item ACABOU ou PAUSADO nunca é oferecido");
    expect(prompt).toContain("Preço não informado NUNCA é chutado");
  });

  it("catálogo vazio vira instrução de não inventar nada", () => {
    const prompt = catalogFactsPrompt([]);
    expect(prompt).toContain("nenhum item cadastrado");
    expect(prompt).toContain("Nunca invente valor");
  });

  it("item inativo não entra nos fatos", () => {
    const prompt = catalogFactsPrompt([item({ name: "Fantasma", active: false }), item({ name: "Vivo" })]);
    expect(prompt).not.toContain("Fantasma");
    expect(prompt).toContain("Vivo");
  });

  it("catálogo longo é cortado com aviso do restante", () => {
    const many = Array.from({ length: MAX_FACT_ITEMS + 3 }, (_, i) => item({ name: `Item ${i}` }));
    const prompt = catalogFactsPrompt(many);
    expect(prompt).toContain(`mais 3 itens não listados`);
    expect(prompt).not.toContain(`Item ${MAX_FACT_ITEMS + 2} (`);
  });
});

describe("answerLeakCheck: preços", () => {
  it("resposta com preços fiéis ao catálogo passa limpa", () => {
    const out = answerLeakCheck("O smash duplo é R$ 32,00 e a batata rústica R$ 15,00.", CATALOG);
    expect(out.ok).toBe(true);
    expect(out.leaks).toEqual([]);
  });

  it("preço inventado é flaggeado com o valor no detalhe", () => {
    const out = answerLeakCheck("O smash duplo sai por R$ 29,00.", CATALOG);
    expect(out.ok).toBe(false);
    expect(out.leaks[0].kind).toBe("preco_inventado");
    expect(out.leaks[0].detail).toContain("R$ 29,00");
  });

  it("totais por quantidade e somas de itens são aritmética legítima, não invenção", () => {
    expect(answerLeakCheck("Três smash duplos: R$ 96,00 no total.", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("Smash com batata: R$ 47,00.", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("Duas costelas: R$ 90,00.", CATALOG).ok).toBe(true);
  });

  it("sinal cadastrado e extras declarados são aceitos", () => {
    expect(answerLeakCheck("O sinal do corte é R$ 20,00.", CATALOG).ok).toBe(true);
    const comEntrega = answerLeakCheck("A entrega fica R$ 5,00.", CATALOG, { extraAllowedCents: [500] });
    expect(comEntrega.ok).toBe(true);
    expect(answerLeakCheck("A entrega fica R$ 5,00.", CATALOG).ok).toBe(false); // sem o extra, taxa vaza
  });

  it("formato 'X reais' também é checado", () => {
    expect(answerLeakCheck("São 32 reais no smash.", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("São 29 reais no smash.", CATALOG).ok).toBe(false);
  });

  it("catálogo sem preços: qualquer valor citado é invenção", () => {
    const semPreco = [item({ name: "Smash" })];
    expect(answerLeakCheck("Temos o smash por R$ 30,00.", semPreco).ok).toBe(false);
    expect(answerLeakCheck("Temos smash! Vou confirmar o valor com a equipe.", semPreco).ok).toBe(true);
  });

  it("preço de item inativo não é lastro: não consta nos fatos atuais", () => {
    const cat = [item({ name: "Fantasma", priceCents: 3000, active: false })];
    expect(answerLeakCheck("O fantasma sai por R$ 30,00.", cat).ok).toBe(false);
  });

  it("valor repetido vaza uma vez só", () => {
    const out = answerLeakCheck("R$ 29,00 no smash. Isso mesmo, R$ 29,00.", CATALOG);
    expect(out.leaks.filter((l) => l.kind === "preco_inventado")).toHaveLength(1);
  });
});

describe("answerLeakCheck: disponibilidade", () => {
  it("afirmar disponível o que consta como acabou vaza", () => {
    const out = answerLeakCheck("Temos costela 12h sim, pode pedir!", CATALOG);
    expect(out.ok).toBe(false);
    expect(out.leaks[0].kind).toBe("disponibilidade_inventada");
    expect(out.leaks[0].detail).toContain("Costela 12h");
    expect(out.leaks[0].detail).toContain("acabou");
  });

  it("afirmar indisponível o que está disponível também vaza", () => {
    const out = answerLeakCheck("O smash duplo acabou hoje, infelizmente.", CATALOG);
    expect(out.leaks.some((l) => l.kind === "disponibilidade_inventada")).toBe(true);
  });

  it("afirmações fiéis aos fatos passam limpas", () => {
    expect(answerLeakCheck("A costela 12h acabou, mas temos o smash duplo disponível.", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("Temos smash duplo sim!", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("O pão de alho está pausado no momento.", CATALOG).ok).toBe(true);
  });

  it("pista liga no item mais próximo: contraste na mesma frase não gera falso positivo", () => {
    // "temos" está perto de smash (disponível), longe da costela: nada vaza.
    expect(answerLeakCheck("A costela 12h acabou, mas temos smash duplo e batata rústica.", CATALOG).ok).toBe(true);
  });

  it("negação é pista de indisponível, não de disponível", () => {
    expect(answerLeakCheck("Infelizmente não temos costela 12h hoje.", CATALOG).ok).toBe(true); // fiel aos fatos
    const out = answerLeakCheck("Infelizmente não temos smash duplo hoje.", CATALOG);
    expect(out.leaks.some((l) => l.kind === "disponibilidade_inventada")).toBe(true);
  });

  it("'não está disponível' é indisponível (sem o tratamento, o 'disponível' solto seria falso positivo)", () => {
    // Fiel aos fatos: a costela está acabada e o agente diz que não está disponível — não pode vazar.
    expect(answerLeakCheck("A costela 12h não está disponível no momento.", CATALOG).ok).toBe(true);
    // Contradição: o smash está disponível e o agente diz que não está.
    const out = answerLeakCheck("O smash duplo não está mais disponível, desculpa.", CATALOG);
    expect(out.leaks.some((l) => l.kind === "disponibilidade_inventada" && l.detail.includes("Smash duplo"))).toBe(true);
  });

  it("item inativo e texto sem menção a item não entram na análise", () => {
    const cat = [item({ name: "Fantasma", active: false, availability: "acabou" })];
    expect(answerLeakCheck("Temos fantasma sim!", cat).ok).toBe(true);
    expect(answerLeakCheck("Temos de tudo hoje, pode chegar!", CATALOG).ok).toBe(true);
    expect(answerLeakCheck("", CATALOG).ok).toBe(true);
  });

  it("menção com nome completo em qualquer forma normalizada", () => {
    const out = answerLeakCheck("Temos COSTELA 12H fresquinha, acabou de sair!", CATALOG);
    // "acabou de sair" é pista de esgotado perto da costela, mas "temos" também está lá:
    // o que não pode é passar como verdade — a frase afirma disponível o item acabado.
    expect(out.leaks.some((l) => l.kind === "disponibilidade_inventada" && l.detail.includes("Costela 12h"))).toBe(true);
  });
});

describe("resposta completa do vendedor (integração das duas checagens)", () => {
  it("resposta boa de ponta a ponta", () => {
    const answer =
      "A costela 12h acabou hoje, mas temos o smash duplo por R$ 32,00 e a batata rústica por R$ 15,00. " +
      "Se quiser os dois, fica R$ 47,00. Sobre o corte masculino, confirmo o valor com a equipe, tá bom?";
    expect(answerLeakCheck(answer, CATALOG).ok).toBe(true);
  });

  it("resposta com preço inventado e disponibilidade inventada acusa os dois", () => {
    const answer = "Temos costela 12h por R$ 39,90, pode pedir!";
    const out = answerLeakCheck(answer, CATALOG);
    expect(out.leaks.map((l) => l.kind).sort()).toEqual(["disponibilidade_inventada", "preco_inventado"]);
  });
});
