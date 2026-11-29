import { describe, expect, it } from "vitest";
import { buildDossie, compareFormats, dossieToPrompt, pickFato, reviewThemes, stripFactRefs, type DossieInput } from "../convex/lib/dossie";
import { guardPlanItem } from "../convex/lib/guards";
import { nurtureSeries } from "../convex/lib/nurture";
import { rankForRotation, rotationScore, usageFromPosts, usagePenalty, withQueuedUse, type RotationMedia } from "../convex/lib/rotation";

const NOW = Date.UTC(2026, 10, 29, 15);
const DAY = 86400000;

const base = (over: Partial<DossieInput> = {}): DossieInput => ({
  now: NOW,
  business: { name: "Bora Comer" },
  social: null,
  competitors: [],
  signals: [],
  trends: [],
  posts: [],
  links: [],
  ...over,
});

describe("dossiê: comparação por formato", () => {
  it("compara o formato que mais rende com o que menos rende", () => {
    const out = compareFormats({
      reel: { count: 4, avgReach: 500, avgInteractions: 40 },
      carrossel: { count: 3, avgReach: 1050, avgInteractions: 60 },
      foto: { count: 1, avgReach: 5000, avgInteractions: 10 }, // 1 post só: não entra
    });
    expect(out).toEqual({ format: "carrossel", vs: "reel", ratio: 2.1, metric: "alcance" });
  });

  it("não compara sem base (menos de 2 formatos com 2+ posts, ou diferença pequena)", () => {
    expect(compareFormats({ reel: { count: 5, avgReach: 300, avgInteractions: 1 }, carrossel: { count: 1, avgReach: 900, avgInteractions: 1 }, foto: { count: 0, avgReach: 0, avgInteractions: 0 } })).toBeNull();
    expect(compareFormats({ reel: { count: 5, avgReach: 300, avgInteractions: 1 }, carrossel: { count: 3, avgReach: 330, avgInteractions: 1 }, foto: { count: 0, avgReach: 0, avgInteractions: 0 } })).toBeNull();
  });

  it("vira fato citável em português", () => {
    const d = buildDossie(
      base({
        social: {
          at: NOW,
          followers: 1200,
          reach: 0,
          engaged: 0,
          accountInsightsOk: false,
          byFormat: {
            reel: { count: 4, avgReach: 500, avgInteractions: 40 },
            carrossel: { count: 3, avgReach: 1050, avgInteractions: 60 },
            foto: { count: 0, avgReach: 0, avgInteractions: 0 },
          },
          byHour: [],
          topMedia: [],
        },
        followersHistory: [{ at: NOW - 10 * DAY, followers: 1150 }],
      }),
    );
    expect(d.fatos[0].texto).toBe("carrossel tem 2,1x o alcance de Reel na sua página");
    expect(d.instagram?.followersDelta).toBe(50);
    expect(d.fatos.some((f) => f.meta === "seguidores")).toBe(true);
  });
});

describe("dossiê: temas de avaliações", () => {
  it("separa elogios e reclamações recorrentes (2+), ignora concorrente e 'geral'", () => {
    const sig = (sentiment: "positivo" | "negativo", themes: string[], competitorId?: string) => ({ sentiment, themes, date: NOW, competitorId });
    const out = reviewThemes([
      sig("positivo", ["sabor", "geral"]),
      sig("positivo", ["sabor"]),
      sig("positivo", ["ambiente"]),
      sig("negativo", ["entrega"]),
      sig("negativo", ["entrega", "tempo_espera"]),
      sig("negativo", ["entrega"], "c1"),
    ]);
    expect(out.elogios).toEqual([{ tema: "sabor", count: 2 }]);
    expect(out.reclamacoes).toEqual([{ tema: "entrega", count: 2 }]);
    expect(out.total).toBe(5);
  });

  it("ponto fraco do concorrente vem das avaliações dele", () => {
    const d = buildDossie(
      base({
        competitors: [{ id: "c1", name: "Smash do Zé", rating: 4.6, reviewCount: 300, postsPerWeek: 5, topFormats: ["Reels de bastidor"], strengths: ["preço"], notes: "" }],
        signals: [
          { competitorId: "c1", sentiment: "negativo", themes: ["entrega"], date: NOW },
          { competitorId: "c1", sentiment: "negativo", themes: ["entrega"], date: NOW },
          { sentiment: "positivo", themes: ["sabor"], rating: 5, date: NOW },
          { sentiment: "positivo", themes: ["sabor"], rating: 4, date: NOW },
        ],
      }),
    );
    expect(d.concorrentes[0].pontoFraco).toBe("2 reclamações de entrega nas avaliações");
    expect(d.benchmarks).toMatchObject({ nota: 4.5, notaMediaConcorrentes: 4.6, postsPorSemanaConcorrentes: 5 });
    expect(d.fatos.map((f) => f.texto)).toContain("2 avaliações elogiam o sabor");
  });
});

