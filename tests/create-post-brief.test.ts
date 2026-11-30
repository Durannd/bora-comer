// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// L07 · "Sobre o quê?" do Novo post: o tema vai como brief para a Nina (sem Gemini, o roteiro reserva
// usa o brief no título).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  process.env = { ...ENV };
});

it("createPost leva o tema (aparado) até a geração", async () => {
  const t = convexTest(schema, modules);
  const { owner, businessId } = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
      isDemo: false,
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: ["Smash duplo"],
      ctas: { whatsapp: "+55 41 99999-0000" },
      goal: "",
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", {
        businessId,
        filename: `burger-${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        description: "Smash duplo na chapa",
        createdAt: now,
      });
    return { owner, businessId };
  });
  const as = t.withIdentity({ subject: `${owner}|sessao` });
  const postId = await as.action(api.nina.createPost, { businessId, brief: "  pão de queijo quentinho  " });
  const post = await t.run((ctx) => ctx.db.get(postId));
  expect(post?.title.toLowerCase()).toContain("pão de queijo");
});
