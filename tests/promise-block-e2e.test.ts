// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// F1 · Post bloqueado pela trava anti-promessa, ponta a ponta no banco (convex-test): webhook do Telegram →
// "Aprovar e publicar" → publicação simulada da demo → trava → aviso. Casos reais de 29/11: o falso
// positivo "sem taxa do app pelo Zap" e o loop (5 toques = 10 mensagens indo para os 2 Telegrams da demo).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const ANA = 810001; // quem toca
const BIA = 810002; // o outro Telegram vinculado à mesma conta da demo

function mockWorld() {
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      // Gemini sem resposta útil (o juiz e a reescrita caem na regra determinística).
      if (url.startsWith("https://generativelanguage.googleapis.com/"))
        return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: '{"texto":"oi"}' }] }, finishReason: "STOP" }] });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m || m[1] !== TOKEN) return Response.json({ ok: false }, { status: 401 });
      tg.push({ method: m[2], body });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const sent = (chat: number) =>
    tg.filter((c) => ["sendMessage", "sendPhoto", "sendVideo", "sendMediaGroup"].includes(c.method) && String(c.body.chat_id) === String(chat));
  const buttons = (chat: number) =>
    sent(chat).flatMap(
      (c) => (c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)?.inline_keyboard?.flat() ?? [],
    );
  return {
    tg,
    sent,
    texts: (chat: number) => sent(chat).map((c) => String(c.body.text ?? c.body.caption ?? "")),
    button: (chat: number, label: RegExp) => buttons(chat).find((b) => label.test(b.text))?.callback_data,
    acks: () => tg.filter((c) => c.method === "answerCallbackQuery").length,
  };
}

let seq = 70000;
const nowSec = () => Math.floor(Date.now() / 1000);
const msg = (from: number, text: string) => ({
  update_id: ++seq,
  message: { message_id: seq, from: { id: from, is_bot: false, first_name: "X" }, chat: { id: from, type: "private" }, date: nowSec(), text },
});
const click = (from: number, data: string) => ({
  update_id: ++seq,
  callback_query: {
    id: `cb-${seq}`,
    from: { id: from, is_bot: false, first_name: "X" },
    message: { message_id: 1, chat: { id: from, type: "private" }, date: nowSec() },
    data,
  },
});

async function setup(caption: string, extra: Record<string, unknown> = {}) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const demoUser = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const demo = await ctx.db.insert("businesses", {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/" },
      goal: "Aumentar pedidos diretos",
      slug: "bora-comer",
      name: "Bora Comer",
      isDemo: true,
    });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: demo, role: "equipe", createdAt: now });
    const post = await ctx.db.insert("posts", {
      businessId: demo,
      origin: "manual",
      title: "Pedido Direto no Zap",
      format: "foto",
      hook: "",
      takes: [],
      caption,
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "original", name: "" },
      scheduledFor: now + 2 * 86400000,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: now,
      ...extra,
    });
    return { demoUser, demo, post };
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
const tap = async (t: T, from: number, data: string) => {
  await send(t, click(from, data));
  await drain(t);
};
const getPost = (t: T, id: Id<"posts">) => t.run((ctx) => ctx.db.get(id));

