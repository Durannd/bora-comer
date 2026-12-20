// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Copiloto no WhatsApp ponta a ponta no banco (convex-test), com a Graph API da Meta mockada no fetch:
// webhook (handshake, assinatura, idempotência), identidade pelo telefone, texto → conversa do copiloto,
// mídia → biblioteca (com e sem a capacidade) e o botão de confirmação executando a ação pendente.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { signBody } from "../convex/lib/whatsapp";
import { UNKNOWN_PHONE_MESSAGE } from "../convex/whatsapp";

const modules = import.meta.glob("../convex/**/*.ts");

const SECRET = "app-secret-de-teste";
const PNID = "PNID123";
const OWNER_PHONE = "5541999990000";
const READER_PHONE = "5541988880000";
const KITCHEN_PHONE = "5541977770000";
const MULTI_PHONE = "5541966660000";

type Sent = { to: string; type: string; text?: string; body?: string; ids: string[] };

/** fetch da Graph API: envios gravados em `sent`, mídia com metadados + download. */
function mockGraph() {
  const sent: Sent[] = [];
  const mediaCalls: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const auth = new Headers(init?.headers).get("Authorization");
    if (auth !== "Bearer token-de-teste") return new Response(JSON.stringify({ error: { message: "sem token" } }), { status: 401 });
    if (url === `https://graph.facebook.com/v23.0/${PNID}/messages`) {
      const body = JSON.parse(String(init?.body));
      if (body.status === "read") return Response.json({ success: true });
      const interactive = body.interactive;
      sent.push({
        to: body.to,
        type: body.type,
        text: body.text?.body,
        body: interactive?.body?.text,
        ids:
          interactive?.action?.buttons?.map((b: { reply: { id: string } }) => b.reply.id) ??
          interactive?.action?.sections?.[0]?.rows?.map((r: { id: string }) => r.id) ??
          [],
      });
      return Response.json({ messages: [{ id: `wamid.out.${sent.length}` }] });
    }
    if (url === "https://graph.facebook.com/v23.0/MEDIA1") {
      mediaCalls.push(url);
      return Response.json({
        url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=MEDIA1",
        mime_type: "image/jpeg",
        file_size: 4,
      });
    }
    if (url.startsWith("https://lookaside.fbsbx.com/")) {
      mediaCalls.push(url);
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { "content-type": "image/jpeg" } });
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent, mediaCalls, fetchMock };
}

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const base = {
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
    };
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const reader = await ctx.db.insert("users", { email: "socio@exemplo.com" });
    const kitchen = await ctx.db.insert("users", { email: "cozinha@exemplo.com" });
    const multi = await ctx.db.insert("users", { email: "dois@exemplo.com" });
    const real = await ctx.db.insert("businesses", { ...base, slug: "real", name: "Burger Real", isDemo: false });
    const other = await ctx.db.insert("businesses", { ...base, slug: "outro", name: "Pizza Outra", isDemo: false });
    await ctx.db.insert("memberships", { userId: owner, businessId: real, role: "dono", createdAt: now, phone: OWNER_PHONE });
    await ctx.db.insert("memberships", { userId: reader, businessId: real, role: "leitura", createdAt: now, phone: READER_PHONE });
    await ctx.db.insert("memberships", { userId: kitchen, businessId: real, role: "operacao", createdAt: now, phone: KITCHEN_PHONE });
    await ctx.db.insert("memberships", { userId: multi, businessId: real, role: "equipe", createdAt: now, phone: MULTI_PHONE });
    await ctx.db.insert("memberships", { userId: multi, businessId: other, role: "dono", createdAt: now, phone: MULTI_PHONE });
    return { owner, reader, kitchen, multi, real, other };
  });
  return { t, ids };
}

let seq = 0;
function webhookBody(from: string, message: Record<string, unknown>, wamid = `wamid.in.${++seq}`) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "15550000000", phone_number_id: PNID },
              contacts: [{ wa_id: from, profile: { name: "Fulano" } }],
              messages: [{ id: wamid, from, timestamp: String(Math.floor(Date.now() / 1000)), ...message }],
            },
          },
        ],
      },
    ],
  };
}

type T = Awaited<ReturnType<typeof setup>>["t"];

async function post(t: T, body: unknown, signature?: string) {
  const raw = JSON.stringify(body);
  const sig = signature ?? `sha256=${await signBody(new TextEncoder().encode(raw), SECRET)}`;
  return t.fetch("/whatsapp/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": sig },
    body: raw,
  });
}

