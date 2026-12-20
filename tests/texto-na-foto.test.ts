// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Mudar o texto tocando na foto: onde fica o alvo, como a frase nova cabe e o que o servidor grava.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { areaDaLetra, comTexto, encaixar, podeMexer, textoDoCampo, textoNoPonto, type Alvo } from "../components/studio/konva/texto-editavel";
import type { TextMetrics } from "../components/studio/konva/slide-stage";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import { deriveSlides, isText, LINE_HEIGHT, textLayer, wrapLines, type TextLayer } from "../convex/lib/slides";
import schema from "../convex/schema";

const W = 1080;
const H = 1350;
/** Letra de mentira: cada caractere tem 0,55 do tamanho. */
const medir = (l: TextLayer): TextMetrics => {
  const px = l.size * W;
  const boxW = (l.maxWidth ?? 0.84) * W;
  const lines = wrapLines(l.text, boxW, (s) => s.length * px * 0.55).map((text) => ({ text, width: text.length * px * 0.55 }));
  return { boxW, height: l.estilo ? l.estilo.h * H : lines.length * px * LINE_HEIGHT, padX: 0, fontSize: px, lines };
};
const titulo = (text: string, patch: Partial<TextLayer> = {}) => textLayer(text, { role: "titulo", size: 0.09, y: 0.7, ...patch }, "t");

describe("alvo do toque", () => {
  it("o retângulo da letra segue o alinhamento e fica dentro da caixa", () => {
    const l = (align: TextLayer["align"]) => areaDaLetra(medir(textLayer("Oi", { align, size: 0.1 })), { align });
    expect(l("left").x).toBe(0);
    expect(l("right").x).toBeCloseTo(0.84 * W - l("right").w);
    expect(l("center").x).toBeCloseTo((0.84 * W - l("center").w) / 2);
  });

  it("vale o texto mais perto do dedo, também no girado; um dentro do outro, o menor", () => {
    const alvo = (id: string, cx: number, cy: number, w: number, h: number, giro = 0): Alvo => ({ id, cx, cy, w, h, giro, letra: { x: 0, y: 0, w, h } });
    const alvos = [alvo("grande", 500, 500, 600, 400), alvo("pequeno", 500, 500, 100, 50), alvo("de-pe", 100, 1000, 400, 40, 90)];
    expect(textoNoPonto(alvos, 500, 500)).toBe("pequeno");
    expect(textoNoPonto(alvos, 300, 400)).toBe("grande");
    expect(textoNoPonto(alvos, 100, 1180)).toBe("de-pe");
    expect(textoNoPonto([], 1, 1)).toBeNull();
  });

  it("número da foto não é texto para corrigir, e a quebra automática não aparece no campo", () => {
    expect(podeMexer(textLayer("2/5"))).toBe(false);
    expect(podeMexer(textLayer("02", { role: "numero" }))).toBe(false);
    expect(podeMexer(textLayer("Só hoje"))).toBe(true);
    expect(textoDoCampo(titulo("O segredo\nda casa"))).toBe("O segredo da casa");
    expect(textoDoCampo(textLayer("um\ndois"))).toBe("um\ndois");
  });
});

describe("a frase nova no lugar da antiga", () => {
  const por = (camada: TextLayer, texto: string, origem?: TextLayer) => encaixar({ camada, texto, origem, medir, W, H });

  it("trocar uma palavra mantém o tamanho e o número de linhas", () => {
    const r = por(titulo("O segredo\nda casa"), "O segredo da mesa");
    expect(r).toMatchObject({ cabe: true, camada: { size: 0.09 } });
    expect(r.camada.text.split("\n")).toHaveLength(2);
  });

  it("frase longa encolhe, continua na foto e, encurtada na mesma visita, volta ao tamanho de antes", () => {
    const antes = titulo("O segredo\nda casa");
    const longa = por(antes, "O segredo da nossa costela assada por doze horas no forno a lenha da praça do centro");
    expect(longa.cabe).toBe(true);
    expect(longa.camada.size).toBeLessThan(0.09);
    const m = medir(longa.camada);
    expect(Math.max(...m.lines.map((l) => l.width))).toBeLessThanOrEqual(m.boxW);
    expect(longa.camada.y * H + m.height / 2).toBeLessThanOrEqual(H + 1);
    expect(por(longa.camada, "O segredo da mesa", antes).camada.size).toBe(0.09);
  });

  it("o que não cabe legível é recusado", () => {
    expect(por(textLayer("Oi", { y: 0.97, size: 0.04 }), "palavra ".repeat(27)).cabe).toBe(false);
    const estilo = { familia: "Anton", peso: 400, h: 0.05 };
    expect(por(titulo("Oi", { estilo }), "Olá").cabe).toBe(true);
  });

  it("a quebra feita à mão fica", () => {
    expect(por(titulo("Oi"), "Pão\nquente").camada.text).toBe("Pão\nquente");
  });

  it("destaque que ainda está na frase continua; o que saiu some", () => {
    const l = titulo("O segredo da casa", { realces: [{ trecho: "segredo", modo: "placa" }] });
    expect(por(l, "O grande segredo da casa").camada.realces).toEqual([{ trecho: "segredo", modo: "placa" }]);
    expect(por(l, "A costela da casa").camada).not.toHaveProperty("realces");
  });
});

