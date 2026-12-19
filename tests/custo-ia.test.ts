// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Custo da IA: teto do dia somando todos, crons só para quem usa, atendente da loja dentro do orçamento,
// uma repetição por chamada e rotina sem insistir. Mais: outra conta do Instagram pede OK de novo.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";
import { geminiJson } from "../convex/lib/gemini";
import { consumeBudget, globalDailyCap, tryConsumeBudget } from "../convex/lib/protect";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const ENV = { ...process.env };
const DAY = 86400000;
/** Terça, 15/12/2026, 10h20 em Brasília. */
const TUESDAY = Date.parse("2026-12-15T10:20:00-03:00");
const MONDAY = TUESDAY - DAY;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(TUESDAY);
  process.env.GEMINI_API_KEY = "chave-de-teste";
  for (const k of ["DISABLE_CRONS", "AI_DAILY_CAP", "DAILY_BUDGET_UNITS", "GEMINI_VERTEX_KEY"]) delete process.env[k];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.env = { ...ENV };
});

const world = () => convexTest(schema, modules);
type T = ReturnType<typeof world>;
const business = (t: T, patch: Partial<Doc<"businesses">> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("businesses", {
      slug: "loja", name: "Loja", niche: "bolsas", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: {}, goal: "", isDemo: false, createdAt: TUESDAY - 60 * DAY, ...patch,
    }),
  );
const post = (t: T, businessId: Id<"businesses">, patch: Partial<Doc<"posts">> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("posts", {
      businessId, origin: "manual", title: "Bolsa", format: "foto", hook: "", takes: [], caption: "Bolsa azul.", hashtags: [],
      cta: { channel: "whatsapp", text: "" }, audio: { kind: "original", name: "" }, scheduledFor: TUESDAY + DAY, rationale: "",
      status: "agendado", render: { status: "preview" }, createdAt: TUESDAY - 40 * DAY, ...patch,
    }),
  );
const usage = (t: T) => t.run((ctx) => ctx.db.query("usage").collect());
const own = async (t: T, id: Id<"businesses">) => (await usage(t)).find((u) => u.businessId === id)?.units ?? 0;
const global = async (t: T) => (await usage(t)).filter((u) => u.shard !== undefined).reduce((n, u) => n + u.units, 0);
const scheduled = (t: T, name: string) =>
  t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => j.name === name).map((j) => j.args[0] as { businessId: Id<"businesses"> }));
const charge = (t: T, id: Id<"businesses">, units: number) => t.run((ctx) => consumeBudget(ctx as unknown as MutationCtx, id, units));

describe("teto do dia somando todos os negócios", () => {
  it("padrão 1500; env troca; valor inválido cai no padrão", () => {
    expect(globalDailyCap()).toBe(1500);
    process.env.AI_DAILY_CAP = "200";
    expect(globalDailyCap()).toBe(200);
    process.env.AI_DAILY_CAP = "muito";
    expect(globalDailyCap()).toBe(1500);
  });
  it("vale entre negócios, usa o teto inteiro mesmo em fatias, avisa em 80% e 100% e não fala de custo ao dono", async () => {
    process.env.AI_DAILY_CAP = "500";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const t = world();
    const a = await business(t);
    const b = await business(t, { slug: "b" });
    for (let i = 0; i < 25; i++) {
      await charge(t, a, 10);
      await charge(t, b, 10);
    }
    expect(await global(t)).toBe(500);
    expect((await usage(t)).filter((u) => u.shard !== undefined).length).toBeGreaterThan(1);
    expect(warn.mock.calls.flat().join("\n")).toMatch(/80%/);
    expect(warn.mock.calls.flat().join("\n")).not.toMatch(/100%/);
    const error = await charge(t, a, 1).then(() => "", (e: Error) => e.message);
    expect(error).toMatch(/Amanhã eu continuo/);
    expect(error).not.toMatch(/cota|custo|demo|limite|unidade/i);
    expect(warn.mock.calls.flat().join("\n")).toMatch(/100%/);
    expect(await own(t, a)).toBe(250);
    expect(await t.run((ctx) => tryConsumeBudget(ctx as unknown as MutationCtx, a, 1))).toBe(false);
  });
});

