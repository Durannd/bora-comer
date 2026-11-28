// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Biblioteca por visitante (demo pública): o que um convidado sobe/cria só aparece para ele; a mídia da
// equipe/seed aparece para todos. Também: plano ↔ OS com os mesmos passos e o "Fazer por mim" marcando o passo.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { visibleToViewer } from "../convex/lib/tenancy";
import { GUEST_UPLOAD_CAP } from "../convex/media";

const modules = import.meta.glob("../convex/**/*.ts");

const ENV = { ...process.env };
beforeEach(() => {
  process.env.DEMO_DAILY_BUDGET_UNITS = "500";
});
afterEach(() => {
  process.env = { ...ENV };
});

const base = {
  niche: "hamburgueria",
  city: "Curitiba, PR",
  neighborhood: "Mercês",
  latitude: 0,
  longitude: 0,
  audience: "",
  tone: "",
  menuHighlights: [],
  ctas: {},
  goal: "",
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const guestA = await ctx.db.insert("users", { isAnonymous: true });
    const guestB = await ctx.db.insert("users", { isAnonymous: true });
    const demo = await ctx.db.insert("businesses", { ...base, slug: "bora-comer", name: "Bora Comer", isDemo: true });
    await ctx.db.insert("memberships", { userId: guestA, businessId: demo, role: "convidado", createdAt: now });
    await ctx.db.insert("memberships", { userId: guestB, businessId: demo, role: "convidado", createdAt: now });
    // Mídia da equipe (sem dono): todo mundo vê.
    const team = await ctx.db.insert("media", {
      businessId: demo,
      filename: "chapa.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const fileA = await ctx.storage.store(new Blob(["a"], { type: "image/jpeg" }));
    const fileB = await ctx.storage.store(new Blob(["b"], { type: "image/jpeg" }));
    return { guestA, guestB, demo, team, fileA, fileB };
  });
  const as = (u: Id<"users">) => t.withIdentity({ subject: `${u}|s` });
  return { t, ids, a: as(ids.guestA), b: as(ids.guestB) };
}

const postArgs = (businessId: Id<"businesses">, mediaId: Id<"media">) => ({
  businessId,
  origin: "manual" as const,
  title: "Post",
  format: "foto" as const,
  hook: "gancho",
  takes: [{ mediaId, start: 0, end: 1, overlay: "" }],
  caption: "legenda",
  hashtags: [],
  cta: { channel: "whatsapp", text: "Peça" },
  audio: { kind: "original" as const, name: "som" },
  scheduledFor: Date.now() + 86400000,
  rationale: "",
});

describe("regra de visibilidade", () => {
  it("sem dono → todos; com dono → só ele; sem viewer → só as sem dono", () => {
    const a = "a" as Id<"users">;
    const b = "b" as Id<"users">;
    expect(visibleToViewer(undefined, a)).toBe(true);
    expect(visibleToViewer(undefined, null)).toBe(true);
    expect(visibleToViewer(a, a)).toBe(true);
    expect(visibleToViewer(a, b)).toBe(false);
    expect(visibleToViewer(a, null)).toBe(false);
    expect(visibleToViewer(a, undefined)).toBe(false);
  });
});

