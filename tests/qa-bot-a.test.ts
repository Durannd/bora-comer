// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// QA-A: regressões dos fluxos do bot que não terminavam, achados no eval com o modelo real
// (tests/eval/bot-flows.test.ts). Aqui o Gemini é roteirizado; o resto é o pipeline real do Telegram.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { dropFakeButtons, dropPrematureDone, filterReviews, sentimentFromRating } from "../convex/lib/copilot";

describe("texto com cartão pendente (frases vistas no eval)", () => {
  it("tira a ação dada como feita antes do clique", () => {
    const drop = (t: string) => dropPrematureDone(t, true);
    expect(drop("Post do smash duplo aprovado e agendado para amanhã, dia 30/11.")).toBe(
      "Posso fazer isso por você? Confirme no cartão abaixo.",
    );
    expect(drop("Preparei um rascunho de Reel sobre o smash para você. Quer que eu envie a prévia?")).toBe("Quer que eu envie a prévia?");
    expect(drop("Combinado, voltei a pedir seu OK antes de qualquer publicação. Posso confirmar?")).toBe("Posso confirmar?");
    expect(drop("A Nina preparou um rascunho com a foto que você enviou. Posso seguir?")).toBe("Posso seguir?");
    expect(drop('Aqui está o link rastreado para o post "Smash". Posso gerar?')).toBe("Posso gerar?");
    expect(drop("Aprovado! Confirme nos botões abaixo para finalizar.")).toBe("Confirme nos botões abaixo para finalizar.");
    expect(drop('Anotado no diário: "Acabou o pão". Posso anotar?')).toBe("Posso anotar?");
    expect(
      drop("Para aparecer no ChatGPT, preparei uma resposta oficial para o seu FAQ e pedi à Nina um post. Posso seguir?"),
    ).toBe("Posso seguir?");
    expect(
      drop(
        "Hoje o Bora Comer não aparece nas IAs (0% de visibilidade). Já preparei a resposta oficial para o FAQ e pedi à Nina um post. Confirme nos botões abaixo.",
      ),
    ).toBe("Hoje o Bora Comer não aparece nas IAs (0% de visibilidade). Confirme nos botões abaixo.");
    expect(drop("Hoje você não aparece nas IAs.\nJá preparei a resposta para o FAQ.\n1. Pergunta A\n2. Pergunta B\nPosso seguir?")).toBe(
      "Hoje você não aparece nas IAs.\n1. Pergunta A\n2. Pergunta B\nPosso seguir?",
    );
  });
  it("resposta de leitura no mesmo turno do cartão continua", () => {
    const mixed = [
      "Aqui estão as 3 reclamações: batata murcha, demora e preço.",
      "Você tem 2 posts agendados para amanhã.",
      "Os posts com bastidor tiveram 300 curtidas (simulado).",
      "Ainda não aprovei nada.",
    ];
    for (const t of mixed) expect(dropPrematureDone(`${t} Posso aprovar a resposta?`, true)).toBe(`${t} Posso aprovar a resposta?`);
  });
  it("mantém pergunta, futuro e condição", () => {
    const keep = [
      "Posso aprovar e deixar agendado para amanhã às 18h?",
      "Vou deixar o post agendado para amanhã assim que você confirmar.",
      "Quando você confirmar, o post fica agendado para sexta.",
    ];
    for (const t of keep) expect(dropPrematureDone(t, true)).toBe(t);
    expect(dropPrematureDone("O post foi publicado ontem.", false)).toBe("O post foi publicado ontem.");
  });
  it("botão de mentira no texto some", () => {
    expect(dropFakeButtons("Posso confirmar a criação? [Confirmar criação do link]")).toBe("Posso confirmar a criação?");
    expect(dropFakeButtons("Confirme nos botões abaixo: [Cartão: Definir autonomia de posts para automático]")).toBe(
      "Confirme nos botões abaixo:",
    );
    expect(dropFakeButtons("Veja [o cardápio] aqui.")).toBe("Veja [o cardápio] aqui.");
  });
});

