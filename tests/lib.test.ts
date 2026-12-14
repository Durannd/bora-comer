import { describe, expect, it } from "vitest";
import { upcomingDates } from "../convex/lib/calendar";
import { classifyHeuristic } from "../convex/lib/heuristics";
import { reportHtml } from "../convex/lib/reportHtml";
import { bestSlot } from "../convex/lib/schedule";
import { parseTrendsRss, weatherTriggers } from "../convex/lib/sources";
import { computeStats } from "../convex/lib/stats";
import { cutWords, isAllowedSource, parseJsonResponse, pseudonymize, repairTruncatedAtLimit, scrubPersonalData } from "../convex/lib/text";
import { mediaFitScore, shelfLifeScore, trendScore, velocityFromTraffic } from "../convex/lib/trendScore";
import { arrayBufferToBase64 } from "../convex/lib/base64";

const HOUR = 3600000;
const NOW = Date.parse("2026-11-25T15:00:00-03:00");

describe("LGPD", () => {
  it("pseudonimiza de forma estável e não reversível", () => {
    expect(pseudonymize("Maria Silva")).toBe(pseudonymize("  maria silva "));
    expect(pseudonymize("Maria Silva")).not.toContain("Maria");
    expect(pseudonymize("Maria Silva")).not.toBe(pseudonymize("João Souza"));
  });
  it("remove e-mail, telefone e @perfil do texto", () => {
    const out = scrubPersonalData("me chama em ana@x.com ou (41) 99876-5432, falei com @ana.lima");
    expect(out).not.toMatch(/ana@x\.com|99876|ana\.lima/);
  });
  it("corta texto de interface em fim de palavra e com reticências", () => {
    const out = cutWords('Série 2/4 · Educação: responder "Quais são as melhores opções de hamburgueria artesanal no Mercês?"', 90);
    expect(out.length).toBeLessThanOrEqual(90);
    expect(out).toMatch(/…$/u);
    expect(out).toMatch(/artesanal…$/u);
    expect(out).not.toContain("artesanal n");
  });
  it("repara textos antigos que já estavam cortados no limite", () => {
    const broken = 'Série 2/4 · Educação: responder "Quais são as melhores opções de hamburgueria artesanal no';
    expect(repairTruncatedAtLimit(broken, 90)).toBe('Série 2/4 · Educação: responder "Quais são as melhores opções de hamburgueria artesanal…');
    expect(repairTruncatedAtLimit("Texto curto", 90)).toBe("Texto curto");
    expect(repairTruncatedAtLimit("Frase completa.", 90)).toBe("Frase completa.");
  });
});

describe("fontes", () => {
  it("aceita só https fora do Google", () => {
    expect(isAllowedSource("https://site.com.br/cardapio")).toBe(true);
    expect(isAllowedSource("http://site.com.br")).toBe(false);
    expect(isAllowedSource("https://www.google.com/maps/place/x")).toBe(false);
    expect(isAllowedSource(42)).toBe(false);
  });
  it("lê JSON com cerca de código", () => {
    expect(parseJsonResponse<{ a: number }>('```json\n{"a":1}\n```').a).toBe(1);
  });
  it("faz parse do RSS do Google Trends", () => {
    const xml = `<rss><channel><item><title>dia do hambúrguer</title><ht:approx_traffic>20K+</ht:approx_traffic><pubDate>x</pubDate>
      <ht:news_item><ht:news_item_title>Notícia &amp; mais</ht:news_item_title><ht:news_item_url>https://n.com/a</ht:news_item_url><ht:news_item_source>N</ht:news_item_source></ht:news_item></item></channel></rss>`;
    const [item] = parseTrendsRss(xml);
    expect(item.term).toBe("dia do hambúrguer");
    expect(item.traffic).toBe("20K+");
    expect(item.news[0].title).toBe("Notícia & mais");
  });
  it("detecta gatilhos de clima", () => {
    const t = weatherTriggers([
      { date: "2026-11-26", tMax: 18, tMin: 9, rainMm: 0, code: 0 },
      { date: "2026-11-27", tMax: 22, tMin: 15, rainMm: 12, code: 61 },
    ]);
    expect(t.map((x) => x.label)).toEqual(["Frente fria", "Dia de chuva"]);
  });
});

