// @vitest-environment edge-runtime
// Cascata do Assistente ponta a ponta (banco de teste, Gemini roteirizado): pergunta frequente sem IA, IA fora do
// ar (402), ferramentas sob demanda com a saída para a lista completa, papel conferido na execução e a chave.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { toolsFor } from "../convex/lib/copilot";
import { ABRIR_MAIS } from "../convex/lib/ferramentasSobDemanda";
import { bootWorld, type ScriptTurn } from "./eval/harness";

const call = (name: string, args: Record<string, unknown> = {}) => ({ functionCall: { name, args } });
const nomes = (body: unknown) => ((body as { tools: Array<{ functionDeclarations: Array<{ name: string }> }> }).tools[0].functionDeclarations ?? []).map((d) => d.name);

async function mundo(nome: string) {
  const script: ScriptTurn[] = [];
  const w = await bootWorld(nome, { script });
  const as = w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` });
  const ask = async (q: string) => {
    await as.mutation(api.copilot.send, { businessId: w.ids.business, text: q });
    await w.drain();
    return (await w.assistantMessages()).at(-1)!;
  };
  return { w, script, ask };
}

describe("cascata do Assistente", () => {
  let logs: string[] = [];
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "chave-de-teste";
    logs = [];
    vi.spyOn(console, "log").mockImplementation((...a) => void logs.push(a.join(" ")));
  });
  afterEach(() => {
    delete process.env.COPILOTO_CASCATA;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const medida = () => logs.filter((l) => l.startsWith("copilot.medida")).at(-1) ?? "";

  it("perguntas frequentes são respondidas com o dado do banco, sem nenhuma chamada à IA", async () => {
    const { w, script, ask } = await mundo("cascata-atalho");
    const nunca = vi.fn(() => [{ text: "não devia" }]);
    script.push(nunca, nunca, nunca, nunca, nunca, nunca);
    const esperando = (await w.t.run((ctx) => ctx.db.query("posts").collect())).filter((p) => p.status === "aprovacao" && p.businessId === w.ids.business);
    const fila = await ask("o que tem pra aprovar?");
    expect(fila.status).toBe("ok");
    expect(fila.content).toContain(`${esperando.length} post`);
    expect(fila.pendingAction).toBeUndefined();
    expect((await ask("Quando sai o próximo post?")).content).toMatch(/agendado/);
    expect((await ask("como foi a semana?")).content).toMatch(/Nos últimos 7 dias[\s\S]*Posts publicados/);
    expect((await ask("avaliações sem resposta")).content).toMatch(/avaliaç/);
    expect((await ask("o que eu faço hoje?")).content).toMatch(/pendente/);
    expect((await ask("o que você sabe fazer?")).content).toMatch(/Fazer e mudar posts/);
    expect(nunca).not.toHaveBeenCalled();
    expect(medida()).toBe("copilot.medida degrau=atalho atalho=ajuda abriu=0 voltas=0 entrada=0 cache=0 saida=0");
  });

  it("IA sem crédito (402): pedido livre avisa com clareza e o atalho continua respondendo", async () => {
    const { ask } = await mundo("cascata-402");
    const antes = globalThis.fetch;
    vi.stubGlobal("fetch", (async (u: string, i?: RequestInit) =>
      String(u).includes("generativelanguage") ? Response.json({ error: { code: 402, message: "Your prepayment credits are depleted." } }, { status: 402 }) : antes(u, i)) as typeof fetch);
    const livre = await ask("bola uma campanha diferente para o bairro");
    expect(livre.status).toBe("erro");
    expect(livre.content).toMatch(/serviço de IA está indisponível[\s\S]*botões de aprovar[\s\S]*como foi a semana/);
    expect(livre.content).not.toMatch(/402|credit/i);
    const ok = await ask("como foi a semana?");
    expect(ok.status).toBe("ok");
    expect(ok.content).toMatch(/Nos últimos 7 dias/);
  });

  it("negação e ação parecidas com atalho vão ao modelo e não mudam nada sozinhas", async () => {
    const { w, script, ask } = await mundo("cascata-negacao");
    const foto = async () => (await w.t.run((ctx) => ctx.db.query("posts").collect())).map((p) => `${p._id}:${p.status}`).sort();
    const antes = await foto();
    for (const q of ["não publica o próximo post", "não tem avaliação nova, né?", "não quero aprovar ainda"]) {
      const modelo = vi.fn(() => [{ text: "Certo, não mexo em nada." }]);
      script.push(modelo);
      const r = await ask(q);
      expect(modelo, q).toHaveBeenCalled();
      expect(r.pendingAction, q).toBeUndefined();
      script.length = 0;
    }
    expect(await foto()).toEqual(antes);
  });

  it("modo grupos: manda a lista curta; se o modelo pede mais, a volta seguinte leva a completa", async () => {
    process.env.COPILOTO_CASCATA = "grupos";
    const { script, ask } = await mundo("cascata-grupos");
    const listas: string[][] = [];
    script.push(
      (b) => (listas.push(nomes(b)), [call(ABRIR_MAIS)]),
      (b) => (listas.push(nomes(b)), [call("equipe")]),
      () => [{ text: "Sua equipe está aí." }],
    );
    const r = await ask("quais avaliações falam da entrega?");
    expect(listas[0]).toContain("buscar_avaliacoes");
    expect(listas[0]).not.toContain("equipe");
    expect(listas[1]).toEqual(toolsFor("equipe").map((t) => t.name));
    expect(r.toolCalls?.map((c) => c.name)).toEqual(["equipe"]);
    expect(medida()).toMatch(/degrau=grupo grupo=avaliacoes abriu=1 voltas=3/);
  });

  it("modo grupos: ação que muda dado continua virando cartão, e a lista curta não dá permissão", async () => {
    process.env.COPILOTO_CASCATA = "grupos";
    const { w, script, ask } = await mundo("cascata-papel");
    script.push(() => [call("aprovar_post", { post_id: w.ids.smashFoto })], () => [{ text: "Posso aprovar?" }]);
    const dono = await ask("aprova o post do smash duplo");
    expect(dono.pendingAction?.tool).toBe("aprovar_post");
    await w.t.run(async (ctx) => {
      for (const m of await ctx.db.query("memberships").collect()) if (m.userId === w.ids.demoUser) await ctx.db.patch(m._id, { role: "operacao" });
    });
    script.length = 0;
    script.push(() => [call("publicar_agora", { post_id: w.ids.smashFoto })], () => [{ text: "Seu papel não permite." }]);
    const caixa = await ask("publica agora o post do smash");
    expect(caixa.pendingAction).toBeUndefined();
    expect(caixa.toolCalls?.[0]).toMatchObject({ name: "publicar_agora", status: "erro" });
  });

  it("chave em off: volta ao comportamento anterior (tudo ao modelo, lista completa)", async () => {
    process.env.COPILOTO_CASCATA = "off";
    const { script, ask } = await mundo("cascata-off");
    const listas: string[][] = [];
    script.push((b) => (listas.push(nomes(b)), [call("posts_e_metricas")]), () => [{ text: "Tudo certo na semana." }]);
    await ask("como foi a semana?");
    expect(listas[0]).toEqual(toolsFor("equipe").map((t) => t.name));
  });
});