async function linkBoth(t: T, ids: Ids) {
  for (const who of [ANA, BIA]) {
    const { link } = await t.withIdentity({ subject: `${ids.demoUser}|s` }).mutation(api.telegram.createLinkCode, { businessId: ids.demo });
    await send(t, msg(who, `/start ${new URL(link).searchParams.get("start")}`));
    await drain(t);
  }
}

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  process.env.GEMINI_API_KEY = "chave-de-teste";
  process.env.COPILOT_THINKING_LEVEL = "off";
  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaTesteBot";
  process.env.DAILY_BUDGET_UNITS = "300";
  process.env.APP_URL = "https://app.teste";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("F1 · post bloqueado pela trava (Telegram da demo com 2 vínculos)", () => {
  it('falso positivo de prod: "sem taxa do app" pelo WhatsApp publica (sem bloqueio)', async () => {
    const { t, ids } = await setup("Pedido Direto no Zap 🍔 Peça pelo WhatsApp, sem taxa do app. Smash duplo na brasa.");
    const w = mockWorld();
    await linkBoth(t, ids);
    await tap(t, ANA, `pub:${ids.post}`);
    // P1: "Aprovar e publicar" pergunta quando; a trava não barra o pedido direto pelo Zap.
    await tap(t, ANA, w.button(ANA, /Publicar agora/)!);
    const post = await getPost(t, ids.post);
    expect(post?.status).toBe("publicado");
    expect(post?.publishBlock).toBeUndefined();
    expect(w.texts(ANA).join("\n")).not.toMatch(/não saiu/);
  });

  it("loop: 5 toques em post já bloqueado → 1 mensagem só para quem tocou; o outro vínculo não recebe nada", async () => {
    const { t, ids } = await setup("Peça pelo WhatsApp: frete grátis no Centro!", {
      // Estado de prod: bloqueio da trava antiga (só o motivo).
      publishBlock: { reason: 'Publicação bloqueada: o texto cita "sem taxa", que não está nas ofertas cadastradas.', at: Date.now() },
    });
    const w = mockWorld();
    await linkBoth(t, ids);
    const before = { ana: w.sent(ANA).length, bia: w.sent(BIA).length, acks: w.acks() };
    for (let i = 0; i < 5; i++) await tap(t, ANA, `pub:${ids.post}`);
    expect(w.sent(ANA).length - before.ana).toBe(1);
    expect(w.sent(BIA).length - before.bia).toBe(0);
    expect(w.acks() - before.acks).toBe(5); // o relógio do botão para em todos os toques
    expect(w.texts(ANA).at(-1)).toMatch(/não saiu/);
    expect(w.button(ANA, /Cadastrar/)).toMatch(new RegExp(`^pof:${ids.post}:[a-z0-9]+$`));
    expect(w.button(ANA, /reescrever/)).toBe(`prw:${ids.post}`);
    expect(w.button(ANA, /mesmo assim/)).toBe(`pov:${ids.post}`);
    // Nunca tentou publicar de novo.
    expect((await getPost(t, ids.post))?.status).toBe("aprovacao");
  });

  it("do zero: o 1º toque publica e a trava bloqueia; o aviso vai uma vez só para quem tocou; toques seguintes = silêncio", async () => {
    const { t, ids } = await setup("Peça pelo WhatsApp: frete grátis no Centro!");
    const w = mockWorld();
    await linkBoth(t, ids);
    const before = { ana: w.sent(ANA).length, bia: w.sent(BIA).length };
    for (let i = 0; i < 5; i++) await tap(t, ANA, `pub:${ids.post}`);
    const ana = w.texts(ANA).slice(before.ana);
    expect(ana.filter((x) => /não saiu/.test(x))).toHaveLength(1);
    expect(ana.length).toBeLessThanOrEqual(2); // "Aprovado! Publicando…" do 1º toque + o aviso
    expect(w.sent(BIA).length - before.bia).toBe(0);
    const post = await getPost(t, ids.post);
    expect(post?.status).toBe("aprovacao");
    expect(post?.publishBlock?.kind).toBe("promessa");
    expect(post?.publishBlock?.terms?.map((x) => x.label)).toEqual(["frete grátis"]);
  });

  it("Cadastrar como oferta: cria o item na base, libera e publica; toque repetido = silêncio", async () => {
    const { t, ids } = await setup("Peça pelo WhatsApp: frete grátis no Centro!");
    const w = mockWorld();
    await linkBoth(t, ids);
    await tap(t, ANA, `pub:${ids.post}`);
    const data = w.button(ANA, /Cadastrar/)!;
    await tap(t, ANA, data);
    const knowledge = await t.run((ctx) => ctx.db.query("knowledge").collect());
    expect(knowledge.map((k) => [k.kind, k.text])).toEqual([["oferta", "Peça pelo WhatsApp: frete grátis no Centro!"]]);
    expect((await getPost(t, ids.post))?.status).toBe("publicado");
    const n = w.sent(ANA).length;
    await tap(t, ANA, data);
    expect(w.sent(ANA).length).toBe(n);
    expect(w.texts(BIA).join("\n")).not.toMatch(/não saiu|Cadastrei/);
  });

  it("Publicar mesmo assim: pede a confirmação reforçada, registra quem e quando e publica", async () => {
    const { t, ids } = await setup("Hoje tem 20% off no smash duplo!");
    const w = mockWorld();
    await linkBoth(t, ids);
    await tap(t, ANA, `pub:${ids.post}`);
    await tap(t, ANA, w.button(ANA, /mesmo assim/)!);
    expect(w.texts(ANA).at(-1)).toMatch(/^Tem certeza\?[^]*“% off”/);
    expect((await getPost(t, ids.post))?.status).toBe("aprovacao");
    // 2º toque no "Publicar mesmo assim" (cartão velho): silêncio.
    const n = w.sent(ANA).length;
    await tap(t, ANA, `pov:${ids.post}`);
    expect(w.sent(ANA).length).toBe(n);
    await tap(t, ANA, w.button(ANA, /Sim, publicar/)!);
    const post = await getPost(t, ids.post);
    expect(post?.status).toBe("publicado");
    expect(post?.promiseOverride).toMatchObject({ userId: ids.demoUser, via: `telegram:${ANA}` });
    expect(post?.promiseOverride?.at).toBeGreaterThan(0);
  });

  it("Pedir à Nina para reescrever: tira a frase, libera o post e manda a prévia nova só para quem pediu", async () => {
    const { t, ids } = await setup("Smash duplo na brasa. Frete grátis no Centro! Peça pelo WhatsApp.");
    const w = mockWorld();
    await linkBoth(t, ids);
    await tap(t, ANA, `pub:${ids.post}`);
    const biaBefore = w.sent(BIA).length;
    await tap(t, ANA, w.button(ANA, /reescrever/)!);
    const post = await getPost(t, ids.post);
    expect(post?.caption).toBe("Smash duplo na brasa. Peça pelo WhatsApp.");
    expect(post?.publishBlock).toBeUndefined();
    expect(post?.status).toBe("aprovacao");
    expect(w.texts(ANA).join("\n")).toMatch(/reescreveu/);
    expect(w.sent(BIA).length).toBe(biaBefore);
  });
});