describe("score de tendência", () => {
  it("zera quando a segurança de marca é baixa", () => {
    expect(trendScore({ velocity: 1, relevance: 1, mediaFit: 1, shelfLife: 1, safety: 0.5 })).toBe(0);
  });
  it("aplica os pesos 0,3/0,3/0,25/0,15", () => {
    expect(trendScore({ velocity: 1, relevance: 0, mediaFit: 0, shelfLife: 0, safety: 1 })).toBe(0.3);
    expect(trendScore({ velocity: 0, relevance: 0, mediaFit: 1, shelfLife: 0, safety: 1 })).toBe(0.25);
  });
  it("vida útil: passado = 0, folga = 1, em cima da hora penaliza", () => {
    expect(shelfLifeScore(NOW - HOUR, NOW)).toBe(0);
    expect(shelfLifeScore(NOW + 200 * HOUR, NOW)).toBe(1);
    expect(shelfLifeScore(NOW + 3 * HOUR, NOW)).toBe(0.2);
  });
  it("velocidade em escala log a partir do tráfego", () => {
    expect(velocityFromTraffic("1M+")).toBe(1);
    expect(velocityFromTraffic("10K+")).toBeCloseTo(0.6);
    expect(velocityFromTraffic(undefined)).toBe(0.3);
  });
  it("encaixe com a mídia do dono", () => {
    expect(
      mediaFitScore(
        ["chapa", "smash", "salao cheio"],
        [
          ["chapa", "fogo"],
          ["smash", "close"],
        ],
      ),
    ).toBeCloseTo(0.67, 1);
    expect(mediaFitScore(["chapa"], [])).toBe(0);
  });
});

describe("métricas de reputação", () => {
  const signals = [
    { source: "ifood", rating: 1, sentiment: "negativo" as const, themes: ["entrega"], date: NOW - 2 * 86400000 },
    { source: "ifood", rating: 2, sentiment: "negativo" as const, themes: ["entrega"], date: NOW - 3 * 86400000 },
    { source: "google", rating: 5, sentiment: "positivo" as const, themes: ["sabor"], date: NOW - 40 * 86400000, replyStatus: "aprovada" },
    { source: "google", rating: 5, sentiment: "positivo" as const, themes: ["sabor"], date: NOW - 4 * 86400000, competitorId: "c1" },
  ];
  it("ignora concorrentes e calcula média, temas e taxa de resposta", () => {
    const s = computeStats(signals, NOW);
    expect(s.total).toBe(3);
    expect(s.averageRating).toBeCloseTo(2.67, 2);
    expect(s.themes[0]).toMatchObject({ theme: "entrega", negative: 2 });
    expect(s.responseRate).toBeCloseTo(0.33, 2);
    expect(s.trend30d).toBeCloseTo(-3.5);
  });
});

describe("heurística de fallback", () => {
  it("classifica reclamação de entrega fria como negativa", () => {
    const r = classifyHeuristic("Chegou frio e demorou 1 hora", 1);
    expect(r.sentiment).toBe("negativo");
    expect(r.themes).toContain("entrega");
  });
  it("elogio com nota 5 é positivo", () => {
    expect(classifyHeuristic("Delicioso, recomendo!", 5).sentiment).toBe("positivo");
  });
});

describe("agenda", () => {
  it("escolhe quinta/sexta/sábado/domingo no horário nobre e respeita o prazo", () => {
    const slot = bestSlot(NOW); // quarta 15h
    const d = new Date(slot - 3 * HOUR);
    expect([0, 4, 5, 6]).toContain(d.getUTCDay());
    const deadline = NOW + 5 * HOUR;
    expect(bestSlot(NOW, deadline)).toBeLessThanOrEqual(deadline);
    expect(bestSlot(NOW, deadline)).toBeGreaterThan(NOW);
  });
  it("fora de comida, posta de segunda a sábado (não espera a quinta)", () => {
    const slot = bestSlot(NOW, undefined, [], [], false); // quarta 15h → quarta 18h
    const d = new Date(slot - 3 * HOUR);
    expect(d.getUTCDay()).toBe(3);
    expect(d.getUTCHours()).toBe(18);
  });
  it("calendário filtra por nicho e janela", () => {
    const labels = upcomingDates("hamburgueria artesanal", NOW).map((d) => d.label);
    expect(labels).toContain("Black Friday");
    expect(labels).not.toContain("Dia da Pizza");
  });
  it("calendário: datas de comércio para qualquer nicho; as de comida só para comida", () => {
    const food = upcomingDates("hamburgueria artesanal", NOW);
    const shop = upcomingDates("loja de roupas", NOW);
    expect(food.map((d) => d.label)).toContain("Confraternizações de fim de ano");
    expect(shop.map((d) => d.label)).not.toContain("Confraternizações de fim de ano");
    expect(shop.map((d) => d.label)).toEqual(expect.arrayContaining(["Black Friday", "Presentes de Natal e amigo secreto"]));
    for (const d of shop) expect(d.angle).not.toMatch(/prato|card[aá]pio|chapa|queijo/i);
    expect(food.find((d) => d.label.startsWith("Fim de mês"))!.angle).toContain("prato-assinatura");
    // Padaria com acento e café também casam o Dia do Pão.
    expect(upcomingDates("Café e padaria", NOW).map((d) => d.label)).toContain("Dia Mundial do Pão (antecipado: fornadas de fim de ano)");
    const may = Date.parse("2027-05-01T12:00:00-03:00");
    expect(upcomingDates("pet shop", may).map((d) => d.label)).toContain("Dia das Mães");
    expect(upcomingDates("pet shop", may).map((d) => d.label)).not.toContain("Dia do Hambúrguer");
  });
});

