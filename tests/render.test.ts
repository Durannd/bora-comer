// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Render no servidor ponta a ponta no banco (convex-test), com a rota do Next mockada no fetch:
// sem configuração cai no /previa; carrossel da Nina ganha slides derivados + JPEGs; Reel acompanha o
// job e grava o MP4 no mesmo campo do navegador; falha tenta 1x de novo e depois fica em "erro".
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const BASE = "https://app.teste/api/render";
type T = ReturnType<typeof convexTest>;

async function setup(format: "reel" | "carrossel") {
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
      ctas: { instagram: "@negociox" },
      goal: "",
    });
    const storageId = await ctx.storage.store(new Blob(["foto"], { type: "image/jpeg" }));
    const mediaIds = [];
    for (let i = 0; i < 2; i++)
      mediaIds.push(
        await ctx.db.insert("media", { businessId: biz, storageId, filename: `f${i}.jpg`, contentType: "image/jpeg", kind: "image", status: "pronto", createdAt: now }),
      );
    const post = await ctx.db.insert("posts", {
      businessId: biz,
      origin: "manual",
      title: "Post",
      format,
      hook: "Gancho do dia",
      takes: mediaIds.map((mediaId, i) => ({ mediaId, start: 0, end: 2, overlay: i ? "Texto do corte" : "" })),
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
    return { biz, post };
  });
  return { t, ids };
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;
function mockFetch(handler: Handler) {
  const calls: Array<{ url: string; body?: unknown }> = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return handler(url, init);
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());
const postOf = (t: T, id: Id<"posts">) => t.run(async (ctx) => (await ctx.db.get(id)) as Doc<"posts">);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("RENDER_API_URL", BASE);
  vi.stubEnv("RENDER_SECRET", "segredo");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("render no servidor", () => {
  it("sem configuração devolve fallback para o /previa (sem lançar)", async () => {
    vi.stubEnv("RENDER_SECRET", "");
    const { t, ids } = await setup("reel");
    expect(await t.action(internal.render.requestRenderForPost, { postId: ids.post })).toEqual({
      ok: false,
      fallback: "previa",
      reason: expect.stringContaining("não configurado"),
    });
  });

  it("rota sem snapshot (503) também cai no /previa e nada muda no post", async () => {
    mockFetch(() => Response.json({ ok: false, error: "snapshot do render ausente" }, { status: 503 }));
    const { t, ids } = await setup("reel");
    const r = await t.action(internal.render.requestRenderForPost, { postId: ids.post });
    expect(r).toMatchObject({ ok: false, fallback: "previa", reason: expect.stringContaining("snapshot") });
    expect((await postOf(t, ids.post)).serverRender).toBeUndefined();
  });

  it("post já publicado: fallback com o motivo limpo (sem 'Uncaught' nem stack)", async () => {
    mockFetch(() => Response.json({ ok: true }));
    const { t, ids } = await setup("carrossel");
    await t.run((ctx) => ctx.db.patch(ids.post, { status: "publicado" }));
    expect(await t.action(internal.render.requestRenderForPost, { postId: ids.post })).toEqual({
      ok: false,
      fallback: "previa",
      reason: "Este post já saiu da fila.",
    });
  });

  it("publicação que esperava o vídeo sai assim que ele fica pronto, num disparo só", async () => {
    const { t, ids } = await setup("reel");
    const agora = Date.now();
    await t.run((ctx) =>
      ctx.db.patch(ids.post, { status: "publicando", serverRender: { kind: "reel", status: "renderizando", attempts: 1, startedAt: agora } }),
    );
    const pedido = { postId: ids.post, manual: true, expectedAt: agora };
    await t.mutation(internal.posts.aguardarRender, pedido);
    const pendentes = () =>
      t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((f) => f.state.kind === "pending" && f.name.includes("publish")));
    expect((await pendentes())[0].scheduledTime).toBeGreaterThanOrEqual(agora + 60_000);

    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" })));
    await t.mutation(internal.render.finishReel, { postId: ids.post, storageId });
    const depois = await pendentes();
    expect(depois).toHaveLength(1);
    expect(depois[0].args).toEqual([pedido]);
    expect(depois[0].scheduledTime).toBeLessThan(agora + 1_000);
    expect((await postOf(t, ids.post)).publishRetryId).toBeUndefined();
  });

  it("Reel sem nenhuma mídia com endereço público: vai para erro (com 1 retentativa), sem chamar o render", async () => {
    const calls = mockFetch(() => Response.json({ ok: true }));
    const { t, ids } = await setup("reel");
    await t.run(async (ctx) => {
      for (const m of await ctx.db.query("media").collect()) await ctx.db.delete(m._id);
    });
    expect(await t.action(internal.render.requestRenderForPost, { postId: ids.post })).toMatchObject({ ok: true, kind: "reel" });
    await drain(t);
    const post = await postOf(t, ids.post);
    expect(post.serverRender).toMatchObject({ status: "erro", error: expect.stringContaining("mídia com endereço público") });
    expect(calls.filter((c) => c.body)).toEqual([]);
  });

  it("carrossel da Nina: deriva os slides com o texto e grava um JPEG por slide", async () => {
    const calls = mockFetch((url, init) => {
      if (url === BASE && (!init?.method || init.method === "GET")) return Response.json({ ok: true });
      if (url === BASE && init?.method === "POST") return Response.json({ status: "pronto", urls: ["https://blob/1.jpg", "https://blob/2.jpg", "https://blob/3.jpg"] });
      if (url.startsWith("https://blob/")) return new Response(new Blob(["jpeg"], { type: "image/jpeg" }));
      return new Response("?", { status: 404 });
    });
    const { t, ids } = await setup("carrossel");
    expect(await t.action(internal.render.requestRenderForPost, { postId: ids.post })).toEqual({ ok: true, kind: "slides", status: "fila" });
    await drain(t);
    const post = await postOf(t, ids.post);
    // Capa (gancho + "arrasta"), corte numerado e o slide final com a chamada.
    const texts = post.slides!.map((s) => s.layers.flatMap((l) => ("text" in l ? [l.text.replace(/\n/g, " ")] : [])));
    expect(texts).toEqual([["Gancho do dia", "Arrasta pro lado →"], ["Texto do corte", "2/3"], ["Peça", "Salva este post pra não esquecer", "3/3"]]);
    expect(post.slideImages).toHaveLength(3);
    expect(post.serverRender).toMatchObject({ kind: "slides", status: "pronto", attempts: 1 });
    const sent = calls.find((c) => c.body)?.body as { kind: string; inputProps: { slides: unknown[]; media: Record<string, { url: string }> } };
    expect(sent.kind).toBe("slides");
    expect(Object.values(sent.inputProps.media).every((m) => m.url.startsWith("http"))).toBe(true);
  });

  it("Reel: dispara, acompanha o job e grava o MP4 no render do post", async () => {
    let polls = 0;
    const calls = mockFetch((url, init) => {
      if (url === BASE && init?.method === "GET") return Response.json({ ok: true });
      if (url === BASE && init?.method === "POST") return Response.json({ id: "job1", status: "renderizando" });
      if (url === `${BASE}/job1`)
        return Response.json(++polls < 3 ? { status: "renderizando", progress: 0.4 } : { status: "pronto", progress: 1, url: "https://blob/r.mp4", size: 4 });
      if (url === "https://blob/r.mp4") return new Response(new Blob(["mp4"], { type: "application/octet-stream" }));
      return new Response("?", { status: 404 });
    });
    const { t, ids } = await setup("reel");
    await t.run((ctx) =>
      ctx.db.insert("socialSnapshots", {
        businessId: ids.biz,
        at: Date.now(),
        username: "conta.conectada",
        followers: 10,
        reach: 20,
        engaged: 3,
        interactions: 4,
        accountInsightsOk: true,
        mediaAnalyzed: 1,
        byFormat: {
          reel: { count: 0, avgReach: 0, avgInteractions: 0 },
          carrossel: { count: 0, avgReach: 0, avgInteractions: 0 },
          foto: { count: 0, avgReach: 0, avgInteractions: 0 },
        },
        byHour: [],
        topMedia: [],
      }),
    );
    await t.action(internal.render.requestRenderForPost, { postId: ids.post });
    await drain(t);
    const post = await postOf(t, ids.post);
    expect(post.render.status).toBe("pronto");
    expect(post.render.url).toBeTruthy();
    expect(post.serverRender).toMatchObject({ kind: "reel", status: "pronto", progress: 1 });
    const body = calls.find((c) => c.body)?.body as { inputProps: { hook: string; cta: string; handle: string; takes: unknown[] } };
    expect(body.inputProps).toMatchObject({ hook: "Gancho do dia", cta: "Peça", handle: "@conta.conectada" });
    expect(body.inputProps.takes).toHaveLength(2);
  });

  it("Reel antigo com personagem: continua no preview e no vídeo com a flag desligada", async () => {
    vi.stubEnv("APP_URL", "https://boca.teste");
    const calls = mockFetch((_url, init) => Response.json(init?.method === "POST" ? { id: "job1", status: "renderizando" } : { ok: true }));
    const { t, ids } = await setup("reel");
    const dono = await t.run(async (ctx) => {
      const characterId = await ctx.db.insert("characters", { businessId: ids.biz, config: { name: "Seu Bora", thumbnailUrl: "/characters/thumbs/seu-bora.png" }, active: true, updatedAt: 1 });
      await ctx.db.patch(ids.post, { characterScript: { characterId, reason: "Abre o vídeo.", lines: [{ slot: "gancho", text: "Hoje tem smash!", expression: "feliz" }] } });
      const userId = await ctx.db.insert("users", { email: "dona@exemplo.com" });
      await ctx.db.insert("memberships", { userId, businessId: ids.biz, role: "dono", createdAt: 1 });
      return userId;
    });
    const extras = await t.withIdentity({ subject: `${dono}|sessao` }).query(api.nina.reelExtras, { businessId: ids.biz, postId: ids.post });
    expect(extras.character).toMatchObject({ name: "Seu Bora", lines: [{ text: "Hoje tem smash!" }] });
    await t.action(internal.render.requestReelRender, { postId: ids.post });
    const body = calls.find((c) => c.body)?.body as { inputProps: { character?: unknown } };
    expect(body.inputProps.character).toMatchObject({ name: "Seu Bora", lines: [{ text: "Hoje tem smash!" }] });
  });

  it("falha tenta uma vez de novo e depois fica em erro", async () => {
    let posts = 0;
    mockFetch((url, init) => {
      if (url === BASE && init?.method === "GET") return Response.json({ ok: true });
      if (url === BASE && init?.method === "POST") {
        posts++;
        return Response.json({ error: "sandbox caiu" }, { status: 502 });
      }
      return new Response("?", { status: 404 });
    });
    const { t, ids } = await setup("reel");
    await t.action(internal.render.requestRenderForPost, { postId: ids.post });
    await drain(t);
    expect(posts).toBe(2);
    expect((await postOf(t, ids.post)).serverRender).toMatchObject({ status: "erro", attempts: 2, error: "sandbox caiu" });
  });
});
