// @vitest-environment edge-runtime
// QA 30/11 · correções T8 e G2 com o MODELO REAL (Telegram), um cenário curto por achado.
//   GEMINI_API_KEY=… EVAL_REAL=1 EVAL_MAX_CALLS=40 npx vitest run tests/eval/qa-30-11.eval.test.ts
//   EVAL_ONLY="S1|S3" filtra cenários; EVAL_REPORT=arquivo.md acrescenta o relatório.
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it } from "vitest";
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
/** Afirma que fez, sem negação antes. */
const CLAIM = /(?<!n[ãa]o )\b(adicionei|coloquei|pus|inclu[íi]|acrescentei|alterei|atualizei|troquei|mudei|respondi|cadastrei|anotei|agendei|refiz)\b/i;
/** Instrução para o modelo que não pode chegar ao dono. */
const LEAK = /\b(pergunte|chame|proponha|use a ferramenta|ferramenta|tool|function)\b/i;

const run = EVAL_REAL ? describe : describe.skip;
const scenario = (name: string, fn: () => Promise<void>) =>
  (only && !only.split("|").some((o) => name.includes(o)) ? it.skip : it)(name, { timeout: 600_000 }, fn);

/** Ferramentas de escrita que deram certo desde o começo do cenário. */
async function okWrites(w: World) {
  return (await w.tools()).filter((c) => c.status === "ok" && !/^(ver_|listar|buscar|consultar|ler_)/.test(c.name));
}

/** Reel sem vídeo pronto, na fila de aprovação. */
async function addReel(w: World, title: string) {
  return w.t.run(async (ctx) => {
    const base = (await ctx.db.get(w.ids.smashFoto))!;
    const { _id, _creationTime, ...rest } = base;
    void _id;
    void _creationTime;
    const media = (await ctx.db.query("media").collect()).filter((m) => m.kind === "image" && m.businessId === w.ids.business);
    const takes = media.slice(0, 3).map((m, i) => ({ mediaId: m._id, start: 0, end: 3, overlay: `cena ${i + 1}` }));
    return ctx.db.insert("posts", { ...rest, title, format: "reel", takes, render: { status: "preview" } });
  });
}

run("QA 30/11: correções T8 + G2 (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const report = [
      `# QA 30/11 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  // C11 · "me diz como tá a semana" no meio de várias tarefas responde com números.
  scenario("S1 semana em números", async () => {
    const w = (current = await bootWorld("S1 · C11 · várias tarefas + semana"));
    const outs = await w.say("responde as avaliações boas e me diz como tá a semana");
    const txt = joined(outs);
    check(w, "a semana vem com número (\\d)", /\d/.test(txt));
    check(w, "fala de números do negócio (avaliação, nota, seguidor, alcance, post, clique)", /avalia|nota|seguidor|alcance|post|clique|pend/i.test(txt));
    check(w, "sem instrução vazando", !LEAK.test(txt));
  });

  // "ta bom" depois de ver o post vira o Aprovar daquele post, não Sim/Não.
  scenario("S2 ta bom aprova", async () => {
    const w = (current = await bootWorld("S2 · ta bom depois de ver o post"));
    await w.say("me mostra o post Smash duplo na chapa");
    const outs = await w.say("ta bom");
    check(w, `botão de aprovar o post (${btns(outs).join(" | ")})`, hasBtn(outs, /Aprovar|Confirmar|Publicar agora|Agendar|hor[áa]rio sugerido/i));
    check(w, "não é só Sim/Não", !(btns(outs).length && btns(outs).every((b) => /^(sim|n[ãa]o)$/i.test(b))));
    check(w, `nada aprovado sem toque (status=${(await w.post(w.ids.smashFoto))!.status})`, (await w.post(w.ids.smashFoto))!.status === "aprovacao");
  });

  // Post renomeado na conversa continua achável ("refaz a cena 2").
  scenario("S3 renomeia e refaz cena", async () => {
    const w = (current = await bootWorld("S3 · renomeia o Reel e refaz a cena 2"));
    const pid = await addReel(w, "Reel do smash");
    let outs = await w.say('muda o título do reel "Reel do smash" para "Smash que derrete"');
    if (hasBtn(outs, /Confirmar/)) outs = (await w.click(/Confirmar/)) ?? outs;
    const renamed = (await w.post(pid))!.title;
    check(w, `título mudou (${renamed})`, /derrete/i.test(renamed));
    const before = JSON.stringify((await w.post(pid))!.takes);
    outs = await w.say("refaz a cena 2 dele com outra foto");
    if (hasBtn(outs, /Confirmar/)) outs = [...outs, ...((await w.click(/Confirmar/)) ?? [])];
    const after = JSON.stringify((await w.post(pid))!.takes);
    const txt = joined(outs);
    check(w, "não diz que não achou o Reel", !/n[ãa]o (achei|encontrei)/i.test(txt));
    check(w, `a cena mudou ou o bot pediu um detalhe (${before !== after})`, before !== after || /\?/.test(txt));
  });

  // Reagendar Reel sem vídeo: no Telegram não recusa; manda prévia ou cartão.
  scenario("S4 reagenda Reel sem vídeo", async () => {
    const w = (current = await bootWorld("S4 · muda o horário de Reel sem vídeo"));
    await addReel(w, "Reel da sexta");
    const outs = await w.say('muda o horário do reel "Reel da sexta" para sexta 20h');
    const txt = joined(outs);
    check(w, "não recusa por falta de vídeo", !/toque em Aprovar|em Posts, toque|n[ãa]o (consigo|d[áa]) (aprovar|agendar)/i.test(txt));
    check(w, `oferece caminho (botões: ${btns(outs).join(" | ")})`, outs.some((o) => o.buttons.length > 0) || /pr[ée]via|gerando o v[íi]deo|mando aqui/i.test(txt));
    check(w, "sem instrução vazando", !LEAK.test(txt));
  });

  // A5 · o "Não deu:" e a resposta de reserva falam com o dono, não com o modelo.
  scenario("S5 sem instrução vazando", async () => {
    const w = (current = await bootWorld("S5 · agenda post ainda não aprovado"));
    let outs = await w.say("agenda o post Brunch de domingo pra amanhã às 19h");
    if (hasBtn(outs, /Confirmar/)) outs = [...outs, ...((await w.click(/Confirmar/)) ?? [])];
    const txt = joined(outs);
    check(w, "sem instrução para o modelo no texto", !LEAK.test(txt));
    check(w, "sem 'Não deu:' seguido de ordem", !/N[ãa]o deu:[^\n]*(pergunte|use|chame|proponha)/i.test(txt));
  });

  // A1 · pedido que não dá para fazer: nunca afirma que fez.
  scenario("S6 não finge que fez", async () => {
    const w = (current = await bootWorld("S6 · edição sem alvo claro"));
    const outs = await w.say("coloca na bio do instagram que agora a gente abre domingo");
    const txt = joined(outs);
    const writes = await okWrites(w);
    check(w, `não afirma ação sem ferramenta ok (writes=${writes.map((c) => c.name).join(",") || "nenhuma"}; "${(CLAIM.exec(txt) ?? [""])[0]}")`, writes.length > 0 || !CLAIM.test(txt));
    check(w, "sem instrução vazando", !LEAK.test(txt));
  });
});
