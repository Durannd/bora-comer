// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// T5 · falhas reais do chat em produção (29/11), ponta a ponta no banco (convex-test, Gemini roteirizado);
// o mesmo roteiro roda com o modelo real em tests/eval/t5-producao.test.ts.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { replyId } from "../convex/lib/whatsapp";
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

const CAPTION =
  "Smash duplo na chapa com pão de batata, cheddar derretido e cebola caramelizada. Saindo hoje no Bora Comer, do jeito que Curitiba gosta. Peça pelo WhatsApp!";
const hasConfirm = (w: ReturnType<typeof mockWorld>, from: number) =>
  w.tg.slice(from).some((c) =>
    ((c.body.reply_markup as { inline_keyboard?: Array<Array<{ text: string }>> } | undefined)?.inline_keyboard ?? [])
      .flat()
      .some((b) => /Confirmar/.test(b.text)),
  );

describe("T5: falhas de produção no Telegram", () => {
  it("1 · marcação do cartão escrita no texto sai antes de enviar, e sem cartão não fala em cartão", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [
        text('Vou publicar agora o post "Smash". Confirme no cartão abaixo. <cartao_confirmacao> <acao>Aprovar post "Monstro Verde"</acao> </cartao_confirmacao>'),
      ],
    ]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "e o smash?" }));
    await drain(t);
    const out = w.texts(YUKI).slice(-2).join("\n");
    expect(out).not.toMatch(/cartao_|acao>|Monstro Verde/);
    expect(out).not.toMatch(/cart[ãa]o abaixo|bot[õo]es abaixo/);
    expect(hasConfirm(w, from)).toBe(false);
    const saved = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.role === "assistant").at(-1)!;
    expect(saved.content).not.toMatch(/</);
  });

  it("2 · 'faz um post' sem formato: sugere com motivo e dois botões de formato; nada é gerado antes da escolha", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "smash", formato: "post" })], () => [text("Pronto.")]]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "faz um post do smash" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("copilotJobs").collect())).toHaveLength(0);
    expect(w.texts(YUKI).at(-1)).toMatch(/Minha sugestão é carrossel[\s\S]*Prefere carrossel ou post de foto\?/);
    expect(w.buttons().slice(-2)).toEqual(["Fazer carrossel", "Fazer post de foto"]);
    // A escolha (botão) segue direto para o cartão de criar, no formato escolhido.
    await send(t, click(w.buttonData(/^Fazer post de foto$/)!));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(true);
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    const card = msgs.filter((m) => m.pendingAction).at(-1)!.pendingAction!;
    expect(card.tool).toBe("criar_rascunho_post");
    expect(JSON.parse(card.args).extras?.format ?? JSON.parse(card.args).formato).toMatch(/foto|post/);
  });

  it("2 · legenda de foto da biblioteca nunca vira aprovar post", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("aprovar_post", { post_id: ids.pending })], () => [text("Posso seguir com ele?")]]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "Mandei uma foto pela biblioteca do Telegram com esta legenda: hamburguer vegetariano - o monstro verde" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(false);
    expect(w.buttons().filter((b) => /Publicar agora|Agendar/.test(b))).toHaveLength(0);
  });

  it("2 · legenda de foto com o modelo escolhendo Reel sozinho: ainda assim sugere e pergunta", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "o monstro verde", formato: "reel" })], () => [text("Vou fazer o Reel.")]]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "Mandei uma foto pela biblioteca do Telegram com esta legenda: hamburguer vegetariano - o monstro verde" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("copilotJobs").collect())).toHaveLength(0);
    expect(w.buttons().slice(-2)).toEqual(["Fazer carrossel", "Fazer post de foto"]);
  });

  it("5 · seguidores reais (0) nunca saem como 'simulado'", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("socialSnapshots", {
        businessId: ids.business,
        at: Date.now() - 3600000,
        followers: 0,
        reach: 0,
        engaged: 0,
        interactions: 0,
        accountInsightsOk: false,
        mediaAnalyzed: 0,
        byFormat: { reel: { count: 0, avgReach: 0, avgInteractions: 0 }, carrossel: { count: 0, avgReach: 0, avgInteractions: 0 }, foto: { count: 0, avgReach: 0, avgInteractions: 0 } },
        byHour: [],
        topMedia: [],
      }),
    );
    const w = mockWorld([
      (body) => {
        void body;
        return [call("analytics_instagram", {})];
      },
      (body) => {
        expect(JSON.stringify(body.contents.at(-1))).toMatch(/nunca diga simulado/);
        return [text("Você tem 0 seguidores (dado simulado) no Instagram.")];
      },
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "quantos seguidores eu tenho?" }));
    await drain(t);
    expect(w.texts(YUKI).at(-1)).toBe("Você tem 0 seguidores no Instagram.");
  });

  it("3 · 'publica um agora tb' com um agendado: pergunta (antecipar ou outro) e o agendado fica na Agenda", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("publicar_agora", { post_id: ids.scheduled })], () => [text("Posso publicar?")]]);
    await linkAsGuest(t, ids);
    const from = w.tg.length;
    await send(t, msg({ text: "mas pode publicar um agora tb" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(false);
    expect(w.texts(YUKI).at(-1)).toMatch(/Só para eu não errar[\s\S]*Noite do hambúrguer[\s\S]*sai da Agenda[\s\S]*outro post/);
    expect(w.buttons().slice(-2)).toEqual(["Antecipar o agendado para agora", "Fazer outro post para agora"]);
    expect((await t.run((ctx) => ctx.db.get(ids.scheduled)))?.status).toBe("agendado");
  });

  it("3 · antecipar de verdade: o cartão cita o horário que o post perde", async () => {
    const { t, ids } = await setup();
    mockWorld([() => [call("publicar_agora", { post_id: ids.scheduled })], () => [text("Posso publicar agora?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "publica a noite do hambúrguer agora" }));
    await drain(t);
    const label = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.pendingAction).at(-1)!.pendingAction!.label;
    expect(label).toMatch(/em vez de .*: ele sai da Agenda/);
  });

  it("8 · comentário solto com o cartão aberto não vira aprovação; o cartão segue valendo", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("aprovar_post", { post_id: ids.pending })],
      () => [text("Quando publicar o Smash da semana?")],
      () => [call("aprovar_post", { post_id: ids.pending, quando: "no horário sugerido" })],
      () => [text("Entendido, vou seguir com o post. Confirme no cartão.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "aprova o smash" }));
    await drain(t);
    const from = w.tg.length;
    await send(t, msg({ text: "liberou limite" }));
    await drain(t);
    expect(hasConfirm(w, from)).toBe(false);
    expect(w.texts(YUKI).at(-1)).toMatch(/^Anotado! Não mexi em nenhum post\. O cartão "Aprovar “Smash da semana”: quando publicar\?" continua aberto acima/);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
    // O cartão "quando publicar?" de antes continua de pé.
    expect(w.buttonData(/^Publicar agora$/)).toBeTruthy();
  });

  it("9 · troca pontual na legenda preserva o resto, mostra antes → depois e o próximo passo", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.pending, { caption: CAPTION }));
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, trocar_de: "pao de batata", trocar_por: "pão de brioche" })],
      () => [text("Posso trocar o pão na legenda do Smash?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "troca o pao para pao de brioche" }));
    await drain(t);
    const card = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.pendingAction).at(-1)!.pendingAction!;
    expect(card.label).toMatch(/“[^”]*batata,?” → “[^”]*brioche,?”/);
    await send(t, click(w.confirmData()!));
    await drain(t);
    const caption = (await t.run((ctx) => ctx.db.get(ids.pending)))!.caption;
    expect(caption).toBe(CAPTION.replace("pão de batata", "pão de brioche"));
    expect(w.texts(YUKI).at(-1)).toMatch(/Ficou assim: “Smash duplo na chapa com pão de brioche/);
    expect(w.buttons().slice(-2)).toEqual(["Aprovar e publicar", "Editar no app"]);
  });

  it("9 · legenda inteira nova num pedido pontual não passa (o modelo é mandado fazer a troca pontual)", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.pending, { caption: CAPTION }));
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, legenda: "Burger de Angus agora com pão de brioche! 🍔" })],
      (body) => {
        const res = JSON.stringify(body.contents.at(-1));
        expect(res).toMatch(/pedido é pontual/);
        return [call("editar_legenda", { post_id: ids.pending, trocar_de: "pão de batata", trocar_por: "pão de brioche" })];
      },
      () => [text("Posso trocar?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "troca o pao para pao de brioche" }));
    await drain(t);
    await send(t, click(w.confirmData()!));
    await drain(t);
    const caption = (await t.run((ctx) => ctx.db.get(ids.pending)))!.caption;
    expect(caption).toContain("cheddar derretido");
    expect(caption).toContain("pão de brioche");
  });

  it("9 · trocar o prato citado resolve o alerta de 'nenhuma imagem mostra'; o que fica é explicado", async () => {
    const { t, ids } = await setup();
    await t.run((ctx) =>
      ctx.db.patch(ids.pending, {
        caption: "Smash com Pão brioche da casa e cheddar.",
        rationale: "⚠️ Revise: o texto fala de Pão brioche da casa, mas nenhuma imagem usada mostra isso. Post do dia.",
      }),
    );
    const w = mockWorld([
      () => [call("editar_legenda", { post_id: ids.pending, trocar_de: "Pão brioche da casa", trocar_por: "pão selado na chapa" })],
      () => [text("Posso trocar?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "tira o brioche, põe pão selado na chapa" }));
    await drain(t);
    await send(t, click(w.confirmData()!));
    await drain(t);
    const p = (await t.run((ctx) => ctx.db.get(ids.pending)))!;
    expect(p.rationale).toBe("Post do dia.");
  });

  it("4 · pedido de OK: 1 por pessoa (3 contas + conta vinculada 2x) e nada depois de aprovado no site", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]);
    const HANNA = 720003;
    await linkAsGuest(t, ids, YUKI);
    await linkAsGuest(t, ids, BIA);
    await linkAsGuest(t, ids, HANNA);
    // Os códigos de convidado da demo vinculam as 3 contas à MESMA conta da demo (1 aviso por conta é o certo).
    const count = () => [YUKI, BIA, HANNA].map((who) => w.texts(who).filter((x) => x.includes("esperando o seu OK")).length);
    // Dois disparos (ticks seguidos, ou tick + aviso da Nina): cada pessoa recebe no máximo 1.
    for (let i = 0; i < 2; i++) await t.action(internal.messaging.okRequests, { businessId: ids.business, userId: ids.demoUser, postIds: [ids.pending] });
    await drain(t);
    expect(count()).toEqual([1, 1, 1]);
    // Aprovado no site: o aviso atrasado não sai.
    await t.run((ctx) => ctx.db.patch(ids.pending2, { status: "agendado" }));
    const before = count();
    expect(
      await t.mutation(internal.messaging.postNotice, {
        businessId: ids.business,
        userId: ids.demoUser,
        text: "📝 A Nina deixou um post esperando o seu OK: Batata",
        channel: "telegram",
        tgUserId: String(YUKI),
        postId: ids.pending2,
        pendingOnly: true,
      }),
    ).toBeNull();
    await drain(t);
    expect(count()).toEqual(before);
  });

  it("6 · toque em 'Aprovar e publicar' não grava mensagem vazia", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]);
    await linkAsGuest(t, ids);
    await send(t, click(replyId({ kind: "aprovar_post", postId: ids.pending })));
    await drain(t);
    expect(w.buttons()).toContain("Publicar agora");
    const empty = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.role === "assistant" && !m.content.trim());
    expect(empty).toHaveLength(0);
  });
});
