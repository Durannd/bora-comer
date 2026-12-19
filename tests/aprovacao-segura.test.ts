// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// O OK do dono vale só para o que ele viu: vídeo, texto e horário trocados depois pedem OK de novo.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import { shownKey } from "../convex/lib/shownKey";
import { parseReplyId, replyId } from "../convex/lib/whatsapp";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const DONA = "910001";
const NOW = Date.parse("2026-12-16T10:00:00-03:00");
const ENV = { ...process.env };

let sent: Array<{ text: string; buttons: string[] }> = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  sent = [];
  process.env.TELEGRAM_BOT_TOKEN = "123456:token-de-teste_TG";
  process.env.TELEGRAM_WEBHOOK_SECRET = "segredo_de-teste-42";
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.SITE_URL = process.env.APP_URL = "https://ravi.teste";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_VERTEX_KEY;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("content_publishing_limit")) return Response.json({ data: [{ quota_usage: 50, config: { quota_total: 50 } }] });
      if (url.startsWith("https://api.telegram.org/") && typeof init?.body === "string") {
        const body = JSON.parse(init.body);
        const rows = (body.reply_markup?.inline_keyboard ?? []) as Array<Array<{ callback_data?: string }>>;
        sent.push({ text: String(body.text ?? body.caption ?? ""), buttons: rows.flat().flatMap((b) => b.callback_data ?? []) });
      }
      return Response.json({ ok: true, result: { message_id: sent.length } });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

async function setup(patch: Partial<Doc<"posts">> = {}, opts: { role?: "dono" | "convidado"; demo?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = await ctx.db.insert("users", opts.demo ? { isAnonymous: true } : { email: "dona@loja.com" });
    const business = await ctx.db.insert("businesses", {
      slug: "loja", name: "Loja", niche: "bolsas", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: {}, goal: "", isDemo: opts.demo ?? false,
    });
    await ctx.db.insert("memberships", { userId: user, businessId: business, role: opts.role ?? "dono", createdAt: NOW, telegramUserId: DONA });
    const media = await ctx.db.insert("media", {
      businessId: business, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", publicPath: "/a.jpg", createdAt: NOW,
    });
    const post = await ctx.db.insert("posts", {
      businessId: business, origin: "manual", title: "Bolsa azul", format: "foto", hook: "", takes: [{ mediaId: media, start: 0, end: 3, overlay: "" }],
      caption: "Bolsa azul feita à mão.", hashtags: [], cta: { channel: "whatsapp", text: "" }, audio: { kind: "original", name: "" },
      scheduledFor: NOW + 86400000, rationale: "", status: "aprovacao", render: { status: "preview" }, createdAt: NOW, ...patch,
    });
    return { user, business, post };
  });
  const get = async () => (await t.run((ctx) => ctx.db.get(ids.post)))!;
  const drain = () => t.finishAllScheduledFunctions(() => vi.runAllTimers());
  return { t, ids, get, drain, as: t.withIdentity({ subject: `${ids.user}|s` }) };
}
type T = Awaited<ReturnType<typeof setup>>["t"];
const video = (t: T) => t.run((ctx) => ctx.storage.store(new Blob(["mp4"], { type: "video/mp4" })));
const dispatches = (t: T) =>
  t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => j.name.includes("posts") && j.name.endsWith("publish")));