describe("biblioteca por visitante", () => {
  it("o convidado A não vê a foto do convidado B (lista, contagem e reanálise)", async () => {
    const { t, ids, a, b } = await setup();
    const mediaB = await b.mutation(api.media.create, {
      businessId: ids.demo,
      storageId: ids.fileB,
      filename: "b.jpg",
      contentType: "image/jpeg",
    });
    const listA = await a.query(api.media.list, { businessId: ids.demo });
    expect(listA.map((m) => m._id)).toEqual([ids.team]);
    const listB = await b.query(api.media.list, { businessId: ids.demo });
    expect(listB.map((m) => m._id).sort()).toEqual([ids.team, mediaB].sort());
    expect((await a.query(api.media.count, { businessId: ids.demo })).total).toBe(1);
    expect((await b.query(api.media.count, { businessId: ids.demo })).guestUploadsLeft).toBe(GUEST_UPLOAD_CAP - 1);
    await expect(a.mutation(api.media.reanalyze, { mediaId: mediaB })).rejects.toThrow(/não encontrado/);
    // O mesmo arquivo de B não "vira" mídia de A.
    await expect(
      a.mutation(api.media.create, { businessId: ids.demo, storageId: ids.fileB, filename: "x.jpg", contentType: "image/jpeg" }),
    ).rejects.toThrow(/não encontrado/);
    // Agentes sem identidade (cron/scheduler) só usam a mídia compartilhada; com o usuário, a dele também.
    const shared = await t.query(internal.media.libraryFor, { businessId: ids.demo });
    expect(shared.map((m) => m._id)).toEqual([ids.team]);
    const forB = await t.query(internal.media.libraryFor, { businessId: ids.demo, userId: ids.guestB });
    expect(forB).toHaveLength(2);
    const forA = await t.query(internal.media.libraryFor, { businessId: ids.demo, userId: ids.guestA });
    expect(forA.map((m) => m._id)).toEqual([ids.team]);
  });

  it(`cada convidado sobe no máximo ${GUEST_UPLOAD_CAP} arquivos na demo`, async () => {
    const { t, ids, a, b } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < GUEST_UPLOAD_CAP; i++)
        await ctx.db.insert("media", {
          businessId: ids.demo,
          filename: `${i}.jpg`,
          contentType: "image/jpeg",
          kind: "image",
          status: "pronto",
          createdAt: Date.now(),
          uploaderUserId: ids.guestA,
        });
    });
    await expect(a.mutation(api.media.generateUploadUrl, {})).rejects.toThrow(/até 10 fotos/);
    await expect(
      a.mutation(api.media.create, { businessId: ids.demo, storageId: ids.fileA, filename: "a.jpg", contentType: "image/jpeg" }),
    ).rejects.toThrow(/até 10 fotos/);
    // O teto é por visitante: B ainda sobe.
    expect(typeof (await b.mutation(api.media.generateUploadUrl, {}))).toBe("string");
  });

  it("post criado pelo convidado A só aparece para A (e B não mexe nele)", async () => {
    const { t, ids, a, b } = await setup();
    // A identidade de quem pediu atravessa action → mutation interna: o post nasce com dono.
    const postA = await a.mutation(internal.posts.insert, postArgs(ids.demo, ids.team));
    const row = await t.run((ctx) => ctx.db.get(postA));
    expect(row?.createdByUserId).toBe(ids.guestA);
    // Sem identidade (scheduler) e sem dono explícito: post compartilhado.
    const shared = await t.mutation(internal.posts.insert, postArgs(ids.demo, ids.team));
    expect((await t.run((ctx) => ctx.db.get(shared)))?.createdByUserId).toBeUndefined();

    expect((await a.query(api.posts.list, { businessId: ids.demo })).map((p) => p._id).sort()).toEqual([postA, shared].sort());
    expect((await b.query(api.posts.list, { businessId: ids.demo })).map((p) => p._id)).toEqual([shared]);
    // (aprovar/rejeitar exigem conteudo_publicar, que o convidado não tem; editar ele tem)
    await expect(b.mutation(api.posts.updateDraft, { postId: postA, caption: "x" })).rejects.toThrow(/não encontrado/);
    await expect(b.mutation(api.posts.saveSlides, { postId: postA, slides: [], aspect: "4:5" })).rejects.toThrow(/não encontrado/);
  });

  it("post agendado (sem identidade) com a foto privada de A fica de A; B não vê nem a URL", async () => {
    const { t, ids, a, b } = await setup();
    const mediaA = await a.mutation(api.media.create, {
      businessId: ids.demo,
      storageId: ids.fileA,
      filename: "a.jpg",
      contentType: "image/jpeg",
    });
    const post = await t.mutation(internal.posts.insert, {
      ...postArgs(ids.demo, mediaA),
      takes: [
        { mediaId: mediaA, start: 0, end: 1, overlay: "" },
        { mediaId: ids.team, start: 0, end: 1, overlay: "" },
      ],
    });
    expect((await t.run((ctx) => ctx.db.get(post)))?.createdByUserId).toBe(ids.guestA);
    expect((await b.query(api.posts.list, { businessId: ids.demo })).map((p) => p._id)).not.toContain(post);
    // Post de B (explícito) não leva a foto de A: o corte é descartado.
    const postB = await t.mutation(internal.posts.insert, {
      ...postArgs(ids.demo, mediaA),
      createdByUserId: ids.guestB,
      takes: [
        { mediaId: mediaA, start: 0, end: 1, overlay: "" },
        { mediaId: ids.team, start: 0, end: 1, overlay: "" },
      ],
    });
    expect((await t.run((ctx) => ctx.db.get(postB)))?.takes.map((x) => x.mediaId)).toEqual([ids.team]);
  });

  it("o “Fazer por mim (Nina)” de um convidado não aparece como pronto para outro", async () => {
    const { t, ids, a, b } = await setup();
    const actionId = await t.run((ctx) =>
      ctx.db.insert("actions", {
        businessId: ids.demo,
        kind: "conteudo",
        title: "Post",
        detail: "",
        priority: 3,
        dueLabel: "hoje",
        status: "aberta",
        delegatedAt: Date.now(),
        delegateHref: "/estudio",
        delegatedByUserId: ids.guestA,
        createdAt: Date.now(),
      }),
    );
    expect((await a.query(api.actions.list, { businessId: ids.demo })).find((x) => x._id === actionId)?.delegateHref).toBe("/estudio");
    expect((await b.query(api.actions.list, { businessId: ids.demo })).find((x) => x._id === actionId)?.delegateHref).toBeUndefined();
  });

  it("o reset da demo apaga a mídia dos convidados (e o arquivo) e mantém a da equipe", async () => {
    const { t, ids, b } = await setup();
    const mediaB = await b.mutation(api.media.create, {
      businessId: ids.demo,
      storageId: ids.fileB,
      filename: "b.jpg",
      contentType: "image/jpeg",
    });
    await t.mutation(internal.seed.resetDemoOps, {});
    const left = await t.run(async (ctx) => ({
      team: await ctx.db.get(ids.team),
      guest: await ctx.db.get(mediaB),
      file: await ctx.db.system.get(ids.fileB),
    }));
    expect(left.team).not.toBeNull();
    expect(left.guest).toBeNull();
    expect(left.file).toBeNull();
  });
});

