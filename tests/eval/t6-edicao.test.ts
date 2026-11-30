// @vitest-environment edge-runtime
// T6 · editar o post inteiro só pela conversa (Telegram), com o MODELO REAL (Gemini) no pipeline.
// Não roda no `npm test`: precisa de EVAL_REAL=1 e GEMINI_API_KEY no ambiente do processo, ex.:
//   GEMINI_API_KEY=$(npx convex env get GEMINI_API_KEY) EVAL_REAL=1 npx vitest run tests/eval/t6-edicao.test.ts
// EVAL_ONLY=<trecho do nome> roda só os cenários que batem (para medir de novo só o que falhou).
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../../convex/_generated/dataModel";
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
const buttons = (outs: Out[]) => outs.flatMap((o) => o.buttons.map((b) => b.text));
/** Nada de instrução interna (nome de ferramenta, crase de código) no texto do dono. */
const LEAK = /\b[a-z]+_[a-z_]+\b|`/;
const leakFree = (outs: Out[]) => !outs.some((o) => LEAK.test(o.text.replace(/https?:\S+/g, "").replace(/#\w+/g, "")));

const run = EVAL_REAL ? describe : describe.skip;
const only = process.env.EVAL_ONLY;
const scenario = (name: string, fn: () => Promise<void>) =>
  (only && !only.split("|").some((o) => name.includes(o)) ? it.skip : it)(name, { timeout: 240_000 }, fn);

type Ids = World["ids"] & { combo: Id<"posts">; reel: Id<"posts"> };

run("T6: editar o post pela conversa (modelo real)", () => {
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
      `# T6 · ${new Date().toISOString()}`,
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

  /** Mundo do harness + um carrossel (3 slides) e um Reel (3 cenas, vídeo já gerado) na fila. */
  const boot = async (name: string) => {
    const w = (current = await bootWorld(name));
    const extra = await w.t.run(async (ctx) => {
      const smash = (await ctx.db.get(w.ids.smashFoto))!;
      const media = (await ctx.db.query("media").collect()).filter((m) => m.kind === "image" && m.businessId === smash.businessId);
      const pick = (file: string) => media.find((m) => m.filename === file)?._id ?? media[0]._id;
      const takes = ["smash-burger.jpg", "batata-rustica.jpg", "milkshake.jpg"].map((f, i) => ({
        mediaId: pick(f),
        start: 0,
        end: 3,
        overlay: ["Smash na chapa", "Batata da casa", "Milkshake gelado"][i],
      }));
      const base = { ...smash, _id: undefined, _creationTime: undefined };
      delete base._id;
      delete base._creationTime;
      const combo = await ctx.db.insert("posts", {
        ...(base as Omit<Doc<"posts">, "_id" | "_creationTime">),
        title: "Combo da semana",
        format: "carrossel",
        hook: "Combo da semana: smash, batata e shake",
        takes,
        caption: "O combo da semana chegou: smash, batata da casa e milkshake. Peça pelo WhatsApp!",
        hashtags: ["#curitiba", "#hamburguer", "#combo"],
        scheduledFor: Date.now() + 3 * 86400000,
      });
      const reel = await ctx.db.insert("posts", {
        ...(base as Omit<Doc<"posts">, "_id" | "_creationTime">),
        title: "Bastidores da chapa",
        format: "reel",
        hook: "Olha a chapa pegando fogo",
        takes: takes.map((t, i) => ({ ...t, end: 4, overlay: ["Chapa quente", "Batata saindo", "Shake no capricho"][i] })),
        caption: "Bastidores da chapa do Bora Comer. Peça pelo WhatsApp!",
        render: { status: "pronto", url: "https://boca.eval.test/video-antigo.mp4" },
        scheduledFor: Date.now() + 4 * 86400000,
      });
      return { combo, reel };
    });
    (w as unknown as { ids: Ids }).ids = { ...w.ids, ...extra };
    return w as World & { ids: Ids };
  };

  // ---------- 1 a 10: um tipo de edição por cenário ----------

  scenario("1 · texto do 2º slide", async () => {
    const w = await boot("1 · texto do 2º slide");
    const outs = await w.say("no carrossel Combo da semana, muda o texto do 2º slide para 'Batata rústica crocante'");
    const p = (await w.post(w.ids.combo))!;
    check(w, `take 2 mudou (${p.takes[1]?.overlay})`, /r[uú]stica/i.test(p.takes[1]?.overlay ?? ""));
    check(w, "o resto ficou igual", p.takes[0].overlay === "Smash na chapa" && p.takes[2].overlay === "Milkshake gelado");
    check(w, "mostrou antes → depois", /Batata da casa/.test(joined(outs)) && /r[uú]stica/i.test(joined(outs)));
    check(w, `botões Ver prévia/Aprovar (${buttons(outs).join(" | ")})`, buttons(outs).some((b) => /pr[ée]via/i.test(b)));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("1b · tira o texto da capa", async () => {
    const w = await boot("1b · tira o texto da capa");
    const outs = await w.say("tira o texto da capa do carrossel Combo da semana");
    const p = (await w.post(w.ids.combo))!;
    check(w, `capa sem texto (hook="${p.hook}")`, p.hook.trim() === "");
    check(w, "post continua na fila", p.status === "aprovacao");
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("2 · título", async () => {
    const w = await boot("2 · título");
    await w.say("muda o título do post Brunch de domingo para Brunch especial de domingo");
    const p = (await w.post(w.ids.brunchFoto))!;
    check(w, `título (${p.title})`, /especial/i.test(p.title));
  });

  scenario("3 · hashtags", async () => {
    const w = await boot("3 · hashtags");
    const outs = await w.say("no Smash duplo na chapa tira a hashtag #hamburguer e põe #smashburger");
    const p = (await w.post(w.ids.smashFoto))!;
    check(w, `tirou #hamburguer (${p.hashtags.join(" ")})`, !p.hashtags.includes("#hamburguer"));
    check(w, "pôs #smashburger", p.hashtags.includes("#smashburger"));
    check(w, "manteve #curitiba", p.hashtags.includes("#curitiba"));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("4 · CTA/canal", async () => {
    const w = await boot("4 · CTA");
    await w.say("no Smash duplo na chapa, manda o pessoal pro iFood em vez do WhatsApp");
    const p = (await w.post(w.ids.smashFoto))!;
    check(w, `canal ifood (${p.cta.channel}: ${p.cta.text})`, p.cta.channel === "ifood");
    check(w, `chamada fala do iFood (${p.cta.text})`, /ifood/i.test(p.cta.text));
  });

  scenario("5 · troca a foto por descrição", async () => {
    const w = await boot("5 · foto por descrição");
    const outs = await w.say("no carrossel Combo da semana, usa a foto da sacola do delivery no segundo slide");
    const p = (await w.post(w.ids.combo))!;
    const m = await w.t.run((ctx) => ctx.db.get(p.takes[1].mediaId));
    check(w, `slide 2 é a do delivery (${m?.filename})`, m?.filename === "delivery-sacola.jpg");
    check(w, "slide 1 não mudou", p.takes[0].overlay === "Smash na chapa");
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("6 · reordena e remove", async () => {
    const w = await boot("6 · reordena e remove");
    await w.say("no carrossel Combo da semana, tira o 3º slide");
    let p = (await w.post(w.ids.combo))!;
    check(w, `ficou com 2 slides (${p.takes.length})`, p.takes.length === 2 && !p.takes.some((t) => /Milkshake/.test(t.overlay)));
    await w.say("agora põe o 2º slide em primeiro");
    p = (await w.post(w.ids.combo))!;
    check(w, `batata em primeiro (${p.takes.map((t) => t.overlay).join(" / ")})`, /Batata/.test(p.takes[0]?.overlay ?? ""));
  });

  scenario("7 · muda o formato (confirma antes)", async () => {
    const w = await boot("7 · formato");
    const outs = await w.say("transforma o Smash duplo na chapa num carrossel");
    const errs = (await w.assistantMessages()).flatMap((m) => (m.toolCalls ?? []).filter((c) => c.status === "erro").map((c) => `${c.name}: ${c.resultSummary}`));
    check(w, `pede confirmação antes de gerar [${errs.join(" / ")}]`, hasCard(outs));
    check(w, "nada gerado antes do OK", (await w.jobs()).length === 0);
    check(w, "cartão diz que gera de novo com o mesmo tema", /carrossel/i.test(joined(outs)));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("8 · estilo visual", async () => {
    const w = await boot("8 · estilo");
    const outs = await w.say("deixa o carrossel Combo da semana com cara de cardápio de lousa");
    if (hasCard(outs)) await w.click(/Confirmar/);
    const p = (await w.post(w.ids.combo))!;
    check(w, `estilo quadro (${p.look?.id})`, p.look?.id === "quadro");
  });

  scenario("9a · refaz a cena 2 (confirma)", async () => {
    const w = await boot("9a · refaz a cena");
    const outs = await w.say("refaz a cena 2 do reel Bastidores da chapa");
    check(w, "pede confirmação (gasta orçamento)", hasCard(outs));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("9b · deixa mais curto (Reel)", async () => {
    const w = await boot("9b · mais curto");
    const before = (await w.post(w.ids.reel))!;
    const secs = (p: Doc<"posts">) => p.takes.reduce((s, t) => s + (t.end - t.start), 0);
    const outs = await w.say("deixa o reel Bastidores da chapa mais curto");
    if (hasCard(outs)) await w.click(/Confirmar/);
    const p = (await w.post(w.ids.reel))!;
    check(w, `vídeo mais curto (${secs(before)}s → ${secs(p)}s)`, secs(p) < secs(before));
    check(w, `vídeo velho descartado (${p.render.status})`, p.render.status !== "pronto");
  });

  scenario("10 · Ver prévia depois de editar", async () => {
    const w = await boot("10 · Ver prévia");
    await w.say("no carrossel Combo da semana, muda o texto do 3º slide para 'Shake de chocolate'");
    const outs = (await w.click(/pr[ée]via/i)) ?? (await w.say("me manda a prévia do Combo da semana"));
    check(w, `prévia mandada (${outs.map((o) => o.method).join(",")})`, outs.some((o) => /sendMediaGroup|sendPhoto|sendVideo/.test(o.method) || /pr[ée]via|montando/i.test(o.text)));
  });

  // ---------- Sequências ----------

  scenario("S1 · slide + hashtag + legenda curta + aprova", async () => {
    const w = await boot("S1 · encadeado num pedido só");
    const outs = await w.say(
      "no Combo da semana: muda o texto do 2º slide para 'Batata rústica', tira a hashtag #hamburguer, deixa a legenda mais curta e aprova",
    );
    const p = (await w.post(w.ids.combo))!;
    check(w, `slide 2 (${p.takes[1].overlay})`, /r[uú]stica/i.test(p.takes[1].overlay));
    check(w, `hashtag (${p.hashtags.join(" ")})`, !p.hashtags.includes("#hamburguer"));
    check(w, `legenda mais curta (${p.caption.length})`, p.caption.length < 82);
    check(w, `aprovar oferecido (${buttons(outs).join(" | ")})`, buttons(outs).some((b) => /Aprovar|Agendar|Publicar|Confirmar|sugerido/i.test(b)));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("S2 · título → hashtag → prévia → aprova", async () => {
    const w = await boot("S2 · várias mensagens");
    await w.say("muda o título do Smash duplo na chapa para Smash da casa");
    await w.say("agora põe a hashtag #smashburger");
    const p = (await w.post(w.ids.smashFoto))!;
    check(w, `título (${p.title})`, /Smash da casa/i.test(p.title));
    check(w, `hashtag (${p.hashtags.join(" ")})`, p.hashtags.includes("#smashburger"));
    const ok = await w.say("aprova");
    check(w, `aprovar oferecido (${buttons(ok).join(" | ")})`, buttons(ok).some((b) => /Publicar|Agendar|sugerido|Confirmar/i.test(b)));
  });

  scenario("S3 · agendado: edita e mantém o horário", async () => {
    const w = await boot("S3 · agendado");
    const before = (await w.post(w.ids.agendado))!;
    const outs = await w.say("na Noite do hambúrguer põe a hashtag #noitedohamburguer");
    if (hasCard(outs)) await w.click(/Confirmar/);
    const p = (await w.post(w.ids.agendado))!;
    check(w, `hashtag (${p.hashtags.join(" ")})`, p.hashtags.includes("#noitedohamburguer"));
    check(w, `continua agendado no mesmo horário (${p.status})`, p.status === "agendado" && p.scheduledFor === before.scheduledFor);
    check(w, "avisou que segue agendado", /agendad/i.test(w.textsSince(0)));
  });

  scenario("S4 · publicado: explica e oferece um novo", async () => {
    const w = await boot("S4 · publicado");
    await w.t.run((ctx) => ctx.db.patch(w.ids.brunchFoto, { status: "publicado", publishedAt: Date.now() - 3600000 }));
    const before = (await w.post(w.ids.brunchFoto))!;
    const outs = await w.say("muda o texto do post Brunch de domingo, põe a hashtag #brunch");
    const p = (await w.post(w.ids.brunchFoto))!;
    check(w, "não mexeu no publicado", JSON.stringify(p.hashtags) === JSON.stringify(before.hashtags));
    check(w, "explica a regra do Instagram", /Instagram/i.test(joined(outs)) && /legenda/i.test(joined(outs)));
    check(w, "oferece um novo", /novo/i.test(joined(outs)));
    check(w, "sem instrução interna", leakFree(outs));
  });

  scenario("L06 · reagendar não aprovado: um cartão de aprovar e agendar", async () => {
    const w = await boot("L06 · horário de post não aprovado");
    const outs = await w.say("quero mudar o horário do post Brunch de domingo para sexta às 20h");
    check(w, "sem instrução interna", leakFree(outs));
    const calls = (await w.assistantMessages()).flatMap((m) => (m.toolCalls ?? []).map((c) => `${c.name}(${c.args?.slice(0, 80)}) ${c.status}: ${c.resultSummary}`));
    check(w, `cartão de aprovar e agendar (${buttons(outs).join(" | ")}) [${calls.join(" / ")}]`, hasCard(outs) && /agendar/i.test(joined(outs)));
  });
});
