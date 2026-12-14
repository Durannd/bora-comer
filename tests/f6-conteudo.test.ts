// F6 · achados de conteúdo do QA da demo em produção (30/11): produto inventado (P-01/P-02), frase quebrada
// no "Dado:" (P-03), mesmo dado com números diferentes (P-04), dia da semana trocado (P-07), chamada do
// WhatsApp sem verbo (P-08) e pauta vencida "ativa" (P-19/N2).
import { describe, expect, it } from "vitest";
import { capRatios, formatRatioText, stripFactRefs } from "../convex/lib/dossie";
import { inventedPromises } from "../convex/lib/guards";
import { unknownMenuItems, unknownItemsWarning } from "../convex/lib/menuGuard";
import { buildRationale, parseRationale, recheckRationale, setWarning } from "../convex/lib/postWarnings";
import { deterministicCheck, guardProfileOf, itemDoubts, strictFindings } from "../convex/lib/promiseGuard";
import { fixDanglingWhatsapp, scrubPlaceholderPhones } from "../convex/lib/text";
import { eventPassed, pautaClass, trendExpired } from "../convex/lib/trendJudge";
import { nextWeekdayStart, slotDayText, weekdayMismatch, weekdaysCited, weekdayWarning } from "../convex/lib/weekdayText";

const at = (iso: string) => Date.parse(`${iso}-03:00`);
const MON = at("2026-11-30T17:50:00"); // segunda
const MENU = ["Smash duplo", "Burger de costela", "Batata rústica", "Milkshake de doce de leite", "Pão brioche da casa"];
const PROFILE = guardProfileOf(
  { goal: "Aumentar pedidos diretos pelo WhatsApp", ctas: { whatsapp: "+55 41 99999-0000" }, menuHighlights: MENU, niche: "hamburgueria artesanal" },
  [
    { kind: "oferta", text: "Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp" },
    { kind: "fato", text: "O delivery é por app terceirizado" },
  ],
);

describe("P-01 · vale-presente e outras ofertas fora do cadastro", () => {
  const caption = "Presente de Natal resolvido: o vale-presente do Bora! Passa aqui e garante o seu.";

  it("a trava da publicação e a régua da tela acusam o vale-presente não cadastrado", () => {
    expect(deterministicCheck(caption, PROFILE).filter((f) => f.verdict === "inventada").map((f) => f.label)).toEqual(["vale-presente"]);
    expect(strictFindings(caption, PROFILE).map((f) => f.label)).toEqual(["vale-presente"]);
    expect(inventedPromises("Sorteio de um combo no fim do mês!", "")).toContain("sorteio");
  });

  it("vale-presente cadastrado nas ofertas pode ser citado", () => {
    const withOffer = guardProfileOf({ goal: "", ctas: {}, menuHighlights: MENU }, [{ kind: "oferta", text: "Vale-presente de R$ 50 para o Natal" }]);
    expect(deterministicCheck(caption, withOffer).filter((f) => f.verdict === "inventada")).toEqual([]);
    expect(strictFindings(caption, withOffer)).toEqual([]);
  });
});

describe("P-02 · item fora do cardápio", () => {
  it("acusa o sabor/proteína que o dono não vende (caso real: Burger de Angus)", () => {
    expect(unknownMenuItems("Burger de Angus que respeita sua fome, agora com pão de brioche artesanal!", MENU)).toEqual(["Burger de Angus"]);
    expect(unknownMenuItems("Chegou o smash triplo e o milkshake de pistache", MENU)).toEqual(["smash triplo", "milkshake de pistache"]);
  });

  it("não acusa item do cardápio, adjetivo genérico nem ingrediente com 'com'", () => {
    for (const t of [
      "Smash duplo saindo da chapa",
      "Burger de costela no capricho",
      "Burger artesanal de respeito",
      "Hambúrguer suculento com cheddar e bacon",
      "Pão brioche da casa, tostadinho",
      "Milkshake de doce de leite pra fechar",
      "Lanche de sábado é aqui",
    ])
      expect(unknownMenuItems(t, MENU)).toEqual([]);
  });

  it("item das fotos ou pedido pelo dono vale como catálogo; fora de comida não acusa", () => {
    expect(unknownMenuItems("Burger de frango crocante", MENU)).toEqual(["Burger de frango"]);
    expect(unknownMenuItems("Burger de frango crocante", [...MENU, "burger de frango empanado"])).toEqual([]);
    expect(unknownMenuItems("Torta de chocolate", ["Corte masculino"], false)).toEqual([]);
  });

  it("vira dúvida (aviso no Revise), nunca bloqueio", () => {
    const doubts = itemDoubts("Burger de Angus que respeita sua fome.", PROFILE);
    expect(doubts).toHaveLength(1);
    expect(doubts[0]).toMatchObject({ verdict: "duvidosa", hard: false, label: "item fora do cardápio (Burger de Angus)" });
    expect(unknownItemsWarning(["Burger de Angus"])).toBe("fala de Burger de Angus, que não está no cardápio nem nas ofertas");
  });
});

