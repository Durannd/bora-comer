// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// "Faz tudo pelo WhatsApp" no banco (convex-test): anti-replay do webhook, conversa única web + Zap,
// lote de ações num botão, confirmação só do mesmo telefone, 2º toque nas irreversíveis e a autonomia
// de respostas a elogios.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { signBody } from "../convex/lib/whatsapp";

const modules = import.meta.glob("../convex/**/*.ts");
const SECRET = "app-secret-de-teste";
const PNID = "PNID123";
const OWNER_PHONE = "5541999990000";

type Sent = { to: string; type: string; text?: string; body?: string; ids: string[] };

function mockGraph() {
  const sent: Sent[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `https://graph.facebook.com/v23.0/${PNID}/messages`) {
        const body = JSON.parse(String(init?.body));
        if (body.status === "read") return Response.json({ success: true });
        sent.push({
          to: body.to,
          type: body.type,
          text: body.text?.body,
          body: body.interactive?.body?.text,
          ids: body.interactive?.action?.buttons?.map((b: { reply: { id: string } }) => b.reply.id) ?? [],
        });
        return Response.json({ messages: [{ id: `wamid.out.${sent.length}` }] });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return sent;
}

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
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
      isDemo: false,
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now, phone: OWNER_PHONE });
    await ctx.db.insert("whatsappSessions", { phone: OWNER_PHONE, userId: owner, businessId, lastInboundAt: now });
    return { owner, businessId };
  });
  return { t, ids };
}
type T = Awaited<ReturnType<typeof setup>>["t"];

let seq = 0;
function webhookBody(message: Record<string, unknown>, timestampSec = Math.floor(Date.now() / 1000)) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: PNID },
              messages: [{ id: `wamid.in.${++seq}`, from: OWNER_PHONE, timestamp: String(timestampSec), ...message }],
            },
          },
        ],
      },
    ],
  };
}
async function post(t: T, body: unknown) {
  const raw = JSON.stringify(body);
  return t.fetch("/whatsapp/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": `sha256=${await signBody(new TextEncoder().encode(raw), SECRET)}`,
    },
    body: raw,
  });
}
const click = (t: T, id: string) =>
  post(t, webhookBody({ type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: "x" } } }));
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());

/** Mensagem do assistente com um lote de ações pendentes (como o respond grava). */
async function pendingBatch(
  t: T,
  ids: { owner: Id<"users">; businessId: Id<"businesses"> },
  items: Array<{ tool: string; args: object; label: string }>,
  phone = OWNER_PHONE,
) {
  return t.run(async (ctx) => {
    const now = Date.now();
    const threadId = await ctx.db.insert("chatThreads", {
      businessId: ids.businessId,
      userId: ids.owner,
      title: "x",
      createdAt: now,
      updatedAt: now,
      lastUserAt: now,
      userTurns: 1,
    });
    const actions = items.map((i) => ({ tool: i.tool, args: JSON.stringify(i.args), label: i.label }));
    return ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "Posso?",
      status: "ok",
      channel: "whatsapp",
      origin: { userId: ids.owner, phone },
      toolCalls: actions.map((a) => ({ name: a.tool, args: a.args, status: "aguardando_confirmacao" as const })),
      pendingAction: { ...actions[0], label: "lote" },
      pendingActions: actions,
      createdAt: now,
    });
  });
}

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  process.env.WHATSAPP_TOKEN = "token-de-teste";
  process.env.WHATSAPP_PHONE_NUMBER_ID = PNID;
  process.env.WHATSAPP_VERIFY_TOKEN = "verifica-123";
  process.env.WHATSAPP_APP_SECRET = SECRET;
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("whatsapp · segurança", () => {
  it("mensagem com timestamp de mais de 5 min é ignorada (anti-replay)", async () => {
    const { t } = await setup();
    mockGraph();
    const res = await post(t, webhookBody({ type: "text", text: { body: "oi" } }, Math.floor(Date.now() / 1000) - 600));
    expect(res.status).toBe(200);
    expect(await t.run((ctx) => ctx.db.query("whatsappInbound").collect())).toEqual([]);
  });

  it("botão de um pedido feito por outro telefone não executa", async () => {
    const { t, ids } = await setup();
    const sent = mockGraph();
    const messageId = await pendingBatch(
      t,
      ids,
      [{ tool: "lembrar_preferencia", args: { texto: "sem emoji" }, label: "Lembrar" }],
      "5511911112222",
    );
    await click(t, `ok:${messageId}`);
    await drain(t);
    expect(sent.at(-1)?.text).toMatch(/mesmo número que fez o pedido/);
    expect(await t.run((ctx) => ctx.db.query("ownerPrefs").collect())).toEqual([]);
  });
});

