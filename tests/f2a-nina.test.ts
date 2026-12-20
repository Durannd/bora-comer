// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// F2a · regressões da Nina (convex-test, Gemini simulado): L04 (promessa não cadastrada inventada na
// geração) e L01 (tema pedido sem mídia nem item do cardápio).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { inventedPromises } from "../convex/lib/guards";
import { profileTextOf } from "../convex/lib/instagram";
import { deterministicCheck, guardProfileOf, strictFindings, stripBlocked } from "../convex/lib/promiseGuard";
import { ratioLabel, stripFactRefs } from "../convex/lib/dossie";
import { mentionsTheme, themeAskText, themeWords } from "../convex/lib/theme";

const modules = import.meta.glob("../convex/**/*.ts");

const GOAL = "Aumentar pedidos diretos pelo WhatsApp (sem comissão) e subir a nota do iFood para 4,5";
const PROFILE = guardProfileOf(
  { goal: GOAL, ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/" } },
  [{ kind: "oferta", text: "Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp" }],
);

describe("régua estrita da geração (L04)", () => {
  const caption = "Smash duplo saindo da chapa. Peça direto no WhatsApp, sem taxa e sem comissão! Bora?";

  it("o objetivo 'sem comissão' liberava o 'sem taxa' no servidor, mas a tela acusava", () => {
    expect(deterministicCheck(caption, PROFILE).filter((f) => f.verdict === "inventada")).toEqual([]);
    expect(inventedPromises(caption, `${GOAL} ${JSON.stringify(PROFILE.ctas)} ${PROFILE.offers[0]}`)).toEqual(["sem taxa"]);
  });

  it("a régua estrita pega a frase e o corte deixa o texto sem o aviso da tela", () => {
    const found = strictFindings(caption, PROFILE);
    expect(found.map((f) => f.sentence)).toEqual(["Peça direto no WhatsApp, sem taxa e sem comissão!"]);
    const [fixed] = stripBlocked([{ id: "legenda", text: caption }], found);
    expect(fixed.text).toBe("Smash duplo saindo da chapa. Bora?");
    expect(strictFindings(fixed.text, PROFILE)).toEqual([]);
  });

  it("a oferta cadastrada continua podendo ser citada", () => {
    expect(strictFindings("Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp.", PROFILE)).toEqual([]);
  });
});

describe("porquê legível (L04)", () => {
  it("sem citação vazia nem razão absurda", () => {
    expect(stripFactRefs("O post ataca o gap, como aponta “[3]”.")).toBe("O post ataca o gap.");
    expect(ratioLabel(106)).toBe("mais de 10");
    expect(ratioLabel(2.14)).toBe("2,1");
  });
});

// ---------- Ponta a ponta: a Nina com o modelo simulado ----------

type GeminiBody = { systemInstruction?: { parts?: Array<{ text?: string }> } };
const sys = (init?: RequestInit) => {
  try {
    return ((JSON.parse(String(init?.body ?? "{}")) as GeminiBody).systemInstruction?.parts ?? []).map((p) => p.text ?? "").join(" ");
  } catch {
    return "";
  }
};
const reply = (obj: unknown) => Response.json({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(obj) }] }, finishReason: "STOP" }] });

let prompts: string[] = [];
function mockGemini(script: Record<string, unknown>) {
  prompts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://generativelanguage.googleapis.com/")) return new Response("fora", { status: 404 });
      const s = sys(init);
      prompts.push(s);
      if (s.includes("social media sênior")) return reply(script);
      // Juiz e reescrita sem resposta útil: vale a regra determinística (o pior caso).
      return reply({ nada: true });
    }),
  );
}

async function world() {
  const t = convexTest(schema, modules);
  const businessId: Id<"businesses"> = await t.run(async (ctx) => {
    const { seedDemo } = await import("../convex/seed");
    const id = await seedDemo(ctx);
    // A análise da mídia da demo roda agendada: aqui ela já vem pronta (sem corrida com o agendador).
    for (const m of await ctx.db
      .query("media")
      .withIndex("by_business", (q) => q.eq("businessId", id))
      .collect())
      await ctx.db.patch(m._id, { status: "pronto" });
    return id;
  });
  return { t, businessId };
}

