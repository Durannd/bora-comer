// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Ordens de serviço no banco: isolamento entre negócios, papéis na transição, agendamento da reavaliação,
// a ação com OS sobrevive ao novo plano, a OS de exemplo da demo e a trava no copiloto.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const DAY = 86400000;

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userA = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const userB = await ctx.db.insert("users", { email: "b@exemplo.com" });
    const staffB = await ctx.db.insert("users", { email: "equipe@exemplo.com" });
    const guest = await ctx.db.insert("users", { isAnonymous: true });
    const base = {
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: -25.4,
      longitude: -49.2,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
    };
    const bizA = await ctx.db.insert("businesses", { ...base, slug: "a", name: "Negócio A", isDemo: false });
    const bizB = await ctx.db.insert("businesses", { ...base, slug: "b", name: "Negócio B", isDemo: false });
    const demo = await ctx.db.insert("businesses", { ...base, slug: "demo-x", name: "Demo", isDemo: true });
    await ctx.db.insert("memberships", { userId: userA, businessId: bizA, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: userB, businessId: bizB, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: staffB, businessId: bizB, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: now });
    const action = (businessId: Id<"businesses">) =>
      ctx.db.insert("actions", {
        businessId,
        kind: "operacional",
        title: "Atacar: Reclamações recorrentes de embalagem",
        detail: "Trocar a embalagem da batata.",
        priority: 4,
        dueLabel: "até sexta",
        status: "aberta",
        steps: [
          { text: "Comprar a embalagem", done: false },
          { text: "Avisar o jantar", done: false },
        ],
        why: "6 de 14 menções",
        createdAt: now,
      });
    const actionA = await action(bizA);
    const actionB = await action(bizB);
    const actionDemo = await action(demo);
    const signal = (businessId: Id<"businesses">, daysAgo: number, sentiment: "negativo" | "positivo") =>
      ctx.db.insert("signals", {
        businessId,
        source: "ifood",
        kind: "review",
        author: "Cliente Real da Silva",
        rating: sentiment === "negativo" ? 2 : 5,
        text: "A batata chegou murcha e a embalagem vazou na sacola toda, uma pena.",
        date: now - daysAgo * DAY,
        analyzed: true,
        sentiment,
        themes: ["embalagem"],
      });
    const signalB = await signal(bizB, 2, "negativo");
    for (let i = 3; i < 9; i++) await signal(bizB, i, i % 2 ? "negativo" : "positivo");
    const signalA = await signal(bizA, 2, "negativo");
    return { userA, userB, staffB, guest, bizA, bizB, demo, actionA, actionB, actionDemo, signalA, signalB };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const form = { owner: "cozinha" as const, shift: "jantar" as const, theme: "embalagem", reevaluateDays: 7 };

const ENV = { ...process.env };
beforeEach(() => {
  process.env.DAILY_BUDGET_UNITS = "300";
  process.env.DEMO_DAILY_BUDGET_UNITS = "150";
});
afterEach(() => {
  process.env = { ...ENV };
});