describe("avaliação ainda sem análise da Lia", () => {
  const rows = [
    { _id: "a", source: "google", rating: 5, text: "Ótimo", date: Date.now() },
    { _id: "b", source: "google", rating: 1, text: "Batata murcha", date: Date.now() },
    { _id: "c", source: "google", rating: 2, text: "Demorou", date: Date.now(), sentiment: "neutro" },
  ];
  it("o filtro de sentimento usa a nota (e respeita a análise quando existe)", () => {
    expect(filterReviews(rows, { sentimento: "positivo" }).map((r) => r._id)).toEqual(["a"]);
    expect(filterReviews(rows, { sentimento: "negativo" }).map((r) => r._id)).toEqual(["b"]);
    expect(sentimentFromRating(3)).toBe("neutro");
    expect(sentimentFromRating(undefined)).toBeUndefined();
  });
});

// ---------- Ponta a ponta com Gemini roteirizado ----------

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const YUKI = 740001;
type Part = Record<string, unknown>;
type Body = { contents: Array<{ role: string; parts: Part[] }> };
type Turn = (body: Body) => Part[];
const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args } });
const text = (t: string): Part => ({ text: t });
const lastResult = (body: Body) =>
  String(
    ((body.contents.at(-1)?.parts ?? [])[0]?.functionResponse as { response?: { resultado?: string } } | undefined)?.response
      ?.resultado ?? "",
  );

function mockWorld(script: Turn[]) {
  const tg: Array<{ method: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        if (!body.tools) return Response.json({ error: {} }, { status: 400 });
        const parts = (script.shift() ?? (() => [text("Certo.")]))(body);
        const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
        if (url.includes(":streamGenerateContent"))
          return new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } });
        return Response.json(payload);
      }
      if (url.startsWith("https://render.qa.test/")) return Response.json(init?.method === "POST" ? { id: "r1" } : { ok: true });
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (!m) return new Response("", { status: 404 });
      tg.push({ method: m[2], body });
      return Response.json({ ok: true, result: { message_id: tg.length } });
    }),
  );
  const texts = () => tg.filter((c) => /^send/.test(c.method)).map((c) => String(c.body.text ?? c.body.caption ?? ""));
  const confirmData = () =>
    tg
      .map((c) => c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data: string }>> } | undefined)
      .filter((r) => r?.inline_keyboard)
      .at(-1)
      ?.inline_keyboard?.flat()
      .find((b) => b.text.includes("Confirmar"))?.callback_data;
  return { texts, confirmData };
}

