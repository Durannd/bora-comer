// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// O caminho do dono no Telegram (negócio real): dois posts por semana, [Pode], [Quero mudar], sem Instagram
// nada é publicado nem simulado, e conversa comum nunca cai na loja. Ponta a ponta no banco, rede simulada.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { deliveryHour, routineStep, routineWeek } from "../convex/lib/postRoutine";
import { asksToStopQuestions, asksWhatIsKnown, isOfferFact, isOneOffFix, nextQuestion, noteFix } from "../convex/lib/brandLearning";
import { colorsInText } from "../convex/lib/brandKit";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const DONA = 910001;
/** Terça, 15/12/2026, 10h20 em Brasília. */
const TUESDAY = Date.parse("2026-12-15T10:20:00-03:00");
const FRIDAY = Date.parse("2026-12-18T10:20:00-03:00");

type Part = Record<string, unknown>;
type Turn = (body: { contents: Array<{ role: string; parts: Part[] }>; systemInstruction?: unknown }) => Part[];
const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args } });
const text = (t: string): Part => ({ text: t });

const SCRIPT = {
  title: "Bolsa de crochê azul",
  format: "foto",
  hook: "Feita ponto a ponto",
  takes: [{ media: 0, start: 0, end: 3, overlay: "Feita à mão" }],
  caption: "Bolsa de crochê azul, feita à mão. Chama no WhatsApp!",
  hashtags: ["#curitiba"],
  ctaChannel: "whatsapp",
  ctaText: "Chama no WhatsApp",
  audioKind: "original",
  audioName: "loja",
  rationale: "A bolsa é a peça nova.",
  principios: [],
  dadoIndice: -1,
  metaAfetada: "engajamento",
};

function mockWorld(script: Turn[] = []) {
  const state = { quota: false };
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  const chat: string[] = [];
  const nina: string[] = [];
  const other: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        if (state.quota) return Response.json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "quota" } }, { status: 429 });
        const raw = String(init?.body ?? "{}");
        const body = JSON.parse(raw);
        const parts = body.tools ? (chat.push(raw), (script.shift() ?? (() => [text("Certo.")]))(body)) : (nina.push(raw), [text(JSON.stringify(SCRIPT))]);
        const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
        return url.includes(":streamGenerateContent")
          ? new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } })
          : Response.json(payload);
      }
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m) {
        other.push(url);
        return Response.json({ ok: false }, { status: 404 });
      }
      tg.push({ method: m[2], body: init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const said = () => tg.map((c) => String(c.body.text ?? c.body.caption ?? "")).filter(Boolean);
  const buttons = () =>
    tg.flatMap((c) => {
      const markup = typeof c.body.reply_markup === "string" ? JSON.parse(c.body.reply_markup) : c.body.reply_markup;
      return ((markup as { inline_keyboard?: Array<Array<{ text: string; callback_data?: string; url?: string }>> } | undefined)?.inline_keyboard ?? []).flat();
    });
  return { state, tg, chat, nina, other, said, buttons };
}

let seq = 100;
const from = { id: DONA, is_bot: false, first_name: "Célia" };
const say = (t: string) => ({ update_id: ++seq, message: { message_id: seq, from, chat: { id: DONA, type: "private" }, date: Math.floor(Date.now() / 1000), text: t } });
const tap = (data: string) => ({
  update_id: ++seq,
  callback_query: { id: `cb-${seq}`, from, message: { message_id: 1, chat: { id: DONA, type: "private" }, date: Math.floor(Date.now() / 1000) }, data },
});

async function setup(opts: { demo?: boolean; instagram?: boolean; photos?: number; linked?: boolean } = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "celia@loja.com.br" });
    const business = await ctx.db.insert("businesses", {
      name: "Ateliê da Célia",
      slug: "atelie-da-celia",
      niche: "bolsas de crochê",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: { whatsapp: "+55 41 99999-0000" },
      goal: "",
      isDemo: opts.demo === true,
      storeSlug: "loja-da-celia",
      storeActive: true,
      salesWallet: { address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7", cluster: "devnet" as const, token: "SOL" as const, connectedBy: "manual" as const, updatedAt: now },
    });
    await ctx.db.insert("memberships", {
      userId: owner,
      businessId: business,
      role: "dono",
      createdAt: now,
      ...(opts.linked === false ? {} : { telegramUserId: String(DONA) }),
    });
    if (opts.instagram)
      await ctx.db.insert("integrations", { businessId: business, provider: "instagram", cipherText: "x", config: { igUserId: "1" }, status: "ok", updatedAt: now });
    const media: Id<"media">[] = [];
    for (let i = 0; i < (opts.photos ?? 3); i++)
      media.push(
        await ctx.db.insert("media", {
          businessId: business,
          filename: `bolsa${i}.jpg`,
          contentType: "image/jpeg",
          kind: "image",
          status: "pronto",
          description: `Bolsa de crochê ${i}`,
          tags: ["bolsa", "croche"],
          publicPath: `/loja/bolsa${i}.jpg`,
          quality: 0.9,
          createdAt: now - i,
        }),
      );
    return { owner, business, media };
  });
  return { t, ids };
}
type T = Awaited<ReturnType<typeof setup>>["t"];
type Ids = Awaited<ReturnType<typeof setup>>["ids"];

