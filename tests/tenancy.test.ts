// @vitest-environment edge-runtime
// Isolamento entre clientes: o usuário A nunca lê/escreve no negócio B, nem passando o businessId de B
/// <reference types="vite/client" />
// nem passando ids de documentos de B; o convidado da demo não alcança as funções de dono/equipe.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

type T = ReturnType<typeof convexTest>;

async function setup() {
  const t: T = convexTest(schema, modules);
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
    const demo = await ctx.db.insert("businesses", { ...base, slug: "bora-comer", name: "Bora Comer", isDemo: true });
    await ctx.db.insert("memberships", { userId: userA, businessId: bizA, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: userB, businessId: bizB, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: staffB, businessId: bizB, role: "equipe", createdAt: now });
    await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: now });

    const action = (businessId: Id<"businesses">) =>
      ctx.db.insert("actions", {
        businessId,
        kind: "operacional",
        title: "Trocar a embalagem",
        detail: "",
        priority: 3,
        dueLabel: "hoje",
        status: "aberta",
        steps: [{ text: "passo", done: false }],
        createdAt: now,
      });
    const actionA = await action(bizA);
    const actionB = await action(bizB);
    const actionDemo = await action(demo);
    const signalB = await ctx.db.insert("signals", {
      businessId: bizB,
      source: "google",
      kind: "review",
      author: "x",
      rating: 2,
      text: "frio",
      date: now,
      analyzed: true,
    });
    const knowledgeB = await ctx.db.insert("knowledge", { businessId: bizB, kind: "fato", text: "abre às 18h", createdAt: now });
    const trendB = await ctx.db.insert("trends", {
      businessId: bizB,
      label: "chuva",
      kind: "clima",
      evidence: [],
      scores: { velocity: 1, relevance: 1, mediaFit: 1, shelfLife: 1, safety: 1 },
      score: 1,
      deadline: now,
      angle: "",
      rationale: "",
      status: "ativa",
      createdAt: now,
    });
    const postB = await ctx.db.insert("posts", {
      businessId: bizB,
      origin: "manual",
      title: "post",
      format: "foto",
      hook: "",
      takes: [],
      caption: "",
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "original", name: "" },
      scheduledFor: now,
      rationale: "",
      status: "aprovacao",
      render: { status: "preview" },
      createdAt: now,
    });
    const scheduledDemoPost = await ctx.db.insert("posts", {
      businessId: demo,
      origin: "manual",
      title: "post",
      format: "foto",
      hook: "",
      takes: [],
      caption: "",
      hashtags: [],
      cta: { channel: "whatsapp", text: "" },
      audio: { kind: "original", name: "" },
      scheduledFor: now,
      rationale: "",
      status: "agendado",
      render: { status: "preview" },
      createdAt: now,
    });
    const creatorB = await ctx.db.insert("creators", {
      businessId: bizB,
      name: "c",
      handle: "@c",
      platform: "Instagram",
      niche: "",
      neighborhood: "",
      followers: "1",
      fit: 1,
      why: "",
      origin: "exemplo",
      status: "sugerido",
      createdAt: now,
    });
    const mediaB = await ctx.db.insert("media", {
      businessId: bizB,
      filename: "a.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const mediaDemo = await ctx.db.insert("media", {
      businessId: demo,
      filename: "a.jpg",
      contentType: "image/jpeg",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const runB = await ctx.db.insert("visibilityRuns", {
      businessId: bizB,
      engine: "x",
      status: "pronto",
      samplesPerPrompt: 1,
      prompts: [],
      recommendations: [{ title: "r", detail: "", owner: "nina", impact: 1, effort: 1 }],
      createdAt: now,
    });
    const threadB = await ctx.db.insert("chatThreads", { businessId: bizB, userId: userB, title: "oi", createdAt: now, updatedAt: now });
    const msgB = await ctx.db.insert("chatMessages", {
      threadId: threadB,
      role: "assistant",
      content: "segredo do B",
      status: "ok",
      pendingAction: { tool: "marcar_acao_feita", args: JSON.stringify({ acao_id: actionB }), label: "x" },
      createdAt: now,
    });
    return {
      userA,
      userB,
      staffB,
      guest,
      bizA,
      bizB,
      demo,
      actionA,
      actionB,
      actionDemo,
      signalB,
      knowledgeB,
      trendB,
      postB,
      scheduledDemoPost,
      creatorB,
      mediaB,
      mediaDemo,
      runB,
      threadB,
      msgB,
    };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const NO_ACCESS = /Sem acesso a este negócio/;
const NOT_FOUND = /Item não encontrado|Conversa não encontrada/;

const ENV = { ...process.env };
beforeEach(() => {
  process.env.DAILY_BUDGET_UNITS = "300";
  process.env.DEMO_DAILY_BUDGET_UNITS = "150";
});
afterEach(() => {
  process.env = { ...ENV };
});

describe("sem login", () => {
  it("toda leitura de tenant exige sessão", async () => {
    const { t, ids } = await setup();
    await expect(t.query(api.actions.list, { businessId: ids.bizA })).rejects.toThrow(/Entre na sua conta/);
    await expect(t.mutation(api.actions.toggle, { actionId: ids.actionA })).rejects.toThrow(/Entre na sua conta/);
    expect(await t.query(api.tenancy.myBusinesses, {})).toEqual([]);
    expect(await t.query(api.businesses.bySlug, {})).toBeNull();
  });
});

describe("A não alcança B pelo businessId", () => {
  it("leituras", async () => {
    const { ids, as } = await setup();
    const a = as(ids.userA);
    expect(await a.query(api.actions.list, { businessId: ids.bizA })).toHaveLength(1);
    for (const run of [
      () => a.query(api.actions.list, { businessId: ids.bizB }),
      () => a.query(api.signals.list, { businessId: ids.bizB }),
      () => a.query(api.knowledge.list, { businessId: ids.bizB }),
      () => a.query(api.posts.list, { businessId: ids.bizB }),
      () => a.query(api.media.list, { businessId: ids.bizB }),
      () => a.query(api.integrations.connections, { businessId: ids.bizB }),
      () => a.query(api.copilot.threads, { businessId: ids.bizB }),
      () => a.query(api.runs.recent, { businessId: ids.bizB }),
      () => a.query(api.impact.workSaved, { businessId: ids.bizB }),
    ]) {
      await expect(run()).rejects.toThrow(NO_ACCESS);
    }
  });

  it("escritas", async () => {
    const { t, ids, as } = await setup();
    const a = as(ids.userA);
    await expect(a.mutation(api.knowledge.add, { businessId: ids.bizB, kind: "fato", text: "invasão" })).rejects.toThrow(NO_ACCESS);
    await expect(a.mutation(api.businesses.update, { businessId: ids.bizB, patch: { name: "hackeado" } })).rejects.toThrow(NO_ACCESS);
    await expect(a.mutation(api.integrations.disconnect, { businessId: ids.bizB, provider: "apify" })).rejects.toThrow(NO_ACCESS);
    await expect(a.mutation(api.maya.startCycle, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
    await expect(a.mutation(api.copilot.send, { businessId: ids.bizB, text: "oi" })).rejects.toThrow(NO_ACCESS);
    const b = await t.run(async (ctx) => ctx.db.get(ids.bizB));
    expect(b?.name).toBe("Negócio B");
    const k = await t.run(async (ctx) => ctx.db.query("knowledge").collect());
    expect(k).toHaveLength(1);
  });
});

describe("A não alcança B por ids de documentos", () => {
  it("mutations com id de B falham e não mudam nada", async () => {
    const { t, ids, as } = await setup();
    const a = as(ids.userA);
    const attempts: Array<() => Promise<unknown>> = [
      () => a.mutation(api.actions.toggle, { actionId: ids.actionB }),
      () => a.mutation(api.actions.toggleStep, { actionId: ids.actionB, index: 0 }),
      () => a.mutation(api.signals.approveReply, { signalId: ids.signalB, text: "resposta" }),
      () => a.mutation(api.knowledge.remove, { id: ids.knowledgeB }),
      () => a.mutation(api.trends.dismiss, { trendId: ids.trendB }),
      () => a.mutation(api.posts.approve, { postId: ids.postB }),
      () => a.mutation(api.posts.reject, { postId: ids.postB }),
      () => a.mutation(api.posts.updateDraft, { postId: ids.postB, caption: "x" }),
      () => a.mutation(api.parcerias.dismiss, { id: ids.creatorB }),
      () => a.mutation(api.media.remove, { mediaId: ids.mediaB }),
      () => a.mutation(api.media.reanalyze, { mediaId: ids.mediaB }),
      () => a.mutation(api.vera.addToPlan, { visibilityRunId: ids.runB, index: 0 }),
      () => a.mutation(api.copilot.confirmAction, { messageId: ids.msgB, accept: true }),
      () => a.mutation(api.copilot.send, { businessId: ids.bizA, threadId: ids.threadB, text: "oi" }),
    ];
    for (const run of attempts) await expect(run()).rejects.toThrow(NOT_FOUND);
    const after = await t.run(async (ctx) => ({
      action: await ctx.db.get(ids.actionB),
      signal: await ctx.db.get(ids.signalB),
      knowledge: await ctx.db.get(ids.knowledgeB),
      trend: await ctx.db.get(ids.trendB),
      post: await ctx.db.get(ids.postB),
      creator: await ctx.db.get(ids.creatorB),
      media: await ctx.db.get(ids.mediaB),
      actionsB: (await ctx.db.query("actions").collect()).filter((x) => x.businessId === ids.bizB).length,
    }));
    expect(after.action?.status).toBe("aberta");
    expect(after.signal?.replyStatus).toBeUndefined();
    expect(after.knowledge).not.toBeNull();
    expect(after.trend?.status).toBe("ativa");
    expect(after.post?.status).toBe("aprovacao");
    expect(after.creator?.status).toBe("sugerido");
    expect(after.media?.status).toBe("pronto");
    expect(after.actionsB).toBe(1);
  });

  it("queries com id de B (conversa do copiloto) falham", async () => {
    const { ids, as } = await setup();
    await expect(as(ids.userA).query(api.copilot.messages, { threadId: ids.threadB })).rejects.toThrow(NOT_FOUND);
    // Mesmo no mesmo negócio, a conversa é de quem a abriu.
    await expect(as(ids.staffB).query(api.copilot.messages, { threadId: ids.threadB })).rejects.toThrow(NOT_FOUND);
    expect(await as(ids.userB).query(api.copilot.messages, { threadId: ids.threadB })).toHaveLength(1);
  });
});

describe("papéis", () => {
  it("convidado da demo: lê e opera o plano, mas não mexe em dono/equipe", async () => {
    const { t, ids, as } = await setup();
    const g = as(ids.guest);
    expect(await g.query(api.actions.list, { businessId: ids.demo })).toHaveLength(1);
    await g.mutation(api.actions.toggle, { actionId: ids.actionDemo });
    expect((await t.run((ctx) => ctx.db.get(ids.actionDemo)))?.status).toBe("feita");
    const blocked = /Na demo pública isso fica bloqueado/;
    await expect(g.mutation(api.knowledge.add, { businessId: ids.demo, kind: "fato", text: "x" })).rejects.toThrow(blocked);
    await expect(g.mutation(api.businesses.update, { businessId: ids.demo, patch: { name: "x" } })).rejects.toThrow(blocked);
    await expect(g.mutation(api.integrations.disconnect, { businessId: ids.demo, provider: "apify" })).rejects.toThrow(blocked);
    await expect(g.mutation(api.instagram.setAutoPublish, { businessId: ids.demo, enabled: true })).rejects.toThrow(blocked);
    await expect(g.mutation(api.media.remove, { mediaId: ids.mediaDemo })).rejects.toThrow(blocked);
    await expect(g.mutation(api.posts.publishNow, { postId: ids.scheduledDemoPost })).rejects.toThrow(blocked);
    await expect(g.mutation(api.seed.resetDemo, {})).rejects.toThrow(/restrita/);
    // E nunca enxerga negócio real.
    await expect(g.query(api.actions.list, { businessId: ids.bizA })).rejects.toThrow(NO_ACCESS);
  });

  it("equipe faz quase tudo, mas o cofre de chaves é só do dono", async () => {
    const { ids, as } = await setup();
    const staff = as(ids.staffB);
    await staff.mutation(api.knowledge.add, { businessId: ids.bizB, kind: "oferta", text: "combo" });
    await expect(staff.mutation(api.integrations.disconnect, { businessId: ids.bizB, provider: "apify" })).rejects.toThrow(
      /Só o dono/,
    );
    await as(ids.userB).mutation(api.integrations.disconnect, { businessId: ids.bizB, provider: "apify" });
  });

  it("conta real não entra na demo, mesmo com membership forjada", async () => {
    const { t, ids, as } = await setup();
    await t.run((ctx) => ctx.db.insert("memberships", { userId: ids.userA, businessId: ids.demo, role: "dono", createdAt: Date.now() }));
    await expect(as(ids.userA).query(api.actions.list, { businessId: ids.demo })).rejects.toThrow(NO_ACCESS);
    await expect(as(ids.userA).mutation(api.tenancy.joinDemo, {})).rejects.toThrow(/só para visitantes/);
    const mine = await as(ids.userA).query(api.tenancy.myBusinesses, {});
    expect(mine.map((m) => m.business._id)).toEqual([ids.bizA]);
  });
});

describe("contas e demo", () => {
  it("joinDemo cria a membership de convidado uma vez", async () => {
    const { t, ids, as } = await setup();
    const visitor = await t.run((ctx) => ctx.db.insert("users", { isAnonymous: true }));
    const v = as(visitor);
    expect(await v.mutation(api.tenancy.joinDemo, {})).toBe(ids.demo);
    expect(await v.mutation(api.tenancy.joinDemo, {})).toBe(ids.demo);
    const mine = await v.query(api.tenancy.myBusinesses, {});
    expect(mine).toHaveLength(1);
    expect(mine[0].role).toBe("convidado");
  });

  it("createBusiness: anônimo não cria; conta real vira dona e não vê os outros", async () => {
    const { t, ids, as } = await setup();
    await expect(
      as(ids.guest).mutation(api.tenancy.createBusiness, { name: "X", city: "Curitiba", neighborhood: "", niche: "bar" }),
    ).rejects.toThrow(/Entre com seu e-mail/);
    const newUser = await t.run((ctx) => ctx.db.insert("users", { email: "novo@exemplo.com" }));
    const n = as(newUser);
    const id = await n.mutation(api.tenancy.createBusiness, { name: "Bar do Zé", city: "Curitiba, PR", neighborhood: "Batel", niche: "bar" });
    const mine = await n.query(api.tenancy.myBusinesses, {});
    expect(mine).toEqual([expect.objectContaining({ role: "dono" })]);
    expect(mine[0].business._id).toBe(id);
    expect(mine[0].business.isDemo).toBe(false);
    expect(mine[0].business.slug).not.toBe("bora-comer");
    // Negócio novo nasce vazio: nada sintético.
    expect(await n.query(api.signals.list, { businessId: id })).toEqual([]);
    await expect(n.query(api.actions.list, { businessId: ids.bizB })).rejects.toThrow(NO_ACCESS);
  });

  it("createBusiness grava tipo explícito, infere pelo nicho e aplica o objetivo da vertical", async () => {
    const { t, as } = await setup();
    const userId = await t.run((ctx) => ctx.db.insert("users", { email: "loja@exemplo.com" }));
    const n = as(userId);
    const shopId = await n.mutation(api.tenancy.createBusiness, {
      name: "Loja da Rosa",
      city: "Curitiba, PR",
      neighborhood: "Mercês",
      niche: "hamburgueria artesanal",
      businessType: "produtos_fisicos",
      audience: "clientes do bairro",
      menuHighlights: ["bolsa de couro"],
      whatsapp: "+55 41 99999-0000",
    });
    const serviceId = await n.mutation(api.tenancy.createBusiness, {
      name: "Studio da Rosa",
      city: "Curitiba, PR",
      neighborhood: "Mercês",
      niche: "salão de beleza",
    });
    const mine = await n.query(api.tenancy.myBusinesses, {});
    const shop = mine.find((m) => m.business._id === shopId)?.business;
    const service = mine.find((m) => m.business._id === serviceId)?.business;
    expect(shop).toEqual(
      expect.objectContaining({
        businessType: "produtos_fisicos",
        audience: "clientes do bairro",
        menuHighlights: ["bolsa de couro"],
        ctas: { whatsapp: "+55 41 99999-0000" },
        goal: "Ser mais lembrado no bairro e vender mais pelo WhatsApp",
      }),
    );
    expect(service).toEqual(
      expect.objectContaining({
        businessType: "servicos",
        goal: "Ser mais lembrado no bairro e receber mais pedidos de orçamento",
      }),
    );
  });
});

describe("orçamento por negócio", () => {
  it("o teto de um negócio não afeta o outro; a demo tem teto próprio", async () => {
    const { ids, as } = await setup();
    process.env.DAILY_BUDGET_UNITS = "10";
    process.env.DEMO_DAILY_BUDGET_UNITS = "11";
    await as(ids.userA).mutation(api.maya.startCycle, { businessId: ids.bizA }); // 10 unidades
    await expect(as(ids.userA).mutation(api.maya.runAgent, { businessId: ids.bizA, agent: "lia" })).rejects.toThrow(/Limite diário/);
    await as(ids.userB).mutation(api.maya.startCycle, { businessId: ids.bizB });
    await as(ids.guest).mutation(api.maya.startCycle, { businessId: ids.demo });
    await expect(as(ids.guest).mutation(api.maya.runAgent, { businessId: ids.demo, agent: "lia" })).rejects.toThrow(
      /Limite diário da demo/,
    );
  });
});

describe("copiloto", () => {
  it("convidado: proposta de editar a base de conhecimento é recusada pelo servidor", async () => {
    const { t, ids } = await setup();
    const threadId = await t.run((ctx) =>
      ctx.db.insert("chatThreads", { businessId: ids.demo, userId: ids.guest, title: "t", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const out = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "adicionar_conhecimento",
      args: JSON.stringify({ tipo: "fato", texto: "x" }),
    });
    expect("erro" in out && out.erro).toMatch(/bloqueada/);
    // Id de outro negócio na proposta: o negócio vem da conversa, então o id de B não é encontrado.
    const cross = await t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "marcar_acao_feita",
      args: JSON.stringify({ acao_id: ids.actionB }),
    });
    expect("erro" in cross).toBe(true);
  });

  it("leituras das ferramentas usam o negócio da conversa", async () => {
    const { t, ids } = await setup();
    const rows = await t.query(internal.copilot.readData, { threadId: ids.threadB, source: "actions" });
    expect(rows.map((r: { businessId: string }) => r.businessId)).toEqual([ids.bizB]);
  });
});

describe("teto de links mágicos", () => {
  it("3 por e-mail a cada 15 minutos", async () => {
    const { t } = await setup();
    for (let i = 0; i < 3; i++) await t.mutation(internal.authLimits.consumeEmail, { email: "Dono@Exemplo.com" });
    await expect(t.mutation(internal.authLimits.consumeEmail, { email: "dono@exemplo.com" })).rejects.toThrow(/15 minutos/);
    await t.mutation(internal.authLimits.consumeEmail, { email: "outra@exemplo.com" });
  });

  it("teto global diário", async () => {
    const { t } = await setup();
    process.env.AUTH_EMAIL_DAILY_LIMIT = "2";
    await t.mutation(internal.authLimits.consumeEmail, { email: "a1@exemplo.com" });
    await t.mutation(internal.authLimits.consumeEmail, { email: "a2@exemplo.com" });
    await expect(t.mutation(internal.authLimits.consumeEmail, { email: "a3@exemplo.com" })).rejects.toThrow(/Muitos pedidos/);
  });
});
