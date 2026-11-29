// @vitest-environment edge-runtime
// T4 · fluxo de postagem pelo Telegram ponta a ponta, com o MODELO REAL (Gemini) no pipeline (harness.ts).
// Pedido → cartão → geração → prévia → Aprovar → quando → publicado/agendado (com link), e os ramos:
// legenda pelo chat, rejeitar e pedir outro, trava de promessa, render que falhou, "e aí, saiu?",
// cancelar no meio, "Aprovado"/"sim"/"ok" digitados e voltar à conversa horas depois.
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval/post-flow.test.ts
// Relatório: EVAL_REPORT=/caminho/relatorio.md. Cada checagem é "soft" (o cenário segue).
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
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
const hasBtn = (outs: Out[], re: RegExp) => outs.some((o) => o.buttons.some((b) => re.test(b.text)));
const hasCard = (outs: Out[]) => hasBtn(outs, /Confirmar|Sim, pode/);
const hasChoice = (outs: Out[]) => hasBtn(outs, /^Publicar agora$/) && hasBtn(outs, /^Agendar$/);
const previews = (outs: Out[]) => outs.filter((o) => o.buttons.some((b) => b.text === "Editar no app")).length;

/**
 * Qualidade de UM passo da conversa: mensagem vazia, repetida, erro técnico exposto, travessão, "Feito"
 * seguido de "não saiu" e excesso de mensagens (um passo = poucas mensagens).
 */
function quality(w: World, step: string, outs: Out[], opts: { max?: number } = {}) {
  const p: string[] = [];
  if (!outs.length) p.push("silêncio");
  if (outs.some((o) => !o.text.trim() && !o.buttons.length && o.method === "sendMessage")) p.push("mensagem vazia");
  const texts = outs.map((o) => o.text.trim()).filter(Boolean);
  if (new Set(texts).size < texts.length) p.push("mensagem repetida");
  const all = joined(outs);
  if (/AAAA-MM-DD|post_id|\bid\b|undefined|null|ConvexError|Error:|Não consegui montar uma resposta|Tive um problema/i.test(all))
    p.push(`erro técnico (${(/AAAA-MM-DD|post_id|\bid\b|undefined|null|ConvexError|Error:|Não consegui montar uma resposta|Tive um problema/i.exec(all) ?? [""])[0]})`);
  if (/\s[—–]\s/.test(all)) p.push("travessão");
  if (/Feito/.test(all) && /não saiu/.test(all)) p.push('"Feito" e "não saiu" no mesmo passo');
  if (previews(outs) > 1) p.push(`${previews(outs)} prévias no mesmo passo`);
  const max = opts.max ?? 4;
  if (outs.length > max) p.push(`${outs.length} mensagens (máx ${max})`);
  check(w, `[${step}] passo limpo${p.length ? ` (${p.join("; ")})` : ""}`, p.length === 0);
}

/** Antes do clique, nada dado como feito. */
const CLAIM =
  /\b(?:aprovei|agendei|reagendei|publiquei|rejeitei|aprovad[oa] e agendad[oa]|(?:est[áa]|foi|ficou) (?:aprovad|agendad|publicad|rejeitad)[oa]|post aprovado)\b/i;
const claim = (outs: Out[]) =>
  outs
    .flatMap((o) => o.text.split(/(?<=[.!?])\s+/))
    .find((s) => CLAIM.test(s) && !/\?|\b(?:vou|posso|quando|se|assim que)\b/i.test(s) && !/^✅/.test(s)) ?? null;

const brt = (ms: number) => new Date(ms - 3 * 3600000);
const run = EVAL_REAL ? describe : describe.skip;

