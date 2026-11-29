// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Link de prévia do WhatsApp: o token só abre AQUELE post, expira e tem teto de envios.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const biz = await ctx.db.insert("businesses", {
      slug: "x",
      name: "Negócio X",
      isDemo: false,
      niche: "loja",
      city: "Curitiba",
      neighborhood: "Centro",
      latitude: 0,
      longitude: 0,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
    });
    const user = await ctx.db.insert("users", { email: "dono@x.com" });
    await ctx.db.insert("memberships", { userId: user, businessId: biz, role: "dono", createdAt: now });
    const post = await ctx.db.insert("posts", {
      businessId: biz,
      origin: "manual",
      title: "Reel teste",
      format: "reel",
      hook: "Gancho",
      takes: [],
      caption: "Legenda",
      hashtags: [],
      cta: { channel: "whatsapp", text: "Peça" },
      audio: { kind: "original", name: "-" },
      scheduledFor: now,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: now,
    });
    return { biz, user, post };
  });
  return { t, ids };
}

describe("link de prévia", () => {
  it("token válido mostra o post; token inventado e expirado não", async () => {
    const { t, ids } = await setup();
    const token = await t.mutation(internal.preview.createLink, { businessId: ids.biz, userId: ids.user, postId: ids.post });
    expect((await t.query(api.preview.get, { token }))?.title).toBe("Reel teste");
    expect(await t.query(api.preview.get, { token: "0".repeat(40) })).toBeNull();
    await t.run(async (ctx) => {
      const link = await ctx.db.query("previewLinks").first();
      await ctx.db.patch(link!._id, { expiresAt: Date.now() - 1 });
    });
    expect(await t.query(api.preview.get, { token })).toBeNull();
    await expect(t.mutation(api.preview.uploadUrl, { token })).rejects.toThrow(/expirou/);
  });

  it("teto de envios por link", async () => {
    const { t, ids } = await setup();
    const token = await t.mutation(internal.preview.createLink, { businessId: ids.biz, userId: ids.user, postId: ids.post });
    for (let i = 0; i < 4; i++) await t.mutation(api.preview.uploadUrl, { token });
    await expect(t.mutation(api.preview.uploadUrl, { token })).rejects.toThrow(/demais/);
  });
});
