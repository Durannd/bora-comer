// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Conta de quem analisa o app na Meta: nasce com uma loja de teste com plano e nunca recebe link por e-mail.
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { REVISAO_EMAIL } from "../lib/demo-login";

const modules = import.meta.glob("../convex/**/*.ts");

describe("conta da análise da Meta", () => {
  it("cria a loja de teste com Premium uma vez só, e não renova o prazo a cada chamada", async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) => ctx.db.insert("users", { email: REVISAO_EMAIL }));
    const slug = await t.mutation(internal.revisao.garantirLoja, {});
    expect(await t.mutation(internal.revisao.garantirLoja, {})).toBe(slug);
    const { lojas, concessoes } = await t.run(async (ctx) => ({
      lojas: await ctx.db.query("businesses").collect(),
      concessoes: await ctx.db.query("accessGrants").collect(),
    }));
    expect(lojas).toHaveLength(1);
    expect(lojas[0]).toMatchObject({ isDemo: false, slug });
    expect(lojas[0].acesso?.at(-1)?.plano).toBe("premium");
    expect(concessoes).toHaveLength(1);
  });

  it("sem a conta criada, não inventa loja", async () => {
    const t = convexTest(schema, modules);
    await expect(t.mutation(internal.revisao.garantirLoja, {})).rejects.toThrow("não encontrada");
  });
});
