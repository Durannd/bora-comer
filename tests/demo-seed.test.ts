// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Demo sem pilar vazio: o reset deixa UMA medição da Vera e 3 criadores, todos rotulados "exemplo",
// com números coerentes (0% de menção: o negócio é fictício) e só concorrentes fictícios do seed.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { EXAMPLE_ENGINE, exampleVisibilityRun, isExampleRun } from "../convex/lib/demoExamples";
import { DEMO_MEDIA, isDemoMediaPath, STOCK_PREFIX } from "../convex/lib/demoMedia";

const modules = import.meta.glob("../convex/**/*.ts");
const SEED_COMPETITORS = ["Smash do Largo", "Brasa Burger Co.", "Chapa Quente Curitiba"];
const BUSINESS = {
  name: "Bora Comer",
  niche: "hamburgueria artesanal",
  neighborhood: "Mercês",
  city: "Curitiba, PR",
  menuHighlights: ["Smash duplo", "Burger de costela"],
};

describe("medição de exemplo (pura)", () => {
  const run = exampleVisibilityRun(
    "b1" as Id<"businesses">,
    BUSINESS,
    SEED_COMPETITORS.map((name) => ({ name, strengths: ["Entrega própria com bag térmica"] })),
    0,
  );

  it("0% de menção, coerente com o summarize", () => {
    expect(run.mentionRate).toBe(0);
    expect(run.score).toBe(0);
    expect(run.brandRecognition).toBe(0);
    expect(run.prompts.flatMap((p) => p.samples).every((s) => !s.mentioned)).toBe(true);
    expect(run.byIntent?.every((i) => i.rate === 0)).toBe(true);
  });

  it("rotulada exemplo, só concorrentes do seed e fontes genéricas", () => {
    expect(isExampleRun(run)).toBe(true);
    expect(run.engine).toBe(EXAMPLE_ENGINE);
    const others = (run.shareOfVoice ?? []).filter((s) => !s.own);
    expect(others.length).toBeGreaterThan(0);
    for (const s of others) expect(SEED_COMPETITORS).toContain(s.name);
    expect(run.shareOfVoice?.find((s) => s.own)).toMatchObject({ name: "Bora Comer", mentions: 0 });
    for (const d of run.topDomains ?? []) expect(["google.com", "ifood.com.br", "instagram.com"]).toContain(d.domain);
    expect(run.searchEntryPoint).toBeUndefined();
    for (const s of run.prompts.flatMap((p) => p.samples)) expect(s.excerpt.startsWith("(exemplo)")).toBe(true);
  });

  it("medições reais não são confundidas com exemplo", () => {
    expect(isExampleRun({ engine: "Gemini + Google Search (gemini-3.1-flash-lite)" })).toBe(false);
  });
});

describe("reset da demo", () => {
  it("grava 1 medição de exemplo, 3 criadores e o banco de imagens rotulado (idempotente)", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.resetDemoOps, {});
    const demo = await t.mutation(internal.seed.resetDemoOps, {});
    const { runs, creators, media } = await t.run(async (ctx) => ({
      runs: await ctx.db
        .query("visibilityRuns")
        .withIndex("by_business", (q) => q.eq("businessId", demo))
        .collect(),
      creators: await ctx.db
        .query("creators")
        .withIndex("by_business", (q) => q.eq("businessId", demo))
        .collect(),
      media: await ctx.db.query("media").collect(),
    }));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "pronto", mentionRate: 0 });
    expect(isExampleRun(runs[0])).toBe(true);
    expect(runs[0].createdAt).toBeLessThan(Date.now());
    expect(creators).toHaveLength(3);
    for (const c of creators) {
      expect(c).toMatchObject({ origin: "exemplo", status: "sugerido" });
      expect(c.handle).toMatch(/\.exemplo$/);
    }
    // Banco de imagens: uma linha por arquivo, sem duplicar no segundo reset, visível a todos e rotulada.
    expect(media).toHaveLength(DEMO_MEDIA.length);
    for (const m of media) {
      expect(m.uploaderUserId).toBeUndefined();
      expect(m.storageId).toBeUndefined();
      expect(isDemoMediaPath(m.publicPath)).toBe(true);
      expect(m.description?.startsWith(STOCK_PREFIX)).toBe(true);
    }
  });
});