describe("crons de IA", () => {
  const seed = async () => {
    const t = world();
    const active = await business(t);
    await post(t, active, { editedAt: TUESDAY - 3 * DAY });
    const idle = await business(t, { slug: "parado" });
    // Aviso automático mexe na conversa, mas a última pergunta da pessoa é antiga.
    await t.run((ctx) => ctx.db.insert("chatThreads", { businessId: idle, title: "x", createdAt: 0, updatedAt: TUESDAY, lastUserAt: TUESDAY - 20 * DAY }));
    const demo = await business(t, { slug: "demo", isDemo: true, createdAt: TUESDAY });
    return { t, active, idle, demo };
  };
  it("Radar: só negócio real em uso, cobrado; na segunda quem roda é o ciclo", async () => {
    vi.setSystemTime(MONDAY);
    const { t, active } = await seed();
    await t.mutation(internal.scheduled.radarAll, {});
    expect(await scheduled(t, "radar:run")).toEqual([]);
    vi.setSystemTime(TUESDAY);
    await t.mutation(internal.scheduled.radarAll, {});
    expect(await scheduled(t, "radar:run")).toEqual([{ businessId: active }]);
    expect(await own(t, active)).toBe(2);
  });
  it("ciclo: só negócio real em uso, cobra 10 como o botão; sem saldo não roda, mas o relatório sai", async () => {
    const { t, active } = await seed();
    vi.setSystemTime(MONDAY);
    await t.mutation(internal.scheduled.weeklyAll, {});
    expect((await scheduled(t, "maya:cycle")).map((a) => a.businessId)).toEqual([active]);
    expect(await own(t, active)).toBe(10);
    process.env.DAILY_BUDGET_UNITS = "15";
    await t.mutation(internal.scheduled.weeklyAll, {});
    expect(await scheduled(t, "maya:cycle")).toHaveLength(1);
    expect(await scheduled(t, "reports:sendWeekly")).toHaveLength(2);
  });
  it("DISABLE_CRONS desliga os dois", async () => {
    const { t } = await seed();
    process.env.DISABLE_CRONS = "true";
    await t.mutation(internal.scheduled.radarAll, {});
    await t.mutation(internal.scheduled.weeklyAll, {});
    expect(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toEqual([]);
  });
});

describe("chamada ao Gemini", () => {
  const ask = async (retries?: number) => {
    const p = geminiJson({ system: "s", parts: [{ text: "x" }], schema: {}, ...(retries === undefined ? {} : { retries }) }).catch((e: Error) => e.message);
    await vi.runAllTimersAsync();
    return p;
  };
  const answer = (text: string, finishReason: string) => {
    const f = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason }] }));
    vi.stubGlobal("fetch", f);
    return f;
  };
  it("falha repetível: uma repetição por padrão; quem pede mais, tem", async () => {
    const f = answer("isto não é json", "STOP");
    await ask();
    expect(f).toHaveBeenCalledTimes(2);
    f.mockClear();
    await ask(2);
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("resposta cortada no tamanho não repete o mesmo pedido", async () => {
    const f = answer('{"texto": "come', "MAX_TOKENS");
    expect(await ask()).toMatch(/cortou a resposta/);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("rotina que falhou", () => {
  const failing = async (reply: () => Response) => {
    const f = vi.fn(async (input: string | URL | Request) =>
      String(input instanceof Request ? input.url : input).includes("generativelanguage") ? reply() : Response.json({ ok: true, result: { message_id: 1 } }),
    );
    vi.stubGlobal("fetch", f);
    const t = world();
    const id = await business(t);
    await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "dona@loja.com" });
      await ctx.db.insert("memberships", { userId, businessId: id, role: "dono", createdAt: 0, telegramUserId: "910001" });
      await ctx.db.insert("media", { businessId: id, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", description: "Bolsa", tags: ["bolsa"], publicPath: "/a.jpg", createdAt: TUESDAY });
    });
    const tick = async (at: number) => {
      vi.setSystemTime(at);
      await t.mutation(internal.routine.tick, {});
      await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    };
    return { t, id, tick };
  };
  it("a IA respondeu e não serviu: não devolve, e só tenta duas vezes no dia", async () => {
    const { t, id, tick } = await failing(() => Response.json({ candidates: [{ content: { parts: [{ text: "não é json" }] }, finishReason: "STOP" }] }));
    await tick(TUESDAY);
    expect(await own(t, id)).toBe(2);
    for (let h = 1; h <= 5; h++) await tick(TUESDAY + h * 3600000);
    expect(await own(t, id)).toBe(4);
    await tick(TUESDAY + 3 * DAY);
    expect(await t.run(async (ctx) => (await ctx.db.get(id))!.postRoutine?.tries)).toEqual({ day: "2026-12-18", n: 1 });
  });
  it("a IA nem respondeu: devolve ao negócio e ao teto de todos", async () => {
    const { t, id, tick } = await failing(() => new Response("{}", { status: 429 }));
    await tick(TUESDAY);
    expect(await own(t, id)).toBe(0);
    expect(await global(t)).toBe(0);
  });
});

describe("atendente da loja", () => {
  it("cobra do negócio; no teto do dia responde sem chamar a IA", async () => {
    const f = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"resposta":"Resposta da IA."}' }] }, finishReason: "STOP" }] }));
    vi.stubGlobal("fetch", f);
    const t = world();
    const id = await business(t, { storeSlug: "loja", storeActive: true });
    const send = () => t.action(internal.salesAgent.sendBuyerMessage, { slug: "loja", text: "Me conta uma curiosidade sobre vocês" });
    expect(JSON.stringify(await send())).toContain("Resposta da IA.");
    expect(await own(t, id)).toBe(1);
    process.env.DAILY_BUDGET_UNITS = "1";
    f.mockClear();
    const out = await send();
    expect(out.ok).toBe(true);
    expect(JSON.stringify(out)).not.toContain("Resposta da IA.");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("outra conta do Instagram", () => {
  const connect = (t: T, businessId: Id<"businesses">, igUserId: string, igUsername: string) =>
    t.mutation(internal.integrations.upsertCredential, {
      businessId, provider: "instagram", sealed: { cipherText: "x", iv: "y", last4: "1234" }, config: { igUserId, igUsername }, status: "ok",
    });
  const setup = async () => {
    const t = world();
    const id = await business(t);
    const other = await post(t, await business(t, { slug: "outro" }));
    await connect(t, id, "1", "loja");
    const scheduledPost = await post(t, id, { ownerChoice: { at: TUESDAY + DAY, channel: "web" } });
    const status = async (p: Id<"posts">) => (await t.run((ctx) => ctx.db.get(p)))!;
    return { t, id, other, scheduledPost, status };
  };
  it("a mesma conta de novo não mexe em nada; outra devolve os marcados para o OK, só deste negócio", async () => {
    const { t, id, other, scheduledPost, status } = await setup();
    await connect(t, id, "1", "loja");
    await connect(t, id, "99", "@Loja"); // outro id da Meta, mesmo @
    expect((await status(scheduledPost)).status).toBe("agendado");
    await connect(t, id, "2", "pessoal");
    expect(await status(scheduledPost)).toMatchObject({ status: "aprovacao" });
    expect((await status(scheduledPost)).ownerChoice).toBeUndefined();
    expect((await status(other)).status).toBe("agendado");
    expect(await scheduled(t, "messaging:notifyEvent")).toHaveLength(1);
  });
  it("desconectou e conectou outra: também pede OK de novo", async () => {
    const { t, id, scheduledPost, status } = await setup();
    await t.run(async (ctx) => ctx.db.delete((await ctx.db.query("integrations").first())!._id));
    await connect(t, id, "2", "pessoal");
    expect((await status(scheduledPost)).status).toBe("aprovacao");
  });
});
