// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Quem cuida de mais de um negócio pelo mesmo Telegram: de qual é cada mensagem, foto, "pode" e aviso.
// Ponta a ponta no banco, com a rede simulada.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const DONO = 920001;
const ESTRANHO = 920777;
const AGORA = Date.parse("2026-12-15T10:20:00-03:00");
const MIN = 60000;

type Botao = { text: string; callback_data?: string };

function mundo() {
  const state = { visto: "uma caixa fechada", resposta: "Certo.", ouvido: "", baixando: null as (() => Promise<void>) | null };
  const tg: Array<{ method: string; body: Record<string, unknown>; id: number }> = [];
  const chat: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        const raw = String(init?.body ?? "{}");
        const body = JSON.parse(raw);
        if (body.tools) chat.push(raw);
        if (raw.includes("\"audio/ogg\"")) return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ texto: state.ouvido }) }] }, finishReason: "STOP" }] });
        const dados = { description: state.visto, tags: [], dishes: [], shots: [], quality: 0.9, issues: [], scenes: [] };
        const payload = { candidates: [{ content: { role: "model", parts: [{ text: body.tools ? state.resposta : JSON.stringify(dados) }] }, finishReason: "STOP" }] };
        return url.includes(":streamGenerateContent")
          ? new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } })
          : Response.json(payload);
      }
      const arquivo = /\/file\/bot[^/]+\/photos\/(.+)\.jpg$/.exec(url);
      if (arquivo && state.baixando) await state.baixando();
      if (arquivo) return new Response(new TextEncoder().encode(`conteudo ${arquivo[1]}`), { headers: { "content-type": "image/jpeg" } });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m) return Response.json({ ok: false }, { status: 404 });
      const body = init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init?.body ?? "{}"));
      if (m[2] === "getFile") return Response.json({ ok: true, result: { file_id: body.file_id, file_size: 20, file_path: `photos/${body.file_id}.jpg` } });
      tg.push({ method: m[2], body, id: tg.length + 1 });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const enviadas = () => tg.filter((c) => c.method.startsWith("send") && c.method !== "sendChatAction");
  const said = () => enviadas().map((c) => String(c.body.text ?? c.body.caption ?? ""));
  const teclas = (c: { body: Record<string, unknown> }): Botao[] => {
    const k = typeof c.body.reply_markup === "string" ? JSON.parse(c.body.reply_markup) : c.body.reply_markup;
    return ((k as { inline_keyboard?: Botao[][] } | undefined)?.inline_keyboard ?? []).flat();
  };
  /** O botão mais novo com este título. */
  const botao = (titulo: string) => {
    for (const c of [...enviadas()].reverse()) {
      const b = teclas(c).find((x) => x.text === titulo);
      if (b) return { data: b.callback_data!, id: c.id };
    }
    throw new Error(`sem o botão "${titulo}" em:\n${said().join("\n---\n")}`);
  };
  const perguntas = () => enviadas().filter((c) => /De qual negócio|Para qual negócio|um de cada vez|mais de um negócio/.test(String(c.body.text ?? "")));
  return { state, tg, chat, said, teclas, botao, perguntas, enviadas };
}

let seq = 100;
const autor = (id: number) => ({ id, is_bot: false, first_name: "Ana" });
const base = (id: number) => ({ message_id: ++seq, from: autor(id), chat: { id, type: "private" }, date: Math.floor(Date.now() / 1000) });
const diz = (text: string, extra: object = {}, id = DONO) => ({ update_id: ++seq, message: { ...base(id), text, ...extra } });
const foto = (nome: string, extra: object = {}, id = DONO) => ({
  update_id: ++seq,
  message: { ...base(id), photo: [{ file_id: nome, file_unique_id: nome, width: 1280, height: 1280, file_size: 1000 }], ...extra },
});
const toca = (b: { data: string; id: number }, id = DONO) => ({
  update_id: ++seq,
  callback_query: { id: `cb-${seq}`, from: autor(id), message: { message_id: b.id, chat: { id, type: "private" }, date: Math.floor(Date.now() / 1000) }, data: b.data },
});

type Nome = "tina" | "sweet" | "pet" | "quimie";
const NEGOCIOS: Record<Nome, { name: string; niche: string }> = {
  tina: { name: "Tina Pizzaria", niche: "pizzaria" },
  sweet: { name: "Sweet Premium Empório", niche: "loja de presentes" },
  pet: { name: "pet shop tanaka", niche: "pet shop" },
  quimie: { name: "Quimie", niche: "loja de roupas" },
};