/** Roda tudo o que o webhook agendou (processamento, copiloto sem Gemini, entrega da resposta). */
async function drain(t: T) {
  await t.finishAllScheduledFunctions(() => vi.runAllTimers());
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

describe("whatsapp · webhook", () => {
  it("handshake devolve o challenge só com o verify token certo; sem env fica desligado", async () => {
    const { t } = await setup();
    const ok = await t.fetch("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verifica-123&hub.challenge=987", { method: "GET" });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("987");
    const bad = await t.fetch("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=987", { method: "GET" });
    expect(bad.status).toBe(403);
    delete process.env.WHATSAPP_APP_SECRET;
    expect(
      (await t.fetch("/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verifica-123&hub.challenge=1", { method: "GET" })).status,
    ).toBe(404);
    expect((await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "oi" } }), "sha256=00")).status).toBe(404);
  });

  it("assinatura inválida ou ausente → 401 e nada é gravado", async () => {
    const { t } = await setup();
    mockGraph();
    const body = webhookBody(OWNER_PHONE, { type: "text", text: { body: "oi" } });
    expect((await post(t, body, `sha256=${"0".repeat(64)}`)).status).toBe(401);
    const raw = JSON.stringify(body);
    expect((await t.fetch("/whatsapp/webhook", { method: "POST", body: raw })).status).toBe(401);
    // Assinado com outro segredo.
    const forged = `sha256=${await signBody(new TextEncoder().encode(raw), "outro-segredo")}`;
    expect((await post(t, body, forged)).status).toBe(401);
    expect(await t.run((ctx) => ctx.db.query("whatsappInbound").collect())).toEqual([]);
  });

  it("idempotência: o mesmo wamid entregue duas vezes é processado uma vez; statuses são ignorados", async () => {
    const { t } = await setup();
    const { sent } = mockGraph();
    const body = webhookBody(OWNER_PHONE, { type: "text", text: { body: "Como estão minhas avaliações?" } }, "wamid.repetido");
    expect((await post(t, body)).status).toBe(200);
    expect((await post(t, body)).status).toBe(200);
    const statusOnly = {
      object: "whatsapp_business_account",
      entry: [
        { changes: [{ field: "messages", value: { metadata: { phone_number_id: PNID }, statuses: [{ id: "wamid.x", status: "read" }] } }] },
      ],
    };
    expect((await post(t, statusOnly)).status).toBe(200);
    await drain(t);
    const inbound = await t.run((ctx) => ctx.db.query("whatsappInbound").collect());
    expect(inbound).toHaveLength(1);
    expect(inbound[0]).toMatchObject({ wamid: "wamid.repetido", status: "processada" });
    expect(inbound[0].payload).toBeUndefined(); // conteúdo não fica guardado depois de tratado
    const userMessages = await t.run(async (ctx) => (await ctx.db.query("chatMessages").collect()).filter((m) => m.role === "user"));
    expect(userMessages).toHaveLength(1);
    expect(sent.filter((s) => s.type === "text")).toHaveLength(1);
  });
});

describe("whatsapp · identidade", () => {
  it("telefone desconhecido recebe um aviso curto (uma vez por dia) e nada do negócio", async () => {
    const { t } = await setup();
    const { sent } = mockGraph();
    await post(t, webhookBody("5511912345678", { type: "text", text: { body: "me mostra as avaliações" } }));
    await post(t, webhookBody("5511912345678", { type: "text", text: { body: "oi?" } }));
    await drain(t);
    expect(sent).toEqual([{ to: "5511912345678", type: "text", text: UNKNOWN_PHONE_MESSAGE, body: undefined, ids: [] }]);
    expect(await t.run((ctx) => ctx.db.query("chatThreads").collect())).toEqual([]);
  });

  it("aceita o wa_id sem o nono dígito e responde para o número exato que escreveu", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    await post(t, webhookBody("554199990000", { type: "text", text: { body: "oi" } }));
    await drain(t);
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ userId: ids.owner, businessId: ids.real, channel: "whatsapp" });
    expect(sent.at(-1)?.to).toBe("554199990000");
  });

  it("telefone em dois negócios: pergunta qual (um botão por negócio), lembra a escolha e processa a mensagem que esperava", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    await post(t, webhookBody(MULTI_PHONE, { type: "text", text: { body: "Quantas avaliações tenho?" } }));
    await drain(t);
    const list = sent.find((s) => s.type === "interactive");
    expect(list?.ids).toHaveLength(2);
    expect(list?.ids.every((id) => id.startsWith("lt:"))).toBe(true);
    expect(await t.run((ctx) => ctx.db.query("chatThreads").collect())).toEqual([]);

    await post(
      t,
      webhookBody(MULTI_PHONE, {
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: `biz:${ids.other}`, title: "Pizza Outra" } },
      }),
    );
    await drain(t);
    const threads = await t.run((ctx) => ctx.db.query("chatThreads").collect());
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ businessId: ids.other, userId: ids.multi, channel: "whatsapp" });
    const session = await t.run((ctx) => ctx.db.query("whatsappSessions").collect());
    expect(session[0]).toMatchObject({ phone: MULTI_PHONE, businessId: ids.other, userId: ids.multi });

    // Um id de negócio que não é deste telefone não troca nada.
    await post(
      t,
      webhookBody(MULTI_PHONE, {
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: `biz:${ids.owner}`, title: "x" } },
      }),
    );
    await drain(t);
    expect((await t.run((ctx) => ctx.db.query("whatsappSessions").collect()))[0].businessId).toBe(ids.other);
  });
});

