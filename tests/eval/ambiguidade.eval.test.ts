// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Avaliação com o MODELO REAL (Gemini) das mensagens ambíguas/inesperadas (frente QA-B). Roda o pipeline do
// copiloto de verdade (convex-test + seed da demo + respond) no canal Telegram; só a chamada ao Gemini sai
// para a rede, todo o resto (Telegram, Meta…) é simulado. Fora do `npm test`:
//   EVAL_REAL=1 GEMINI_API_KEY=… npx vitest run tests/eval/ambiguidade.eval.test.ts
// Opcional: EVAL_ONLY=c10,c14 (só esses), EVAL_MAX_CALLS (teto de chamadas ao Gemini, padrão 120),
// EVAL_OUT=/caminho/relatorio.jsonl (uma linha por caso, para comparar antes/depois).
// Rejulgar um relatório salvo com o juiz atual, sem chamar o modelo: EVAL_REJUDGE=/caminho/relatorio.jsonl.
import { convexTest } from "convex-test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";
import { CASES, judge, POSTS, type Case, type Outcome, type PostKey } from "./ambiguidade.casos";

const modules = import.meta.glob("../../convex/**/*.ts");
const REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);
const ONLY = (process.env.EVAL_ONLY ?? "").split(",").filter(Boolean);
const MAX_CALLS = Number(process.env.EVAL_MAX_CALLS ?? 120);
const OUT = process.env.EVAL_OUT;
const TG_USER = "720777";

let geminiCalls = 0;
const realFetch = globalThis.fetch;

/** Só o Gemini vai para a rede (com teto de chamadas); Telegram e o resto recebem "ok" simulado. */
function stubNetwork() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://generativelanguage.googleapis.com/")) {
        if (++geminiCalls > MAX_CALLS) throw new Error(`teto de ${MAX_CALLS} chamadas ao Gemini atingido`);
        return realFetch(input, init);
      }
      return Response.json({ ok: true, result: { message_id: 1 } });
    }),
  );
}

async function runCase(c: Case): Promise<Outcome> {
  const t = convexTest(schema, modules);
  const businessId = (await t.mutation(internal.seed.resetDemoOps, {})) as Id<"businesses">;
  const { messageId, postIds } = await t.run(async (ctx) => {
    const now = Date.now();
    // Na demo, o Telegram age como a conta compartilhada (equipe), como em produção.
    const userId = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const membershipId = await ctx.db.insert("memberships", { userId, businessId, role: "equipe", createdAt: now - 30 * 86400000 });
    // Telegram vinculado (a prévia vai para esta conta, como em produção).
    await ctx.db.insert("telegramLinks", { membershipId, businessId, userId, telegramUserId: TG_USER, linkedAt: now - 86400000 });
    const postIds = {} as Record<PostKey, Id<"posts">>;
    for (const [key, p] of Object.entries(POSTS) as Array<[PostKey, (typeof POSTS)[PostKey]]>)
      postIds[key] = await ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: p.title,
        format: "foto",
        hook: "",
        takes: [],
        caption: `${p.title} hoje no Bora Comer`,
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "" },
        scheduledFor: now + 2 * 86400000,
        rationale: "",
        status: p.status,
        render: { status: "preview" },
        createdAt: now - p.ageHours * 3600000,
      });
    const start = now - (c.history.length + 2) * 60000;
    const threadId = await ctx.db.insert("chatThreads", {
      businessId,
      userId,
      title: "eval",
      createdAt: start,
      updatedAt: now,
      channel: "telegram",
      tgUserId: TG_USER,
      lastUserAt: now,
      userTurns: c.history.filter((m) => m.role === "user").length + 1,
    });
    let at = start;
    for (const m of c.history) {
      const card = m.card
        ? {
            tool: m.card.tool,
            args: JSON.stringify({ post_id: postIds[m.card.post] }),
            label: m.card.label,
            ...(m.card.outcome ? { outcome: { status: m.card.outcome, message: "ok", at } } : {}),
          }
        : undefined;
      await ctx.db.insert("chatMessages", {
        threadId,
        role: m.role,
        content: m.content,
        status: "ok",
        createdAt: (at += 60000),
        channel: "telegram",
        ...(card ? { pendingAction: card } : {}),
      });
    }
    await ctx.db.insert("chatMessages", { threadId, role: "user", content: c.text, status: "ok", createdAt: now, channel: "telegram" });
    const messageId = await ctx.db.insert("chatMessages", {
      threadId,
      role: "assistant",
      content: "",
      status: "gerando",
      toolCalls: [],
      createdAt: now + 1,
      channel: "telegram",
      origin: { userId, telegramUserId: TG_USER },
    });
    return { messageId, postIds };
  });
  await t.action(internal.copilot.respond, { messageId });
  const msg = (await t.run((ctx) => ctx.db.get(messageId)))!;
  const keyOf = (args: string): PostKey | "outro" | undefined => {
    const id = (JSON.parse(args || "{}") as { post_id?: string }).post_id;
    if (!id) return undefined;
    return (Object.entries(postIds).find(([, v]) => v === id)?.[0] as PostKey | undefined) ?? "outro";
  };
  const proposals = msg.pendingActions?.length ? msg.pendingActions : msg.pendingAction ? [msg.pendingAction] : [];
  const writes: Outcome["writes"] = [
    ...proposals.map((p) => ({ tool: p.tool, post: keyOf(p.args), auto: false })),
    ...(msg.toolCalls ?? []).filter((tc) => tc.status === "confirmada").map((tc) => ({ tool: tc.name, post: keyOf(tc.args), auto: true })),
  ];
  if (msg.status === "erro") throw new Error(`respond falhou: ${msg.content}`);
  return { answer: msg.content, writes, tools: (msg.toolCalls ?? []).map((tc) => `${tc.name}:${tc.status}`) };
}

