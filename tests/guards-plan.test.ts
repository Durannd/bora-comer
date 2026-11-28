// Trava anti-promessa / anti-acusação / anti-número-inventado (item 1): Davi, Maya e copiloto.
import { describe, expect, it } from "vitest";
import { annotatePromises } from "../convex/lib/copilot";
import {
  accusatoryTerms,
  allowedNumbers,
  guardInsight,
  guardInsights,
  guardPlanItem,
  isCompetitorSentence,
  isOfferDecision,
  planPromises,
  publicReplyProblem,
  softenTone,
  unsupportedNumbers,
} from "../convex/lib/guards";
import { classifyHeuristic } from "../convex/lib/heuristics";
import { profileTextOf } from "../convex/lib/instagram";
import { computeStats } from "../convex/lib/stats";
import { deterministicInsights } from "../convex/davi";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { GuardableInsight } from "../convex/lib/guards";

const DEMO_PROFILE = profileTextOf(
  {
    goal: "Aumentar pedidos diretos pelo WhatsApp (sem comissão) e subir a nota do iFood para 4,5",
    ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/", instagram: "@boracomer.cwb" },
  },
  [{ kind: "oferta", text: "Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp" }],
);
const COMPETITORS = ["Smash do Largo", "Brasa Burger Co.", "Chapa Quente Curitiba", "Smash Mercês"];

describe("tom acusatório", () => {
  const cases: Array<[string, RegExp]> = [
    ["O atendimento inexistente no chat irrita.", /clientes sentiram falta de atenção no atendimento/],
    ["A batata está péssima no delivery.", /abaixo do esperado pelos clientes/],
    ["Isso mostra descaso com o cliente.", /clientes se sentiram pouco ouvidos/],
    ["A equipe é incompetente no fim de semana.", /precisa de ajuste no processo/],
    ["O delivery sempre atrasa na sexta.", /várias avaliações citam atraso/],
    ["É culpa da cozinha que a batata chega mole.", /ponto a ajustar na cozinha/],
    // Qualquer comércio: vendedor, produção, loja.
    ["Foi culpa da vendedora que a peça veio errada.", /ponto a ajustar no atendimento/],
    ["É culpa da produção que o pedido atrasou.", /ponto a ajustar na operação/],
    ["A culpa da loja é não responder.", /ponto a ajustar na loja/],
    ["Uma demora inaceitável no sábado.", /^Uma demora no sábado\.$/],
  ];
  it.each(cases)("abranda: %s", (input, expected) => {
    const out = softenTone(input);
    expect(out.changed.length).toBeGreaterThan(0);
    expect(out.text).toMatch(expected);
    expect(accusatoryTerms(out.text)).toEqual([]);
    // Idempotente.
    expect(softenTone(out.text).text).toBe(out.text);
  });

  const neutral = [
    "6 de 14 menções sobre embalagem são negativas.",
    "Clientes amam o sabor do smash duplo.",
    "Responder às avaliações ajuda quem está decidindo onde pedir.",
    "A entrega demorou em 4 de 9 avaliações de sexta.",
    "O atendimento foi elogiado em 5 avaliações.",
  ];
  it.each(neutral)("não mexe em frase neutra: %s", (text) => {
    expect(softenTone(text)).toEqual({ text, changed: [] });
  });

  it("critério 1: 'atendimento inexistente' é salvo abrandado com guard.fix = abrandado", () => {
    const out = guardInsight(
      {
        kind: "gap" as const,
        title: "Atendimento no chat",
        detail: "O atendimento inexistente no chat do iFood gera notas 1.",
        metric: "6 de 14",
      },
      { profileText: DEMO_PROFILE, competitorNames: COMPETITORS, allowed: new Set(["6 de 14"]), deterministic: [] },
    );
    expect(out?.item.detail).toContain("clientes sentiram falta de atenção no atendimento");
    expect(out?.guard?.fix).toBe("abrandado");
  });
});

