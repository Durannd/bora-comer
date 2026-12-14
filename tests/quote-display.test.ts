import { describe, expect, it } from "vitest";
import { endpointForDisplay } from "../lib/quote-display";
import { explorerTxUrl } from "../lib/solana";

describe("exibição auditável da cotação", () => {
  it("fonte composta fica crua e determinística em vez de virar URL normalizada", () => {
    const endpoint = "https://api.geckoterminal.com/api/v2/simple/networks/solana/token_price/abc | fx:https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL";
    expect(endpointForDisplay(endpoint)).toBe(endpoint);
  });

  it("URL única continua normalizada", () => {
    expect(endpointForDisplay("https://api.coingecko.com/api/v3/simple/price?ids=solana")).toBe("https://api.coingecko.com/api/v3/simple/price?ids=solana");
  });

  it("link do Explorer carrega o cluster devnet", () => {
    expect(explorerTxUrl("assinatura/+,", "devnet")).toBe("https://explorer.solana.com/tx/assinatura%2F%2B%2C?cluster=devnet");
    expect(explorerTxUrl("assinatura", "mainnet")).toBe("https://explorer.solana.com/tx/assinatura");
  });
});