describe("whatsapp · lote e irreversíveis", () => {
  it("um botão confirma o lote inteiro; cada item com o próprio resultado", async () => {
    const { t, ids } = await setup();
    const sent = mockGraph();
    const messageId = await pendingBatch(t, ids, [
      { tool: "lembrar_preferencia", args: { texto: "sem emoji" }, label: "Lembrar: sem emoji" },
      { tool: "registrar_no_diario", args: { texto: "Acabou a costela" }, label: "Anotar no diário" },
      { tool: "ajustar_avisos", args: { hora: 25 }, label: "Avisos" },
    ]);
    await click(t, `ok:${messageId}`);
    await drain(t);
    const prefs = (await t.run((ctx) => ctx.db.query("ownerPrefs").collect()))[0];
    expect(prefs.learned?.[0].text).toBe("sem emoji");
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toHaveLength(1);
    const msg = await t.run((ctx) => ctx.db.get(messageId));
    expect(msg?.pendingActions?.map((a) => a.outcome?.status)).toEqual(["confirmada", "confirmada", "erro"]);
    expect(sent.at(-1)?.text).toMatch(/^Feito 2 de 3:\n1\) ✅ .*\n2\) ✅ .*\n3\) ❌ não deu: hora inválida/);
  });

  it("autonomia automática pede o 2º toque com o resumo antes de valer", async () => {
    const { t, ids } = await setup();
    const sent = mockGraph();
    const messageId = await pendingBatch(t, ids, [
      { tool: "definir_autonomia", args: { tipo: "reel", modo: "automatico" }, label: "Deixar no automático: Reels" },
    ]);
    await click(t, `ok:${messageId}`);
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("ownerPrefs").collect())).toEqual([]);
    expect(sent.at(-1)).toMatchObject({ type: "interactive", ids: [`fin:${messageId}`, `no:${messageId}`] });
    // QA-T7 · C08: o 2º toque explica o efeito e que dá para desfazer (antes dizia "não dá para desfazer").
    expect(sent.at(-1)?.body).toMatch(/Confira antes de ligar[\s\S]*Reels[\s\S]*Dá para desfazer quando quiser/);
    expect(sent.at(-1)?.body).not.toMatch(/não dá para desfazer/);

    await click(t, `fin:${messageId}`);
    await drain(t);
    const prefs = (await t.run((ctx) => ctx.db.query("ownerPrefs").collect()))[0];
    // Foto e carrossel ficam explícitos no modo que valia: o autoPublish espelhado não os liga junto.
    expect(prefs.autonomy).toEqual({ reel: "automatico", post: "so_com_ok", carrossel: "so_com_ok" });
    // Compatibilidade: o Estúdio lê businesses.autoPublish.
    expect((await t.run((ctx) => ctx.db.get(ids.businessId)))?.autoPublish).toBe(true);
    expect(sent.at(-1)?.text).toMatch(/^✅ Feito: Reels no automático/);
  });
});