describe("concorrente e decisão", () => {
  it("frase de concorrente é isenta; pronome não", () => {
    expect(isCompetitorSentence("A Smash Mercês faz promoção às terças.", COMPETITORS)).toBe(true);
    expect(isCompetitorSentence("O Smash do Largo responde 90% das avaliações.", COMPETITORS)).toBe(true);
    expect(isCompetitorSentence("A Brasa Burger usa cupom no WhatsApp.", COMPETITORS)).toBe(true);
    expect(isCompetitorSentence("Os concorrentes entregam mais rápido.", COMPETITORS)).toBe(true);
    expect(isCompetitorSentence("Poste para eles: cupom 10%.", COMPETITORS)).toBe(false);
    expect(isCompetitorSentence("Lá eles fazem promoção.", COMPETITORS)).toBe(false);
  });

  it("decisão de oferta", () => {
    expect(isOfferDecision("Decidir se vale oferecer desconto às terças")).toBe(true);
    expect(isOfferDecision("Avaliar um combo para quem volta")).toBe(true);
    expect(isOfferDecision("Post com cupom de 10% no lanche")).toBe(false);
    expect(isOfferDecision("Trocar a embalagem da batata")).toBe(false);
  });

  it("critério 2: insight do Davi sobre concorrente passa sem flag; ação de conteúdo para 'eles' é flag", () => {
    const out = guardInsight(
      { kind: "oportunidade" as const, title: "Terça movimentada no bairro", detail: "A Smash Mercês faz promoção às terças." },
      { profileText: "", competitorNames: COMPETITORS, allowed: new Set(), deterministic: [] },
    );
    expect(out?.guard).toBeUndefined();
    expect(planPromises({ kind: "conteudo", title: "Poste para eles: cupom 10%", detail: "" }, DEMO_PROFILE)).toContain("cupom");
  });
});

describe("números sem lastro", () => {
  const signals = [
    { source: "ifood", rating: 2, sentiment: "negativo" as const, themes: ["embalagem"], date: 1 },
    { source: "ifood", rating: 2, sentiment: "negativo" as const, themes: ["embalagem"], date: 2 },
    { source: "ifood", rating: 5, sentiment: "positivo" as const, themes: ["embalagem"], date: 3 },
  ];
  const stats = computeStats(signals, 10);
  const allowed = allowedNumbers(stats);

  it("aceita os números que o código calculou", () => {
    expect(unsupportedNumbers("2 de 3 menções (67%) são reclamações", allowed)).toEqual([]);
  });

  it("aponta o número inventado", () => {
    expect(unsupportedNumbers("As reclamações reduziram 66%.", allowed)).toEqual(["66%"]);
    expect(unsupportedNumbers("9 de 10 clientes voltam", allowed)).toEqual(["9 de 10"]);
  });

  it("critério 5: metric inventado é trocado pelo determinístico do tema (ou removido)", () => {
    const det = [
      {
        kind: "gap" as const,
        title: "Reclamações recorrentes de embalagem",
        detail: "2 de 3 menções sobre embalagem são negativas.",
        metric: "67% das menções são reclamações",
      },
    ];
    const ctx = {
      profileText: "",
      competitorNames: [],
      allowed: allowedNumbers(
        stats,
        det.map((d) => d.metric),
      ),
      deterministic: det,
    };
    const swapped = guardInsight(
      { kind: "gap" as const, title: "Embalagem ainda falha", detail: "Batata chega mole.", metric: "reduziu 66%" },
      ctx,
    );
    expect(swapped?.item.metric).toBe("67% das menções são reclamações");
    expect(swapped?.guard?.fix).toBe("trocado");
    const dropped = guardInsight(
      { kind: "gap" as const, title: "Ambiente barulhento", detail: "Clientes citam barulho.", metric: "reduziu 66%" },
      ctx,
    );
    expect(dropped?.item.metric).toBeUndefined();
    expect(dropped?.guard?.fix).toBe("removido");
  });
});

