import { describe, expect, it } from "vitest";
import {
  aggregateRating,
  buildFaq,
  instagramUrl,
  jsonLd,
  llmsTxt,
  PUBLIC_SLUG_RE,
  publicKnowledge,
  publicReviews,
  safeHttpsUrl,
  schemaType,
  slugify,
  type PublicPage,
} from "../convex/lib/publicPage";

describe("slugify", () => {
  it("tira acento, pontuação e espaço", () => {
    expect(slugify("Bora Comer!")).toBe("bora-comer");
    expect(slugify("Salão da Cléo & Cia")).toBe("salao-da-cleo-cia");
    expect(slugify("  ")).toBe("negocio");
  });
  it("gera sempre um slug aceito pela rota pública", () => {
    for (const n of ["Bora Comer", "Café do Zé", "123", "x".repeat(80) + " fim"]) expect(PUBLIC_SLUG_RE.test(slugify(n))).toBe(true);
  });
});

describe("publicKnowledge: só o que é público", () => {
  const rows = [
    { kind: "oferta" as const, text: "Terça do smash por R$ 39" },
    { kind: "fato" as const, text: "Abre de terça a domingo, 18h às 23h30" },
    { kind: "fato" as const, text: "O dono prefere não trabalhar com fornecedor X" },
    { kind: "nao_fazer" as const, text: "Não prometer tempo de entrega" },
    { kind: "historia" as const, text: "Começou como food truck" },
  ];
  it("ofertas, horário e história; nunca 'não fazer' nem fato interno", () => {
    const k = publicKnowledge(rows);
    expect(k.offers).toEqual(["Terça do smash por R$ 39"]);
    expect(k.hours).toEqual(["Abre de terça a domingo, 18h às 23h30"]);
    expect(k.about).toBe("Começou como food truck");
    expect(JSON.stringify(k)).not.toMatch(/prometer|fornecedor/);
  });
  it("a história também sai sem telefone e e-mail (vai para a meta description)", () => {
    const k = publicKnowledge([{ kind: "historia" as const, text: "Começou em casa, pedidos no (11) 98765-4321 ou ana@exemplo.com" }]);
    expect(k.about).not.toMatch(/98765|ana@/);
  });
});

describe("publicReviews / aggregateRating", () => {
  const base = { kind: "review", text: "Melhor smash do bairro, chegou quentinho e rápido", date: 1 };
  const signals = [
    { ...base, source: "ifood", rating: 5, sentiment: "positivo" },
    { ...base, source: "ifood", rating: 2, sentiment: "negativo", text: "Demorou demais, chegou frio e sem molho nenhum" },
    { ...base, source: "google", rating: 5, sentiment: "positivo" },
    { ...base, source: "ifood", rating: 5, sentiment: "positivo", competitorId: "c1" },
    { ...base, source: "instagram", rating: 4, sentiment: "positivo", text: "Me chama no 41 99999-0000 que eu indico pra todo mundo" },
  ];
  it("só próprias, positivas, fora do Google, sem dado pessoal", () => {
    const r = publicReviews(signals);
    expect(r).toHaveLength(2);
    expect(r.every((x) => x.rating >= 4 && x.source !== "google")).toBe(true);
    expect(r.map((x) => x.text).join(" ")).not.toMatch(/99999/);
  });
  it("nota agregada com todas as próprias (sem concorrente)", () => {
    expect(aggregateRating(signals)).toEqual({ value: 4, count: 4 });
    expect(aggregateRating([])).toBeNull();
  });
});

describe("buildFaq", () => {
  const input = {
    published: [{ question: "Onde fica o Bora Comer?", answer: "No Mercês, perto da praça." }],
    name: "Bora Comer",
    niche: "hamburgueria artesanal",
    neighborhood: "Mercês",
    city: "Curitiba, PR",
    highlights: ["Smash duplo"],
    offers: [],
    hours: [],
    hasWhatsapp: false,
    instagram: null,
    hasIfood: true,
  };
  it("publicadas primeiro, sem repetir pergunta, e só gera o que tem dado", () => {
    const faq = buildFaq(input);
    expect(faq[0].answer).toBe("No Mercês, perto da praça.");
    expect(faq.filter((f) => f.question.startsWith("Onde fica"))).toHaveLength(1);
    const qs = faq.map((f) => f.question).join(" | ");
    expect(qs).not.toMatch(/horário|WhatsApp|Instagram|promoção/);
    expect(qs).toMatch(/iFood/);
  });
});

describe("links e tipo schema.org", () => {
  it("instagram e https", () => {
    expect(instagramUrl("@boracomer.cwb")).toBe("https://www.instagram.com/boracomer.cwb/");
    expect(instagramUrl("https://instagram.com/x.y")).toBe("https://www.instagram.com/x.y/");
    expect(instagramUrl("não sei")).toBeNull();
    expect(safeHttpsUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpsUrl("https://www.ifood.com.br/")).toBe("https://www.ifood.com.br/");
  });
  it("tipo pelo nicho", () => {
    expect(schemaType("hamburgueria artesanal")).toBe("Restaurant");
    expect(schemaType("Padaria")).toBe("Bakery");
    expect(schemaType("barbearia")).toBe("BeautySalon");
    expect(schemaType("loja de roupas")).toBe("Store");
    expect(schemaType("contabilidade")).toBe("LocalBusiness");
  });
});

describe("jsonLd e llms.txt", () => {
  const page: PublicPage = {
    slug: "bora-comer",
    name: "Bora Comer",
    niche: "hamburgueria artesanal",
    neighborhood: "Mercês",
    city: "Curitiba, PR",
    latitude: -25.4,
    longitude: -49.3,
    isDemo: false,
    food: true,
    about: null,
    hours: [],
    highlights: ["Smash duplo"],
    offers: [],
    faq: [{ question: "Onde fica?", answer: "No Mercês." }],
    reviews: [],
    rating: { value: 4.6, count: 12 },
    whatsappPath: "/r/abc1234",
    instagramUrl: null,
    ifoodUrl: null,
    updatedAt: 0,
  };
  it("negócio com cardápio e nota real + FAQPage", () => {
    const [biz, faq] = jsonLd(page, "https://x.test/n/bora-comer");
    expect(biz["@type"]).toBe("Restaurant");
    expect(biz.aggregateRating).toMatchObject({ ratingValue: 4.6, reviewCount: 12 });
    expect(biz.hasMenu).toBeDefined();
    expect(faq["@type"]).toBe("FAQPage");
  });
  it("demo nunca publica nota agregada", () => {
    const [biz] = jsonLd({ ...page, isDemo: true }, "https://x.test/n/bora-comer");
    expect(biz.aggregateRating).toBeUndefined();
  });
  it("llms.txt com links absolutos", () => {
    const txt = llmsTxt(page, "https://x.test/n/bora-comer");
    expect(txt).toMatch(/^# Bora Comer/);
    expect(txt).toContain("https://x.test/r/abc1234");
    expect(txt).toContain("### Onde fica?");
  });
});
