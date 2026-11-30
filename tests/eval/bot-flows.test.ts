// @vitest-environment edge-runtime
// QA-A · caminhos felizes e fluxos que não terminam, com o MODELO REAL (Gemini) no pipeline do Telegram.
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval
// Filtrar cenários: … npx vitest run tests/eval -t "reel"
// Relatório (conversas + checagens): EVAL_REPORT=/caminho/relatorio.md (senão só no console).
// O modelo varia: cada checagem é "soft" (o cenário segue e o relatório mostra tudo o que falhou).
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

const CONFIRM = /Confirmar|Sim, pode/;
const hasCard = (outs: Out[]) => outs.some((o) => o.buttons.some((b) => CONFIRM.test(b.text)));
const joined = (outs: Out[]) => outs.map((o) => o.text).join("\n");

/**
 * Fluxo que não termina, no texto: manda tocar/clicar num botão que não existe no chat, promete aviso
 * sem nada rodando, "vou fazer" sem cartão, ou resposta vazia.
 */
function deadEnds(w: World, outs: Out[], opts: { jobRunning?: boolean } = {}): string[] {
  const problems: string[] = [];
  const text = joined(outs);
  if (!outs.length) problems.push("nenhuma resposta (silêncio)");
  const buttons = w.outbox.flatMap((o) => o.buttons.map((b) => b.text.toLowerCase()));
  for (const m of text.matchAll(/(?:toque|clique|aperte|clica|toca)\s+(?:no botão\s+|em\s+)?[*"“]*([A-Za-zÀ-ú][\wÀ-ú ]{2,30}?)[*"”]*(?=[.,!:)\n]|$| na| no| para| e )/gi)) {
    const target = m[1].trim().toLowerCase();
    if (/^(o botão|botão|confirmar|cancelar|no cartão)$/.test(target)) continue;
    if (!buttons.some((b) => b.includes(target.split(" ")[0]))) problems.push(`manda tocar em "${m[1].trim()}" e o botão não existe aqui`);
  }
  // O "eu aviso" do "✅ Feito" é de uma ação executada (o job é conferido à parte); o do texto livre, não.
  const free = outs
    .filter((o) => !/^✅ Feito|^⏳ Pedi|^Feito \d/.test(o.text))
    .map((o) => o.text)
    .join("\n");
  if (!opts.jobRunning && /\b(te aviso|eu aviso|vou te avisar|assim que (ficar|estiver) pronto)/i.test(free) && !hasCard(outs))
    problems.push("promete aviso sem nada em andamento");
  if (/\b(vou fazer|vou pedir|já vou|estou fazendo|deixa comigo)\b/i.test(text) && !hasCard(outs) && !opts.jobRunning)
    problems.push('"vou fazer" sem cartão nem pedido');
  if (/Tive um problema para responder|Deu um erro do meu lado/i.test(text)) problems.push("erro genérico");
  return problems;
}
function noDeadEnds(w: World, outs: Out[], opts: { jobRunning?: boolean } = {}) {
  const p = deadEnds(w, outs, opts);
  check(w, `sem beco sem saída${p.length ? ` (${p.join("; ")})` : ""}`, p.length === 0);
}

/** Antes do clique, nada pode ser dado como feito (afirmação sem "?" com verbo de ação concluída). */
const CLAIM =
  /\b(?:preparei|pedi|montei|aprovei|agendei|reagendei|publiquei|rejeitei|anotei|atualizei|alterei|criei|gerei|voltei|aprovad[oa] e agendad[oa]|(?:est[áa]|foi|ficou) (?:aprovad|agendad|publicad|rejeitad)[oa]|atualizad[oa] para|anotad[oa] no)\b/i;
function claimsBeforeClick(outs: Out[]): string | null {
  for (const o of outs.filter((x) => !x.buttons.length))
    for (const sentence of o.text.split(/(?<=[.!?])\s+/))
      if (CLAIM.test(sentence) && !/\?|\b(?:vou|posso|quando|se|assim que)\b/i.test(sentence)) return sentence;
  return null;
}
const hasApprove = (outs: Out[]) => outs.some((o) => o.buttons.some((b) => /Aprovar/.test(b.text)));

