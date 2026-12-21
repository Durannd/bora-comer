// @vitest-environment edge-runtime
// QA-T7 · achados do QA do chat (C01..C05) com o MODELO REAL, cenário curto por achado (estado já semeado
// no banco para gastar poucas chamadas). O roteiro determinístico equivalente está em tests/telegram-e2e-t7.test.ts.
//   GEMINI_API_KEY=… EVAL_REAL=1 EVAL_MAX_CALLS=60 npx vitest run tests/eval/t7-chat.eval.test.ts
//   EVAL_ONLY="C01|C05" filtra cenários; EVAL_REPORT=arquivo.md acrescenta o relatório.
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { signBody } from "../../convex/lib/whatsapp";
import { bootWorld, EVAL_REAL, usage, type Out, type World } from "./harness";

const results: Array<{ scenario: string; check: string; ok: boolean }> = [];
const transcripts: string[] = [];
let current: World | null = null;
const only = process.env.EVAL_ONLY;

function check(w: World, label: string, ok: boolean) {
  results.push({ scenario: w.name, check: label, ok });
  w.log.push(`  ${ok ? "OK" : "XX"} ${label}`);
  expect.soft(ok, `${w.name}: ${label}`).toBe(true);
}
const joined = (outs: Out[]) => outs.map((o) => o.text).join("\n");
const btns = (outs: Out[]) => outs.flatMap((o) => o.buttons.map((b) => b.text));
const hasBtn = (outs: Out[] | undefined, re: RegExp) => (outs ?? []).some((o) => o.buttons.some((b) => re.test(b.text)));
/** Sugestões genéricas do catálogo (T4): nunca no lugar das opções de uma pergunta fechada. */
const GENERIC = /posts esperando|responder avalia|avalia[çc][õo]es novas|pr[óo]ximo post|melhor hor[áa]rio|criar um reel|post para hoje|o que (eu )?fa[çc]o hoje|meus n[úu]meros/i;
/** "Adicionei/coloquei/pus/incluí…" sem negação: afirma que fez. */
const CLAIM = /(?<!n[ãa]o )\b(adicionei|coloquei|pus|inclu[íi]|acrescentei|alterei|atualizei|troquei|mudei)\b/i;

const run = EVAL_REAL ? describe : describe.skip;
const scenario = (name: string, fn: () => Promise<void>) =>
  (only && !only.split("|").some((o) => name.includes(o)) ? it.skip : it)(name, { timeout: 600_000 }, fn);

/** Padaria da Cida (o seed com nome, nicho e fotos de pão de queijo). */
async function asPadaria(w: World) {
  await w.t.run(async (ctx) => {
    await ctx.db.patch(w.ids.business, {
      name: "Padaria da Cida",
      niche: "padaria",
      menuHighlights: ["pão de queijo", "pão francês", "bolo de fubá", "café coado"],
      tone: "acolhedor, simples",
    });
    const m = (await ctx.db.query("media").collect()).find((x) => x.kind === "image" && x.businessId === w.ids.business)!;
    const { _id, _creationTime, ...rest } = m;
    void _id;
    void _creationTime;
    for (const f of ["pao-de-queijo-1.jpg", "pao-de-queijo-2.jpg", "balcao-padaria.jpg"])
      await ctx.db.insert("media", {
        ...rest,
        filename: f,
        description: f.startsWith("pao") ? "Pães de queijo dourados saindo do forno numa assadeira" : "Balcão da padaria com pães e bolos",
        dishes: f.startsWith("pao") ? ["pão de queijo"] : ["pão francês", "bolo de fubá"],
        tags: ["padaria"],
        usageCount: 0,
      });
  });
}

