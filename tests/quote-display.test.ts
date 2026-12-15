import { describe, expect, it } from "vitest";
import { endpointDisplayTokens } from "../lib/quote-display";
import { explorerTxUrl } from "../lib/solana";

describe("exibição auditável da cotação", () => {
  it("fonte composta vira dois endereços clicáveis preservando o prefixo fx", () => {
    const endpoint = "https://api.geckoterminal.com/api/v2/simple/networks/solana/token_price/abc | fx:https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL";
    const tokens = endpointDisplayTokens(endpoint);
    expect(tokens.filter((token) => token.href)).toHaveLength(2);
    expect(tokens.map((token) => token.text).join("")).toBe(endpoint);
    expect(tokens.some((token) => token.text === "fx:")).toBe(true);
  });

  it("URL única continua íntegra e clicável", () => {
    const url = "https://api.coingecko.com/api/v3/simple/price?ids=solana";
    expect(endpointDisplayTokens(url)).toEqual([{ text: url, href: url }]);
  });

  it("não transforma protocolo não-https em link", () => {
    expect(endpointDisplayTokens("javascript:alert(1)").every((token) => !token.href)).toBe(true);
  });

  it("link do Explorer carrega o cluster devnet", () => {
    expect(explorerTxUrl("assinatura/+,", "devnet")).toBe("https://explorer.solana.com/tx/assinatura%2F%2B%2C?cluster=devnet");
    expect(explorerTxUrl("assinatura", "mainnet")).toBe("https://explorer.solana.com/tx/assinatura");
  });
});
