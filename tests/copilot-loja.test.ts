// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Configuração da página pública da loja pelo copiloto: proposta com aviso, escrita confirmada,
// trava de checkout no modo só-informações e desfazer do tema/modo.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { resolvePendingAction } from "../convex/copilot";
import { toolsFor } from "../convex/lib/copilot";
import { ferramentasDo, grupoDe } from "../convex/lib/ferramentasSobDemanda";
import { membershipOf } from "../convex/lib/tenancy";

const modules = import.meta.glob("../convex/**/*.ts");

async function setup(role: "dono" | "marketing" = "dono") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", { email: "dono@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real",
      name: "Burger Real",
      niche: "hamburgueria",
      city: "Curitiba, PR",
      neighborhood: "Centro",
      latitude: 0,
      longitude: 0,
      audience: "",
      tone: "",
      menuHighlights: [],
      ctas: {},
      goal: "",
      isDemo: false,
      storeActive: true,
      salesWallet: { address: "BPixnFDoW8A7rbJYvvK3PpPu5gEQNFYdHKPUZdHnu7pX", cluster: "devnet" as const, connectedBy: "manual" as const, token: "USDC" as const, updatedAt: now },
    });
    await ctx.db.insert("memberships", { userId, businessId, role, createdAt: now });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId, title: "t", createdAt: now, updatedAt: now });
    const catalogItemId = await ctx.db.insert("catalogItems", {
      businessId,
      name: "Smash duplo",
      kind: "produto",
      priceCents: 3290,
      currency: "BRL",
      availability: "disponivel",
      active: true,
      source: "manual",
      createdAt: now,
      updatedAt: now,
    });
    return { userId, businessId, threadId, catalogItemId };
  });
  const propose = (tool: string, args: Record<string, unknown> = {}) =>
    t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(args) });
  const card = async (tool: string, args: Record<string, unknown> = {}) => {
    const p = await propose(tool, args);
    if (!("label" in p)) throw new Error(JSON.stringify(p));
    const packed = JSON.stringify(p.args);
    return t.run((ctx) =>
      ctx.db.insert("chatMessages", {
        threadId: ids.threadId,
        role: "assistant",
        content: "Posso?",
        status: "ok",
        createdAt: Date.now(),
        pendingAction: { tool, args: packed, label: p.label },
        pendingActions: [{ tool, args: packed, label: p.label }],
        toolCalls: [{ name: tool, args: packed, status: "aguardando_confirmacao" }],
      }),
    );
  };
  const confirm = (messageId: Id<"chatMessages">) =>
    t.run(async (ctx) => {
      const msg = (await ctx.db.get(messageId))!;
      const thread = (await ctx.db.get(ids.threadId))!;
      const tenant = (await membershipOf(ctx, ids.userId, ids.businessId))!;
      return resolvePendingAction(ctx as never, { msg, thread, tenant, accept: true, channel: "web" });
    });
  const business = () => t.run(async (ctx) => ctx.db.get(ids.businessId));
  return { t, ids, propose, card, confirm, business };
}

describe("configurar_loja no copiloto", () => {
  it("propõe modo só-informações com aviso claro e confirma a escrita", async () => {
    const w = await setup();
    const p = await w.propose("configurar_loja", { modo: "vitrine" });
    expect(p).not.toHaveProperty("erro");
    if (!("label" in p)) throw new Error("sem cartão");
    expect(p.label).toMatch(/parar de cobrar online e só mostrar informações/);
    expect(p.label).toMatch(/não fecham pagamento online/);
    expect(p.args).toMatchObject({ modo: "vitrine", antes_modo: "venda", antes_template: "balcao", antes_movimento: "suave" });
    expect((await w.confirm(await w.card("configurar_loja", { modo: "vitrine" }))).ok).toBe(true);
    expect((await w.business())?.storeMode).toBe("vitrine");
  });

  it("tema e movimento são aplicados juntos e o desfazer restaura os valores anteriores", async () => {
    const w = await setup();
    expect((await w.confirm(await w.card("configurar_loja", { template: "editorial", movimento: "minimo" }))).ok).toBe(true);
    expect((await w.business())?.storeTheme).toEqual({ template: "editorial", motion: "minimo" });
    expect((await w.confirm(await w.card("desfazer"))).ok).toBe(true);
    expect((await w.business())?.storeTheme).toEqual({ template: "balcao", motion: "suave" });
  });

  it("sem mudança real não vira cartão e modo inválido é recusado", async () => {
    const w = await setup();
    expect(await w.propose("configurar_loja", { modo: "venda" })).toMatchObject({ erro: expect.stringMatching(/já está assim/) });
    expect(await w.propose("configurar_loja", { modo: "venda online" })).toMatchObject({ erro: expect.stringMatching(/modo inválido/) });
    expect(await w.propose("configurar_loja", {})).toMatchObject({ erro: expect.stringMatching(/diga o que mudar/) });
  });

  it("modo só-informações impede proposta de link de pagamento pelo copiloto", async () => {
    const w = await setup();
    expect((await w.confirm(await w.card("configurar_loja", { modo: "vitrine" }))).ok).toBe(true);
    expect(await w.propose("criar_checkout", { item_id: w.ids.catalogItemId })).toMatchObject({ erro: expect.stringMatching(/modo só informações/) });
  });


  it("pedido de vitrine/movimento entra no grupo casa com a ferramenta disponível", () => {
    expect(grupoDe("muda o movimento da vitrine")).toBe("casa");
    expect(grupoDe("quero vender online")).toBe("casa");
    expect(ferramentasDo("casa", toolsFor("dono")).map((tool) => tool.name)).toContain("configurar_loja");
  });

  it("papel sem catalogo_editar não recebe nem propõe a ferramenta", async () => {
    expect(toolsFor("dono").map((tool) => tool.name)).toContain("configurar_loja");
    expect(toolsFor("operacao").map((tool) => tool.name)).toContain("configurar_loja");
    expect(toolsFor("marketing").map((tool) => tool.name)).not.toContain("configurar_loja");
    const w = await setup("marketing");
    expect(await w.propose("configurar_loja", { modo: "vitrine" })).toHaveProperty("erro");
  });
});