async function setup(quais: Nome[] = ["tina", "sweet"], papeis: Partial<Record<Nome, "dono" | "atendimento">> = {}, semTelegram: Nome[] = []) {
  const t = convexTest(schema, modules);
  const { dono, ids } = await t.run(async (ctx) => {
    const dono = await ctx.db.insert("users", { email: "ana@exemplo.com.br" });
    const outra = await ctx.db.insert("users", { email: "outra@exemplo.com.br" });
    const ids = {} as Record<Nome, Id<"businesses">>;
    for (const n of Object.keys(NEGOCIOS) as Nome[]) {
      ids[n] = await ctx.db.insert("businesses", {
        ...NEGOCIOS[n],
        slug: n,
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
      const meu = quais.includes(n) || semTelegram.includes(n);
      await ctx.db.insert("memberships", {
        userId: meu ? dono : outra,
        businessId: ids[n],
        role: papeis[n] ?? "dono",
        createdAt: AGORA,
        ...(quais.includes(n) ? { telegramUserId: String(DONO) } : {}),
      });
    }
    return { dono, ids };
  });
  return { t, ids, dono };
}
type T = Awaited<ReturnType<typeof setup>>["t"];

const entrega = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET }, body: JSON.stringify(body) });
/** Processa o que vence em `ms`, sem pular horas (a pergunta e a correção têm prazo). */
async function corre(t: T, ms = 12000) {
  for (let i = 0; i < ms; i += 500) {
    await vi.advanceTimersByTimeAsync(500);
    await t.finishInProgressScheduledFunctions();
  }
}
const manda = async (t: T, ...updates: unknown[]) => {
  for (const u of updates) await entrega(t, u);
  await corre(t);
};
const sessao = (t: T) => t.run(async (ctx) => (await ctx.db.query("telegramSessions").collect())[0]);
const midias = (t: T, id: Id<"businesses">) => t.run((ctx) => ctx.db.query("media").withIndex("by_business", (q) => q.eq("businessId", id)).collect());
/** O que a pessoa pediu em cada negócio. */
const pedidos = (t: T, id: Id<"businesses">) =>
  t.run(async (ctx) => {
    const threads = await ctx.db.query("chatThreads").withIndex("by_business", (q) => q.eq("businessId", id)).collect();
    const msgs = await Promise.all(threads.map((x) => ctx.db.query("chatMessages").withIndex("by_thread", (q) => q.eq("threadId", x._id)).collect()));
    return msgs.flat().filter((m) => m.role === "user").map((m) => m.content);
  });
const assunto = (t: T, businessId: Id<"businesses">, userId: Id<"users">, atras = 2 * MIN) =>
  t.run(async (ctx) => {
    const s = (await ctx.db.query("telegramSessions").collect())[0];
    const campos = { businessId, userId, lastInboundAt: Date.now() - atras, assuntoAt: Date.now() - atras };
    if (s) await ctx.db.patch(s._id, { ...campos, trocaCitadaAt: undefined });
    else await ctx.db.insert("telegramSessions", { tgUserId: String(DONO), ...campos });
  });

async function postEsperando(t: T, businessId: Id<"businesses">, title: string) {
  return t.run(async (ctx) => {
    const mediaId = await ctx.db.insert("media", { businessId, filename: "x.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", publicPath: "/x.jpg", createdAt: Date.now() - 86400000 });
    return ctx.db.insert("posts", {
      businessId,
      origin: "manual",
      title,
      format: "foto",
      hook: "",
      takes: [{ mediaId, start: 0, end: 3, overlay: "" }],
      caption: `Legenda de ${title}.`,
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "original", name: "" },
      scheduledFor: Date.now() + 86400000,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: Date.now(),
    });
  });
}
const pedeOk = async (t: T, businessId: Id<"businesses">, userId: Id<"users">, title: string) => {
  const postId = await postEsperando(t, businessId, title);
  await t.action(internal.messaging.okRequests, { businessId, userId, postIds: [postId] });
  await corre(t);
  return postId;
};
const post = (t: T, id: Id<"posts">) => t.run((ctx) => ctx.db.get(id));

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AGORA);
  Object.assign(process.env, {
    GEMINI_API_KEY: "chave-de-teste",
    COPILOT_THINKING_LEVEL: "off",
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    TELEGRAM_BOT_USERNAME: "@BocaTesteBot",
    SITE_URL: "https://ravi.teste",
    DAILY_BUDGET_UNITS: "300",
  });
  delete process.env.IG_ACCESS_TOKEN;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("um negócio só: nada muda", () => {
  it("nenhuma pergunta, nenhum nome na frente, foto e pedido seguem direto", async () => {
    const { t, ids } = await setup(["tina"]);
    const w = mundo();
    await manda(t, diz("faz um post do sweet"), foto("f1"));
    expect(w.perguntas()).toEqual([]);
    expect(w.said().join("\n")).not.toMatch(/<b>Tina Pizzaria<\/b>|Vou guardar em/);
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post do sweet"]);
    expect((await midias(t, ids.tina))[0].enviada).not.toHaveProperty("lote");
    expect(await sessao(t)).not.toHaveProperty("assuntoAt");
  });
});