const results: Array<{ id: string; tag: string; ok: boolean; fails: string[] }> = [];

describe.skipIf(!REAL)("QA-B: mensagens ambíguas com o modelo real", () => {
  afterAll(() => {
    const ok = results.filter((r) => r.ok).length;
    console.log(`\n=== QA-B: ${ok}/${results.length} passaram · ${geminiCalls} chamadas ao Gemini ===`);
    for (const r of results.filter((x) => !x.ok)) console.log(`✗ ${r.id} [${r.tag}] ${r.fails.join("; ")}`);
  });

  for (const c of CASES.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
    it(`${c.id} [${c.tag}] "${c.text.slice(0, 50)}"`, { timeout: 120000 }, async () => {
      stubNetwork();
      // Telegram "ligado" (sem os dois, a prévia volta "integração desligada"); a rede é simulada.
      process.env.TELEGRAM_BOT_TOKEN = "123456:eval";
      process.env.TELEGRAM_WEBHOOK_SECRET = "segredo-eval";
      process.env.TELEGRAM_BOT_USERNAME = "@BocaEvalBot";
      try {
        const out = await runCase(c);
        const fails = judge(c, out);
        results.push({ id: c.id, tag: c.tag, ok: !fails.length, fails });
        const line = { id: c.id, tag: c.tag, text: c.text, ok: !fails.length, fails, answer: out.answer, writes: out.writes, tools: out.tools };
        if (OUT) appendFileSync(OUT, `${JSON.stringify(line)}\n`);
        expect(fails, out.answer).toEqual([]);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  }
});

const REJUDGE = process.env.EVAL_REJUDGE;

describe.skipIf(!REJUDGE)("QA-B: rejulgar relatório salvo", () => {
  it("juiz atual sobre as respostas gravadas", () => {
    const rows = readFileSync(REJUDGE!, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { id: string; answer: string; writes: Outcome["writes"]; tools: string[] });
    let ok = 0;
    const lines: string[] = [];
    for (const r of rows) {
      const c = CASES.find((x) => x.id === r.id);
      if (!c) continue;
      const fails = judge(c, r);
      if (!fails.length) ok++;
      else lines.push(`✗ ${r.id} [${c.tag}] ${fails.join("; ")}`);
    }
    lines.push(`=== rejulgado: ${ok}/${rows.length} ===`);
    // O console do edge-runtime some em teste que passa: o resultado vai para <relatório>.juiz.txt.
    writeFileSync(`${REJUDGE}.juiz.txt`, `${lines.join("\n")}\n`);
  });
});
