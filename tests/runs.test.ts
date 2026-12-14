// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

describe("registro de execuções dos agentes", () => {
  it("limita o log e busca o run mais recente por agente sem varrer o histórico na UI", async () => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "dono@exemplo.com" });
      const businessId = await ctx.db.insert("businesses", {
        slug: "negocio",
        name: "Negócio",
        niche: "loja",
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: 0,
        longitude: 0,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
      });
      await ctx.db.insert("memberships", { userId, businessId, role: "dono", createdAt: Date.now() });
      const older = await ctx.db.insert("agentRuns", {
        businessId,
        agent: "maya",
        task: "antigo",
        status: "ok",
        logs: [],
        startedAt: 100,
        finishedAt: 200,
      });
      const latest = await ctx.db.insert("agentRuns", {
        businessId,
        agent: "maya",
        task: "novo",
        status: "rodando",
        logs: [],
        startedAt: 300,
      });
      await ctx.db.insert("agentRuns", {
        businessId,
        agent: "lia",
        task: "escuta",
        status: "ok",
        logs: [],
        startedAt: 250,
        finishedAt: 260,
      });
      return { userId, businessId, older, latest };
    });
    const asOwner = t.withIdentity({ subject: `${ids.userId}|sessao` });

    for (let i = 1; i <= 15; i++) await t.mutation(internal.runs.log, { runId: ids.latest, line: `linha ${i}` });

    const latestMaya = await asOwner.query(api.runs.latest, { businessId: ids.businessId, agent: "maya" });
    expect(latestMaya?._id).toBe(ids.latest);
    expect(latestMaya?._id).not.toBe(ids.older);
    expect(latestMaya?.logs).toHaveLength(12);
    expect(latestMaya?.logs[0]).toBe("linha 4");
    expect(latestMaya?.logs.at(-1)).toBe("linha 15");

    const byAgent = await asOwner.query(api.runs.latestByAgent, { businessId: ids.businessId });
    expect(byAgent.filter((r) => r.agent === "maya")).toHaveLength(1);
    expect(byAgent.find((r) => r.agent === "lia")?.task).toBe("escuta");
  });
});
