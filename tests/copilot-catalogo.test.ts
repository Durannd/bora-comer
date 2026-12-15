// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Ravi Close no copiloto da main: catalogo_vivo (leitura), atualizar_catalogo e criar_checkout
// (cartão → confirmação → fato no banco), com o Gemini roteirizado. Cobre o loop central do hackathon
// ("acabou X" vira fato auditável no catálogo vivo) e as travas de papel (RBAC + exceção da demo).
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { bootWorld, type ScriptTurn } from "./eval/harness";

const modules = import.meta.glob("../convex/**/*.ts");

const call = (name: string, args: Record<string, unknown>) => ({ functionCall: { name, args } });
const text = (t: string) => ({ text: t });

async function web(name: string) {
  const script: ScriptTurn[] = [];
  const w = await bootWorld(name, { script });
  const as = w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` });
  const ask = async (q: string) => {
    const n0 = (await w.assistantMessages()).length;
    await as.mutation(api.copilot.send, { businessId: w.ids.business, text: q });
    await w.drain();
    return (await w.assistantMessages()).slice(n0);
  };
  return { w, script, ask, as };
}

const catalogRows = (w: Awaited<ReturnType<typeof web>>["w"]) =>
  w.t.run((ctx) => ctx.db.query("catalogItems").collect());

describe("copiloto · catálogo vivo e checkout (Ravi Close)", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "chave-de-teste";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('"acabou o smash" vira cartão e, na confirmação, fato auditável no catálogo vivo', async () => {
    const { w, script, ask, as } = await web("catalogo-acabou");
    script.push(
      () => [call("atualizar_catalogo", { nome: "Smash duplo", disponibilidade: "acabou", observacao: "acabou o smash" })],
      () => [text("Anotado: posso marcar o Smash duplo como acabou?")],
    );
    const msgs = await ask("acabou o smash");
    const card = msgs.find((m) => m.pendingAction?.tool === "atualizar_catalogo");
    expect(card, "a resposta traz o cartão de atualização do catálogo").toBeTruthy();
    expect(card!.pendingAction!.label).toMatch(/Atualizar no catálogo: “Smash duplo” · disponibilidade acabou/);

    await as.mutation(api.copilot.confirmAction, { messageId: card!._id, accept: true });
    await w.drain();

    const rows = await catalogRows(w);
    const smash = rows.find((r) => r.name === "Smash duplo")!;
    expect(smash.availability).toBe("acabou");
    // O fato fica na trilha auditável com o texto do dono e o ator copiloto.
    const events = await w.t.run((ctx) => ctx.db.query("catalogEvents").collect());
    expect(events.some((e) => e.itemId === smash._id && e.actor === "copilot" && /acabou o smash/.test(e.text))).toBe(true);
  });

  it("checkout: lê o catálogo, cria o pedido confirmado e devolve o link /checkout/<code>", async () => {
    const { w, script, ask, as } = await web("catalogo-checkout");
    const seen: string[] = [];
    script.push(
      () => [call("catalogo_vivo", {})],
      (body) => {
        // A volta seguinte do modelo tem a resposta da leitura com os itens e preços reais.
        seen.push(JSON.stringify(body.contents));
        return [call("criar_checkout", { nome: "Smash duplo", quantidade: 2, origem: "whatsapp" })];
      },
      () => [text("Checkout criado, o link está aí no cartão.")],
    );
    const msgs = await ask("cria um checkout de 2 smash duplo para mandar no whatsapp");
    // 1) catalogo_vivo rolou como leitura e o modelo recebeu os itens com preço/estoque.
    const readTurn = seen[0] ?? "";
    expect(readTurn).toContain("Smash duplo");
    expect(readTurn).toContain("3200");
    // 2) o cartão de checkout veio com o rótulo calculado no servidor (2 × R$ 32,00).
    const card = msgs.find((m) => m.pendingAction?.tool === "criar_checkout");
    expect(card, "a resposta traz o cartão de checkout").toBeTruthy();
    expect(card!.pendingAction!.label).toMatch(/Criar link de pagamento de 2 × “Smash duplo” por R\$ 64,00/);

    await as.mutation(api.copilot.confirmAction, { messageId: card!._id, accept: true });
    await w.drain();

    const orders = await w.t.run((ctx) => ctx.db.query("salesOrders").collect());
    expect(orders).toHaveLength(1);
    const order = orders[0];
    expect(order.quantity).toBe(2);
    expect(order.totalCents).toBe(6400);
    expect(order.chargeCents).toBe(6400);
    expect(order.chargeType).toBe("total");
    expect(order.sourceChannel).toBe("whatsapp");
    expect(order.businessId).toBe(w.ids.business);
    expect(order.code).toBeTruthy();
    // A confirmação registra o link no resultado da ferramenta.
    const confirmed = (await w.assistantMessages()).flatMap((m) => m.toolCalls ?? []).find((c) => c.name === "criar_checkout" && c.status === "confirmada");
    expect(confirmed, "a ferramenta consta confirmada na conversa").toBeTruthy();
  });

  it("checkout de item acabou/sem estoque nem vira cartão: a proposta volta com o motivo", async () => {
    const { w, script, ask } = await web("catalogo-checkout-acabou");
    script.push(
      () => [call("criar_checkout", { nome: "Burger vegetariano" })],
      // O erro da validação volta ao modelo, que explica sem inventar disponibilidade.
      () => [text("O burger vegetariano acabou, não dá para criar checkout dele agora.")],
    );
    const msgs = await ask("cria um checkout do burger vegetariano");
    expect(msgs.some((m) => m.pendingAction?.tool === "criar_checkout")).toBe(false);
    expect(await w.t.run((ctx) => ctx.db.query("salesOrders").collect())).toHaveLength(0);
  });

  it("vendas_e_atribuicao fecha o loop com receita por canal/link/post, sem vazar comprador", async () => {
    const { w, script, ask } = await web("vendas-atribuicao");
    const now = Date.now();
    await w.t.run(async (ctx) => {
      const linkId = await ctx.db.insert("trackedLinks", {
        businessId: w.ids.business,
        code: "postsmash",
        origin: "post",
        postId: w.ids.agendado,
        label: "Link do smash",
        message: "Peça pelo link",
        target: "loja",
        active: true,
        clicks: 0,
        createdAt: now,
      });
      const baseOrder = {
        businessId: w.ids.business,
        quantity: 1,
        chargeType: "total" as const,
        recipientWallet: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7",
        paymentToken: "SOL" as const,
        paymentCluster: "devnet" as const,
        reference: `ref-${now}`,
        quoteAttempts: 1,
        confirmAttempts: 0,
        expiresAt: now + 600000,
        createdAt: now,
        updatedAt: now,
      };
      await ctx.db.insert("salesOrders", {
        ...baseOrder,
        code: `PAGO${now}`,
        title: "Molho atribuído",
        quantity: 2,
        totalCents: 1000,
        chargeCents: 1000,
        status: "pago",
        paidAt: now,
        buyerName: "Maria Secreta",
        buyerContact: "5541999999999",
        buyerSessionToken: "sessao-secreta",
        sourceChannel: "conversa",
        sourceLinkId: linkId,
        sourcePostId: w.ids.agendado,
        utmSource: "telegram",
        utmMedium: "agente",
        utmCampaign: "post_smash",
      });
      await ctx.db.insert("salesOrders", {
        ...baseOrder,
        code: `ABERTO${now}`,
        title: "Smash em aberto",
        totalCents: 3200,
        chargeCents: 3200,
        status: "pendente",
        sourceChannel: "loja",
      });
    });
    const seen: string[] = [];
    script.push(
      () => [call("vendas_e_atribuicao", {})],
      (body) => {
        seen.push(JSON.stringify(body.contents));
        return [text("A conversa vendeu e eu sei de onde veio.")];
      },
    );
    await ask("quanto vendeu pela conversa esse mês?");
    const readTurn = seen[0] ?? "";
    expect(readTurn).toContain("vendas_e_atribuicao");
    expect(readTurn).toContain("receita_confirmada");
    expect(readTurn).toContain("pagamentos_abertos");
    expect(readTurn).toContain("Molho atribuído");
    expect(readTurn).toContain("Link do smash");
    expect(readTurn).toContain("Noite do hambúrguer");
    expect(readTurn).toContain("telegram");
    expect(readTurn).toContain("post_smash");
    expect(readTurn).not.toContain("Maria Secreta");
    expect(readTurn).not.toContain("5541999999999");
    expect(readTurn).not.toContain("sessao-secreta");
  });

  it("convidado da demo testa o catálogo (exceção da demo); leitura/atendimento não", async () => {
    const w = await bootWorld("catalogo-rbac", { script: [] });
    // Convidado na demo: a proposta passa (é o jeito de testar o Ravi Close na demonstração).
    const guestThread = await w.t.run(async (ctx) =>
      ctx.db.insert("chatThreads", { businessId: w.ids.business, userId: w.ids.guest, title: "t", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const asGuest = await w.t.query(internal.copilot.proposeWrite, {
      threadId: guestThread,
      tool: "atualizar_catalogo",
      args: JSON.stringify({ nome: "Smash duplo", disponibilidade: "acabou" }),
    });
    expect(asGuest).not.toHaveProperty("erro");

    // Papel de leitura: negado já na proposta, com a mensagem de permissão.
    const now = Date.now();
    const readerUser = await w.t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "leitura@exemplo.com" });
      await ctx.db.insert("memberships", { userId, businessId: w.ids.business, role: "leitura", createdAt: now });
      return userId;
    });
    const readerThread = await w.t.run(async (ctx) =>
      ctx.db.insert("chatThreads", { businessId: w.ids.business, userId: readerUser, title: "t", createdAt: now, updatedAt: now }),
    );
    for (const tool of ["atualizar_catalogo", "criar_checkout"] as const) {
      const denied = await w.t.query(internal.copilot.proposeWrite, {
        threadId: readerThread,
        tool,
        args: JSON.stringify(tool === "atualizar_catalogo" ? { nome: "Smash duplo", disponibilidade: "acabou" } : { nome: "Smash duplo" }),
      });
      expect(denied, `${tool} negado para leitura`).toHaveProperty("erro");
    }
    // Leitura continua podendo LER o catálogo (dados_ver).
    const tools = (await import("../convex/lib/copilot")).toolsFor("leitura");
    expect(tools.some((t) => t.name === "catalogo_vivo")).toBe(true);
    expect(tools.some((t) => t.name === "vendas_e_atribuicao")).toBe(true);
    expect(tools.some((t) => t.name === "atualizar_catalogo")).toBe(false);
  });

  it("convidado de negócio REAL (papel legado) não mexe no catálogo nem com a capacidade", async () => {
    // Defesa em profundidade: usuário REAL com membership convidado legada num negócio que não é demo.
    // (Anônimo nem chega aqui: membershipOf já barra visitante de demo em negócio real.)
    const t = convexTest(schema, modules);
    const now = Date.now();
    const ids = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { email: "maria@negocioreal.com" });
      const businessId = await ctx.db.insert("businesses", {
        slug: "real-x",
        name: "Negócio Real",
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
        salesWallet: { address: "Gv7kWrFVQULt5Uze8earpV751Gqo5UoyHwMjTHvG7by7", cluster: "devnet", connectedBy: "manual", token: "SOL", updatedAt: now },
      });
      await ctx.db.insert("memberships", { userId, businessId, role: "convidado", createdAt: now });
      const threadId = await ctx.db.insert("chatThreads", { businessId, userId, title: "t", createdAt: now, updatedAt: now });
      return { threadId };
    });
    for (const tool of ["atualizar_catalogo", "criar_checkout"] as const) {
      const out = await t.query(internal.copilot.proposeWrite, {
        threadId: ids.threadId,
        tool,
        args: JSON.stringify(tool === "atualizar_catalogo" ? { nome: "Smash duplo", disponibilidade: "acabou" } : { nome: "Smash duplo" }),
      });
      expect(out, `${tool} negado para convidado legado de negócio real`).toHaveProperty("erro");
    }
  });

  it("a proposta sem nenhum fato real pede o que mudou (não inventa dado)", async () => {
    const w = await bootWorld("catalogo-vazio", { script: [] });
    const threadId = await w.t.run(async (ctx) =>
      ctx.db.insert("chatThreads", { businessId: w.ids.business, userId: w.ids.demoUser, title: "t", createdAt: Date.now(), updatedAt: Date.now() }),
    );
    const out = await w.t.query(internal.copilot.proposeWrite, {
      threadId,
      tool: "atualizar_catalogo",
      args: JSON.stringify({ nome: "Smash duplo" }),
    });
    expect(out).toHaveProperty("erro");
    expect((out as { erro: string }).erro).toMatch(/faltou o que mudou/);
  });
});
