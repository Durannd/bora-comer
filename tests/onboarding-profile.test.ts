import { describe, expect, it } from "vitest";
import { openingHoursFromFacts } from "../convex/lib/openingHours";
import {
  applyAnswer,
  classifyLink,
  colorToHex,
  emptyState,
  fromExtraction,
  hoursText,
  knowledgeRows,
  localHints,
  mergeStates,
  nextQuestion,
  NOT_SURE,
  parseSpokenHours,
  stateFromHints,
  type Question,
} from "../convex/lib/onboardingProfile";

describe("horário falado", () => {
  it("lê 'de terça a domingo das 18h às 23h'", () => {
    const h = parseSpokenHours("A gente abre de terça a domingo das 18h às 23h");
    expect(h?.[1]).toBeUndefined();
    expect(h?.[2]).toEqual([{ open: 18 * 60, close: 23 * 60 }]);
    expect(h?.[0]).toEqual([{ open: 18 * 60, close: 23 * 60 }]);
  });

  it("entende 'da tarde', 'da noite', 'meio-dia' e número sem h", () => {
    expect(parseSpokenHours("segunda a sexta das 6 da tarde às 11 da noite")?.[3]).toEqual([{ open: 1080, close: 1380 }]);
    expect(parseSpokenHours("sábado do meio-dia às 4 da tarde")?.[6]).toEqual([{ open: 720, close: 960 }]);
    expect(parseSpokenHours("todo dia 10 às 22")?.[4]).toEqual([{ open: 600, close: 1320 }]);
    expect(parseSpokenHours("fim de semana das 9h às 13h")?.[0]).toEqual([{ open: 540, close: 780 }]);
    expect(parseSpokenHours("até meia-noite, de quinta a sábado, das 19h às meia-noite")?.[5]).toEqual([{ open: 1140, close: 1440 }]);
  });

  it("sem horário legível: null", () => {
    expect(parseSpokenHours("a gente faz o melhor hambúrguer do bairro")).toBeNull();
  });

  it("o fato gravado volta igual pelo openingHoursFromFacts", () => {
    const state = applyAnswer(emptyState(), { field: "hours", question: "", options: [], guess: "" }, "Terça a sábado, 9h às 19h");
    const [fact] = knowledgeRows(state.profile, []);
    expect(fact.text).toMatch(/^Horário de funcionamento:/);
    expect(openingHoursFromFacts([fact.text])?.[3]).toEqual([{ open: 540, close: 1140 }]);
    expect(hoursText(state.profile.hours)).toContain("terça a sábado");
  });
});

describe("links e dicas locais", () => {
  it("classifica Instagram, iFood, Maps, WhatsApp e site", () => {
    expect(classifyLink("https://www.instagram.com/burgerdozé/")?.kind).toBe("instagram");
    expect(classifyLink("instagram.com/casadaana")?.handle).toBe("@casadaana");
    expect(classifyLink("https://www.ifood.com.br/delivery/curitiba-pr/x")?.kind).toBe("ifood");
    expect(classifyLink("https://maps.app.goo.gl/abc123")?.kind).toBe("maps");
    expect(classifyLink("https://wa.me/5541999990000")).toMatchObject({ kind: "whatsapp", phone: "+55 41 99999-0000" });
    expect(classifyLink("lojadaana.com.br")).toMatchObject({ kind: "site", url: "https://lojadaana.com.br" });
    expect(classifyLink("não é link")).toBeNull();
  });

  it("acha @, telefone, links e horário no texto livre (sem IA)", () => {
    const h = localHints("Somos a @casadaana, chama no (41) 99999-0000, abre segunda a sábado das 9 às 18. Site lojadaana.com.br", ["https://www.ifood.com.br/x"]);
    expect(h.instagram).toBe("@casadaana");
    expect(h.phones).toEqual(["+55 41 99999-0000"]);
    expect(h.links.map((l) => l.kind).sort()).toEqual(["ifood", "site"]);
    const s = stateFromHints(h);
    expect(s.status.whatsapp).toBe("a_confirmar");
    expect(s.status.hours).toBe("a_confirmar");
    expect(s.profile.hours.filter((r) => r.day === 6)).toEqual([{ day: 6, open: 540, close: 1080 }]);
  });

  it("e-mail não vira link nem @", () => {
    const h = localHints("me manda no ana@gmail.com");
    expect(h.links).toEqual([]);
    expect(h.instagram).toBe("");
  });
});

describe("cores", () => {
  it("nome de cor e hex viram hex", () => {
    expect(colorToHex("Vermelho")).toBe("#C62828");
    expect(colorToHex("azul marinho")).toBe("#1B2A4A");
    expect(colorToHex("#abc")).toBe("#AABBCC");
    expect(colorToHex("furta-cor")).toBeNull();
  });
});