async function comPersonagemAtivo(t: Awaited<ReturnType<typeof world>>["t"], businessId: Id<"businesses">, ligado: boolean) {
  await t.run(async (ctx) => {
    await ctx.db.patch(businessId, { features: { personagem: ligado } });
    await ctx.db.insert("characters", { businessId, config: { name: "Seu Bora" }, active: true, updatedAt: 1 });
  });
}

const SCRIPT = {
  title: "Smash da casa",
  format: "foto",
  hook: "Smash duplo na chapa",
  takes: [{ media: 0, start: 0, end: 3, overlay: "Smash duplo" }],
  caption: "Smash duplo saindo da chapa agora. Peça direto no WhatsApp, sem taxa e sem comissão! Bora?",
  hashtags: ["#curitiba"],
  ctaChannel: "whatsapp",
  ctaText: "Peça sem taxa no WhatsApp",
  audioKind: "original",
  audioName: "chapa",
  rationale: "Smash é o mais pedido.",
  principios: [],
  dadoIndice: -1,
  metaAfetada: "engajamento",
};

describe("Nina na geração (convex-test)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "teste";
  });
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
    vi.unstubAllGlobals();
  });

  it("L04: post novo não sai com promessa não cadastrada (nem na legenda nem no CTA)", async () => {
    mockGemini(SCRIPT);
    const { t, businessId } = await world();
    const postId = await t.action(internal.nina.generate, { businessId, brief: "smash duplo" });
    const { post, profile } = await t.run(async (ctx) => {
      const business = (await ctx.db.get(businessId))!;
      const knowledge = await ctx.db
        .query("knowledge")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect();
      return { post: (await ctx.db.get(postId))!, profile: profileTextOf(business, knowledge) };
    });
    expect(inventedPromises([post.caption, post.hook, post.cta.text].join(" "), profile)).toEqual([]);
    expect(post.caption).toContain("Smash duplo saindo da chapa agora.");
    expect(post.rationale).not.toMatch(/não está nas ofertas/);
    // O prompt já diz quais são as únicas ofertas.
    expect(prompts.find((p) => p.includes("social media sênior"))).toMatch(/OFERTAS VIGENTES[\s\S]*Terça do smash/);
  });

  it("L01: pediu pão de queijo e veio Terça do Smash → não entrega; pergunta (foto ou outro tema)", async () => {
    mockGemini({ ...SCRIPT, title: "Terça do Smash no Bora Comer", caption: "Terça do smash com pão de batata e queijo cheddar. Chama no WhatsApp!", temaAtendido: true });
    const { t, businessId } = await world();
    await expect(t.action(internal.nina.generate, { businessId, brief: "quero um post do pão de queijo" })).rejects.toThrow(
      /Não achei foto nem item do cardápio de pão de queijo[\s\S]*mandar uma foto[\s\S]*outro assunto/,
    );
    const posts = await t.run((ctx) => ctx.db.query("posts").collect());
    expect(posts.filter((p) => p.title === "Terça do Smash no Bora Comer")).toEqual([]);
    expect(prompts.find((p) => p.includes("social media sênior"))).toMatch(/TEMA PEDIDO PELO DONO \(manda\): "quero um post do pão de queijo"/);
  });

  it("L01: o modelo diz que não há mídia do tema → pergunta", async () => {
    mockGemini({ ...SCRIPT, temaAtendido: false });
    const { t, businessId } = await world();
    await expect(t.action(internal.nina.generate, { businessId, brief: "post da coxinha" })).rejects.toThrow(/coxinha/);
  });

  it("F13: Reel com o personagem 4 apresentando o Bora Comer não vira tema nem pede foto do personagem", async () => {
    // Pior caso de produção: o modelo diz que não achou mídia "do tema".
    mockGemini({ ...SCRIPT, format: "reel", caption: "Bora conhecer a casa? Chama no WhatsApp!", ctaText: "Chama no WhatsApp", temaAtendido: false });
    const { t, businessId } = await world();
    await comPersonagemAtivo(t, businessId, true);
    const postId = await t.action(internal.nina.generate, {
      businessId,
      brief: "Reel com o personagem 4 apresentando o Bora Comer (formato pedido: reel; com o personagem da marca do Estúdio aparecendo)",
      format: "reel",
      withCharacter: true,
    });
    const post = await t.run(async (ctx) => (await ctx.db.get(postId))!);
    expect(post.format).toBe("reel");
    const nina = prompts.find((p) => p.includes("social media sênior"));
    expect(nina).toMatch(/PERSONAGEM DA MARCA[\s\S]*NUNCA procure foto dele/);
    expect(nina).not.toMatch(/TEMA PEDIDO PELO DONO/);
    expect(post.characterScript).toBeDefined();
  });

  it("personagem desligado: Reel novo sai sem ele, sem voz e sem gastar prompt, mesmo com um ativo", async () => {
    mockGemini({ ...SCRIPT, format: "reel", caption: "Smash duplo na chapa. Chama no WhatsApp!", ctaText: "Chama no WhatsApp", temaAtendido: true });
    const { t, businessId } = await world();
    await comPersonagemAtivo(t, businessId, false);
    const postId = await t.action(internal.nina.generate, { businessId, brief: "smash duplo", format: "reel" });
    const post = await t.run(async (ctx) => (await ctx.db.get(postId))!);
    expect(post.format).toBe("reel");
    expect(post.characterScript).toBeUndefined();
    expect(prompts.join("\n")).not.toMatch(/personagem/i);
    expect(vi.mocked(fetch).mock.calls.some(([u]) => /interactions|tts/.test(String(u)))).toBe(false);
    expect(await t.action(internal.render.narrateReel, { postId })).toMatchObject({ ok: false, reason: expect.stringMatching(/não tenho personagem/) });
  });

  it("personagem desligado: pedido dirigido é recusado com a frase simples, sem criar post", async () => {
    mockGemini({ ...SCRIPT, format: "reel" });
    const { t, businessId } = await world();
    const total = () => t.run(async (ctx) => (await ctx.db.query("posts").collect()).length);
    const antes = await total();
    await expect(t.action(internal.nina.generate, { businessId, withCharacter: true })).rejects.toThrow(
      "Por enquanto não tenho personagem nos vídeos. Posso fazer o Reel com as suas fotos.",
    );
    expect(await total()).toBe(antes);
    expect(prompts).toEqual([]);
  });

  it("L01: tema atendido segue normal", async () => {
    mockGemini({ ...SCRIPT, caption: "Smash duplo saindo da chapa agora. Chama no WhatsApp!", ctaText: "Chama no WhatsApp", temaAtendido: true });
    const { t, businessId } = await world();
    const postId = await t.action(internal.nina.generate, { businessId, brief: "smash duplo" });
    expect(postId).toBeTruthy();
  });
});

