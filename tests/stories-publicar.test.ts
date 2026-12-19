// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// O story só sai se o dono aprovou vendo, só depois do post, uma vez só, e nada nele mexe no post.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { cipherContext } from "../convex/integrations";
import { encryptSecret } from "../convex/lib/crypto";
import { parseReplyId } from "../convex/lib/whatsapp";
import { storyContext } from "../convex/stories";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const DONA = "910001";
// Quarta, 20h05: dentro da janela de stories do restaurante.
const NOW = Date.parse("2026-12-16T20:05:00-03:00");
const ENV = { ...process.env };
const KEY = btoa("k".repeat(32));

type Call = { path: string; body: Record<string, unknown> };
let graph: Call[] = [];
let sent: Array<{ text: string; buttons: Array<{ id: string; title: string }> }> = [];
let storyFails: (call: Call) => Response | null = () => null;
let status: () => string = () => "FINISHED";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  graph = [];
  sent = [];
  storyFails = () => null;
  status = () => "FINISHED";
  Object.assign(process.env, {
    INTEGRATIONS_KEY: KEY, TELEGRAM_BOT_TOKEN: "123456:token-de-teste_TG", TELEGRAM_WEBHOOK_SECRET: "segredo_de-teste-42", TELEGRAM_BOT_USERNAME: "@BocaTesteBot",
    SITE_URL: "https://ravi.teste", APP_URL: "https://ravi.teste", RENDER_SECRET: "segredo-de-teste",
  });
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_VERTEX_KEY;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      if (url.startsWith("https://api.telegram.org/")) {
        const rows = (body.reply_markup?.inline_keyboard ?? []) as Array<Array<{ callback_data?: string; text: string }>>;
        sent.push({ text: String(body.text ?? body.caption ?? ""), buttons: rows.flat().map((b) => ({ id: b.callback_data ?? "", title: b.text })) });
        return Response.json({ ok: true, result: { message_id: sent.length } });
      }
      if (url.includes("ravi.teste/api/render")) {
        graph.push({ path: "render", body });
        return Response.json({ urls: ["https://blob.teste/arte.jpg"] });
      }
      if (url.startsWith("https://blob.teste/")) return new Response("jpg", { headers: { "content-type": "image/jpeg" } });
      if (url.includes("content_publishing_limit")) return Response.json({ data: [{ quota_usage: 1, config: { quota_total: 50 } }] });
      if (url.includes("graph.instagram.com") && init?.method === "POST") {
        const call = { path: url.split("/").pop()!, body };
        graph.push(call);
        const story = body.media_type === "STORIES" || String(body.creation_id ?? "").startsWith("st");
        const bad = story ? storyFails(call) : null;
        if (bad) return bad;
        return Response.json({ id: call.path === "media_publish" ? `pub-${body.creation_id}` : story ? `st${graph.length}` : `feed${graph.length}` });
      }
      if (url.includes("status_code")) return Response.json({ status_code: url.includes("/st") ? status() : "FINISHED" });
      return Response.json({});
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

async function setup(patch: Partial<Doc<"posts">> = {}, business: Partial<Doc<"businesses">> = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = await ctx.db.insert("users", { email: "dona@loja.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "loja", name: "Loja", niche: "restaurante", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: {}, goal: "", isDemo: false, ...business,
    });
    await ctx.db.insert("memberships", { userId: user, businessId, role: "dono", createdAt: NOW, telegramUserId: DONA });
    const secret = await encryptSecret("IGtoken", KEY, cipherContext(businessId, "instagram"));
    await ctx.db.insert("integrations", { businessId, provider: "instagram", ...secret, config: { igUserId: "77" }, status: "ok", updatedAt: NOW });
    const media = await ctx.db.insert("media", { businessId, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", publicPath: "/a.jpg", createdAt: NOW });
    const image = await ctx.storage.store(new Blob(["jpg"], { type: "image/jpeg" }));
    const post = await ctx.db.insert("posts", {
      businessId, origin: "manual", title: "Prato novo", format: "foto", hook: "", takes: [{ mediaId: media, start: 0, end: 3, overlay: "" }],
      caption: "Massa feita em casa.", hashtags: [], cta: { channel: "whatsapp", text: "" }, audio: { kind: "original", name: "" },
      scheduledFor: NOW + 86400000, rationale: "", status: "aprovacao", render: { status: "preview" }, createdAt: NOW,
      slides: [{ mediaId: media, layers: [] }], aspect: "4:5", slideImages: [image], ...patch,
    });
    return { user, business: businessId, post };
  });
  const get = async () => (await t.run((ctx) => ctx.db.get(ids.post)))!;
  // Minuto a minuto: pular o relógio de uma vez dispararia o socorro de 15 minutos com o envio ainda andando.
  const drain = async () => {
    for (let i = 0; i < 90; i++) {
      vi.advanceTimersByTime(60000);
      await t.finishInProgressScheduledFunctions();
    }
  };
  return { t, ids, get, drain, as: t.withIdentity({ subject: `${ids.user}|s` }) };
}
const stories = () => graph.filter((c) => c.body.media_type === "STORIES");
const published = (prefix: string) => graph.filter((c) => c.path === "media_publish" && String(c.body.creation_id).startsWith(prefix));

