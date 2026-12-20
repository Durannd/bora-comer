// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Direção de arte no banco: criar sem IA, trocar com um toque, refazer pelo chat e quem pode mexer.
// Nenhuma chamada de rede: sem chave, a IA não é usada; com chave, a resposta vem de um JSON fixo.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { direcaoValida } from "../convex/lib/direcao";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

beforeEach(() => {
  vi.useFakeTimers();
  for (const k of ["GEMINI_API_KEY", "RENDER_API_URL", "RENDER_SECRET", "SHOTSTACK_API_KEY"]) vi.stubEnv(k, "");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("fora do ar", { status: 503 })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const negocio = (slug: string) =>
      ctx.db.insert("businesses", { slug, name: "Burger Real", niche: "hamburgueria", city: "Curitiba, PR", neighborhood: "Centro", latitude: -25.4, longitude: -49.2, audience: "", tone: "", menuHighlights: [], ctas: {}, goal: "", isDemo: false });
    const dono = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const outro = await ctx.db.insert("users", { email: "outro@exemplo.com" });
    const businessId = await negocio("real");
    const outroNegocio = await negocio("outro");
    await ctx.db.insert("memberships", { userId: dono, businessId, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: outro, businessId: outroNegocio, role: "dono", createdAt: now });
    const foto = (arquivo: string) =>
      ctx.db.insert("media", { businessId, filename: arquivo, kind: "image", contentType: "image/jpeg", publicPath: `/demo-media/${arquivo}`, status: "pronto", tags: [], description: "prato", createdAt: now });
    const [a, b, c] = [await foto("smash-crosta.jpg"), await foto("burger-duplo.jpg"), await foto("batata-rustica.jpg")];
    const post = (status: "aprovacao" | "publicado" | "agendado", format: "reel" | "foto" = "reel") =>
      ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Smash",
        format,
        hook: "O smash que estala",
        takes: [a, b, c].map((mediaId, i) => ({ mediaId, start: 0, end: 3, overlay: ["Crosta", "Queijo derretendo", "Batata"][i] })),
        caption: "Smash",
        hashtags: [],
        cta: { channel: "whatsapp", text: "Peça pelo WhatsApp" },
        audio: { kind: "original", name: "chapa" },
        scheduledFor: now + 86400000,
        rationale: "teste",
        status,
        render: { status: "pronto" },
        createdAt: now,
      });
    return { dono, outro, businessId, outroNegocio, novo: await post("aprovacao"), outroReel: await post("aprovacao"), publicado: await post("publicado"), foto: await post("aprovacao", "foto") };
  });
  const ler = (id: typeof ids.novo) => t.run(async (ctx) => (await ctx.db.get(id))!);
  return { t, ...ids, ler, comoDono: t.withIdentity({ subject: `${ids.dono}|s` }), comoOutro: t.withIdentity({ subject: `${ids.outro}|s` }) };
}