const send = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());
const posts = (t: T) => t.run((ctx) => ctx.db.query("posts").collect());
const tick = async (t: T, at: number) => {
  vi.setSystemTime(at);
  await t.mutation(internal.routine.tick, {});
  await drain(t);
};
const addPost = (t: T, ids: Ids, patch: Record<string, unknown> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("posts", {
      businessId: ids.business,
      origin: "manual",
      title: "Bolsa azul",
      format: "foto",
      hook: "Feita à mão",
      takes: [{ mediaId: ids.media[0], start: 0, end: 3, overlay: "Feita à mão" }],
      caption: "Bolsa azul feita à mão.",
      hashtags: ["#croche"],
      cta: { channel: "whatsapp", text: "Chama no WhatsApp" },
      audio: { kind: "original", name: "" },
      scheduledFor: Date.now() + 86400000,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: Date.now(),
      ...patch,
    }),
  );

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(TUESDAY);
  process.env.GEMINI_API_KEY = "chave-de-teste";
  process.env.COPILOT_THINKING_LEVEL = "off";
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.SITE_URL = "https://ravi.teste";
  process.env.DAILY_BUDGET_UNITS = "300";
  delete process.env.DISABLE_CRONS;
  delete process.env.IG_ACCESS_TOKEN;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("quando preparar (puro)", () => {
  const base = { now: TUESDAY, createdThisWeek: 0, waiting: 0, media: [{ used: false, lastUsedAt: 0 }] };
  it("terça e sexta, no horário; dois por semana; nunca com dois esperando; nunca dois no mesmo dia", () => {
    expect(routineStep(base)).toBe("criar");
    expect(routineStep({ ...base, now: TUESDAY + 86400000 })).toBe("esperar");
    expect(routineStep({ ...base, now: TUESDAY - 3600000 })).toBe("esperar");
    expect(routineStep({ ...base, createdThisWeek: 2 })).toBe("esperar");
    expect(routineStep({ ...base, waiting: 2 })).toBe("esperar");
    const week = routineWeek(TUESDAY);
    expect(routineStep({ ...base, state: { week, made: 1, lastDay: "2026-12-15" } })).toBe("esperar");
    expect(routineStep({ ...base, now: FRIDAY, state: { week, made: 1, lastDay: "2026-12-15" } })).toBe("criar");
    expect(routineStep({ ...base, now: FRIDAY, state: { week, made: 2, lastDay: "2026-12-15" } })).toBe("esperar");
  });
  it("por plano: um por semana no Básico; terça, quinta e sábado no Premium", () => {
    expect(routineStep({ ...base, perWeek: 1, createdThisWeek: 1, now: FRIDAY })).toBe("esperar");
    const DIA = 86400000;
    const dias = [0, 1, 2, 3, 4].filter((d) => routineStep({ ...base, perWeek: 3, createdThisWeek: 2, now: TUESDAY + d * DIA }) === "criar");
    expect(dias).toEqual([0, 2, 4]);
  });
  it("sem foto nova pede uma, no máximo uma vez por semana; depois usa a que já descansou", () => {
    const used = { ...base, media: [{ used: true, lastUsedAt: TUESDAY - 20 * 86400000 }] };
    const week = routineWeek(TUESDAY);
    expect(routineStep(used)).toBe("pedir_foto");
    expect(routineStep({ ...used, state: { week, made: 0, photoAskedAt: TUESDAY } })).toBe("esperar");
    expect(routineStep({ ...used, now: FRIDAY, state: { week, made: 0, photoAskedAt: TUESDAY } })).toBe("criar");
    expect(routineStep({ ...used, now: FRIDAY, media: [{ used: true, lastUsedAt: TUESDAY }], state: { week, made: 0, photoAskedAt: TUESDAY } })).toBe("esperar");
    expect(routineStep({ ...used, media: [] })).toBe("pedir_foto");
  });
  it("a hora vem do melhor horário da página; sem dado, 10h", () => {
    expect(deliveryHour(undefined)).toBe(10);
    expect(deliveryHour(18)).toBe(16);
    expect(deliveryHour(8)).toBe(9);
  });
});

