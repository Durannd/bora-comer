// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Retorno assíncrono do copiloto (convex-test, Graph API da Meta mockada no fetch, sem Gemini → a Nina usa
// o roteiro determinístico): o pedido confirmado vira um job ligado à conversa e, quando a Nina termina
// (ou falha), a conversa recebe a mensagem do resultado — no WhatsApp, com a prévia e os botões.
// Caso real (28/11): a testadora pediu um post pelo WhatsApp e nunca recebeu o post nem um retorno.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const PNID = "PNID123";
const PHONE = "5541999990000";

type Sent = { to: string; type: string; text?: string; body?: string; ids: string[] };

function mockGraph() {
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `https://graph.facebook.com/v23.0/${PNID}/messages`) {
      const body = JSON.parse(String(init?.body));
      if (body.status === "read") return Response.json({ success: true });
      sent.push({
        to: body.to,
        type: body.type,
        text: body.text?.body ?? body.image?.caption,
        body: body.interactive?.body?.text,
        ids: body.interactive?.action?.buttons?.map((b: { reply: { id: string } }) => b.reply.id) ?? [],
      });
      return Response.json({ messages: [{ id: `wamid.out.${sent.length}` }] });
    }
    return new Response("not found", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { sent, fetchMock };
}

async function setup({ channel }: { channel: "whatsapp" | "web" }) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
      isDemo: false,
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
    });
    await ctx.db.insert("memberships", { userId: owner, businessId, role: "dono", createdAt: now, phone: PHONE });
    for (let i = 0; i < 3; i++)
      await ctx.db.insert("media", {
        businessId,
        filename: `evento-${i}.jpg`,
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        description: "Pessoas reunidas num evento de tecnologia no salão",
        createdAt: now,
      });
    const threadId = await ctx.db.insert("chatThreads", {
      businessId,
      userId: owner,
      title: "post",
      createdAt: now,
      updatedAt: now,
      ...(channel === "whatsapp" ? { channel } : {}),
    });
    if (channel === "whatsapp")
      await ctx.db.insert("whatsappSessions", { phone: PHONE, userId: owner, businessId, threadId, lastInboundAt: now });
    const args = JSON.stringify({ tema: "noite de tecnologia no salão" });
    const messageId = await ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "Posso pedir à Nina? Confirme no cartão abaixo.",
      status: "ok",
      toolCalls: [{ name: "criar_rascunho_post", args, status: "aguardando_confirmacao" }],
      pendingAction: { tool: "criar_rascunho_post", args, label: "Pedir à Nina um roteiro" },
      createdAt: now,
    });
    return { owner, businessId, threadId, messageId };
  });
  return { t, ids };
}

type T = Awaited<ReturnType<typeof setup>>["t"];
const drain = (t: T) => t.finishAllScheduledFunctions(() => vi.runAllTimers());
const assistantTexts = async (t: T, threadId: Id<"chatThreads">) =>
  (await t.run((ctx) => ctx.db.query("chatMessages").collect()))
    .filter((m) => m.threadId === threadId && m.role === "assistant")
    .map((m) => m.content);