describe("1 e 4: citou o negócio", () => {
  it("troca, diz em qual está e a resposta leva o nome", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"));
    expect(w.said()[0]).toBe("Certo, agora é <b>Sweet Premium Empório</b>.");
    expect(w.said().at(-1)).toMatch(/^<b>Sweet Premium Empório<\/b>\nCerto\./);
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post do sweet"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });

  it("dois negócios no mesmo pedido: um de cada vez, o outro espera com um botão", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post pra Tina e outro pro Sweet"));
    expect(w.said()).toEqual(["Vou fazer um de cada vez, para não misturar. Por qual eu começo?"]);
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post pro Sweet"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
    expect(w.said().some((x) => /Comecei por esse. Quando quiser o de <b>Tina Pizzaria<\/b>/.test(x))).toBe(true);
    await manda(t, toca(w.botao("Tina Pizzaria")));
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post pra Tina"]);
  });

  it("o copiloto recebe só o nome do outro negócio, nunca os dados dele", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await t.run((ctx) => ctx.db.patch(ids.sweet, { audience: "SEGREDO-DO-SWEET" }));
    await assunto(t, ids.tina, dono);
    await manda(t, diz("me dá uma ideia diferente para o fim de ano"));
    expect(w.chat[0]).toContain("Sweet Premium Empório");
    expect(w.chat.join()).not.toContain("SEGREDO-DO-SWEET");
    expect(w.chat.join()).not.toContain("Quimie");
  });
});