describe("rotina de dois posts por semana", () => {
  it("com a página medida, o post de resposta alterna com um que sai do que rendeu nela", async () => {
    const pedido = async (medida: boolean) => {
      const { t, ids } = await setup();
      mockWorld();
      vi.setSystemTime(FRIDAY);
      await t.run(async (ctx) => {
        const now = Date.now();
        const samples = [{ mentioned: false, position: 0, restaurants: [], domains: [], excerpt: "" }];
        await ctx.db.insert("visibilityRuns", { businessId: ids.business, engine: "x", status: "pronto", samplesPerPrompt: 1, prompts: [{ prompt: "Onde comprar bolsa?", intent: "descoberta", samples }], createdAt: now });
        const nada = { count: 0, avgReach: 0, avgInteractions: 0 };
        await ctx.db.insert("socialSnapshots", {
          businessId: ids.business, at: now, followers: 0, reach: 0, engaged: 0, interactions: 0, accountInsightsOk: false, mediaAnalyzed: 0,
          byFormat: { reel: nada, carrossel: nada, foto: nada }, byHour: [], topMedia: [], ...(medida ? { conteudo: { assuntos: ["bolsa"], posts: [] } } : {}),
        });
        await ctx.db.patch(ids.business, { postRoutine: { week: routineWeek(FRIDAY), made: 1 } });
      });
      await addPost(t, ids, { status: "publicado", sourceRef: { kind: "vera", question: "Onde comprar bolsa?" } });
      await t.mutation(internal.routine.tick, {});
      const agendados = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
      return agendados.find((f) => f.name.includes("routine"))?.args[0] as { question?: string } | undefined;
    };
    expect((await pedido(false))?.question).toBe("Onde comprar bolsa?");
    const livre = await pedido(true);
    expect(livre).toBeDefined();
    expect(livre?.question).toBeUndefined();
  });

  it("cria um na terça e um na sexta, manda cada um uma vez com [Pode] e [Quero mudar], e nada é publicado", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    // Dois disparos na mesma hora: um post só.
    vi.setSystemTime(TUESDAY);
    await t.mutation(internal.routine.tick, {});
    await t.mutation(internal.routine.tick, {});
    await drain(t);
    expect(await posts(t)).toHaveLength(1);
    const first = (await posts(t))[0];
    expect(first).toMatchObject({ businessId: ids.business, status: "aprovacao" });
    expect(w.buttons().filter((b) => b.callback_data).map((b) => b.text)).toEqual(["Pode", "Quero mudar"]);
    expect(w.said().join("\n")).toContain("Posso postar?");
    expect(w.said().join("\n")).not.toMatch(/Nina|Maya|Theo|Davi|Radar|Vera|agente|copiloto/);
    const sentOnce = w.tg.length;
    // O aviso de 15 em 15 minutos não manda de novo.
    vi.setSystemTime(TUESDAY + 20 * 60000);
    await t.mutation(internal.scheduled.noticesTick, {});
    await drain(t);
    expect(w.tg).toHaveLength(sentOnce);

    await tick(t, TUESDAY + 2 * 3600000);
    expect(await posts(t)).toHaveLength(1);
    await tick(t, FRIDAY);
    expect(await posts(t)).toHaveLength(2);
    await tick(t, FRIDAY + 3600000);
    expect(await posts(t)).toHaveLength(2);
    expect((await posts(t)).every((p) => p.status === "aprovacao" && !p.metrics)).toBe(true);
  });

  it("conta os posts que já nasceram na semana por outro caminho", async () => {
    const { t, ids } = await setup();
    mockWorld();
    await addPost(t, ids, { status: "rejeitado" });
    await addPost(t, ids, { status: "agendado" });
    await tick(t, TUESDAY);
    expect(await posts(t)).toHaveLength(2);
  });

  it("cota do Gemini estourada: tenta de novo depois, devolve o gasto e não escreve nada ao dono", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    w.state.quota = true;
    await tick(t, TUESDAY);
    expect(await posts(t)).toHaveLength(0);
    expect(w.tg).toEqual([]);
    expect((await t.run((ctx) => ctx.db.query("usage").collect())).reduce((n, u) => n + u.units, 0)).toBe(0);
    expect((await t.run((ctx) => ctx.db.get(ids.business)))?.postRoutine?.made).toBe(0);
    w.state.quota = false;
    await tick(t, TUESDAY + 3600000);
    expect(await posts(t)).toHaveLength(1);
  });

  it("sem foto nova: pede uma vez na semana", async () => {
    const { t } = await setup({ photos: 0 });
    const w = mockWorld();
    await tick(t, TUESDAY);
    await tick(t, TUESDAY + 3600000);
    await tick(t, FRIDAY);
    expect(w.said()).toEqual(["Me manda uma foto do que você tem de novo? Eu faço o post."]);
    expect(await posts(t)).toHaveLength(0);
  });

  it("demo, negócio sem Telegram e DISABLE_CRONS ficam de fora; orçamento do dia é respeitado", async () => {
    for (const opts of [{ demo: true }, { linked: false }]) {
      const { t } = await setup(opts);
      mockWorld();
      await tick(t, TUESDAY);
      expect(await posts(t)).toHaveLength(0);
    }
    const { t, ids } = await setup();
    mockWorld();
    process.env.DISABLE_CRONS = "true";
    await tick(t, TUESDAY);
    expect(await posts(t)).toHaveLength(0);
    delete process.env.DISABLE_CRONS;
    await t.run((ctx) => ctx.db.insert("usage", { businessId: ids.business, day: "2026-12-15", units: 300 }));
    await tick(t, TUESDAY);
    expect(await posts(t)).toHaveLength(0);
  });
});

