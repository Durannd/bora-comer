// @vitest-environment edge-runtime
// Funil de aquisição/ativação com convex-test: marcos server-side, sanitização de props,
// idempotência do sync derivado, retenção de 90 dias e resumo agregado sem PII.
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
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
      goal: "",
      ctas: {},
    };
    const demo = await ctx.db.insert("businesses", { ...base, slug: "bora-comer", name: "Bora Comer", isDemo: true });
    await ctx.db.insert("memberships", { userId: guest, businessId: demo, role: "convidado", createdAt: now });
    return { owner, guest, demo };
  });
  const as = (userId: Id<"users">) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const createArgs = {
  name: "Bistrô da Esquina",
  city: "Curitiba, PR",
  neighborhood: "Mercês",
  niche: "bistrô",
};

const funnelRows = (t: Awaited<ReturnType<typeof setup>>["t"], name?: string) =>
  t.run(async (ctx) => {
    const rows = await ctx.db.query("funnelEvents").collect();
    return name ? rows.filter((r) => r.name === name) : rows;
  });

describe("business_created no createBusiness", () => {
  it("cliente antigo (sem acquisition) segue funcionando e grava o marco sem props", async () => {
    const { t, ids, as } = await setup();
    const businessId = await as(ids.owner).mutation(api.tenancy.createBusiness, { ...createArgs });
    expect(businessId).toBeTruthy();
    const rows = (await funnelRows(t, "business_created")) as Array<{ businessId: string; props?: Record<string, string>; day: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].businessId).toBe(businessId);
    // Sem pacote de aquisição não há props: na main não existe verticalização, então o funil não
    // carrega tipo de comércio (o businessType da branch da feature foi descartado no port).
    expect(rows[0].props).toBeUndefined();
    expect(rows[0].day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("acquisition chega sanitizada: tokens de máquina ficam, PII e lixo caem fora", async () => {
    const { t, ids, as } = await setup();
    await as(ids.owner).mutation(api.tenancy.createBusiness, {
      ...createArgs,
      name: "Loja da Rosa",
      niche: "boutique",
      acquisition: {
        utm_source: "Instagram Bio",
        utm_medium: "social!!",
        utm_campaign: "dono@exemplo.com", // cara de e-mail: descartado inteiro
        ref: "qualquer-coisa-livre", // aceito no args, mas o funil não guarda
        referrerDomain: "https://www.Instagram.com/p/abc?utm_source=x",
      },
    });
    const rows = (await funnelRows(t, "business_created")) as Array<{ props?: Record<string, string> }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].props?.utm_source).toBe("instagram-bio");
    expect(rows[0].props?.utm_medium).toBe("social");
    expect(rows[0].props?.utm_campaign).toBeUndefined();
    expect(rows[0].props?.referrerDomain).toBe("instagram.com"); // só o host, sem www., sem path/query
    expect(rows[0].props).not.toHaveProperty("ref"); // capturado no cliente, mas fora das props do funil
    expect(rows[0].props).not.toHaveProperty("hacker");
    expect(JSON.stringify(rows)).not.toMatch(/dono@exemplo\.com|\/p\/abc/);
  });
});

describe("demo_enter no joinDemo", () => {
  it("grava uma vez por convidado (a membership deduplica), com props sanitizadas", async () => {
    const { t } = await setup();
    // O convidado do setup já é membro: entrada nova não grava. Um convidado NOVO grava.
    const newbie = await t.run((ctx) => ctx.db.insert("users", { isAnonymous: true }));
    const asNewbie = t.withIdentity({ subject: `${newbie}|sessao-${newbie}` });
    await asNewbie.mutation(api.tenancy.joinDemo, { acquisition: { utm_source: "google", referrerDomain: "google.com" } });
    await asNewbie.mutation(api.tenancy.joinDemo, {}); // segunda entrada: membership já existe
    const rows = (await funnelRows(t, "demo_enter")) as Array<{ props?: Record<string, string> }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].props?.utm_source).toBe("google");
    expect(rows[0].props?.referrerDomain).toBe("google.com");
  });

  it("conta real não entra na demo (erro antes de qualquer evento)", async () => {
    const { t, ids, as } = await setup();
    await expect(as(ids.owner).mutation(api.tenancy.joinDemo, {})).rejects.toThrow();
    expect(await funnelRows(t, "demo_enter")).toHaveLength(0);
  });
});

