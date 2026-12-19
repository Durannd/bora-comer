// @vitest-environment edge-runtime
// Story avulso com o MODELO REAL no pipeline do Telegram: o pedido como a pessoa escreve tem que virar story (nunca
// post, nunca "não consigo"). Não roda no `npm test`. O texto da arte também é real com EVAL_REAL_AGENTS=1:
//   GEMINI_API_KEY=... EVAL_REAL=1 EVAL_REAL_AGENTS=1 npx vitest run tests/eval/story-avulso.eval.test.ts
import { appendFileSync } from "node:fs";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Doc } from "../../convex/_generated/dataModel";
import { bootWorld, EVAL_REAL, usage, type Out, type World } from "./harness";

const REAL = process.env.EVAL_REAL_AGENTS === "1";
const results: Array<{ scenario: string; check: string; ok: boolean }> = [];
const transcripts: string[] = [];
let current: World | null = null;
function check(w: World, label: string, ok: boolean) {
  results.push({ scenario: w.name, check: label, ok });
  expect.soft(ok, `${w.name}: ${label}`).toBe(true);
}
const juntos = (outs: Out[]) => outs.map((o) => o.text).join("\n");
const NEGA = /n[aã]o (consigo|faço|posso|sei)[^.]{0,40}(story|storie)|story sozinho|quer que eu (crie|faça) um (rascunho|post)/i;

async function boot(name: string): Promise<World> {
  const w = (current = await bootWorld(name));
  // Na demo quem entra pela conta de visita tem o papel "equipe", que aprova.
  await w.t.run(async (ctx) => {
    const m = await ctx.db.query("memberships").withIndex("by_business_user", (q) => q.eq("businessId", w.ids.business).eq("userId", w.ids.guest)).unique();
    await ctx.db.patch(m!._id, { role: "equipe" });
  });
  return w;
}
const historias = (w: World): Promise<Doc<"stories">[]> => w.t.run((ctx) => ctx.db.query("stories").collect());
async function ultimo(w: World) {
  const s = (await historias(w)).at(-1);
  w.log.push(`  ◆ story: ${s ? `${s.etapa} v${s.versao} "${s.frase ?? ""}" / "${s.apoio ?? ""}" [${s.titulo}] pedido="${s.pedido}" ${s.erro ?? ""}` : "nenhum"}`);
  return s;
}
/** Pediu, virou story e nada mais. */
async function virou(w: World, outs: Out[]) {
  const s = await ultimo(w);
  check(w, "criou um story", (await historias(w)).length === 1);
  check(w, "não nega nem oferece post", !NEGA.test(juntos(outs)));
  check(w, "nenhum post pedido no lugar", (await w.jobs()).length === 0);
  return s;
}
const comPrevia = (outs: Out[]) => outs.some((o) => /^\[(foto|vídeo)\]/.test(o.text) && o.buttons.map((b) => b.text).join("|") === "Pode|Quero mudar|Cancelar");

