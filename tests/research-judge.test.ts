// R1: pesquisa "últimos 30 dias" (parser com fonte obrigatória) e juiz das tendências (pontuação pura).
import { describe, expect, it } from "vitest";
import { mentionsName, mergeFindings, parseFindings, radarQueries, MAX_RADAR_QUERIES } from "../convex/lib/research";
import {
  clusterByName,
  dedupeCandidates,
  heatScore,
  independentSources,
  momentumOf,
  ongoingUntil,
  pautaWhy,
  pickPautas,
  recencyScore,
  type JudgeCandidate,
} from "../convex/lib/trendJudge";

const NOW = Date.parse("2026-11-30T15:00:00-03:00");

const answer = {
  text: [
    "2026-11-13 | Início do CWBurguer Fest com 40 hamburguerias e lanches a R$ 39.",
    "2026-11-20 | Linha sem fonte nenhuma que o modelo inventou do nada.",
    "2026-09-01 | Festival antigo, fora da janela de 30 dias, com fonte.",
    "? | Feira gastronômica no Mercês ganha edição de Natal — com 12 barracas",
    "texto solto sem formato",
  ].join("\n"),
  sources: [
    { title: "bomgourmet.com", uri: "https://bomgourmet.com/cwburguer" },
    { title: "plural.jor.br", uri: "https://plural.jor.br/festival" },
    { title: "velho.com", uri: "https://velho.com/x" },
  ],
  supports: [
    { text: "2026-11-13 | Início do CWBurguer Fest com 40 hamburguerias e lanches a R$ 39", sources: [0, 1] },
    { text: "2026-09-01 | Festival antigo, fora da janela de 30 dias, com fonte", sources: [2] },
    { text: "Feira gastronômica no Mercês ganha edição de Natal", sources: [1] },
  ],
};

describe("parseFindings: sem fonte, não afirma", () => {
  const out = parseFindings(answer, NOW);
  it("guarda só as linhas sustentadas pelo grounding e dentro da janela", () => {
    expect(out.map((f) => f.text)).toEqual([
      "Início do CWBurguer Fest com 40 hamburguerias e lanches a R$ 39",
      "Feira gastronômica no Mercês ganha edição de Natal, com 12 barracas",
    ]);
  });
  it("anexa as fontes certas e a data (ou nenhuma, quando é ?)", () => {
    expect(out[0].sources.map((s) => s.title)).toEqual(["bomgourmet.com", "plural.jor.br"]);
    expect(out[0].date).toBe("2026-11-13");
    expect(out[1].date).toBeUndefined();
  });
  it("trecho sustentado que cobre duas linhas dá fonte às duas", () => {
    const r = parseFindings(
      {
        text: "2026-11-20 | Primeiro achado com nome e número 10.\n2026-11-21 | Segundo achado com nome e número 20.",
        sources: [{ title: "a.com", uri: "https://a.com/1" }],
        supports: [{ text: "2026-11-20 | Primeiro achado com nome e número 10.\n2026-11-21 | Segundo achado com nome e número 20", sources: [0] }],
      },
      NOW,
    );
    expect(r).toHaveLength(2);
  });
  it("NADA vira lista vazia", () => {
    expect(parseFindings({ text: "NADA", sources: [], supports: [] }, NOW)).toEqual([]);
  });
  it("lê o tipo na pesquisa de concorrente", () => {
    const r = parseFindings(
      {
        text: "2026-11-25 | promocao | Smash Point lança combo a R$ 29 na Black Friday",
        sources: [{ title: "a.com", uri: "https://a.com/1" }],
        supports: [{ text: "Smash Point lança combo a R$ 29 na Black Friday", sources: [0] }],
      },
      NOW,
      { withKind: true },
    );
    expect(r[0]).toMatchObject({ kind: "promocao", date: "2026-11-25" });
  });
});

describe("pesquisa: consultas e concorrente", () => {
  it("no máximo 4 consultas, do bairro ao Brasil", () => {
    const q = radarQueries({ name: "X", niche: "hamburgueria", city: "Curitiba, PR", neighborhood: "Mercês", menuHighlights: [] });
    expect(q.length).toBeLessThanOrEqual(MAX_RADAR_QUERIES);
    expect(q.some((x) => x.includes("Mercês"))).toBe(true);
    expect(q.every((x) => !x.includes(", PR"))).toBe(true);
  });
  it("achado de concorrente precisa citar o nome (palavra marcante)", () => {
    expect(mentionsName("A Estação Chelsea lançou o Bafo de Onça", "Estação Chelsea")).toBe(true);
    expect(mentionsName("A hamburgueria lançou um combo", "Estação Chelsea Hamburgueria")).toBe(false);
  });
  it("mergeFindings tira texto repetido entre consultas", () => {
    const f = { text: "CWBurguer Fest começa", sources: [{ title: "a", url: "https://a" }] };
    expect(mergeFindings([[f], [{ ...f, text: "cwburguer fest começa!" }]])).toHaveLength(1);
  });
});

const web = (key: string, label: string, evidence: JudgeCandidate["evidence"], extra: Partial<JudgeCandidate> = {}): JudgeCandidate => ({
  key,
  label,
  kind: "evento",
  velocity: 0.4,
  deadline: NOW + 5 * 86400000,
  evidence,
  web: true,
  ...extra,
});

