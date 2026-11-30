// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Cenários reais do @boracomer_bot ponta a ponta no banco (convex-test): webhook do Telegram → copiloto
// (Gemini mockado com roteiro de chamadas de ferramenta) → cartão com botões → clique → resultado.
// Na demo, o Telegram age como a conta compartilhada (equipe). Nada sai para a Meta: publicar_agora para
// no cartão.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { UNBACKED_DONE_MESSAGE } from "../convex/lib/copilot";

const modules = import.meta.glob("../convex/**/*.ts");
const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
const YUKI = 720001;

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
  const texts = () => sent().map((c) => String(c.body.text));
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
const msg = (extra: Record<string, unknown>) => ({
  update_id: ++seq,
  message: {
    message_id: seq,
    from: { id: YUKI, is_bot: false, first_name: "Yuki" },
    chat: { id: YUKI, type: "private" },
    date: nowSec(),
    ...extra,
  },
});
const click = (data: string) => ({
  update_id: ++seq,
  callback_query: {
    id: `cb-${seq}`,
    from: { id: YUKI, is_bot: false, first_name: "Yuki" },
    message: { message_id: 1, chat: { id: YUKI, type: "private" }, date: nowSec() },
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
async function linkAsGuest(t: T, ids: Awaited<ReturnType<typeof setup>>["ids"]) {
  const { link } = await t
    .withIdentity({ subject: `${ids.guest}|sessao-guest` })
    .mutation(api.telegram.createLinkCode, { businessId: ids.business });
  await send(t, msg({ text: `/start ${new URL(link).searchParams.get("start")}` }));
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

describe("telegram ponta a ponta (cenários de 29/11)", () => {
  it("aprovar: cartão pergunta quando → No horário sugerido → agendado; 2º toque não manda nada", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("aprovar_post", { post_id: ids.pending })], () => [text("Posso aprovar o Smash da semana?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "Aprovado" }));
    await drain(t);
    // P1: o bot não decide sozinho: pergunta com as 3 opções.
    expect(w.texts().join("\n")).toContain("quando publicar?");
    expect(w.buttons()).toEqual(expect.arrayContaining(["Publicar agora", "Agendar", expect.stringMatching(/^No horário sugerido \(/)]));
    // Sem dados próprios do Instagram: a tabela do nicho (hamburgueria), com o motivo curto no botão.
    expect(w.buttons().find((b) => b.startsWith("No horário sugerido"))).toMatch(
      /^No horário sugerido \((dom|seg|ter|qua|qui|sex|sáb)\., \d{1,2}h(\d{2})?, [a-zà-ú :]+\)$/,
    );
    const data = w.buttonData(/^No horário sugerido/)!;
    await send(t, click(data));
    await drain(t);
    // Os timers falsos também rodam a publicação agendada (simulada na demo): saiu da fila de aprovação.
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).not.toBe("aprovacao");
    expect(w.texts().find((x) => x.startsWith("✅ Feito"))).toBeTruthy();
    // QA-T4: o toque velho não executa de novo e responde o estado do post (nunca silêncio).
    const before = w.texts().length;
    await send(t, click(data));
    await drain(t);
    expect(w.texts().length).toBe(before + 1);
    expect(w.texts().at(-1)).toMatch(/^Esse cartão já foi resolvido: o post/);
  });

  it('"Aprovado" sem ferramenta não responde "Post aprovado."', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("posts_e_metricas", {})],
      () => [text("Combinado! Post aprovado. Vou deixar tudo pronto para a publicação.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "Aprovado" }));
    await drain(t);
    expect(w.texts().at(-1)).toBe(UNBACKED_DONE_MESSAGE);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  it("reagendar: o modelo erra o formato, recebe a orientação com a hora atual e acerta; Confirmar muda o horário", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      (body) => {
        // O prompt traz a hora de agora (o modelo precisa dela para "hoje às 19h").
        expect(JSON.stringify(body)).toMatch(/Agora é .*\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
        return [call("reagendar_post", { post_id: ids.scheduled, quando: "qualquer dia desses" })];
      },
      (body) => {
        const r = lastResults(body)[0];
        expect(r).toContain("AAAA-MM-DDTHH:MM");
        const agora = /"agora":"([^"]+)"/.exec(r.replace(/\\"/g, '"'))?.[1];
        expect(agora).toBeTruthy();
        const later = new Date(Date.parse(`${agora}:00Z`) + 3 * 3600000).toISOString().slice(0, 16);
        return [call("reagendar_post", { post_id: ids.scheduled, quando: later })];
      },
      () => [text("Posso antecipar a Noite do hambúrguer?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "Pode antecipar a publicação pra hj" }));
    await drain(t);
    expect(w.texts().join("\n")).toContain("Reagendar");
    await send(t, click(w.confirmData()!));
    await drain(t);
    // Os timers falsos rodam a publicação no horário novo: depois do "Feito" vem o aviso de publicado (P1).
    expect(w.texts().find((x) => x.startsWith("✅ Feito"))).toBeTruthy();
    const p = await t.run((ctx) => ctx.db.get(ids.scheduled));
    expect(p!.scheduledFor).toBeLessThan(Date.now() + 4 * 3600000);
  });

  it('reagendar com erro em todas as voltas: a resposta explica o erro, não "não consegui montar"', async () => {
    const { t, ids } = await setup();
    const bad = () => [call("reagendar_post", { post_id: ids.scheduled, quando: "qualquer dia" })];
    const w = mockWorld([bad, bad, bad, bad]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "Pode antecipar" }));
    await drain(t);
    expect(w.texts().at(-1)).toMatch(/^Não consegui reagendar o post: não entendi o dia e a hora/);
  });

  it("rejeitar e lote de 2 pedidos num cartão só", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("rejeitar_post", { post_id: ids.pending }), call("aprovar_post", { post_id: ids.pending2 })],
      () => [text("Vou fazer 2 coisas: 1. rejeitar o Smash 2. aprovar a Batata. Confirma?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "rejeita o smash e aprova a batata" }));
    await drain(t);
    await send(t, click(w.confirmData()!));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("rejeitado");
    expect((await t.run((ctx) => ctx.db.get(ids.pending2)))?.status).not.toBe("aprovacao");
    expect(w.texts().join("\n")).toContain("2 de 2");
  });

  it('"faz um Reel": o pedido confirmado chega à Nina como Reel', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("criar_rascunho_post", { tema: "smash", formato: "reel" })], () => [text("Peço à Nina um Reel?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "faz um Reel do smash" }));
    await drain(t);
    expect(w.texts().join("\n")).toContain("reel");
    await send(t, click(w.confirmData()!));
    await drain(t);
    const jobs = await t.run((ctx) => ctx.db.query("copilotJobs").collect());
    expect(jobs).toHaveLength(1);
    expect(JSON.parse(jobs[0].args)).toMatchObject({ extras: { format: "reel" } });
  });

  it("publicar agora: para no cartão de confirmação dupla (nada publicado)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("publicar_agora", { post_id: ids.scheduled })], () => [text("Publico agora?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "publica agora a noite do hambúrguer" }));
    await drain(t);
    expect(w.texts().join("\n")).toMatch(/não dá para desfazer/i);
    expect((await t.run((ctx) => ctx.db.get(ids.scheduled)))?.status).toBe("agendado");
  });

  it("publicar agora (post agendado): Confirmar → Sim, pode → publica e o aviso com link chega (P1)", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [call("publicar_agora", { post_id: ids.scheduled })], () => [text("Publico agora?")]]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "publica agora a noite do hambúrguer" }));
    await drain(t);
    await send(t, click(w.confirmData()!));
    await drain(t);
    await send(t, click(w.confirmData()!));
    await drain(t);
    expect((await t.run((ctx) => ctx.db.get(ids.scheduled)))?.status).toBe("publicado");
    expect(w.texts().find((x) => /^✅ Publicado: <b>“Noite do hambúrguer”<\/b>/.test(x))).toMatch(/\/previa\/[a-f0-9]{40}/);
  });

  it('"Aprovar e publicar" da prévia tocado duas vezes: UM cartão "quando publicar?", nada publicado (sem loop)', async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]);
    await linkAsGuest(t, ids);
    const tap = () =>
      t.mutation(internal.messaging.postDecision, {
        provider: "telegram",
        address: String(YUKI),
        postId: ids.pending,
        decision: "aprovar_post",
      });
    const publishes = () =>
      t.run(
        async (ctx) =>
          (await ctx.db.system.query("_scheduled_functions").collect()).filter(
            (f) => f.name.includes("posts") && f.name.includes("publish"),
          ).length,
      );
    expect(await tap()).toBe("");
    await drain(t);
    expect(w.buttons().filter((b) => b === "Publicar agora")).toHaveLength(1);
    // 2º toque com o cartão aberto: silêncio (nenhum cartão novo, nenhuma publicação).
    expect(await tap()).toBe("");
    await drain(t);
    expect(w.buttons().filter((b) => b === "Publicar agora")).toHaveLength(1);
    expect(await publishes()).toBe(0);
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  it("duas mensagens em sequência: a 2ª espera na fila e também é respondida", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      () => [call("posts_e_metricas", {})],
      () => [text("Resposta um.")],
      () => [call("posts_e_metricas", {})],
      () => [text("Resposta dois.")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ text: "Como estão os posts?" }));
    await send(t, msg({ text: "E as avaliações?" }));
    await drain(t);
    const out = w.texts();
    expect(out).toContain("Resposta um.");
    expect(out).toContain("Resposta dois.");
  });

  it("áudio vira pergunta para o copiloto", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([
      (body) => {
        expect(JSON.stringify(body.contents)).toContain("Acabou o pão de alho");
        return [call("registrar_no_diario", { texto: "Acabou o pão de alho" })];
      },
      () => [text("Anoto no diário?")],
    ]);
    await linkAsGuest(t, ids);
    await send(t, msg({ voice: { file_id: "v1", file_unique_id: "u1", duration: 3, mime_type: "audio/ogg", file_size: 4 } }));
    await drain(t);
    expect(w.texts().join("\n")).toContain("Anotar no diário");
  });
});

