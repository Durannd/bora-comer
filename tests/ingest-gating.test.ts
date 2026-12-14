// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Gate de ativação das fontes: iFood só entra para alimentação; Maps via Apify exige Place ID
// ou Google Places para descobrir. Essas regras evitam cobrar sincronização errada do negócio novo.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const ENV = { ...process.env };

beforeEach(() => {
  process.env.APIFY_TOKEN = "apify-server-token";
  delete process.env.GOOGLE_PLACES_API_KEY;
  delete process.env.IG_ACCESS_TOKEN;
});
afterEach(() => {
  process.env = { ...ENV };
});

async function setup(type: "alimentacao" | "produtos_fisicos") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: `biz-${type}`,
      name: type === "alimentacao" ? "Bistrô da Rosa" : "Loja da Rosa",
      niche: type === "alimentacao" ? "restaurante" : "loja de roupas",
      businessType: type,
      city: "Curitiba, PR",
      neighborhood: "Mercês",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
      placeId: "place-teste",
    });
    await ctx.db.insert("memberships", { userId, businessId, role: "dono", createdAt: Date.now() });
    await ctx.db.insert("integrations", {
      businessId,
      provider: "apify",
      status: "pendente",
      config: {
        reclameAquiSlug: "loja-da-rosa",
        ifoodUrl: "https://www.ifood.com.br/delivery/curitiba-pr/bistro-da-rosa",
      },
      updatedAt: Date.now(),
    });
    return { userId, businessId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|sessao` });
  return { ...ids, owner };
}

describe("gate das fontes por vertical", () => {
  it("produtos físicos não agenda iFood mesmo com link configurado", async () => {
    const { businessId, owner } = await setup("produtos_fisicos");
    const out = await owner.action(api.ingest.sync.runAll, { businessId });
    expect(out.scheduled).toEqual(["Google Maps (raspagem Apify)", "Reclame Aqui (raspagem Apify)"]);
    expect(out.skipped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "iFood (raspagem Apify)", reason: "o iFood não é um canal típico deste tipo de negócio" }),
      ]),
    );
  });

  it("alimentação agenda iFood quando há token e link da loja", async () => {
    const { businessId, owner } = await setup("alimentacao");
    const out = await owner.action(api.ingest.sync.runAll, { businessId });
    expect(out.scheduled).toContain("iFood (raspagem Apify)");
    expect(out.skipped.some((s) => s.label === "iFood (raspagem Apify)")).toBe(false);
  });
});
