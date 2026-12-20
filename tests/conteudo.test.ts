// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// O resultado de cada post da página vira achado específico, e o achado muda o próximo post. Páginas simuladas.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import {
  achadoTexto,
  analisarConteudo,
  medirPost,
  mediana,
  proximoPasso,
  vocabulario,
  type Conteudo,
  type PostRecente,
} from "../convex/lib/conteudo";
import { buildDossie, dossieToPrompt, pickFato } from "../convex/lib/dossie";
import { planFormat, varyFormat } from "../convex/lib/formatPlan";
import { plainReason } from "../convex/lib/postReason";
import schema from "../convex/schema";
import { confeitaria, igual, paginaNova, petShop, semAlcance, type Pagina } from "./fixtures/paginas";

const modules = import.meta.glob("../convex/**/*.ts");
const DAY = 86400000;

const conteudoDe = (p: Pagina): Conteudo => {
  const assuntos = vocabulario(p.vende);
  return { assuntos, posts: p.posts.map((x) => medirPost({ ...x, reacoes: x.curtidas + x.comentarios }, assuntos)) };
};
const analise = (p: Pagina) => analisarConteudo(conteudoDe(p), p.agora);
const dossie = (p: Pagina) =>
  buildDossie({
    now: p.agora,
    business: { name: p.nome },
    social: {
      at: p.agora,
      followers: 900,
      reach: 0,
      engaged: 0,
      accountInsightsOk: true,
      byFormat: p.medias.byFormat,
      byHour: p.medias.byHour,
      topMedia: p.medias.topMedia,
      conteudo: conteudoDe(p),
    },
    competitors: [],
    signals: [],
    trends: [],
    posts: [],
    links: [],
  });