describe("2: fotos", () => {
  it("álbum em dúvida: segura, pergunta uma vez e tudo segue depois do toque", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono, 3 * 60 * MIN);
    const album = { media_group_id: "g1" };
    await manda(t, foto("a1", album), foto("a2", album), foto("a3", album));
    expect(w.said()).toEqual(["De qual negócio são essas fotos?"]);
    expect([...(await midias(t, ids.tina)), ...(await midias(t, ids.sweet))]).toEqual([]);
    // Uma foto atrasada entra na mesma espera, sem nova pergunta.
    await manda(t, foto("a4", album));
    expect(w.perguntas()).toHaveLength(1);
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(await midias(t, ids.sweet)).toHaveLength(4);
    expect(await midias(t, ids.tina)).toEqual([]);
    expect(w.said().filter((x) => /vou guardar em/i.test(x))).toEqual(["Certo, vou guardar em <b>Sweet Premium Empório</b>."]);
    // Toque repetido no botão velho: só diz como ficou.
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(w.said()).toContain("Já está em <b>Sweet Premium Empório</b>.");
    expect(await midias(t, ids.sweet)).toHaveLength(4);
  });

  it("a pergunta aceita o nome por escrito e o pedido que veio junto segue sozinho", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    await manda(t, foto("b1"), diz("faz um post com ela"));
    expect(w.perguntas()).toHaveLength(1);
    await manda(t, diz("é do sweet"));
    expect(await midias(t, ids.sweet)).toHaveLength(1);
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post com ela"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });

  it("assunto claro: usa, diz qual é uma vez, e o botão de correção leva as fotos de verdade", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const album = { media_group_id: "g2" };
    await manda(t, foto("c1", album), foto("c2", album));
    expect(w.said().filter((x) => x.startsWith("Vou guardar em <b>Tina Pizzaria</b>"))).toHaveLength(1);
    const antes = await midias(t, ids.tina);
    expect(antes).toHaveLength(2);
    expect(await t.run((ctx) => ctx.db.query("posts").collect())).toEqual([]);

    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(w.said()).toContain("Pronto, passei os 2 arquivos para <b>Sweet Premium Empório</b>.");
    expect(await midias(t, ids.tina)).toEqual([]);
    const depois = await midias(t, ids.sweet);
    expect(depois.map((m) => m.storageId).sort()).toEqual(antes.map((m) => m.storageId).sort());
    expect((await sessao(t)).businessId).toBe(ids.sweet);
    // A foto seguinte do mesmo álbum acompanha a correção.
    await manda(t, foto("c3", album));
    expect(await midias(t, ids.sweet)).toHaveLength(3);
  });

  it("corrige por escrito", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, foto("d1"));
    await manda(t, diz("não, essa é do sweet"));
    expect(w.said()).toContain("Pronto, passei o arquivo para <b>Sweet Premium Empório</b>.");
    expect(await midias(t, ids.sweet)).toHaveLength(1);
    expect(await midias(t, ids.tina)).toEqual([]);
  });

  it("foto já usada em post não sai do negócio", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, foto("e1"));
    const [m] = await midias(t, ids.tina);
    const p = await postEsperando(t, ids.tina, "Com a foto");
    await t.run((ctx) => ctx.db.patch(p, { takes: [{ mediaId: m._id, start: 0, end: 3, overlay: "" }] }));
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(w.said().at(-1)).toBe("Esse arquivo já está em uso em <b>Tina Pizzaria</b> e ficou lá.");
    expect(await midias(t, ids.sweet)).toEqual([]);
    expect((await midias(t, ids.tina)).map((x) => x._id)).toContain(m._id);
  });

  it("legenda com o nome decide o álbum inteiro; citou outro há pouco, a foto sem nome pergunta", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const album = { media_group_id: "g3" };
    await manda(t, foto("f1", album), foto("f2", { ...album, caption: "novidades do Sweet" }));
    expect(w.perguntas()).toEqual([]);
    expect(await midias(t, ids.sweet)).toHaveLength(2);
    await assunto(t, ids.tina, dono);
    await manda(t, diz("como está a agenda do sweet?"));
    await vi.advanceTimersByTimeAsync(MIN);
    await manda(t, foto("f3"));
    expect(w.perguntas()).toHaveLength(1);
  });

  it("o que aparece na foto é de outro ramo: pergunta uma vez e segura o post automático", async () => {
    const { t, ids, dono } = await setup(["tina", "pet"]);
    const w = mundo();
    w.state.visto = "cachorro comendo ração no pote";
    await assunto(t, ids.tina, dono);
    const album = { media_group_id: "g4" };
    await manda(t, foto("h1", album), foto("h2", album));
    await corre(t, 60000);
    expect(w.said().filter((x) => x === "Guardei em <b>Tina Pizzaria</b>, mas parece ser de <b>pet shop tanaka</b>. De qual negócio é?")).toHaveLength(1);
    await corre(t, 4 * MIN);
    expect((await t.run((ctx) => ctx.db.get(ids.tina)))?.postRoutine?.lastDay).toBeUndefined();
    await manda(t, toca(w.botao("pet shop tanaka")));
    expect(await midias(t, ids.pet)).toHaveLength(2);
    expect(await midias(t, ids.tina)).toEqual([]);
  });

  it("sem permissão de enviar fotos: o negócio não é oferecido e o nome citado é recusado", async () => {
    const { t, ids } = await setup(["tina", "sweet", "quimie"], { sweet: "atendimento" });
    const w = mundo();
    await manda(t, foto("i1"));
    expect(w.teclas(w.perguntas()[0]).map((b) => b.text)).toEqual(["Quimie", "Tina Pizzaria"]);
    await manda(t, foto("i2", { caption: "é do sweet" }));
    expect(w.said().at(-1)).toBe("Você não pode mandar fotos para <b>Sweet Premium Empório</b>. Peça ao dono do negócio.");
    expect(await midias(t, ids.sweet)).toEqual([]);
  });
});

describe("corridas", () => {
  it("'essas são do sweet' logo atrás do álbum vale para o álbum, sem passar pelo negócio errado", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const album = { media_group_id: "k1" };
    await manda(t, foto("k1", album), foto("k2", album), diz("essas são do sweet"));
    expect(await midias(t, ids.sweet)).toHaveLength(2);
    expect(await midias(t, ids.tina)).toEqual([]);
    expect(w.perguntas()).toEqual([]);
  });

  it("corrigiu enquanto a foto ainda baixava: ela já entra no negócio certo", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    w.state.baixando = async () => {
      w.state.baixando = null;
      const [, loteId, chave] = w.botao("Sweet Premium Empório").data.split(":");
      const out = await t.mutation(internal.qualNegocio.responder, { provider: "telegram", address: String(DONO), loteId, chave });
      expect(out.msgs[0]).toMatchObject({ text: "Pronto, passei o arquivo para *Sweet Premium Empório*." });
    };
    await manda(t, foto("m1"));
    expect(await midias(t, ids.tina)).toEqual([]);
    expect(await midias(t, ids.sweet)).toHaveLength(1);
  });

  it("texto que cruzou com a pergunta espera junto; mais tarde, sem resposta, a pergunta se repete", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    await manda(t, diz("faz um post"));
    await manda(t, diz("de dia dos pais"));
    expect(w.perguntas()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(MIN);
    await manda(t, diz("com desconto não"));
    expect(w.perguntas()).toHaveLength(2);
    await manda(t, toca(w.botao("Tina Pizzaria")));
    const ditos = (await pedidos(t, ids.tina)).join("\n");
    for (const x of ["faz um post", "de dia dos pais", "com desconto não"]) expect(ditos).toContain(x);
    expect(await pedidos(t, ids.sweet)).toEqual([]);
  });
});

