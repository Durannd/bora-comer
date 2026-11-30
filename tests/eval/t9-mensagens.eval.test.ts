// @vitest-environment edge-runtime
// T9 · quantas mensagens o bot manda por ação do dono, nos fluxos principais, com o MODELO REAL.
// Não roda no `npm test`: GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/t9-mensagens
// Relatório (tabela + conversas): EVAL_REPORT=/caminho/relatorio.md (senão só no console).
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { bootWorld, EVAL_REAL, usage, type Out, type World } from "./harness";

type Row = { flow: string; action: string; n: number; preview: string };
const rows: Row[] = [];
const transcripts: string[] = [];
let current: World | null = null;

function count(flow: string, action: string, outs: Out[] | undefined) {
  const list = outs ?? [];
  rows.push({
    flow,
    action,
    n: list.length,
    preview: list.map((o) => `${o.method === "sendMessage" ? "" : `${o.method} `}${o.text.replace(/\s+/g, " ").slice(0, 60)}${o.buttons.length ? ` [${o.buttons.length}b]` : ""}`).join(" ‖ "),
  });
}

const run = EVAL_REAL ? describe : describe.skip;

run("T9: mensagens por ação (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const total = rows.reduce((n, r) => n + r.n, 0);
    const table = [
      `# T9 · mensagens por ação · ${new Date().toISOString()}`,
      `Chamadas ao Gemini: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas ${usage.blocked}`,
      `Total de mensagens: ${total} em ${rows.length} ações`,
      "",
      "| fluxo | ação | msgs | o que saiu |",
      "|---|---|---|---|",
      ...rows.map((r) => `| ${r.flow} | ${r.action} | ${r.n} | ${r.preview.replace(/\|/g, "/")} |`),
    ].join("\n");
    const report = [table, "", ...transcripts].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  const boot = async (name: string) => (current = await bootWorld(name));
  const confirm = async (w: World, flow: string) => {
    if (!w.button(/Confirmar/)) return;
    const after = await w.click(/Confirmar/);
    count(flow, "toca Confirmar", after);
    if ((after ?? []).some((o) => o.buttons.some((b) => /Sim, pode/.test(b.text)))) count(flow, "toca Sim, pode", await w.click(/Sim, pode/));
  };

  it("pedir post: carrossel → confirmar → job → prévia → aprovar → agendado", { timeout: 200_000 }, async () => {
    const w = await boot("pedir post");
    const f = "pedir post";
    count(f, "pede o carrossel", await w.say("faz um carrossel com as fotos do brunch"));
    if (w.button(/Fazer|Manter/)) count(f, "escolhe o formato", await w.click(/Fazer carrossel|Manter/));
    await confirm(w, f);
    count(f, "toca Aprovar (prévia)", await w.click(/Aprovar/));
    count(f, "toca No horário sugerido", await w.click(/^No horário sugerido|^Sugerido/));
    // Publicação agendada saindo (o horário foi escolhido pela conversa: o aviso volta para ela).
    const postId = (await w.jobs())[0]?.postId as Id<"posts"> | undefined;
    if (postId) count("publicação agendada", "(chega a hora)", await w.publishDue(postId));
  });

  it("editar post: muda a legenda", { timeout: 120_000 }, async () => {
    const w = await boot("editar legenda");
    const f = "editar legenda";
    count(f, "pede a troca", await w.say("muda a legenda do brunch pra: Brunch todo domingo, das 11h30 às 15h, com pão feito na casa"));
    await confirm(w, f);
  });

  it("aprovar respostas de avaliações", { timeout: 120_000 }, async () => {
    const w = await boot("respostas");
    const f = "respostas de avaliações";
    count(f, "pede", await w.say("responde as avaliações boas"));
    await confirm(w, f);
  });

  it("várias tarefas numa mensagem", { timeout: 120_000 }, async () => {
    const w = await boot("lote");
    const f = "lote (2 tarefas)";
    count(f, "pede", await w.say("aprova o smash duplo pro horário sugerido e muda a legenda do brunch pra: Brunch de domingo com pão da casa"));
    await confirm(w, f);
  });

  it("autonomia ligada", { timeout: 120_000 }, async () => {
    const w = await boot("autonomia");
    const f = "autonomia";
    count(f, "pede", await w.say("pode publicar sozinho daqui pra frente"));
    await confirm(w, f);
  });

  it("Reel sem vídeo: aprovar → vídeo pronto → prévia", { timeout: 150_000 }, async () => {
    const w = await boot("reel sem vídeo");
    const f = "aprovar Reel sem vídeo";
    const reel = await w.t.run(async (ctx) => {
      const src = (await ctx.db.get(w.ids.smashFoto))!;
      const { _id, _creationTime, ...rest } = src;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...rest, title: "Reel da batata rústica", format: "reel" });
    });
    count(f, "pede para aprovar", await w.say("aprova o reel da batata rústica"));
    if (w.button(/Confirmar/)) await confirm(w, f);
    count(f, "(vídeo pronto)", await w.renderReelDone(reel as Id<"posts">));
  });

  it("mídia: foto, foto com legenda, vídeo; publicação agendada saindo", { timeout: 150_000 }, async () => {
    const w = await boot("mídia");
    count("mídia", "manda foto", await w.photo());
    count("mídia", "manda vídeo", await w.video());
    count("mídia", "manda foto com legenda", await w.photo("posta essa"));
  });
});