describe("plano ↔ ordem de serviço com os mesmos passos", () => {
  async function withWorkOrder() {
    const s = await setup();
    const { actionId, woId } = await s.t.run(async (ctx) => {
      const now = Date.now();
      const actionId = await ctx.db.insert("actions", {
        businessId: s.ids.demo,
        kind: "operacional",
        title: "Trocar a embalagem",
        detail: "",
        priority: 3,
        dueLabel: "hoje",
        status: "aberta",
        steps: [
          { text: "Comprar embalagem", done: false },
          { text: "Treinar a equipe", done: false },
        ],
        createdAt: now,
      });
      const woId = await ctx.db.insert("workOrders", {
        businessId: s.ids.demo,
        number: 1,
        actionId,
        title: "Trocar a embalagem",
        detail: "",
        steps: [
          { text: "Comprar embalagem", done: false },
          { text: "Treinar a equipe", done: false },
        ],
        owner: "cozinha",
        shift: "jantar",
        dueAt: now + 86400000,
        theme: "embalagem",
        evidence: [],
        why: "",
        status: "aberta",
        history: [{ status: "aberta", at: now }],
        reevaluateDays: 7,
        baseline: { from: now - 7 * 86400000, to: now, reviews: 0, mentions: 0, complaints: 0 },
        retries: 0,
        createdAt: now,
      });
      await ctx.db.patch(actionId, { workOrderId: woId });
      return { actionId, woId };
    });
    return { ...s, actionId, woId };
  }

  it("marcar o passo no plano marca na OS, e vice-versa", async () => {
    const { t, ids, a, actionId, woId } = await withWorkOrder();
    await a.mutation(api.actions.toggleStep, { actionId, index: 0 });
    expect((await t.run((ctx) => ctx.db.get(woId)))?.steps.map((s) => s.done)).toEqual([true, false]);
    await a.mutation(api.workOrders.toggleStep, { workOrderId: woId, index: 1 });
    const list = await a.query(api.actions.list, { businessId: ids.demo });
    expect(list.find((x) => x._id === actionId)?.steps?.map((s) => s.done)).toEqual([true, true]);
    expect((await t.run((ctx) => ctx.db.get(actionId)))?.steps?.map((s) => s.done)).toEqual([true, true]);
  });

  it("fechar a OS sem nenhum passo fica registrado no histórico", async () => {
    const { t, a, woId } = await withWorkOrder();
    await a.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "feita", confirmNoSteps: true });
    const wo = await t.run((ctx) => ctx.db.get(woId));
    expect(wo?.history.at(-1)?.note).toMatch(/sem nenhum passo marcado \(confirmado/);
    expect(wo?.steps.every((s) => s.done)).toBe(true);
  });
});

describe("Fazer por mim marca o passo e guarda o resultado", () => {
  it("delegar ao Theo marca o passo do pedido e vira link", async () => {
    const { t, ids, a } = await setup();
    const actionId = await t.run((ctx) =>
      ctx.db.insert("actions", {
        businessId: ids.demo,
        kind: "conteudo",
        title: "Olhar a concorrência",
        detail: "",
        priority: 3,
        dueLabel: "hoje",
        status: "aberta",
        delegateTo: "theo",
        steps: [
          { text: "Leia o que mudou", done: false },
          { text: "Peça ao Theo a pesquisa", done: false },
        ],
        createdAt: Date.now(),
      }),
    );
    const result = await a.action(api.actions.delegate, { actionId });
    expect(result.href).toBe("/mercado");
    const row = await t.run((ctx) => ctx.db.get(actionId));
    expect(row?.delegatedAt).toBeTypeOf("number");
    expect(row?.delegateHref).toBe("/mercado");
    expect(row?.steps?.map((s) => s.done)).toEqual([false, true]);
  });
});