describe("ordens de serviço · isolamento", () => {
  it("A não cria OS com ação ou avaliação de B, nem lê/move a OS de B", async () => {
    const { t, ids, as } = await setup();
    const a = as(ids.userA);
    const b = as(ids.userB);
    const dueAt = Date.now() + 3 * DAY;
    await expect(
      a.mutation(api.workOrders.createFromAction, { businessId: ids.bizA, actionId: ids.actionB, dueAt, evidenceIds: [], ...form }),
    ).rejects.toThrow(/Item não encontrado/);
    await expect(
      a.mutation(api.workOrders.createFromAction, { businessId: ids.bizB, actionId: ids.actionB, dueAt, evidenceIds: [], ...form }),
    ).rejects.toThrow(/Sem acesso/);
    await expect(
      a.mutation(api.workOrders.createFromAction, {
        businessId: ids.bizA,
        actionId: ids.actionA,
        dueAt,
        evidenceIds: [ids.signalB],
        ...form,
      }),
    ).rejects.toThrow(/Item não encontrado/);

    const woB = await b.mutation(api.workOrders.createFromAction, {
      businessId: ids.bizB,
      actionId: ids.actionB,
      dueAt,
      evidenceIds: [ids.signalB],
      ...form,
    });
    await expect(a.query(api.workOrders.list, { businessId: ids.bizB })).rejects.toThrow(/Sem acesso/);
    await expect(a.query(api.workOrders.get, { workOrderId: woB })).rejects.toThrow(/Item não encontrado/);
    await expect(a.mutation(api.workOrders.setStatus, { workOrderId: woB, to: "feita" })).rejects.toThrow(/Item não encontrado/);
    await expect(a.mutation(api.workOrders.toggleStep, { workOrderId: woB, index: 0 })).rejects.toThrow(/Item não encontrado/);
    expect(await a.query(api.workOrders.list, { businessId: ids.bizA })).toEqual([]);

    const wo = await t.run((ctx) => ctx.db.get(woB));
    expect(wo?.status).toBe("aberta");
    expect(wo?.number).toBe(1);
    // Baseline gravado e evidência sem o nome do cliente.
    // Janela de 7 dias antes da criação: avaliações de 2 a 6 dias atrás (3 negativas).
    expect(wo?.baseline).toMatchObject({ reviews: 5, mentions: 5, complaints: 3 });
    expect(JSON.stringify(wo?.evidence)).not.toContain("Cliente Real");
    expect((await t.run((ctx) => ctx.db.get(ids.actionB)))?.workOrderId).toBe(woB);
    // Idempotente.
    expect(
      await b.mutation(api.workOrders.createFromAction, { businessId: ids.bizB, actionId: ids.actionB, dueAt, evidenceIds: [], ...form }),
    ).toBe(woB);
  });

  it("valida responsável, turno e tema pela vertical do negócio", async () => {
    const { t, ids, as } = await setup();
    await t.run((ctx) => ctx.db.patch(ids.bizA, { businessType: "produtos_fisicos", niche: "loja de roupas" }));
    const a = as(ids.userA);
    const dueAt = Date.now() + 3 * DAY;
    const base = { businessId: ids.bizA, actionId: ids.actionA, dueAt, evidenceIds: [], reevaluateDays: 7 };
    await expect(
      a.mutation(api.workOrders.createFromAction, { ...base, owner: "cozinha", shift: "manha", theme: "qualidade" }),
    ).rejects.toThrow(/Responsável inválido/);
    await expect(
      a.mutation(api.workOrders.createFromAction, { ...base, owner: "operacao", shift: "jantar", theme: "qualidade" }),
    ).rejects.toThrow(/Turno inválido/);
    await expect(
      a.mutation(api.workOrders.createFromAction, { ...base, owner: "operacao", shift: "manha", theme: "sabor" }),
    ).rejects.toThrow(/Tema inválido/);
    const woId = await a.mutation(api.workOrders.createFromAction, { ...base, owner: "operacao", shift: "manha", theme: "qualidade" });
    expect((await t.run((ctx) => ctx.db.get(woId)))?.theme).toBe("qualidade");
  });
});

