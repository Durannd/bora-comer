// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA-T8 (L20): no chat do site, aprovar um Reel sem vídeo oferece o cartão "Gerar o vídeo e aprovar" (o
// aprovar gera o MP4 no servidor e agenda, igual ao botão de Posts) em vez de só explicar.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
      isDemo: false,
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now });
    // Com Instagram conectado (sem ele, o post aprovado vai para o dono postar).
    await ctx.db.insert("integrations", { businessId, provider: "instagram", cipherText: "x", config: { igUserId: "1" }, status: "ok", updatedAt: now });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId: owner, title: "t", createdAt: now, updatedAt: now });
    const mediaId = await ctx.db.insert("media", {
      businessId,
      filename: "a.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const reelId = await ctx.db.insert("posts", {
      businessId,
      origin: "manual",
      title: "Bastidores da chapa",
      format: "reel",
      hook: "Chapa quente",
      takes: [{ mediaId, start: 0, end: 3, overlay: "Smash" }],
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
    return { threadId, reelId };
  });
  return { t, ids };
}

describe("L20 · Reel sem vídeo no chat do site", () => {
  beforeEach(() => {
    process.env.RENDER_API_URL = "https://render.teste/api/render";
    process.env.RENDER_SECRET = "segredo";
  });
  afterEach(() => {
    delete process.env.RENDER_API_URL;
    delete process.env.RENDER_SECRET;
  });

  it("sem gerar_video a proposta explica (o canal manda a prévia); com ele vira 'Gerar o vídeo e aprovar' e o clique aceita", async () => {
    const { t, ids } = await setup();
    const propose = (args: Record<string, unknown>) =>
      t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool: "aprovar_post", args: JSON.stringify(args) });
    expect(await propose({ post_id: ids.reelId })).toMatchObject({ erro: expect.stringMatching(/^o vídeo do Reel ainda não foi gerado/) });
    const card = await propose({ post_id: ids.reelId, gerar_video: true });
    expect(card).toMatchObject({ label: expect.stringMatching(/^Gerar o vídeo e aprovar “Bastidores da chapa”: quando publicar\?/) });
    if (!("args" in card)) throw new Error("sem cartão");
    expect(card.args).toMatchObject({ gerar_video: true });
    const again = await propose(card.args);
    expect(again).toMatchObject({ label: (card as { label: string }).label });
  });

  it("sem o render do servidor continua a explicação (não há como gerar pelo chat)", async () => {
    const { t, ids } = await setup();
    delete process.env.RENDER_API_URL;
    delete process.env.RENDER_SECRET;
    const out = await t.query(internal.copilot.proposeWrite, {
      threadId: ids.threadId,
      tool: "aprovar_post",
      args: JSON.stringify({ post_id: ids.reelId, gerar_video: true }),
    });
    expect(out).toMatchObject({ erro: expect.stringMatching(/Gerar vídeo/) });
  });
});
