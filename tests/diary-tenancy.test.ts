// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Diário do dia no banco: na demo cada visitante só vê (e só alimenta os motores com) as próprias anotações;
// outro negócio nunca vê; o ciclo sem usuário não lê nada da demo; o áudio validado é apagado.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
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
    };
    const guestA = await ctx.db.insert("users", { isAnonymous: true });
    const guestB = await ctx.db.insert("users", { isAnonymous: true });
    const owner = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const staff = await ctx.db.insert("users", { email: "equipe@exemplo.com" });
    const demo = await ctx.db.insert("businesses", { ...base, slug: "demo-x", name: "Demo", isDemo: true });
    const real = await ctx.db.insert("businesses", { ...base, slug: "real", name: "Real", isDemo: false });
    await ctx.db.insert("memberships", { userId: guestA, businessId: demo, role: "convidado", createdAt: now });
    await ctx.db.insert("memberships", { userId: guestB, businessId: demo, role: "convidado", createdAt: now });
    await ctx.db.insert("memberships", { userId: owner, businessId: real, role: "dono", createdAt: now });
    await ctx.db.insert("memberships", { userId: staff, businessId: real, role: "equipe", createdAt: now });
    return { guestA, guestB, owner, staff, demo, real };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|sessao-${userId}` });
  return { t, ids, as };
}

const ENV = { ...process.env };
beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.LLM_PROVIDER;
  process.env.DEMO_DAILY_BUDGET_UNITS = "150";
});
afterEach(() => {
  process.env = { ...ENV };
});

describe("diário do dia · isolamento", () => {
  it("convidado da demo só vê as próprias anotações (tela, motores e ciclo sem usuário)", async () => {
    const { t, ids, as } = await setup();
    const a = as(ids.guestA);
    const b = as(ids.guestB);
    const entryA = await a.mutation(api.diary.add, { businessId: ids.demo, text: "Acabou a costela hoje, chegou maracujá.", kind: "texto" });

    const mine = await a.query(api.diary.today, { businessId: ids.demo });
    expect(mine.entries).toHaveLength(1);
    expect(mine.entries[0].mine).toBe(true);
    expect(mine.tags.acabou).toContain("costela");

    expect((await b.query(api.diary.today, { businessId: ids.demo })).entries).toEqual([]);
    const engineB = await t.query(internal.diary.forEngine, { businessId: ids.demo, userId: ids.guestB });
    expect(engineB.count).toBe(0);
    const engineNone = await t.query(internal.diary.forEngine, { businessId: ids.demo });
    expect(engineNone.count).toBe(0);
    const engineA = await t.query(internal.diary.forEngine, { businessId: ids.demo, userId: ids.guestA });
    expect(engineA).toMatchObject({ count: 1, guestUserId: ids.guestA });
    expect(engineA.tags.acabou).toContain("costela");

    // B não apaga a anotação de A; outro negócio nem enxerga.
    await expect(b.mutation(api.diary.remove, { entryId: entryA })).rejects.toThrow(/Item não encontrado/);
    await expect(as(ids.owner).query(api.diary.today, { businessId: ids.demo })).rejects.toThrow(/Sem acesso/);
    await expect(as(ids.owner).mutation(api.diary.remove, { entryId: entryA })).rejects.toThrow(/Item não encontrado/);
    await a.mutation(api.diary.remove, { entryId: entryA });
    expect((await a.query(api.diary.today, { businessId: ids.demo })).entries).toEqual([]);
  });

  it("o plano da demo (de todos) não usa nem registra o diário de um convidado", async () => {
    const { t, ids, as } = await setup();
    await as(ids.guestA).mutation(api.diary.add, { businessId: ids.demo, text: "Acabou a costela hoje.", kind: "texto" });
    await t.action(internal.maya.plan, { businessId: ids.demo, userId: ids.guestA });
    const leaked = await t.run(async (ctx) => {
      const runs = await ctx.db.query("agentRuns").collect();
      const actions = await ctx.db.query("actions").collect();
      return JSON.stringify({ runs, actions });
    });
    expect(leaked).not.toMatch(/costela/i);
    expect(leaked).not.toContain("usedDiary");
  });

  it("negócio real: a equipe vê as do dono e o ciclo sem usuário usa o diário", async () => {
    const { t, ids, as } = await setup();
    await as(ids.owner).mutation(api.diary.add, { businessId: ids.real, text: "Hoje tem jogo, sem pudim.", kind: "voz" });
    const staffView = await as(ids.staff).query(api.diary.today, { businessId: ids.real });
    expect(staffView.entries).toHaveLength(1);
    expect(staffView.entries[0]).toMatchObject({ kind: "voz", mine: false });
    const engine = await t.query(internal.diary.forEngine, { businessId: ids.real });
    expect(engine.count).toBe(1);
    expect(engine.guestUserId).toBeNull();
    await expect(as(ids.guestA).mutation(api.diary.add, { businessId: ids.real, text: "oi", kind: "texto" })).rejects.toThrow(/Sem acesso/);
  });

  it("transcrição: recusa arquivo que não é áudio (sem apagar) e apaga o áudio mesmo sem Gemini", async () => {
    const { t, ids, as } = await setup();
    const image = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/jpeg" })));
    await expect(as(ids.guestA).action(api.diary.transcribe, { businessId: ids.demo, storageId: image })).rejects.toThrow(/não é um áudio/);
    expect(await t.run(async (ctx) => (await ctx.storage.get(image)) !== null)).toBe(true);

    const audio = await t.run((ctx) => ctx.storage.store(new Blob(["fake"], { type: "audio/webm;codecs=opus" })));
    await expect(as(ids.guestA).action(api.diary.transcribe, { businessId: ids.demo, storageId: audio })).rejects.toThrow(/Gemini/);
    expect(await t.run(async (ctx) => (await ctx.storage.get(audio)) !== null)).toBe(false);
  });
});