describe("F1 × P1 · cartão \"quando publicar?\" com post que a trava barra", () => {
  it('"Publicar agora" num post bloqueado: nunca "Feito: aprovado e publicando"; 1 cartão só para quem tocou', async () => {
    const { t, ids } = await setup("Smash duplo na brasa.");
    const w = mockWorld();
    await linkBoth(t, ids);
    await tap(t, ANA, `pub:${ids.post}`);
    const now = w.button(ANA, /Publicar agora/)!;
    expect(now).toBeTruthy();
    // O texto mudou depois do cartão (ex.: editado no app) e agora promete frete grátis.
    await t.run((ctx) => ctx.db.patch(ids.post, { caption: "Smash duplo na brasa. Frete grátis no Centro!" }));
    const before = { ana: w.sent(ANA).length, bia: w.sent(BIA).length };
    for (let i = 0; i < 3; i++) await tap(t, ANA, now);
    const ana = w.texts(ANA).slice(before.ana);
    expect(ana).toHaveLength(1);
    expect(ana[0]).toMatch(/não saiu/);
    expect(ana.join("\n")).not.toMatch(/Feito|publicando/i);
    expect(w.sent(BIA).length).toBe(before.bia);
    expect((await getPost(t, ids.post))?.status).toBe("aprovacao");
    // Nenhuma mensagem vazia saiu.
    expect(w.tg.filter((c) => c.method === "sendMessage" && !String(c.body.text ?? "").trim())).toEqual([]);
  });
});

describe("F1 · migração dos bloqueios de prod", () => {
  it("libera o falso positivo, mantém o bloqueio verdadeiro, nunca publica e é idempotente", async () => {
    const legacy = { reason: 'Publicação bloqueada: o texto cita "sem taxa", que não está nas ofertas cadastradas.', at: Date.now() };
    const { t, ids } = await setup("Pedido Direto no Zap: peça pelo WhatsApp, sem taxa do app.", { publishBlock: legacy });
    mockWorld();
    const real = await t.run((ctx) =>
      ctx.db.insert("posts", {
        businessId: ids.demo,
        origin: "manual",
        title: "Frete",
        format: "foto",
        hook: "",
        takes: [],
        caption: "Frete grátis no Centro hoje!",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: Date.now() + 86400000,
        rationale: "",
        status: "aprovacao",
        render: { status: "preview" },
        createdAt: Date.now(),
        publishBlock: legacy,
      }),
    );
    const dry = await t.action(internal.posts.reevaluatePromiseBlocks, { dryRun: true });
    expect(dry).toMatchObject({ checked: 2 });
    expect((await getPost(t, ids.post))?.publishBlock).toBeDefined(); // dryRun não mexe
    const first = await t.action(internal.posts.reevaluatePromiseBlocks, {});
    expect(first.released).toHaveLength(1);
    expect(first.kept).toEqual([`Frete (${real}): frete grátis`]);
    const freed = await getPost(t, ids.post);
    expect(freed?.publishBlock).toBeUndefined();
    expect(freed?.status).toBe("aprovacao");
    expect((await getPost(t, real))?.publishBlock?.kind).toBe("promessa");
    const second = await t.action(internal.posts.reevaluatePromiseBlocks, {});
    expect(second).toMatchObject({ checked: 1, released: [] });
  });
});