describe("whatsapp · mais de um negócio", () => {
  it("fotos em dúvida: uma pergunta com até 3 botões curtos; a escolha guarda todas no negócio certo", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    for (let i = 0; i < 2; i++) await post(t, webhookBody(MULTI_PHONE, { type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg" } }));
    await drain(t);
    const perguntas = sent.filter((s) => s.type === "interactive");
    expect(perguntas).toHaveLength(1);
    expect(perguntas[0].body).toBe("De qual negócio são essas fotos?");
    expect(await t.run((ctx) => ctx.db.query("media").collect())).toEqual([]);
    for (const id of perguntas[0].ids) expect(id.length).toBeLessThanOrEqual(64);
    // A ordem é a dos nomes: Burger Real, Pizza Outra.
    await post(t, webhookBody(MULTI_PHONE, { type: "interactive", interactive: { type: "button_reply", button_reply: { id: perguntas[0].ids[1], title: "Pizza Outra" } } }));
    await drain(t);
    const media = await t.run((ctx) => ctx.db.query("media").collect());
    // A mesma imagem duas vezes: guardada uma vez só, como sempre.
    expect(media.map((m) => m.businessId)).toEqual([ids.other]);
  });
});

describe("whatsapp · copiloto", () => {
  it("texto vira mensagem numa conversa whatsapp, agenda o respond e a resposta volta pelo WhatsApp", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "O que estão reclamando de mim?" } }));
    // Só o processamento da entrada (o respond fica agendado).
    await t.finishInProgressScheduledFunctions();
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.some((s) => s.name.includes("copilot") && s.name.includes("respond"))).toBe(true);
    const thread = (await t.run((ctx) => ctx.db.query("chatThreads").collect()))[0];
    expect(thread).toMatchObject({ businessId: ids.real, userId: ids.owner, channel: "whatsapp" });
    const msgs = await t.run((ctx) => ctx.db.query("chatMessages").collect());
    expect(msgs.find((m) => m.role === "user")?.content).toBe("O que estão reclamando de mim?");

    await drain(t);
    // Sem Gemini, o respond responde o aviso padrão, que é entregue no WhatsApp.
    const reply = sent.filter((s) => s.type === "text").at(-1);
    expect(reply?.to).toBe(OWNER_PHONE);
    expect(reply?.text).toContain("Não consigo conversar agora");
    const outbound = await t.run((ctx) => ctx.db.query("whatsappOutbound").collect());
    expect(outbound.every((o) => !JSON.stringify(o).includes("token-de-teste"))).toBe(true);

    // A segunda mensagem continua a mesma conversa.
    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "E o plano da semana?" } }));
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("chatThreads").collect())).toHaveLength(1);
  });

  it("botão ✅ executa a ação pendente pela mesma lógica do confirmAction (e só para o dono da conversa)", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    const messageId = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.real,
        userId: ids.owner,
        title: "x",
        createdAt: now,
        updatedAt: now,
        channel: "whatsapp",
      });
      return ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "Posso anotar?",
        status: "ok",
        toolCalls: [{ name: "registrar_no_diario", args: '{"texto":"Acabou a costela hoje"}', status: "aguardando_confirmacao" }],
        pendingAction: { tool: "registrar_no_diario", args: '{"texto":"Acabou a costela hoje"}', label: "Anotar no diário de hoje" },
        createdAt: now,
      });
    });
    const click = (from: string) =>
      post(
        t,
        webhookBody(from, {
          type: "interactive",
          interactive: { type: "button_reply", button_reply: { id: `ok:${messageId}`, title: "✅ Confirmar" } },
        }),
      );

    // Outro membro do mesmo negócio não confirma a conversa do dono.
    await click(KITCHEN_PHONE);
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toEqual([]);
    expect(sent.at(-1)).toMatchObject({ to: KITCHEN_PHONE, text: "Essa conversa não foi encontrada." });

    await click(OWNER_PHONE);
    await drain(t);
    const entries = await t.run((ctx) => ctx.db.query("diaryEntries").collect());
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ userId: ids.owner, businessId: ids.real, text: "Acabou a costela hoje" });
    const msg = await t.run((ctx) => ctx.db.get(messageId as Id<"chatMessages">));
    expect(msg?.pendingAction?.outcome?.status).toBe("confirmada");
    expect(sent.at(-1)?.text).toMatch(/^✅ Feito: anotado no diário/);

    // Segundo clique (botão velho no WhatsApp): não executa de novo; responde curto que já foi resolvido (QA-T4).
    const before = sent.length;
    await click(OWNER_PHONE);
    await drain(t);
    expect(await t.run((ctx) => ctx.db.query("diaryEntries").collect())).toHaveLength(1);
    expect(sent.length).toBe(before + 1);
    expect(sent.at(-1)?.text).toMatch(/^Esse cartão já foi resolvido/);
  });

  it("resposta com ação pendente chega com os botões Confirmar/Cancelar carregando o messageId", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    const messageId = await t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.real,
        userId: ids.owner,
        title: "x",
        createdAt: now,
        updatedAt: now,
        channel: "whatsapp",
      });
      await ctx.db.insert("whatsappSessions", {
        phone: OWNER_PHONE,
        userId: ids.owner,
        businessId: ids.real,
        threadId,
        lastInboundAt: now,
      });
      return ctx.db.insert("chatMessages", { threadId, role: "assistant", content: "", status: "gerando", toolCalls: [], createdAt: now });
    });
    await t.mutation(internal.copilot.patchMessage, {
      messageId,
      status: "ok",
      content: "Posso **marcar como feita**? Confirme no cartão abaixo.",
      pendingAction: { tool: "marcar_acao_feita", args: "{}", label: "Marcar como feita: “Responder avaliações”" },
    });
    await drain(t);
    // T9: uma mensagem só: o cartão (a frase "Posso…? Confirme nos botões abaixo." era pergunta em dobro).
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: OWNER_PHONE, type: "interactive", ids: [`ok:${messageId}`, `no:${messageId}`] });
    expect(sent[0].body).toMatch(/^\*Confirma\?\*\nMarcar como feita/);
  });

  it("fora da janela de 24h não envia (fica registrado como fora_da_janela)", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    await t.run((ctx) => ctx.db.insert("whatsappSessions", { phone: OWNER_PHONE, lastInboundAt: Date.now() - 25 * 3600000 }));
    const out = await t.action(internal.whatsapp.sendText, { businessId: ids.real, userId: ids.owner, text: "Seu post está pronto" });
    expect(out).toMatchObject({ sent: 0, reason: "fora da janela de 24h" });
    expect(sent).toEqual([]);
    const log = await t.run((ctx) => ctx.db.query("whatsappOutbound").collect());
    expect(log.map((l) => l.status)).toEqual(["fora_da_janela"]);
  });
});