describe("[Pode]", () => {
  it("sem Instagram: fica aprovado, entrega foto e texto, não publica, não simula; toque repetido não repete", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    const id = await addPost(t, ids, { scheduledFor: Date.now() + 3600000 });
    await send(t, tap(`pub:${id}`));
    await drain(t);
    const post = (await posts(t))[0];
    expect(post.status).toBe("aprovado");
    expect(post.publishedAt).toBeUndefined();
    expect(w.said()).toContain("Bolsa azul feita à mão.\n\n#croche");
    expect(w.said().join("\n")).toContain("Guarde a foto");
    expect(w.buttons().find((b) => b.url)?.text).toBe("Conectar o Instagram");
    const before = w.tg.filter((c) => c.method === "sendPhoto").length;
    await send(t, tap(`pub:${id}`));
    await drain(t);
    expect(w.said().at(-1)).toMatch(/^Esse post já está pronto/);
    expect(w.tg.filter((c) => c.method === "sendPhoto")).toHaveLength(before);
    // Passou do horário: nenhum vigia tenta publicar, nem inventa número.
    vi.setSystemTime(Date.now() + 5 * 86400000);
    await t.mutation(internal.scheduled.watchdog, {});
    await t.action(internal.posts.publish, { postId: id });
    await t.action(internal.posts.collectMetrics, { postId: id });
    await drain(t);
    expect((await posts(t))[0]).toMatchObject({ status: "aprovado" });
    expect((await posts(t))[0].metrics).toBeUndefined();
    expect(w.other).toEqual([]);
  });

  it("conectar o Instagram depois não solta os posts antigos", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    const id = await addPost(t, ids, { scheduledFor: Date.now() + 3600000 });
    await send(t, tap(`pub:${id}`));
    await drain(t);
    await t.run((ctx) =>
      ctx.db.insert("integrations", { businessId: ids.business, provider: "instagram", cipherText: "x", config: { igUserId: "1" }, status: "ok", updatedAt: Date.now() }),
    );
    vi.setSystemTime(Date.now() + 2 * 86400000);
    await t.action(internal.posts.publish, { postId: id });
    await drain(t);
    expect((await posts(t))[0].status).toBe("aprovado");
    expect(w.other).toEqual([]);
  });

  it("com Instagram: agenda uma vez só; o segundo toque só informa", async () => {
    const { t, ids } = await setup({ instagram: true });
    const w = mockWorld();
    const id = await addPost(t, ids);
    await send(t, tap(`pub:${id}`));
    await send(t, tap(`pub:${id}`));
    await t.finishInProgressScheduledFunctions();
    vi.advanceTimersByTime(1000);
    await t.finishInProgressScheduledFunctions();
    expect((await posts(t))[0].status).toBe("agendado");
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs.filter((j) => j.name.includes("posts") && j.name.includes("publish"))).toHaveLength(1);
    expect(w.said().some((x) => /^Pronto! Vai sair/.test(x))).toBe(true);
    expect(w.said().some((x) => /^Esse post já está marcado para/.test(x))).toBe(true);
  });

  it("a demo continua simulando", async () => {
    const { t, ids } = await setup({ demo: true });
    mockWorld();
    const id = await addPost(t, ids, { status: "agendado", scheduledFor: Date.now() - 1000 });
    await t.action(internal.posts.publish, { postId: id, manual: true });
    await drain(t);
    expect((await posts(t))[0].status).toBe("publicado");
  });
});