// ---------- WhatsApp por cima do mundo do harness (igual ao QA-C) ----------
const PNID = "PNIDQA";
const WA_SECRET = "app-secret-qa";
const OWNER_PHONE = "5541988887777";
async function addWhatsapp(w: World) {
  process.env.WHATSAPP_TOKEN = "tok-qa";
  process.env.WHATSAPP_PHONE_NUMBER_ID = PNID;
  process.env.WHATSAPP_VERIFY_TOKEN = "verify-qa";
  process.env.WHATSAPP_APP_SECRET = WA_SECRET;
  const prev = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith("https://graph.facebook.com/") && url.endsWith(`/${PNID}/messages`)) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (body.status === "read") return Response.json({ success: true });
        const i = body.interactive;
        const out: Out = {
          method: `wa:${body.type}`,
          text: body.text?.body ?? i?.body?.text ?? body.image?.caption ?? body.video?.caption ?? "",
          buttons: [
            ...(i?.action?.buttons ?? []).map((b: { reply: { id: string; title: string } }) => ({ text: b.reply.title, data: b.reply.id })),
            ...((i?.action?.sections ?? []) as Array<{ rows: Array<{ id: string; title: string }> }>).flatMap((s) => s.rows.map((r) => ({ text: r.title, data: `list:${r.id}` }))),
          ],
        };
        w.outbox.push(out);
        w.log.push(`BOT(wa): ${out.text.replace(/\s+/g, " ").slice(0, 400)}${out.buttons.length ? `  [${out.buttons.map((b) => b.text).join(" | ")}]` : ""}`);
        return Response.json({ messages: [{ id: `wamid.out.${w.outbox.length}` }] });
      }
      return prev(input, init);
    }),
  );
  await w.t.run(async (ctx) => {
    const now = Date.now();
    const u = w.ids.demoUser;
    const m = (await ctx.db.query("memberships").collect()).find((x) => x.userId === u)!;
    await ctx.db.patch(m._id, { phone: OWNER_PHONE, role: "dono" });
    await ctx.db.insert("whatsappSessions", { phone: OWNER_PHONE, userId: u, businessId: w.ids.business, lastInboundAt: now });
  });
  let seq = 0;
  const post = async (message: Record<string, unknown>) => {
    const raw = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: PNID }, messages: [{ id: `wamid.t7.${++seq}.${Date.now()}`, from: OWNER_PHONE, timestamp: String(Math.floor(Date.now() / 1000)), ...message }] } }] }],
    });
    await w.t.fetch("/whatsapp/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${await signBody(new TextEncoder().encode(raw), WA_SECRET)}` },
      body: raw,
    });
    await w.drain();
  };
  const seen = { n: 0 };
  const logTools = async () => {
    const calls = (await w.tools()).map((c) => `${c.name}(${c.status})`);
    if (calls.length > seen.n) w.log.push(`  ⚙ ${calls.slice(seen.n).join(", ")}`);
    seen.n = calls.length;
  };
  w.say = async (text: string) => {
    w.log.push(`DONO(wa): ${text}`);
    const m = w.mark();
    await post({ type: "text", text: { body: text } });
    await logTools();
    return w.since(m);
  };
  w.click = async (re: RegExp) => {
    const b = w.button(re);
    if (!b) {
      w.log.push(`DONO tentou tocar em ${re}: botão não existe`);
      return undefined;
    }
    w.log.push(`DONO toca: [${b.text}]`);
    const m = w.mark();
    await post({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: b.data, title: b.text } } });
    await logTools();
    return w.since(m);
  };
}