describe("direção de arte no post", () => {
  it("sem IA sai o padrão válido, com o assunto da foto, e o próximo Reel não repete o estilo", async () => {
    const { t, novo, outroReel, ler } = await setup();
    const um = await t.action(internal.direcao.criar, { postId: novo });
    const dois = await t.action(internal.direcao.criar, { postId: outroReel });
    const post = await ler(novo);
    const d = direcaoValida(post.direcao)!;
    expect(um?.por).toBe("padrao");
    expect(d.cenas[0].foco).toBeDefined();
    expect(post.render.status).toBe("preview");
    post.takes.forEach((x, i) => expect(x.end - x.start).toBeCloseTo(d.cenas[i].segundos, 2));
    expect(dois?.estilo).not.toBe(um?.estilo);
  });

  it("com música já casada na batida, a duração das cenas não muda", async () => {
    const { t, novo, ler } = await setup();
    await t.run(async (ctx) => {
      const p = (await ctx.db.get(novo))!;
      await ctx.db.patch(novo, { audio: { ...p.audio, beatSyncedFor: "faixa" } as never });
    });
    await t.action(internal.direcao.criar, { postId: novo });
    expect((await ler(novo)).takes.map((x) => x.end)).toEqual([3, 3, 3]);
  });

  it("três opções com motivo; o toque grava a mesma direção da prévia; tocar de novo faz outra versão", async () => {
    const { comoDono, comoOutro, novo, ler } = await setup();
    const opcoes = await comoDono.query(api.direcao.opcoes, { postId: novo });
    expect(opcoes).toHaveLength(3);
    expect(new Set(opcoes.map((o) => o.estilo)).size).toBe(3);
    expect(opcoes.every((o) => o.motivo && o.nome && !o.emUso)).toBe(true);
    const [escolhida] = opcoes;
    await comoDono.mutation(api.direcao.trocar, { postId: novo, estilo: escolhida.estilo });
    const antes = (await ler(novo)).direcao!;
    expect(antes.cenas.map((c) => c.layout)).toEqual(escolhida.direcao!.cenas.map((c) => c.layout));
    await comoDono.mutation(api.direcao.trocar, { postId: novo, estilo: escolhida.estilo });
    expect((await ler(novo)).direcao!.semente).not.toBe(antes.semente);
    await expect(comoOutro.mutation(api.direcao.trocar, { postId: novo, estilo: escolhida.estilo })).rejects.toThrow();
    await expect(comoOutro.query(api.direcao.opcoes, { postId: novo })).rejects.toThrow();
  });

  it("refazer pelo chat: a frase do dono escolhe, sem frase muda de estilo, e o post errado é recusado", async () => {
    const { t, businessId, outroNegocio, novo, publicado, foto, ler } = await setup();
    const a = await t.action(internal.direcao.refazerVideo, { businessId, postId: novo, pedido: "quero com cara de revista" });
    expect(a).toMatchObject({ ok: true, estilo: "revista", render: "previa" });
    const b = await t.action(internal.direcao.refazerVideo, { businessId, postId: novo });
    expect(b.ok && b.estilo).not.toBe("revista");
    const antes = (await ler(novo)).direcao;
    await t.action(internal.direcao.refazerVideo, { businessId, postId: novo, manter: true });
    expect((await ler(novo)).direcao).toEqual(antes);
    for (const [negocio, postId] of [[outroNegocio, novo], [businessId, publicado], [businessId, foto]] as const)
      expect((await t.action(internal.direcao.refazerVideo, { businessId: negocio, postId })).ok).toBe(false);
  });

  it("ajuste em palavras muda só o que foi pedido, no mesmo estilo e sem chamar a IA", async () => {
    const { t, businessId, novo, ler } = await setup();
    await t.run(async (ctx) => ctx.db.patch(novo, { hook: "Combo por R$ 39,90 só hoje" }));
    await t.action(internal.direcao.criar, { postId: novo, pedido: "estilo retrô" });
    const antes = direcaoValida((await ler(novo)).direcao)!;
    vi.stubEnv("GEMINI_API_KEY", "teste");
    const rede = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", rede);
    const r = await t.action(internal.direcao.refazerVideo, { businessId, postId: novo, pedido: "deixa o preço em amarelo" });
    expect(r).toMatchObject({ ok: true, estilo: "retro" });
    const depois = direcaoValida((await ler(novo)).direcao)!;
    expect(depois.destaquesGancho?.[0]).toMatchObject({ trecho: "R$ 39,90", cor: "#ffcf24" });
    expect(depois.cenas).toEqual(antes.cenas);
    expect(rede).not.toHaveBeenCalled();
  });

  it("resposta da IA vira direção; resposta inválida cai no padrão", async () => {
    const { t, novo } = await setup();
    vi.stubEnv("GEMINI_API_KEY", "teste");
    vi.useRealTimers();
    const responder = (corpo: unknown) =>
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(corpo) }] } }] }), { status: 200, headers: { "Content-Type": "application/json" } })));
    const cena = { layout: "close", enquadramento: "close", movimento: "aproxima", assunto: [100, 100, 900, 900] };
    responder({ estilo: "cinema", conceito: "O queijo como cena de filme", motivo: "Cinema valoriza o queijo derretendo.", fontes: "cormorant", cenas: [cena, cena, cena] });
    expect(await t.action(internal.direcao.criar, { postId: novo, pedido: "cara de cinema" })).toMatchObject({ estilo: "cinema", por: "ia", motivo: "Cinema valoriza o queijo derretendo." });
    responder({ qualquer: "coisa" });
    expect(await t.action(internal.direcao.criar, { postId: novo, pedido: "cara de cinema" })).toMatchObject({ estilo: "cinema", por: "padrao" });
  });
});
