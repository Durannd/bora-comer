// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Plano determinístico da Maya para negócio novo (sem Gemini e ainda sem dados): precisa destravar
// ativação com ações reais, sem fingir que há rascunhos de avaliação e sem vazar vocabulário de restaurante.
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const ENV = { ...process.env };

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.LLM_PROVIDER;
});
afterEach(() => {
  process.env = { ...ENV };
});

async function setup() {
  const t = convexTest(schema, modules);
  const createBusiness = async (type: "produtos_fisicos" | "servicos") =>
    t.run((ctx) =>
      ctx.db.insert("businesses", {
        slug: `biz-${type}`,
        name: type === "servicos" ? "Studio da Rosa" : "Loja da Rosa",
        niche: type === "servicos" ? "salão de beleza" : "loja de roupas",
        businessType: type,
        city: "Curitiba, PR",
        neighborhood: "Mercês",
        latitude: -25.4,
        longitude: -49.2,
        audience: "clientes do bairro",
        tone: "direto e caloroso",
        menuHighlights: type === "servicos" ? ["corte feminino"] : ["vestido midi"],
        ctas: {},
        goal: "",
      }),
    );
  const actionsOf = async (businessId: string) =>
    t.run(async (ctx) => ctx.db.query("actions").withIndex("by_business", (q) => q.eq("businessId", businessId as never)).collect());
  return { t, createBusiness, actionsOf };
}

describe("plano determinístico da Maya para primeiro uso", () => {
  it("negócio novo de produtos recebe ações de ativação, não uma avaliação inexistente", async () => {
    const { t, createBusiness, actionsOf } = await setup();
    const businessId = await createBusiness("produtos_fisicos");
    const count = await t.action(internal.maya.plan, { businessId: businessId as never });
    const actions = await actionsOf(businessId);
    const text = JSON.stringify(actions);

    expect(count).toBe(actions.length);
    expect(actions.length).toBeGreaterThanOrEqual(4);
    expect(text).toContain("Conectar uma fonte de avaliações");
    expect(text).toContain("Enviar 3 fotos reais do negócio");
    expect(text).toContain("Cadastrar o WhatsApp de contato");
    expect(text).toContain("Cadastrar um fato ou oferta real");
    expect(text).not.toContain("A Lia deixou rascunhos");
    expect(text).not.toMatch(/prato|cardápio|cozinha|chapa|iFood/);
  });

  it("com mídia pronta, usa o item real da vertical para o primeiro post", async () => {
    const { t, createBusiness, actionsOf } = await setup();
    const businessId = await createBusiness("servicos");
    await t.run(async (ctx) => {
      await ctx.db.insert("media", {
        businessId: businessId as never,
        filename: "corte.mp4",
        contentType: "video/mp4",
        kind: "video",
        status: "pronto",
        createdAt: Date.now(),
      });
      await ctx.db.insert("knowledge", {
        businessId: businessId as never,
        kind: "fato",
        text: "Atendimento com hora marcada",
        createdAt: Date.now(),
      });
    });
    await t.action(internal.maya.plan, { businessId: businessId as never });
    const actions = await actionsOf(businessId);
    const text = JSON.stringify(actions);

    expect(text).toContain("Post: mostrar corte feminino de verdade");
    expect(text).toContain("Peça um orçamento pelo WhatsApp");
    expect(text).toContain("Pedir avaliação a 3 clientes satisfeitos");
    expect(text).not.toContain("Enviar 3 fotos reais");
    expect(text).not.toMatch(/prato|cardápio|cozinha|chapa|iFood/);
  });

  it("com avaliação pendente, pede revisão com contagem real em vez de frase genérica", async () => {
    const { t, createBusiness, actionsOf } = await setup();
    const businessId = await createBusiness("produtos_fisicos");
    await t.run((ctx) =>
      ctx.db.insert("signals", {
        businessId: businessId as never,
        source: "google",
        kind: "review",
        author: "Cliente #ABC",
        rating: 1,
        text: "Produto chegou com defeito",
        date: Date.now(),
        sentiment: "negativo",
        themes: ["qualidade"],
        analyzed: true,
      }),
    );
    await t.action(internal.maya.plan, { businessId: businessId as never });
    const text = JSON.stringify(await actionsOf(businessId));

    expect(text).toContain("Revisar as respostas esperando aprovação");
    expect(text).toContain("Há 1 avaliação ou comentário esperando resposta");
    expect(text).not.toContain("A Lia deixou rascunhos");
  });
});