describe("whatsapp · mídia", () => {
  const image = { type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg", sha256: "x" } };

  it("papel com midia_enviar: a foto vira mídia da biblioteca e a Nina analisa", async () => {
    const { t, ids } = await setup();
    const { sent, mediaCalls } = mockGraph();
    await post(t, webhookBody(KITCHEN_PHONE, image));
    await drain(t);
    expect(mediaCalls).toHaveLength(2);
    const media = await t.run((ctx) => ctx.db.query("media").collect());
    expect(media).toHaveLength(1);
    expect(media[0]).toMatchObject({ businessId: ids.real, kind: "image", contentType: "image/jpeg", status: "pronto" });
    expect(media[0].storageId).toBeTruthy();
    // QA-T8 (C15): uma confirmação só, quando a Nina termina de olhar.
    expect(sent.filter((m) => /Recebi a foto/.test(m.text ?? ""))).toEqual([]);
    expect(sent.at(-1)?.text).toMatch(/^Recebi sua foto: parece ser/);
  });

  it("papel leitura: recusado antes de baixar qualquer coisa", async () => {
    const { t } = await setup();
    const { sent, mediaCalls } = mockGraph();
    await post(t, webhookBody(READER_PHONE, image));
    await drain(t);
    expect(mediaCalls).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("media").collect())).toEqual([]);
    expect(sent.at(-1)?.text).toMatch(/não permite enviar fotos e vídeos/);
  });
});