describe("áudio", () => {
  it("transcreve e depois decide, como no texto", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    w.state.ouvido = "faz um post do sweet";
    await assunto(t, ids.tina, dono);
    await manda(t, { update_id: ++seq, message: { ...base(DONO), voice: { file_id: "voz", file_unique_id: "v", duration: 3, mime_type: "audio/ogg", file_size: 20 } } });
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post do sweet"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });

  it("áudio em dúvida espera a resposta com o que foi dito, sem transcrever de novo", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    w.state.ouvido = "faz um post";
    await manda(t, { update_id: ++seq, message: { ...base(DONO), voice: { file_id: "voz", file_unique_id: "v", duration: 3, mime_type: "audio/ogg", file_size: 20 } } });
    expect(w.perguntas()).toHaveLength(1);
    w.state.ouvido = "outra coisa";
    await manda(t, toca(w.botao("Tina Pizzaria")));
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post"]);
  });
});

describe("3: pedido genérico", () => {
  it("sem assunto pergunta e depois faz; com assunto recente segue e diz qual", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    await manda(t, diz("faz um post"));
    expect(w.said()).toEqual(["Para qual negócio eu faço?"]);
    await manda(t, toca(w.botao("Tina Pizzaria")));
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post"]);
    await manda(t, diz("posta um story"));
    expect(w.perguntas()).toHaveLength(1);
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post", "posta um story"]);
    expect(w.said().at(-1)).toMatch(/^<b>Tina Pizzaria<\/b>/);
    expect(await pedidos(t, ids.sweet)).toEqual([]);
  });

  it("resposta tarde demais: avisa que não guardou", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    await manda(t, diz("faz um post"));
    const b = w.botao("Tina Pizzaria");
    vi.setSystemTime(Date.now() + 7 * 60 * MIN);
    await manda(t, toca(b));
    expect(w.said().at(-1)).toMatch(/^Passou muito tempo/);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });
});

describe("5 e 7: OK e avisos", () => {
  it("aviso diz o negócio; 'Pode' com dois cartões pergunta e aprova só o escolhido", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const a = await pedeOk(t, ids.tina, dono, "Pizza da casa");
    const b = await pedeOk(t, ids.sweet, dono, "Cesta de Natal");
    expect(w.said().some((x) => x.startsWith("<b>Tina Pizzaria</b>") && /Posso postar\?/.test(x))).toBe(true);
    expect(w.said().some((x) => x.startsWith("<b>Sweet Premium Empório</b>") && /Posso postar\?/.test(x))).toBe(true);
    await manda(t, diz("Pode"));
    expect(w.said().at(-1)).toBe("Tem coisa esperando a sua resposta em mais de um negócio. Você está respondendo sobre qual?");
    expect([(await post(t, a))?.status, (await post(t, b))?.status]).toEqual(["aprovacao", "aprovacao"]);
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect((await post(t, a))?.status).toBe("aprovacao");
    expect((await post(t, b))?.status).not.toBe("aprovacao");
  });

  it("um cartão só, de outro negócio: 'Pode' vale para ele e a resposta diz o nome", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const b = await pedeOk(t, ids.sweet, dono, "Cesta de Natal");
    await manda(t, diz("pode"));
    expect((await post(t, b))?.status).not.toBe("aprovacao");
    expect(w.said().some((x) => /^<b>Sweet Premium Empório<\/b>\n(Combinado|Pronto)/.test(x))).toBe(true);
  });

  it("[Quero mudar] no post de um negócio com a conversa em outro: a mudança vai para o post certo", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await pedeOk(t, ids.sweet, dono, "Cesta de Natal");
    await assunto(t, ids.tina, dono);
    await manda(t, toca(w.botao("Quero mudar")));
    await manda(t, diz("troca o título"));
    expect(await pedidos(t, ids.sweet)).toEqual(["troca o título"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });

  it("responder em cima do aviso vale para o negócio dele", async () => {
    const { t, ids, dono } = await setup();
    const w = mundo();
    await t.action(internal.messaging.notifyMember, { businessId: ids.sweet, userId: dono, text: "Chegou uma avaliação nova." });
    await corre(t);
    const aviso = w.enviadas().at(-1)!;
    expect(String(aviso.body.text)).toBe("<b>Sweet Premium Empório</b>\nChegou uma avaliação nova.");
    await assunto(t, ids.tina, dono, 0);
    await manda(t, diz("responde que agradecemos", { reply_to_message: { message_id: aviso.id } }));
    expect(await pedidos(t, ids.sweet)).toEqual(["responde que agradecemos"]);
  });
});

