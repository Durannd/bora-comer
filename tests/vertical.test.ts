import { describe, expect, it } from "vitest";
import { upcomingDates } from "../convex/lib/calendar";
import { linkMessage } from "../convex/lib/clicks";
import { classifyHeuristic, heuristicReply, sanitizeReply } from "../convex/lib/heuristics";
import { buildPrompts } from "../convex/lib/visibility";
import { businessTypeOf, inferBusinessType, usesIfood, verticalProfile } from "../convex/lib/vertical";
import { defaultOwner, deriveTheme, ownerOptionsFor, shiftOptionsFor } from "../convex/lib/workOrders";
import { bestSlot } from "../convex/lib/schedule";
import { cardsFor } from "../components/app/integrations-connect";

describe("vertical central", () => {
  it("infere produtos, serviços e alimentação pelo nicho", () => {
    expect(inferBusinessType("loja de roupas femininas")).toBe("produtos_fisicos");
    expect(inferBusinessType("petshop")).toBe("produtos_fisicos");
    expect(inferBusinessType("salão de beleza")).toBe("servicos");
    expect(inferBusinessType("eletricista residencial")).toBe("servicos");
    expect(inferBusinessType("lava jato automotivo")).toBe("servicos");
    expect(inferBusinessType("estúdio de tatuagem")).toBe("servicos");
    expect(inferBusinessType("sapataria do centro")).toBe("produtos_fisicos");
    expect(inferBusinessType("loja de brinquedos")).toBe("produtos_fisicos");
    expect(inferBusinessType("hamburgueria artesanal")).toBe("alimentacao");
    expect(businessTypeOf({ niche: "barbearia" })).toBe("servicos");
    expect(businessTypeOf({ businessType: "produtos_fisicos", niche: "hamburgueria" })).toBe("produtos_fisicos");
    expect(usesIfood("alimentacao")).toBe(true);
    expect(usesIfood("produtos_fisicos")).toBe(false);
    expect(usesIfood("servicos")).toBe(false);
  });

  it("perfis trazem vocabulário e operação próprios", () => {
    expect(verticalProfile("produtos_fisicos").itemPlural).toBe("produtos");
    expect(verticalProfile("produtos_fisicos").catalogLabel).toBe("catálogo");
    expect(verticalProfile("servicos").conversionPlural).toBe("orçamentos");
    expect(verticalProfile("servicos").orderReference).toMatch(/protocolo|agendado/);
    expect(verticalProfile("produtos_fisicos").forbiddenFoodNote).toMatch(/Não use vocabulário de restaurante/);
  });
});

describe("classificação e respostas por vertical", () => {
  it("produto classifica defeito e estoque sem temas de comida", () => {
    const out = classifyHeuristic("O produto veio com defeito e não tinha reposição no estoque", 1, "produtos_fisicos");
    expect(out.sentiment).toBe("negativo");
    expect(out.themes).toEqual(expect.arrayContaining(["qualidade", "estoque"]));
    expect(out.themes).not.toContain("sabor");
    expect(out.themes).not.toContain("cardapio");
  });

  it("serviço classifica agenda e prazo", () => {
    const out = classifyHeuristic("Remarcaram meu horário e atrasou de novo", 2, "servicos");
    expect(out.themes).toEqual(expect.arrayContaining(["agendamento", "prazo"]));
  });

  it("resposta de serviço pede protocolo/agendamento, não número de pedido", () => {
    const review = { source: "google", text: "Cobrança indevida depois do atendimento", rating: 1, themes: ["cobranca"], sentiment: "negativo" };
    const draft = heuristicReply(review, null, "servicos");
    expect(draft).toMatch(/protocolo ou horário agendado/);
    expect(draft).not.toMatch(/número do pedido/);
  });

  it("trava de serviço rejeita rascunho que peça número de pedido", () => {
    const review = { source: "google", text: "Cobrança indevida depois do atendimento", rating: 1, themes: ["cobranca"], sentiment: "negativo" };
    const draft = sanitizeReply("Sentimos muito. Nos chame com o número do pedido para resolvermos.", review, null, "servicos");
    expect(draft).toMatch(/protocolo ou horário agendado/);
    expect(draft).not.toMatch(/número do pedido/);
  });
});


describe("conectores por vertical", () => {
  it("fora de alimentação some o campo, a sincronização e a copy de iFood", () => {
    for (const type of ["produtos_fisicos", "servicos"] as const) {
      const cards = cardsFor(type);
      const text = JSON.stringify(cards);
      expect(text).not.toContain("ifoodUrl");
      expect(text).not.toContain("apify_ifood");
      expect(text).not.toContain("iFood");
    }
  });

  it("alimentação mantém iFood por compatibilidade e canal real", () => {
    const text = JSON.stringify(cardsFor("alimentacao"));
    expect(text).toContain("ifoodUrl");
    expect(text).toContain("apify_ifood");
    expect(text).toContain("iFood");
  });
});

describe("ordens de serviço por vertical", () => {
  it("usa responsáveis e turnos da vertical", () => {
    expect(ownerOptionsFor("produtos_fisicos")).toEqual(["operacao", "logistica", "atendimento", "dono"]);
    expect(ownerOptionsFor("servicos")).toEqual(["equipe", "atendimento", "dono"]);
    expect(shiftOptionsFor("produtos_fisicos")).toEqual(["manha", "tarde", "todos"]);
    expect(defaultOwner("estoque", "produtos_fisicos")).toBe("operacao");
    expect(defaultOwner("execucao", "servicos")).toBe("equipe");
  });

  it("não deriva tema de comida para produto ou serviço", () => {
    expect(deriveTheme([["qualidade"]], "Produto com defeito", "produtos_fisicos")).toBe("qualidade");
    expect(deriveTheme([["sabor"]], "Produto com defeito", "produtos_fisicos")).toBe("qualidade");
    expect(deriveTheme([["agendamento"]], "Cliente reclamou da remarcação", "servicos")).toBe("agendamento");
    expect(deriveTheme([["entrega"]], "Cliente reclamou da remarcação", "servicos")).toBe("agendamento");
  });
});