describe("vídeo de post já aprovado", () => {
  const reel = { format: "reel" as const, render: { status: "pronto" as const, url: "https://x/visto.mp4" } };
  it.each(["agendado", "aprovado"] as const)("link de prévia não troca o vídeo (%s)", async (status) => {
    const { t, ids, get } = await setup({ ...reel, status });
    const token = await t.mutation(internal.preview.createLink, { businessId: ids.business, userId: ids.user, postId: ids.post });
    expect((await t.query(api.preview.get, { token }))?.canSendVideo).toBe(false);
    await expect(t.mutation(api.preview.uploadUrl, { token })).rejects.toThrow(/já foi aprovado/);
    await expect(t.mutation(api.preview.saveVideo, { token, storageId: await video(t) })).rejects.toThrow(/já foi aprovado/);
    expect((await get()).render.url).toBe("https://x/visto.mp4");
  });
  it("quem só cria não troca; quem publica e o servidor continuam podendo", async () => {
    const guest = await setup({ ...reel, status: "agendado" }, { role: "convidado", demo: true });
    await expect(guest.as.mutation(api.posts.setVideoRender, { postId: guest.ids.post, storageId: await video(guest.t) })).rejects.toThrow(/já foi aprovado/);
    const owner = await setup({ ...reel, status: "agendado" });
    await owner.as.mutation(api.posts.setVideoRender, { postId: owner.ids.post, storageId: await video(owner.t) });
    expect((await owner.get()).render.url).not.toBe("https://x/visto.mp4");
    const server = await setup({ format: "reel", status: "agendado" });
    await server.t.mutation(internal.render.finishReel, { postId: server.ids.post, storageId: await video(server.t) });
    expect((await server.get()).render.status).toBe("pronto");
  });
});

describe("editar pela conversa um post já aprovado", () => {
  it.each(["agendado", "aprovado"] as const)("%s volta a esperar o OK, e a resposta diz", async (status) => {
    const { t, ids, get } = await setup({ status, ownerChoice: { at: NOW + 86400000, channel: "web" } });
    const said = await t.mutation(internal.copilot.applyRedoScene, { postId: ids.post, onde: "1", texto: "Feita por mim" });
    expect(await get()).toMatchObject({ status: "aprovacao" });
    expect((await get()).ownerChoice).toBeUndefined();
    expect(said).toMatch(/preciso do seu OK de novo/);
  });
});

describe("disparo de publicação", () => {
  it("vale só para o horário que o criou; disparo antigo, sem o horário, segue valendo", async () => {
    const { t, ids, get } = await setup({ status: "agendado", scheduledFor: NOW - 1000 }, { demo: true });
    await t.action(internal.posts.publish, { postId: ids.post, manual: true, expectedAt: NOW - 5000 });
    expect((await get()).status).toBe("agendado");
    await t.action(internal.posts.publish, { postId: ids.post });
    expect((await get()).status).toBe("publicado");
  });
  it("reagendar e publicar agora criam disparos com o horário deles", async () => {
    const { t, ids, get, as } = await setup({ status: "agendado" });
    const at = NOW + 2 * 86400000;
    await as.mutation(api.posts.approveWith, { postId: ids.post, quando: at });
    expect((await dispatches(t)).map((j) => j.args[0])).toEqual([{ postId: ids.post, expectedAt: at }]);
    await as.mutation(api.posts.publishNow, { postId: ids.post });
    expect((await dispatches(t)).at(-1)!.args[0]).toEqual({ postId: ids.post, manual: true, expectedAt: (await get()).scheduledFor });
  });
  it("nova tentativa por limite do Instagram não vira pedido manual", async () => {
    process.env.IG_ACCESS_TOKEN = "IGtoken";
    process.env.IG_USER_ID = "1";
    const scheduledFor = NOW - 1000;
    const { t, ids } = await setup({ format: "reel", render: { status: "pronto", url: "https://x/v.mp4" }, status: "agendado", scheduledFor, ownerChoice: { at: scheduledFor, channel: "web" } }, { demo: true });
    await t.action(internal.posts.publish, { postId: ids.post, expectedAt: scheduledFor });
    const jobs = await dispatches(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args[0]).toEqual({ postId: ids.post, expectedAt: scheduledFor });
  });
});

