// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "casa",
      name: "Casa Teste",
      niche: "cafeteria",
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
    return { userId, businessId };
  });
  return { t, ids, as: t.withIdentity({ subject: `${ids.userId}|sessao` }) };
}

describe("informações operacionais do cliente", () => {
  it("salva fatos canônicos públicos e substitui sem duplicar", async () => {
    const { ids, as } = await setup();
    await as.mutation(api.knowledge.saveOperationalFacts, {
      businessId: ids.businessId,
      hours: "Terça a sábado, 11h às 22h",
      address: "Rua das Flores, 100",
      phone: "(41) 99999-0000",
      site: "www.exemplo.com.br",
      cancellation: "Cancelamento sem custo até 2h antes",
    });
    let rows = await as.query(api.knowledge.list, { businessId: ids.businessId });
    expect(rows.filter((row) => row.text.startsWith("Horário de funcionamento:"))).toHaveLength(1);
    expect(rows.some((row) => row.text === "Endereço: Rua das Flores, 100")).toBe(true);
    expect(rows.some((row) => row.text === "Site oficial: https://www.exemplo.com.br")).toBe(true);

    await as.mutation(api.knowledge.saveOperationalFacts, {
      businessId: ids.businessId,
      hours: "Todos os dias, 12h às 23h",
      address: "Rua das Flores, 100",
    });
    rows = await as.query(api.knowledge.list, { businessId: ids.businessId });
    expect(rows.filter((row) => row.text.startsWith("Horário de funcionamento:"))).toHaveLength(1);
    expect(rows.find((row) => row.text.startsWith("Horário de funcionamento:"))?.text).toContain("Todos os dias");
    expect(rows.filter((row) => row.text.startsWith("Endereço:"))).toHaveLength(1);
  });

  it("valida telefone e site sem aceitar texto qualquer", async () => {
    const { ids, as } = await setup();
    await expect(as.mutation(api.knowledge.saveOperationalFacts, { businessId: ids.businessId, phone: "123" })).rejects.toThrow(/Telefone/);
    await expect(as.mutation(api.knowledge.saveOperationalFacts, { businessId: ids.businessId, site: "sem pontos nem dominio" })).rejects.toThrow(/Site inválido/);
  });
});