describe("aprovado com story", () => {
  it("sai depois do post, sem legenda, e o post fica como estava", async () => {
    const { ids, get, drain, as } = await setup();
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "agora", story: true });
    expect((await get()).story).toEqual({ status: "aprovado" });
    await drain();
    const post = await get();
    expect(post).toMatchObject({ status: "publicado", publishMode: "instagram", story: { status: "publicado" } });
    expect(post.igMediaId).toMatch(/^pub-feed/);
    expect(post.story!.image).toBeUndefined();
    expect(stories()).toHaveLength(1);
    expect(stories()[0].body).not.toHaveProperty("caption");
    expect(published("feed")).toHaveLength(1);
    expect(published("st")).toHaveLength(1);
    expect(graph.indexOf(published("feed")[0])).toBeLessThan(graph.indexOf(stories()[0]));
    expect(graph.find((c) => c.path === "render")!.body).toMatchObject({ kind: "slides", inputProps: { aspect: "9:16" } });
  });
  it("Reel: vai o próprio vídeo, sem arte", async () => {
    const { ids, drain, as } = await setup({ format: "reel", slides: undefined, slideImages: undefined, render: { status: "pronto", url: "https://x.teste/v.mp4" } });
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "agora", story: true });
    await drain();
    expect(stories()[0].body).toMatchObject({ video_url: "https://x.teste/v.mp4" });
    expect(graph.some((c) => c.path === "render")).toBe(false);
  });
});

describe("nunca sem o dono ver", () => {
  it("aprovado sem a escolha (tela antiga, post de antes, sozinho): só o post", async () => {
    const { ids, get, drain, as } = await setup();
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "agora" });
    await drain();
    expect(await get()).toMatchObject({ status: "publicado" });
    expect((await get()).story).toBeUndefined();
    expect(stories()).toHaveLength(0);
  });
  it("chave desligada em Ajustes: não oferece nem publica, mesmo já aprovado", async () => {
    const off = await setup({}, { publishStories: false });
    expect((await off.as.query(api.posts.approvalOptions, { postId: off.ids.post })).story).toBeNull();
    await off.as.mutation(api.posts.approveWith, { postId: off.ids.post, quando: "agora", story: true });
    expect((await off.get()).story).toBeUndefined();
    const later = await setup();
    await later.as.mutation(api.posts.approveWith, { postId: later.ids.post, quando: "agora", story: true });
    await later.as.mutation(api.stories.setEnabled, { businessId: later.ids.business, enabled: false });
    await later.drain();
    expect(await later.get()).toMatchObject({ status: "publicado", story: { status: "nao", motivo: "os stories estão desligados em Ajustes" } });
    expect(stories()).toHaveLength(0);
  });
  it("demo não publica story", async () => {
    const { t, ids } = await setup({}, { isDemo: true });
    expect(await t.run(async (ctx) => storyContext(ctx, (await ctx.db.get(ids.post))!, await ctx.db.get(ids.business)))).toBeNull();
  });
  it("dispensado em Posts e desagendado: não sai", async () => {
    const { t, ids, get, drain, as } = await setup();
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: NOW + 3600000, story: true });
    await as.mutation(api.stories.dismiss, { postId: ids.post });
    await as.mutation(api.posts.publishNow, { postId: ids.post });
    await drain();
    expect(await get()).toMatchObject({ status: "publicado", story: { status: "dispensado" } });
    expect(stories()).toHaveLength(0);
    // Reaprovar sem a escolha não herda o story de antes.
    await t.run((ctx) => ctx.db.patch(ids.post, { status: "aprovacao", story: { status: "aprovado" } }));
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "sugerido" });
    expect((await get()).story).toBeUndefined();
  });
  it("plano acabou entre o post e o story: não sai", async () => {
    process.env.ACESSO_EXIGE_PLANO = "1";
    const { t, ids, get, drain } = await setup(
      { status: "publicado", publishMode: "instagram", publishedAt: NOW, story: { status: "aprovado" } },
      { acesso: [{ plano: "basico", ate: NOW - 1 }] },
    );
    await t.mutation(internal.stories.plan, { postId: ids.post });
    await drain();
    expect((await get()).story).toMatchObject({ status: "nao", motivo: expect.stringMatching(/plano/) });
    expect(stories()).toHaveLength(0);
  });
});