describe("guardInsights (lista)", () => {
  const det: GuardableInsight[] = [
    {
      kind: "gap" as const,
      title: "Reclamações recorrentes de entrega",
      detail: "4 de 6 menções sobre entrega são negativas.",
      metric: "67% das menções são reclamações",
    },
    { kind: "forca" as const, title: "Clientes amam o sabor", detail: "5 menções positivas." },
    { kind: "oportunidade" as const, title: "Responder às avaliações", detail: "Só 0% das avaliações têm resposta." },
  ];
  const ctx = {
    profileText: DEMO_PROFILE,
    competitorNames: COMPETITORS,
    allowed: allowedNumbers(
      { total: 6, averageRating: 3, score: 50, responseRate: 0, themes: [] },
      det.flatMap((d) => [d.detail, d.metric]),
    ),
    deterministic: det,
  };

  it("mantém o tamanho e troca por item", () => {
    const llm: GuardableInsight[] = [
      { kind: "gap" as const, title: "Entrega demorada", detail: "Mande um cupom de desconto para quem reclamou." },
      { kind: "forca" as const, title: "Sabor elogiado", detail: "Clientes elogiam o smash." },
      { kind: "ameaca" as const, title: "Smash do Largo entrega mais rápido", detail: "Usa bag térmica e chega rapidinho." },
    ];
    const out = guardInsights(llm, ctx);
    expect(out.items).toHaveLength(3);
    expect(out.items[0].detail).toBe(det[0].detail);
    expect(out.items[0].guard?.fix).toBe("trocado");
    expect(out.items[2].guard).toBeUndefined(); // concorrente no título
  });

  it("completa com determinísticos quando um item cai", () => {
    const llm: GuardableInsight[] = [
      { kind: "ameaca" as const, title: "Ameaça sem equivalente", detail: "Ganhe um brinde na próxima compra." },
      { kind: "forca" as const, title: "Sabor elogiado", detail: "Clientes elogiam o smash." },
    ];
    const out = guardInsights(llm, ctx);
    expect(out.items.length).toBeGreaterThanOrEqual(3);
    expect(out.items.some((i) => /brinde/.test(i.detail))).toBe(false);
  });
});

describe("guardPlanItem", () => {
  const base = { priority: 3, dueLabel: "esta semana", estMinutes: 20, why: "Tendência em alta", delegateTo: "nina" as const };

  it("critério 3: decisão operacional de desconto passa sem flag", () => {
    const out = guardPlanItem(
      { ...base, kind: "operacional", title: "Decidir se vale oferecer desconto às terças", detail: "", steps: [] },
      { profileText: DEMO_PROFILE },
    );
    expect(out.guard).toBeUndefined();
    expect(out.extra).toBeUndefined();
  });

  it("critério 4: conteúdo com cupom vira conteúdo limpo + decisão operacional, ambos com guard", () => {
    const out = guardPlanItem(
      {
        ...base,
        kind: "conteudo",
        title: "Post com cupom de 10% no lanche",
        detail: "Grave o smash na chapa. Ofereça cupom de 10% para quem pedir pelo WhatsApp.",
        steps: [
          { text: "Grave 3 cortes da chapa", done: false },
          { text: "Coloque o cupom na legenda", done: false },
        ],
        expectedImpact: "Mais pedidos com o cupom",
      },
      { profileText: DEMO_PROFILE, trendLabel: "Sexta chuvosa" },
    );
    expect(out.item.title).toBe("Post: Sexta chuvosa");
    expect(out.item.detail).toBe("Grave o smash na chapa.");
    expect(JSON.stringify({ ...out.item, guard: null })).not.toMatch(/cupom/i);
    expect(out.item.steps!.length).toBeGreaterThanOrEqual(2);
    expect(out.guard?.fix).toBe("convertido");
    expect(out.extra?.kind).toBe("operacional");
    expect(out.extra?.title).toMatch(/^Decidir se vale oferecer cupom/);
    expect(out.extra?.delegateTo).toBeNull();
    expect(out.extra?.guard.flags).toContain("cupom");
  });

  it("título esvaziado sem tendência cai no fallback", () => {
    const out = guardPlanItem(
      { ...base, kind: "conteudo", title: "Brinde para quem marcar", detail: "Mostre o milkshake." },
      { profileText: DEMO_PROFILE },
    );
    expect(out.item.title).toBe("Post com a sua mídia real");
  });

  it("oferta cadastrada passa (combo da terça está no perfil)", () => {
    const out = guardPlanItem(
      { ...base, kind: "conteudo", title: "Post da Terça do smash", detail: "Divulgue a terça do smash por R$ 39, só pelo WhatsApp." },
      { profileText: DEMO_PROFILE },
    );
    expect(out.guard).toBeUndefined();
  });

  it("tom acusatório em ação operacional é abrandado", () => {
    const out = guardPlanItem(
      { ...base, kind: "operacional", title: "Corrigir o atendimento péssimo", detail: "É culpa da equipe." },
      { profileText: "" },
    );
    expect(out.item.title).toBe("Corrigir o atendimento abaixo do esperado pelos clientes");
    expect(out.guard?.fix).toBe("abrandado");
  });
});

