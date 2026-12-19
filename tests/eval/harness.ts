/// <reference types="vite/client" />
// Harness de avaliação do bot com o MODELO REAL: o pipeline inteiro do copiloto (webhook do Telegram →
// núcleo de mensagens → copiloto → cartão → clique → job → aviso) roda no convex-test com o seed da demo,
// e só as voltas do copiloto (pedidos com `tools`) vão para o Gemini de verdade. O resto do mundo é
// simulado: Bot API do Telegram (capturada), render do servidor, transcrição do áudio e as chamadas dos
// agentes (Nina/Vera/Theo recebem HTTP 400 e caem no modo determinístico, salvo EVAL_REAL_AGENTS=1).
//
// Uso: GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval
// Teto de custo: EVAL_MAX_CALLS (padrão 140) chamadas ao Gemini por execução; passou disso, 429.
import { readFileSync } from "node:fs";
import { convexTest } from "convex-test";
import { vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
export const TOKEN = "123456:token-de-teste_TG";
const SECRET = "segredo_de-teste-42";
export const RENDER_URL = "https://render.eval.test/api/render";
const SITE = "https://boca.eval.test";

export const EVAL_REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);
const MAX_CALLS = Number(process.env.EVAL_MAX_CALLS ?? 140);
const REAL_AGENTS = process.env.EVAL_REAL_AGENTS === "1";

/** Contador global (todos os cenários do processo). */
export const usage = { copilot: 0, agents: 0, blocked: 0 };

export type Button = { text: string; data: string };
export type Out = { method: string; text: string; buttons: Button[] };

type Json = Record<string, unknown>;
const realFetch = globalThis.fetch.bind(globalThis);

function outOf(method: string, body: Json): Out {
  const kb = (body.reply_markup as { inline_keyboard?: Array<Array<{ text: string; callback_data?: string }>> } | undefined)
    ?.inline_keyboard;
  const text = String(body.text ?? body.caption ?? (method === "sendMediaGroup" ? "[álbum]" : ""));
  return {
    method,
    text: method === "sendVideo" ? `[vídeo] ${text}` : method === "sendPhoto" ? `[foto] ${text}` : text,
    buttons: (kb ?? []).flat().map((b) => ({ text: b.text, data: String(b.callback_data ?? "") })),
  };
}

/** Foto de verdade: com os agentes reais, a Nina precisa conseguir abrir o que "chegou" no Telegram. */
const FOTO = new Uint8Array(readFileSync("public/demo-media/milkshake.jpg"));

let seq = 9000;
const nowSec = () => Math.floor(Date.now() / 1000);

export type World = Awaited<ReturnType<typeof bootWorld>>;

/**
 * Mundo novo: demo recém-semeada + 2 posts na fila de aprovação + 1 agendado, Telegram do Yuki
 * vinculado (pelo código gerado na sessão de convidado, o caso real da demo).
 */
/** T9: volta roteirizada do copiloto (sem modelo real): recebe o pedido e devolve as partes da resposta. */
export type ScriptTurn = (body: { contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> }) => Array<Record<string, unknown>>;