describe("conversa única web + WhatsApp", () => {
  it("o WhatsApp continua a conversa da web e marca o canal de cada mensagem", async () => {
    const { t, ids } = await setup();
    mockGraph();
    const webThread = await t.run(async (ctx) => {
      const now = Date.now();
      return ctx.db.insert("chatThreads", {
        businessId: ids.businessId,
        userId: ids.owner,
        title: "web",
        createdAt: now,
        updatedAt: now,
        lastUserAt: now,
        userTurns: 2,
      });
    });
    await post(t, webhookBody({ type: "text", text: { body: "e as avaliações?" } }));
    await drain(t);
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ _id: webThread, userTurns: 3 });
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    expect(msgs.find((m) => m.role === "user")).toMatchObject({ channel: "whatsapp", content: "e as avaliações?" });
    expect(msgs.find((m) => m.role === "assistant")).toMatchObject({
      channel: "whatsapp",
      origin: { userId: ids.owner, phone: OWNER_PHONE },
    });
  });

  it("depois de 6 h parada abre outra conversa herdando o resumo", async () => {
    const { t, ids } = await setup();
    mockGraph();
    const old = await t.run(async (ctx) => {
      const at = Date.now() - 7 * 3600000;
      return ctx.db.insert("chatThreads", {
        businessId: ids.businessId,
        userId: ids.owner,
        title: "velha",
        summary: "Dono quer mais Reels.",
        createdAt: at,
        updatedAt: at,
        lastUserAt: at,
        userTurns: 4,
      });
    });
    await post(t, webhookBody({ type: "text", text: { body: "bom dia" } }));
    await drain(t);
    const fresh = (await t.run((ctx) => ctx.db.query("chatThreads").collect())).find((x) => x._id !== old);
    expect(fresh).toMatchObject({ previousThreadId: old, summary: "Dono quer mais Reels.", userTurns: 1 });
  });

  it("aviso depois de 6 h abre conversa com o resumo herdado, e a resposta do dono cai nela", async () => {
    const { t, ids } = await setup();
    mockGraph();
    const old = await t.run(async (ctx) => {
      const at = Date.now() - 7 * 3600000;
      return ctx.db.insert("chatThreads", {
        businessId: ids.businessId,
        userId: ids.owner,
        title: "velha",
        summary: "Dono quer mais Reels.",
        createdAt: at,
        updatedAt: at,
        lastUserAt: at,
        userTurns: 4,
      });
    });
    await t.mutation(internal.whatsapp.postNotice, {
      businessId: ids.businessId,
      userId: ids.owner,
      text: "Resumo do dia",
      channel: "whatsapp",
    });
    await post(t, webhookBody({ type: "text", text: { body: "valeu" } }));
    await drain(t);
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads).toHaveLength(2);
    const fresh = threads.find((x) => x._id !== old)!;
    expect(fresh).toMatchObject({ previousThreadId: old, summary: "Dono quer mais Reels." });
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    expect(msgs.find((m) => m.role === "user")?.threadId).toBe(fresh._id);
  });

  it("mensagem do Zap que esperou uma resposta da WEB é respondida quando a da web termina", async () => {
    const { t, ids } = await setup();
    const sent = mockGraph();
    const webMsg = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.businessId,
        userId: ids.owner,
        title: "web",
        createdAt: now,
        updatedAt: now,
        lastUserAt: now,
        userTurns: 1,
      });
      return ctx.db.insert("chatMessages", { threadId, role: "assistant", content: "", status: "gerando", channel: "web", createdAt: now });
    });
    await post(t, webhookBody({ type: "text", text: { body: "e o post de hoje?" } }));
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect((await t.run((ctx) => ctx.db.query("whatsappInbound").collect()))[0].status).toBe("na_fila");
    await t.mutation(internal.copilot.patchMessage, { messageId: webMsg, status: "ok", content: "Resposta da web." });
    await drain(t);
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    expect(msgs.find((m) => m.role === "user")).toMatchObject({ channel: "whatsapp", content: "e o post de hoje?" });
    // Sem Gemini, o respond devolve o aviso padrão — entregue no WhatsApp (a web não vai para o Zap).
    expect(sent.filter((s) => s.type === "text").map((s) => s.text)).toEqual([expect.stringContaining("Não consigo conversar agora")]);
  });
});

describe("autonomia de respostas", () => {
  it("elogio novo com rascunho é aprovado sozinho só depois de ligar; o antigo não", async () => {
    const { t, ids } = await setup();
    mockGraph();
    const review = (text: string) => ({
      businessId: ids.businessId,
      source: "google" as const,
      kind: "review" as const,
      author: "Ana",
      rating: 5,
      text,
      date: Date.now(),
      analyzed: false,
      alertEligible: true,
    });
    const oldId = await t.run((ctx) => ctx.db.insert("signals", review("Antigo, adorei")));
    vi.advanceTimersByTime(1000);
    await t.run((ctx) =>
      ctx.db.insert("ownerPrefs", {
        businessId: ids.businessId,
        userId: ids.owner,
        autonomy: { resposta_positiva: "automatico" },
        autonomySince: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    vi.advanceTimersByTime(1000);
    const newId = await t.run((ctx) => ctx.db.insert("signals", review("Melhor burger da cidade")));
    await t.mutation(internal.signals.saveAnalysis, {
      items: [oldId, newId].map((id) => ({
        id,
        sentiment: "positivo" as const,
        themes: ["sabor"],
        replyDraft: "Obrigado pela visita, Ana!",
      })),
    });
    const [o, n] = await t.run(async (ctx) => [await ctx.db.get(oldId), await ctx.db.get(newId)]);
    expect(o?.replyStatus).toBe("rascunho");
    expect(n?.replyStatus).toBe("aprovada");
    expect(n?.approvalBatchId).toMatch(/^auto-/);
  });
});
