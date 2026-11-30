// F10: achados da 2ª rodada de QA (N-01, N-02 e companhia).
import { describe, expect, it } from "vitest";
import { applyAnswer, emptyState, fromExtraction, hoursText, hoursToRows, parseSpokenHours, placeMatchesName } from "../convex/lib/onboardingProfile";

const spoken = (t: string) => hoursText(hoursToRows(parseSpokenHours(t)));

describe("N-01: 'fecho <dia>' fecha o dia citado", () => {
  it("fecho segunda e terça, resto das 18 às 23", () => {
    expect(spoken("fecho segunda e terca, resto das 18 as 23")).toBe("quarta a domingo, 18h às 23h; fechado segunda e terça");
    expect(spoken("fecho as segundas e tercas, resto 11 as 15")).toBe("quarta a domingo, 11h às 15h; fechado segunda e terça");
  });

  it("outros jeitos de dizer que fecha", () => {
    expect(spoken("das 18 as 23, fechamos na segunda")).toBe("terça a domingo, 18h às 23h; fechado segunda");
    expect(spoken("nao abro domingo, o resto 8 as 17")).toBe("segunda a sábado, 8h às 17h; fechado domingo");
    expect(spoken("folga de segunda a quarta, resto 18 as 23")).toBe("quinta a domingo, 18h às 23h; fechado segunda, terça e quarta");
  });

  it("'fecha <dia> <hora>' é hora de fechar, não dia fechado", () => {
    expect(spoken("abre todo dia as 8h e fecha sabado as 12h")).not.toContain("fechado sábado");
  });

  it("pausa do almoço continua", () => {
    expect(spoken("segunda a sexta das 8 às 18, fecho das 12 às 13 pro almoço")).toBe(
      "segunda a sexta, 8h às 12h e 13h às 18h; fechado sábado e domingo",
    );
    expect(spoken("fecho 15h pro almoço")).toBe("");
  });
});

describe("N-02: 'ao meio dia', dois turnos e 'só até'", () => {
  it("seg a sex com dois turnos e sábado só até meio dia", () => {
    expect(spoken("seg a sex das 9h ao meio dia e das 14h as 18h, sabado so ate meio dia")).toBe(
      "segunda a sexta, 9h às 12h e 14h às 18h; sábado, 9h às 12h; fechado domingo",
    );
  });

  it("domingo só até meio dia usa a abertura dos outros dias", () => {
    expect(spoken("de terca a sabado das 9 as 18, domingo so ate meio dia")).toBe(
      "terça a sábado, 9h às 18h; domingo, 9h às 12h; fechado segunda",
    );
  });

  it("'ao' como conector de faixa", () => {
    expect(spoken("segunda a sexta das 8 ao meio-dia")).toBe("segunda a sexta, 8h às 12h; fechado sábado e domingo");
  });

  it("a 1ª rodada continua igual", () => {
    expect(spoken("todo dia menos segunda, das 6 as 20")).toBe("terça a domingo, 6h às 20h; fechado segunda");
    expect(spoken("segunda a sexta 8 as 18 sabado 8 as 12")).toBe("segunda a sexta, 8h às 18h; sábado, 8h às 12h; fechado domingo");
    expect(spoken("só fim de semana das 10 as 18")).toBe("sábado e domingo, 10h às 18h; fechado segunda, terça, quarta, quinta e sexta");
    expect(spoken("das 18h até meia-noite")).toBe("todos os dias, 18h às 0h");
    expect(spoken("terça a domingo das 6 da tarde às 11 da noite")).toBe("terça a domingo, 18h às 23h; fechado segunda");
  });
});

describe("N-09: Google com o mesmo nome próprio e outro tipo de negócio", () => {
  it("Pizzaria do Zé não é Bar do Zé nem Oficina do Zé", () => {
    expect(placeMatchesName("Pizzaria do Zé", "Bar do Zé")).toBe(false);
    expect(placeMatchesName("Pizzaria do Zé", "Oficina do Zé")).toBe(false);
    expect(placeMatchesName("Pizzaria do Zé", "Pizzaria do Zé Delivery")).toBe(true);
    expect(placeMatchesName("Padaria da Cida", "Panificadora da Cida")).toBe(true);
    expect(placeMatchesName("Zé Lanches", "Zé")).toBe(true);
  });
});

describe("N-12: cidade com bairro na mesma resposta", () => {
  it("curitiba, bairro agua verde", () => {
    const q = { field: "city" as const, question: "Em qual cidade?", options: [], guess: "" };
    const s = applyAnswer(emptyState(), q, "curitiba, bairro agua verde");
    expect(s.profile.city).toBe("curitiba");
    expect(s.profile.neighborhood).toBe("agua verde");
    expect(applyAnswer(emptyState(), q, "Recife, PE").profile.city).toBe("Recife, PE");
  });
});

describe("N-06: tom e estilo que o dono não citou ficam a confirmar", () => {
  const raw = { nome: "Doces da Lu", tom: "próximo, carinhoso e caseiro", estilo: "delicado e caseiro" };

  it("fala sem tom nem estilo: os dois a confirmar", () => {
    const { state } = fromExtraction(raw, "Sou a Lu, faço doces caseiros em Curitiba, bolo de pote e brigadeiro, entrego no bairro");
    expect(state.status.tone).toBe("a_confirmar");
    expect(state.status.style).toBe("a_confirmar");
    expect(state.status.name).toBe("entendido");
  });

  it("quando o dono fala do jeito e do visual, fica entendido", () => {
    const { state } = fromExtraction(raw, "falo com as clientes de um jeito bem descontraído, e gosto de um visual clean, cores claras");
    expect(state.status.tone).toBe("entendido");
    expect(state.status.style).toBe("entendido");
  });
});
