import { describe, expect, it } from "vitest";
import { operationsFacts, operationsPrompt } from "../convex/lib/operations";
import { fallbackAnswer, needsDeterministicAnswer } from "../convex/salesAgent";

const items = [
  { id: "1", name: "Smash duplo", kind: "produto", priceCents: 3200, unit: "un", availability: "disponivel", stockQuantity: 24, active: true },
  { id: "2", name: "Batata rústica", kind: "produto", priceCents: 1800, unit: "porção", availability: "acabou", stockQuantity: 0, active: true },
] as const;

const rows = [
  { kind: "fato" as const, text: "Horário de funcionamento: terça a domingo, 18h às 23h", audience: "publico" as const },
  { kind: "fato" as const, text: "Endereço: Rua das Flores, 123", audience: "publico" as const },
  { kind: "fato" as const, text: "Telefone: +55 41 98888-1111", audience: "publico" as const },
  { kind: "fato" as const, text: "Política de troca: trocamos em até 7 dias com comprovante", audience: "publico" as const },
  { kind: "fato" as const, text: "Diferencial da casa: pão brioche feito todo dia", audience: "publico" as const },
  { kind: "oferta" as const, text: "Combo smash + batata por R$ 39,90 até domingo", audience: "publico" as const },
  { kind: "historia" as const, text: "Hamburgueria de bairro feita por uma família curitibana.", audience: "publico" as const },
  { kind: "oferta" as const, text: "Cortesia para clientes que tiveram problema com o pedido", audience: "atendimento" as const },
  { kind: "fato" as const, text: "O dono prefere não trabalhar com fornecedor X" },
];

const business = {
  menuHighlights: ["Smash duplo", "Brownie da casa"],
  neighborhood: "Centro",
  city: "Curitiba, PR",
  ctas: { whatsapp: "+55 41 98888-1111" },
};

describe("fatos operacionais públicos do agente comprador", () => {
  it("extrai só fatos públicos estruturados e ofertas vigentes", () => {
    const facts = operationsFacts(rows, business);
    expect(facts.hours[0]).toContain("terça a domingo");
    expect(facts.address).toBe("Rua das Flores, 123");
    expect(facts.phone).toBe("+55 41 98888-1111");
    expect(facts.policies[0]).toMatch(/trocamos em até 7 dias/);
    expect(facts.offers[0]).toMatch(/Combo smash/);
    expect(facts.menuHighlights).toEqual(["Smash duplo", "Brownie da casa"]);
    expect(JSON.stringify(facts)).not.toMatch(/fornecedor X|cortesia/i);
    expect(operationsPrompt(facts)).toContain("Horário confirmado");
  });

  it("responde horário, endereço e contato com fatos confirmados", () => {
    const facts = operationsFacts(rows, business);
    const answer = fallbackAnswer("que horas vocês abrem, qual o endereço e tem WhatsApp?", [...items], "Bora Comer", undefined, facts);
    expect(answer).toContain("terça a domingo, 18h às 23h");
    expect(answer).toContain("Rua das Flores, 123");
    expect(answer).toContain("+55 41 98888-1111");
    expect(answer).not.toMatch(/não tenho horário/i);
  });

  it("responde política de troca sem inventar entrega", () => {
    const facts = operationsFacts(rows, business);
    const answer = fallbackAnswer("qual a política de troca e o prazo de entrega?", [...items], "Bora Comer", undefined, facts);
    expect(answer).toContain("trocamos em até 7 dias");
    expect(answer).toMatch(/não tenho dados confirmados sobre entrega e prazo/i);
  });

  it("usa o catálogo vivo para cardápio e o cadastro quando não há itens", () => {
    const facts = operationsFacts(rows, business);
    expect(fallbackAnswer("qual é o cardápio?", [...items], "Bora Comer", undefined, facts)).toContain("Smash duplo");
    expect(fallbackAnswer("qual é o cardápio?", [], "Bora Comer", undefined, facts)).toContain("Brownie da casa");
  });

  it("responde oferta e história só com dados cadastrados", () => {
    const facts = operationsFacts(rows, business);
    expect(fallbackAnswer("tem promoção?", [...items], "Bora Comer", undefined, facts)).toContain("Combo smash");
    expect(fallbackAnswer("qual a história de vocês?", [...items], "Bora Comer", undefined, facts)).toContain("família curitibana");
  });

  it("mantém disponibilidade fora do LLM e não inventa previsão de reposição", () => {
    const question = "quero uma batata rústica, ainda tem?";
    expect(needsDeterministicAnswer(question)).toBe(true);
    const answer = fallbackAnswer(question, [...items], "Bora Comer");
    expect(answer).toMatch(/acabou/i);
    expect(answer).not.toMatch(/previsão de reposição|estoque 0/i);
  });

  it("mantém esses temas fora do LLM", () => {
    for (const question of ["que horas vocês abrem?", "qual o cardápio?", "tem promoção?", "qual o WhatsApp?", "quando volta a batata?"]) {
      expect(needsDeterministicAnswer(question), question).toBe(true);
    }
  });
});

describe("modo vitrine sem checkout", () => {
  const semCheckout = { checkoutEnabled: false };
  const facts = operationsFacts(rows, business);

  it("não cria intenção de checkout quando a loja não vende online", () => {
    const answer = fallbackAnswer("como faço para comprar?", [...items], "Bora Comer", semCheckout, facts);
    expect(answer).toMatch(/não fecha pedido online/i);
    expect(answer).toContain("+55 41 98888-1111");
    expect(answer).not.toMatch(/Solana|checkout/i);
  });

  it("não afirma Pix ou cartão na vitrine informativa", () => {
    const answer = fallbackAnswer("aceita Pix ou cartão?", [...items], "Bora Comer", semCheckout, facts);
    expect(answer).toMatch(/não tenho formas de pagamento confirmadas/i);
    expect(answer).toMatch(/não cobra online/i);
  });
});
