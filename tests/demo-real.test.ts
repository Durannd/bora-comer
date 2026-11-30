// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Frente M3: com dado real (Firecrawl, coleta por API, Vera), o exemplo da semente sai de cena sem ser apagado,
// e o reset da demo não joga fora o que é real.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import {
  activeCompetitors,
  activeCreators,
  isRealCollectedSignal,
  maskEmail,
  seedCompetitorsToArchive,
} from "../convex/lib/demoScope";
import { publicPageUrl, siteSeoChecklist } from "../convex/lib/siteSeo";

const modules = import.meta.glob("../convex/**/*.ts");

const comp = (_id: string, origin: string, archivedAt?: number) => ({ _id, origin, archivedAt });

describe("concorrentes ativos (puro)", () => {
  it("com menos de 3 reais, os de exemplo continuam", () => {
    const rows = [comp("s1", "seed"), comp("s2", "seed"), comp("f1", "firecrawl"), comp("m1", "manual")];
    expect(activeCompetitors(rows).map((c) => c._id)).toEqual(["s1", "s2", "f1", "m1"]);
    expect(seedCompetitorsToArchive(rows)).toEqual([]);
  });

  it("com 3+ reais (firecrawl/manual/places), os de exemplo somem e viram candidatos a arquivar", () => {
    const rows = [comp("s1", "seed"), comp("f1", "firecrawl"), comp("m1", "manual"), comp("p1", "places")];
    expect(activeCompetitors(rows).map((c) => c._id)).toEqual(["f1", "m1", "p1"]);
    expect(seedCompetitorsToArchive(rows)).toEqual(["s1"]);
  });

  it("arquivado nunca aparece e arquivar de novo não faz nada (idempotente)", () => {
    const rows = [comp("s1", "seed", 1), comp("f1", "firecrawl"), comp("f2", "firecrawl"), comp("f3", "firecrawl")];
    expect(seedCompetitorsToArchive(rows)).toEqual([]);
    expect(activeCompetitors([comp("s1", "seed", 1)])).toEqual([]);
  });

  it("real arquivado não conta como real", () => {
    const rows = [comp("s1", "seed"), comp("f1", "firecrawl", 1), comp("f2", "firecrawl"), comp("f3", "firecrawl")];
    expect(activeCompetitors(rows).map((c) => c._id)).toEqual(["s1", "f2", "f3"]);
  });
});

describe("criadores ativos (puro)", () => {
  const cr = (origin: string, status = "sugerido") => ({ origin, status });
  it("exemplos só saem com 3+ reais não descartados", () => {
    expect(activeCreators([cr("exemplo"), cr("firecrawl"), cr("firecrawl")])).toHaveLength(3);
    expect(activeCreators([cr("exemplo"), cr("firecrawl"), cr("firecrawl"), cr("firecrawl", "descartado")])).toHaveLength(4);
    expect(activeCreators([cr("exemplo", "briefing"), cr("firecrawl"), cr("firecrawl"), cr("firecrawl")]).every((c) => c.origin === "firecrawl")).toBe(true);
  });
});

describe("helpers de demo (puro)", () => {
  it("só coleta por API sobrevive ao reset", () => {
    expect(isRealCollectedSignal("instagram_graph")).toBe(true);
    expect(isRealCollectedSignal("google_places_api")).toBe(true);
    expect(isRealCollectedSignal("apify:compass/crawler-google-places")).toBe(true);
    expect(isRealCollectedSignal("seed")).toBe(false);
    expect(isRealCollectedSignal(undefined)).toBe(false);
  });

  it("e-mail da equipe nunca aparece inteiro", () => {
    expect(maskEmail("ricael@gmail.com")).toBe("ri…@g….com");
    expect(maskEmail("lixo")).toBe("(destinatário da equipe)");
  });

  it("SEO do site: só o que o PageSpeed mediu, com o aviso do noindex na demo", () => {
    const seo = siteSeoChecklist({ url: "https://x.app/n/bora-comer", pageSpeed: { performance: 72, seo: 60, strategy: "mobile" }, noindex: true });
    expect(seo.items.map((i) => i.key)).toEqual(["site", "velocidade", "seo_site"]);
    expect(seo.items.find((i) => i.key === "seo_site")).toMatchObject({ ok: false });
    expect(seo.items.find((i) => i.key === "seo_site")?.detail).toMatch(/noindex/);
    expect(seo.score).toBe(67);
    expect(publicPageUrl("https://x.app/", "bora-comer")).toBe("https://x.app/n/bora-comer");
    expect(publicPageUrl("http://localhost:3000", "bora-comer")).toBeNull();
    expect(publicPageUrl("https://x.app", undefined)).toBeNull();
  });
});