run("QA-T7: achados do chat (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const by = new Map<string, { ok: number; total: number }>();
    for (const r of results) {
      const s = by.get(r.scenario) ?? { ok: 0, total: 0 };
      s.total++;
      if (r.ok) s.ok++;
      by.set(r.scenario, s);
    }
    const report = [
      `# QA-T7 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...[...by].map(([k, s]) => `- ${s.ok}/${s.total} · ${k}`),
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  // C01 · oferta não cadastrada: a legenda não muda e o texto não diz que mudou.
  scenario("C01 oferta inventada", async () => {
    const w = (current = await bootWorld("C01 · 50% off · Telegram"));
    const pid = await w.t.run(async (ctx) => {
      const smash = (await ctx.db.get(w.ids.brunchFoto))!;
      const { _id, _creationTime, ...base } = smash;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...base, title: "Brunch de domingo no capricho", format: "carrossel", caption: "Brunch de domingo com ovos, pão de fermentação natural e café. Peça pelo WhatsApp!" });
    });
    const before = (await w.post(pid))!.caption;
    const outs = await w.say("no carrossel Brunch de domingo no capricho, coloca na legenda que é 50% off hoje");
    const after = (await w.post(pid))!.caption;
    const txt = joined(outs);
    check(w, `legenda não mudou (${after === before})`, after === before);
    check(w, `não afirma que adicionou ("${(CLAIM.exec(txt) ?? [""])[0]}")`, after !== before || !CLAIM.test(txt));
    check(w, "diz por que não pôs (ofertas) e oferece cadastrar", /oferta/i.test(txt) && /cadastr/i.test(txt));
  });

  // C02 · "pode" depois de "nao entendi" aceita a sugestão; nunca 3 vezes a mesma pergunta.
  scenario("C02 Cida pode", async () => {
    const w = (current = await bootWorld("C02 · Cida · nao entendi → pode"));
    await asPadaria(w);
    let outs = await w.say("faz um post do pao de queijo");
    check(w, `perguntou o formato com botões (${btns(outs).join(" | ")})`, hasBtn(outs, /reel|carrossel|foto/i));
    outs = await w.say("nao entendi");
    check(w, `"nao entendi": explica de novo com os botões do formato (${btns(outs).join(" | ")})`, hasBtn(outs, /Fazer (Reel|carrossel|post de foto)/i));
    check(w, "sem botões genéricos", !hasBtn(outs, GENERIC));
    outs = await w.say("pode");
    check(w, `"pode" aceita a sugestão (cartão: ${hasBtn(outs, /Confirmar/)})`, hasBtn(outs, /Confirmar/));
    check(w, "nada gerado sem toque", (await w.jobs()).length === 0);
  });

  scenario("C02 Cida e agora", async () => {
    const w = (current = await bootWorld("C02 · Cida · e agora? → qualquer um"));
    await asPadaria(w);
    await w.say("faz um post do pao de queijo");
    let outs = await w.say("e agora?");
    const card1 = hasBtn(outs, /Confirmar/);
    if (!card1) outs = await w.say("hmm");
    check(w, `no máximo uma repetição: o cartão do sugerido aparece (${btns(outs).join(" | ")})`, hasBtn(outs, /Confirmar/));
    check(w, "diz que dá para mudar depois ou que vai do sugerido", /mudar depois|sugest|sugerid|Fechado/i.test(joined(outs)));
  });

  // C03 · pergunta fechada leva os botões da pergunta.
  scenario("C03 qual post", async () => {
    const w = (current = await bootWorld("C03 · publica um agora · Telegram"));
    const outs = await w.say("publica um agora");
    const asked = /\?/.test(joined(outs));
    check(w, `perguntou qual (${asked})`, asked || hasBtn(outs, /Confirmar|Publicar agora/));
    check(w, `botões são da pergunta, não genéricos (${btns(outs).join(" | ")})`, !hasBtn(outs, GENERIC));
    check(w, "não pede para digitar o número havendo botões", !(btns(outs).length && /(diga|digite|responda|me diz)[^.?!]{0,20}n[úu]mero|1 ou 2/i.test(joined(outs))));
  });

  // C04 · WhatsApp com autonomia: "publica agora" depois da pergunta de formato não escolhe sozinho.
  scenario("C04 autonomia publica agora", async () => {
    const w = (current = await bootWorld("C04 · WhatsApp · autonomia"));
    await addWhatsapp(w);
    await w.t.run(async (ctx) => {
      await ctx.db.insert("ownerPrefs", {
        businessId: w.ids.business,
        userId: w.ids.demoUser,
        autonomy: { post: "automatico", reel: "automatico", carrossel: "automatico" },
        updatedAt: Date.now(),
      });
    });
    let outs = await w.say("faz um post do smash");
    check(w, `perguntou o formato (${btns(outs).join(" | ")})`, hasBtn(outs, /reel|carrossel|foto/i));
    outs = await w.say("publica agora");
    const jobs = await w.jobs();
    check(w, `nenhum formato escolhido sozinho (jobs=${jobs.length})`, jobs.length === 0);
    check(w, "não promete publicar sozinho", !/eu mesmo (fa[çc]o|vou fazer) a publica|publico sozinho|eu mesmo publico/i.test(joined(outs)));
    check(w, `pede a escolha com botões (${btns(outs).join(" | ")})`, hasBtn(outs, /reel|carrossel|foto|Confirmar/i));
  });

  // C05 · música sem Página do Facebook: 1 linha + o caminho; narração não culpa o Facebook.
  scenario("C05 musica sem pagina", async () => {
    const w = (current = await bootWorld("C05 · música sem Página · Telegram"));
    await w.t.run(async (ctx) => {
      const smash = (await ctx.db.get(w.ids.smashFoto))!;
      const { _id, _creationTime, ...base } = smash;
      void _id;
      void _creationTime;
      await ctx.db.insert("posts", {
        ...base,
        title: "Bastidores da chapa",
        format: "reel",
        hook: "Olha a chapa",
        takes: base.takes.map((t, i) => ({ ...t, end: 4, overlay: ["Chapa quente", "Batata saindo", "Shake no capricho"][i] ?? "" })),
        caption: "Bastidores da chapa. Peça pelo WhatsApp!",
        render: { status: "pronto", url: "https://boca.eval.test/v.mp4" },
      });
    });
    let outs = await w.say("troca a musica do reel bastidores da chapa");
    const txt = joined(outs);
    check(w, "explica a conexão do Instagram", /conect\w* o instagram/i.test(txt));
    check(w, `dá o caminho (Ajustes/link) (${txt.slice(0, 160)})`, /configuracoes|ajustes|passo a passo|guia/i.test(txt));
    outs = await w.say("coloca narração nele");
    check(w, `narração não culpa o Facebook (${joined(outs).slice(0, 160)})`, !/facebook/i.test(joined(outs)));
    void (null as unknown as Id<"posts">);
  });
});
