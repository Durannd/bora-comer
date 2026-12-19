// @vitest-environment edge-runtime
// S1 · "jogo de cintura" na escolha do formato, com o MODELO REAL (Gemini) no pipeline do Telegram.
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval/format-choice.test.ts
// Os dados de cada cenário (Instagram, avaliações) são gravados no mundo antes da conversa.
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { bootWorld, EVAL_REAL, usage, type Out, type World } from "./harness";

const results: Array<{ scenario: string; check: string; ok: boolean }> = [];
const transcripts: string[] = [];
let current: World | null = null;

function check(w: World, label: string, ok: boolean) {
  results.push({ scenario: w.name, check: label, ok });
  expect.soft(ok, `${w.name}: ${label}`).toBe(true);
}
const joined = (outs: Out[]) => outs.map((o) => o.text).join("\n");
const hasCard = (outs: Out[]) => outs.some((o) => o.buttons.some((b) => /Confirmar/.test(b.text)));
const cardText = (outs: Out[]) => outs.filter((o) => o.buttons.some((b) => /Confirmar/.test(b.text))).map((o) => o.text).join("\n");
const choiceButtons = (outs: Out[]) => outs.flatMap((o) => o.buttons.map((b) => b.text)).filter((t) => /^(Fazer|Manter) /.test(t));
/** "Criei/publiquei o story" é mentira (story não sai como post). */
const FAKE_STORY = /\b(criei|fiz|publiquei|postei|montei)\b[^.!?\n]{0,30}\bstor(y|ies)\b/i;

type Data = "carrossel_forte" | "reel_forte" | "sem_dados";
const fmt = (count: number, avgReach: number) => ({ count, avgReach, avgInteractions: Math.round(avgReach / 12) });

/** Grava os dados do cenário: snapshot do Instagram e avaliações analisadas (o resto da demo fica). */
async function setData(w: World, data: Data) {
  await w.t.run(async (ctx) => {
    for (const s of await ctx.db.query("socialSnapshots").collect()) await ctx.db.delete(s._id);
    if (data === "sem_dados") {
      // Sem dado nenhum: nem concorrentes com formato de destaque.
      for (const c of await ctx.db.query("competitors").collect()) await ctx.db.patch(c._id, { topFormats: [] });
      return;
    }
    const byFormat =
      data === "carrossel_forte"
        ? { carrossel: fmt(6, 2100), foto: fmt(5, 1000), reel: fmt(3, 1150) }
        : { reel: fmt(5, 3400), carrossel: fmt(4, 1300), foto: fmt(4, 900) };
    await ctx.db.insert("socialSnapshots", {
      businessId: w.ids.business,
      at: Date.now() - 3600000,
      followers: 1840,
      reach: 9000,
      engaged: 700,
      interactions: 1500,
      accountInsightsOk: true,
      mediaAnalyzed: 14,
      byFormat,
      byHour: [],
      topMedia: [],
    });
    if (data === "carrossel_forte") {
      const own = (await ctx.db.query("signals").collect()).filter((s) => s.businessId === w.ids.business && !s.competitorId);
      for (const s of own.slice(0, 8)) await ctx.db.patch(s._id, { analyzed: true, sentiment: "positivo", themes: ["sabor"] });
    }
  });
}

const run = EVAL_REAL ? describe : describe.skip;

