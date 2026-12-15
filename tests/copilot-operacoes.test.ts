// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Fatos operacionais públicos pelo copiloto (salvar_endereco, salvar_telefone, salvar_politica):
// proposta e cartão, confirmação com upsert por prefixo (sem duplicar), placeholder recusado e desfazer.
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { operationalFactPlan, toolsFor } from "../convex/lib/copilot";
import { operationsFacts } from "../convex/lib/operations";
import { resolvePendingAction } from "../convex/copilot";
import { membershipOf } from "../convex/lib/tenancy";

const modules = import.meta.glob("../convex/**/*.ts");

// ---------- Plano puro (validação dos campos, sem banco) ----------

describe("plano do fato operacional", () => {
  const fields = { endereco: "", telefone: "", tipo: "", texto: "", fato: "" };

  it("endereço vira fato com o prefixo exato, em uma linha e dentro do teto", () => {
    const plan = operationalFactPlan("salvar_endereco", { ...fields, endereco: "Rua XV de Novembro,\n123,   Centro" });
    expect(plan).toMatchObject({ fato: "Endereço: Rua XV de Novembro, 123, Centro", valor: "Rua XV de Novembro, 123, Centro" });
    const longo = operationalFactPlan("salvar_endereco", { ...fields, endereco: `Rua ${"Comprida ".repeat(40)}` });
    expect((longo as { fato: string }).fato.length).toBeLessThanOrEqual(240);
    expect(operationalFactPlan("salvar_endereco", { ...fields, endereco: "rua" })).toHaveProperty("erro");
    expect(operationalFactPlan("salvar_endereco", fields)).toHaveProperty("erro");
  });

  it("telefone de exemplo ou incompleto não vira fato", () => {
    for (const ruim of ["(41) 99999-0000", "41 999990000", "11111111", "12345", "(41) 1234-5678"]) {
      expect(operationalFactPlan("salvar_telefone", { ...fields, telefone: ruim }), ruim).toHaveProperty("erro");
    }
    expect(operationalFactPlan("salvar_telefone", { ...fields, telefone: "(41) 3322-4455" })).toMatchObject({ fato: "Telefone: (41) 3322-4455" });
    expect(operationalFactPlan("salvar_telefone", { ...fields, telefone: "+55 41 98888-1111" })).toMatchObject({ fato: "Telefone: +55 41 98888-1111" });
  });

  it("política exige tipo válido e sai com o prefixo do tipo", () => {
    expect(operationalFactPlan("salvar_politica", { ...fields, tipo: "devolucao", texto: "em 7 dias" })).toHaveProperty("erro");
    expect(operationalFactPlan("salvar_politica", { ...fields, tipo: "entrega", texto: "" })).toHaveProperty("erro");
    expect(operationalFactPlan("salvar_politica", { ...fields, tipo: "troca", texto: "troca só em 7 dias" })).toMatchObject({
      fato: "Política de troca: troca só em 7 dias",
      prefix: "Política de troca: ",
    });
  });

  it("revalidação do clique: o fato montado é a fonte e o tipo sai do próprio prefixo", () => {
    const fato = "Política de entrega: não fazemos entrega";
    expect(operationalFactPlan("salvar_politica", { ...fields, fato })).toMatchObject({ fato, valor: "não fazemos entrega" });
    const endereco = operationalFactPlan("salvar_endereco", { ...fields, fato: "Endereço: Rua X, 10" });
    expect(endereco).toMatchObject({ fato: "Endereço: Rua X, 10", valor: "Rua X, 10" });
  });
});

// ---------- No banco: proposta, confirmação, upsert e desfazer ----------