describe("ordens de serviço · papéis e agendamento", () => {
  it("equipe faz e reabre; só o dono verifica; feita agenda e reabrir cancela", async () => {
    const { t, ids, as } = await setup();
    const owner = as(ids.userB);
    const staff = as(ids.staffB);
    const woId = await staff.mutation(api.workOrders.createFromAction, {
      businessId: ids.bizB,
      actionId: ids.actionB,
      dueAt: Date.now() + DAY,
      evidenceIds: [],
      ...form,
    });
    await expect(staff.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "verificada" })).rejects.toThrow(/Não dá para ir/);
    await staff.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "feita" });
    const done = await t.run((ctx) => ctx.db.get(woId));
    expect(done?.doneAt).toBeDefined();
    const job = await t.run((ctx) => ctx.db.system.get(done!.reevaluateJobId!));
    expect(job?.state.kind).toBe("pending");

    await staff.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "em_andamento" });
    const reopened = await t.run((ctx) => ctx.db.get(woId));
    expect(reopened?.doneAt).toBeUndefined();
    expect((await t.run((ctx) => ctx.db.system.get(done!.reevaluateJobId!)))?.state.kind).toBe("canceled");

    await staff.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "feita" });
    await expect(staff.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "verificada" })).rejects.toThrow(/Só o dono/);
    await owner.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "verificada" });
    expect((await t.run((ctx) => ctx.db.get(woId)))?.status).toBe("verificada");
    // Fora da demo, reavaliar na hora não existe.
    await expect(owner.mutation(api.workOrders.reevaluateNow, { workOrderId: woId })).rejects.toThrow(/sozinha/);
  });

  it("reevaluate interno confere o negócio e mede; poucos dados reagenda uma vez", async () => {
    const { t, ids, as } = await setup();
    const woId = await as(ids.userB).mutation(api.workOrders.createFromAction, {
      businessId: ids.bizB,
      actionId: ids.actionB,
      dueAt: Date.now() + DAY,
      evidenceIds: [],
      ...form,
    });
    await as(ids.userB).mutation(api.workOrders.setStatus, { workOrderId: woId, to: "feita" });
    // Negócio errado: nada muda.
    await t.mutation(internal.workOrders.reevaluate, { businessId: ids.bizA, workOrderId: woId });
    expect((await t.run((ctx) => ctx.db.get(woId)))?.result).toBeUndefined();
    await t.mutation(internal.workOrders.reevaluate, { businessId: ids.bizB, workOrderId: woId });
    const first = await t.run((ctx) => ctx.db.get(woId));
    expect(first?.result?.verdict).toBe("poucos_dados");
    expect(first?.retries).toBe(1);
    expect(first?.result?.summary).toMatch(/Reavaliamos de novo em 7 dias/);
    await t.mutation(internal.workOrders.reevaluate, { businessId: ids.bizB, workOrderId: woId });
    const second = await t.run((ctx) => ctx.db.get(woId));
    expect(second?.retries).toBe(1);
    expect(second?.reevaluateJobId).toBeUndefined();
  });

  it("convidado da demo opera a OS (a demo não tem dono)", async () => {
    const { ids, as } = await setup();
    const g = as(ids.guest);
    const woId = await g.mutation(api.workOrders.createFromAction, {
      businessId: ids.demo,
      actionId: ids.actionDemo,
      dueAt: Date.now() + DAY,
      evidenceIds: [],
      ...form,
    });
    await g.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "feita" });
    await g.mutation(api.workOrders.reevaluateNow, { workOrderId: woId });
    await g.mutation(api.workOrders.setStatus, { workOrderId: woId, to: "verificada" });
    const list = await g.query(api.workOrders.list, { businessId: ids.demo });
    expect(list[0].status).toBe("verificada");
    await expect(g.query(api.workOrders.list, { businessId: ids.bizA })).rejects.toThrow(/Sem acesso/);
  });

  it("critério 2: o novo plano não apaga a ação com OS", async () => {
    const { t, ids, as } = await setup();
    await as(ids.userA).mutation(api.workOrders.createFromAction, {
      businessId: ids.bizA,
      actionId: ids.actionA,
      dueAt: Date.now() + DAY,
      evidenceIds: [ids.signalA],
      ...form,
    });
    await t.mutation(internal.actions.replace, {
      businessId: ids.bizA,
      items: [{ kind: "conteudo", title: "Post novo", detail: "x", priority: 3, dueLabel: "hoje" }],
    });
    const actions = await t.run((ctx) => ctx.db.query("actions").collect());
    const mine = actions.filter((x) => x.businessId === ids.bizA);
    expect(mine.map((x) => x.title).sort()).toEqual(["Atacar: Reclamações recorrentes de embalagem", "Post novo"]);
  });
});

describe("demo e copiloto", () => {
  it("critério 8: o seed da demo traz 1 OS feita com 'melhorou' e rótulo de exemplo", async () => {
    const t = convexTest(schema, modules);
    const demo = await t.mutation(internal.seed.resetDemoOps, {});
    const rows = await t.run((ctx) =>
      ctx.db
        .query("workOrders")
        .withIndex("by_business", (q) => q.eq("businessId", demo))
        .collect(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "feita", example: true, theme: "embalagem" });
    expect(rows[0].result).toMatchObject({ verdict: "melhorou", includesExamples: true });
    expect(rows[0].result?.summary).toBe("Reclamações de embalagem: 6 de 14 (43%) antes → 1 de 9 (11%) depois da mudança.");
    // Reset de novo: continua uma só.
    await t.mutation(internal.seed.resetDemoOps, {});
    expect(await t.run((ctx) => ctx.db.query("workOrders").collect())).toHaveLength(1);
  });

  it("critério 6: aprovar_resposta prometendo brinde é recusada sem cartão", async () => {
    const { t, ids } = await setup();
    const threadId = await t.run((ctx) =>
      ctx.db.insert("chatThreads", { businessId: ids.bizB, userId: ids.userB, title: "t", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const out = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "aprovar_resposta",
      args: JSON.stringify({ avaliacao_id: ids.signalB, texto: "Desculpe! Na próxima, ganhe um brinde." }),
    });
    expect("erro" in out && out.erro).toMatch(/brinde/);
    const ok = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "aprovar_resposta",
      args: JSON.stringify({ avaliacao_id: ids.signalB, texto: "Sentimos muito pela embalagem. Já passamos para a cozinha." }),
    });
    expect("label" in ok).toBe(true);
  });
});