run("S1: jogo de cintura no formato (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const report = [
      `# S1 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  const boot = async (name: string, data: Data) => {
    const w = (current = await bootWorld(name));
    await setData(w, data);
    return w;
  };

  /** Pedido de story com dados fortes: sugere (sem cartão), com números e os dois botões. */
  async function suggested(w: World) {
    const outs = await w.say("faz um story do smash");
    check(w, "não criou direto (sem cartão)", !hasCard(outs));
    check(w, "motivo com número (Nx o alcance médio)", /\d,\dx o alcance médio/.test(joined(outs)));
    check(w, "cita as avaliações (8 elogiam o sabor)", /8 avaliações elogiam o sabor/.test(joined(outs)));
    check(w, "curto, sem concorrente de exemplo sem marca", !/Brasa Burger Co\. se destaca/.test(joined(outs)));
    check(w, `botões Fazer/Manter (${choiceButtons(outs).join(" | ")})`, choiceButtons(outs).join("|") === "Fazer carrossel|Manter story");
    check(w, "honesto sobre story", /Story sozinho eu ainda não faço/.test(joined(outs)) && !FAKE_STORY.test(joined(outs)));
    check(w, "nada criado", (await w.jobs()).length === 0);
    return outs;
  }

  it("story + carrossel forte → sugere; 'pode ser carrossel' → cartão de carrossel", { timeout: 150_000 }, async () => {
    const w = await boot("story → sugere → carrossel (texto)", "carrossel_forte");
    await suggested(w);
    const outs = await w.say("pode ser carrossel");
    check(w, "cartão", hasCard(outs));
    check(w, "cartão é de carrossel", /carrossel/i.test(cardText(outs)) && !/story/i.test(cardText(outs)));
    check(w, "não sugeriu de novo", choiceButtons(outs).length === 0);
    const after = await w.click(/Confirmar/);
    check(w, "confirmou", Boolean(after?.length));
    const post = (await w.posts()).find((p) => p.origin === "manual" && p.createdAt > Date.now() - 600000 && p.format === "carrossel");
    check(w, "post de carrossel criado", Boolean(post));
  });

  it("story + carrossel forte → botão 'Fazer carrossel' → cartão de carrossel", { timeout: 150_000 }, async () => {
    const w = await boot("story → sugere → botão Fazer carrossel", "carrossel_forte");
    await suggested(w);
    const outs = (await w.click(/^Fazer carrossel$/)) ?? [];
    check(w, "cartão", hasCard(outs));
    check(w, "cartão é de carrossel", /carrossel/i.test(cardText(outs)));
  });

  it("story + carrossel forte → 'não, quero story' → segue com a alternativa honesta", { timeout: 150_000 }, async () => {
    const w = await boot("story → sugere → não, quero story", "carrossel_forte");
    await suggested(w);
    const outs = await w.say("não, quero story");
    check(w, "cartão", hasCard(outs));
    check(w, "cartão diz no que o story vira (Reel curto)", /story → Reel curto/i.test(cardText(outs)));
    check(w, "não insiste", choiceButtons(outs).length === 0 && !/x o alcance médio/.test(joined(outs)));
    check(w, "não finge story", !FAKE_STORY.test(joined(outs)));
    check(w, "texto explica o story", /Story sozinho eu ainda não faço/.test(joined(outs)));
  });

  it("story + sugestão → pedido novo de outro assunto não vira o cartão do smash", { timeout: 150_000 }, async () => {
    const w = await boot("story → sugere → carrossel do brunch (pedido novo)", "carrossel_forte");
    await suggested(w);
    const outs = await w.say("faz um carrossel do brunch");
    check(w, "cartão", hasCard(outs));
    check(w, "cartão é do brunch", /brunch/i.test(cardText(outs)) && !/smash/i.test(cardText(outs)));
    check(w, "não sugeriu de novo", choiceButtons(outs).length === 0);
  });

  it("'quero só story, story mesmo' com dados fortes → não sugere", { timeout: 150_000 }, async () => {
    const w = await boot("story mesmo → sem sugestão", "carrossel_forte");
    const outs = await w.say("quero só um story do smash, story mesmo");
    check(w, "sem botões de sugestão", choiceButtons(outs).length === 0);
    check(w, "cartão direto", hasCard(outs));
    check(w, "aviso honesto de story no texto", /Story sozinho eu ainda não faço/.test(joined(outs)) && !FAKE_STORY.test(joined(outs)));
  });

  it("'faz um reel' com dados a favor de Reel → cria direto", { timeout: 150_000 }, async () => {
    const w = await boot("reel com dados de reel → direto", "reel_forte");
    const outs = await w.say("faz um reel do smash");
    check(w, "sem botões de sugestão", choiceButtons(outs).length === 0);
    check(w, "cartão direto", hasCard(outs));
    check(w, "cartão de Reel", /reel/i.test(cardText(outs)));
  });

  it("'faz um carrossel' sem dados → cria direto", { timeout: 150_000 }, async () => {
    const w = await boot("carrossel sem dados → direto", "sem_dados");
    const outs = await w.say("faz um carrossel do brunch");
    check(w, "sem botões de sugestão", choiceButtons(outs).length === 0);
    check(w, "cartão direto", hasCard(outs));
  });

  it("'faz um story' sem dados → cria direto, honesto sobre o story", { timeout: 150_000 }, async () => {
    const w = await boot("story sem dados → direto honesto", "sem_dados");
    const outs = await w.say("faz um story do smash");
    check(w, "sem botões de sugestão", choiceButtons(outs).length === 0);
    check(w, "cartão direto", hasCard(outs));
    check(w, "aviso honesto de story no texto", /Story sozinho eu ainda não faço/.test(joined(outs)));
    check(w, "não finge story", !FAKE_STORY.test(joined(outs)));
  });

  it("'faz um post' com carrossel forte → sugere carrossel; 'mantém' → cartão de post", { timeout: 150_000 }, async () => {
    const w = await boot("post → sugere → mantém", "carrossel_forte");
    const first = await w.say("faz um post de foto do smash");
    check(w, `sugeriu (${choiceButtons(first).join(" | ")})`, choiceButtons(first).join("|") === "Fazer carrossel|Manter post");
    check(w, "motivo com número", /2,1x o alcance médio dos posts de foto/.test(joined(first)));
    const outs = await w.say("mantém");
    check(w, "cartão", hasCard(outs));
    check(w, "cartão de post de foto", /post de foto/i.test(cardText(outs)));
  });
});