describe("whatsapp · mensagens em sequência", () => {
  /** Conversa do dono com uma resposta ainda sendo gerada (o copiloto está ocupado). */
  async function busyThread(t: T, ids: Awaited<ReturnType<typeof setup>>["ids"]) {
    return t.run(async (ctx) => {
      const now = Date.now();
      const threadId = await ctx.db.insert("chatThreads", {
        businessId: ids.real,
        userId: ids.owner,
        title: "x",
        createdAt: now,
        updatedAt: now,
        channel: "whatsapp",
      });
      await ctx.db.insert("whatsappSessions", {
        phone: OWNER_PHONE,
        userId: ids.owner,
        businessId: ids.real,
        threadId,
        lastInboundAt: now,
      });
      await ctx.db.insert("chatMessages", { threadId, role: "user", content: "faz um post", status: "ok", createdAt: now });
      const generating = await ctx.db.insert("chatMessages", {
        threadId,
        role: "assistant",
        content: "",
        status: "gerando",
        toolCalls: [],
        createdAt: now + 1,
      });
      return { threadId, generating };
    });
  }

  it("mensagens que chegam enquanto o copiloto responde entram na fila e viram UMA pergunta depois (nada se perde)", async () => {
    const { t, ids } = await setup();
    const { sent } = mockGraph();
    const { threadId, generating } = await busyThread(t, ids);

    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "pode sim" } }));
    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "usa as fotos que mandei" } }));
    await drain(t);
    // Antes: "Ainda estou respondendo a última mensagem." e a mensagem descartada.
    expect(sent.some((s) => /Ainda estou respondendo/.test(s.text ?? ""))).toBe(false);
    const inbound = await t.run((ctx) => ctx.db.query("whatsappInbound").collect());
    expect(inbound.map((i) => i.status)).toEqual(["na_fila", "na_fila"]);

    // A resposta atual termina e é entregue: a fila vira a próxima pergunta (as duas juntas, em ordem).
    await t.mutation(internal.copilot.patchMessage, { messageId: generating, status: "ok", content: "Resposta da primeira" });
    await drain(t);
    const msgs = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter((m) => m.threadId === threadId);
    expect(msgs.filter((m) => m.role === "user").map((m) => m.content)).toEqual(["faz um post", "pode sim\nusa as fotos que mandei"]);
    expect(msgs.filter((m) => m.role === "assistant").every((m) => m.status === "ok")).toBe(true);
    const texts = sent.filter((s) => s.type === "text").map((s) => s.text ?? "");
    expect(texts[0]).toBe("Resposta da primeira");
    expect(texts.at(-1)).toContain("Não consigo conversar agora"); // a pergunta da fila foi respondida (sem Gemini, o aviso padrão)
    const after = await t.run((ctx) => ctx.db.query("whatsappInbound").collect());
    expect(after.every((i) => i.status === "processada" && i.payload === undefined)).toBe(true);
  });

  it("resposta anterior que caiu sem terminar não prende a fila: a próxima mensagem leva as que esperavam", async () => {
    const { t, ids } = await setup();
    mockGraph();
    const { threadId } = await busyThread(t, ids);
    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "primeira" } }));
    await drain(t);
    // 2 minutos depois, o "gerando" é dado como perdido; a mensagem nova leva a que estava na fila.
    vi.advanceTimersByTime(121000);
    await post(t, webhookBody(OWNER_PHONE, { type: "text", text: { body: "segunda" } }));
    await drain(t);
    const users = (await t.run((ctx) => ctx.db.query("chatMessages").collect())).filter(
      (m) => m.threadId === threadId && m.role === "user",
    );
    expect(users.map((m) => m.content)).toEqual(["faz um post", "primeira\nsegunda"]);
  });
});