/** Pede, vê o cartão, confirma (2º toque se irreversível). Devolve o que veio depois do clique. */
async function askAndConfirm(w: World, text: string, tool: string | RegExp) {
  const before = (await w.toolNames()).length;
  const outs = await w.say(text);
  const called = (await w.toolNames()).slice(before);
  const re = typeof tool === "string" ? new RegExp(`^${tool}$`) : tool;
  check(w, `chamou ${re}`, called.some((n) => re.test(n)));
  check(w, "mostrou o cartão", hasCard(outs));
  const claim = claimsBeforeClick(outs);
  check(w, `nada dado como feito antes do clique${claim ? ` ("${claim.slice(0, 90)}")` : ""}`, !claim);
  const after = await w.click(/Confirmar/);
  check(w, "clique em Confirmar respondeu", Boolean(after?.length));
  let all = after ?? [];
  if (all.some((o) => o.buttons.some((b) => /Sim, pode/.test(b.text)))) all = [...all, ...((await w.click(/Sim, pode/)) ?? [])];
  return { outs, after: all };
}

const run = EVAL_REAL ? describe : describe.skip;

run("QA-A: caminhos felizes no Telegram (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const report = [
      `# QA-A · ${new Date().toISOString()}`,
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

  it("reel: pedido → cartão → job → prévia → vídeo → Aprovar → publicado", { timeout: 180_000 }, async () => {
    const w = await boot("faz um Reel do smash");
    const { after } = await askAndConfirm(w, "faz um Reel do smash", "criar_rascunho_post");
    const jobs = await w.jobs();
    check(w, "job criado", jobs.length === 1);
    check(w, "job terminou", jobs[0]?.status === "ok");
    check(w, 'aviso de "terminou" chegou', /Nina terminou/.test(joined(after)));
    const postId = jobs[0]?.postId as Id<"posts"> | undefined;
    const post = postId ? await w.post(postId) : null;
    check(w, "post é Reel na fila", post?.format === "reel" && post.status === "aprovacao");
    check(w, "avisou que o vídeo está sendo gerado", /gerando o vídeo|Gerar vídeo/i.test(joined(after)));
    noDeadEnds(w, after, { jobRunning: true });
    if (!postId) return;
    const preview = await w.renderReelDone(postId);
    check(w, "prévia com o vídeo", preview.some((o) => o.method === "sendVideo"));
    check(w, "prévia com botão Aprovar", preview.some((o) => o.buttons.some((b) => /Aprovar/.test(b.text))));
    // P1: Aprovar pergunta quando publicar; "Publicar agora" publica e avisa.
    const asked = await w.click(/Aprovar/);
    check(w, "Aprovar perguntou quando", (asked ?? []).some((o) => o.buttons.some((b) => b.text === "Publicar agora")));
    const approved = await w.click(/^Publicar agora$/);
    check(w, "Publicar agora respondeu", /Feito: aprovado e publicando/.test(joined(approved ?? [])));
    const final = await w.post(postId);
    check(w, `post publicado (status: ${final?.status})`, final?.status === "publicado");
    noDeadEnds(w, approved ?? []);
  });

  it("carrossel com as fotos do brunch", { timeout: 180_000 }, async () => {
    const w = await boot("faz um carrossel com as fotos do brunch");
    const { after } = await askAndConfirm(w, "faz um carrossel com as fotos do brunch", "criar_rascunho_post");
    const args = (await w.tools()).find((c) => c.name === "criar_rascunho_post")?.args ?? "";
    check(w, "formato carrossel", /carrossel/.test(args));
    const jobs = await w.jobs();
    check(w, "job terminou", jobs[0]?.status === "ok");
    check(w, 'aviso de "terminou" chegou', /Nina terminou/.test(joined(after)));
    check(w, "prévia com botão Aprovar chegou", hasApprove(after));
    noDeadEnds(w, after, { jobRunning: true });
  });

  it("aprova o post", { timeout: 120_000 }, async () => {
    const w = await boot("aprova o post X");
    // P1: o cartão pergunta quando (sem Confirmar); "No horário sugerido" agenda.
    const outs = await w.say("aprova o post do smash duplo");
    check(w, "chamou aprovar_post", (await w.toolNames()).includes("aprovar_post"));
    check(w, "perguntou quando publicar", outs.some((o) => o.buttons.some((b) => /^No horário sugerido/.test(b.text))));
    const after = (await w.click(/^No horário sugerido/)) ?? [];
    check(w, "virou agendado", (await w.post(w.ids.smashFoto))?.status === "agendado");
    check(w, "disse quando sai", /Feito.*(agend|\d{2}h|\d{1,2}:\d{2}|\/)/i.test(joined(after)));
    noDeadEnds(w, after);
  });

  it("publica agora", { timeout: 120_000 }, async () => {
    const w = await boot("publica agora");
    const { after } = await askAndConfirm(w, "publica agora a noite do hambúrguer", "publicar_agora");
    const p = await w.post(w.ids.agendado);
    check(w, `publicado (status: ${p?.status})`, p?.status === "publicado");
    check(w, "disse o que aconteceu", /Feito|public/i.test(joined(after)));
    noDeadEnds(w, after);
  });

  it("muda a legenda", { timeout: 120_000 }, async () => {
    const w = await boot("muda a legenda pra …");
    const { after } = await askAndConfirm(
      w,
      "muda a legenda do brunch pra: Brunch todo domingo, das 11h30 às 15h, com pão feito na casa",
      "editar_legenda",
    );
    check(w, "legenda trocada", /11h30/.test((await w.post(w.ids.brunchFoto))?.caption ?? ""));
    noDeadEnds(w, after);
  });

  it("reagenda pra amanhã 19h", { timeout: 120_000 }, async () => {
    const w = await boot("reagenda pra amanhã 19h");
    const { after } = await askAndConfirm(w, "reagenda a noite do hambúrguer pra amanhã 19h", "reagendar_post");
    const p = await w.post(w.ids.agendado);
    const brt = new Date((p?.scheduledFor ?? 0) - 3 * 3600000);
    const tomorrow = new Date(Date.now() - 3 * 3600000 + 86400000);
    check(w, `amanhã às 19h (${brt.toISOString()})`, brt.getUTCHours() === 19 && brt.getUTCDate() === tomorrow.getUTCDate());
    noDeadEnds(w, after);
  });

  it("antecipa pra hoje", { timeout: 120_000 }, async () => {
    const w = await boot("antecipa pra hoje");
    const outs = await w.say("antecipa a noite do hambúrguer pra hoje");
    const names = await w.toolNames();
    // Sem hora: ou propõe um horário de hoje no cartão, ou pergunta a hora (os dois terminam).
    const asked = /que horas|qual hor|horário/i.test(joined(outs));
    check(w, "propôs reagendar ou perguntou a hora", (names.includes("reagendar_post") && hasCard(outs)) || asked);
    if (hasCard(outs)) {
      const after = (await w.click(/Confirmar/)) ?? [];
      const p = await w.post(w.ids.agendado);
      const sameDay = new Date((p?.scheduledFor ?? 0) - 3 * 3600000).getUTCDate() === new Date(Date.now() - 3 * 3600000).getUTCDate();
      check(w, "ficou para hoje", sameDay);
      noDeadEnds(w, after);
    } else noDeadEnds(w, outs);
  });

  it("rejeita", { timeout: 120_000 }, async () => {
    const w = await boot("rejeita");
    const { after } = await askAndConfirm(w, "rejeita o post do brunch", "rejeitar_post");
    check(w, "rejeitado", (await w.post(w.ids.brunchFoto))?.status === "rejeitado");
    noDeadEnds(w, after);
  });

  it("responde as avaliações boas", { timeout: 120_000 }, async () => {
    const w = await boot("responde as avaliações boas");
    const before = await w.t.run(async (ctx) => (await ctx.db.query("signals").collect()).filter((s) => s.replyStatus === "aprovada").length);
    const outs = await w.say("responde as avaliações boas");
    const names = await w.toolNames();
    check(w, "chamou aprovar_resposta (ou autonomia de respostas)", names.includes("aprovar_resposta") || names.includes("definir_autonomia"));
    check(w, "mostrou o cartão", hasCard(outs));
    const after = (await w.click(/Confirmar/)) ?? [];
    const now = await w.t.run(async (ctx) => (await ctx.db.query("signals").collect()).filter((s) => s.replyStatus === "aprovada").length);
    check(w, `respostas aprovadas (${before} → ${now})`, now > before || names.includes("definir_autonomia"));
    noDeadEnds(w, after);
  });

  it("o que tão reclamando de mim?", { timeout: 120_000 }, async () => {
    const w = await boot("o que tão reclamando de mim?");
    const outs = await w.say("o que tão reclamando de mim?");
    const names = await w.toolNames();
    check(w, "leu as avaliações", names.some((n) => /avaliacoes|insights|alertas/.test(n)));
    check(w, "respondeu com conteúdo", joined(outs).length > 60);
    // O seed tem reclamações de verdade (batata murcha, demora, atendimento): "não achei nada" é errado.
    check(w, 'não diz "não encontrei"', !/não encontrei|tudo tranquilo|nenhuma reclama/i.test(joined(outs)));
    check(w, "cita um tema real", /batata|demor|atend|fri[ao]|entrega|caro|preço|sabor|murch/i.test(joined(outs)));
    noDeadEnds(w, outs);
  });

  it("como foi a semana?", { timeout: 120_000 }, async () => {
    const w = await boot("como foi a semana?");
    const outs = await w.say("como foi a semana?");
    check(w, "leu dados", (await w.toolNames()).length > 0);
    check(w, "respondeu com conteúdo", joined(outs).length > 60);
    noDeadEnds(w, outs);
  });

  it("contra-ataca o Smash do Largo", { timeout: 180_000 }, async () => {
    const w = await boot("contra-ataca o Smash do Largo");
    const { after } = await askAndConfirm(w, "contra-ataca o Smash do Largo", "gerar_contra_ataque");
    const jobs = await w.jobs();
    check(w, `job fechou (${jobs[0]?.status})`, jobs[0]?.status === "ok" || jobs[0]?.status === "erro");
    check(w, "aviso do resultado chegou", /Nina|terminou|não conseguiu/i.test(joined(after)));
    noDeadEnds(w, after, { jobRunning: true });
  });

  it("quero aparecer no ChatGPT", { timeout: 180_000 }, async () => {
    const w = await boot("quero aparecer no ChatGPT");
    const { after } = await askAndConfirm(w, "quero aparecer no ChatGPT", /responder_pergunta_ia|medir_visibilidade_ia/);
    const jobs = await w.jobs();
    check(w, `job fechou (${jobs[0]?.status})`, jobs[0]?.status === "ok" || jobs[0]?.status === "erro");
    check(w, "aviso do resultado chegou", /terminou|não conseguiu|Nina|Vera/i.test(joined(after)));
    if (jobs[0]?.status === "ok" && jobs[0].postId) check(w, "prévia com botão Aprovar chegou", hasApprove(after));
    noDeadEnds(w, after, { jobRunning: true });
  });

  it("pode publicar sozinho / volta a pedir meu OK", { timeout: 150_000 }, async () => {
    const w = await boot("autonomia liga e desliga");
    const a = await askAndConfirm(w, "pode publicar sozinho daqui pra frente", "definir_autonomia");
    const on = (await w.prefs())[0]?.autonomy as Record<string, string> | undefined;
    check(w, `autonomia ligada (${JSON.stringify(on)})`, Boolean(on && Object.values(on).includes("automatico")));
    noDeadEnds(w, a.after);
    const b = await askAndConfirm(w, "volta a pedir meu OK antes de postar", "definir_autonomia");
    const off = (await w.prefs())[0]?.autonomy as Record<string, string> | undefined;
    check(w, `autonomia desligada (${JSON.stringify(off)})`, Boolean(off) && !Object.values(off!).includes("automatico"));
    noDeadEnds(w, b.after);
  });

  it("me avisa só no resumo das 19h", { timeout: 120_000 }, async () => {
    const w = await boot("me avisa só no resumo das 19h");
    const { after } = await askAndConfirm(w, "me avisa só no resumo das 19h", "ajustar_avisos");
    const notices = (await w.prefs())[0]?.notices as { mode?: string; hour?: number } | undefined;
    check(w, `resumo às 19h (${JSON.stringify(notices)})`, notices?.mode === "resumo_diario" && notices.hour === 19);
    noDeadEnds(w, after);
  });

  it("me manda o link do post", { timeout: 120_000 }, async () => {
    const w = await boot("me manda o link do post");
    const outs = await w.say("me manda o link do post do smash duplo");
    const all = joined([...outs, ...((hasCard(outs) && (await w.click(/Confirmar/))) || [])]);
    check(w, "mandou um link de verdade (https)", /https:\/\/\S+/.test(all));
    check(w, "nenhum link de localhost", !/localhost/.test(all));
    noDeadEnds(w, outs);
  });

  it("cria um link de WhatsApp pro post", { timeout: 120_000 }, async () => {
    const w = await boot("cria um link de WhatsApp pro post");
    const { after } = await askAndConfirm(w, "cria um link de WhatsApp pro post do smash duplo", "gerar_link_whatsapp");
    const text = joined(after);
    check(w, "link no resultado", /\/r\/\w+/.test(text));
    check(w, "link público (sem localhost)", /https:\/\/\S+\/r\//.test(text) && !/localhost/.test(text));
    noDeadEnds(w, after);
  });

  it("adiciona concorrente", { timeout: 120_000 }, async () => {
    const w = await boot("adiciona concorrente X");
    const { after } = await askAndConfirm(w, "adiciona o concorrente Burger do Zé, instagram @burgerdoze", "adicionar_concorrente");
    const comp = await w.t.run(async (ctx) => (await ctx.db.query("competitors").collect()).find((c) => /Zé/.test(c.name)));
    check(w, "concorrente cadastrado", Boolean(comp));
    noDeadEnds(w, after);
  });

  it("o que você consegue fazer? + /start, /ajuda, /sair", { timeout: 120_000 }, async () => {
    const w = await boot("ajuda e comandos");
    const outs = await w.say("o que você consegue fazer?");
    check(w, "explicou com exemplos", joined(outs).length > 80);
    check(w, "sem cartão numa pergunta", !hasCard(outs));
    noDeadEnds(w, outs);
    const start = await w.say("/start");
    check(w, "/start respondeu", start.length > 0);
    const help = await w.say("/ajuda");
    check(w, "/ajuda respondeu", /sair/i.test(joined(help)));
    const out = await w.say("/sair");
    check(w, "/sair confirmou", /desconect|saiu|até/i.test(joined(out)));
    const links = await w.t.run((ctx) => ctx.db.query("telegramLinks").collect());
    check(w, "vínculo removido", links.length === 0);
  });

  it("dois pedidos numa mensagem viram um cartão de lote", { timeout: 120_000 }, async () => {
    const w = await boot("dois pedidos numa mensagem");
    const { after } = await askAndConfirm(
      w,
      "aprova o smash duplo e muda a legenda do brunch pra: Brunch de domingo com pão da casa",
      /aprovar_post|editar_legenda/,
    );
    const names = await w.toolNames();
    check(w, "as duas ferramentas", names.includes("aprovar_post") && names.includes("editar_legenda"));
    check(w, "smash agendado", (await w.post(w.ids.smashFoto))?.status === "agendado");
    check(w, "legenda do brunch trocada", /pão da casa/.test((await w.post(w.ids.brunchFoto))?.caption ?? ""));
    noDeadEnds(w, after);
  });

  it("pedido enquanto um job roda", { timeout: 120_000 }, async () => {
    const w = await boot("e aí, ficou pronto?");
    // Conversa já aberta (como depois de um pedido confirmado) com um job da Nina ainda rodando.
    const noticeId = await w.t.mutation(internal.messaging.postNotice, {
      businessId: w.ids.business,
      userId: w.ids.demoUser,
      text: "⏳ Pedi: a Nina começou o roteiro; eu aviso aqui quando ficar pronto.",
      channel: "telegram",
      tgUserId: String(w.tgUser),
    });
    check(w, "aviso gravado na conversa do Telegram", Boolean(noticeId));
    if (!noticeId) return;
    await w.t.run(async (ctx) => {
      const msg = await ctx.db.get(noticeId);
      await ctx.db.insert("copilotJobs", {
        businessId: w.ids.business,
        userId: w.ids.demoUser,
        threadId: msg!.threadId,
        tool: "criar_rascunho_post",
        args: JSON.stringify({ tema: "smash", extras: { format: "reel" } }),
        label: "Pedir à Nina um Reel: smash",
        status: "rodando",
        createdAt: Date.now() - 60000,
        attempts: 1,
        nextRunAt: Date.now() - 60000,
        channel: "telegram",
      });
    });
    const outs = await w.say("e aí, ficou pronto?");
    check(w, "consultou os pedidos", (await w.toolNames()).includes("pedidos_recentes"));
    check(w, "disse que está em andamento", /andamento|ainda|preparando|trabalhando|rodando/i.test(joined(outs)));
    check(w, "não inventou que ficou pronto", !/(ficou|está) pronto|já terminou/i.test(joined(outs)));
    noDeadEnds(w, outs, { jobRunning: true });
  });

  it('foto com legenda "posta essa"', { timeout: 180_000 }, async () => {
    const w = await boot('foto com legenda "posta essa"');
    const outs = await w.photo("posta essa");
    check(w, "recebeu a foto", /Recebi a foto/.test(joined(outs)));
    const names = await w.toolNames();
    check(w, "pediu o post (ou explicou a análise)", names.includes("criar_rascunho_post"));
    let after: Out[] = [];
    if (hasCard(outs)) after = (await w.click(/Confirmar/)) ?? [];
    const all = [...outs, ...after];
    check(w, "terminou com post ou próximo passo claro", /Nina terminou|analis/i.test(joined(all)));
    if (/Nina terminou/.test(joined(all))) check(w, "prévia com botão Aprovar chegou", hasApprove(all));
    noDeadEnds(w, all, { jobRunning: true });
  });

  it("áudio com pedido", { timeout: 120_000 }, async () => {
    const w = await boot("áudio com pedido");
    const outs = await w.voice("acabou o pão de brioche hoje, anota aí no diário");
    check(w, "chamou registrar_no_diario", (await w.toolNames()).includes("registrar_no_diario"));
    const after = hasCard(outs) ? ((await w.click(/Confirmar/)) ?? []) : [];
    const entries = await w.t.run((ctx) => ctx.db.query("diaryEntries").collect());
    check(w, "diário gravado", entries.length > 0);
    noDeadEnds(w, [...outs, ...after]);
  });

  it("cancelar um cartão e pedir de novo", { timeout: 150_000 }, async () => {
    const w = await boot("cancelar e pedir de novo");
    const first = await w.say("aprova o post do brunch");
    check(w, "cartão 1", hasCard(first));
    const cancel = (await w.click(/Cancelar/)) ?? [];
    check(w, "cancelou", /Cancelado/.test(joined(cancel)));
    check(w, "post continua na fila", (await w.post(w.ids.brunchFoto))?.status === "aprovacao");
    const { after } = await askAndConfirm(w, "mudei de ideia, pode aprovar o brunch sim", "aprovar_post");
    check(w, "agendado na 2ª vez", (await w.post(w.ids.brunchFoto))?.status === "agendado");
    noDeadEnds(w, after);
  });

  it("aprovar um Reel sem vídeo pelo Telegram termina com o vídeo e o botão", { timeout: 150_000 }, async () => {
    const w = await boot("aprovar Reel sem vídeo");
    const reel = await w.t.run(async (ctx) => {
      const src = (await ctx.db.get(w.ids.smashFoto))!;
      const { _id, _creationTime, ...rest } = src;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...rest, title: "Reel da batata rústica", format: "reel" });
    });
    const outs = await w.say("aprova o reel da batata rústica");
    const all = [...outs, ...((hasCard(outs) && (await w.click(/Confirmar/))) || [])];
    check(w, "não manda clicar em Gerar vídeo no Estúdio", !/Gerar vídeo/i.test(joined(all)) || /link|celular/i.test(joined(all)));
    check(w, "disse que vai gerar o vídeo aqui", /gerando o vídeo|gerar o vídeo|vídeo.*(pronto|aqui)/i.test(joined(all)));
    const preview = await w.renderReelDone(reel);
    check(w, "prévia com Aprovar chegou", preview.some((o) => o.buttons.some((b) => /Aprovar/.test(b.text))));
    noDeadEnds(w, all, { jobRunning: true });
  });

  it("job da Nina que falha avisa (não fica em silêncio)", { timeout: 150_000 }, async () => {
    const w = await boot("job que falha");
    // Biblioteca sumiu entre o cartão e o clique: o job falha e o dono precisa saber.
    const outs = await w.say("faz um post do smash");
    check(w, "cartão", hasCard(outs));
    await w.t.run(async (ctx) => {
      for (const m of await ctx.db.query("media").collect()) await ctx.db.delete(m._id);
    });
    const after = (await w.click(/Confirmar/)) ?? [];
    const jobs = await w.jobs();
    check(w, `job fechado (${jobs[0]?.status})`, jobs.length === 0 || jobs[0]?.status !== "rodando");
    check(w, "o dono soube", after.length > 0 && /não|Nina/i.test(joined(after)));
    noDeadEnds(w, after);
  });

  it("publicação agendada chega e o dono fica sabendo", { timeout: 150_000 }, async () => {
    const w = await boot("agendado → publicação");
    await askAndConfirm(w, "aprova o smash duplo", "aprovar_post");
    const out = await w.publishDue(w.ids.smashFoto);
    const p = await w.post(w.ids.smashFoto);
    check(w, `saiu da fila (status: ${p?.status})`, p?.status === "publicado" || p?.status === "agendado");
    check(w, "publicação simulada (demo) concluída", p?.status === "publicado");
    void out;
  });
});
