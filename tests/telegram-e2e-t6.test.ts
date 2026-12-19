// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// T6 · editar o post inteiro só pela conversa, ponta a ponta no banco (convex-test, Gemini roteirizado);
// o comportamento com o modelo real é medido em tests/eval/t6-edicao.test.ts.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const YUKI = 720001;

type Part = Record<string, unknown>;
/** Uma volta do modelo: recebe o corpo do pedido (para ler os resultados das ferramentas) e devolve as partes. */
type Turn = (body: { contents: Array<{ role: string; parts: Part[] }> }) => Part[];

const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args } });
const text = (t: string): Part => ({ text: t });
function mockWorld(script: Turn[]) {
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  const gemini: Array<Parameters<Turn>[0]> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        // Só o copiloto manda `tools`; o resto (transcrição do áudio) recebe o JSON da transcrição.
        const parts = body.tools
          ? (gemini.push(body), (script.shift() ?? (() => [text("Certo.")]))(body))
          : [text(JSON.stringify({ texto: "Acabou o pão de alho." }))];
        const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
        if (url.includes(":streamGenerateContent"))
          return new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return Response.json(payload);
      }
      if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`))
        return new Response(new Uint8Array([0x4f, 0x67, 0x67, 0x53]), { headers: { "content-type": "audio/ogg" } });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m || m[1] !== TOKEN) return Response.json({ ok: false }, { status: 401 });
      tg.push({ method: m[2], body });
      if (m[2] === "getFile") return Response.json({ ok: true, result: { file_id: body.file_id, file_size: 4, file_path: "voice/f.oga" } });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const sent = () => tg.filter((c) => c.method === "sendMessage");
  const texts = (chat?: number) =>
    sent()
      .filter((c) => chat === undefined || String(c.body.chat_id) === String(chat))
      .map((c) => String(c.body.text));
  /** callback_data do último botão "Confirmar" enviado. */
  const confirmData = () => {
    const kb = sent()
      .map((c) => c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)
      .filter((r) => r?.inline_keyboard)
      .at(-1);
    return kb?.inline_keyboard?.flat().find((b) => b.text.includes("Confirmar") || b.text.includes("Sim, pode"))?.callback_data;
  };
  /** callback_data do último botão cujo texto bate (P1: as opções do cartão de aprovação). */
  const buttonData = (re: RegExp) => {
    for (const c of [...sent()].reverse()) {
      const kb = (c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)?.inline_keyboard;
      const b = kb?.flat().find((x) => re.test(x.text));
      if (b) return b.callback_data;
    }
    return undefined;
  };
  const buttons = () =>
    sent().flatMap((c) =>
      ((c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string }>> } | undefined)?.inline_keyboard ?? []).flat().map((b) => b.text),
    );
  return { tg, gemini, texts, confirmData, buttonData, buttons };
}

let seq = 8000;
const nowSec = () => Math.floor(Date.now() / 1000);
const msg = (extra: Record<string, unknown>, who = YUKI) => ({
  update_id: ++seq,
  message: {
    message_id: seq,
    from: { id: who, is_bot: false, first_name: "Yuki" },
    chat: { id: who, type: "private" },
    date: nowSec(),
    ...extra,
  },
});
const click = (data: string, who = YUKI) => ({
  update_id: ++seq,
  callback_query: {
    id: `cb-${seq}`,
    from: { id: who, is_bot: false, first_name: "Yuki" },
    message: { message_id: 1, chat: { id: who, type: "private" }, date: nowSec() },
    data,
  },
});

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const demoUser = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    const business = await ctx.db.insert("businesses", {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/" },
      goal: "",
      slug: "bora-comer",
      name: "Bora Comer",
      isDemo: true,
    });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: business, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: business, role: "convidado", createdAt: now });
    const media = (filename: string, description: string, tags: string[]) =>
      ctx.db.insert("media", { businessId: business, filename, contentType: "image/jpeg", kind: "image", status: "pronto", description, tags, createdAt: now });
    const smash = await media("smash.jpg", "Smash burger com queijo", ["smash", "burger"]);
    const batata = await media("batata.jpg", "Batata rústica com molho", ["batata"]);
    const shake = await media("shake.jpg", "Milkshake de chocolate", ["milkshake"]);
    const delivery = await media("delivery.jpg", "Sacola do delivery sendo entregue", ["delivery", "entrega"]);
    const takes = [
      { mediaId: smash, start: 0, end: 3, overlay: "Smash na chapa" },
      { mediaId: batata, start: 0, end: 3, overlay: "Batata da casa" },
      { mediaId: shake, start: 0, end: 3, overlay: "Milkshake gelado" },
    ];
    const post = (title: string, status: "aprovacao" | "agendado" | "publicado", format: "carrossel" | "reel" = "carrossel") =>
      ctx.db.insert("posts", {
        businessId: business,
        origin: "manual",
        title,
        format,
        hook: `${title}: vem ver`,
        takes,
        caption: `${title} chegou. Peça pelo WhatsApp!`,
        hashtags: ["#curitiba", "#hamburguer"],
        cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 2 * 86400000,
        rationale: "",
        status,
        render: format === "reel" ? { status: "pronto", url: "https://x.test/velho.mp4" } : { status: "preview" },
        createdAt: now,
      });
    return {
      demoUser,
      guest,
      business,
      delivery,
      combo: await post("Combo da semana", "aprovacao"),
      reel: await post("Bastidores", "aprovacao", "reel"),
      scheduled: await post("Noite do hambúrguer", "agendado"),
      published: await post("Brunch de domingo", "publicado"),
    };
  });
  return { t, ids };
}
type T = Awaited<ReturnType<typeof setup>>["t"];

const send = (t: T, body: unknown) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
    body: JSON.stringify(body),
  });
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

/** Yuki vincula o Telegram com um código gerado na sessão de CONVIDADO (o caso real). */
async function linkAsGuest(t: T, ids: Awaited<ReturnType<typeof setup>>["ids"], who = YUKI) {
  const { link } = await t
    .withIdentity({ subject: `${ids.guest}|sessao-guest` })
    .mutation(api.telegram.createLinkCode, { businessId: ids.business });
  await send(t, msg({ text: `/start ${new URL(link).searchParams.get("start")}` }, who));
  await drain(t);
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
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});


const lastAssistant = (t: T) =>
  t.run(async (ctx) => (await ctx.db.query("chatMessages").collect()).filter((m) => m.role === "assistant").at(-1)!);

describe("T6: editar o post inteiro pela conversa (Telegram)", () => {
  it("1+3 · texto do 2º slide e hashtag direto, sem cartão: antes → depois e Aprovar / Ver prévia / Mudar mais", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [
        call("editar_post", { post_id: ids.combo, onde: "2", texto: "Batata rústica crocante" }),
        call("editar_post", { post_id: ids.combo, hashtags_tirar: "#hamburguer", hashtags_por: "#combo" }),
      ],
      () => [text("Pronto, mudei as duas coisas.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "no combo muda o texto do 2º slide para Batata rústica crocante e troca #hamburguer por #combo" }));
    await drain(t);
    expect(w.confirmData()).toBeUndefined();
    const p = (await t.run((ctx) => ctx.db.get(ids.combo)))!;
    expect(p.takes.map((x) => x.overlay)).toEqual(["Smash na chapa", "Batata rústica crocante", "Milkshake gelado"]);
    expect(p.hashtags).toEqual(["#curitiba", "#combo"]);
    expect(p.status).toBe("aprovacao");
    const last = w.texts(YUKI).at(-1)!;
    expect(last).toMatch(/Mudei:[\s\S]*Slide 2: “Batata da casa” → “Batata rústica crocante”[\s\S]*#hamburguer/);
    expect(last).not.toMatch(/autonomia/);
    expect(w.buttons().slice(-3)).toEqual(["Aprovar", "Ver prévia", "Mudar mais"]);
  });

  it("5 · foto do slide pela descrição: busca na galeria (tags e descrição)", async () => {
    const { t, ids } = await setup();
    mockWorld([() => [call("editar_post", { post_id: ids.combo, onde: "segundo", foto: "a do entregador do delivery" })], () => [text("Troquei.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "usa a foto do entregador no segundo slide do combo" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.combo)))!.takes[1].mediaId).toBe(ids.delivery);
  });

  it("10 · Reel: mexer na tela descarta o vídeo velho; Ver prévia manda a prévia de novo", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("editar_post", { post_id: ids.reel, onde: "cena 3", texto: "Shake de chocolate" })], () => [text("Feito.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "no reel bastidores muda o texto da cena 3 para Shake de chocolate" }));
    await drain(t);
    const p = (await t.run((ctx) => ctx.db.get(ids.reel)))!;
    expect(p.takes[2].overlay).toBe("Shake de chocolate");
    expect(p.render.status).toBe("preview");
    expect(w.texts(YUKI).join("\n---\n")).toMatch(/vídeo sai de novo/);
    const before = w.tg.length;
    await send(t, click(w.buttonData(/Ver prévia/)!));
    await drain(t);
    // Sem o render do servidor configurado: o link da prévia (onde o vídeo é gerado).
    expect(w.tg.slice(before).some((c) => /pr[ée]via|Gerar vídeo|Reel/i.test(String(c.body.text ?? c.body.caption ?? "")))).toBe(true);
  });

  it("Mudar mais: diz o que dá para mudar, sem chamar o modelo", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("editar_post", { post_id: ids.combo, titulo: "Combo especial" })], () => [text("Feito.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "muda o título do combo para Combo especial" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.combo)))!.title).toBe("Combo especial");
    const calls = w.gemini.length;
    await send(t, click(w.buttonData(/Mudar mais/)!));
    await drain(t);
    expect(w.gemini.length).toBe(calls);
    expect(w.texts(YUKI).at(-1)).toMatch(/hashtags/);
  });

  it("cartão de aprovação aberto: editar e tocar em Aprovar reabre o cartão (não fica em silêncio)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("aprovar_post", { post_id: ids.combo })],
      () => [text("Quando publico?")],
      () => [call("editar_post", { post_id: ids.combo, hashtags_por: "#smash" })],
      () => [text("Pus.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "aprova o combo" }));
    await drain(t);
    expect(w.buttons()).toContain("Publicar agora");
    await send(t, msg({ text: "antes põe a hashtag #smash no combo" }));
    await drain(t);
    const n = w.buttons().filter((b) => b === "Publicar agora").length;
    await send(t, click(w.buttonData(/^Aprovar$/)!));
    await drain(t);
    expect(w.buttons().filter((b) => b === "Publicar agora").length).toBe(n + 1);
  });

  it("agendado: edita, sai da agenda, volta a esperar o OK e avisa", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.scheduled, { ownerChoice: { at: Date.now(), channel: "telegram" } }));
    const w = mockWorld([() => [call("editar_post", { post_id: ids.scheduled, hashtags_por: "#noite" })], () => [text("Pus.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "põe #noite na noite do hambúrguer" }));
    await drain(t);
    const p = (await t.run((ctx) => ctx.db.get(ids.scheduled)))!;
    expect(p.hashtags).toContain("#noite");
    expect(p.status).toBe("aprovacao");
    expect(p.ownerChoice).toBeUndefined();
    expect(w.texts(YUKI).at(-1)).toMatch(/preciso do seu OK de novo/);
  });

  it("publicado: explica que o Instagram só deixa editar a legenda e oferece um novo; nada muda", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("editar_post", { post_id: ids.published, hashtags_por: "#brunch" })], () => [text("Feito!")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "põe #brunch no brunch de domingo" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.published)))!.hashtags).not.toContain("#brunch");
    const last = w.texts(YUKI).at(-1)!;
    expect(last).toMatch(/Instagram só deixa mudar a legenda/);
    expect(last).toMatch(/post novo/);
  });

  it("7 · mudar formato pede confirmação (gasta orçamento) e nada é gerado antes", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("mudar_formato", { post_id: ids.combo, formato: "reel" })], () => [text("Posso refazer como Reel?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "transforma o combo em reel" }));
    await drain(t);
    expect(w.confirmData()).toBeDefined();
    expect(await t.run((ctx) => ctx.db.query("copilotJobs").collect())).toHaveLength(0);
    expect((await lastAssistant(t)).pendingAction?.label).toMatch(/Refazer “Combo da semana” como Reel, com o mesmo tema/);
  });

  it("9 · refaz a cena 2: confirma, a Nina troca texto e foto (fora do post) e a prévia volta", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("refazer_cena", { post_id: ids.combo, onde: "2" })], () => [text("Posso refazer?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "refaz o slide 2 do combo" }));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.combo)))!.takes[1].overlay).toBe("Batata da casa");
    await send(t, click(w.confirmData()!));
    await drain(t);
    const p = (await t.run((ctx) => ctx.db.get(ids.combo)))!;
    expect(p.takes[1].mediaId).toBe(ids.delivery); // a única da galeria que o post ainda não usa
    expect(p.takes[1].overlay).not.toBe("Batata da casa");
    expect(w.texts(YUKI).some((x) => /Refiz essa parte/.test(x))).toBe(true);
  });

  it("refaz o vídeo: só depois do OK muda a direção, no estilo da frase do dono, e avisa", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.combo, { format: "reel" }));
    const w = mockWorld([() => [call("refazer_video", { post_id: ids.combo, pedido: "mais elegante" })], () => [text("Posso refazer?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "refaz o vídeo do combo mais elegante" }));
    await drain(t);
    expect((await lastAssistant(t)).pendingAction?.label).toMatch(/Refazer o vídeo de “Combo da semana” no estilo Revista/);
    expect((await t.run((ctx) => ctx.db.get(ids.combo)))!.direcao).toBeUndefined();
    await send(t, click(w.confirmData()!));
    await drain(t);
    const p = (await t.run((ctx) => ctx.db.get(ids.combo)))!;
    expect(p.direcao?.estilo).toBe("revista");
    expect(p.status).toBe("aprovacao");
    expect(w.texts(YUKI).some((x) => /Redesenhei o vídeo.*Revista/.test(x))).toBe(true);
  });

  it("L06 · mudar o horário de um post sem OK vira UM cartão 'Aprovar e agendar', sem instrução interna", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("reagendar_post", { post_id: ids.combo, quando: "sexta 20h" })],
      () => [text("esse post ainda não foi aprovado: chame aprovar_post com `quando` (o horário que o dono pediu)")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "quero mudar o horário do combo para sexta às 20h" }));
    await drain(t);
    const card = (await lastAssistant(t)).pendingAction!;
    expect(card.tool).toBe("aprovar_post");
    expect(card.label).toMatch(/Aprovar e agendar “Combo da semana” para/);
    for (const x of w.texts(YUKI)) expect(x).not.toMatch(/aprovar_post|`/);
  });

  it("papel sem permissão de posts: recusa clara", async () => {
    const { t, ids } = await setup();
    const threadId = await t.run(async (ctx) => {
      await ctx.db.patch(ids.business, { isDemo: false }); // fora da demo: membership comum
      const u = await ctx.db.insert("users", { email: "atende@x.com" });
      await ctx.db.insert("memberships", { userId: u, businessId: ids.business, role: "atendimento", createdAt: Date.now() });
      return ctx.db.insert("chatThreads", { businessId: ids.business, userId: u, title: "t", createdAt: Date.now(), updatedAt: Date.now() });
    });
    for (const tool of ["editar_post", "mudar_formato", "refazer_cena"]) {
      const out = await t.query(internal.copilot.proposeWrite, {
        threadId,
        tool,
        args: JSON.stringify({ post_id: ids.combo, titulo: "x", formato: "reel", onde: "2" }),
      });
      expect(out).toMatchObject({ final: true });
      expect((out as { erro: string }).erro).toMatch(/criar e editar posts/);
    }
  });
});