describe("achados por conteúdo", () => {
  it("confeitaria: diz o produto, quantas vezes e em quantos posts", () => {
    const a = analise(confeitaria);
    expect(a.achados[0]).toMatchObject({ dimensao: "assunto", valor: "brownie", posts: 5 });
    expect(achadoTexto(a.achados[0])).toMatch(
      /^posts de brownie tiveram 2,\dx as curtidas e comentários de um post comum da página \(5 posts\)$/,
    );
  });

  it("pet shop: outro negócio, outros achados", () => {
    const textos = analise(petShop).achados.map(achadoTexto).join("\n");
    expect(textos).toContain("posts que começam com uma pergunta");
    expect(textos).not.toMatch(/brownie|bolo/);
    expect(analise(confeitaria).achados.map((a) => a.dimensao)).not.toContain("abertura");
  });

  it("página com 3 posts: nenhuma afirmação, e o texto diz que não dá para saber", () => {
    const d = dossie(paginaNova);
    expect(d.fatos).toEqual([]);
    expect(dossieToPrompt(d)).toMatch(/AINDA NÃO DÁ PARA SABER o que rende nesta página \(3 posts medidos/);
  });

  it("sem diferença clara entre os posts: diz isso em vez de achar vencedor", () => {
    const d = dossie(igual);
    expect(d.instagram?.analise?.basta).toBe(true);
    expect(d.fatos).toEqual([]);
    expect(dossieToPrompt(d)).toContain("nenhuma diferença clara entre os posts");
  });

  it("alcance ausente não vira zero: compara por curtidas e comentários e não cita alcance", () => {
    const d = dossie(semAlcance);
    expect(d.instagram?.analise?.formatos.every((f) => f.alcance === null)).toBe(true);
    expect(d.fatos.some((f) => f.sobre?.valor === "brownie")).toBe(true);
    expect(d.fatos.map((f) => f.texto).join()).not.toContain("alcance");
    expect(dossieToPrompt(d)).toContain("não cite alcance");
  });

  it("alcance conhecido em parte dos posts: só eles entram na conta do alcance", () => {
    const c = conteudoDe(confeitaria);
    const fotos = c.posts.filter((p) => p.format === "foto");
    const so = { ...c, posts: c.posts.map((p) => (p.id === fotos[0].id ? { ...p, alcance: undefined } : p)) };
    const esperado = mediana(fotos.slice(1).map((p) => p.alcance!));
    expect(analisarConteudo(so, confeitaria.agora).formatos.find((f) => f.format === "foto")?.alcance).toBe(esperado);
  });

  it("um post que viralizou não faz o assunto nem o formato dele vencer", () => {
    const viral: Pagina = { ...igual, posts: igual.posts.map((p, i) => (i === 0 ? { ...p, curtidas: 9000, alcance: 90000 } : p)) };
    const d = dossie(viral);
    expect(d.fatos).toEqual([]);
    expect(d.instagram?.melhorFormato).toBeNull();
  });

  it("post de ontem ainda está recebendo curtidas: fica fora da conta", () => {
    const c = conteudoDe(confeitaria);
    const novo = { ...c.posts[0], id: "novo", at: confeitaria.agora - DAY, reacoes: 0 };
    expect(analisarConteudo({ ...c, posts: [novo, ...c.posts] }, confeitaria.agora).medidos).toBe(analise(confeitaria).medidos);
  });

  it("posts sem padrão nenhum raramente rendem achado", () => {
    let h = 7;
    const r = () => (h = (h * 48271) % 2147483647) / 2147483647;
    const assuntos = vocabulario(confeitaria.vende);
    let com = 0;
    for (let k = 0; k < 300; k++) {
      const posts = Array.from({ length: 25 }, (_, i) =>
        medirPost(
          {
            id: String(i),
            at: confeitaria.agora - (3 + r() * 60) * DAY,
            format: "foto",
            reacoes: Math.round(40 * Math.exp((r() + r() + r() - 1.5) * 1.5)),
            legenda: `${assuntos[Math.floor(r() * assuntos.length)]}${r() < 0.4 ? "?" : "."}`,
          },
          assuntos,
        ),
      );
      if (analisarConteudo({ assuntos, posts }, confeitaria.agora).achados.length) com++;
    }
    expect(com / 300).toBeLessThan(0.15);
  });
});

describe("o que fazer no próximo post", () => {
  const post = (texto: string, format: PostRecente["format"] = "foto"): PostRecente => ({ texto, gancho: texto, format });
  const passo = (recentes: PostRecente[], over: Partial<Parameters<typeof proximoPasso>[0]> = {}) =>
    proximoPasso({ analise: analise(confeitaria), recentes, livre: true, serve: () => true, ...over });

  it("repete o assunto que rende, mas não em seguida", () => {
    expect(passo([]).assunto).toMatchObject({ nome: "brownie", teste: false });
    for (const recentes of [[post("Brownie hoje")], [post("Bolo"), post("Brownie hoje")]]) {
      expect(passo(recentes).assunto?.nome).not.toBe("brownie");
      expect(passo(recentes).assunto?.teste).toBe(true);
    }
    expect(passo([post("Bolo"), post("Torta"), post("Brownie")]).assunto?.nome).toBe("brownie");
  });

  it("pouco dado: testa um assunto que tem foto e ainda não saiu nos últimos posts", () => {
    const a = analise(paginaNova);
    const livre = passo([], { analise: a, serve: (x) => x !== "pulseira de couro" });
    expect(livre.assunto?.teste).toBe(true);
    expect(livre.assunto?.nome).not.toBe("pulseira de couro");
    expect(passo([post(livre.assunto!.nome)], { analise: a }).assunto?.nome).not.toBe(livre.assunto!.nome);
    expect(passo([], { analise: a, serve: () => false }).assunto).toBeUndefined();
  });

  it("com pedido da pessoa, não escolhe nem desaconselha assunto", () => {
    const p = passo([], { livre: false });
    expect(p.assunto).toBeUndefined();
    expect(p.notas.join()).not.toMatch(/Assunto|Evite/);
  });

  it("dois posts no mesmo formato: o terceiro varia, dentro do que a biblioteca permite", () => {
    const p = passo([post("a", "carrossel"), post("b", "carrossel")]);
    expect(p.formatoCansado).toBe("carrossel");
    const plano = {
      ...planFormat({
        origin: "manual",
        businessGoal: "reputacao",
        media: [
          { kind: "image", own: true },
          { kind: "image", own: true },
        ],
        weekFormats: [],
      }),
    };
    expect(plano.format).toBe("carrossel");
    expect(varyFormat(plano, p.formatoCansado, [], 2).format).toBe("foto");
    expect(varyFormat(plano, undefined, [], 2)).toBe(plano);
  });
});

describe("motivo do post", () => {
  const sabado = Date.parse("2026-12-19T19:00:00-03:00");
  const com = (dado: string, over = {}) => plainReason({ format: "foto", scheduledFor: sabado, rationaleData: { dado }, ...over });

  it("uma frase simples, com o produto e o tamanho da amostra", () => {
    expect(com(achadoTexto({ dimensao: "assunto", valor: "brownie", posts: 4, razao: 2.3 }))).toBe(
      "Seus posts de brownie costumam receber 2,3 vezes as curtidas e comentários de um post comum seu (4 posts).",
    );
    expect(com("ainda não dá para saber se torta de limão agrada na sua página (1 post medido)")).toBe(
      "Você tem poucos posts sobre torta de limão. Este é um teste para ver se o seu público gosta.",
    );
  });

  it("dia ou horário só vale se o post ainda sai nele", () => {
    const dia = achadoTexto({ dimensao: "dia", valor: "no sábado", posts: 4, razao: 1.6 });
    expect(com(dia)).toBe("Seus posts publicados no sábado costumam receber mais curtidas e comentários que um post comum seu (4 posts).");
    expect(com(dia, { scheduledFor: sabado + DAY })).toBeNull();
  });

  it("o fato escolhido pela IA precisa combinar com o post", () => {
    const d = dossie(confeitaria);
    const i = d.fatos.findIndex((f) => f.sobre?.valor === "brownie");
    const medir = (legenda: string) => medirPost({ id: "", at: sabado, format: "foto", reacoes: 0, legenda }, ["brownie"]);
    expect(pickFato(d, i, undefined, medir("Brownie quentinho."))?.texto).toContain("brownie");
    expect(pickFato(d, i, undefined, medir("Bolo de cenoura."))?.texto ?? "").not.toContain("brownie");
  });
});

describe("ponta a ponta: do Instagram ao próximo post", () => {
  let prompts: string[] = [];
  let pedidos: string[] = [];
  const roteiro = (assunto: string) => ({
    title: assunto,
    format: "foto",
    hook: `${assunto} na mesa`,
    takes: [{ media: 0, start: 0, end: 3, overlay: assunto }],
    caption: `${assunto} na mesa. Chama no WhatsApp!`,
    hashtags: [],
    ctaChannel: "whatsapp",
    ctaText: "Chama no WhatsApp",
    audioKind: "original",
    audioName: "cozinha",
    rationale: "Combina com a página.",
    principios: [],
    dadoIndice: -1,
    metaAfetada: "engajamento",
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(confeitaria.agora);
    process.env.GEMINI_API_KEY = "teste";
    prompts = [];
    pedidos = [];
  });
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const responder = (script: Record<string, unknown>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          systemInstruction?: { parts: Array<{ text: string }> };
          contents?: Array<{ parts: Array<{ text?: string }> }>;
        };
        const system = body.systemInstruction?.parts.map((p) => p.text).join(" ") ?? "";
        const nina = system.includes("social media sênior");
        if (nina) {
          prompts.push(system);
          pedidos.push(body.contents?.[0]?.parts[0]?.text ?? "");
        }
        return Response.json({
          candidates: [
            { content: { role: "model", parts: [{ text: JSON.stringify(nina ? script : { nada: true }) }] }, finishReason: "STOP" },
          ],
        });
      }),
    );

  async function setup(p: Pagina) {
    const t = convexTest(schema, modules);
    const businessId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("businesses", {
        name: p.nome,
        slug: "pagina",
        niche: p.ramo,
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: -25.4,
        longitude: -49.2,
        audience: "",
        tone: "",
        menuHighlights: p.vende,
        ctas: { whatsapp: "+55 41 99999-0000" },
        goal: "",
        isDemo: false,
      });
      for (const item of p.vende)
        await ctx.db.insert("media", {
          businessId: id,
          filename: `${item}.jpg`,
          contentType: "image/jpeg",
          kind: "image",
          status: "pronto",
          description: item,
          tags: [],
          dishes: [item],
          publicPath: `/${item}.jpg`,
          quality: 8,
          createdAt: p.agora - DAY,
          foco: { x: 0, y: 0, w: 1, h: 1 },
          rosto: null,
        });
      return id;
    });
    return { t, businessId };
  }
  type T = Awaited<ReturnType<typeof setup>>["t"];
  const ler = (t: T, businessId: Id<"businesses">, p: Pagina) =>
    t.mutation(internal.instagram.saveSnapshot, {
      businessId,
      snapshot: {
        followers: 900,
        reach: 0,
        engaged: 0,
        interactions: 0,
        accountInsightsOk: true,
        mediaAnalyzed: p.posts.length,
        ...p.medias,
      },
      mediaMetrics: [],
      mediaBasic: p.posts.map((x) => ({ id: x.id, likes: x.curtidas, comments: x.comentarios })),
      lidos: p.posts.map((x) => ({
        id: x.id,
        at: x.at,
        format: x.format,
        legenda: x.legenda,
        reacoes: x.curtidas + x.comentarios,
        ...(x.alcance ? { alcance: x.alcance } : {}),
      })),
    });

  it("sem pedido: o assunto, a foto e o motivo saem do que rendeu nesta página", async () => {
    const { t, businessId } = await setup(confeitaria);
    await ler(t, businessId, confeitaria);
    responder(roteiro("Brownie"));
    const postId = await t.action(internal.nina.generate, { businessId });
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    const pedido = JSON.parse(pedidos[0]) as { brief: string; biblioteca: Array<{ descricao: string }> };
    expect(pedido.brief).toBe("Brownie");
    expect(pedido.biblioteca[0].descricao).toContain("brownie");
    expect(prompts[0]).toContain("O QUE OS NÚMEROS DESTA PÁGINA PEDEM");
    expect(plainReason(post)).toMatch(/^Seus posts de brownie costumam receber/);
  });

  it("pedido da pessoa manda sobre o achado", async () => {
    const { t, businessId } = await setup(confeitaria);
    await ler(t, businessId, confeitaria);
    responder({ ...roteiro("Torta de limão"), temaAtendido: true });
    const postId = await t.action(internal.nina.generate, { businessId, brief: "torta de limão", format: "foto" });
    const post = (await t.run((ctx) => ctx.db.get(postId)))!;
    expect(JSON.parse(pedidos[0]).brief).toBe("torta de limão");
    expect(prompts[0]).not.toContain("Assunto deste post:");
    expect(post.format).toBe("foto");
    expect(post.rationaleData?.dado ?? "").not.toContain("brownie");
  });

  it("post feito pelo Ravi volta como aprendizado, mesmo depois de sair da lista do Instagram", async () => {
    const { t, businessId } = await setup(confeitaria);
    const outro = await t.run(async (ctx) => {
      const media = (await ctx.db.query("media").collect()).find((m) => m.dishes?.[0] === "torta de limão")!;
      const base = {
        origin: "manual" as const,
        title: "Torta de limão",
        format: "foto" as const,
        hook: "Azedinha?",
        takes: [{ mediaId: media._id, start: 0, end: 3, overlay: "" }],
        caption: "Feita hoje.",
        hashtags: [],
        cta: { channel: "whatsapp", text: "Chama" },
        audio: { kind: "original" as const, name: "" },
        rationale: "",
        status: "publicado" as const,
        render: { status: "preview" as const },
      };
      const at = confeitaria.agora - 10 * DAY;
      await ctx.db.insert("posts", {
        ...base,
        businessId,
        igMediaId: "do-ravi",
        publishedAt: at,
        scheduledFor: at,
        createdAt: at,
        igBasic: { likes: 70, comments: 5, collectedAt: at },
      });
      const { _id, _creationTime, ...b } = (await ctx.db.get(businessId))!;
      (void _id, void _creationTime);
      const id = await ctx.db.insert("businesses", { ...b, name: "Outro", slug: "outro", menuHighlights: ["vela"] });
      return id;
    });
    await ler(t, businessId, confeitaria);
    await ler(t, businessId, confeitaria);
    await ler(t, outro, paginaNova);
    const leituras = await t.run((ctx) =>
      ctx.db
        .query("socialSnapshots")
        .withIndex("by_business", (q) => q.eq("businessId", businessId))
        .collect(),
    );
    // Só a leitura mais nova guarda o post a post.
    expect(leituras.map((l) => Boolean(l.conteudo))).toEqual([false, true]);
    expect(leituras[1].conteudo?.posts.find((p) => p.id === "do-ravi")).toMatchObject({
      ravi: true,
      reacoes: 75,
      pergunta: true,
      gente: false,
      assuntos: expect.arrayContaining(["torta de limão"]),
    });
    const d = await t.query(internal.dossie.get, { businessId });
    expect(d.texto).toContain('RESULTADO DOS ÚLTIMOS POSTS QUE VOCÊ FEZ: "Torta de limão"');
    const doOutro = await t.query(internal.dossie.get, { businessId: outro });
    expect(doOutro.texto).not.toMatch(/brownie|limão/);
  });
});