describe("[Quero mudar]", () => {
  it("pergunta, a resposta edita aquele post e ele volta com os mesmos botões", async () => {
    const { t, ids } = await setup();
    await comCores(t, ids);
    const id = await addPost(t, ids);
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: id, legenda: "Bolsa azul, feita à mão com calma." })],
      () => [text("Mudei o texto.")],
    ]);
    await send(t, tap(`edit:${id}`));
    await drain(t);
    expect(w.said().at(-1)).toBe("O que você quer mudar? Escreva do seu jeito.");
    await send(t, say("deixa mais calmo"));
    await drain(t);
    // O modelo sabe de qual post se fala.
    expect(w.chat[0]).toContain(id);
    const post = (await posts(t))[0];
    expect(post).toMatchObject({ status: "aprovacao", caption: "Bolsa azul, feita à mão com calma." });
    expect(w.said().join("\n")).toContain("Bolsa azul, feita à mão com calma.");
    expect(w.buttons().filter((b) => b.callback_data).slice(-2).map((b) => b.text)).toEqual(["Pode", "Quero mudar"]);
  });
});

describe("sem modo confuso", () => {
  it("texto comum do dono nunca vai para a loja; aberta pelo link, tem o botão de voltar", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [text("Bom dia, Célia.")], () => [text("Estou aqui.")]]);
    await send(t, say("quero comprar linha nova, quanto custa?"));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("telegramBuyerSessions").collect())).toHaveLength(0);
    expect(w.chat).toHaveLength(1);
    await t
      .withIdentity({ subject: `${ids.owner}|s` })
      .mutation(api.catalog.upsert, { businessId: ids.business, name: "Bolsa", kind: "produto", priceCents: 9000, availability: "disponivel" });
    await send(t, say("/start agente_loja-da-celia"));
    await drain(t);
    const back = w.buttons().find((b) => b.text === "Voltar para o Ravi");
    expect(back).toBeTruthy();
    await send(t, tap(back!.callback_data!));
    await drain(t);
    await send(t, say("oi"));
    await drain(t);
    expect(w.said().at(-1)).toBe("Estou aqui.");
    expect(w.said().join("\n")).not.toMatch(/modo comprador|copiloto/i);
  });
});

