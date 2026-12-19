// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Teto da biblioteca de mídia: o convidado da demo não enche o storage (60 itens na demo, 500 nos reais).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

const ENV = { ...process.env };
beforeEach(() => {
  process.env.DEMO_DAILY_BUDGET_UNITS = "150";
});
afterEach(() => {
  process.env = { ...ENV };
});

async function setup(mediaInDemo: number) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    const demo = await ctx.db.insert("businesses", {
      slug: "demo",
      name: "Demo",
      isDemo: true,
      niche: "",
      city: "",
      neighborhood: "",
      latitude: 0,
      longitude: 0,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
    });
    await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: now });
    for (let i = 0; i < mediaInDemo; i++)
      await ctx.db.insert("media", {
        businessId: demo,
        filename: `${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        createdAt: now,
      });
    const storageId = await ctx.storage.store(new Blob(["x"], { type: "image/jpeg" }));
    return { guest, demo, storageId };
  });
  return { t, ids, g: t.withIdentity({ subject: `${ids.guest}|s` }) };
}

describe("teto de mídia por negócio", () => {
  it("demo cheia: create e generateUploadUrl recusam com mensagem amigável", async () => {
    const { ids, g } = await setup(60);
    await expect(
      g.mutation(api.media.create, { businessId: ids.demo, storageId: ids.storageId, filename: "a.jpg", contentType: "image/jpeg" }),
    ).rejects.toThrow(/limite de 60/);
    await expect(g.mutation(api.media.generateUploadUrl, {})).rejects.toThrow(/limite de 60/);
  });

  it("abaixo do teto: sobe, cobra o orçamento e não duplica o mesmo arquivo", async () => {
    const { t, ids, g } = await setup(3);
    expect(typeof (await g.mutation(api.media.generateUploadUrl, {}))).toBe("string");
    const args = { businessId: ids.demo, storageId: ids.storageId, filename: "a.jpg", contentType: "image/jpeg" };
    const first = await g.mutation(api.media.create, args);
    expect(await g.mutation(api.media.create, args)).toBe(first);
    const usage = await t.run((ctx) => ctx.db.query("usage").collect());
    expect(usage.find((u) => u.businessId)?.units).toBe(2); // 1 da URL de upload + 1 da análise
  });
});