export async function bootWorld(name: string, opts: { tgUser?: number; script?: ScriptTurn[] } = {}) {
  const tgUser = opts.tgUser ?? 730000 + Math.floor(Math.random() * 9999);
  const outbox: Out[] = [];
  const log: string[] = [];
  let transcript = "";

  process.env.TELEGRAM_BOT_TOKEN = TOKEN;
  process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;
  process.env.TELEGRAM_BOT_USERNAME = "@BocaEvalBot";
  process.env.APP_URL = SITE;
  // Igual ao deployment: SITE_URL é o do Convex Auth (localhost no dev), o público é APP_URL.
  process.env.SITE_URL = "http://localhost:3000";
  process.env.RENDER_API_URL = RENDER_URL;
  process.env.RENDER_SECRET = "segredo-render-eval";
  process.env.DAILY_BUDGET_UNITS = "500";

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (/^https:\/\/(generativelanguage|aiplatform)\.googleapis\.com\//.test(url)) {
        const body = JSON.parse(String(init?.body ?? "{}")) as Json;
        // P1: a 2ª tentativa do "Quando?" (copilot.modelWhen) também vai ao modelo real (conta como copiloto).
        const isCopilot = Boolean(body.tools) || JSON.stringify(body.systemInstruction ?? "").includes("[quando-publicar]");
        const raw = JSON.stringify(body.contents ?? []);
        // Transcrição do áudio: simulada (o texto vem do cenário).
        if (!isCopilot && /"mimeType":"audio\//.test(raw))
          return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify({ texto: transcript }) }] } }] });
        if (!isCopilot && !REAL_AGENTS) return Response.json({ error: { message: "agentes simulados no eval" } }, { status: 400 });
        if (opts.script) {
          const parts = (opts.script.shift() ?? (() => [{ text: "Certo." }]))(body as Parameters<ScriptTurn>[0]);
          const payload = { candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }] };
          if (url.includes(":streamGenerateContent"))
            return new Response(`data: ${JSON.stringify(payload)}\n\n`, { headers: { "content-type": "text/event-stream" } });
          return Response.json(payload);
        }
        if (usage.copilot + usage.agents >= MAX_CALLS) {
          usage.blocked++;
          return Response.json({ error: { message: "teto do eval" } }, { status: 429 });
        }
        if (isCopilot) usage.copilot++;
        else usage.agents++;
        return realFetch(input, init);
      }
      const body = (() => {
        try {
          return JSON.parse(String(init?.body ?? "{}")) as Json;
        } catch {
          return {};
        }
      })();
      // Render do servidor: saudável; Reel aceita o job (o "pronto" o cenário simula com finishReel);
      // slides saem na hora (um JPEG por slide).
      if (url.startsWith(RENDER_URL)) {
        if ((init?.method ?? "GET") === "GET" && url === RENDER_URL) return Response.json({ ok: true });
        if (init?.method === "POST" && body.kind === "reel") return Response.json({ id: "render-eval-1" });
        if (init?.method === "POST" && body.kind === "slides") {
          const n = ((body.inputProps as { slides?: unknown[] } | undefined)?.slides ?? []).length;
          return Response.json({ urls: Array.from({ length: n }, (_, i) => `${RENDER_URL}/out/slide-${i}.jpg`) });
        }
        if (url.includes("/out/")) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { headers: { "content-type": "image/jpeg" } });
        return Response.json({ status: "renderizando", progress: 0.4 });
      }
      if (url.startsWith(`https://api.telegram.org/file/bot${TOKEN}/`)) {
        const isAudio = url.includes("voice/");
        const isVideo = url.includes("videos/");
        return new Response(
          isAudio ? new Uint8Array([0x4f, 0x67, 0x67, 0x53]) : isVideo ? new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74]) : FOTO,
          { headers: { "content-type": isAudio ? "audio/ogg" : isVideo ? "video/mp4" : "image/jpeg" } },
        );
      }
      const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
      if (m) {
        if (m[1] !== TOKEN) return Response.json({ ok: false }, { status: 401 });
        const method = m[2];
        if (method === "getFile")
          return Response.json({
            ok: true,
            result: {
              file_id: body.file_id,
              file_size: 6,
              file_path: String(body.file_id).startsWith("v") ? "voice/f.oga" : String(body.file_id).startsWith("m") ? "videos/f.mp4" : "photos/f.jpg",
            },
          });
        // Só o que vai para ESTE chat (sobras agendadas de um cenário anterior não entram no relatório).
        if (/^send(Message|Photo|Video|MediaGroup)$/.test(method) && String(body.chat_id) === String(tgUser)) {
          const out = outOf(method, body);
          outbox.push(out);
          log.push(`BOT: ${out.text.replace(/\s+/g, " ").slice(0, 400)}${out.buttons.length ? `  [${out.buttons.map((b) => b.text).join(" | ")}]` : ""}`);
        }
        return Response.json({ ok: true, result: method === "sendMediaGroup" ? [{ message_id: 1 }] : { message_id: outbox.length } });
      }
      // Qualquer outra rede (Places, Apify, mídia da demo, PageSpeed…): fora do ar no eval.
      return new Response("fora do eval", { status: 404 });
    }),
  );

  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const { seedDemo } = await import("../../convex/seed");
    const business = await seedDemo(ctx);
    const now = Date.now();
    const demoUser = await ctx.db.insert("users", { email: "demo@bocaaboca.app" });
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    await ctx.db.insert("memberships", { userId: demoUser, businessId: business, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: business, role: "convidado", createdAt: now });
    const media = await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", business))
      .collect();
    const images = media.filter((x) => x.kind === "image");
    const takes = images.slice(0, 3).map((x, i) => ({ mediaId: x._id, start: 0, end: 3, overlay: `corte ${i + 1}` }));
    const post = (title: string, format: "reel" | "carrossel" | "foto", status: "aprovacao" | "agendado", inDays: number) =>
      ctx.db.insert("posts", {
        businessId: business,
        origin: "manual",
        title,
        format,
        hook: `${title}: vem ver`,
        takes: format === "foto" ? takes.slice(0, 1) : takes,
        caption: `${title} saindo hoje no Bora Comer. Peça pelo WhatsApp!`,
        hashtags: ["#curitiba", "#hamburguer"],
        cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
        audio: { kind: "original", name: "Som original" },
        scheduledFor: now + inDays * 86400000,
        rationale: "Post de teste do eval",
        status,
        render: { status: "preview" },
        createdAt: now,
      });
    return {
      business,
      demoUser,
      guest,
      smashFoto: await post("Smash duplo na chapa", "foto", "aprovacao", 1),
      brunchFoto: await post("Brunch de domingo", "foto", "aprovacao", 2),
      agendado: await post("Noite do hambúrguer", "foto", "agendado", 2),
    };
  });

  const webhook = (body: unknown) =>
    t.fetch("/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
      body: JSON.stringify(body),
    });
  /** Roda tudo que está agendado para agora (timers reais: o que é para daqui a horas fica para depois). */
  const drain = async () => {
    for (let i = 0; i < 4; i++) {
      await t.finishAllScheduledFunctions(() => undefined, 200);
      await new Promise((r) => setTimeout(r, 30));
    }
  };
  const from = { id: tgUser, is_bot: false, first_name: "Yuki" };
  const chat = { id: tgUser, type: "private" };
  const message = (extra: Json) => ({ update_id: ++seq, message: { message_id: seq, from, chat, date: nowSec(), ...extra } });

  const mark = () => outbox.length;
  let seenTools = 0;
  /** Acrescenta ao relatório as ferramentas chamadas desde a última vez. */
  const logTools = async () => {
    const calls = await t.run(async (ctx) =>
      (await ctx.db.query("chatMessages").collect()).flatMap((x) => (x.toolCalls ?? []).map((c) => `${c.name}(${c.status})`)),
    );
    if (calls.length > seenTools) log.push(`  ⚙ ${calls.slice(seenTools).join(", ")}`);
    seenTools = calls.length;
  };
  const w = {
    name,
    t,
    ids,
    tgUser,
    outbox,
    log,
    mark,
    drain,
    since: (m: number) => outbox.slice(m),
    textsSince: (m: number) =>
      outbox
        .slice(m)
        .map((o) => o.text)
        .join("\n"),
    /** Manda texto e espera a resposta (e tudo o que ela disparar agora). Devolve o que o bot mandou. */
    async say(text: string) {
      log.push(`DONO: ${text}`);
      const m = mark();
      await webhook(message({ text }));
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    /** Áudio: a transcrição (simulada) é `transcription`. */
    async voice(transcription: string) {
      log.push(`DONO (áudio): ${transcription}`);
      transcript = transcription;
      const m = mark();
      await webhook(message({ voice: { file_id: `v${seq}`, file_unique_id: `u${seq}`, duration: 4, mime_type: "audio/ogg", file_size: 6 } }));
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    async photo(caption?: string) {
      log.push(`DONO (foto): ${caption ?? ""}`);
      const m = mark();
      await webhook(
        message({ photo: [{ file_id: `p${seq}`, file_unique_id: `pu${seq}`, width: 800, height: 800, file_size: 6 }], ...(caption ? { caption } : {}) }),
      );
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    async video(caption?: string) {
      log.push(`DONO (vídeo): ${caption ?? ""}`);
      const m = mark();
      await webhook(
        message({
          video: { file_id: `m${seq}`, file_unique_id: `mu${seq}`, width: 720, height: 1280, duration: 8, mime_type: "video/mp4", file_size: 6 },
          ...(caption ? { caption } : {}),
        }),
      );
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    /** Último botão cujo texto bate (o mais recente na conversa). */
    button(re: RegExp): Button | undefined {
      for (let i = outbox.length - 1; i >= 0; i--) {
        const b = outbox[i].buttons.find((x) => re.test(x.text));
        if (b) return b;
      }
      return undefined;
    },
    async click(re: RegExp) {
      const b = w.button(re);
      if (!b) {
        log.push(`DONO tentou tocar em ${re} — botão não existe`);
        return undefined;
      }
      log.push(`DONO toca: [${b.text}]`);
      const m = mark();
      await webhook({
        update_id: ++seq,
        callback_query: { id: `cb-${seq}`, from, message: { message_id: 1, chat, date: nowSec() }, data: b.data },
      });
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    /** Mensagens do copiloto (com as ferramentas chamadas), mais recentes por último. */
    async assistantMessages(): Promise<Doc<"chatMessages">[]> {
      return t.run(async (ctx) => (await ctx.db.query("chatMessages").collect()).filter((x) => x.role === "assistant"));
    },
    /** Ferramentas chamadas desde o início do mundo (nome + status). */
    async tools(): Promise<Array<{ name: string; status: string; args: string }>> {
      const msgs = await w.assistantMessages();
      return msgs.flatMap((x) => (x.toolCalls ?? []).map((c) => ({ name: c.name, status: c.status, args: c.args ?? "" })));
    },
    async toolNames() {
      return (await w.tools()).map((c) => c.name);
    },
    post: (id: Id<"posts">) => t.run((ctx) => ctx.db.get(id)),
    posts: () =>
      t.run((ctx) =>
        ctx.db
          .query("posts")
          .withIndex("by_business", (q) => q.eq("businessId", ids.business))
          .collect(),
      ),
    jobs: () => t.run((ctx) => ctx.db.query("copilotJobs").collect()),
    prefs: () => t.run((ctx) => ctx.db.query("ownerPrefs").collect()),
    /** Simula o MP4 do servidor pronto (o mesmo caminho do pollReel → finishReel). */
    async renderReelDone(postId: Id<"posts">) {
      log.push("(simulado: render do Reel terminou)");
      const storageId = await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array([0, 0, 0, 0x18])], { type: "video/mp4" })));
      const m = mark();
      await t.mutation(internal.render.finishReel, { postId, storageId });
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    /** Simula a publicação agendada chegando na hora (o agendamento real está horas à frente). */
    async publishDue(postId: Id<"posts">) {
      log.push("(simulado: chegou a hora da publicação)");
      await t.run((ctx) => ctx.db.patch(postId, { scheduledFor: Date.now() - 1000 }));
      const m = mark();
      await t.action(internal.posts.publish, { postId });
      await drain();
      await logTools();
      return outbox.slice(m);
    },
    transcript: () => `### ${name}\n${log.join("\n")}`,
  };

  // Vínculo do Telegram (convidado da demo gera o código no app).
  const { link } = await t.withIdentity({ subject: `${ids.guest}|sessao-guest` }).mutation(api.telegram.createLinkCode, { businessId: ids.business });
  await webhook(message({ text: `/start ${new URL(link).searchParams.get("start")}` }));
  await drain();
  log.length = 0;
  outbox.length = 0;
  return w;
}