async function setup(role: "dono" | "marketing" = "dono", seed: Array<{ kind: "fato" | "oferta"; text: string; audience?: "publico" }> = []) {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", { email: "a@exemplo.com" });
    const businessId = await ctx.db.insert("businesses", {
      slug: "real", name: "Burger Real", niche: "hamburgueria", city: "Curitiba, PR", neighborhood: "Centro", latitude: 0, longitude: 0,
      audience: "", tone: "", menuHighlights: [], ctas: { whatsapp: "+55 41 98765-4321" }, goal: "", isDemo: false,
    });
    await ctx.db.insert("memberships", { userId, businessId, role, createdAt: now });
    const threadId = await ctx.db.insert("chatThreads", { businessId, userId, title: "t", createdAt: now, updatedAt: now });
    for (const k of seed) await ctx.db.insert("knowledge", { businessId, kind: k.kind, text: k.text, ...(k.audience ? { audience: k.audience } : {}), createdAt: now });
    return { userId, businessId, threadId };
  });
  const propose = (tool: string, args: Record<string, unknown> = {}) =>
    t.query(internal.copilot.proposeWrite, { threadId: ids.threadId, tool, args: JSON.stringify(args) });
  /** Cartão na conversa + toque em Confirmar (o mesmo resolvePendingAction do site e dos canais). */
  const card = async (tool: string, args: Record<string, unknown> = {}) => {
    const p = await propose(tool, args);
    if (!("label" in p)) throw new Error(JSON.stringify(p));
    const a = JSON.stringify(p.args);
    return t.run((ctx) =>
      ctx.db.insert("chatMessages", {
        threadId: ids.threadId, role: "assistant", content: "Posso?", status: "ok", createdAt: Date.now(),
        pendingAction: { tool, args: a, label: p.label }, pendingActions: [{ tool, args: a, label: p.label }],
        toolCalls: [{ name: tool, args: a, status: "aguardando_confirmacao" }],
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
  const rows = () => t.run(async (ctx) => (await ctx.db.query("knowledge").collect()).map((k) => ({ kind: k.kind, text: k.text, audience: k.audience as "publico" | "atendimento" | undefined })));
  const facts = async () => (await rows()).map((k) => k.text);
  const archive = () => t.run(async (ctx) => (await ctx.db.query("knowledgeArchive").collect()).map((k) => ({ text: k.text, reason: k.reason })));
  const operations = async () => operationsFacts((await rows()) as never[], { menuHighlights: [], neighborhood: "Centro", city: "Curitiba, PR", ctas: {} });
  return { t, ids, propose, card, confirm, facts, rows, archive, operations };
}

describe("fatos operacionais no banco", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] }); // os jobs agendados não rodam aqui
  });

  it("endereço: proposta com o valor no cartão, confirmação grava público e o comprador já lê", async () => {
    const w = await setup();
    const p = await w.propose("salvar_endereco", { endereco: "Rua XV de Novembro, 123, Centro" });
    expect(p).not.toHaveProperty("erro");
    if (!("label" in p)) throw new Error("sem cartão");
    expect(p.label).toContain("Rua XV de Novembro, 123, Centro");
    expect(p.args).toEqual({ fato: "Endereço: Rua XV de Novembro, 123, Centro" });
    expect((await w.confirm(await w.card("salvar_endereco", { endereco: "Rua XV de Novembro, 123, Centro" }))).ok).toBe(true);
    expect(await w.facts()).toContain("Endereço: Rua XV de Novembro, 123, Centro");
    const row = (await w.rows()).find((k) => k.text.startsWith("Endereço:"));
    expect(row).toMatchObject({ kind: "fato", audience: "publico" });
    expect((await w.operations()).address).toBe("Rua XV de Novembro, 123, Centro");
  });

  it("endereço novo substitui o antigo sem duplicar e o antigo vai para o arquivo", async () => {
    const w = await setup("dono", [{ kind: "fato", text: "Endereço: Rua Antiga, 10", audience: "publico" }]);
    const p = await w.propose("salvar_endereco", { endereco: "Rua Nova, 456" });
    if (!("label" in p)) throw new Error(JSON.stringify(p));
    expect(p.label).toMatch(/No lugar de: “Rua Antiga, 10”/);
    expect(p.args).toMatchObject({ antes: "Endereço: Rua Antiga, 10" });
    await w.confirm(await w.card("salvar_endereco", { endereco: "Rua Nova, 456" }));
    expect((await w.facts()).filter((f) => /^endereço:/i.test(f))).toEqual(["Endereço: Rua Nova, 456"]);
    expect(await w.archive()).toEqual([{ text: "Endereço: Rua Antiga, 10", reason: "Endereço trocado pelo dono no Assistente" }]);
    // Outra troca em seguida continua com um só na base.
    await w.confirm(await w.card("salvar_endereco", { endereco: "Avenida Sete, 1000" }));
    expect((await w.facts()).filter((f) => /^endereço:/i.test(f))).toEqual(["Endereço: Avenida Sete, 1000"]);
  });

  it("mesmo endereço de novo não vira cartão", async () => {
    const w = await setup("dono", [{ kind: "fato", text: "Endereço: Rua Antiga, 10", audience: "publico" }]);
    expect(await w.propose("salvar_endereco", { endereco: "Rua Antiga, 10" })).toMatchObject({ erro: expect.stringMatching(/já está salvo assim/) });
  });

  it("telefone: placeholder recusado na proposta; número real vira contato do comprador", async () => {
    const w = await setup();
    expect(await w.propose("salvar_telefone", { telefone: "(41) 99999-0000" })).toHaveProperty("erro");
    expect(await w.propose("salvar_telefone", { telefone: "12345" })).toHaveProperty("erro");
    expect(await w.facts()).toHaveLength(0);
    await w.confirm(await w.card("salvar_telefone", { telefone: "(41) 3322-4455" }));
    expect(await w.facts()).toEqual(["Telefone: (41) 3322-4455"]);
    expect((await w.operations()).phone).toBe("(41) 3322-4455");
  });

  it("política: um tipo não derruba o outro; o mesmo tipo substitui sem duplicar", async () => {
    const w = await setup();
    await w.confirm(await w.card("salvar_politica", { tipo: "entrega", texto: "não fazemos entrega" }));
    await w.confirm(await w.card("salvar_politica", { tipo: "troca", texto: "troca só em 7 dias" }));
    expect(await w.facts()).toEqual(["Política de entrega: não fazemos entrega", "Política de troca: troca só em 7 dias"]);
    expect((await w.operations()).policies).toEqual(["Política de entrega: não fazemos entrega", "Política de troca: troca só em 7 dias"]);
    await w.confirm(await w.card("salvar_politica", { tipo: "entrega", texto: "entrega só no Centro, pedido mínimo R$ 30" }));
    expect((await w.facts()).filter((f) => /^política de entrega/i.test(f))).toEqual(["Política de entrega: entrega só no Centro, pedido mínimo R$ 30"]);
    expect((await w.facts()).filter((f) => /^política de troca/i.test(f))).toEqual(["Política de troca: troca só em 7 dias"]);
    expect(await w.propose("salvar_politica", { tipo: "devolucao", texto: "em 7 dias" })).toHaveProperty("erro");
  });

  it("política escrita à mão (caixa baixa) também entra no upsert", async () => {
    const w = await setup("dono", [{ kind: "fato", text: "política de entrega: só no bairro", audience: "publico" }]);
    await w.confirm(await w.card("salvar_politica", { tipo: "entrega", texto: "não fazemos entrega" }));
    expect((await w.facts()).filter((f) => /^política de entrega/i.test(f))).toEqual(["Política de entrega: não fazemos entrega"]);
  });

  it("desfazer restaura o fato anterior (com a audiência) e some com o novo", async () => {
    const w = await setup("dono", [{ kind: "fato", text: "Endereço: Rua Antiga, 10", audience: "publico" }]);
    await w.confirm(await w.card("salvar_endereco", { endereco: "Rua Nova, 456" }));
    expect((await w.facts()).filter((f) => /^endereço:/i.test(f))).toEqual(["Endereço: Rua Nova, 456"]);
    const undo = await w.card("desfazer");
    expect((await w.confirm(undo)).ok).toBe(true);
    const ativas = (await w.rows()).filter((k) => /^endereço:/i.test(k.text));
    expect(ativas).toHaveLength(1);
    expect(ativas[0]).toMatchObject({ text: "Endereço: Rua Antiga, 10", audience: "publico" });
    // O arquivo ficou só com o que o desfazer arquivou (o endereço novo), sem a cópia restaurada.
    expect((await w.archive()).map((a) => a.text)).toEqual(["Endereço: Rua Nova, 456"]);
  });

  it("desfazer de primeira gravação (sem anterior) tira o fato da base", async () => {
    const w = await setup();
    await w.confirm(await w.card("salvar_telefone", { telefone: "(41) 3322-4455" }));
    expect(await w.facts()).toEqual(["Telefone: (41) 3322-4455"]);
    await w.confirm(await w.card("desfazer"));
    expect(await w.facts()).toEqual([]);
  });

  it("desfazer é seguro quando o fato já mudou depois", async () => {
    const w = await setup();
    await w.confirm(await w.card("salvar_endereco", { endereco: "Rua Nova, 456" }));
    // O dono trocou de novo por fora (o texto gravado já não é o do cartão): não dá para voltar sozinho.
    const mexer = () =>
      w.t.run(async (ctx) => {
        const row = (await ctx.db.query("knowledge").first())!;
        await ctx.db.patch(row._id, { text: "Endereço: Outro Lugar, 1" });
      });
    await mexer();
    // A recusa já sai na proposta…
    expect(await w.propose("desfazer")).toMatchObject({ erro: expect.stringMatching(/já mudou depois/) });
    // …e, com o cartão aberto antes da mudança, na confirmação também (nada é escrito).
    const w2 = await setup();
    await w2.confirm(await w2.card("salvar_endereco", { endereco: "Rua Nova, 456" }));
    const undo = await w2.card("desfazer");
    await w2.t.run(async (ctx) => {
      const row = (await ctx.db.query("knowledge").first())!;
      await ctx.db.patch(row._id, { text: "Endereço: Outro Lugar, 1" });
    });
    expect((await w2.confirm(undo)).ok).toBe(false);
    expect(await w2.facts()).toEqual(["Endereço: Outro Lugar, 1"]);
  });

  it("papel sem negocio_editar não propõe; ferramentas ficam fora da lista do papel", async () => {
    const names = (r: Parameters<typeof toolsFor>[0]) => toolsFor(r).map((t) => t.name);
    for (const tool of ["salvar_endereco", "salvar_telefone", "salvar_politica"]) {
      expect(names("dono")).toContain(tool);
      expect(names("equipe")).toContain(tool);
      expect(names("marketing")).not.toContain(tool);
      expect(names("operacao")).not.toContain(tool);
      expect(names("leitura")).not.toContain(tool);
    }
    const w = await setup("marketing");
    expect(await w.propose("salvar_endereco", { endereco: "Rua Nova, 456" })).toHaveProperty("erro");
    expect(await w.propose("salvar_politica", { tipo: "entrega", texto: "não fazemos entrega" })).toHaveProperty("erro");
  });
});