describe("juiz das tendências", () => {
  it("recência linear em 30 dias; futuro = 1; sem data = 0,4", () => {
    expect(recencyScore("2026-11-30", NOW)).toBe(1);
    expect(recencyScore("2026-11-15", NOW)).toBe(0.5);
    expect(recencyScore("2026-10-01", NOW)).toBe(0);
    expect(recencyScore("2026-12-10", NOW)).toBe(1);
    expect(recencyScore(undefined, NOW)).toBe(0.4);
  });

  it("deduplica o mesmo assunto de fontes diferentes e soma as fontes", () => {
    const merged = dedupeCandidates([
      web("a", "CWBurguer Fest em Curitiba com 40 hamburguerias", [{ source: "bomgourmet.com", term: "", detail: "", url: "https://bomgourmet.com/a", date: "2026-11-13" }]),
      web("b", "CWBurguer Fest Curitiba 40 hamburguerias até 13/12", [{ source: "plural.jor.br", term: "", detail: "", url: "https://plural.jor.br/b", date: "2026-11-20" }]),
      { ...web("c", "Natal", []), kind: "data", key: "data:2026-12-25" },
    ]);
    expect(merged).toHaveLength(2);
    expect(independentSources(merged[0].evidence)).toEqual(["bomgourmet.com", "plural.jor.br"]);
  });

  it("mais fontes e mais recente = mais calor", () => {
    const one = web("a", "x", [{ source: "a.com", term: "", detail: "", url: "https://a.com/1", date: "2026-11-05" }]);
    const three = web("b", "y", [
      { source: "a.com", term: "", detail: "", url: "https://a.com/1", date: "2026-11-28" },
      { source: "b.com", term: "", detail: "", url: "https://b.com/1", date: "2026-11-27" },
      { source: "c.com", term: "", detail: "", url: "https://c.com/1", date: "2026-11-26" },
    ]);
    expect(heatScore(three, NOW)).toBeGreaterThan(heatScore(one, NOW));
  });

  it("momento: subindo, no pico e esfriando pelas datas", () => {
    const d = (date: string) => ({ source: "a", term: "", detail: "", date });
    expect(momentumOf(web("a", "x", [d("2026-11-28"), d("2026-11-27")]), NOW)).toBe("subindo");
    expect(momentumOf(web("a", "x", [d("2026-11-28"), d("2026-11-10"), d("2026-11-05")]), NOW)).toBe("no_pico");
    expect(momentumOf(web("a", "x", [d("2026-11-10")]), NOW)).toBe("esfriando");
    expect(momentumOf({ ...web("a", "x", []), kind: "busca", web: false, engagement: 0.8 }, NOW)).toBe("no_pico");
    expect(momentumOf({ ...web("a", "x", []), kind: "clima", web: false }, NOW)).toBeUndefined();
  });

  it("agrupa pelo nome do juiz, inclusive quando o nome curto está dentro do texto do outro (caso real)", () => {
    const names = ["CWBurguer Fest", "Atendimento no Feriado", "Festival de Dança Curitiba", "Fim de mês"];
    const texts = [
      "O CWBurguer Fest 2026 começou em 13 de novembro, reunindo 40 hamburguerias com o tema Made in Paraná",
      "As 40 hamburguerias participantes do CWBurguer Fest mantiveram atendimento normal durante o feriado de 20 de novembro",
      "O 41º Festival de Dança Curitiba foi realizado nos dias 14 e 15 de novembro",
      "Fim de mês",
    ];
    expect(clusterByName(names, [false, false, false, true], 0.5, texts)).toEqual([[0, 1], [2], [3]]);
  });

  it("evento em andamento ('segue até 13 de dezembro') fica no pico, não esfriando", () => {
    expect(ongoingUntil("O festival segue até 13 de dezembro com combos", NOW)).toBe("2026-12-13");
    expect(ongoingUntil("feira até 26/12", NOW)).toBe("2026-12-26");
    expect(ongoingUntil("promoção valeu até 10 de novembro", NOW)).toBeNull();
    const c = web("a", "x", [{ source: "a", term: "", detail: "CWBurguer Fest segue até 13 de dezembro", date: "2026-11-13" }]);
    expect(momentumOf(c, NOW)).toBe("no_pico");
    expect(pautaWhy(c, NOW)).toContain("segue até 13/12");
  });

  it("o porquê cita número e fonte", () => {
    const c = web("a", "x", [
      { source: "bomgourmet.com", term: "", detail: "", url: "https://bomgourmet.com/a", date: "2026-11-13" },
      { source: "plural.jor.br", term: "", detail: "", url: "https://plural.jor.br/b", date: "2026-11-20" },
    ]);
    expect(pautaWhy(c, NOW)).toBe("2 fontes nos últimos 30 dias (bomgourmet.com, plural.jor.br), a mais recente de 20/11");
    const busca = { ...web("t", "x", [{ source: "Google Trends", term: "x", detail: "50K+ buscas · Notícia" }]), kind: "busca" as const, web: false };
    expect(pautaWhy(busca, NOW)).toBe("50K+ buscas no Google Trends hoje");
  });

  it("pautas: 3 a 5, no máximo 2 do mesmo tipo quando há variedade", () => {
    const items = [
      { key: "e1", kind: "evento", score: 0.9, active: true },
      { key: "e2", kind: "evento", score: 0.8, active: true },
      { key: "e3", kind: "evento", score: 0.7, active: true },
      { key: "d1", kind: "data", score: 0.5, active: true },
      { key: "x", kind: "nicho", score: 0, active: true },
    ];
    expect(pickPautas(items)).toEqual(["e1", "e2", "d1"]);
    expect(pickPautas(items.slice(0, 3))).toEqual(["e1", "e2", "e3"]);
  });
});