describe("tema pedido (puro, L01)", () => {
  it("pão de queijo não é 'pão de batata… queijo cheddar'", () => {
    expect(themeWords("quero um post do pão de queijo (formato pedido: reel)")).toEqual(["pao", "queijo"]);
    expect(mentionsTheme("Terça do smash com pão de batata e queijo cheddar", "pão de queijo")).toBe(false);
    // Intenção de campanha não é o assunto: "promoção de terça do smash" fala do smash.
    expect(themeWords("promoção de terça do smash")).toEqual(["smash"]);
    expect(mentionsTheme("Terça do Smash: o duplo que estala", "promoção de terça do smash")).toBe(true);
    expect(mentionsTheme("Pão de queijo quentinho saindo agora", "quero um post do pão de queijo")).toBe(true);
    expect(mentionsTheme("Nossos smashes na chapa", "post do smash")).toBe(true);
    expect(themeWords("faz um post bonito pra sexta")).toEqual([]);
    // Nome genérico do item é opcional: "hambúrguer de costela" ≈ "burger de costela".
    expect(mentionsTheme("Burger de costela desfiada com rúcula", "quero um post do hambúrguer de costela")).toBe(true);
    expect(mentionsTheme("Smash duplo na chapa", "quero um post do hambúrguer de costela")).toBe(false);
    expect(mentionsTheme("Noite de tecnologia lotou o salão", "noite de tecnologia no salão com as fotos do evento")).toBe(true);
  });

  it("a pergunta cita o assunto e as duas saídas", () => {
    expect(themeAskText("quero um post do pão de queijo")).toBe(
      "Não achei foto nem item do cardápio de pão de queijo na biblioteca, então não vou trocar por outro tema. Quer mandar uma foto de pão de queijo (Posts → Fotos e vídeos) ou prefere outro assunto?",
    );
  });
});
