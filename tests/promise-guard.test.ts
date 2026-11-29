import { describe, expect, it } from "vitest";
import {
  applyJudge,
  blockReason,
  cacheKey,
  deterministicCheck,
  isPromiseBlockReason,
  needsJudge,
  promiseCandidates,
  summarize,
  type GuardProfile,
} from "../convex/lib/promiseGuard";

const BORA: GuardProfile = {
  goal: "Aumentar pedidos diretos pelo WhatsApp",
  ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/", instagram: "@boracomer.cwb" },
  offers: ["Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp"],
  facts: ["Abre de terça a domingo, 18h às 23h30"],
};
const verdicts = (text: string, p = BORA) =>
  Object.fromEntries(deterministicCheck(text, p).map((f) => [f.label, f.verdict]));

describe("trava anti-promessa: etapa determinística", () => {
  it('"sem taxa do app" pedindo pelo Zap é fato do canal (caso real "Pedido Direto no Zap")', () => {
    const v = deterministicCheck("Pedido Direto no Zap! Peça pelo WhatsApp, sem taxa do app. Smash na brasa.", BORA);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ label: "sem taxa", verdict: "verdadeira", source: "canal" });
    // Canal na frase vizinha também liga o "sem taxa" ao pedido direto.
    expect(verdicts("Chama a gente no zap. Sem taxa do iFood!")["sem taxa"]).toBe("verdadeira");
  });

  it('sem CTA de WhatsApp, "sem taxa" volta a ser candidata forte', () => {
    expect(verdicts("Peça pelo WhatsApp, sem taxa do app.", { ...BORA, ctas: {} })["sem taxa"]).toBe("inventada");
    expect(verdicts("Sem taxa extra de aplicativo", { ...BORA, ctas: {} })["sem taxa"]).toBe("inventada");
  });

  it('"frete grátis" e "sem taxa de entrega" continuam exigindo cadastro, mesmo pelo WhatsApp', () => {
    expect(verdicts("Peça pelo WhatsApp: frete grátis no Centro!")).toEqual({ "frete grátis": "inventada" });
    expect(verdicts("Pelo zap é sem taxa de entrega.")).toEqual({ "frete grátis": "inventada" });
    // Com o frete cadastrado, libera.
    expect(verdicts("Frete grátis no Centro!", { ...BORA, offers: ["Frete grátis no Centro às quartas"] })).toEqual({
      "frete grátis": "verdadeira",
    });
  });

  it('"20% off": bloqueia sem cadastro; libera com a mesma porcentagem cadastrada', () => {
    expect(verdicts("Hoje tem 20% off no smash duplo")["% off"]).toBe("inventada");
    expect(verdicts("Hoje tem 20% off no smash duplo", { ...BORA, offers: ["20% off no smash duplo às quintas"] })["% off"]).toBe(
      "verdadeira",
    );
    // Porcentagem diferente da cadastrada não passa.
    expect(verdicts("Hoje tem 20% off", { ...BORA, offers: ["10% de desconto no combo"] })["% off"]).toBe("inventada");
    // Métrica não é desconto.
    expect(promiseCandidates("43% das menções falam do pão")).toEqual([]);
  });

  it('"a partir de R$ 29" (preço não cadastrado) é duvidoso, nunca bloqueia; R$ 39 cadastrado passa', () => {
    expect(verdicts("Smash a partir de R$ 29")).toEqual({ preço: "duvidosa" });
    expect(verdicts("Smash duplo + batata por R$ 39")).toEqual({ preço: "verdadeira" });
  });

  it('"entrega em 30 min": bloqueia sem cadastro; com o prazo nos fatos, passa', () => {
    expect(verdicts("Entrega em 30 min na sua casa")).toEqual({ "prazo de entrega": "inventada" });
    expect(verdicts("Entrega em 30 min na sua casa", { ...BORA, facts: ["Entrega em até 30 min no Centro"] })).toEqual({
      "prazo de entrega": "verdadeira",
    });
  });

  it("horário: confere com os fatos; fora deles vira só aviso", () => {
    expect(verdicts("Aberto até 23h30 hoje")).toEqual({ horário: "verdadeira" });
    expect(verdicts("Aberto até 2h hoje")).toEqual({ horário: "duvidosa" });
  });

  it("texto limpo não levanta candidata", () => {
    expect(promiseCandidates("Feito na hora aqui no Mercês. Peça pelo WhatsApp")).toEqual([]);
  });
});

describe("trava anti-promessa: juiz LLM", () => {
  const text = "Peça pelo WhatsApp: frete grátis hoje! Smash a partir de R$ 29.";
  const base = deterministicCheck(text, BORA);

  it("só a regra não resolvida vai ao juiz; inventada bloqueia, duvidosa avisa", () => {
    expect(needsJudge(base)).toBe(true);
    const judged = applyJudge(
      base,
      {
        itens: [
          { indice: 0, veredito: "inventada", base: "nenhuma", motivo: "frete grátis não cadastrado" },
          { indice: 1, veredito: "duvidosa", base: "nenhuma", motivo: "preço não confere" },
        ],
      },
      BORA,
    )!;
    const s = summarize(judged, true);
    expect(s.blocked.map((f) => f.label)).toEqual(["frete grátis"]);
    expect(s.doubts.map((f) => f.label)).toEqual(["preço"]);
    expect(blockReason(s.blocked)).toContain('"frete grátis"');
    expect(isPromiseBlockReason(blockReason(s.blocked))).toBe(true);
  });

  it("verdadeira sem evidência real no cadastro vira duvidosa; frete por 'canal' não vale", () => {
    const judged = applyJudge(
      base,
      {
        itens: [
          { indice: 0, veredito: "verdadeira", base: "canal", motivo: "pedido direto" },
          { indice: 1, veredito: "verdadeira", base: "cadastro", evidencia: "smash por R$ 29 sempre", motivo: "cadastro" },
        ],
      },
      BORA,
    )!;
    expect(judged.map((f) => f.verdict)).toEqual(["duvidosa", "duvidosa"]);
  });

  it("candidata fraca nunca bloqueia, mesmo com o juiz dizendo inventada", () => {
    const only = deterministicCheck("Smash a partir de R$ 29", BORA);
    const judged = applyJudge(only, { itens: [{ indice: 0, veredito: "inventada", base: "nenhuma", motivo: "x" }] }, BORA)!;
    expect(judged[0].verdict).toBe("duvidosa");
  });

  it("resposta malformada → null (fica a regra)", () => {
    expect(applyJudge(base, { itens: [{ indice: 0, veredito: "talvez" }] }, BORA)).toBeNull();
    expect(applyJudge(base, { itens: [{ indice: 0, veredito: "inventada", base: "nenhuma", motivo: "" }] }, BORA)).toBeNull();
    expect(applyJudge(base, "lixo", BORA)).toBeNull();
  });

  it("cache por (texto, versão do perfil)", () => {
    expect(cacheKey(text, BORA)).toBe(cacheKey(`${text}  `, BORA));
    expect(cacheKey(text, BORA)).not.toBe(cacheKey(text, { ...BORA, offers: [...BORA.offers, "Frete grátis"] }));
  });
});