describe("falha e duplicidade", () => {
  it("Instagram recusa o story: poucas tentativas, o post segue publicado e não sai de novo", async () => {
    storyFails = () => Response.json({ error: { message: "nope", code: 1 } }, { status: 400 });
    const { ids, get, drain, as } = await setup();
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "agora", story: true });
    await drain();
    expect(await get()).toMatchObject({ status: "publicado", story: { status: "erro", motivo: "o Instagram não aceitou o story desta vez" } });
    expect((await get()).publishBlock).toBeUndefined();
    expect(published("feed")).toHaveLength(1);
    expect(stories().length).toBe(4);
    expect(sent.some((m) => /está no ar, mas o story dele não saiu/.test(m.text))).toBe(true);
  });
  it("resposta perdida depois de publicar: confere e não publica outro", async () => {
    storyFails = (c) => (c.path === "media_publish" ? new Response("x", { status: 500 }) : null);
    status = () => (published("st").length ? "PUBLISHED" : "FINISHED");
    const { ids, get, drain, as } = await setup();
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: "agora", story: true });
    await drain();
    expect((await get()).story).toMatchObject({ status: "publicado" });
    expect(stories()).toHaveLength(1);
    expect(published("st")).toHaveLength(1);
  });
  it("envio que morreu no meio é retomado, não fica preso", async () => {
    const { t, ids, get, drain } = await setup({
      status: "publicado", publishMode: "instagram", publishedAt: NOW, story: { status: "esperando", at: NOW, tries: 0, creationId: "st9", creationAt: NOW },
    });
    await t.mutation(internal.stories.claim, { postId: ids.post, at: NOW });
    await drain();
    expect((await get()).story).toMatchObject({ status: "publicado", mediaId: "pub-st9" });
    expect(stories()).toHaveLength(0);
  });
  it("dois disparos do mesmo story: só um publica; disparo de outra hora não vale", async () => {
    const { t, ids } = await setup({ status: "publicado", publishMode: "instagram", publishedAt: NOW, story: { status: "esperando", at: NOW, tries: 0 } });
    expect(await t.mutation(internal.stories.claim, { postId: ids.post, at: NOW - 5 })).toBeNull();
    expect(await t.mutation(internal.stories.claim, { postId: ids.post, at: NOW })).not.toBeNull();
    expect(await t.mutation(internal.stories.claim, { postId: ids.post, at: NOW })).toBeNull();
  });
});