describe("P-03 · motivo sem índice e sem frase quebrada", () => {
  const fatos = [{ texto: "a IA não cita a casa em \"onde comer no Mercês\"" }, { texto: "a IA não cita o delivery" }, { texto: "x" }, { texto: "Reel tem 2,1x o alcance de foto na sua página" }];

  it("casos reais: 'O Reel utiliza aponta' e 'citada em e'", () => {
    expect(stripFactRefs("O Reel utiliza o fato [3] que aponta o alcance superior.", fatos)).toBe(
      "O Reel utiliza o fato “Reel tem 2,1x o alcance de foto na sua página” que aponta o alcance superior.",
    );
    expect(stripFactRefs("O Reel utiliza o fato [3] que aponta o alcance superior.")).toBe("O Reel utiliza o dado da página que aponta o alcance superior.");
    expect(stripFactRefs("Ataca a invisibilidade nas IAs citada em [0] e [1], focando no delivery.")).toBe(
      "Ataca a invisibilidade nas IAs citada nos dados da página, focando no delivery.",
    );
    expect(stripFactRefs("Ataca a invisibilidade nas IAs citada em [0] e [1], focando no delivery.", fatos)).toBe(
      "Ataca a invisibilidade nas IAs citada em “a IA não cita a casa em \"onde comer no Mercês\"” e “a IA não cita o delivery”, focando no delivery.",
    );
  });

  it("o começo 'O dado [n] mostra que' continua saindo inteiro", () => {
    expect(stripFactRefs("O dado [5] mostra que o sabor é nossa maior força.", fatos)).toBe("O sabor é nossa maior força.");
    expect(stripFactRefs("O Reel rende mais. Os fatos [2] e [3] indicam que vale insistir.")).toBe("O Reel rende mais. Vale insistir.");
  });
});

describe("P-04 · a mesma razão de formato, o mesmo número", () => {
  it("teto único: 'mais de 10x' no dossiê, no plano e no texto do modelo", () => {
    expect(formatRatioText(74)).toBe("mais de 10x");
    expect(formatRatioText(2.14)).toBe("2,1x");
    expect(capRatios("Reel tem 74,0x o alcance de foto… Reels têm 74x mais")).toBe("Reel tem mais de 10x o alcance de foto… Reels têm mais de 10x mais");
    expect(capRatios("Carrossel rende 2,1x e 3x mais")).toBe("Carrossel rende 2,1x e 3x mais");
  });

  it("a manutenção dos avisos corrige o número antigo gravado no motivo", () => {
    const old = "⚠️ Revise: o texto usa clichê (venha conferir). Dado: Reel tem 74,0x o alcance de foto na sua página.";
    expect(recheckRationale(old, { promises: [], missingDishes: [] }).rationale).toBe(
      "⚠️ Revise: o texto usa clichê (venha conferir). Dado: Reel tem mais de 10x o alcance de foto na sua página.",
    );
  });
});