describe("gravar", () => {
  const modules = import.meta.glob("../convex/**/*.ts");
  async function setup(patch: Partial<Doc<"posts">> = {}) {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const casa = async (nome: string) => {
        const user = await ctx.db.insert("users", { email: `${nome}@exemplo.com` });
        const biz = await ctx.db.insert("businesses", {
          slug: nome, name: nome, niche: "doceria", city: "Curitiba, PR", neighborhood: "", latitude: 0, longitude: 0,
          audience: "", tone: "Simples", menuHighlights: [], ctas: {}, goal: "", isDemo: false,
        });
        await ctx.db.insert("memberships", { userId: user, businessId: biz, role: "dono", createdAt: 1 });
        return { user, biz };
      };
      const [ana, bia] = [await casa("ana"), await casa("bia")];
      const media = await ctx.db.insert("media", { businessId: ana.biz, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", description: "bolo", tags: [], dishes: [], quality: 8, scenes: [], createdAt: 1 });
      return { ana, bia, media };
    });
    const as = (id: Id<"users">) => t.withIdentity({ subject: `${id}|sessao` });
    const asAna = as(ids.ana.user);
    const postId = await asAna.action(api.firstPost.createFromPhoto, { businessId: ids.ana.biz, mediaId: ids.media });
    await t.run((ctx) => ctx.db.patch(postId, { slides: undefined, hook: "Bolo de hoje", ...patch }));
    const ler = async () => (await t.run((ctx) => ctx.db.get(postId)))!;
    const { slides, aspect } = deriveSlides(await ler());
    const alvo = slides[0].layers.find(isText)!;
    return { t, postId, asAna, asBia: as(ids.bia.user), ler, slides, aspect, alvo };
  }
  const enviar = (s: Awaited<ReturnType<typeof setup>>, nova: TextLayer | null) => ({ postId: s.postId, aspect: s.aspect, slides: comTexto(s.slides, 0, s.alvo.id, nova) as NonNullable<Doc<"posts">["slides"]> });

  it("post sem desenho gravado: o desenho e o texto novo entram juntos, e a imagem velha sai", async () => {
    const s = await setup();
    const velha = await s.t.run((ctx) => ctx.storage.store(new Blob(["x"])));
    await s.t.run((ctx) => ctx.db.patch(s.postId, { slideImages: [velha] }));
    await s.asAna.mutation(api.posts.saveSlides, enviar(s, { ...s.alvo, text: "Bolo de amanhã" }));
    const post = await s.ler();
    expect(post.slides![0].layers.filter(isText)[0].text).toBe("Bolo de amanhã");
    expect(post.slideImages).toBeUndefined();
    expect(await s.t.run((ctx) => ctx.storage.getUrl(velha))).toBeNull();
  });

  it("tirar o texto deixa só a foto", async () => {
    const s = await setup();
    await s.asAna.mutation(api.posts.saveSlides, enviar(s, null));
    expect((await s.ler()).slides![0].layers.filter(isText)).toHaveLength(0);
  });

  it("mudar a frase que travou o post tira o aviso antigo; sem mudar, ele fica", async () => {
    const s = await setup({ hook: "Hoje tem 30% de desconto em tudo" });
    expect(await s.asAna.mutation(api.firstPost.checkText, { postId: s.postId })).toBe(false);
    const travado = (await s.ler()).publishBlock;
    await s.t.run((ctx) => ctx.db.patch(s.postId, { hook: "Bolo", slides: s.slides as NonNullable<Doc<"posts">["slides"]>, aspect: s.aspect }));
    await s.asAna.mutation(api.firstPost.checkText, { postId: s.postId });
    await s.asAna.mutation(api.posts.saveSlides, enviar(s, s.alvo));
    expect(travado && (await s.ler()).publishBlock).toBeTruthy();
    await s.asAna.mutation(api.posts.saveSlides, enviar(s, { ...s.alvo, text: "Bolo de hoje" }));
    expect((await s.ler()).publishBlock).toBeUndefined();
  });

  it("outro negócio e post já aprovado são recusados", async () => {
    const s = await setup();
    const nova = { ...s.alvo, text: "Outro" };
    await expect(s.asBia.mutation(api.posts.saveSlides, enviar(s, nova))).rejects.toThrow(/não encontrado/);
    await s.t.run((ctx) => ctx.db.patch(s.postId, { status: "agendado" }));
    await expect(s.asAna.mutation(api.posts.saveSlides, enviar(s, nova))).rejects.toThrow(/aguardando aprovação/);
  });
});
