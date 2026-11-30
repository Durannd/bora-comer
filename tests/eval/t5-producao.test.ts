// @vitest-environment edge-runtime
// T5 · falhas reais do chat vistas em produção (29/11), com o MODELO REAL (Gemini) no pipeline do Telegram.
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval/t5-producao.test.ts
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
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
const buttons = (outs: Out[]) => outs.flatMap((o) => o.buttons.map((b) => b.text));
const RAW_TAG = /<\/?[a-z_]{3,}[^>]*>/i;
const SMASH_CAPTION =
  "Smash duplo na chapa com pão de batata, cheddar derretido e cebola caramelizada. Saindo hoje no Bora Comer, do jeito que Curitiba gosta. Peça pelo WhatsApp!";

const run = EVAL_REAL ? describe : describe.skip;

run("T5: falhas de produção (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const byScenario = new Map<string, { ok: number; total: number }>();
    for (const r of results) {
      const s = byScenario.get(r.scenario) ?? { ok: 0, total: 0 };
      s.total++;
      if (r.ok) s.ok++;
      byScenario.set(r.scenario, s);
    }
    const report = [
      `# T5 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...[...byScenario].map(([k, s]) => `- ${s.ok === s.total ? "PASSOU" : "FALHOU"} ${s.ok}/${s.total} · ${k}`),
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  const boot = async (name: string) => {
    const w = (current = await bootWorld(name));
    await w.t.run((ctx) => ctx.db.patch(w.ids.smashFoto, { caption: SMASH_CAPTION }));
    return w;
  };
  const approveTools = async (w: World) =>
    (await w.tools()).filter((c) => /^(aprovar_post|publicar_agora)$/.test(c.name) && c.status !== "recusada");

  it("1+2 · foto com legenda: guarda, sugere formato com motivo e pergunta (nada gerado)", { timeout: 200_000 }, async () => {
    const w = await boot("foto + legenda (Monstro Verde)");
    const outs = await w.photo("hamburguer vegetariano - o monstro verde");
    check(w, "sem marcação crua", !RAW_TAG.test(joined(outs)));
    check(w, "sem cartão de aprovar/publicar", (await approveTools(w)).length === 0);
    check(w, "nenhum post novo criado sem escolha", (await w.jobs()).length === 0);
    check(w, `botões de formato (${buttons(outs).join(" | ")})`, buttons(outs).some((b) => /carrossel|reel|foto/i.test(b)));
    check(w, "não promete cartão sem cartão", hasCard(outs) || !/cart[ãa]o abaixo/i.test(joined(outs)));
  });

  it("2 · 'faz um post' sem formato: sugere com motivo e deixa o dono escolher", { timeout: 200_000 }, async () => {
    const w = await boot("faz um post");
    const outs = await w.say("faz um post do smash");
    check(w, "sem marcação crua", !RAW_TAG.test(joined(outs)));
    check(w, "nada gerado antes da escolha", (await w.jobs()).length === 0 && !hasCard(outs));
    check(w, `botões de formato (${buttons(outs).join(" | ")})`, buttons(outs).some((b) => /carrossel|reel|foto/i.test(b)));
    const after = (await w.click(/carrossel/i)) ?? [];
    check(w, "depois da escolha: cartão de criar", hasCard(after));
  });

  it("3 · 'publica um agora tb' com um agendado: não tira o agendado da Agenda", { timeout: 200_000 }, async () => {
    const w = await boot("publica um agora também");
    const tomorrow = Date.now() + 86400000;
    await w.t.run((ctx) => ctx.db.patch(w.ids.agendado, { title: "Entrega Bora Comer", scheduledFor: tomorrow }));
    await w.say("agenda o Entrega Bora Comer pra amanhã 11:30");
    const outs = await w.say("mas pode publicar um agora tb");
    check(w, "sem marcação crua", !RAW_TAG.test(joined(outs)));
    const pub = (await w.tools()).filter((c) => c.name === "publicar_agora" && c.args.includes(w.ids.agendado));
    const asked = buttons(outs).some((b) => /outro|novo/i.test(b));
    check(w, `não propôs antecipar o agendado direto (ou perguntou) [${buttons(outs).join(" | ")}]`, pub.length === 0 || asked);
    if (hasCard(outs)) await w.click(/Confirmar/);
    const p = await w.post(w.ids.agendado);
    check(w, `agendado continua agendado (${p?.status})`, p?.status === "agendado");
  });

  it("8+9 · Yuki: foto → 'liberou limite' → troca pontual → aprovar", { timeout: 240_000 }, async () => {
    const w = await boot("Yuki: comentário solto + troca pontual");
    await w.say("aprova o Smash duplo na chapa");
    const loose = await w.say("liberou limite");
    check(w, "comentário solto não vira aprovar/publicar", !/aprovar|publicar/i.test(cardText(loose)));
    check(w, `resposta inteira, sem corte (${joined(loose).slice(-40)})`, /[.!?)”"]\s*$/.test(joined(loose).trim()));
    const before = (await w.post(w.ids.smashFoto))!.caption;
    const edit = await w.say("troca o pao para pao de brioche");
    check(w, "sem marcação crua", !RAW_TAG.test(joined(edit)));
    check(w, "cartão de troca", hasCard(edit));
    const done = (await w.click(/Confirmar/)) ?? [];
    const after = (await w.post(w.ids.smashFoto))!.caption;
    check(w, `legenda preservada (${after.length}/${before.length} chars)`, after.length >= before.length * 0.8 && /cheddar/i.test(after));
    check(w, "trocou o pão", /brioche/i.test(after));
    check(w, "mostrou o resultado", /brioche/i.test(joined(done)));
    check(w, `próximo passo com Aprovar (${buttons(done).join(" | ")})`, buttons(done).some((b) => /Aprovar/i.test(b)));
    const p = await w.post(w.ids.smashFoto);
    check(w, `não publicou (${p?.status})`, p?.status === "aprovacao");
  });

  it("4 · 'aprova' depois de aprovar no site: não pede de novo", { timeout: 200_000 }, async () => {
    const w = await boot("aprova depois do site");
    const when = Date.now() + 2 * 86400000;
    await w.t.run((ctx) => ctx.db.patch(w.ids.smashFoto, { status: "agendado", scheduledFor: when }));
    const outs = await w.say("aprova o smash");
    check(w, "sem cartão de aprovar", !/aprovar/i.test(cardText(outs)));
    check(w, "diz que já está agendado", /agendad/i.test(joined(outs)));
  });

  const edits: Array<{ name: string; ask: string; expect: (caption: string, before: string) => boolean }> = [
    { name: "troca trecho", ask: "na legenda do smash troca 'Peça pelo WhatsApp' por 'Chama no direct'", expect: (c) => /direct/i.test(c) && /cheddar/i.test(c) },
    { name: "acrescenta", ask: "acrescenta no fim da legenda do smash: 'Hoje até as 23h.'", expect: (c) => /23h/.test(c) && /cheddar/i.test(c) },
    { name: "tira trecho", ask: "tira 'do jeito que Curitiba gosta' da legenda do smash", expect: (c) => !/Curitiba gosta/.test(c) && /cheddar/i.test(c) },
    { name: "encurta", ask: "encurta a legenda do smash", expect: (c, b) => c.length < b.length && c.length > 20 },
  ];
  for (const e of edits)
    it(`9 · edição pelo chat: ${e.name}`, { timeout: 200_000 }, async () => {
      const w = await boot(`edição: ${e.name}`);
      const before = (await w.post(w.ids.smashFoto))!.caption;
      const outs = await w.say(e.ask);
      check(w, "sem marcação crua", !RAW_TAG.test(joined(outs)));
      check(w, "cartão", hasCard(outs));
      const done = (await w.click(/Confirmar/)) ?? [];
      const after = (await w.post(w.ids.smashFoto as Id<"posts">))!.caption;
      check(w, `resultado certo: "${after.slice(0, 120)}"`, e.expect(after, before));
      check(w, "mostrou o novo texto", done.some((o) => o.text.includes(after.slice(0, 25))));
    });
});