describe("dossiê: Vera, prompt e fato escolhido", () => {
  const d = buildDossie(
    base({
      visibility: {
        createdAt: NOW,
        score: 31.4,
        mentionRate: 0.25,
        shareOfVoice: [
          { name: "Smash do Zé", share: 0.5, own: false },
          { name: "Bora Comer", share: 0.1, own: true },
        ],
        prompts: [
          { prompt: "Onde comer smash com delivery no Centro?", intent: "atributo", samples: [{ mentioned: false, restaurants: [{ name: "Smash do Zé" }] }, { mentioned: false, restaurants: [] }] },
          { prompt: "Melhor hambúrguer do Centro", intent: "descoberta", samples: [{ mentioned: true, restaurants: [] }] },
          { prompt: "Bora Comer é bom?", intent: "marca", samples: [{ mentioned: false, restaurants: [] }] },
        ],
      },
    }),
  );

  it("lista só as perguntas não-marca em que a marca não aparece", () => {
    expect(d.visibilidade?.perguntasSemMarca).toEqual([
      { question: "Onde comer smash com delivery no Centro?", intent: "atributo", quemAparece: ["Smash do Zé"] },
    ]);
    expect(d.fatos.filter((f) => f.fonte === "vera")).toHaveLength(2);
  });

  it("prompt curto, com fatos numerados", () => {
    const text = dossieToPrompt(d);
    expect(text.length).toBeLessThanOrEqual(2500);
    expect(text).toContain("[0] a IA não cita Bora Comer");
  });

  it("índice fora da lista cai no fato da fonte preferida", () => {
    expect(pickFato(d, 99, "vera")?.fonte).toBe("vera");
    expect(pickFato(d, 1)?.texto).toBe(d.fatos[1].texto);
    expect(pickFato({ fatos: [] }, 0)).toBeNull();
  });

  it("série de nutrição: 4 etapas na ordem do funil, a educação usa a pergunta da Vera", () => {
    const s = nurtureSeries(d, { name: "Bora Comer", menuHighlights: ["smash duplo"] });
    expect(s.map((i) => i.etapa)).toEqual(["descoberta", "educacao", "prova_social", "oferta"]);
    expect(s[1].title).toContain("Onde comer smash com delivery");
    expect(s[3].detail).not.toMatch(/desconto|cupom|grátis/i);
  });

  it("série passa pela trava do plano sem ajuste (sem oferta cadastrada) e mantém o prefixo da etapa", () => {
    const s = nurtureSeries(d, { name: "Bora Comer", menuHighlights: ["smash duplo"] });
    for (const item of s) {
      const out = guardPlanItem({ ...item, steps: item.steps.map((text) => ({ text, done: false })), delegateTo: "nina" }, { profileText: "" });
      expect(out.guard, item.title).toBeUndefined();
      expect(out.extra, item.title).toBeUndefined();
      expect(out.item.title).toMatch(/^Série \d\/4 · /);
    }
  });
});

describe("rodízio de fotos", () => {
  it("foto boa muito usada recentemente perde para foto boa parada", () => {
    const usada = { id: "a", quality: 9, usageCount: 3, lastUsedAt: NOW - 2 * DAY };
    const parada = { id: "b", quality: 8, usageCount: 0 };
    expect(rotationScore(usada, NOW)).toBeLessThan(rotationScore(parada, NOW));
    expect(rankForRotation([usada, parada], NOW).map((m) => m.id)).toEqual(["b", "a"]);
  });

  it("recência some depois de 14 dias; uso pesa até 5", () => {
    expect(usagePenalty({ usageCount: 1, lastUsedAt: NOW - 20 * DAY }, NOW)).toBe(1.2);
    expect(usagePenalty({ usageCount: 10 }, NOW)).toBe(5);
    expect(usagePenalty({ usageCount: 1, lastUsedAt: NOW }, NOW)).toBe(5.2);
  });

  it("backfill conta 1x por post aprovado e guarda o último uso", () => {
    const m = usageFromPosts(
      [
        { status: "publicado", takes: [{ mediaId: "x" }, { mediaId: "x" }, { mediaId: "y" }], publishedAt: NOW - 5 * DAY, scheduledFor: 0 },
        { status: "agendado", takes: [{ mediaId: "x" }], scheduledFor: NOW + DAY },
        { status: "rejeitado", takes: [{ mediaId: "y" }], scheduledFor: NOW },
      ],
      NOW,
    );
    expect(m.get("x")).toEqual({ usageCount: 2, lastUsedAt: NOW });
    expect(m.get("y")).toEqual({ usageCount: 1, lastUsedAt: NOW - 5 * DAY });
  });
});