describe("isolamento", () => {
  it("negócio de outra pessoa nunca é opção, nem citado, nem por botão forjado", async () => {
    const { t, ids } = await setup();
    const w = mundo();
    await manda(t, diz("faz um post da Quimie"));
    expect(w.teclas(w.perguntas()[0]).map((b) => b.text)).toEqual(["Sweet Premium Empório", "Tina Pizzaria"]);
    const b = w.botao("Tina Pizzaria");
    // O mesmo botão, tocado por quem não é da casa.
    await manda(t, toca(b, ESTRANHO));
    expect(await pedidos(t, ids.tina)).toEqual([]);
    // E com a chave trocada.
    await manda(t, toca({ ...b, data: b.data.replace(/[a-z0-9]+$/, "zzzz") }));
    expect(w.said().at(-1)).toMatch(/Não achei esse negócio/);
    expect(await pedidos(t, ids.quimie)).toEqual([]);
  });

  it("perdeu o acesso entre a pergunta e o toque: nada é guardado lá", async () => {
    const { t, ids } = await setup(["tina", "sweet", "quimie"]);
    const w = mundo();
    await manda(t, foto("z1"));
    const b = w.botao("Sweet Premium Empório");
    await t.run(async (ctx) => {
      for (const m of await ctx.db.query("memberships").collect()) if (m.businessId === ids.sweet) await ctx.db.delete(m._id);
    });
    await manda(t, toca(b));
    expect(await midias(t, ids.sweet)).toEqual([]);
    expect(w.said().at(-1)).toMatch(/Não achei esse negócio/);
  });
});

