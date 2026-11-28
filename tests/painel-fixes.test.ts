// Correções do Painel em produção: (1) atrasadas do SLA ⊂ "precisa de você", (2) métrica do insight é do
// próprio tema, (3) "Adicionar ao plano" (Vera) passa pela mesma trava das ações da Maya.
import { describe, expect, it } from "vitest";
import { needsYou, overdue } from "../lib/counters";
import { isOverdue, needsYouSignal, slaStats } from "../convex/lib/triage";
import { guardInsight, metricFitsInsight } from "../convex/lib/guards";
import { insertVisibilityAction } from "../convex/vera";
import type { Doc } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";

const H = 3600000;
const NOW = Date.UTC(2026, 10, 27, 18);

const sig = (over: Record<string, unknown> = {}) => ({
  source: "google",
  kind: "review",
  text: "Muito bom!",
  rating: 5,
  sentiment: "positivo",
  date: NOW - 100 * H,
  _creationTime: NOW - 100 * H,
  collectedVia: "google_places_api",
  ...over,
});

describe("1. SLA usa a mesma regra do 'precisa de você'", () => {
  const rows = [
    sig(), // elogio pendente há 100 h: passou das 72 h, mas elogio não "precisa de você"
    sig({ rating: 1, sentiment: "negativo" }), // atrasada
    sig({ rating: 1, sentiment: "negativo", date: NOW - 2 * H, _creationTime: NOW - 2 * H }), // pendente no prazo
    sig({ rating: 4, sentiment: "neutro" }), // neutra há 100 h: atrasada (48 h)
    sig({ rating: 1, sentiment: "negativo", replyStatus: "aprovada" }), // aprovada
    sig({ rating: 1, sentiment: "negativo", competitorId: "c1" }), // concorrente
  ];

  it("pendentes do servidor = contador do Painel; atrasadas ⊂ pendentes", () => {
    const s = slaStats(rows, NOW, 30);
    expect(s.pending).toBe(needsYou(rows).length);
    expect(s.pending).toBe(3);
    expect(s.overdue).toBe(2);
    expect(s.overdue).toBe(overdue(rows, NOW).length);
    for (const r of overdue(rows, NOW)) expect(needsYouSignal(r)).toBe(true);
  });

  it("elogio antigo sem resposta não conta como atrasado", () => {
    expect(isOverdue(sig(), NOW)).toBe(false);
  });
});

describe("2. métrica do insight pertence ao próprio tema", () => {
  const ctx = {
    profileText: "",
    competitorNames: [],
    allowed: new Set(["100%"]),
    deterministic: [
      {
        kind: "gap" as const,
        title: "Reclamações recorrentes de cobrança",
        detail: "3 de 3 menções sobre cobrança são negativas.",
        metric: "100% das menções são reclamações",
      },
      { kind: "oportunidade" as const, title: "Concorrente mais bem avaliado", detail: "Diferenciais.", metric: "4.8 vs 4.2" },
    ],
  };

  it("regra pura", () => {
    expect(metricFitsInsight("100% das menções de cobrança são reclamações", "Uso do WhatsApp para pedidos diretos")).toBe(false);
    expect(metricFitsInsight("100% das menções de cobrança são reclamações", "Cobrança em dobro no iFood")).toBe(true);
    expect(metricFitsInsight("6 de 9 avaliações", "Uso do WhatsApp para pedidos diretos")).toBe(true);
  });

  it("caso de produção: WhatsApp com métrica de cobrança fica sem métrica (e marcado pela trava)", () => {
    const out = guardInsight(
      {
        kind: "oportunidade" as const,
        title: "Uso do WhatsApp para pedidos diretos",
        detail: "Clientes perguntam se dá para pedir direto.",
        metric: "100% das menções de cobrança são reclamações",
      },
      ctx,
    );
    expect(out?.item.metric).toBeUndefined();
    expect(out?.item.title).toBe("Uso do WhatsApp para pedidos diretos");
    expect(out?.guard?.flags).toContain("métrica de outro tema");
  });

  it("métrica de outro tema troca pela do equivalente do mesmo tema", () => {
    const out = guardInsight(
      { kind: "gap" as const, title: "Cobrança indevida", detail: "Clientes citam cobrança.", metric: "100% das menções de entrega" },
      ctx,
    );
    expect(out?.item.metric).toBe("100% das menções são reclamações");
    expect(out?.guard?.fix).toBe("trocado");
  });

  it("métrica do mesmo tema passa sem ajuste", () => {
    const out = guardInsight(
      { kind: "gap" as const, title: "Cobrança indevida", detail: "Clientes citam cobrança.", metric: "100% das menções de cobrança" },
      ctx,
    );
    expect(out?.guard).toBeUndefined();
    expect(out?.item.metric).toBe("100% das menções de cobrança");
  });
});

describe("3. 'Adicionar ao plano' (Vera) passa pela trava", () => {
  type Row = Record<string, unknown>;
  function fakeCtx(actions: Row[] = []) {
    const inserted: Row[] = [];
    const patched: Row[] = [];
    const business = { _id: "b1", goal: "Mais pedidos pelo WhatsApp", ctas: {} };
    const knowledge = [{ kind: "oferta", text: "Terça do smash por R$ 39" }];
    const db = {
      get: async (id: string) => (id === "b1" ? business : null),
      query: (table: string) => ({
        withIndex: () => ({ collect: async () => (table === "knowledge" ? knowledge : table === "actions" ? actions : []) }),
      }),
      insert: async (_table: string, doc: Row) => {
        inserted.push(doc);
        return "new";
      },
      patch: async (_id: string, doc: Row) => {
        patched.push(doc);
      },
    };
    return { ctx: { db } as unknown as MutationCtx, inserted, patched };
  }
  const run = (rec: Row) =>
    ({
      _id: "r1",
      businessId: "b1",
      score: 40,
      recommendations: [{ owner: "nina", impact: 2, effort: 2, addedToPlan: false, ...rec }],
    }) as unknown as Doc<"visibilityRuns">;

  it("promessa fora das ofertas: ação limpa com guard + decisão operacional para o dono", async () => {
    const { ctx, inserted, patched } = fakeCtx();
    const ok = await insertVisibilityAction(
      ctx,
      run({ title: "Post com cupom de 10% para quem pede pelo WhatsApp", detail: "Divulgue o cupom de 10% no Instagram." }),
      0,
    );
    expect(ok).toBe(true);
    expect(inserted).toHaveLength(2);
    const [main, decision] = inserted;
    expect(main.kind).toBe("conteudo");
    expect(String(main.title)).not.toMatch(/cupom/i);
    expect(main.guard).toMatchObject({ fix: "convertido" });
    expect(decision.kind).toBe("operacional");
    expect(decision.delegateTo).toBeNull();
    expect(String(decision.detail)).toMatch(/^A Vera pensou em/);
    expect(patched[0]).toMatchObject({ recommendations: [expect.objectContaining({ addedToPlan: true })] });
  });

  it("decisão já aberta no plano não duplica", async () => {
    const { ctx, inserted } = fakeCtx([{ status: "aberta", title: "Decidir se vale oferecer cupom" }]);
    await insertVisibilityAction(ctx, run({ title: "Post com cupom de 10%", detail: "Divulgue o cupom." }), 0);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].guard).toBeDefined();
  });

  it("recomendação limpa entra sem guard", async () => {
    const { ctx, inserted } = fakeCtx();
    await insertVisibilityAction(ctx, run({ title: "Post mostrando o smash da casa", detail: "Use a sua foto real." }), 0);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].guard).toBeUndefined();
  });
});
