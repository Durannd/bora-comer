// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Janela única de posts: fazer com as fotos escolhidas, apagar e desfazer, sem cruzar de negócio.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { formatoDe } from "../convex/lib/firstPostText";
import { autoFix } from "../convex/lib/photoFix";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const conta = async (name: string) => {
      const user = await ctx.db.insert("users", { email: `${name}@exemplo.com` });
      const biz = await ctx.db.insert("businesses", {
        slug: name, name, niche: "doceria", city: "Curitiba, PR", neighborhood: "", latitude: 0, longitude: 0,
        audience: "", tone: "Simples", menuHighlights: [], ctas: {}, goal: "", isDemo: false,
      });
      await ctx.db.insert("memberships", { userId: user, businessId: biz, role: "dono", createdAt: 1 });
      return { user, biz };
    };
    const ana = await conta("ana");
    const bia = await conta("bia");
    const foto = (description: string) =>
      ctx.db.insert("media", { businessId: ana.biz, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status: "pronto", description, tags: [], dishes: [], quality: 8, scenes: [], createdAt: 1 });
    return { ana, bia, f1: await foto("bolo"), f2: await foto("brigadeiro") };
  });
  const as = (id: Id<"users">) => t.withIdentity({ subject: `${id}|sessao` });
  const asAna = as(ids.ana.user);
  const fazer = (mediaIds: Id<"media">[]) => asAna.action(api.firstPost.createFromMedia, { businessId: ids.ana.biz, mediaIds });
  const ler = (id: Id<"posts">) => t.run((ctx) => ctx.db.get(id));
  const lista = async () => (await asAna.query(api.posts.list, { businessId: ids.ana.biz })).map((p) => p._id);
  return { t, ...ids, asAna, asBia: as(ids.bia.user), fazer, ler, lista };
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const k of ["GEMINI_API_KEY", "GEMINI_VERTEX_KEY"]) vi.stubEnv(k, "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("fazer um post com as fotos escolhidas", () => {
  it("o formato sai do que foi escolhido", () => {
    expect(formatoDe(["image"])).toBe("foto");
    expect(formatoDe(["image", "image"])).toBe("carrossel");
    expect(formatoDe(["image", "video"])).toBe("reel");
  });
  it("usa só as fotos escolhidas e recusa lista vazia ou foto de outro negócio", async () => {
    const s = await setup();
    const post = (await s.ler(await s.fazer([s.f2])))!;
    expect(post.takes.map((t) => t.mediaId)).toEqual([s.f2]);
    await expect(s.fazer([])).rejects.toThrow(/pelo menos uma/);
    await expect(s.asBia.action(api.firstPost.createFromMedia, { businessId: s.bia.biz, mediaIds: [s.f1] })).rejects.toThrow(/não encontrado/);
  });
});

describe("apagar e desfazer", () => {
  it("sugestão sai da lista e volta esperando", async () => {
    const s = await setup();
    const postId = await s.fazer([s.f1]);
    await s.asAna.mutation(api.posts.apagar, { postId });
    expect((await s.ler(postId))!.status).toBe("rejeitado");
    await s.asAna.mutation(api.posts.desfazerApagar, { postId });
    expect((await s.ler(postId))!.status).toBe("aprovacao");
  });
  it("agendado apagado não sai mais, e desfazer não devolve para a agenda", async () => {
    const s = await setup();
    const postId = await s.fazer([s.f1]);
    await s.t.run((ctx) => ctx.db.patch(postId, { status: "agendado" }));
    await s.asAna.mutation(api.posts.apagar, { postId });
    expect((await s.ler(postId))!.status).toBe("rejeitado");
    await s.asAna.mutation(api.posts.desfazerApagar, { postId });
    expect((await s.ler(postId))!.status).toBe("aprovacao");
  });
  it("publicado some da lista mas continua publicado; saindo agora não dá", async () => {
    const s = await setup();
    const postId = await s.fazer([s.f1]);
    await s.t.run((ctx) => ctx.db.patch(postId, { status: "publicando" }));
    await expect(s.asAna.mutation(api.posts.apagar, { postId })).rejects.toThrow(/indo para o Instagram/);
    await s.t.run((ctx) => ctx.db.patch(postId, { status: "publicado", publishedAt: 1 }));
    await s.asAna.mutation(api.posts.apagar, { postId });
    expect((await s.ler(postId))!.status).toBe("publicado");
    expect(await s.lista()).not.toContain(postId);
    await s.asAna.mutation(api.posts.desfazerApagar, { postId });
    expect(await s.lista()).toContain(postId);
  });
  it("outro negócio não apaga", async () => {
    const s = await setup();
    const postId = await s.fazer([s.f1]);
    await expect(s.asBia.mutation(api.posts.apagar, { postId })).rejects.toThrow(/não encontrado/);
  });
});

describe("deixar a foto mais bonita", () => {
  it("o post recebe a versão escolhida (fundo trocado), e versão de outra foto é recusada", async () => {
    const s = await setup();
    const postId = await s.fazer([s.f1]);
    const versaoDe = (origem: Id<"media">) =>
      s.t.run(async (ctx) => {
        const { _id, _creationTime, ...m } = (await ctx.db.get(origem))!;
        return ctx.db.insert("media", { ...m, derivation: "melhorada_ia", enhancement: "fundo_ia", sourceMediaId: _id, createdAt: _creationTime });
      });
    const versao = await versaoDe(s.f1);
    await s.asAna.action(api.imageAi.enhance, { mediaId: s.f1, postId, take: 0, versao });
    expect((await s.ler(postId))!.takes[0].mediaId).toBe(versao);
    const outro = await s.fazer([s.f1]);
    await expect(s.asAna.action(api.imageAi.enhance, { mediaId: s.f1, postId: outro, take: 0, versao: await versaoDe(s.f2) })).rejects.toThrow(/não encontrado/);
  });
  it("abre o canto escuro mais do que o claro, sem tingir o que é cinza", () => {
    const w = 120, h = 60;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // As duas pontas (preto e branco) já estão na foto: o ajuste geral não tem o que esticar.
        const v = y < 3 ? (x % 2) * 255 : (x < w / 2 ? 45 : 190) + ((x * 7 + y * 13) % 20);
        data.set([v, v, v, 255], (y * w + x) * 4);
      }
    const { image } = autoFix({ data, width: w, height: h });
    const media = (img: Uint8ClampedArray, de: number, ate: number) => {
      let s = 0, n = 0;
      for (let y = 10; y < h - 10; y++) for (let x = de; x < ate; x++, n++) s += img[(y * w + x) * 4];
      return s / n;
    };
    expect(media(image.data, 5, 40) / media(data, 5, 40)).toBeGreaterThan(media(image.data, 80, 115) / media(data, 80, 115));
    for (let p = 0; p < w * h; p += 97) expect(image.data[p * 4] - image.data[p * 4 + 2]).toBe(0);
  });
});
