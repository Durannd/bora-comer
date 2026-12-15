import { describe, expect, it } from "vitest";
import { assessPaymentMarket, quoteTtlMsForMarket } from "../convex/lib/coingecko";

describe("market check da cotação de pagamento", () => {
  it("marca mercado verificado quando liquidez, volume e movimento vêm completos e saudáveis", () => {
    const check = assessPaymentMarket("SOL", {
      volume24hUsd: 500_000_000,
      reserveUsd: 1_000_000_000,
      priceChange24hPct: -1.2,
    });
    expect(check.status).toBe("verificado");
    expect(check.summary).toMatch(/liquidez|volume/i);
  });

  it("não inventa profundidade quando a fonte só trouxe preço", () => {
    const check = assessPaymentMarket("SOL", {});
    expect(check.status).toBe("parcial");
    expect(check.summary).toMatch(/não vieram completos|sem liquidez/i);
  });

  it("sinaliza atenção quando liquidez/volume são fracos ou a variação é alta", () => {
    expect(
      assessPaymentMarket("SOL", { volume24hUsd: 10_000, reserveUsd: 100_000, priceChange24hPct: 2 }).status,
    ).toBe("atencao");
    expect(
      assessPaymentMarket("SOL", { volume24hUsd: 500_000_000, reserveUsd: 1_000_000_000, priceChange24hPct: -9.5 }).summary,
    ).toMatch(/variação|volatilidade/i);
  });

  it("trata divergência entre preço onchain e referência agregada como risco de mercado", () => {
    const check = assessPaymentMarket("SOL", {
      volume24hUsd: 500_000_000,
      reserveUsd: 1_000_000_000,
      priceChange24hPct: 1,
      referenceDeviationPct: 3.4,
    });
    expect(check.status).toBe("atencao");
    expect(check.summary).toMatch(/distante da referência/);
  });

  it("usa o resultado do mercado para encurtar a validade quando a confiança cai", () => {
    expect(quoteTtlMsForMarket({ status: "verificado", summary: "" })).toBe(10 * 60 * 1000);
    expect(quoteTtlMsForMarket({ status: "parcial", summary: "" })).toBe(8 * 60 * 1000);
    expect(quoteTtlMsForMarket({ status: "atencao", summary: "" })).toBe(5 * 60 * 1000);
  });
});