describe("copiloto", () => {
  it("critério 6: resposta com brinde é bloqueada", () => {
    expect(publicReplyProblem("Obrigado! Na próxima, ganhe um brinde.", DEMO_PROFILE)).toMatch(/brinde/);
    expect(publicReplyProblem("Sentimos muito pela demora. Já passamos para a equipe.", DEMO_PROFILE)).toBeNull();
  });

  it("critério 7: o chat que cita desconto sem oferta ganha a nota, uma vez só", () => {
    const once = annotatePromises("Você pode dar 10% de desconto para quem pedir pelo WhatsApp.", DEMO_PROFILE);
    expect(once).toMatch(/Obs\.: não achei desconto/);
    expect(annotatePromises(once, DEMO_PROFILE)).toBe(once);
  });

  it("não anota quando só fala das ofertas cadastradas ou de métricas", () => {
    const text = "Sua oferta cadastrada é a Terça do smash. 43% das menções de entrega são reclamações.";
    expect(annotatePromises(text, DEMO_PROFILE)).toBe(text);
  });
});

// ---------- Critério 8: o texto determinístico da demo não dispara a trava ----------

// Mesmo conteúdo do seed (convex/seed.ts): avaliações próprias e concorrentes da demo.
const OWN = [
  [5, 2, "O smash duplo é absurdo de bom, crocante na borda e suculento. Atendimento simpático no balcão."],
  [2, 1, "Hambúrguer chegou frio e a batata murcha. Demorou 70 minutos, uma pena porque o sabor é bom."],
  [3, 3, "Sabor ótimo mas a embalagem vazou o molho todo na sacola."],
  [4, 4, "Lugar aconchegante, música boa. Achei o preço do combo um pouco caro para a porção de fritas."],
  [1, 5, "Pedido errado, veio sem bacon e sem o refrigerante. Ninguém respondeu no chat."],
  [5, 6, "Melhor burger do Mercês! O pão brioche é feito lá mesmo. Recomendo o de costela."],
  [2, 7, "Entrega muito demorada de novo. Chegou fria. Sexta à noite é impossível pedir."],
  [4, 9, "Comida muito saborosa. Só a espera que foi longa, uns 40 minutos para sentar."],
  [5, 10, "Perfeito, chegou quentinho e bem embalado. Batata rústica deliciosa."],
  [1, 12, "Cobraram taxa de entrega duas vezes no meu cartão e até agora não estornaram."],
  [3, 13, "Burger bom mas faltam opções vegetarianas no cardápio. Só tem um e acabou."],
  [2, 14, "Batata chegou mole e fria, o hambúrguer estava bom. Embalagem precisa melhorar."],
  [5, 16, "Atendimento excelente, a equipe é muito educada. Voltarei com certeza."],
  [4, 18, "Gostoso e bem servido, mas demorou um pouco mais que o previsto."],
  [2, 20, "Achei caro pelo tamanho. R$ 42 num burger que é menor que o da concorrência."],
  [5, 22, "Sabor incrível, o molho da casa é viciante."],
  [1, 27, "Atrasou 1h20 e chegou frio. Nunca mais peço por delivery."],
] as const;
const DEMO_COMPETITORS = [
  {
    name: "Smash do Largo",
    rating: 4.6,
    strengths: ["Entrega própria com bag térmica", "Combo vegetariano fixo", "Responde 90% das avaliações"],
    notes: "Posta Reels às 18h de quinta a domingo; usa o som original da chapa.",
    topFormats: ["Reels de bastidor da chapa"],
  },
  {
    name: "Brasa Burger Co.",
    rating: 4.4,
    strengths: ["Programa de fidelidade no WhatsApp", "Cardápio sazonal mensal"],
    notes: "Usa muito WhatsApp para pedidos diretos (sem comissão) com cupom de 10% na primeira compra.",
    topFormats: [],
  },
];