describe("links rastreados por vertical", () => {
  it("mensagem de WhatsApp usa a intenção de conversão certa", () => {
    expect(linkMessage({ origin: "bio", code: "abc1234", businessType: "produtos_fisicos" })).toContain("quero comprar");
    expect(linkMessage({ origin: "bio", code: "abc1234", businessType: "servicos" })).toContain("quero pedir um orçamento");
    expect(linkMessage({ origin: "bio", code: "abc1234", businessType: "servicos" })).not.toContain("fazer um pedido");
    expect(linkMessage({ origin: "bio", code: "abc1234", businessType: "alimentacao" })).toContain("quero pedir");
  });
});

describe("perguntas e calendário por vertical", () => {
  const base = {
    name: "Loja da Rosa",
    niche: "loja de roupas",
    neighborhood: "Mercês",
    city: "Curitiba, PR",
    menuHighlights: ["vestido midi", "bolsa de couro"],
  };

  it("produto pergunta como compra local, não como restaurante", () => {
    const prompts = buildPrompts({ ...base, businessType: "produtos_fisicos" });
    expect(prompts.map((p) => p.prompt).join(" ")).toMatch(/Onde encontrar vestido midi/);
    expect(prompts.map((p) => p.prompt).join(" ")).not.toMatch(/comer|cardápio|delivery bom/);
  });

  it("serviço pergunta quem faz o serviço", () => {
    const prompts = buildPrompts({
      ...base,
      name: "Studio da Rosa",
      niche: "salão de beleza",
      menuHighlights: ["corte feminino"],
      businessType: "servicos",
    });
    expect(prompts.map((p) => p.prompt).join(" ")).toMatch(/Quem faz corte feminino/);
    expect(prompts.map((p) => p.prompt).join(" ")).not.toMatch(/comer|prato|delivery/);
  });

  it("ângulos universais não vazam vocabulário de comida", () => {
    const now = Date.parse("2026-11-20T12:00:00-03:00");
    for (const type of ["produtos_fisicos", "servicos"] as const) {
      const angles = upcomingDates("loja", now, 21, type).map((d) => d.angle).join(" ");
      expect(angles).not.toMatch(/prato|cardápio|cozinha|chapa/);
    }
  });

  it("agenda inicial respeita a vertical quando não há dado real do Instagram", () => {
    const mondayAfternoon = Date.UTC(2026, 10, 23, 18); // segunda 15h em Brasília
    const productSlot = bestSlot(mondayAfternoon, undefined, [], [], "produtos_fisicos");
    const serviceSlot = bestSlot(mondayAfternoon, undefined, [], [], "servicos");
    expect(new Date(productSlot - 3 * 3600000).getUTCDay()).toBe(3);
    expect(new Date(serviceSlot - 3 * 3600000).getUTCDay()).toBe(1);
    expect(new Date(serviceSlot - 3 * 3600000).getUTCHours()).toBe(19);
  });
});

describe("checklist de ativação por vertical", () => {
  it("perfil completa com 1 destaque e usa o item da vertical", async () => {
    const { activationSteps } = await import("../convex/lib/activation");
    const steps = activationSteps({
      business: { businessType: "servicos", niche: "salão de beleza", menuHighlights: ["corte feminino"] },
      signalTotal: 0,
      sourcesSynced: false,
      mediaReady: 0,
      actionCount: 0,
    });
    expect(steps.find((s) => s.key === "perfil")?.done).toBe(true);
    expect(steps.find((s) => s.key === "perfil")?.title).toContain("serviços");
    expect(steps.find((s) => s.key === "midia")?.detail).toContain("serviço");
    expect(JSON.stringify(steps)).not.toMatch(/prato|cardápio|cozinha|iFood/);
    expect(steps.find((s) => s.key === "fontes")?.done).toBe(false);
    expect(steps.find((s) => s.key === "plano")?.runCycle).toBe(true);
  });



  it("fonte sincronizada completa o passo mesmo quando ainda não há avaliações", async () => {
    const { activationSteps } = await import("../convex/lib/activation");
    const steps = activationSteps({
      business: { businessType: "produtos_fisicos", niche: "loja de roupas", menuHighlights: ["vestido midi"] },
      signalTotal: 0,
      sourcesSynced: true,
      mediaReady: 0,
      actionCount: 0,
    });
    expect(steps.find((s) => s.key === "fontes")?.done).toBe(true);
  });

  it("fontes, mídia e plano completam pelos contadores certos", async () => {
    const { activationSteps } = await import("../convex/lib/activation");
    const steps = activationSteps({
      business: { businessType: "produtos_fisicos", niche: "loja de roupas", menuHighlights: [] },
      signalTotal: 2,
      sourcesSynced: false,
      mediaReady: 1,
      actionCount: 3,
    });
    expect(Object.fromEntries(steps.map((s) => [s.key, s.done]))).toEqual({ perfil: false, fontes: true, midia: true, plano: true });
  });
});