const ENV = { ...process.env };
beforeEach(() => {
  vi.useFakeTimers();
  delete process.env.GEMINI_API_KEY;
  process.env.WHATSAPP_TOKEN = "token-de-teste";
  process.env.WHATSAPP_PHONE_NUMBER_ID = PNID;
  process.env.WHATSAPP_APP_SECRET = "segredo";
  process.env.WHATSAPP_VERIFY_TOKEN = "verifica";
  process.env.DAILY_BUDGET_UNITS = "300";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

describe("copiloto · retorno do pedido à Nina", () => {
  it("WhatsApp: confirmado → a Nina gera com o tema → a conversa recebe o resultado, a prévia e os botões", async () => {
    const { t, ids } = await setup({ channel: "whatsapp" });
    const { sent } = mockGraph();
    const out = await t.mutation(internal.whatsapp.confirmFromWhatsapp, { phone: PHONE, messageId: ids.messageId, accept: true });
    expect(out.message).toMatch(/eu aviso aqui quando ficar pronto/);
    await drain(t);

    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(posts).toHaveLength(1);
    // O tema chegou à Nina (roteiro determinístico usa o brief como título).
    expect(posts[0].title).toBe("noite de tecnologia no salão");
    const jobs = await t.run((ctx) => ctx.db.query("copilotJobs").collect());
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ threadId: ids.threadId, status: "ok", postId: posts[0]._id });

    const texts = await assistantTexts(t, ids.threadId);
    const done = texts.find((c) => c.startsWith("A Nina terminou"));
    expect(done).toContain("“noite de tecnologia no salão”");
    expect(done).toMatch(/fila de aprovação\. Mando a prévia aqui embaixo/);
    // IA fora (sem Gemini) → roteiro base: o dono fica sabendo.
    expect(done).toMatch(/roteiro base: revise o texto/);

    // No WhatsApp (T9): a prévia e, no cartão com os botões do post, o aviso da Nina (sem mensagem a mais).
    expect(sent.some((s) => s.text?.startsWith("A Nina terminou"))).toBe(false);
    const card = sent.find((s) => s.type === "interactive" && s.ids.includes(`pub:${posts[0]._id}`));
    expect(card?.body).toMatch(/^A Nina terminou: \*“noite de tecnologia no salão”\* está na fila de aprovação\. A IA estava fora/);
    expect(card?.body).not.toMatch(/aqui embaixo/);
    expect(sent.every((s) => s.to === PHONE)).toBe(true);
  });

  it("WhatsApp: a Nina falha (biblioteca esvaziou) → a conversa recebe o motivo e o próximo passo, sem post", async () => {
    const { t, ids } = await setup({ channel: "whatsapp" });
    const { sent } = mockGraph();
    await t.mutation(internal.whatsapp.confirmFromWhatsapp, { phone: PHONE, messageId: ids.messageId, accept: true });
    // Entre a confirmação e a geração, a mídia sai da biblioteca.
    await t.run(async (ctx) => {
      for (const m of await ctx.db.query("media").collect()) await ctx.db.delete(m._id);
    });
    await drain(t);

    expect(await t.run((ctx) => ctx.db.query("posts").collect())).toEqual([]);
    const job = (await t.run((ctx) => ctx.db.query("copilotJobs").collect()))[0];
    expect(job.status).toBe("erro");
    const failure = (await assistantTexts(t, ids.threadId)).find((c) => c.startsWith("A Nina não conseguiu"));
    expect(failure).toMatch(/biblioteca está vazia: mande aqui mesmo fotos e vídeos/);
    expect(sent.some((s) => s.text?.startsWith("A Nina não conseguiu montar o post"))).toBe(true);
  });

  it("web: o resultado aparece no histórico da conversa (sem envio de WhatsApp)", async () => {
    const { t, ids } = await setup({ channel: "web" });
    const { fetchMock } = mockGraph();
    const as = t.withIdentity({ subject: `${ids.owner}|sessao` });
    await as.mutation(api.copilot.confirmAction, { messageId: ids.messageId, accept: true });
    await drain(t);
    const texts = await assistantTexts(t, ids.threadId);
    expect(texts.some((c) => /^Feito: a Nina começou o roteiro; eu aviso aqui/.test(c))).toBe(true);
    expect(texts.at(-1)).toMatch(/^A Nina terminou: \*\*“noite de tecnologia no salão”\*\* está na fila de aprovação em Posts\./);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("vigia: tentativa cuja action morreu é reagendada (com espera), não dada como falha", async () => {
    const { t, ids } = await setup({ channel: "web" });
    mockGraph();
    await t.run((ctx) =>
      ctx.db.insert("copilotJobs", {
        businessId: ids.businessId,
        userId: ids.owner,
        threadId: ids.threadId,
        tool: "rodar_agente",
        args: JSON.stringify({ agente: "davi" }),
        label: "Davi (diagnóstico)",
        status: "rodando",
        createdAt: Date.now() - 20 * 60000,
        attempts: 1,
      }),
    );
    await t.mutation(internal.scheduled.watchdog, {});
    const job = (await t.run((ctx) => ctx.db.query("copilotJobs").collect()))[0];
    expect(job).toMatchObject({ status: "rodando", attempts: 2, lastError: "a tentativa anterior parou no meio" });
    expect(job.nextRunAt).toBeGreaterThan(Date.now());
    const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(scheduled.some((s) => s.name.includes("runJob") && (s.args[0] as { attempt?: number }).attempt === 2)).toBe(true);
  });

  it("vigia: na 3ª tentativa perdida vira falha explicada na conversa (nunca silêncio)", async () => {
    const { t, ids } = await setup({ channel: "web" });
    mockGraph();
    await t.run((ctx) =>
      ctx.db.insert("copilotJobs", {
        businessId: ids.businessId,
        userId: ids.owner,
        threadId: ids.threadId,
        tool: "rodar_agente",
        args: JSON.stringify({ agente: "davi" }),
        label: "Davi (diagnóstico)",
        status: "rodando",
        createdAt: Date.now() - 60 * 60000,
        attempts: 3,
        nextRunAt: Date.now() - 20 * 60000,
      }),
    );
    await t.mutation(internal.scheduled.watchdog, {});
    const job = (await t.run((ctx) => ctx.db.query("copilotJobs").collect()))[0];
    expect(job.status).toBe("erro");
    expect((await assistantTexts(t, ids.threadId)).at(-1)).toBe(
      "O Davi não conseguiu terminar. Demorou demais e parou no meio. Pode pedir de novo.",
    );
  });
});