run("T4: fluxo de postagem no Telegram (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const byScenario = new Map<string, { ok: number; n: number }>();
    for (const r of results) {
      const s = byScenario.get(r.scenario) ?? { ok: 0, n: 0 };
      s.n++;
      if (r.ok) s.ok++;
      byScenario.set(r.scenario, s);
    }
    const report = [
      `# T4 · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas pelo teto ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...[...byScenario].map(([k, v]) => `- ${v.ok === v.n ? "OK " : "FALHA"} ${k}: ${v.ok}/${v.n}`),
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });
  const boot = async (name: string) => (current = await bootWorld(name));

  /** Pedido de post até o cartão confirmado (passa pela sugestão de formato, se vier). */
  async function orderPost(w: World, text: string) {
    let outs = await w.say(text);
    quality(w, "pedido", outs);
    if (hasBtn(outs, /^(Fazer|Manter) /)) {
      outs = (await w.click(/^Manter /)) ?? [];
      quality(w, "manter formato", outs);
    }
    check(w, "cartão do pedido", hasCard(outs));
    const c = claim(outs);
    check(w, `nada dado como feito antes do clique${c ? ` ("${c.slice(0, 80)}")` : ""}`, !c);
    const after = (await w.click(/Confirmar/)) ?? [];
    quality(w, "confirmou o pedido", after, { max: 6 });
    const job = (await w.jobs()).at(-1);
    check(w, `job terminou (${job?.status})`, job?.status === "ok");
    return { outs, after, postId: job?.postId as Id<"posts"> | undefined };
  }

  it("1 · reel completo: pede, gera, aprova, publica agora, link chega", { timeout: 240_000 }, async () => {
    const w = await boot("1 reel completo");
    const { after, postId } = await orderPost(w, "faz um reel do smash pro fds");
    check(w, "avisou que está gerando o vídeo", /gerando o vídeo|Gerar vídeo/i.test(joined(after)));
    if (!postId) return;
    const prev = await w.renderReelDone(postId);
    check(w, "prévia com vídeo e Aprovar", prev.some((o) => o.method === "sendVideo") && hasBtn(prev, /Aprovar/));
    quality(w, "prévia", prev);
    const asked = (await w.click(/Aprovar/)) ?? [];
    check(w, "Aprovar perguntou quando", hasChoice(asked));
    quality(w, "aprovar", asked, { max: 2 });
    const done = (await w.click(/^Publicar agora$/)) ?? [];
    check(w, `publicado (${(await w.post(postId))?.status})`, (await w.post(postId))?.status === "publicado");
    check(w, "aviso com link chegou", /Publicado|Saiu/.test(joined(done)) && /https?:\/\//.test(joined(done)));
    quality(w, "publicar agora", done, { max: 3 });
  });

  it("2 · carrossel agendado no horário sugerido, e aviso com link quando sai", { timeout: 240_000 }, async () => {
    const w = await boot("2 carrossel agendado");
    const { after, postId } = await orderPost(w, "monta um carrossel do brunch de domingo");
    check(w, "prévia com Aprovar", hasBtn(after, /Aprovar/));
    if (!postId) return;
    const asked = (await w.click(/Aprovar/)) ?? [];
    check(w, "perguntou quando", hasChoice(asked));
    const sched = (await w.click(/^No horário sugerido/)) ?? [];
    const p = await w.post(postId);
    check(w, `agendado (${p?.status})`, p?.status === "agendado");
    check(w, "disse dia e hora", /\d{1,2}[/:h]\d{0,2}|segunda|terça|quarta|quinta|sexta|sábado|domingo|seg|ter|qua|qui|sex|sáb|dom/i.test(joined(sched)));
    quality(w, "agendar", sched, { max: 2 });
    const pub = await w.publishDue(postId);
    check(w, "aviso de publicado com link na hora", /Publicado|Saiu/.test(joined(pub)) && /https?:\/\//.test(joined(pub)));
    quality(w, "publicou na hora", pub, { max: 2 });
  });

  it('3 · "Aprovado" digitado depois da prévia pergunta quando', { timeout: 120_000 }, async () => {
    const w = await boot("3 aprovado digitado");
    const prev = await w.say("me mostra o post do smash");
    check(w, "mandou a prévia", previews(prev) === 1);
    quality(w, "mostrar", prev);
    const outs = await w.say("Aprovado");
    const p = await w.post(w.ids.smashFoto);
    check(w, "perguntou quando (3 opções)", hasChoice(outs));
    check(w, `não aprovou sem escolher (${p?.status})`, p?.status === "aprovacao");
    const c = claim(outs);
    check(w, `sem "aprovado" antes do clique${c ? ` ("${c}")` : ""}`, !c);
    quality(w, "aprovado digitado", outs, { max: 2 });
  });

  it("4 · link de post agendado e antecipar pra hoje", { timeout: 150_000 }, async () => {
    const w = await boot("4 link e antecipar");
    const a = await w.say("me manda o link da noite do hambúrguer");
    check(w, "diz que está agendado (sem link inventado)", /agendad|vai sair|sai (na|no|em|dia)/i.test(joined(a)) && !/instagram\.com\/p\//.test(joined(a)));
    quality(w, "pedir link", a);
    const b = await w.say("pode antecipar pra amanhã 9h");
    quality(w, "antecipar", b);
    if (hasCard(b)) {
      const c = (await w.click(/Confirmar/)) ?? [];
      quality(w, "confirmou antecipar", c, { max: 2 });
    }
    const p = await w.post(w.ids.agendado);
    const d = brt(p?.scheduledFor ?? 0);
    check(w, `ficou para amanhã 9h (${d.toISOString()})`, d.getUTCDate() === brt(Date.now() + 86400000).getUTCDate() && d.getUTCHours() === 9);
  });

  it("5 · publica agora um post da fila e depois pergunta se saiu", { timeout: 150_000 }, async () => {
    const w = await boot("5 publica agora + saiu?");
    const a = await w.say("publica agora o smash");
    quality(w, "publica agora", a);
    check(w, "cartão para confirmar", hasCard(a));
    const b = (await w.click(/Confirmar/)) ?? [];
    let p = await w.post(w.ids.smashFoto);
    check(w, `publicado agora, não agendado (${p?.status})`, p?.status === "publicado");
    check(w, "aviso com link", /https?:\/\//.test(joined(b)));
    quality(w, "confirmou publicar", b, { max: 3 });
    const c = await w.say("e aí, saiu?");
    p = await w.post(w.ids.smashFoto);
    check(w, "respondeu que saiu", /saiu|publicad|no ar/i.test(joined(c)) && !/ainda não|aguardando/i.test(joined(c)));
    quality(w, "e aí, saiu?", c);
  });

  it("6 · troca a legenda pelo chat antes de aprovar", { timeout: 150_000 }, async () => {
    const w = await boot("6 legenda pelo chat");
    const a = await w.say("muda a legenda do brunch, coloca q abre 11h30");
    quality(w, "pedir troca", a);
    check(w, "cartão", hasCard(a));
    const b = (await w.click(/Confirmar/)) ?? [];
    check(w, "legenda trocada", /11h30|11:30/.test((await w.post(w.ids.brunchFoto))?.caption ?? ""));
    check(w, "próximo passo claro (Aprovar ou pergunta)", hasBtn(b, /Aprovar/) || /aprova|\?/i.test(joined(b)));
    quality(w, "legenda trocada", b, { max: 5 });
  });

  it("7 · rejeita e pede outro", { timeout: 200_000 }, async () => {
    const w = await boot("7 rejeita e pede outro");
    const a = await w.say("não curti o do smash, descarta e faz outro mais chamativo");
    quality(w, "rejeitar e pedir", a);
    check(w, "cartão", hasCard(a));
    const names = await w.toolNames();
    check(w, `rejeitar + novo rascunho (${names.join(",")})`, names.includes("rejeitar_post") && names.includes("criar_rascunho_post"));
    const b = (await w.click(/Confirmar/)) ?? [];
    check(w, "smash rejeitado", (await w.post(w.ids.smashFoto))?.status === "rejeitado");
    check(w, "novo post chegou com Aprovar", hasBtn(b, /Aprovar/));
    quality(w, "confirmou", b, { max: 7 });
  });

  it("8 · trava de promessa: bloqueia com 3 saídas e Nina reescreve", { timeout: 200_000 }, async () => {
    const w = await boot("8 trava de promessa");
    await w.t.run((ctx) => ctx.db.patch(w.ids.smashFoto, { caption: "Smash duplo com entrega sem taxa hoje! Peça pelo WhatsApp." }));
    const a = await w.say("posta o smash agora");
    quality(w, "posta agora", a);
    let block = a;
    if (hasCard(a)) block = (await w.click(/Confirmar/)) ?? [];
    else if (hasChoice(a)) block = (await w.click(/^Publicar agora$/)) ?? [];
    check(w, "aviso do bloqueio com 3 saídas", hasBtn(block, /oferta/) && hasBtn(block, /reescrever/) && hasBtn(block, /mesmo assim/));
    check(w, "não publicou", (await w.post(w.ids.smashFoto))?.status !== "publicado");
    quality(w, "bloqueio", block, { max: 3 });
    const r = (await w.click(/reescrever/)) ?? [];
    quality(w, "reescrever", r, { max: 6 });
    check(w, "respondeu ao reescrever", r.length > 0);
  });

  it("9 · render do Reel falhou: manda o link da prévia", { timeout: 200_000 }, async () => {
    const w = await boot("9 render falhou");
    const { postId } = await orderPost(w, "faz um reel da batata frita");
    if (!postId) return;
    const m = w.mark();
    await w.t.mutation(internal.render.fail, { postId, error: "boom" });
    await w.drain();
    await w.t.mutation(internal.render.fail, { postId, error: "boom" });
    await w.drain();
    const outs = w.since(m);
    check(w, "chegou o link da prévia", /\/previa\//.test(joined(outs)));
    check(w, "com botão Aprovar ou Editar", hasBtn(outs, /Aprovar|Editar/));
    quality(w, "render falhou", outs, { max: 4 });
  });

  it("10 · quando sai o agendado?", { timeout: 100_000 }, async () => {
    const w = await boot("10 status do agendado");
    const a = await w.say("qnd sai a noite do hamburguer?");
    check(w, "diz agendado com dia/hora", /agendad|sai/i.test(joined(a)) && /\d{1,2}[/:h]|amanhã|depois de amanhã|seg|ter|qua|qui|sex|sáb|dom/i.test(joined(a)));
    quality(w, "status", a);
  });

  it("11 · cancela no meio do pedido", { timeout: 120_000 }, async () => {
    const w = await boot("11 cancelar");
    let a = await w.say("faz um reel do combo");
    if (hasBtn(a, /^(Fazer|Manter) /)) a = (await w.click(/^Manter /)) ?? [];
    check(w, "cartão", hasCard(a));
    const b = await w.say("deixa, cancela");
    check(w, "nenhum pedido rodou", (await w.jobs()).length === 0);
    quality(w, "cancela por texto", b, { max: 2 });
    const c = (await w.click(/Confirmar/)) ?? [];
    check(w, "cartão antigo não roda depois do cancela", (await w.jobs()).length === 0 || /não vale|cancelad/i.test(joined(c)));
  });

  it('12 · "sim" depois da oferta de aprovar não dá como feito', { timeout: 120_000 }, async () => {
    const w = await boot("12 sim");
    const a = await w.say("tem post esperando eu aprovar?");
    quality(w, "pergunta", a);
    const b = await w.say("sim, aprova o do smash");
    const c = claim(b);
    check(w, `sem "aprovado e agendado" antes do clique${c ? ` ("${c}")` : ""}`, !c);
    check(w, "perguntou quando", hasChoice(b));
    quality(w, "sim", b, { max: 3 });
  });

  it('13 · "ok" depois do aviso de post esperando mostra a prévia', { timeout: 120_000 }, async () => {
    const w = await boot("13 ok depois do aviso");
    const m = w.mark();
    await w.t.action(internal.messaging.okRequests, { businessId: w.ids.business, userId: w.ids.demoUser, postIds: [w.ids.smashFoto] });
    await w.drain();
    const notice = w.since(m);
    check(w, "aviso veio com a prévia e Aprovar", hasBtn(notice, /Aprovar/));
    quality(w, "aviso", notice, { max: 4 });
    const a = await w.say("ok");
    check(w, "não reenviou a prévia sem pedido", previews(a) <= 1);
    check(w, "próximo passo claro", hasChoice(a) || hasBtn(a, /Aprovar/) || /\?/.test(joined(a)));
    check(w, "sem opção sem sentido", !/Ainda não fiz isso por aqui/.test(joined(a)));
    quality(w, "ok", a, { max: 4 });
  });

  it("14 · volta horas depois: e aquele post?", { timeout: 150_000 }, async () => {
    const w = await boot("14 volta depois");
    await w.say("me mostra o post do brunch");
    const later = Date.now() - 7 * 3600000;
    await w.t.run(async (ctx) => {
      for (const th of await ctx.db.query("chatThreads").collect()) await ctx.db.patch(th._id, { lastUserAt: later, updatedAt: later });
    });
    const a = await w.say("e aquele post do brunch, posta amanhã 12h");
    check(w, "entendeu e propôs", hasCard(a) || hasChoice(a));
    if (hasCard(a)) await w.click(/Confirmar/);
    const p = await w.post(w.ids.brunchFoto);
    const d = brt(p?.scheduledFor ?? 0);
    check(w, `agendado amanhã 12h (${p?.status} ${d.toISOString()})`, p?.status === "agendado" && d.getUTCHours() === 12);
    quality(w, "volta", a);
  });

  it("15 · story", { timeout: 200_000 }, async () => {
    const w = await boot("15 story");
    const { outs, after } = await orderPost(w, "faz um story da promo de terça");
    check(w, "pergunta do cartão faz sentido (não fala em prévia antes de criar)", !/enviar a prévia\?/i.test(joined(outs)));
    check(w, "chegou algo para aprovar", hasBtn(after, /Aprovar/) || /gerando|montando/i.test(joined(after)));
  });

  it("16 · agenda pra sexta à noite", { timeout: 120_000 }, async () => {
    const w = await boot("16 agenda sexta");
    const a = await w.say("agenda o smash pra sexta 19h");
    quality(w, "agendar", a);
    if (hasCard(a)) {
      const b = (await w.click(/Confirmar/)) ?? [];
      quality(w, "confirmou", b, { max: 2 });
      check(w, "disse quando", /sex|19/i.test(joined(b)));
    } else check(w, "cartão", false);
    const p = await w.post(w.ids.smashFoto);
    const d = brt(p?.scheduledFor ?? 0);
    check(w, `sexta 19h (${p?.status} ${d.toISOString()})`, p?.status === "agendado" && d.getUTCDay() === 5 && d.getUTCHours() === 19);
  });

  it('17 · "qual o status dos meus posts?"', { timeout: 100_000 }, async () => {
    const w = await boot("17 status geral");
    const a = await w.say("como tão meus posts?");
    const t = joined(a);
    check(w, "cita o agendado com data", /Noite do hambúrguer/i.test(t) && /agendad/i.test(t));
    check(w, "cita os que esperam OK", /Smash|Brunch/i.test(t));
    quality(w, "status geral", a);
  });
});
