// F2a (QA W03 a W11, L29): páginas públicas e texto sem travessão.
import { describe, expect, it } from "vitest";
import { ifoodStoreUrl, PRIVATE_PATHS, publicInstagramHandle, publicKnowledge, rootLlmsTxt } from "../convex/lib/publicPage";
import { guardProfileOf } from "../convex/lib/promiseGuard";
import { isServiceRule } from "../convex/lib/serviceRule";
import { noDashes } from "../convex/lib/writingStyle";

describe("iFood só com a loja (W07)", () => {
  it("home genérica do iFood some; loja fica", () => {
    expect(ifoodStoreUrl("https://www.ifood.com.br/")).toBeNull();
    expect(ifoodStoreUrl("https://www.ifood.com.br/delivery/curitiba-pr/bora-comer-merces/abc123")).toMatch(/bora-comer/);
    expect(ifoodStoreUrl("http://www.ifood.com.br/delivery/x/y")).toBeNull();
    expect(ifoodStoreUrl("")).toBeNull();
  });
});

describe("@ do Instagram coerente (W06)", () => {
  it("conta conectada manda; sem ela, o cadastro", () => {
    expect(publicInstagramHandle("boracomer.demo", "@boracomer.cwb")).toBe("@boracomer.demo");
    expect(publicInstagramHandle(undefined, "https://instagram.com/boracomer.cwb")).toBe("@boracomer.cwb");
    expect(publicInstagramHandle(null, "")).toBeNull();
  });
});

describe("oferta pública x regra de atendimento (W11)", () => {
  const rows = [
    { kind: "oferta" as const, text: "Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp" },
    { kind: "oferta" as const, text: "Cortesia: batata frita para clientes que tiveram problemas com o pedido." },
    { kind: "oferta" as const, text: "Combo família por R$ 89", audience: "atendimento" as const },
    { kind: "oferta" as const, text: "Cortesia de aniversário: sobremesa", audience: "publico" as const },
    { kind: "fato" as const, text: "Abre de terça a domingo, 18h às 23h30; sábado e domingo também no almoço (11h30–15h)" },
  ];

  it("a cortesia de atendimento não vai para a página nem vira oferta de post; o campo explícito manda", () => {
    expect(isServiceRule(rows[1])).toBe(true);
    expect(isServiceRule(rows[2])).toBe(true);
    expect(isServiceRule(rows[3])).toBe(false);
    expect(isServiceRule({ kind: "oferta", text: "10% para clientes que pedem pelo WhatsApp" })).toBe(false);
    expect(publicKnowledge(rows).offers).toEqual([rows[0].text, rows[3].text]);
    expect(guardProfileOf({ goal: "", ctas: {} }, rows).offers).toEqual([rows[0].text, rows[3].text]);
  });

  it("horário sem meia-risca (W10)", () => {
    expect(publicKnowledge(rows).hours).toEqual(["Abre de terça a domingo, 18h às 23h30; sábado e domingo também no almoço (11h30 a 15h)"]);
  });
});

describe("noDashes (W10/L29)", () => {
  it("intervalo vira 'a' e travessão entre frases vira vírgula", () => {
    expect(noDashes("faixa provável 0%–28%")).toBe("faixa provável 0% a 28%");
    expect(noDashes("20–30 anos que sai na sexta — o público do objetivo")).toBe("20 a 30 anos que sai na sexta, o público do objetivo");
    expect(noDashes("Não prometer tempo de entrega — o delivery é por app")).toBe("Não prometer tempo de entrega, o delivery é por app");
    expect(noDashes("grão-de-bico")).toBe("grão-de-bico");
  });
});

describe("arquivos da raiz (W03/W05)", () => {
  it("llms.txt lista a página da demo, marcada", () => {
    const txt = rootLlmsTxt("https://x.app", [{ slug: "bora-comer", name: "Bora Comer", demo: true }]);
    expect(txt).toContain("- [Bora Comer](https://x.app/n/bora-comer): página pública (demonstração, dados de exemplo)");
    expect(txt).not.toContain("Nenhuma página pública");
  });
  it("robots barra as telas do app, não as públicas", () => {
    expect(PRIVATE_PATHS).toContain("/estudio");
    expect(PRIVATE_PATHS.some((p) => "/n/bora-comer".startsWith(p) || "/entrar".startsWith(p))).toBe(false);
  });
});