describe("rodízio: posts ainda na fila contam", () => {
  type P = { status: string; createdAt: number; takes: Array<{ mediaId: string }> };
  // 15 fotos boas (qualidade 9 → 5,5) e 3 por post: dá para 5 gerações sem repetir nenhuma.
  const lib: Array<RotationMedia & { _id: string }> = Array.from({ length: 15 }, (_, i) => ({ _id: `m${i}`, quality: 9 - i * 0.25 }));
  // A geração "pega" as 3 melhores do ranking (a Nina recebe a biblioteca já nessa ordem).
  const generate = (posts: P[], at: number) =>
    rankForRotation(withQueuedUse(lib, posts), at)
      .slice(0, 3)
      .map((m) => ({ mediaId: m._id }));

  it("5 gerações seguidas sem aprovar não repetem foto", () => {
    const posts: P[] = [];
    for (let i = 0; i < 5; i++) {
      const at = NOW + i * 60000;
      posts.push({ status: "aprovacao", createdAt: at, takes: generate(posts, at) });
    }
    const used = posts.flatMap((p) => p.takes.map((t) => t.mediaId));
    expect(new Set(used).size).toBe(used.length);
    // Sem contar a fila (o comportamento antigo), todas as gerações abriam com a mesma foto.
    expect(generate([], NOW)[0].mediaId).toBe(generate([], NOW + 60000)[0].mediaId);
  });

  it("aprovado já está em usageCount (não conta 2x); rejeitado e fora da janela não contam", () => {
    const posts: P[] = [
      { status: "agendado", createdAt: NOW, takes: [{ mediaId: "m0" }] },
      { status: "rejeitado", createdAt: NOW, takes: [{ mediaId: "m1" }] },
      { status: "aprovacao", createdAt: NOW - 1, takes: [{ mediaId: "m2" }, { mediaId: "m2" }] },
    ];
    const out = withQueuedUse(lib, posts);
    expect(out.find((m) => m._id === "m0")?.usageCount).toBeUndefined();
    expect(out.find((m) => m._id === "m1")?.usageCount).toBeUndefined();
    expect(out.find((m) => m._id === "m2")).toMatchObject({ usageCount: 1, lastUsedAt: NOW - 1 });
    // Só as 5 gerações mais recentes contam: m3 ficou para trás.
    const older: P[] = [
      ...Array.from({ length: 5 }, (_, i) => ({ status: "publicado", createdAt: NOW + 10 + i, takes: [{ mediaId: "m7" }] })),
      { status: "aprovacao", createdAt: NOW - 99, takes: [{ mediaId: "m3" }] },
    ];
    expect(withQueuedUse(lib, older).find((m) => m._id === "m3")?.usageCount).toBeUndefined();
  });
});

describe("motivo do post sem o índice interno do fato", () => {
  it("tira [n] e [n, m] (casos reais do dev, 29/11)", () => {
    expect(
      stripFactRefs("O Smash do Largo se destaca com Reels de bastidor da chapa, e como a IA não nos cita [0, 1], este post ataca esse gap."),
    ).toBe("O Smash do Largo se destaca com Reels de bastidor da chapa, e como a IA não nos cita, este post ataca esse gap.");
    expect(stripFactRefs("O dado [5] mostra que o sabor é nossa maior força, então atacamos o gap.")).toBe(
      "O sabor é nossa maior força, então atacamos o gap.",
    );
  });

  it("variações: 'e' entre índices, plural, sem espaço depois da vírgula", () => {
    expect(stripFactRefs("Os fatos [2] e [3] indicam que o Reel rende mais.")).toBe("O Reel rende mais.");
    expect(stripFactRefs("Carrossel rende 2x [0,1] na sua página.")).toBe("Carrossel rende 2x na sua página.");
    expect(stripFactRefs("Sem índice nenhum aqui.")).toBe("Sem índice nenhum aqui.");
  });
});