let seq = 7000;
const nowSec = () => Math.floor(Date.now() / 1000);
const from = { id: YUKI, is_bot: false, first_name: "Yuki" };
const chat = { id: YUKI, type: "private" };
const msg = (t: string) => ({ update_id: ++seq, message: { message_id: seq, from, chat, date: nowSec(), text: t } });
const click = (data: string) => ({ update_id: ++seq, callback_query: { id: `cb-${seq}`, from, message: { message_id: 1, chat, date: nowSec() }, data } });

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
    const media = await ctx.db.insert("media", {
      businessId: business,
      filename: "f.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const competitor = await ctx.db.insert("competitors", {
      businessId: business,
      name: "Smash do Largo",
      neighborhood: "Largo",
      rating: 4.5,
      reviewCount: 100,
      postsPerWeek: 4,
      topFormats: [],
      strengths: [],
      notes: "",
      origin: "seed",
      sources: [],
      updatedAt: now,
    });
    const post = (title: string, format: "reel" | "foto", status: "aprovacao" | "agendado") =>
      ctx.db.insert("posts", {
        businessId: business,
        origin: "manual",
        title,
        format,
        hook: "",
        takes: [{ mediaId: media, start: 0, end: 3, overlay: "" }],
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
    return { guest, business, competitor, reel: await post("Reel da batata", "reel", "aprovacao"), foto: await post("Smash", "foto", "agendado") };
  });
  const send = (body: unknown) =>
    t.fetch("/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
      body: JSON.stringify(body),
    });
  const drain = () => t.finishAllScheduledFunctions(() => vi.runAllTimers());
  const link = async () => {
    const { link } = await t.withIdentity({ subject: `${ids.guest}|sessao-guest` }).mutation(api.telegram.createLinkCode, { businessId: ids.business });
    await send(msg(`/start ${new URL(link).searchParams.get("start")}`));
    await drain();
  };
  return { t, ids, send, drain, link };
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
  process.env.APP_URL = "https://boca.qa.test";
  process.env.SITE_URL = "http://localhost:3000";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("QA-A: fluxos do Telegram que terminavam no vazio", () => {
  it("contra-ataque: concorrentes traz o id e o cartão sai", async () => {
    const { t, ids, send, drain, link } = await setup();
    const w = mockWorld([
      () => [call("concorrentes", {})],
      (body) => {
        const id = /"id":"([^"]+)"/.exec(lastResult(body).replace(/\\"/g, '"'))?.[1];
        expect(id).toBe(ids.competitor);
        return [call("gerar_contra_ataque", { concorrente_id: id })];
      },
      () => [text("Posso pedir o contra-ataque?")],
    ]);
    await link();
    await send(msg("contra-ataca o Smash do Largo"));
    await drain();
    expect(w.confirmData()).toBeTruthy();
    await send(click(w.confirmData()!));
    await drain();
    const jobs = await t.run((ctx) => ctx.db.query("copilotJobs").collect());
    expect(jobs).toHaveLength(1);
    expect(jobs[0].status).not.toBe("rodando");
  });

  it("aprovar Reel sem vídeo no Telegram: pede o render e diz isso (nada de 'Gerar vídeo no Estúdio')", async () => {
    process.env.RENDER_API_URL = "https://render.qa.test/api/render";
    process.env.RENDER_SECRET = "s";
    const { t, ids, send, drain, link } = await setup();
    const w = mockWorld([() => [call("aprovar_post", { post_id: ids.reel })], () => [text("não deveria chegar aqui")]]);
    await link();
    await send(msg("aprova o reel da batata"));
    await drain();
    const out = w.texts().join("\n");
    // T9: um aviso só ("estou gerando o vídeo"), não ele + "esse Reel ainda não tinha vídeo…".
    expect(out.match(/gerando o vídeo/g)).toHaveLength(1);
    expect(out).not.toMatch(/pedi para gerar agora/);
    expect(out).not.toMatch(/clique em Gerar vídeo/);
    const post = await t.run((ctx) => ctx.db.get(ids.reel));
    expect(post?.serverRender?.notifyTelegramUserId).toBe(String(YUKI));
  });

  it("link rastreado usa o site público (APP_URL), não o SITE_URL do auth", async () => {
    const { ids, send, drain, link } = await setup();
    const w = mockWorld([() => [call("gerar_link_whatsapp", { post_id: ids.foto })], () => [text("Crio o link?")]]);
    await link();
    await send(msg("cria um link de WhatsApp pro smash"));
    await drain();
    await send(click(w.confirmData()!));
    await drain();
    expect(w.texts().at(-1)).toMatch(/https:\/\/boca\.qa\.test\/r\/\w+/);
  });

  it("job que quebra com erro técnico: tenta de novo e, sem tentativas, avisa no Telegram (nunca silêncio)", async () => {
    const { t, ids, send, drain, link } = await setup();
    const w = mockWorld([() => [text("Oi! Em que posso ajudar?")]]);
    await link();
    await send(msg("oi"));
    await drain();
    const jobId = await t.run(async (ctx) => {
      const thread = (await ctx.db.query("chatThreads").collect()).at(-1)!;
      return ctx.db.insert("copilotJobs", {
        businessId: ids.business,
        userId: thread.userId!,
        threadId: thread._id,
        tool: "criar_rascunho_post",
        // id inválido: a chamada à Nina falha na validação (erro técnico, não ConvexError).
        args: JSON.stringify({ tema: "smash", extras: { mediaIds: ["nao-e-um-id"] } }),
        label: "roteiro da Nina",
        status: "rodando",
        createdAt: Date.now(),
        attempts: 1,
        nextRunAt: Date.now(),
        channel: "telegram",
        originTelegramUserId: String(YUKI),
      });
    });
    await t.action(internal.copilot.runJob, { jobId, attempt: 1 });
    await drain();
    const job = await t.run((ctx) => ctx.db.get(jobId));
    expect(job?.status).toBe("erro");
    expect(job?.attempts).toBeGreaterThan(1);
    expect(w.texts().at(-1)).toMatch(/Nina não conseguiu montar o post/);
  });

  it("Aprovar na prévia de Reel sem render no servidor não promete o vídeo", async () => {
    const { t, ids, link } = await setup();
    mockWorld([]);
    await link();
    const reply = await t.mutation(internal.messaging.postDecision, {
      provider: "telegram",
      address: String(YUKI),
      postId: ids.reel,
      decision: "aprovar_post",
    });
    expect(reply).toMatch(/Gerar vídeo/);
    expect(reply).not.toMatch(/Eu mando aqui quando ficar pronto/);
  });
});
