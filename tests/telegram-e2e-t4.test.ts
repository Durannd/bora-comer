// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// T4 · fluxo de postagem pelo Telegram, ponta a ponta no banco (convex-test, Gemini roteirizado): as
// falhas das conversas reais de 29/11 e do eval com o modelo real (tests/eval/post-flow.test.ts).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const YUKI = 720001;
const BIA = 720002;

type Part = Record<string, unknown>;
/** Uma volta do modelo: recebe o corpo do pedido (para ler os resultados das ferramentas) e devolve as partes. */
type Turn = (body: { contents: Array<{ role: string; parts: Part[] }> }) => Part[];

const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args } });
const text = (t: string): Part => ({ text: t });
/** Resultados das ferramentas na última mensagem (o que o modelo recebeu de volta). */
const lastResults = (body: Parameters<Turn>[0]) =>
  (body.contents.at(-1)?.parts ?? []).map(
    (p) => (p.functionResponse as { response?: { resultado?: string } } | undefined)?.response?.resultado ?? "",
  );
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

let seq = 5000;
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
      ctas: {},
      goal: "",
      slug: "bora-comer",
      name: "Bora Comer",
      isDemo: true,
    });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: business, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: business, role: "convidado", createdAt: now });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", {
        businessId: business,
        filename: `f${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        createdAt: now,
      });
    const post = (title: string, status: "aprovacao" | "agendado") =>
      ctx.db.insert("posts", {
        businessId: business,
        origin: "manual",
        title,
        format: "foto",
        hook: "",
        takes: [],
        caption: "Smash duplo hoje",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 2 * 86400000,
        rationale: "",
        status,
        render: { status: "preview" },
        createdAt: now,
      });
    return {
      demoUser,
      guest,
      business,
      pending: await post("Smash da semana", "aprovacao"),
      pending2: await post("Batata rústica", "aprovacao"),
      scheduled: await post("Noite do hambúrguer", "agendado"),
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

describe("T4: fluxo de postagem no Telegram", () => {
  it('"deixa, cancela" com o cartão esperando cancela de verdade; ✅ depois avisa e não roda', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("rejeitar_post", { post_id: ids.pending })],
      () => [text("Posso descartar o Smash da semana?")],
      () => [text("Combinado, cancelei.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "descarta o smash" }));
    await drain(t);
    const data = w.confirmData()!;
    expect(data).toBeTruthy();
    await send(t, msg({ text: "deixa, cancela" }));
    await drain(t);
    await send(t, click(data));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
    expect(w.texts().at(-1)).toMatch(/foi cancelado/);
  });

  it("posta um post com promessa fora das ofertas: o cartão do bloqueio com 3 botões, sem a lista em texto", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.pending, { caption: "Smash duplo com frete grátis hoje!" }));
    const w = mockWorld([
      () => [call("aprovar_post", { post_id: ids.pending, quando: "agora" })],
      () => [text("Está bloqueado. Como quer seguir? 1. Cadastrar a oferta. 2. Pedir à Nina. 3. Publicar mesmo assim.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "posta o smash agora" }));
    await drain(t);
    const all = w.texts().join("\n");
    expect(all).not.toMatch(/1\. Cadastrar a oferta/);
    expect(all).toMatch(/não saiu/);
    expect(w.buttons()).toEqual(expect.arrayContaining([expect.stringMatching(/oferta/), "Pedir à Nina para reescrever"]));
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  // QA-T6: editar o rascunho é direto (sem cartão): o antes e depois e os botões Aprovar / Ver prévia / Mudar mais.
  it("legenda trocada pelo chat: direto, com o botão Aprovar (o próximo passo)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, legenda: "Smash duplo hoje, a partir das 11h30. Peça pelo WhatsApp!" })],
      () => [text("Pronto!")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "muda a legenda do smash, coloca q abre 11h30" }));
    await drain(t);
    expect(w.confirmData()).toBeUndefined();
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.caption).toMatch(/11h30/);
    expect(w.texts().at(-1)).toMatch(/Mudei:[\s\S]*legenda trocada/);
    expect(w.buttons().slice(-3)).toEqual(["Aprovar", "Ver prévia", "Mudar mais"]);
  });

  it("agendado com promessa chega na hora: 1 aviso só, com os 3 botões, mesmo com a publicação tentada 2 vezes", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.scheduled, { caption: "Noite do hambúrguer com frete grátis!", scheduledFor: Date.now() - 1000 }));
    const w = mockWorld([]);
    await linkAsGuest(t, ids);
    await t.action(internal.posts.publish, { postId: ids.scheduled });
    await drain(t);
    await t.action(internal.posts.publish, { postId: ids.scheduled });
    await drain(t);
    const notices = w.texts().filter((x) => /não saiu/.test(x));
    expect(notices).toHaveLength(1);
    expect(w.buttons()).toEqual(expect.arrayContaining([expect.stringMatching(/oferta/), "Pedir à Nina para reescrever"]));
    expect(w.texts().some((x) => /Feito/.test(x))).toBe(false);
    expect(w.tg.filter((c) => c.method === "sendMessage" && !String(c.body.text ?? "").trim())).toHaveLength(0);
    expect((await t.run((ctx) => ctx.db.get(ids.scheduled)))?.status).not.toBe("publicado");
  });

  it("2 pessoas na demo: o cartão de uma não chega à outra e o toque da outra não executa", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("rejeitar_post", { post_id: ids.pending })], () => [text("Posso descartar o Smash da semana?")]]);
    await linkAsGuest(t, ids, YUKI);
    await linkAsGuest(t, ids, BIA);
    const biaBefore = w.texts(BIA).length;
    await send(t, msg({ text: "descarta o smash" }, YUKI));
    await drain(t);
    const data = w.confirmData()!;
    expect(w.texts(BIA).length).toBe(biaBefore);
    await send(t, click(data, BIA));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
    expect(w.texts(BIA).some((x) => /Feito/.test(x))).toBe(false);
    await send(t, click(data, YUKI));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("rejeitado");
  });

  it('"sim" depois de oferecer o link rastreado: o link sai; "me manda o link do post" não o propõe', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("gerar_link_whatsapp", { post_id: ids.scheduled })],
      (body) => {
        expect(lastResults(body)[0]).toMatch(/não o link de WhatsApp/);
        return [text("Ainda não saiu. Quer que eu gere o link rastreado de WhatsApp?")];
      },
      () => [call("gerar_link_whatsapp", { post_id: ids.scheduled })],
      () => [text("Posso criar o link?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "me manda o link da noite do hambúrguer" }));
    await drain(t);
    expect(w.confirmData()).toBeUndefined();
    await send(t, msg({ text: "sim" }));
    await drain(t);
    expect(w.confirmData()).toBeTruthy();
  });

  it("posts_e_metricas traz dia da semana e hora do agendado (para responder \"quando sai?\")", async () => {
    const { t, ids } = await setup();
    const at = Date.UTC(2026, 11, 4, 22, 0); // sex., 04/12, 19:00 em Brasília
    await t.run((ctx) => ctx.db.patch(ids.scheduled, { scheduledFor: at }));
    let seen = "";
    mockWorld([
      () => [call("posts_e_metricas", {})],
      (body) => {
        seen = lastResults(body)[0];
        return [text("Sai sexta às 19h.")];
      },
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "qnd sai a noite do hamburguer?" }));
    await drain(t);
    expect(seen).toContain("sex., 04/12, 19:00");
  });

  it("cartão velho perde os botões no Telegram: depois do ✅ e depois do \"cancela\" por escrito", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("rejeitar_post", { post_id: ids.pending })],
      () => [text("Posso descartar o Smash da semana?")],
      () => [call("rejeitar_post", { post_id: ids.pending2 })],
      () => [text("Posso descartar a Batata rústica?")],
      () => [text("Combinado, cancelei.")],
    ]);
    await linkAsGuest(t, ids);
    const cardOf = () => w.tg.length; // message_id do mock = posição no log
    await send(t, msg({ text: "descarta o smash" }));
    await drain(t);
    const first = cardOf();
    await send(t, click(w.confirmData()!));
    await drain(t);
    const edits = () => w.tg.filter((c) => c.method === "editMessageReplyMarkup");
    expect(edits()).toHaveLength(1);
    expect(edits()[0].body).toMatchObject({ chat_id: String(YUKI), message_id: first, reply_markup: { inline_keyboard: [] } });
    await send(t, msg({ text: "descarta a batata" }));
    await drain(t);
    const second = cardOf();
    await send(t, msg({ text: "deixa, cancela" }));
    await drain(t);
    expect(edits()).toHaveLength(2);
    expect(edits()[1].body).toMatchObject({ message_id: second });
    expect((await t.run((ctx) => ctx.db.get(ids.pending2)))?.status).toBe("aprovacao");
  });

  it('"cancela" em cima do "quando publicar?": o toque seguinte responde o estado do post e não aprova', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("aprovar_post", { post_id: ids.pending })], () => [text("Quando publico o Smash?")], () => [text("Ok, cancelado.")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "aprova o smash" }));
    await drain(t);
    const now = w.buttonData(/^Publicar agora$/)!;
    expect(now).toBeTruthy();
    await send(t, msg({ text: "cancela" }));
    await drain(t);
    await send(t, click(now));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
    expect(w.texts().at(-1)).toMatch(/^Esse cartão foi cancelado: o post .*Smash da semana.* segue esperando o seu OK/);
  });

  it("resposta sem botão vem com sugestões; tocar numa = mandar o texto dela pelo mesmo fluxo", async () => {
    const { t, ids } = await setup();
    let modelo = 0;
    const w = mockWorld([
      () => [text("Sua nota no Google é 4,3.")],
      () => {
        modelo++;
        return [text("Bora! Sobre o que é o Reel?")];
      },
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "qual minha nota?" }));
    await drain(t);
    const kb = w.tg.at(-1)?.body.reply_markup as { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };
    const flat = kb.inline_keyboard.flat();
    expect(flat.length).toBeGreaterThanOrEqual(2);
    expect(flat.length).toBeLessThanOrEqual(3);
    expect(flat.every((b) => /^sg:[a-z_]+$/.test(b.callback_data))).toBe(true);
    // 2 posts esperando OK no setup: a fila é sugerida.
    expect(flat.map((b) => b.text)).toContain("Ver posts esperando meu OK");
    await send(t, click(flat[0].callback_data));
    await drain(t);
    // Pergunta frequente de leitura: respondida com os posts do banco, sem a IA, e com os botões de aprovar.
    expect(flat[0].text).toBe("Ver posts esperando meu OK");
    expect(modelo).toBe(0);
    const fila = w.tg.at(-1)!.body;
    expect(String(fila.text)).toMatch(/2 posts esperam o seu OK/);
    expect(JSON.stringify(fila.reply_markup)).toContain("Batata");
    const userMsgs = await t.run(async (ctx) => (await ctx.db.query("chatMessages").collect()).filter((m) => m.role === "user").map((m) => m.content));
    expect(userMsgs).toContain(flat[0].text);
  });
});