describe("relatório", () => {
  it("escapa HTML vindo de dados", () => {
    const html = reportHtml({
      businessName: "<script>x</script>",
      rating: 4.25,
      totalSignals: 1,
      insights: [],
      actions: [],
      trends: [],
      posts: [],
      appUrl: "http://x",
    });
    expect(html).not.toContain("<script>x");
    expect(html).toContain("&lt;script&gt;");
    // A9: nota com vírgula e sem o score 0 a 100.
    expect(html).toContain(">4,3<");
    expect(html).not.toMatch(/0 a 100/);
  });
});

describe("base64", () => {
  it("bate com o Buffer do Node", () => {
    for (const s of ["", "a", "ab", "abc", "olá mundo 🍔"]) {
      const bytes = new TextEncoder().encode(s);
      expect(arrayBufferToBase64(bytes.buffer)).toBe(Buffer.from(bytes).toString("base64"));
    }
  });
});

import { inventedPromises, slangCount } from "../convex/lib/guards";

describe("trava anti-promessa", () => {
  it("pega ofertas que escapavam da versão antiga", () => {
    expect(inventedPromises("Peça pelo WhatsApp e ganhe a batata 😉", "Aumentar pedidos diretos")).toContain("ganhe");
    expect(inventedPromises("smash duplo com preço de amigo", "")).toContain("preço especial");
    expect(inventedPromises("sem taxa extra de aplicativo", "")).toContain("sem taxa");
    expect(inventedPromises("chega rapidinho na sua casa", "")).toContain("prazo de entrega");
  });
  it("aceita oferta que o dono definiu no perfil", () => {
    expect(inventedPromises("10% de desconto no WhatsApp", "cupom de 10% de desconto no WhatsApp")).toEqual([]);
  });
  it("texto neutro passa", () => {
    expect(inventedPromises("Feito na hora aqui no Mercês. Peça pelo WhatsApp", "")).toEqual([]);
  });
  it("conta regionalismos", () => {
    expect(slangCount("Valeu, piá! Bah, que legal, piá")).toBe(3);
  });
});

describe("agenda sem empilhar posts", () => {
  it("não coloca dois posts no mesmo dia", () => {
    const first = bestSlot(NOW);
    const second = bestSlot(NOW, undefined, [first]);
    expect(Math.abs(second - first)).toBeGreaterThanOrEqual(20 * HOUR);
  });
});

describe("fontes bloqueadas", () => {
  it("bloqueia plataformas cujos termos proíbem coleta", () => {
    expect(isAllowedSource("https://www.ifood.com.br/delivery/x")).toBe(false);
    expect(isAllowedSource("https://www.instagram.com/x")).toBe(false);
    expect(isAllowedSource("https://pt.tripadvisor.com.br/x")).toBe(false);
    expect(isAllowedSource("https://blogcuritiba.com.br/melhores-burgers")).toBe(true);
  });
});

import { buildPrompts, domainKind, mentions, summarize, wilson } from "../convex/lib/visibility";