describe("syncAllMilestones (marcos derivados)", () => {
  async function seedActivation(t: Awaited<ReturnType<typeof setup>>["t"], businessId: Id<"businesses">) {
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("ingestRuns", { businessId, provider: "google_places", status: "ok", fetched: 5, inserted: 3, startedAt: now - 1000, finishedAt: now });
      await ctx.db.insert("media", {
        businessId,
        filename: "fachada.jpg",
        contentType: "image/jpeg",
        kind: "image",
        status: "pronto",
        createdAt: now - 2000,
      });
      await ctx.db.insert("actions", {
        businessId,
        kind: "operacional",
        title: "Responder avaliações",
        detail: "",
        priority: 1,
        dueLabel: "hoje",
        status: "aberta",
        createdAt: now - 500,
      });
    });
  }

  it("deriva os três marcos das tabelas-fonte, idempotente, e pula a demo", async () => {
    const { t, ids, as } = await setup();
    const businessId = await as(ids.owner).mutation(api.tenancy.createBusiness, { ...createArgs });
    await seedActivation(t, businessId);
    await seedActivation(t, ids.demo); // a demo tem os mesmos sinais, mas nunca vira marco

    expect((await t.mutation(internal.funnel.syncAllMilestones, {})).inserted).toBe(3);
    expect((await t.mutation(internal.funnel.syncAllMilestones, {})).inserted).toBe(0); // idempotente

    const timeline = await t.query(internal.funnel.businessMilestones, { businessId });
    expect(timeline.map((e) => e.name).sort()).toEqual(["business_created", "first_media_ready", "first_plan_created", "first_source_sync"].sort());
    // Ordem temporal coerente: negócio criado antes dos marcos de ativação.
    const created = timeline.find((e) => e.name === "business_created")!;
    const firstSync = timeline.find((e) => e.name === "first_source_sync")!;
    expect(firstSync.at).toBeGreaterThanOrEqual(created.at);

    // A demo não gerou marco de ativação (ela nasce com dados de exemplo — não mede ativação).
    const demoRows = (await funnelRows(t)).filter((r) => r.businessId === ids.demo);
    expect(demoRows).toHaveLength(0);
  });

  it("negócio sem ativação não ganha marco nenhum", async () => {
    const { t, ids, as } = await setup();
    await as(ids.owner).mutation(api.tenancy.createBusiness, { ...createArgs });
    expect((await t.mutation(internal.funnel.syncAllMilestones, {})).inserted).toBe(0);
  });
});

describe("summary agregado", () => {
  it("conta, quebra por utm e calcula conversão — sem vazar PII nem ids de usuário", async () => {
    const { t, ids, as } = await setup();
    const biz = await as(ids.owner).mutation(api.tenancy.createBusiness, {
      ...createArgs,
      acquisition: { utm_source: "indicacao", referrerDomain: "instagram.com" },
    });
    await t.run(async (ctx) => {
      const now = Date.now();
      await ctx.db.insert("ingestRuns", { businessId: biz, provider: "google_places", status: "ok", fetched: 1, inserted: 1, startedAt: now, finishedAt: now + 3600000 });
      await ctx.db.insert("actions", {
        businessId: biz,
        kind: "conteudo",
        title: "Post",
        detail: "",
        priority: 2,
        dueLabel: "amanhã",
        status: "aberta",
        createdAt: now + 7200000,
      });
    });
    await t.mutation(internal.funnel.syncAllMilestones, {});

    const summary = await t.query(internal.funnel.summary, { days: 7 });
    expect(summary.windowDays).toBe(7);
    expect(summary.totals.business_created).toBe(1);
    expect(summary.totals.first_source_sync).toBe(1);
    expect(summary.totals.first_media_ready).toBe(0);
    expect(summary.totals.first_plan_created).toBe(1);
    expect(summary.businessesCreated).toBe(1);
    expect(summary.acquisition.bySource[0]).toEqual({ key: "indicacao", count: 1 });
    expect(summary.acquisition.byReferrer[0]).toEqual({ key: "instagram.com", count: 1 });
    expect(summary.acquisition.byMedium[0].key).toBe("(direto)");
    expect(summary.conversion.first_source_sync.pct).toBe(100);
    expect(summary.conversion.first_plan_created.medianHours).toBeGreaterThan(0);
    expect(summary.series).toHaveLength(7);

    // Nada de e-mail, IP ou userId no resumo inteiro.
    const raw = JSON.stringify(summary);
    expect(raw).not.toMatch(/@|exemplo\.com/);
    expect(raw).not.toMatch(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
    expect(raw).not.toContain(ids.owner);
  });
});

describe("retenção (purgeOld)", () => {
  it("apaga eventos com mais de 90 dias e preserva os recentes", async () => {
    const { t, ids, as } = await setup();
    await as(ids.owner).mutation(api.tenancy.createBusiness, { ...createArgs });
    const cutoff = Date.now() - 91 * 86400000;
    await t.run(async (ctx) => {
      const rows = await ctx.db.query("funnelEvents").collect();
      for (const row of rows) await ctx.db.patch(row._id, { at: cutoff });
    });
    expect((await t.mutation(internal.funnel.purgeOld, {})).deleted).toBe(1);
    expect(await funnelRows(t)).toHaveLength(0);
    // Recente não sai.
    await as(ids.owner).mutation(api.tenancy.createBusiness, { ...createArgs, name: "Outro negócio" });
    expect((await t.mutation(internal.funnel.purgeOld, {})).deleted).toBe(0);
    expect(await funnelRows(t)).toHaveLength(1);
  });
});
