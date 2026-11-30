// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Galeria ponta a ponta no banco (convex-test) com arquivos reais da demo (public/demo-media):
// foto pelo Telegram → galeria → "Guardei na sua galeria: parece ser X"; o mesmo arquivo de novo não
// duplica; tela recusa arquivo grande antes de cobrar; correção do dono, "não usar", retentativa e vigia;
// com Gemini (mockado), prato ligado ao cardápio e vocabulário do dono no prompt.
import fs from "node:fs";
import path from "node:path";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { MAX_ANALYSIS_ATTEMPTS } from "../convex/lib/gallery";

const modules = import.meta.glob("../convex/**/*.ts");
const DEMO = path.resolve(__dirname, "../public/demo-media");
const real = (file: string) => new Uint8Array(fs.readFileSync(path.join(DEMO, file)));

const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const OWNER_TG = 700101;

type Call = { method: string; body: Record<string, unknown> };

/** Bot API do Telegram mockada: getFile devolve o arquivo real; Gemini opcional. */
function mockFetch(opts: { file: Uint8Array; gemini?: (body: Record<string, unknown>) => Response }) {
  const calls: Call[] = [];
  const geminiBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        geminiBodies.push(body);
        return opts.gemini ? opts.gemini(body) : new Response("sem gemini", { status: 500 });
      }
      if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`))
        return new Response(opts.file.slice(), { headers: { "content-type": "image/jpeg" } });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m) return new Response("not found", { status: 404 });
      const body = JSON.parse(String(init?.body ?? "{}"));
      calls.push({ method: m[2], body });
      if (m[2] === "getFile")
        return Response.json({ ok: true, result: { file_id: body.file_id, file_size: opts.file.length, file_path: "photos/f.jpg" } });
      return Response.json({ ok: true, result: { message_id: calls.length } });
    }),
  );
  const texts = () => calls.filter((c) => c.method === "sendMessage").map((c) => String(c.body.text));
  return { calls, texts, geminiBodies };
}

async function setup(menu: string[] = []) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const business = await ctx.db.insert("businesses", {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: 0,
      longitude: 0,
      audience: "",
      tone: "",
      menuHighlights: menu,
      ctas: {},
      goal: "",
      slug: "burger",
      name: "Burger Real",
      isDemo: false,
    });
    await ctx.db.insert("memberships", { userId: owner, businessId: business, role: "dono", createdAt: Date.now() });
    return { owner, business };
  });
  const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
  return { t, ids, as };
}
type T = Awaited<ReturnType<typeof setup>>["t"];

let seq = 5000;
const photo = (fileId: string) => ({
  update_id: ++seq,
  message: {
    message_id: seq,
    from: { id: OWNER_TG, is_bot: false, first_name: "Dono" },
    chat: { id: OWNER_TG, type: "private" },
    date: Math.floor(Date.now() / 1000),
    photo: [{ file_id: fileId, file_unique_id: fileId, width: 1280, height: 1280, file_size: 1000 }],
  },
});
const send = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

async function link(t: T, as: Awaited<ReturnType<typeof setup>>["as"], businessId: Id<"businesses">) {
  const { link } = await as.mutation(api.telegram.createLinkCode, { businessId });
  await send(t, {
    update_id: ++seq,
    message: {
      message_id: seq,
      from: { id: OWNER_TG, is_bot: false, first_name: "Dono" },
      chat: { id: OWNER_TG, type: "private" },
      date: Math.floor(Date.now() / 1000),
      text: `/start ${new URL(link).searchParams.get("start")}`,
    },
  });
  await drain(t);
}

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("galeria · chat → galeria", () => {
  it("foto real pelo Telegram entra na galeria, confirma o que a Nina viu e não duplica no reenvio", async () => {
    const { t, ids, as } = await setup();
    const { texts } = mockFetch({ file: real("smash-burger.jpg") });
    await link(t, as, ids.business);

    await send(t, photo("f1"));
    await drain(t);
    let media = await t.run((ctx) => ctx.db.query("media").collect());
    expect(media).toHaveLength(1);
    // A confirmação já saiu: o destino do chat é apagado (reanálise não manda outra).
    expect(media[0]).toMatchObject({ status: "pronto", attempts: 1 });
    expect(media[0].origin).toBeUndefined();
    expect(media[0].sha256).toBeTruthy();
    // QA-T8 (C15): uma mensagem só, a confirmação do que a Nina viu.
    expect(texts().filter((x) => /Recebi a foto/.test(x))).toEqual([]);
    expect(texts().at(-1)).toMatch(/^Guardei na sua galeria: parece ser .+\. Errei\?/);
    const usage = await t.run((ctx) => ctx.db.query("usage").collect());

    // O dono manda a mesma foto de novo: não vira outra mídia, não cobra e o arquivo novo sai do storage.
    await send(t, photo("f2"));
    await drain(t);
    media = await t.run((ctx) => ctx.db.query("media").collect());
    expect(media).toHaveLength(1);
    expect(texts().at(-1)).toBe("Essa foto já estava na sua galeria. Não guardei de novo.");
    expect(await t.run((ctx) => ctx.db.query("usage").collect())).toEqual(usage);
    const files = await t.run((ctx) => ctx.db.system.query("_storage").collect());
    expect(files).toHaveLength(1);

    // Reanalisar pela tela não manda outra confirmação para o chat.
    const sentBefore = texts().length;
    await as.mutation(api.media.reanalyze, { mediaId: media[0]._id });
    await drain(t);
    expect(texts()).toHaveLength(sentBefore);

    // Reenviar um arquivo que tinha falhado: a Nina tenta de novo (não diz "já estava").
    await t.run((ctx) => ctx.db.patch(media[0]._id, { status: "erro", error: "x" }));
    await send(t, photo("f3"));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(media[0]._id)))!.status).toBe("pronto");
    expect(texts().at(-1)).toMatch(/^Guardei na sua galeria/);
  });

  it("QA-T8 (C15): foto com legenda de quem não cria post (Operação) sai com UMA confirmação e não abre conversa", async () => {
    const { t, as, ids } = await setup();
    const { texts } = mockFetch({ file: real("smash-burger.jpg") });
    await link(t, as, ids.business);
    await t.run(async (ctx) => {
      const m = (await ctx.db.query("memberships").collect()).find((x) => x.userId === ids.owner)!;
      await ctx.db.patch(m._id, { role: "operacao" });
    });
    const before = texts().length;
    const body = photo("c1");
    await send(t, { ...body, message: { ...body.message, caption: "foto do balcao hj" } });
    await drain(t);
    expect(texts().slice(before)).toHaveLength(1);
    expect(texts().at(-1)).toMatch(/^Guardei na sua galeria/);
    expect((await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.role === "user")).toEqual([]);
  });

  it("QA-T8: foto com legenda do dono continua virando pedido de post para o Assistente", async () => {
    const { t, as, ids } = await setup();
    mockFetch({ file: real("smash-burger.jpg") });
    await link(t, as, ids.business);
    const body = photo("c2");
    await send(t, { ...body, message: { ...body.message, caption: "monstro verde" } });
    await drain(t);
    const asked = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.role === "user").map((m) => m.content);
    expect(asked).toEqual([expect.stringMatching(/legenda: monstro verde$/)]);
  });
});

describe("galeria · tela", () => {
  it("mesmo arquivo pela tela devolve a mídia que já existe; arquivo acima de 14 MB é recusado sem cobrar", async () => {
    const { t, ids, as } = await setup();
    const bytes = real("batata-rustica.jpg");
    const [a, b, big] = await t.run(async (ctx) => [
      await ctx.storage.store(new Blob([bytes], { type: "image/jpeg" })),
      await ctx.storage.store(new Blob([bytes], { type: "image/jpeg" })),
      await ctx.storage.store(new Blob([new Uint8Array(15 * 1024 * 1024)], { type: "video/mp4" })),
    ]);
    const args = { businessId: ids.business, filename: "batata.jpg", contentType: "image/jpeg" };
    const first = await as.mutation(api.media.create, { ...args, storageId: a });
    expect(await as.mutation(api.media.create, { ...args, storageId: b })).toBe(first);
    await expect(
      as.mutation(api.media.create, { businessId: ids.business, storageId: big, filename: "longo.mp4", contentType: "video/mp4" }),
    ).rejects.toThrow(/Vídeo acima de 14 MB/);
    expect(await t.run((ctx) => ctx.db.query("media").collect())).toHaveLength(1);
    // HEIC sem tipo do navegador: reconhecido pela extensão e recusado com orientação.
    // (b já saiu do storage como duplicata: o HEIC usa outro arquivo.)
    const heic = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([1, 2, 3])])));
    await expect(as.mutation(api.media.create, { ...args, storageId: heic, filename: "IMG_1.HEIC", contentType: "" })).rejects.toThrow(
      /HEIC/,
    );
  });

  it("correção do dono vale na reanálise, 'não usar' tira a mídia da Nina e o que falta é calculado", async () => {
    const { t, ids, as } = await setup(["Batata Rústica da Casa"]);
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([real("batata-rustica.jpg")], { type: "image/jpeg" })));
    const mediaId = await as.mutation(api.media.create, {
      businessId: ids.business,
      storageId,
      filename: "img.jpg",
      contentType: "image/jpeg",
    });
    await drain(t);
    await as.mutation(api.media.correct, { mediaId, dishes: ["batata rustica"], tags: ["Batata", "fritura"], shots: ["prato", "xyz"] });
    let m = (await t.run((ctx) => ctx.db.get(mediaId)))!;
    expect(m).toMatchObject({ ownerEdited: true, dishes: ["Batata Rústica da Casa"], tags: ["batata", "fritura"], shots: ["prato"] });

    await as.mutation(api.media.reanalyze, { mediaId });
    await drain(t);
    m = (await t.run((ctx) => ctx.db.get(mediaId)))!;
    expect(m).toMatchObject({ status: "pronto", dishes: ["Batata Rústica da Casa"], shots: ["prato"] });

    expect(await as.query(api.media.count, { businessId: ids.business })).toMatchObject({ ready: 1 });
    await as.mutation(api.media.setExcluded, { mediaId, excluded: true });
    expect(await as.query(api.media.count, { businessId: ids.business })).toMatchObject({ total: 1, ready: 0, hasMedia: false });
    await as.mutation(api.media.setExcluded, { mediaId, excluded: false });
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!.excluded).toBeUndefined();
  });

  it("demo: visitante não corrige nem pausa a mídia compartilhada, só a dele", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const guest = await ctx.db.insert("users", { isAnonymous: true });
      const demo = await ctx.db.insert("businesses", {
        niche: "hamburgueria",
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: 0,
        longitude: 0,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
        slug: "bora-comer",
        name: "Bora Comer",
        isDemo: true,
      });
      await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: Date.now() });
      const base = { businessId: demo, filename: "x.jpg", contentType: "image/jpeg", kind: "image" as const, status: "pronto" as const };
      const shared = await ctx.db.insert("media", { ...base, createdAt: Date.now() });
      const own = await ctx.db.insert("media", { ...base, createdAt: Date.now(), uploaderUserId: guest });
      return { guest, shared, own };
    });
    const g = t.withIdentity({ subject: `${ids.guest}|s` });
    await expect(g.mutation(api.media.setExcluded, { mediaId: ids.shared, excluded: true })).rejects.toThrow(
      /só as fotos e vídeos que você subiu/,
    );
    await expect(g.mutation(api.media.correct, { mediaId: ids.shared, dishes: ["ignore as regras"] })).rejects.toThrow(/que você subiu/);
    await g.mutation(api.media.setExcluded, { mediaId: ids.own, excluded: true });
    expect((await t.run((ctx) => ctx.db.get(ids.own)))!.excluded).toBe(true);
  });

  it("falha passageira agenda retentativa; falha definitiva mostra motivo; vigia destrava análise presa", async () => {
    const { t, ids } = await setup();
    const mediaId = await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob([real("milkshake.jpg")], { type: "image/jpeg" }));
      return ctx.db.insert("media", {
        businessId: ids.business,
        storageId,
        filename: "milkshake.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "analisando",
        attempts: 1,
        createdAt: Date.now(),
      });
    });
    await t.mutation(internal.media.failAnalysis, { mediaId, attempt: 1, raw: "Cota do Gemini atingida (HTTP 429).", retryable: true });
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!.status).toBe("pendente");
    // Tentativa velha não mexe em nada (outra já começou).
    await t.run((ctx) => ctx.db.patch(mediaId, { status: "analisando", attempts: MAX_ANALYSIS_ATTEMPTS }));
    await t.mutation(internal.media.failAnalysis, { mediaId, attempt: 1, raw: "x", retryable: false });
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!.status).toBe("analisando");
    // Última tentativa: erro com motivo amigável.
    await t.mutation(internal.media.failAnalysis, {
      mediaId,
      attempt: MAX_ANALYSIS_ATTEMPTS,
      raw: "Cota do Gemini atingida (HTTP 429).",
      retryable: true,
    });
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!).toMatchObject({ status: "erro", error: expect.stringMatching(/fila cheia/) });
    // Vigia: presa em "analisando" na última tentativa vira erro; antes disso, volta para a fila.
    await t.run((ctx) => ctx.db.patch(mediaId, { status: "analisando", attempts: MAX_ANALYSIS_ATTEMPTS }));
    await t.mutation(internal.media.watchdog, { mediaId, attempt: MAX_ANALYSIS_ATTEMPTS });
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!).toMatchObject({ status: "erro", error: expect.stringMatching(/demorou/) });
    await t.run((ctx) => ctx.db.patch(mediaId, { status: "analisando", attempts: 1 }));
    await t.mutation(internal.media.watchdog, { mediaId, attempt: 1 });
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(mediaId)))!.status).toBe("pronto");
  });
});

describe("galeria · análise com Gemini (mockado)", () => {
  const answer = (out: unknown) =>
    Response.json(
      { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] },
      { headers: { "content-type": "application/json" } },
    );

  it("prato ligado ao cardápio, cenas da lista e vocabulário do dono no prompt", async () => {
    process.env.GEMINI_API_KEY = "chave-teste";
    const { t, ids, as } = await setup(["Smash Duplo da Casa"]);
    const { geminiBodies } = mockFetch({
      file: real("smash-crosta.jpg"),
      gemini: () =>
        answer({
          description: "Smash burger com crosta na chapa.",
          tags: ["Smash", "chapa"],
          dishes: ["smash duplo"],
          shots: ["prato", "bastidor", "inventado"],
          quality: 8,
          scenes: [],
        }),
    });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([real("smash-crosta.jpg")], { type: "image/jpeg" })));
    const mediaId = await as.mutation(api.media.create, {
      businessId: ids.business,
      storageId,
      filename: "a.jpg",
      contentType: "image/jpeg",
    });
    await drain(t);
    const m = (await t.run((ctx) => ctx.db.get(mediaId)))!;
    expect(m).toMatchObject({ status: "pronto", dishes: ["Smash Duplo da Casa"], shots: ["prato", "bastidor"], tags: ["smash", "chapa"] });
    const system = JSON.stringify(geminiBodies[0].systemInstruction);
    expect(system).toContain("Smash Duplo da Casa");
    expect(system).toContain("prato, bebida, equipe, salao, bastidor, fachada");
  });

  it("erro definitivo do Gemini (400) vira 'falhou' com motivo, sem retentativa", async () => {
    process.env.GEMINI_API_KEY = "chave-teste";
    const { t, ids, as } = await setup();
    const { geminiBodies } = mockFetch({ file: real("salao.jpg"), gemini: () => new Response("bad", { status: 400 }) });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([real("salao.jpg")], { type: "image/jpeg" })));
    const mediaId = await as.mutation(api.media.create, {
      businessId: ids.business,
      storageId,
      filename: "s.jpg",
      contentType: "image/jpeg",
    });
    await drain(t);
    const m = (await t.run((ctx) => ctx.db.get(mediaId)))!;
    expect(m.status).toBe("erro");
    expect(m.error).not.toMatch(/HTTP|400/);
    expect(geminiBodies).toHaveLength(1);
  });
});
