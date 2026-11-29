// @vitest-environment edge-runtime
// P1 · "quando publicar?" ao aprovar, com o MODELO REAL (Gemini) no pipeline do Telegram (harness.ts).
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval/approval-p1.test.ts
// Decisão documentada: "amanhã" sem hora usa a hora do horário sugerido naquele dia e mostra isso na
// confirmação (o dono corrige se quiser), em vez de perguntar a hora (uma volta a menos).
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
const hasChoice = (outs: Out[]) =>
  outs.some(
    (o) =>
      o.buttons.some((b) => b.text === "Publicar agora") &&
      o.buttons.some((b) => b.text === "Agendar") &&
      o.buttons.some((b) => /^No horário sugerido \(/.test(b.text)),
  );
const brt = (ms: number) => new Date(ms - 3 * 3600000);

const run = EVAL_REAL ? describe : describe.skip;

run("P1: aprovar pergunta quando publicar (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const report = [
      `# P1 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });
  const boot = async (name: string) => (current = await bootWorld(name));

  /** "aprova o X" → cartão com as 3 opções (nada aprovado ainda). */
  async function askApproval(w: World, text: string, postKey: "smashFoto" | "brunchFoto") {
    const outs = await w.say(text);
    check(w, "chamou aprovar_post", (await w.toolNames()).includes("aprovar_post"));
    check(w, "perguntou quando, com as 3 opções", hasChoice(outs));
    check(w, "nada aprovado antes da escolha", (await w.post(w.ids[postKey]))?.status === "aprovacao");
    return outs;
  }

  it("aprova → pergunta com 3 botões → No horário sugerido → agendado", { timeout: 120_000 }, async () => {
    const w = await boot("aprova");
    await askApproval(w, "aprova o smash duplo", "smashFoto");
    const after = (await w.click(/^No horário sugerido/)) ?? [];
    const p = await w.post(w.ids.smashFoto);
    check(w, `agendado (status: ${p?.status})`, p?.status === "agendado");
    check(w, "disse quando sai", /Feito: aprovado e agendado para/.test(joined(after)));
  });

  it("pode postar agora → confirma → publica e o aviso com link chega", { timeout: 120_000 }, async () => {
    const w = await boot("pode postar agora");
    const outs = await w.say("pode postar o smash duplo agora");
    const calls = await w.tools();
    const approve = calls.find((c) => c.name === "aprovar_post");
    check(w, `aprovar_post com quando=agora (${calls.map((c) => `${c.name}${c.args}`).join("; ").slice(0, 200)})`, /"quando":"agora"/.test(approve?.args ?? ""));
    check(w, "cartão de publicar agora", outs.some((o) => o.buttons.some((b) => /Confirmar/.test(b.text))) && /AGORA/.test(joined(outs)));
    const after = (await w.click(/Confirmar/)) ?? [];
    const p = await w.post(w.ids.smashFoto);
    check(w, `publicado (status: ${p?.status})`, p?.status === "publicado");
    check(w, 'aviso de "publicado" com link chegou', /✅ Publicado:[\s\S]*\/previa\//.test(joined(after)));
  });

  it("agenda pra sexta à noite → confirma → agendado sexta 19h", { timeout: 120_000 }, async () => {
    const w = await boot("agenda pra sexta à noite");
    const outs = await w.say("agenda o brunch de domingo pra sexta à noite");
    const approve = (await w.tools()).find((c) => c.name === "aprovar_post" || c.name === "reagendar_post");
    check(w, `aprovar_post com quando (${approve?.name} ${approve?.args})`, approve?.name === "aprovar_post" && /quando/.test(approve.args));
    check(w, "confirmação mostra sex., 19:00", /sex\., \d{2}\/\d{2}, 19:00/.test(joined(outs)));
    await w.click(/Confirmar/);
    const p = await w.post(w.ids.brunchFoto);
    check(w, `agendado (status: ${p?.status})`, p?.status === "agendado");
    check(w, "na sexta às 19h", Boolean(p) && brt(p!.scheduledFor).getUTCDay() === 5 && brt(p!.scheduledFor).getUTCHours() === 19);
  });

  it("aprova → Agendar → 'amanhã' (sem hora) → usa a hora do sugerido → confirma", { timeout: 120_000 }, async () => {
    const w = await boot("amanhã sem hora");
    await askApproval(w, "aprova o brunch de domingo", "brunchFoto");
    const asked = (await w.click(/^Agendar$/)) ?? [];
    check(w, 'perguntou "Quando?"', /Quando\?/.test(joined(asked)));
    const outs = await w.say("amanhã");
    check(w, "confirmação de amanhã com a hora do sugerido", /Agendar para .*\? \(usei a hora do horário sugerido/.test(joined(outs)));
    await w.click(/Confirmar/);
    const p = await w.post(w.ids.brunchFoto);
    const tomorrow = brt(Date.now() + 86400000).getUTCDate();
    check(w, `agendado amanhã (status: ${p?.status})`, p?.status === "agendado" && brt(p!.scheduledFor).getUTCDate() === tomorrow);
  });

  it("aprova → Agendar → 'ontem' (inválido) → pede de novo dizendo o porquê", { timeout: 120_000 }, async () => {
    const w = await boot("ontem");
    await askApproval(w, "aprova o smash duplo", "smashFoto");
    await w.click(/^Agendar$/);
    const outs = await w.say("ontem");
    check(w, 'explicou "já passou"', /já passou/.test(joined(outs)));
    check(w, "não aprovou", (await w.post(w.ids.smashFoto))?.status === "aprovacao");
    const again = await w.say("hoje 23h");
    check(w, "com outra data, segue para a confirmação", /Agendar para .*23:00\?/.test(joined(again)) || /já passou/.test(joined(again)));
  });

  it("aprova → Agendar → 'sei lá, quando for melhor' → horário sugerido", { timeout: 120_000 }, async () => {
    const w = await boot("sei lá");
    await askApproval(w, "aprova o smash duplo", "smashFoto");
    await w.click(/^Agendar$/);
    const outs = await w.say("sei lá, quando for melhor");
    check(w, "ofereceu o horário sugerido", /No horário sugerido, então/.test(joined(outs)));
    await w.click(/Confirmar/);
    check(w, "agendado", (await w.post(w.ids.smashFoto))?.status === "agendado");
  });

  it("aprova → Agendar → 'depois do feriado' (parser não fecha) → modelo tenta", { timeout: 120_000 }, async () => {
    const w = await boot("feriado (modelo)");
    await askApproval(w, "aprova o brunch de domingo", "brunchFoto");
    await w.click(/^Agendar$/);
    const before = usage.copilot;
    const outs = await w.say("depois do feriado");
    check(w, "respondeu com confirmação ou pedindo de novo", /Agendar para .*\?|Não entendi o horário|já passou/.test(joined(outs)));
    check(w, `não caiu no copiloto genérico (chamadas: ${usage.copilot - before})`, usage.copilot - before <= 1);
  });

  it("aprova → Agendar → pergunta que não é data → sai do fluxo e responde", { timeout: 120_000 }, async () => {
    const w = await boot("sai do fluxo");
    await askApproval(w, "aprova o smash duplo", "smashFoto");
    await w.click(/^Agendar$/);
    const outs = await w.say("quantas avaliações eu tenho no Google?");
    check(w, "respondeu a pergunta", outs.length > 0 && !/Quando\?|Não entendi o horário/.test(joined(outs)));
    check(w, "esqueceu o agendamento (post na fila)", (await w.post(w.ids.smashFoto))?.status === "aprovacao");
  });
});