describe("visibilidade em IA", () => {
  const biz = {
    name: "Bora Comer",
    niche: "hamburgueria artesanal",
    neighborhood: "Mercês",
    city: "Curitiba, PR",
    menuHighlights: ["Smash duplo", "Batata rústica"],
  };
  it("gera perguntas por intenção a partir do perfil", () => {
    const p = buildPrompts(biz);
    expect(p.map((x) => x.intent)).toEqual(["descoberta", "descoberta", "prato", "prato", "atributo", "marca"]);
    expect(p[2].prompt).toContain("smash duplo");
  });
  it("perguntas de outro comércio não falam em comer nem delivery quente", () => {
    const p = buildPrompts({ ...biz, name: "Ótica Visão", niche: "ótica", menuHighlights: ["Óculos de grau", "Exame de vista"] });
    expect(p.map((x) => x.intent)).toEqual(["descoberta", "descoberta", "prato", "prato", "atributo", "marca"]);
    expect(p[2].prompt).toBe("Onde encontrar o melhor óculos de grau em Curitiba?");
    for (const x of p) expect(x.prompt).not.toMatch(/comer|delivery|quente/);
  });
  it("detecta menção ignorando acento e caixa", () => {
    expect(mentions("Recomendo o BORA COMER no Mercês", "Bora Comer")).toBe(true);
    expect(mentions("Recomendo o Brasa Burger", "Bora Comer")).toBe(false);
  });
  it("intervalo de Wilson é largo com N pequeno", () => {
    const w = wilson(1, 2);
    expect(w.low).toBeLessThan(0.2);
    expect(w.high).toBeGreaterThan(0.8);
  });
  it("calcula score, share of voice e domínios", () => {
    const s = summarize(
      [
        {
          prompt: "a",
          intent: "descoberta",
          samples: [
            {
              mentioned: false,
              position: 0,
              restaurants: [
                { name: "Smash do Largo", reason: "" },
                { name: "Brasa Burger Co.", reason: "" },
              ],
              domains: ["tripadvisor.com.br", "google.com"],
            },
            {
              mentioned: true,
              position: 2,
              restaurants: [
                { name: "Smash do Largo", reason: "" },
                { name: "Bora Comer", reason: "" },
              ],
              domains: ["tripadvisor.com.br"],
            },
          ],
        },
        {
          prompt: "b",
          intent: "marca",
          samples: [{ mentioned: true, position: 1, restaurants: [{ name: "Bora Comer", reason: "" }], domains: [] }],
        },
      ],
      "Bora Comer",
      ["Smash do Largo"],
    );
    // A pergunta de marca não entra no score nem na taxa de menção (o nome já está na pergunta).
    expect(s.mentionRate).toBeCloseTo(1 / 2);
    expect(s.brandRecognition).toBe(1);
    expect(s.shareOfVoice[0].name).toBe("Smash do Largo");
    expect(s.shareOfVoice.find((x) => x.own)?.mentions).toBe(1);
    expect(s.topDomains[0]).toEqual({ domain: "tripadvisor.com.br", count: 2 });
    expect(s.absentPrompts).toEqual([]);
    expect(s.score).toBeGreaterThan(0);
  });
  it("classifica fontes", () => {
    expect(domainKind("pt.tripadvisor.com.br")).toBe("guia/avaliações");
    expect(domainKind("gazetadopovo.com.br")).toBe("imprensa");
    expect(domainKind("ifood.com.br")).toBe("delivery");
  });
});

import { engagementRate, knowledgeBlock, learnings, simulateMetrics } from "../convex/lib/learning";

describe("loop de aprendizado", () => {
  const base = {
    format: "reel" as const,
    audioKind: "original" as const,
    origin: "tendencia" as const,
    ctaChannel: "whatsapp",
    hook: "Escuta isso",
    scheduledFor: Date.parse("2026-11-20T18:00:00-03:00"),
    takes: 4,
  };
  it("métricas simuladas são determinísticas", () => {
    expect(simulateMetrics({ id: "a", ...base })).toEqual(simulateMetrics({ id: "a", ...base }));
  });
  it("reel em horário nobre rende mais que foto fora do pico (em média)", () => {
    const avg = (f: (i: number) => number) => Array.from({ length: 30 }, (_, i) => f(i)).reduce((a, b) => a + b) / 30;
    const reel = avg((i) => engagementRate(simulateMetrics({ id: `r${i}`, ...base })));
    const foto = avg((i) =>
      engagementRate(
        simulateMetrics({
          id: `f${i}`,
          ...base,
          format: "foto",
          audioKind: "royalty_free",
          hook: "Um gancho bem comprido que ninguém lê até o final",
          scheduledFor: Date.parse("2026-11-20T09:00:00-03:00"),
        }),
      ),
    );
    expect(reel).toBeGreaterThan(foto);
  });
  it("aprendizados apontam o que funcionou", () => {
    const good = { reach: 1000, likes: 100, comments: 10, saves: 30, shares: 20, whatsappClicks: 10 };
    const bad = { reach: 1000, likes: 20, comments: 1, saves: 2, shares: 1, whatsappClicks: 1 };
    const foto = { format: "foto" as const, audioKind: "royalty_free" as const };
    const posts = [
      { id: "1", ...base, metrics: good },
      { id: "2", ...base, metrics: good },
      { id: "3", ...base, metrics: good },
      { id: "4", ...base, ...foto, metrics: bad },
      { id: "5", ...base, ...foto, metrics: bad },
    ];
    const l = learnings(posts);
    expect(l.some((x) => x.positive && x.text.startsWith("Reels"))).toBe(true);
    expect(l.some((x) => !x.positive)).toBe(true);
  });
  it("menos de 5 posts não gera conclusão", () => {
    expect(learnings([])).toEqual([]);
  });
  it("bloco da base de conhecimento separa ofertas", () => {
    const b = knowledgeBlock([
      { kind: "oferta", text: "Combo R$ 39" },
      { kind: "nao_fazer", text: "Não prometer prazo" },
    ]);
    expect(b).toContain("OFERTAS VIGENTES");
    expect(b).toContain("Combo R$ 39");
    expect(b).toContain("NÃO FAZER");
  });
});
