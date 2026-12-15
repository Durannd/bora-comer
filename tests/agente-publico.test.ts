import { describe, expect, it } from "vitest";
import type { PublicStore } from "../lib/close-types";
import { lojaHrefWithQuery, previewParam, safeStoreQuery, validPublicStore } from "../lib/storefront-server";

// URL profunda do agente (/agente/[slug]): as regras puras que a rota server-side aplica.
// A resolução case-insensitive do slug e a conversa em si são provadas em close-backend.test.ts.

describe("previewParam", () => {
  it("aceita string única truncada em 64 e ignora array ou ausência", () => {
    expect(previewParam({ previa: "abc" })).toBe("abc");
    expect(previewParam({ previa: "x".repeat(80) })).toBe("x".repeat(64));
    expect(previewParam({ previa: ["a", "b"] })).toBeUndefined();
    expect(previewParam({})).toBeUndefined();
  });
});

describe("safeStoreQuery: só atribuição e prévia atravessam de uma página pública para a outra", () => {
  it("mantém utm, ref e previa com os limites do checkout/backend", () => {
    const params = safeStoreQuery({
      utm_source: "instagram",
      utm_medium: "bio",
      utm_campaign: "lancamento",
      ref: "abc123",
      previa: "token-previa",
    });
    expect(params.get("utm_source")).toBe("instagram");
    expect(params.get("utm_medium")).toBe("bio");
    expect(params.get("utm_campaign")).toBe("lancamento");
    expect(params.get("ref")).toBe("abc123");
    expect(params.get("previa")).toBe("token-previa");
  });

  it("trunca nos mesmos limites aplicados no resto do funil", () => {
    const params = safeStoreQuery({ utm_source: "u".repeat(200), ref: "r".repeat(40), previa: "p".repeat(90) });
    expect(params.get("utm_source")).toBe("u".repeat(160));
    expect(params.get("ref")).toBe("r".repeat(24));
    expect(params.get("previa")).toBe("p".repeat(64));
  });

  it("descarta token de sessão da conversa, código de pedido e parâmetros desconhecidos", () => {
    const params = safeStoreQuery({
      sessionToken: "sessao-alheia",
      orderCode: "PEDIDO1",
      token: "qualquer",
      foo: "bar",
      utm_source: "instagram",
    });
    expect(params.get("sessionToken")).toBeNull();
    expect(params.get("orderCode")).toBeNull();
    expect(params.get("token")).toBeNull();
    expect(params.get("foo")).toBeNull();
    expect(params.toString()).toBe("utm_source=instagram");
  });

  it("ignora valores repetidos (array) e vazios", () => {
    const params = safeStoreQuery({ utm_source: ["a", "b"], ref: "   ", utm_medium: "" });
    expect(params.toString()).toBe("");
  });
});

describe("lojaHrefWithQuery", () => {
  it("monta o endereço canônico da vitrine com os parâmetros seguros", () => {
    expect(lojaHrefWithQuery("bora-comer", { utm_source: "whatsapp", ref: "abc" })).toBe("/loja/bora-comer?utm_source=whatsapp&ref=abc");
    expect(lojaHrefWithQuery("bora-comer", {})).toBe("/loja/bora-comer");
    expect(lojaHrefWithQuery("bora-comer", { sessionToken: "nunca" })).toBe("/loja/bora-comer");
  });

  it("codifica slug com caractere especial", () => {
    expect(lojaHrefWithQuery("café do zé", {})).toBe(`/loja/${encodeURIComponent("café do zé")}`);
  });
});

describe("validPublicStore", () => {
  const valid: PublicStore = {
    business: { name: "Bora Comer", niche: "hamburgueria", neighborhood: "Mercês", city: "Curitiba, PR", slug: "bora-comer" },
    items: [],
    mode: "venda",
    payment: { token: "USDC", cluster: "devnet" },
  };

  it("aceita a loja mínima válida nos dois modos", () => {
    expect(validPublicStore(valid)).toBe(true);
    expect(validPublicStore({ ...valid, mode: "vitrine" })).toBe(true);
    expect(validPublicStore({ ...valid, checkoutEnabled: false, preview: true })).toBe(true);
  });

  it("rejeita resposta nula, quebrada ou com pagamento fora do contrato", () => {
    expect(validPublicStore(null)).toBe(false);
    expect(validPublicStore({} as never)).toBe(false);
    expect(validPublicStore({ ...valid, payment: { token: "BTC", cluster: "devnet" } as never })).toBe(false);
    expect(validPublicStore({ ...valid, mode: "outro" as never })).toBe(false);
    expect(validPublicStore({ ...valid, business: { ...valid.business, slug: "" } })).toBe(false);
  });

  it("rejeita marca com cor fora do formato hex (injeção de CSS não passa)", () => {
    const poisoned = {
      ...valid,
      brand: { colors: { primary: "red; background: url(evil)" } },
    } as never;
    expect(validPublicStore(poisoned)).toBe(false);
    expect(validPublicStore({ ...valid, brand: { colors: { primary: "#c2410c" } } })).toBe(true);
  });

  it("rejeita item de catálogo fora do contrato público", () => {
    const badItem = { id: "x", name: "Item", kind: "produto", currency: "USD", availability: "disponivel" } as never;
    expect(validPublicStore({ ...valid, items: [badItem] })).toBe(false);
    const goodItem = { id: "x", name: "Item", kind: "produto", currency: "BRL", availability: "disponivel" } as never;
    expect(validPublicStore({ ...valid, items: [goodItem] })).toBe(true);
  });
});
