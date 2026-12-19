// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Primeiro post no backend: usa a foto escolhida, pergunta da promessa fica gravada e nada cruza de negócio.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = async (email: string) => ctx.db.insert("users", { email });
    const biz = async (name: string, userId: Id<"users">) => {
      const id = await ctx.db.insert("businesses", {
        slug: name, name, niche: "doceria", city: "Curitiba, PR", neighborhood: "", latitude: 0, longitude: 0,
        audience: "", tone: "Simples", menuHighlights: [], ctas: {}, goal: "", isDemo: false,
      });
      await ctx.db.insert("memberships", { userId, businessId: id, role: "dono", createdAt: 1 });
      return id;
    };
    const ana = await user("ana@exemplo.com");
    const bia = await user("bia@exemplo.com");
    const anaBiz = await biz("ana", ana);
    const biaBiz = await biz("bia", bia);
    const photo = (businessId: Id<"businesses">, description: string, status: "pronto" | "pendente" = "pronto") =>
      ctx.db.insert("media", { businessId, filename: "a.jpg", contentType: "image/jpeg", kind: "image", status, description, tags: [], dishes: [], quality: 8, scenes: [], createdAt: 1 });
    return { ana, bia, anaBiz, biaBiz, best: await photo(anaBiz, "bolo de cenoura"), chosen: await photo(anaBiz, "brigadeiro"), pending: await photo(anaBiz, "x", "pendente") };
  });
  const as = (id: Id<"users">) => t.withIdentity({ subject: `${id}|sessao` });
  return { t, ...ids, asAna: as(ids.ana), asBia: as(ids.bia) };
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const k of ["GEMINI_API_KEY", "GEMINI_VERTEX_KEY"]) vi.stubEnv(k, "");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("primeiro post", () => {
  it("sem IA ainda sai um post de foto, com a foto escolhida e sem frase quebrada por falta de bairro", async () => {
    const s = await setup();
    const postId = await s.asAna.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.chosen });
    const post = (await s.t.run((ctx) => ctx.db.get(postId)))!;
    expect(post.format).toBe("foto");
    expect(post.status).toBe("aprovacao");
    expect(post.takes.map((x) => x.mediaId)).toEqual([s.chosen]);
    expect(post.caption).toContain("em Curitiba.");
    expect(post.hashtags).not.toContain("#");
  });

  it("foto que ainda está sendo lida e foto de outro negócio são recusadas sem criar post", async () => {
    const s = await setup();
    await expect(s.asAna.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.pending })).rejects.toThrow(/ainda não está pronta/);
    await expect(s.asBia.action(api.firstPost.createFromPhoto, { businessId: s.biaBiz, mediaId: s.chosen })).rejects.toThrow(/não encontrado/);
    await expect(s.asBia.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.chosen })).rejects.toThrow(/Sem acesso/);
    expect(await s.t.run((ctx) => ctx.db.query("posts").collect())).toHaveLength(0);
  });

  it("promessa fora do cadastro fica gravada para a tela perguntar; sem ela, segue", async () => {
    const s = await setup();
    const postId = await s.asAna.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.chosen });
    expect(await s.asAna.mutation(api.firstPost.checkText, { postId })).toBe(true);
    await s.t.run((ctx) => ctx.db.patch(postId, { caption: "Hoje tem 30% de desconto em tudo." }));
    expect(await s.asAna.mutation(api.firstPost.checkText, { postId })).toBe(false);
    expect((await s.t.run((ctx) => ctx.db.get(postId)))!.publishBlock?.terms?.[0].sentence).toContain("30%");
    await expect(s.asBia.mutation(api.firstPost.checkText, { postId })).rejects.toThrow(/não encontrado/);
  });

  it("'Quero mudar' sem IA avisa e deixa o post como estava", async () => {
    const s = await setup();
    const postId = await s.asAna.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.chosen });
    const before = (await s.t.run((ctx) => ctx.db.get(postId)))!.caption;
    await expect(s.asAna.action(api.firstPost.requestChange, { postId, pedido: "tire o WhatsApp" })).rejects.toThrow(/continua como estava/);
    expect((await s.t.run((ctx) => ctx.db.get(postId)))!.caption).toBe(before);
    await expect(s.asBia.action(api.firstPost.requestChange, { postId, pedido: "x" })).rejects.toThrow(/não encontrado/);
  });

  it("'Quero mudar' troca só o que a IA mudou", async () => {
    const s = await setup();
    const postId = await s.asAna.action(api.firstPost.createFromPhoto, { businessId: s.anaBiz, mediaId: s.chosen });
    const hook = (await s.t.run((ctx) => ctx.db.get(postId)))!.hook;
    vi.stubEnv("GEMINI_API_KEY", "teste");
    const reply = { pecas: [{ id: "legenda", text: "Brigadeiro por encomenda." }, { id: "gancho", text: hook }], hashtags: ["#doces"] };
    const gemini = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] })));
    await s.asAna.action(api.firstPost.requestChange, { postId, pedido: "fale de encomenda e use a hashtag doces" });
    gemini.mockRestore();
    const post = (await s.t.run((ctx) => ctx.db.get(postId)))!;
    expect([post.caption, post.hook, post.hashtags]).toEqual(["Brigadeiro por encomenda.", hook, ["#doces"]]);
  });
});