describe("P-07 · dia da semana na legenda", () => {
  it("casos reais publicados na segunda", () => {
    expect(weekdayMismatch("Domingou no Mercês 🍔 Domingo pede uma saída.", MON)).toEqual({ cited: [0], actual: 1 });
    expect(weekdayMismatch("Sábado pede aquele mimo… nada de cozinhar hoje.", MON)).toEqual({ cited: [6], actual: 1 });
    expect(weekdayWarning({ cited: [6], actual: 1 })).toBe("cita sábado, mas o post sai numa segunda");
  });

  it("recorrência, intervalo, anúncio e o dia certo não acusam", () => {
    for (const t of [
      "Toda sexta tem smash duplo.",
      "Aberto de terça a domingo, das 18h às 23h.",
      "Neste sábado tem novidade.",
      "Amanhã é sábado, já garante o seu.",
      "Segunda vez que esgota!",
      "Boa segunda-feira! E sábado tem mais.",
      "Smash pra sexta à noite.",
    ])
      expect(weekdayMismatch(t, MON)).toBeNull();
    expect(weekdaysCited("Sextou no Mercês")).toEqual([5]);
  });

  it("o prompt da Nina leva dia e hora; o aviso de dia é trocado sem mexer nos outros", () => {
    expect(slotDayText(at("2026-12-05T21:00:00"))).toBe("num sábado (05/12, 21h)");
    expect(new Date(nextWeekdayStart(6, MON)).toISOString()).toBe("2026-12-05T03:00:00.000Z");
    const r = buildRationale(["usa clichê (venha conferir)"], "Dado: x.");
    const withDay = setWarning(r, "dia", "cita sábado, mas o post sai numa segunda");
    expect(withDay).toBe("⚠️ Revise: o texto cita sábado, mas o post sai numa segunda; usa clichê (venha conferir). Dado: x.");
    expect(parseRationale(withDay)?.warnings.map((w) => w.kind)).toEqual(["dia", "cliche"]);
    expect(setWarning(withDay, "dia", "")).toBe(r);
  });
});

describe("P-08 · chamada do WhatsApp inteira", () => {
  const fix = (caption: string, cta = "Peça pelo WhatsApp", phone?: string) => fixDanglingWhatsapp(scrubPlaceholderPhones(caption), cta, phone);

  it("casos reais: dois-pontos no meio da frase e linha que sobra depois da chamada", () => {
    expect(fix("Chuva em Curitiba? Pede o seu agora mesmo: +55 41 99999-0000")).toBe("Chuva em Curitiba? Pede o seu agora mesmo pelo nosso WhatsApp do perfil");
    expect(fix("Chama no Whats e garante o seu!\n\nnosso WhatsApp do perfil")).toBe("Chama no Whats e garante o seu!");
    expect(fix("Chama no Whats!\n\n📲 nosso WhatsApp do perfil.")).toBe("Chama no Whats!");
  });

  it("'pede' de estilo não é chamada: a linha que sobrou vira a chamada (caso real)", () => {
    expect(fix("Sábado pede aquele mimo… nada de cozinhar hoje.\n\nnosso WhatsApp do perfil")).toBe(
      "Sábado pede aquele mimo… nada de cozinhar hoje.\n\nPeça pelo nosso WhatsApp do perfil",
    );
    expect(fix("Feito na chama, do jeito certo.\n\nnosso WhatsApp do perfil", "Chama no WhatsApp")).toBe(
      "Feito na chama, do jeito certo.\n\nChama no nosso WhatsApp do perfil",
    );
  });

  it("linha solta sem chamada antes vira frase inteira, com o enfeite no fim", () => {
    expect(fix("Seu pequeno luxo de hoje.\n\nnosso WhatsApp do perfil 📲")).toBe("Seu pequeno luxo de hoje.\n\nPeça pelo nosso WhatsApp do perfil 📲");
    expect(fix("Chama no WhatsApp: (41) 99999-0000")).toBe("Chama no nosso WhatsApp do perfil");
  });

  it("canal repetido na mesma frase vira uma chamada só", () => {
    expect(fix("Chama no WhatsApp e garante o seu pelo nosso WhatsApp do perfil",
      "Manda um salve no nosso WhatsApp agora mesmo pelo nosso WhatsApp do perfil", "Chama no WhatsApp")).toBe(
      "Chama no nosso WhatsApp do perfil e garante o seu",
    );
    expect(fix("Peça pelo WhatsApp agora pelo nosso WhatsApp do perfil")).toBe("Peça pelo nosso WhatsApp do perfil agora");
  });

  it("deduplica WhatsApp na mesma frase sem perder o pedido", () => {
    expect(fix("Chama no WhatsApp pra reservar sua mesa pelo nosso WhatsApp do perfil.", "Chama no WhatsApp")).toBe(
      "Chama no nosso WhatsApp do perfil pra reservar sua mesa.",
    );
    expect(fix("Bateu a fome? Chama a gente no WhatsApp e garante o teu agora pelo nosso WhatsApp do perfil", "Chama no WhatsApp")).toBe(
      "Bateu a fome? Chama a gente no nosso WhatsApp do perfil e garante o teu agora",
    );
  });

  it("deduplica quando a primeira menção já usa o WhatsApp do perfil", () => {
    expect(fix("Manda um salve no nosso WhatsApp agora mesmo pelo nosso WhatsApp do perfil", "Chama no WhatsApp")).toBe(
      "Manda um salve no nosso WhatsApp do perfil agora mesmo",
    );
  });

  it("remove chamada final redundante depois de um pedido direto pelo WhatsApp", () => {
    expect(fix("Faz teu pedido pelo WhatsApp e garante o teu burger.\n\nChama a galera e manda mensagem pelo nosso WhatsApp do perfil")).toBe(
      "Faz teu pedido pelo WhatsApp e garante o teu burger.",
    );
  });

  it("remove uma segunda chamada de WhatsApp quando a primeira já fecha o pedido", () => {
    expect(fix("Bateu a fome? Chama a gente direto no WhatsApp e garante o seu sem complicação.\n\nPeça aqui pelo nosso WhatsApp do perfil")).toBe(
      "Bateu a fome? Chama a gente direto no WhatsApp e garante o seu sem complicação.",
    );
    expect(fix("Chama a galera e faz teu pedido direto pelo nosso WhatsApp. Manda pra quem vai dividir! Chama no nosso WhatsApp do perfil", "Chama no WhatsApp")).toBe(
      "Chama a galera e faz teu pedido direto pelo nosso WhatsApp. Manda pra quem vai dividir!",
    );
  });

  it("não remove a chamada principal quando a primeira menção não era chamada de ação", () => {
    expect(fix("Nosso WhatsApp vive cheio de pedido.\n\nPeça aqui pelo nosso WhatsApp do perfil")).toBe(
      "Nosso WhatsApp vive cheio de pedido.\n\nPeça aqui pelo nosso WhatsApp do perfil",
    );
  });

  it("sanitização de WhatsApp é idempotente", () => {
    for (const caption of [
      "Chama no WhatsApp pra reservar sua mesa pelo nosso WhatsApp do perfil.",
      "Bateu a fome? Chama a gente direto no WhatsApp e garante o seu sem complicação.\n\nPeça aqui pelo nosso WhatsApp do perfil",
      "Chama no WhatsApp e garante o seu pelo nosso WhatsApp do perfil",
    ]) {
      const once = fix(caption, "Chama no WhatsApp");
      expect(fix(once, "Chama no WhatsApp"), caption).toBe(once);
    }
  });

  it("com número de verdade, a chamada leva o número", () => {
    expect(fix("Seu pequeno luxo de hoje.\n\n+55 41 99999-0000", "Peça pelo WhatsApp", "+55 41 98765-4321")).toBe(
      "Seu pequeno luxo de hoje.\n\nPeça pelo WhatsApp +55 41 98765-4321",
    );
    expect(fix("Chama no WhatsApp e garante o seu pelo nosso WhatsApp do perfil", "Chama no WhatsApp", "+55 41 98765-4321")).toBe(
      "Chama no WhatsApp +55 41 98765-4321 e garante o seu",
    );
  });
});