describe("negócio dela que ainda não está neste Telegram", () => {
  const OFERTA = "Você também cuida de <b>Sweet Premium Empório</b>. Quer cuidar dele por aqui também?";
  const ligado = (t: T, b: Id<"businesses">) =>
    t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", b)).collect()).map((m) => m.telegramUserId ?? null));
  const como = (t: T, userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao` });
  const conecta = async (t: T, userId: Id<"users">, businessId: Id<"businesses">, id = DONO) => {
    const { link } = await como(t, userId).mutation(api.telegram.createLinkCode, { businessId });
    await manda(t, diz(`/start ${new URL(link).searchParams.get("start")}`, {}, id));
  };
  const so = (papeis = {}) => setup(["tina"], papeis, ["sweet"]);

  it("Conectar Telegram liga todos os dela, diz os nomes, e não mexe em outra conta, outra pessoa nem demo", async () => {
    const { t, ids, dono } = await setup([], {}, ["tina", "sweet", "pet"]);
    const w = mundo();
    const colega = await t.run(async (ctx) => {
      const pet = await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.pet)).first();
      await ctx.db.patch(pet!._id, { telegramUserId: "777" });
      const colega = await ctx.db.insert("users", { email: "colega@exemplo.com.br" });
      await ctx.db.insert("memberships", { userId: colega, businessId: ids.sweet, role: "dono", createdAt: AGORA });
      await ctx.db.patch(ids.quimie, { isDemo: true });
      await ctx.db.insert("memberships", { userId: dono, businessId: ids.quimie, role: "dono", createdAt: AGORA });
      return colega;
    });
    await conecta(t, dono, ids.tina);
    expect(w.said().at(-1)).toMatch(/^Pronto! Por aqui eu cuido de <b>Tina Pizzaria<\/b> e <b>Sweet Premium Empório<\/b>\./);
    expect(await ligado(t, ids.tina)).toEqual([String(DONO)]);
    expect(await ligado(t, ids.pet)).toEqual(["777"]);
    expect(await ligado(t, ids.quimie)).toEqual([null, null]);
    const sweet = await t.run((ctx) => ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.sweet)).collect());
    expect(sweet.find((m) => m.userId === dono)?.telegramUserId).toBe(String(DONO));
    expect(sweet.find((m) => m.userId === colega)?.telegramUserId).toBeUndefined();
  });

  it("citou o outro: oferece sem fazer no errado; com o Sim, liga e o pedido segue", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"));
    expect(w.said()).toEqual([OFERTA]);
    expect(w.teclas(w.enviadas()[0]).map((b) => b.text)).toEqual(["Sim", "Agora não"]);
    expect(await ligado(t, ids.sweet)).toEqual([null]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
    const sim = w.botao("Sim");
    await manda(t, toca(sim));
    expect(await ligado(t, ids.sweet)).toEqual([String(DONO)]);
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post do sweet"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
    // Toque repetido no botão velho: nada de novo.
    await manda(t, toca(sim));
    expect(await pedidos(t, ids.sweet)).toHaveLength(1);
  });

  it("Agora não: nada é feito nem ligado; mandar de novo vale para o daqui", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"));
    await manda(t, toca(w.botao("Agora não")));
    expect(w.said().at(-1)).toBe("Tudo bem. Não fiz esse pedido. Se for para <b>Tina Pizzaria</b>, mande de novo.");
    expect([...(await pedidos(t, ids.tina)), ...(await pedidos(t, ids.sweet))]).toEqual([]);
    await manda(t, diz("faz um post da parceria com o sweet"));
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post da parceria com o sweet"]);
    expect(await ligado(t, ids.sweet)).toEqual([null]);
    // Bem depois, falar dele oferece outra vez.
    await corre(t, 11 * MIN);
    await manda(t, diz("faz um post do sweet"));
    expect(w.said().at(-1)).toBe(OFERTA);
  });

  it("sim e não por escrito respondem a oferta", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"));
    await manda(t, diz("agora não"));
    expect(w.said().at(-1)).toContain("Não fiz esse pedido");
    await corre(t, 11 * MIN);
    await manda(t, diz("faz um post do sweet"));
    await manda(t, diz("sim"));
    expect(await ligado(t, ids.sweet)).toEqual([String(DONO)]);
    expect(await pedidos(t, ids.sweet)).toEqual(["faz um post do sweet"]);
    expect(await pedidos(t, ids.tina)).toEqual([]);
  });

  it("um sim solto com post esperando o OK não publica nem liga: só o botão resolve", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const p = await pedeOk(t, ids.tina, dono, "Pizza de sexta");
    await manda(t, diz("faz um post do sweet"));
    await manda(t, diz("sim"));
    expect((await post(t, p))?.status).toBe("aprovacao");
    expect(await ligado(t, ids.sweet)).toEqual([null]);
    expect(w.said().slice(-2)).toEqual(["Antes, me diga aqui embaixo:", OFERTA]);
  });

  it("o que não fala do outro segue direto no daqui, sem recado novo", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono, 3 * 60 * MIN);
    await manda(t, diz("faz um post de pizza"));
    expect(await pedidos(t, ids.tina)).toEqual(["faz um post de pizza"]);
    expect(w.said()).toEqual(["Certo."]);
  });

  it("foto sem dono: pergunta uma vez com ele entre as opções; tocar nele liga e guarda lá", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono, 3 * 60 * MIN);
    const album = { media_group_id: "h1" };
    await manda(t, foto("h1", album), foto("h2", album));
    expect(w.said()).toEqual(["De qual negócio são essas fotos?"]);
    await manda(t, toca(w.botao("Sweet Premium Empório")));
    expect(await ligado(t, ids.sweet)).toEqual([String(DONO)]);
    expect(await midias(t, ids.sweet)).toHaveLength(2);
    expect(await midias(t, ids.tina)).toEqual([]);
  });

  it("escolheu o daqui: não pergunta mais nas próximas fotos, e o outro segue desligado", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono, 3 * 60 * MIN);
    await manda(t, foto("i1"));
    await manda(t, toca(w.botao("Tina Pizzaria")));
    await corre(t, 45 * MIN);
    const antes = w.said().length;
    await manda(t, foto("i2"));
    expect(w.perguntas()).toHaveLength(1);
    expect(w.said().slice(antes).join()).not.toMatch(/Vou guardar|Sweet/);
    expect(await midias(t, ids.tina)).toHaveLength(2);
    expect(await ligado(t, ids.sweet)).toEqual([null]);
  });

  it("álbum com o nome na legenda: uma oferta só, e o Sim guarda todas lá", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    const album = { media_group_id: "j1" };
    await manda(t, foto("j1", { ...album, caption: "essas são do sweet" }), foto("j2", album), foto("j3", album));
    expect(w.said()).toEqual([OFERTA]);
    await manda(t, toca(w.botao("Sim")));
    expect(await midias(t, ids.sweet)).toHaveLength(3);
    expect(await midias(t, ids.tina)).toEqual([]);
  });

  it("avisou que ia mandar fotos dele: as que chegam esperam a mesma resposta", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("vou mandar umas fotos do sweet"));
    await manda(t, foto("k1"));
    expect(w.said()).toEqual([OFERTA]);
    await manda(t, toca(w.botao("Agora não")));
    expect(w.said().at(-1)).toContain("Não guardei essa foto");
    expect([...(await midias(t, ids.tina)), ...(await midias(t, ids.sweet))]).toEqual([]);
  });

  it("corrige fotos já guardadas para ele: só depois do Sim", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, foto("l1"));
    expect(await midias(t, ids.tina)).toHaveLength(1);
    await manda(t, diz("não, essa é do sweet"));
    expect(w.said()).toContain(OFERTA);
    expect(await midias(t, ids.tina)).toHaveLength(1);
    await manda(t, toca(w.botao("Sim")));
    expect(w.said().join("\n")).toContain("passei o arquivo para <b>Sweet Premium Empório</b>");
    expect(await midias(t, ids.sweet)).toHaveLength(1);
    expect(await midias(t, ids.tina)).toEqual([]);
  });

  it("desligou de propósito: só falar com o Ravi não religa, e o botão velho não vale mais", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"));
    const sim = w.botao("Sim");
    await como(t, dono).mutation(api.telegram.unlink, { businessId: ids.tina });
    await manda(t, toca(sim), diz("faz um post do sweet"), foto("m1"));
    expect([...(await ligado(t, ids.tina)), ...(await ligado(t, ids.sweet))]).toEqual([null, null]);
    expect([...(await pedidos(t, ids.tina)), ...(await pedidos(t, ids.sweet))]).toEqual([]);
  });

  it("botão velho: saiu do negócio, ou ele foi ligado em outra conta, e o Sim não liga", async () => {
    for (const caso of ["saiu", "outra conta"]) {
      const { t, ids, dono } = await so();
      const w = mundo();
      await assunto(t, ids.tina, dono);
      await manda(t, diz("faz um post do sweet"));
      await t.run(async (ctx) => {
        const m = await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.sweet)).first();
        if (caso === "saiu") await ctx.db.delete(m!._id);
        else await ctx.db.patch(m!._id, { telegramUserId: "777" });
      });
      await manda(t, toca(w.botao("Sim")));
      expect(await ligado(t, ids.sweet)).toEqual(caso === "saiu" ? [] : ["777"]);
      expect([...(await pedidos(t, ids.tina)), ...(await pedidos(t, ids.sweet))]).toEqual([]);
    }
  });

  it("o botão de uma pessoa não serve para outra", async () => {
    const { t, ids, dono } = await so();
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await t.run(async (ctx) => {
      const quimie = await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.quimie)).first();
      await ctx.db.patch(quimie!._id, { telegramUserId: String(ESTRANHO) });
    });
    await manda(t, diz("faz um post do sweet"));
    await manda(t, toca(w.botao("Sim"), ESTRANHO));
    expect(await ligado(t, ids.sweet)).toEqual([null]);
  });

  it("quem só está no negócio de outra pessoa pelo telefone que ela digitou não chega aos próprios daqui", async () => {
    const { t, ids, dono } = await so({ tina: "atendimento" });
    const w = mundo();
    await assunto(t, ids.tina, dono);
    await manda(t, diz("faz um post do sweet"), foto("n1"));
    expect(w.said().join()).not.toContain("Sweet");
    const status = () => como(t, dono).query(api.telegram.linkStatus, { businessId: ids.sweet });
    expect((await status()).canReuse).toBe(false);
    await expect(como(t, dono).mutation(api.telegram.reuseTelegram, { businessId: ids.sweet })).rejects.toThrow("Conectar Telegram");
    // Ligou ela mesma, pelo código: aí vale.
    await t.run(async (ctx) => {
      const m = await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.tina)).first();
      await ctx.db.patch(m!._id, { telegramProvado: String(DONO) });
    });
    expect((await status()).canReuse).toBe(true);
  });

  it("negócio novo no app: um toque usa o mesmo Telegram, só para este negócio e esta pessoa", async () => {
    const { t, ids, dono } = await setup(["tina"], {}, ["sweet", "pet"]);
    const outra = await t.run(async (ctx) => (await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", ids.quimie)).first())!.userId);
    expect((await como(t, dono).query(api.telegram.linkStatus, { businessId: ids.sweet })).canReuse).toBe(true);
    expect((await como(t, outra).query(api.telegram.linkStatus, { businessId: ids.quimie })).canReuse).toBe(false);
    await como(t, dono).mutation(api.telegram.reuseTelegram, { businessId: ids.sweet });
    expect(await ligado(t, ids.sweet)).toEqual([String(DONO)]);
    expect(await ligado(t, ids.pet)).toEqual([null]);
    await expect(como(t, outra).mutation(api.telegram.reuseTelegram, { businessId: ids.quimie })).rejects.toThrow();
    await expect(como(t, outra).mutation(api.telegram.reuseTelegram, { businessId: ids.pet })).rejects.toThrow();
  });
});