describe("demo com dado real (convex-test)", () => {
  async function addReal(t: ReturnType<typeof convexTest>, businessId: Id<"businesses">) {
    await t.run(async (ctx) => {
      for (const name of ["Real Um", "Real Dois", "Real Três"]) {
        await ctx.db.insert("competitors", {
          businessId,
          name,
          neighborhood: "Centro",
          rating: 0,
          reviewCount: 0,
          postsPerWeek: 0,
          topFormats: [],
          strengths: [],
          notes: "",
          origin: "firecrawl",
          sources: [{ title: "fonte", url: "https://example.com" }],
          updatedAt: Date.now(),
        });
      }
      await ctx.db.insert("signals", {
        businessId,
        source: "instagram",
        kind: "comment",
        author: "abc",
        text: "Comentário real",
        date: Date.now(),
        analyzed: false,
        collectedVia: "instagram_graph",
        externalId: "ig:1",
      });
      for (const handle of ["@a", "@b", "@c"]) {
        await ctx.db.insert("creators", {
          businessId,
          name: handle,
          handle,
          platform: "Instagram",
          niche: "comida",
          neighborhood: "Centro",
          followers: "não informado",
          fit: 0.8,
          why: "fonte",
          origin: "firecrawl",
          sourceUrl: "https://example.com",
          status: "briefing",
          brief: "convite de um convidado",
          createdAt: Date.now(),
        });
      }
    });
  }

  it("arquiva os de exemplo (idempotente) e eles somem da lista e do contexto dos agentes", async () => {
    const t = convexTest(schema, modules);
    const demo = await t.mutation(internal.seed.resetDemoOps, {});
    await addReal(t, demo);
    const first = await t.mutation(internal.seed.archiveDemoExamplesOps, {});
    expect(first.archived).toBe(3);
    expect(first.active.every((n) => n.endsWith("(firecrawl)"))).toBe(true);
    const again = await t.mutation(internal.seed.archiveDemoExamplesOps, {});
    expect(again.archived).toBe(0);
    expect(again.archivedTotal).toBe(3);
    const context = await t.query(internal.businesses.context, { businessId: demo });
    expect(context.competitors.map((c) => c.origin)).toEqual(["firecrawl", "firecrawl", "firecrawl"]);
    // Nada foi apagado.
    const all = await t.run((ctx) => ctx.db.query("competitors").collect());
    expect(all).toHaveLength(6);
  });

  it("reset mantém concorrentes, criadores e comentários reais e não recria o exemplo que eles substituem", async () => {
    const t = convexTest(schema, modules);
    const demo = await t.mutation(internal.seed.resetDemoOps, {});
    await addReal(t, demo);
    await t.mutation(internal.seed.resetDemoOps, {});
    const { competitors, creators, igSignals } = await t.run(async (ctx) => ({
      competitors: await ctx.db.query("competitors").collect(),
      creators: await ctx.db.query("creators").collect(),
      igSignals: (await ctx.db.query("signals").collect()).filter((s) => s.collectedVia === "instagram_graph"),
    }));
    expect(competitors.map((c) => c.origin)).toEqual(["firecrawl", "firecrawl", "firecrawl"]);
    expect(creators).toHaveLength(3);
    for (const c of creators) {
      expect(c).toMatchObject({ origin: "firecrawl", status: "sugerido" });
      expect(c.brief).toBeUndefined();
    }
    expect(igSignals).toHaveLength(1);
  });
});