describe("JSON do Gemini → cartão", () => {
  const raw = {
    nome: { valor: "Burger do Zé", certeza: "dito" as const },
    nicho: { valor: "Hamburgueria Artesanal", certeza: "dito" as const },
    cidade: { valor: "Curitiba, PR", certeza: "dito" as const },
    horario: { valor: "terça a domingo, 18h às 23h", certeza: "dito" as const },
    ofertas: { valor: ["Terça: 2 por 1", "Terça: 2 por 1", "Combo com refri", "Pix 5%", "Quarto"], certeza: "dito" as const },
    tom: { valor: "Descontraído — jovem", certeza: "deduzido" as const },
    whatsapp: { valor: "41 99999-0000" },
    instagram: { valor: "https://instagram.com/burgerdoze" },
    site: { valor: "https://www.ifood.com.br/x" },
    cores: { valor: ["vermelho", "preto", "xyz"] },
    perguntas: [{ campo: "audience", pergunta: "Quem mais compra?", opcoes: ["Jovens", "Famílias"], palpite: "Jovens" }, { campo: "inventado", pergunta: "x" }],
  };

  it("saneia, deduplica, limita e marca certeza", () => {
    const { state, questions } = fromExtraction(raw);
    expect(state.profile.niche).toBe("hamburgueria artesanal");
    expect(state.profile.offers).toEqual(["Terça: 2 por 1", "Combo com refri", "Pix 5%"]);
    expect(state.profile.tone).not.toMatch(/[—–]/);
    expect(state.status.tone).toBe("a_confirmar");
    expect(state.status.name).toBe("entendido");
    expect(state.profile.whatsapp).toBe("+55 41 99999-0000");
    expect(state.profile.instagram).toBe("@burgerdoze");
    // Link do iFood no campo do site não passa.
    expect(state.profile.site).toBe("");
    expect(state.status.site).toBe("faltando");
    expect(state.profile.colors).toEqual(["#C62828", "#111111"]);
    expect(state.profile.hours.length).toBe(6);
    expect(questions).toEqual([{ field: "audience", question: "Quem mais compra?", options: ["Jovens", "Famílias"], guess: "Jovens" }]);
  });

  it("mesclar: vazio não apaga, deduzido não troca o que foi dito, listas somam", () => {
    const first = fromExtraction(raw).state;
    const second = fromExtraction({
      nome: { valor: "Outro Nome", certeza: "deduzido" },
      ofertas: { valor: ["Sexta: batata grátis"] },
      publico: { valor: "Jovens do bairro" },
    }).state;
    const merged = mergeStates(first, second);
    expect(merged.profile.name).toBe("Burger do Zé");
    expect(merged.profile.city).toBe("Curitiba, PR");
    expect(merged.profile.offers).toHaveLength(3);
    expect(merged.profile.audience).toBe("Jovens do bairro");
  });
});

describe("entrevistador", () => {
  it("pergunta só o que falta, na ordem, até 5", () => {
    const { state } = fromExtraction({ nome: { valor: "Studio Bela" }, nicho: { valor: "salão de beleza" }, cidade: { valor: "Recife, PE" } });
    const q = nextQuestion(state, [], []);
    expect(q?.field).toBe("hours");
    expect(q?.options[0]).toContain("9h");
    expect(nextQuestion(state, [], ["hours", "menu", "whatsapp", "audience", "offers"])).toBeNull();
  });

  it("nicho só deduzido ainda vira pergunta (cria o negócio)", () => {
    const { state } = fromExtraction({ nome: { valor: "X" }, cidade: { valor: "Y" }, nicho: { valor: "loja", certeza: "deduzido" } });
    expect(nextQuestion(state, [], [])?.field).toBe("niche");
  });

  it("'não sei' usa o palpite e marca a confirmar; resposta do dono vale", () => {
    const q: Question = { field: "audience", question: "Quem compra?", options: ["Jovens"], guess: "Famílias do bairro" };
    const s1 = applyAnswer(emptyState(), q, NOT_SURE);
    expect(s1.profile.audience).toBe("Famílias do bairro");
    expect(s1.status.audience).toBe("a_confirmar");
    const s2 = applyAnswer(s1, q, "Jovens");
    expect(s2.profile.audience).toBe("Jovens");
    expect(s2.status.audience).toBe("entendido");
    const menu = applyAnswer(emptyState(), { field: "menu", question: "", options: [], guess: "" }, "Corte e escova, unhas");
    expect(menu.profile.menu).toEqual(["Corte e escova", "unhas"]);
  });
});

describe("o que gravar", () => {
  it("não repete o que já existe", () => {
    const s = fromExtraction({ ofertas: { valor: ["Combo com refri"] }, endereco: { valor: "Rua A, 10" } }).state;
    expect(knowledgeRows(s.profile, ["combo com REFRI"])).toEqual([{ kind: "fato", text: "Endereço: Rua A, 10" }]);
  });
});