describe("botão de aprovar", () => {
  const tap = (t: T, postId: Id<"posts">, data: string) => {
    const a = parseReplyId(data);
    return t.mutation(internal.messaging.postDecision, {
      provider: "telegram", address: DONA, postId, decision: "aprovar_post", ...(a && "seen" in a ? { seen: a.seen } : {}),
    });
  };
  it("o id cabe nos 64 bytes do Telegram e volta inteiro", () => {
    const id = replyId({ kind: "aprovar_post", postId: "k".repeat(32), seen: "z".repeat(14) });
    expect(new TextEncoder().encode(id).length).toBeLessThanOrEqual(64);
    expect(parseReplyId(id)).toEqual({ kind: "aprovar_post", postId: "k".repeat(32), seen: "z".repeat(14) });
    expect(parseReplyId("rej:k1:abc")).toBeNull();
  });
  it("texto mudado no site depois da prévia: não aprova, mostra de novo, e o botão novo aprova", async () => {
    const { t, ids, get, drain, as } = await setup();
    const shown = replyId({ kind: "aprovar_post", postId: ids.post, seen: shownKey(await get()) });
    await as.mutation(api.posts.updateDraft, { postId: ids.post, caption: "Bolsa azul por R$ 10." });
    await tap(t, ids.post, shown);
    expect((await get()).status).toBe("aprovacao");
    await drain();
   
    const again = sent.find((m) => m.text.includes("mudou depois que eu te mostrei"))!;
    expect(again.text).toContain("Bolsa azul por R$ 10.");
    const fresh = again.buttons.find((b) => b.startsWith("pub:"))!;
    expect(fresh).not.toBe(shown);
    await as.mutation(api.posts.updateDraft, { postId: ids.post, caption: "Bolsa azul feita à mão, com calma." });
    await tap(t, ids.post, fresh);
    expect((await get()).status).toBe("aprovacao");
    await tap(t, ids.post, replyId({ kind: "aprovar_post", postId: ids.post, seen: shownKey(await get()) }));
    expect((await get()).status).toBe("aprovado");
  });
  it("vídeo trocado também conta como mudança", async () => {
    const base = { title: "a", format: "reel", hook: "", takes: [], caption: "", hashtags: [], cta: { channel: "", text: "" } } as unknown as Doc<"posts">;
    expect(shownKey({ ...base, render: { status: "pronto", url: "a" } })).not.toBe(shownKey({ ...base, render: { status: "pronto", url: "b" } }));
  });
  it("botão antigo, sem o valor: aprova se nunca foi editado; editado, mostra de novo", async () => {
    const same = await setup();
    await tap(same.t, same.ids.post, `pub:${same.ids.post}`);
    expect((await same.get()).status).toBe("aprovado");
    const edited = await setup({ editedAt: NOW });
    await tap(edited.t, edited.ids.post, `pub:${edited.ids.post}`);
    expect((await edited.get()).status).toBe("aprovacao");
  });
  it('"pode" escrito: post mudado depois da última mensagem não é aprovado; depois de mostrar de novo, é', async () => {
    const { t, ids } = await setup({ editedAt: NOW + 1000 });
    await t.run(async (ctx) => {
      const threadId = await ctx.db.insert("chatThreads", { businessId: ids.business, userId: ids.user, title: "x", createdAt: NOW, updatedAt: NOW, lastUserAt: NOW });
      await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: "Olha", status: "ok", createdAt: NOW, noticeKey: `${ids.post}:ok` });
    });
    const who = { provider: "telegram" as const, address: DONA, businessId: ids.business, userId: ids.user, text: "pode" };
    vi.setSystemTime(NOW + 2000);
    const first = await t.query(internal.messaging.postOfTypedOk, who);
    expect(first).toEqual({ postId: ids.post, changed: true });
    await t.mutation(internal.messaging.postDecision, { provider: "telegram", address: DONA, decision: "aprovar_post", ...first! });
    expect(await t.query(internal.messaging.postOfTypedOk, who)).toEqual({ postId: ids.post, changed: false });
  });
});