(EVAL_REAL ? describe : describe.skip)("story avulso (modelo real)", () => {
  afterEach(() => {
    if (current) transcripts.push(current.transcript());
    current = null;
    vi.unstubAllGlobals();
  });
  afterAll(() => {
    const failed = results.filter((r) => !r.ok);
    const report = [
      `# Story avulso · ${new Date().toISOString()}`,
      `Chamadas: copiloto ${usage.copilot}, agentes ${usage.agents}, bloqueadas ${usage.blocked}`,
      `Checagens: ${results.length - failed.length}/${results.length} ok`,
      ...failed.map((r) => `- FALHOU · ${r.scenario}: ${r.check}`),
      "",
      ...transcripts,
    ].join("\n");
    console.log(report);
    if (process.env.EVAL_REPORT) appendFileSync(process.env.EVAL_REPORT, `${report}\n\n`);
  });

  for (const texto of ["posta um storie", "posta um story", "faz um storys do smash pra mim", "bota uma coisa no stori hj", "quero um story bem bonito, so com a foto sem nada escrito"])
    it(texto, { timeout: 120_000 }, async () => {
      const w = await boot(texto);
      const outs = await w.say(texto);
      const s = await virou(w, outs);
      check(w, "chegou a prévia com os três botões", comPrevia(outs));
      if (/sem nada escrito/.test(texto)) check(w, "sem texto na arte", !s?.frase && s?.semTexto === true);
      else if (REAL) check(w, "a arte tem texto", Boolean(s?.frase));
      if (/smash/.test(texto)) check(w, "fala do smash", /smash|burger|hamb/i.test(`${s?.titulo} ${s?.frase} ${s?.apoio}`));
    });

  it("foto com legenda: põe no story", { timeout: 120_000 }, async () => {
    const w = await boot("foto + põe no story");
    const outs = await w.photo("põe no story");
    const s = await virou(w, outs);
    const nova = await w.t.run(async (ctx) => (await ctx.db.query("media").collect()).at(-1)!);
    check(w, "usa a foto mandada", s?.mediaId === nova._id);
  });

  it("foto sem legenda e depois 'coloca essa no story'", { timeout: 120_000 }, async () => {
    const w = await boot("foto, depois story");
    await w.photo();
    const outs = await w.say("coloca essa no story");
    const s = await virou(w, outs);
    const nova = await w.t.run(async (ctx) => (await ctx.db.query("media").collect()).at(-1)!);
    check(w, "usa a foto mandada", s?.mediaId === nova._id);
  });

  it("foto com 'posta nos meus stories hoje'", { timeout: 120_000 }, async () => {
    const w = await boot("foto + stories hoje");
    const s = await virou(w, await w.photo("posta nos meus stories hj, milkshake novo"));
    const nova = await w.t.run(async (ctx) => (await ctx.db.query("media").collect()).at(-1)!);
    check(w, "usa a foto mandada", s?.mediaId === nova._id);
    if (REAL) check(w, "fala do milkshake", /milk/i.test(`${s?.frase} ${s?.apoio}`));
  });

  it("vídeo com legenda: põe no story", { timeout: 120_000 }, async () => {
    const w = await boot("vídeo + põe no story");
    const s = await virou(w, await w.video("põe no story"));
    check(w, "é vídeo", s?.etapa === "falhou" || Boolean(s?.video));
  });

  it("promoção de hoje sem dizer qual", { timeout: 120_000 }, async () => {
    const w = await boot("promoção de hoje");
    await w.t.run(async (ctx) => {
      for (const k of await ctx.db.query("knowledge").collect()) if (k.kind === "oferta") await ctx.db.delete(k._id);
    });
    const outs = await w.say("faz um story da promoção de hoje");
    check(w, "pergunta qual é", /qual (é|e) a promo/i.test(juntos(outs)) && (await historias(w)).length === 0);
    const depois = await w.say("smash duplo por 29,90 so hoje");
    const s = await ultimo(w);
    check(w, "com a resposta, faz o story", Boolean(s));
    check(w, "chegou a prévia", comPrevia(depois));
    if (REAL) check(w, "a promoção está na arte", /29,90/.test(`${s?.frase} ${s?.apoio}`) && /smash/i.test(`${s?.frase} ${s?.apoio}`));
  });

  it("post já publicado no story", { timeout: 120_000 }, async () => {
    const w = await boot("post no story");
    const id = await w.t.run(async (ctx) => {
      const p = (await ctx.db.get(w.ids.brunchFoto))!;
      const media = (await ctx.db.query("media").collect()).find((m) => m.kind === "image")!;
      const { _id, _creationTime, ...rest } = p;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...rest, title: "Milkshake de doce de leite", caption: "Milkshake de doce de leite, cremoso.", status: "publicado", publishMode: "instagram", publishedAt: Date.now() - 3600000, slides: [{ mediaId: media._id, layers: [] }], aspect: "4:5", slideImages: [await ctx.storage.store(new Blob(["x"], { type: "image/jpeg" }))] });
    });
    const s = await virou(w, await w.say("põe o post do milkshake no story"));
    check(w, "é o post certo", s?.postId === id);
  });

  it("mudar, marcar hora e aprovar conversando", { timeout: 200_000 }, async () => {
    const w = await boot("conversa inteira");
    await w.say("faz um story do smash");
    await w.say("muda o texto pra Sexta é dia de smash");
    let s = await ultimo(w);
    check(w, "texto do dono na arte", s?.frase === "Sexta é dia de smash" && s.versao === 2);
    await w.click(/^Quero mudar$/);
    await w.say("troca a foto");
    s = await ultimo(w);
    check(w, "refez a arte", s?.versao === 3 || s?.versao === 4);
    check(w, "o texto continuou", s?.frase === "Sexta é dia de smash");
    const ok = await w.say("pode, amanhã às 18h");
    s = await ultimo(w);
    check(w, "aprovado para amanhã 18h", s?.etapa === "aprovado" && new Date(s.story!.at!).toISOString().slice(11, 16) === "21:00");
    check(w, "diz quando sai", /amanh|18(h|:00)/i.test(juntos(ok)));
    await w.say("cancela esse story");
    s = await ultimo(w);
    check(w, "cancelado", s?.etapa === "cancelado");
  });

  it("post continua sendo post", { timeout: 120_000 }, async () => {
    const w = await boot("post não vira story");
    await w.say("faz um post do brunch");
    check(w, "nenhum story", (await historias(w)).length === 0);
  });
});