describe("critério 8: zero flags no determinístico da demo", () => {
  const now = Date.now();
  const own = OWN.map(([rating, daysAgo, text], i) => {
    const c = classifyHeuristic(text, rating);
    return {
      _id: `s${i}` as Id<"signals">,
      source: "ifood",
      rating,
      text,
      date: now - daysAgo * 86400000,
      analyzed: true,
      sentiment: c.sentiment,
      themes: c.themes,
    };
  }) as unknown as Doc<"signals">[];
  const stats = computeStats(own, now);
  const competitors = DEMO_COMPETITORS as unknown as Doc<"competitors">[];
  const det = deterministicInsights(stats, own, competitors);
  const ctx = {
    profileText: DEMO_PROFILE,
    competitorNames: DEMO_COMPETITORS.map((c) => c.name),
    allowed: allowedNumbers(stats, [
      ...det.flatMap((d) => [d.title, d.detail, d.metric]),
      ...DEMO_COMPETITORS.flatMap((c) => [...c.strengths, c.notes, ...c.topFormats]),
    ]),
    deterministic: det,
  };

  it("insights determinísticos passam intactos", () => {
    expect(det.length).toBeGreaterThanOrEqual(3);
    for (const d of det) expect(guardInsight(d, ctx)?.guard, d.title).toBeUndefined();
    expect(guardInsights(det, ctx).adjusted).toBe(0);
  });

  it("fallback da Maya passa intacto", () => {
    const fallback = [
      ...det
        .filter((i) => i.kind === "gap" || i.kind === "ameaca")
        .map((i) => ({
          kind: "operacional" as const,
          title: `Atacar: ${i.title}`,
          detail: i.detail,
          why: `${i.evidence.length} avaliações apontam o problema`,
        })),
      {
        kind: "reputacao" as const,
        title: "Aprovar respostas às avaliações negativas",
        detail: "A Lia deixou rascunhos na aba Escuta — revise e aprove (princípio: Responder avaliações).",
        why: "Avaliação negativa sem resposta pesa para quem está decidindo onde pedir",
        expectedImpact: "Cliente insatisfeito vê que você ouviu — e quem lê as avaliações também",
      },
      {
        kind: "conteudo" as const,
        title: "Post: Sexta chuvosa",
        detail: "Delivery quentinho para a noite de chuva.",
        why: "Tendência com força 80/100, vale até 05/12/2026",
        expectedImpact: "Post no assunto do momento, com a sua mídia real",
      },
    ];
    for (const item of fallback) expect(guardPlanItem(item, { profileText: DEMO_PROFILE }).guard, item.title).toBeUndefined();
  });
});

