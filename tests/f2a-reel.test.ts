// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// F2a (QA L20): aprovar um Reel sem vídeo gera o MP4 no servidor e agenda; a publicação espera o render.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import schema from "../convex/schema";
import { approvePost } from "../convex/posts";

const modules = import.meta.glob("../convex/**/*.ts");

describe("Reel sem vídeo (L20)", () => {
  beforeEach(() => {
    process.env.RENDER_API_URL = "https://render.teste/api/render";
    process.env.RENDER_SECRET = "segredo";
    delete process.env.SHOTSTACK_API_KEY;
  });
  afterEach(() => {
    delete process.env.RENDER_API_URL;
    delete process.env.RENDER_SECRET;
  });

  it("aprovar agenda e põe o MP4 do servidor na fila (sem recusa depois)", async () => {
    const t = convexTest(schema, modules);
    const out = await t.run(async (ctx) => {
      const { seedDemo } = await import("../convex/seed");
      const businessId = await seedDemo(ctx);
      const media = await ctx.db.query("media").first();
      const now = Date.now();
      const postId = await ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Reel novo",
        format: "reel",
        hook: "Smash na chapa",
        takes: [{ mediaId: media!._id, start: 0, end: 3, overlay: "Smash" }],
        caption: "Smash na chapa. Chama no WhatsApp!",
        hashtags: [],
        cta: { channel: "whatsapp", text: "Chama no WhatsApp" },
        audio: { kind: "original", name: "chapa" },
        scheduledFor: now + 2 * 86400000,
        rationale: "teste",
        status: "aprovacao",
        render: { status: "preview" },
        createdAt: now,
      });
      await approvePost(ctx, (await ctx.db.get(postId))!, { at: now + 86400000 });
      const post = await ctx.db.get(postId);
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      return { post, jobs: jobs.map((j) => j.name) };
    });
    expect(out.post?.status).toBe("agendado");
    expect(out.post?.serverRender?.status).toBe("fila");
    expect(out.jobs.some((n) => n.includes("requestReelRender"))).toBe(true);
    expect(out.jobs.some((n) => n.includes("posts") && n.includes("publish"))).toBe(true);
  });
});