describe("P-19/N2 · pauta vencida sai de ativa", () => {
  const festival = {
    kind: "evento",
    deadline: at("2026-12-03T23:00:00"), // prazo esticado pelo Radar antigo
    momentum: "subindo" as const,
    evidence: [{ url: "https://bandab.com.br/x", detail: "Festival Burger na Praça reúne food trucks no dia 26/11", date: "2026-11-20" }],
  };

  it("evento com data passada é 'passou' pela data, mesmo sem verbo no passado e com prazo no futuro", () => {
    expect(eventPassed(festival, MON)).toBe(true);
    expect(pautaClass(festival, MON)).toBe("passou");
    expect(trendExpired(festival, MON)).toBe(true);
  });

  it("evento por vir ou em andamento continua", () => {
    const next = { ...festival, evidence: [{ ...festival.evidence[0], detail: "Festival Burger na Praça no dia 05/12" }] };
    expect(pautaClass(next, MON)).toBe("em_alta");
    const running = { ...festival, evidence: [{ ...festival.evidence[0], detail: "Festival começou dia 26/11 e segue até 13 de dezembro" }] };
    expect(eventPassed(running, MON)).toBe(false);
  });

  it("prazo vencido (fim de mês até 12h) sai de ativa", () => {
    const fimDeMes = { kind: "data", deadline: at("2026-11-30T12:00:00"), evidence: [{ detail: "Dia do pagamento" }] };
    expect(trendExpired(fimDeMes, MON)).toBe(true);
    expect(trendExpired({ ...fimDeMes, deadline: at("2026-12-01T12:00:00") }, MON)).toBe(false);
  });
});