describe("conversa com o Ravi", () => {
  async function chat(s: Awaited<ReturnType<typeof setup>>, args?: Record<string, unknown>) {
    return s.t.run(async (ctx) => {
      const threadId = await ctx.db.insert("chatThreads", { businessId: s.ids.business, userId: s.ids.user, title: "x", createdAt: NOW, updatedAt: NOW });
      const item = { tool: "aprovar_post", label: "Aprovar", args: JSON.stringify(args ?? {}) };
      const messageId = await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: "Quando?", status: "ok", createdAt: NOW, ...(args ? { pendingAction: item } : {}) });
      return { threadId, messageId };
    });
  }
  it("o cartão mostra o story; “sem story” tira", async () => {
    const s = await setup();
    const { threadId } = await chat(s);
    const propose = (args: object) => s.t.query(internal.copilot.proposeWrite, { threadId, tool: "aprovar_post", args: JSON.stringify({ post_id: s.ids.post, ...args }) });
    const card = await propose({});
    expect(card).toMatchObject({ args: { story: true }, label: expect.stringMatching(/Vai também para os stories/) });
    const without = await propose({ sem_story: true, quando: "agora" });
    expect(without).toMatchObject({ args: { quando: "agora" }, label: expect.not.stringMatching(/stories/) });
    expect((without as { args: object }).args).not.toHaveProperty("story");
  });
  it("confirmar vale o que o cartão dizia: com story, sai; cartão de antes, não", async () => {
    for (const story of [true, undefined]) {
      const s = await setup();
      const { messageId } = await chat(s, { post_id: s.ids.post, ...(story ? { story } : {}) });
      await s.as.mutation(api.copilot.chooseApproval, { messageId, choice: "sugerido" });
      expect(await s.get()).toMatchObject({ status: "agendado" });
      expect((await s.get()).story).toEqual(story ? { status: "aprovado" } : undefined);
    }
  });
});

describe("Telegram", () => {
  const preview = async (s: Awaited<ReturnType<typeof setup>>) => {
    await s.t.action(internal.messaging.sendPostPreview, { businessId: s.ids.business, userId: s.ids.user, postId: s.ids.post, provider: "telegram", to: DONA });
    return sent.find((m) => m.buttons.length)!;
  };
  const tap = (s: Awaited<ReturnType<typeof setup>>, id: string) => {
    const a = parseReplyId(id) as { kind: string; seen?: string };
    return s.t.mutation(internal.messaging.postDecision, {
      provider: "telegram", address: DONA, postId: s.ids.post, decision: "aprovar_post", seen: a.seen, ...(a.kind === "aprovar_com_story" ? { story: true } : {}),
    });
  };
  it("a prévia diz quando e por quê; [Pode] aprova com story e [Pode, sem story] só o post", async () => {
    const s = await setup();
    const m = await preview(s);
    expect(m.text).toMatch(/Vai também para os stories, .+: .+\./);
    expect(m.buttons.map((b) => b.title)).toEqual(["Pode", "Pode, sem story", "Quero mudar"]);
    expect(await tap(s, m.buttons[0].id)).toMatch(/e depois nos stories/);
    expect((await s.get()).story).toEqual({ status: "aprovado" });
    const other = await setup();
    sent = [];
    await tap(other, (await preview(other)).buttons[1].id);
    expect(await other.get()).toMatchObject({ status: "agendado" });
    expect((await other.get()).story).toBeUndefined();
  });
  it("botão de antes desta versão não ganha story", async () => {
    const s = await setup();
    await tap(s, `pub:${s.ids.post}`);
    expect(await s.get()).toMatchObject({ status: "agendado" });
    expect((await s.get()).story).toBeUndefined();
  });
});

describe("teste da equipe pelo terminal", () => {
  const saiu = { status: "publicado" as const, publishMode: "instagram" as const, publishedAt: NOW - 20 * 86400000 };

  it("publica uma vez na conta da equipe, mesmo com o post antigo", async () => {
    const { t, ids, get, drain } = await setup(saiu, { isDemo: true });
    await t.mutation(internal.stories.testNow, { postId: ids.post });
    await drain();
    expect((await get()).story?.status).toBe("publicado");
    expect(stories()).toHaveLength(1);
    expect(await t.mutation(internal.stories.testNow, { postId: ids.post })).toMatch(/já está/);
    expect(published("st")).toHaveLength(1);
  });

  it("nunca publica na conta de um cliente", async () => {
    const { t, ids, get, drain } = await setup(saiu);
    expect(await t.mutation(internal.stories.testNow, { postId: ids.post })).toMatch(/conta da equipe/);
    await drain();
    expect((await get()).story).toBeUndefined();
    expect(graph).toHaveLength(0);
  });
});