// P1 · máquina de estados do "quando publicar?": aprovar → escolher → data inválida → data válida →
// confirmar → agendado (e as saídas: publicar agora com aviso, mensagem que não é data, toque repetido).
describe("P1 · aprovar pergunta quando publicar (Telegram)", () => {
  const tapPreview = (t: T, postId: string) =>
    t.mutation(internal.messaging.postDecision, { provider: "telegram", address: String(YUKI), postId, decision: "aprovar_post" });
  const thread = (t: T) => t.run(async (ctx) => (await ctx.db.query("chatThreads").collect()).find((x) => x.scheduleFlow) ?? null);

  it("Agendar → 'ontem' (já passou) → 'sexta à noite' → Confirmar → agendado na sexta 19h, com o OK do dono", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]); // nenhum turno do modelo: o fluxo inteiro é determinístico
    await linkAsGuest(t, ids);
    await tapPreview(t, ids.pending);
    await drain(t);
    await send(t, click(w.buttonData(/^Agendar$/)!));
    await drain(t);
    expect(w.texts().at(-1)).toMatch(/^Quando\? Ex\.:/);
    expect(await thread(t)).toMatchObject({ scheduleFlow: { postId: ids.pending } });
    // 2º toque em Agendar: o cartão já foi resolvido → o estado do post, nunca a mesma pergunta em loop.
    const n = w.texts().length;
    await send(t, click(w.buttonData(/^Agendar$/)!));
    await drain(t);
    expect(w.texts().length).toBe(n + 1);
    expect(w.texts().at(-1)).toMatch(/segue esperando o seu OK/);
    expect(w.texts().filter((x) => /^Quando\? Ex\.:/.test(x))).toHaveLength(1);

    await send(t, msg({ text: "ontem" }));
    await drain(t);
    expect(w.texts().at(-1)).toMatch(/já passou/);
    expect(await thread(t)).not.toBeNull(); // continua esperando

    await send(t, msg({ text: "sexta à noite" }));
    await drain(t);
    expect(w.texts().join("\n")).toMatch(/Agendar para sex\., \d{2}\/\d{2}, 19:00\?/);
    expect(await thread(t)).toBeNull(); // saiu do fluxo: agora é o cartão
    await send(t, click(w.confirmData()!));
    await drain(t);
    expect(w.texts().find((x) => /^✅ Feito: aprovado e agendado para sex\./.test(x))).toBeTruthy();
    const p = (await t.run((ctx) => ctx.db.get(ids.pending)))!;
    expect(["agendado", "publicado"]).toContain(p.status);
    expect(new Date(p.scheduledFor - 3 * 3600000).getUTCDay()).toBe(5);
    expect(new Date(p.scheduledFor - 3 * 3600000).getUTCHours()).toBe(19);
    expect(p.ownerChoice?.at).toBe(p.scheduledFor);
    expect(w.gemini).toHaveLength(0);
  });

  it("Publicar agora → publica (simulado na demo) e o aviso com o link chega no Telegram", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]);
    await linkAsGuest(t, ids);
    await tapPreview(t, ids.pending);
    await drain(t);
    await send(t, click(w.buttonData(/^Publicar agora$/)!));
    await drain(t);
    expect(w.texts().join("\n")).toMatch(/✅ Feito: aprovado e publicando agora/);
    const p = (await t.run((ctx) => ctx.db.get(ids.pending)))!;
    expect(p.status).toBe("publicado");
    expect(w.texts().find((x) => /^✅ Publicado: <b>“Smash da semana”<\/b>/.test(x))).toMatch(/\/previa\/[a-f0-9]{40}/);
  });

  it("mensagem que não é data durante a espera sai do fluxo e vai para o copiloto", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([() => [text("Você tem 12 avaliações.")]]);
    await linkAsGuest(t, ids);
    await tapPreview(t, ids.pending);
    await drain(t);
    await send(t, click(w.buttonData(/^Agendar$/)!));
    await drain(t);
    await send(t, msg({ text: "quantas avaliações eu tenho?" }));
    await drain(t);
    expect(w.texts().at(-1)).toBe("Você tem 12 avaliações.");
    expect(await thread(t)).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(ids.pending)))?.status).toBe("aprovacao");
  });

  it("'sei lá, quando for melhor' → horário sugerido; 'amanhã' sem hora usa a hora do sugerido", async () => {
    const { t, ids } = await setup();
    const w = mockWorld([]);
    await linkAsGuest(t, ids);
    await tapPreview(t, ids.pending);
    await drain(t);
    await send(t, click(w.buttonData(/^Agendar$/)!));
    await drain(t);
    await send(t, msg({ text: "sei lá, quando for melhor" }));
    await drain(t);
    expect(w.texts().join("\n")).toMatch(/No horário sugerido, então/);

    await tapPreview(t, ids.pending2);
    await drain(t);
    await send(t, click(w.buttonData(/^Agendar$/)!));
    await drain(t);
    await send(t, msg({ text: "amanhã" }));
    await drain(t);
    expect(w.texts().join("\n")).toMatch(/Agendar para .*\? \(usei a hora do horário sugerido/);
  });
});