describe("falsos positivos com texto realista do Gemini", () => {
  const base = { priority: 3, dueLabel: "esta semana", why: "Nota do iFood em 3,9" };

  it("'responder mais rápido' não é promessa de prazo", () => {
    const out = guardPlanItem(
      {
        ...base,
        kind: "reputacao",
        title: "Responder mais rápido às avaliações negativas",
        detail: "Aprove os rascunhos da Lia no mesmo dia.",
      },
      { profileText: DEMO_PROFILE },
    );
    expect(out.guard).toBeUndefined();
    expect(out.extra).toBeUndefined();
  });

  it("'ganhar nota no iFood' não é 'ganhe'", () => {
    const out = guardPlanItem(
      {
        ...base,
        kind: "reputacao",
        title: "Pedir avaliação a clientes satisfeitos para ganhar nota no iFood",
        detail: "Peça a 3 clientes por dia.",
      },
      { profileText: DEMO_PROFILE },
    );
    expect(out.guard).toBeUndefined();
  });

  it("a oferta já cadastrada (Terça do smash) passa", () => {
    const out = guardPlanItem(
      { ...base, kind: "conteudo", title: "Post da promoção Terça do smash", detail: "Combo por R$ 39 só no WhatsApp." },
      { profileText: DEMO_PROFILE },
    );
    expect(out.guard).toBeUndefined();
  });

  it("mas desconto numa frase sobre a oferta cadastrada continua flag", () => {
    expect(planPromises({ kind: "conteudo", title: "Terça do smash com 20% de desconto", detail: "" }, DEMO_PROFILE)).toContain("desconto");
  });

  it("ainda pega o que é promessa de verdade", () => {
    expect(planPromises({ kind: "conteudo", title: "Entrega em até 30 min", detail: "" }, DEMO_PROFILE)).toContain("prazo de entrega");
    expect(planPromises({ kind: "conteudo", title: "Ganhe um brinde", detail: "" }, DEMO_PROFILE)).toEqual(
      expect.arrayContaining(["ganhe", "brinde"]),
    );
    expect(planPromises({ kind: "conteudo", title: "Post: seu pedido chega mais rápido no Mercês", detail: "" }, DEMO_PROFILE)).toContain(
      "prazo de entrega",
    );
  });

  it("promessa só de prazo sai do texto sem criar 'Decidir se vale oferecer'", () => {
    const out = guardPlanItem(
      { ...base, kind: "conteudo", title: "Post do smash", detail: "Mostre a chapa. Diga que chega em até 30 min." },
      { profileText: DEMO_PROFILE },
    );
    expect(out.item.detail).toBe("Mostre a chapa.");
    expect(out.guard?.fix).toBe("removido");
    expect(out.extra).toBeUndefined();
  });

  it("idempotente: passar a trava de novo no item já tratado não acha nada novo", () => {
    const first = guardPlanItem(
      { ...base, kind: "conteudo", title: "Brinde para quem marcar", detail: "Cupom para quem marcar." },
      { profileText: DEMO_PROFILE },
    );
    const { guard: _g, ...clean } = first.item;
    void _g;
    expect(guardPlanItem(clean, { profileText: DEMO_PROFILE }).guard).toBeUndefined();
  });

  it("copiloto: frase sobre concorrente não ganha a nota", () => {
    const text = "A Brasa Burger dá cupom de 10% na primeira compra pelo WhatsApp.";
    expect(annotatePromises(text, DEMO_PROFILE, COMPETITORS)).toBe(text);
    expect(annotatePromises("Que tal dar um cupom de 10%?", DEMO_PROFILE, COMPETITORS)).toMatch(/Obs\.: não achei cupom/);
  });

  it("número decimal não vira 'X de Y'", () => {
    expect(unsupportedNumbers("Smash do Largo tem nota 4.6 de 5", new Set())).toEqual([]);
    expect(unsupportedNumbers("4,6 de 5 estrelas", new Set())).toEqual([]);
  });
});