const prefs = (t: T) => t.run((ctx) => ctx.db.query("ownerPrefs").first());
const learn = (t: T, ids: Ids, rows: Array<{ text: string; topic?: string }>) =>
  t.run((ctx) => ctx.db.insert("ownerPrefs", { businessId: ids.business, userId: ids.owner, learned: rows.map((r) => ({ ...r, at: Date.now() })), updatedAt: 0 }));
const maybeAsk = async (t: T, ids: Ids, afterPhoto = false) => {
  const asked = await t.mutation(internal.brandTalk.maybeAsk, { businessId: ids.business, userId: ids.owner, afterPhoto });
  await drain(t);
  return asked;
};

describe("conhecer a marca (puro)", () => {
  const DAY = 86400000;
  // Cores já sugeridas (do Instagram): a pergunta das cores não entra.
  const base = { now: TUESDAY, learned: [], kit: { colors: { primary: "#7A3E9D" } }, niche: "bolsas de crochê" };
  it("sem cores, a primeira pergunta é a das cores", () => {
    expect(nextQuestion({ ...base, kit: null })?.topic).toBe("cores");
  });
  it("uma por conversa, duas por semana, sem repetir assunto nem perguntar o que já sabe", () => {
    const first = nextQuestion({ ...base, afterPhoto: true })!;
    expect(first).toEqual({ topic: "especial", text: "Gostei dessa foto. É você que faz?" });
    const asks = [{ ...first, at: TUESDAY }];
    expect(nextQuestion({ ...base, now: TUESDAY + 3600000, ask: { asks } })).toBeNull();
    const second = nextQuestion({ ...base, now: TUESDAY + 2 * DAY, ask: { asks } })!;
    expect(second.topic).toBe("clientes");
    asks.push({ ...second, at: TUESDAY + 2 * DAY });
    expect(nextQuestion({ ...base, now: TUESDAY + 4 * DAY, ask: { asks } })).toBeNull();
    expect(nextQuestion({ ...base, now: TUESDAY + 8 * DAY, ask: { asks } })?.topic).toBe("jeito");
    expect(nextQuestion({ ...base, learned: [{ text: "Ela costura", at: 1, topic: "especial" }] })?.topic).toBe("clientes");
    expect(nextQuestion({ ...base, ask: { asks: [], off: true } })).toBeNull();
    const all = ["especial", "clientes", "jeito", "cores", "nunca", "historia"].map((topic) => ({ topic, text: "x", at: 1 }));
    expect(nextQuestion({ ...base, learned: all })).toBeNull();
    expect(nextQuestion({ ...base, learned: all.slice(0, 2), kit: { confirmed: true, voice: "calma", colors: { primary: "#000000" }, donts: ["gíria"] } })?.topic).toBe("historia");
  });
  it("entende parar, perguntar o que sabe, conserto, regra e oferta", () => {
    for (const x of ["não quero perguntas", "para de perguntar", "Chega de pergunta!", "não me pergunte mais nada, sem mais perguntas"]) expect(asksToStopQuestions(x), x).toBe(true);
    for (const x of ["pergunta pros clientes o que acham", "não perguntei isso", "faz um post com uma pergunta"]) expect(asksToStopQuestions(x), x).toBe(false);
    expect(asksWhatIsKnown("o que você sabe da minha loja?")).toBe(true);
    expect(asksWhatIsKnown("o que você sabe fazer?")).toBe(false);
    for (const x of ["tira o emoji", "deixa mais curto", "troca a foto"]) expect(isOneOffFix(x), x).toBe(true);
    for (const x of ["nunca use emoji", "não gosto de emoji", "tira o emoji de todos os posts"]) expect(isOneOffFix(x), x).toBe(false);
    for (const x of ["bolsa a R$ 90", "20% de desconto", "abre às 8h", "entrega em 3 dias"]) expect(isOfferFact(x), x).toBe(true);
    expect(isOfferFact("costura há 20 anos com a mãe")).toBe(false);
    expect(isOfferFact("Nunca postar antes das 10h")).toBe(false);
    expect(colorsInText("azul escuro e branca, meio dourado")).toHaveLength(2);
    expect(colorsInText("gosto de coisa simples")).toEqual([]);
  });
  it("conserto isolado não vira regra; o mesmo em dois posts vira", () => {
    const one = noteFix([], "emoji", "p1", 1);
    expect(one.preference).toBeNull();
    expect(noteFix(one.fixes, "emoji", "p1", 2).preference).toBeNull();
    expect(noteFix(one.fixes, "emoji", "p2", 2).preference).toBe("Prefere posts sem emoji");
  });
});

