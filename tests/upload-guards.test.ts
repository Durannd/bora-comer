// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Ids de arquivo vindos do cliente: só um envio recente e fora da biblioteca vale. Também: teto de e-mails do
// relatório em negócio real e orçamento nas ações de IA da Identidade da Casa.
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { requireOpsToken } from "../convex/lib/protect";
import { FRESH_UPLOAD_MS } from "../convex/lib/uploads";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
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
      isDemo: false,
    };
    const userA = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const bizA = await ctx.db.insert("businesses", { ...base, slug: "a", name: "Negócio A" });
    const bizB = await ctx.db.insert("businesses", { ...base, slug: "b", name: "Negócio B" });
    await ctx.db.insert("memberships", { userId: userA, businessId: bizA, role: "dono", createdAt: now });
    const fileB = await ctx.storage.store(new Blob(["foto de B"], { type: "image/png" }));
    await ctx.db.insert("media", {
      businessId: bizB,
      storageId: fileB,
      filename: "b.png",
      contentType: "image/png",
      kind: "image",
      status: "pronto",
      createdAt: now,
    });
    const upload = await ctx.storage.store(new Blob(["nova"], { type: "image/png" }));
    return { userA, bizA, bizB, fileB, upload };
  });
  return { t, ...ids, asA: t.withIdentity({ subject: `${ids.userA}|sessao` }) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("arquivo enviado pelo cliente", () => {
  it("setLogo com arquivo da biblioteca de outro negócio: recusa e NÃO apaga", async () => {
    const { t, asA, bizA, fileB } = await setup();
    await expect(asA.action(api.brand.setLogo, { businessId: bizA, storageId: fileB })).rejects.toThrow("Não achei o arquivo");
    expect(await t.run((ctx) => ctx.db.system.get(fileB))).not.toBeNull();
  });

  it("referência da identidade: aceita o envio novo, recusa arquivo de outro negócio", async () => {
    const { asA, bizA, fileB, upload } = await setup();
    await expect(asA.mutation(api.brand.save, { businessId: bizA, references: [{ storageId: fileB }] })).rejects.toThrow("Envie de novo");
    await asA.mutation(api.brand.save, { businessId: bizA, references: [{ storageId: upload }] });
    expect((await asA.query(api.brand.get, { businessId: bizA }))?.references).toHaveLength(1);
  });

  it("envio antigo não vale mais", async () => {
    const { t, upload } = await setup();
    expect(await t.query(internal.brand.freshUpload, { storageId: upload })).toBe(true);
    vi.useFakeTimers({ now: Date.now() + FRESH_UPLOAD_MS + 1000, toFake: ["Date"] });
    expect(await t.query(internal.brand.freshUpload, { storageId: upload })).toBe(false);
  });
});

describe("custo e abuso", () => {
  it("relatório: conta todos os enviados do dia, mesmo com muitos registros simulados depois", async () => {
    const { t, bizA } = await setup();
    await t.run(async (ctx) => {
      const row = { businessId: bizA, to: "a@exemplo.com", subject: "s", html: "h" };
      for (let i = 0; i < 10; i++) await ctx.db.insert("reports", { ...row, status: "enviado", createdAt: Date.now() - 1000 });
      for (let i = 0; i < 60; i++) await ctx.db.insert("reports", { ...row, status: "simulado", createdAt: Date.now() });
    });
    expect(await t.query(internal.reports.sentToday, { businessId: bizA })).toBe(10);
  });

  it("gerar tema com IA respeita o orçamento do dia", async () => {
    const { asA, bizA } = await setup();
    vi.stubEnv("GEMINI_API_KEY", "teste");
    vi.stubEnv("DAILY_BUDGET_UNITS", "0");
    await expect(asA.action(api.brand.generateTheme, { businessId: bizA })).rejects.toThrow("Limite diário");
  });

  it("token de operação: falha fechada sem configuração e com valor errado", () => {
    vi.stubEnv("ADMIN_TOKEN", "");
    expect(() => requireOpsToken("")).toThrow();
    vi.stubEnv("ADMIN_TOKEN", "certo");
    expect(() => requireOpsToken("errado")).toThrow();
    expect(() => requireOpsToken(undefined)).toThrow();
    expect(() => requireOpsToken("certo")).not.toThrow();
  });
});