/** Cores já sugeridas pelo Instagram: as perguntas seguem para o resto da marca. */
const comCores = (t: Awaited<ReturnType<typeof setup>>["t"], ids: Awaited<ReturnType<typeof setup>>["ids"]) =>
  t.run((ctx) => ctx.db.patch(ids.business, { brandKit: { colors: { primary: "#7A3E9D" }, source: "instagram", updatedAt: 1 } }));

describe("conhecer a marca (conversa)", () => {
  it("depois do Pode pergunta uma coisa; a resposta é guardada e chega ao prompt do post", async () => {
    const { t, ids } = await setup();
    await comCores(t, ids);
    const id = await addPost(t, ids);
    const w = mockWorld([
      () => [call("lembrar_preferencia", { texto: "É ela mesma que faz as bolsas, uma por uma", assunto: "especial" })],
      () => [text("Boa, vou lembrar disso nos próximos posts.")],
    ]);
    await send(t, tap(`pub:${id}`));
    await drain(t);
    expect(w.said().at(-1)).toBe("Uma curiosidade: é você que faz as peças?");
    await send(t, say("sim, faço uma por uma"));
    await drain(t);
    expect(w.chat[0]).toContain("é você que faz as peças?");
    expect(w.said().at(-1)).toBe("Boa, vou lembrar disso nos próximos posts.");
    const row = await prefs(t);
    expect(row?.learned).toMatchObject([{ text: "É ela mesma que faz as bolsas, uma por uma", topic: "especial", origin: "pergunta" }]);
    expect(row?.brandAsk?.answeredAt).toBeTruthy();
    await t.action(internal.nina.generate, { businessId: ids.business });
    expect(w.nina.some((x) => x.includes("É ela mesma que faz as bolsas, uma por uma") && x.includes("O QUE O DONO CONTOU DA MARCA"))).toBe(true);
  });

  it("não pergunta com post esperando o OK, com edição aberta, na demo, nem duas vezes seguidas", async () => {
    const { t, ids } = await setup();
    await comCores(t, ids);
    mockWorld();
    const id = await addPost(t, ids);
    expect(await maybeAsk(t, ids)).toBeNull();
    await t.run((ctx) => ctx.db.patch(id, { status: "aprovado" }));
    const thread = await t.run((ctx) =>
      ctx.db.insert("chatThreads", { businessId: ids.business, userId: ids.owner, title: "t", createdAt: Date.now(), updatedAt: Date.now(), editFlow: { postId: id, expiresAt: Date.now() + 60000 } }),
    );
    expect(await maybeAsk(t, ids)).toBeNull();
    await t.run((ctx) => ctx.db.patch(thread, { editFlow: undefined }));
    expect(await maybeAsk(t, ids)).toBe("Uma curiosidade: é você que faz as peças?");
    expect(await maybeAsk(t, ids)).toBeNull();
    const demo = await setup({ demo: true });
    expect(await maybeAsk(demo.t, demo.ids)).toBeNull();
  });

  it("mudou de assunto: atende o assunto e não guarda nada", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [text("Claro, me mande a foto.")]]);
    await maybeAsk(t, ids);
    await send(t, say("quero um post da bolsa verde"));
    await drain(t);
    expect(w.chat[0]).toContain("atenda a outra coisa");
    expect(w.said().at(-1)).toBe("Claro, me mande a foto.");
    expect((await prefs(t))?.learned ?? []).toEqual([]);
  });

  it("pedido para parar é respeitado, sem gastar IA", async () => {
    const { t, ids } = await setup();
    const w = mockWorld();
    await maybeAsk(t, ids);
    await send(t, say("não quero perguntas"));
    await drain(t);
    expect(w.said().at(-1)).toBe("Tudo bem, não pergunto mais. Seus posts continuam do mesmo jeito.");
    expect(w.chat).toEqual([]);
    vi.setSystemTime(TUESDAY + 30 * 86400000);
    expect(await maybeAsk(t, ids)).toBeNull();
  });

  it("\"tira o emoji\" vale só para o post, mesmo que o modelo tente guardar; preço não vira lembrança", async () => {
    const { t, ids } = await setup();
    const id = await addPost(t, ids);
    mockWorld([
      () => [call("lembrar_preferencia", { texto: "Não usar emoji" }), call("editar_legenda", { post_id: id, acrescentar: "Feita com calma." })],
      () => [text("Pronto.")],
      () => [call("lembrar_preferencia", { texto: "A bolsa custa R$ 90" })],
      () => [text("Certo.")],
      () => [call("lembrar_preferencia", { texto: "Nunca usar emoji", assunto: "nunca" })],
      () => [text("Combinado.")],
    ]);
    await send(t, tap(`edit:${id}`));
    await drain(t);
    await send(t, say("tira o emoji"));
    await drain(t);
    expect((await posts(t))[0].caption).toContain("Feita com calma.");
    expect((await prefs(t))?.learned ?? []).toEqual([]);
    expect((await prefs(t))?.brandAsk?.fixes).toMatchObject([{ key: "emoji" }]);
    await send(t, say("lembra que a bolsa custa R$ 90"));
    await drain(t);
    expect((await prefs(t))?.learned ?? []).toEqual([]);
    await send(t, say("nunca use emoji nos meus posts"));
    await drain(t);
    expect((await prefs(t))?.learned).toMatchObject([{ text: "Nunca usar emoji", topic: "nunca", origin: "pedido" }]);
  });

  it("\"o que você sabe da minha loja?\" lista; esquecer apaga", async () => {
    const { t, ids } = await setup();
    await learn(t, ids, [{ text: "É ela que costura tudo", topic: "especial" }, { text: "Quem mais compra são as noivas", topic: "clientes" }]);
    const w = mockWorld([() => [call("lembrar_preferencia", { esquecer: "noivas" })], () => [text("Esqueci.")]]);
    await send(t, say("o que você sabe da minha loja?"));
    await drain(t);
    expect(w.said().at(-1)).toContain("• É ela que costura tudo");
    expect(w.chat).toEqual([]);
    await send(t, say("esquece isso das noivas"));
    await drain(t);
    expect((await prefs(t))?.learned?.map((l) => l.text)).toEqual(["É ela que costura tudo"]);
  });

  it("cor contada entra no visual; identidade confirmada pelo dono não muda", async () => {
    for (const confirmed of [false, true]) {
      const { t, ids } = await setup();
      if (confirmed) await t.run((ctx) => ctx.db.patch(ids.business, { brandKit: { colors: { primary: "#111111" }, confirmed: true, updatedAt: 1 } }));
      mockWorld([() => [call("lembrar_preferencia", { texto: "A cor da loja é vermelho", assunto: "cores" })], () => [text("Boa.")]]);
      await send(t, say("a cor da minha loja é vermelho"));
      await drain(t);
      const kit = (await t.run((ctx) => ctx.db.get(ids.business)))?.brandKit;
      expect(kit).toMatchObject({ confirmed: true, colors: { primary: confirmed ? "#111111" : "#D32F2F" } });
    }
  });

  it("na demo nada disso entra no prompt do post", async () => {
    const { t, ids } = await setup({ demo: true });
    await learn(t, ids, [{ text: "É ela que costura tudo" }]);
    expect(await t.query(internal.brandTalk.forPost, { businessId: ids.business })).toBe("");
  });
});
