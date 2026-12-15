import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentPriceBrl, quoteTokenAmount, resetQuoteCacheForTests } from "../convex/lib/coingecko";

const ENV = { ...process.env };

function priceResponse(over: Record<string, unknown> = {}) {
  return {
    solana: { usd: 200, brl: 1000, last_updated_at: 1_760_000_000 },
    "usd-coin": { usd: 1, brl: 5, last_updated_at: 1_760_000_000 },
    ...over,
  };
}

function mockPrices(body: unknown, status = 200) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("/simple/price?ids=");
      return new Response(JSON.stringify(body), { status });
    }),
  );
}

describe("CoinGecko quote conversion", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_760_000_000_000);
    process.env.COINGECKO_API_KEY = "demo-key";
    process.env.COINGECKO_KEY_TYPE = "demo";
    resetQuoteCacheForTests();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    process.env = { ...ENV };
    resetQuoteCacheForTests();
  });

  it("converte centavos BRL para SOL com 9 casas e expiração curta", async () => {
    mockPrices(priceResponse());
    const quote = await quoteTokenAmount(10000, "SOL", 60);
    expect(quote.amountToken).toBe("0.1");
    expect(quote.priceBrl).toBe(1000);
    expect(quote.priceUsd).toBe(200);
    expect(quote.source).toBe("coingecko");
    expect(quote.expiresAt).toBe(1_760_000_000_000 + 60_000);
  });

  it("converte centavos BRL para USDC usando par USD/BRL", async () => {
    mockPrices(priceResponse());
    const quote = await quoteTokenAmount(10000, "USDC", 60);
    expect(quote.amountToken).toBe("20");
    expect(quote.priceBrl).toBe(5);
    expect(quote.priceUsd).toBe(1);
  });

  it("usa cache dentro do TTL e envia a chave demo no header", async () => {
    mockPrices(priceResponse());
    await quoteTokenAmount(10000, "SOL", 60);
    await quoteTokenAmount(20000, "USDC", 60);
    expect(fetch).toHaveBeenCalledTimes(1);
    const init = vi.mocked(fetch).mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-cg-demo-api-key"]).toBe("demo-key");
  });

  it("rejeita preço velho demais para não vender cotação vencida", async () => {
    mockPrices(priceResponse({ solana: { usd: 200, brl: 1000, last_updated_at: 1 } }));
    await expect(quoteTokenAmount(10000, "SOL", 60)).rejects.toThrow(/cotação desatualizada/i);
  });

  it("arredonda para as casas do token sem aceitar BRL fracionado", async () => {
    mockPrices(priceResponse());
    await expect(quoteTokenAmount(1.5, "SOL", 60)).rejects.toThrow(/inteiro/i);
    const quote = await quoteTokenAmount(1, "USDC", 60);
    expect(quote.amountToken).toBe("0.002");
  });
  it("prefere preço onchain Solana da CoinGecko e converte com o par USDC/BRL", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/onchain/simple/networks/solana/token_price/")) {
          const address = url.split("/token_price/")[1]?.split("?")[0] ?? "";
          return new Response(
            JSON.stringify({
              data: {
                attributes: {
                  token_prices: { [address]: "190" },
                  total_reserve_in_usd: { [address]: "1000000" },
                  h24_volume_usd: { [address]: "500000" },
                  last_trade_timestamp: { [address]: 1_760_000_000 },
                },
              },
            }),
            { status: 200 },
          );
        }
        expect(url).toContain("/simple/price?ids=solana,usd-coin");
        return new Response(JSON.stringify(priceResponse()), { status: 200 });
      }),
    );
    const quote = await paymentPriceBrl("SOL");
    expect(quote.rate).toBe(950); // SOL a US$ 190 × USDC/BRL 5
    expect(quote.usdRate).toBe(190);
    expect(quote.endpoint).toContain("/onchain/simple/networks/solana/token_price/");
    expect(quote.reserveUsd).toBe(1000000);
    expect(quote.volume24hUsd).toBe(500000);
    expect(quote.marketAt).toBe(1_760_000_000_000);
    expect(quote.referenceDeviationPct).toBeCloseTo(5);
  });

  it("cai para simple/price quando onchain e GeckoTerminal não estão disponíveis", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/onchain/simple/")) return new Response("forbidden", { status: 403 });
        if (url.includes("api.geckoterminal.com")) return new Response("busy", { status: 429 });
        if (url.includes("/exchange_rates")) return new Response("busy", { status: 429 });
        if (url.includes("frankfurter")) return new Response("busy", { status: 429 });
        expect(url).toContain("/simple/price?ids=usd-coin");
        return new Response(JSON.stringify({ "usd-coin": { usd: 1, brl: 5, last_updated_at: 1_760_000_000 } }), { status: 200 });
      }),
    );
    const quote = await paymentPriceBrl("USDC");
    expect(quote.rate).toBe(5);
    expect(quote.endpoint).toContain("/simple/price?");
  });

  it("prefere GeckoTerminal com métricas antes do simple/price quando a rota onchain falha", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urls.push(url);
        if (url.includes("/onchain/simple/")) return new Response("forbidden", { status: 403 });
        if (url.includes("api.geckoterminal.com")) {
          const address = url.split("/token_price/")[1]?.split("?")[0] ?? "";
          return new Response(JSON.stringify({ data: { attributes: { token_prices: { [address]: "190" }, total_reserve_in_usd: { [address]: "1000000" }, h24_volume_usd: { [address]: "500000" }, h24_price_change_percentage: { [address]: "-2.5" }, last_trade_timestamp: { [address]: 1_760_000_000 } } } }), { status: 200 });
        }
        if (url.includes("/exchange_rates")) return new Response(JSON.stringify({ rates: { usd: { value: 200000 }, brl: { value: 1000000 } } }), { status: 200 });
        if (url.includes("/simple/price?")) return new Response(JSON.stringify(priceResponse()), { status: 200 });
        throw new Error(`URL inesperada: ${url}`);
      }),
    );
    const quote = await paymentPriceBrl("SOL");
    expect(quote.usdRate).toBe(190);
    expect(quote.reserveUsd).toBe(1000000);
    expect(urls.some((url) => url.includes("api.geckoterminal.com"))).toBe(true);
    expect(urls.some((url) => url.includes("/simple/price?"))).toBe(false);
  });


  it("usa GeckoTerminal/CoinGecko e exchange_rates quando simple/price está saturado", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/onchain/simple/")) return new Response("forbidden", { status: 403 });
        if (url.includes("/simple/price?")) return new Response("busy", { status: 429 });
        if (url.includes("api.geckoterminal.com")) {
          const address = url.split("/token_price/")[1]?.split("?")[0] ?? "";
          return new Response(JSON.stringify({ data: { attributes: { token_prices: { [address]: "190" }, total_reserve_in_usd: { [address]: "1000000" }, h24_volume_usd: { [address]: "500000" }, h24_price_change_percentage: { [address]: "-2.5" }, last_trade_timestamp: { [address]: 1_760_000_000 } } } }), { status: 200 });
        }
        expect(url).toContain("/exchange_rates");
        return new Response(JSON.stringify({ rates: { usd: { value: 200000 }, brl: { value: 1000000 } } }), { status: 200 });
      }),
    );
    const quote = await paymentPriceBrl("SOL");
    expect(quote.rate).toBe(950);
    expect(quote.usdRate).toBe(190);
    expect(quote.endpoint).toContain("api.geckoterminal.com");
    expect(quote.endpoint).toContain("fx:");
    expect(quote.sourceLabel).toContain("CoinGecko exchange_rates");
    expect(quote.reserveUsd).toBe(1000000);
    expect(quote.volume24hUsd).toBe(500000);
    expect(quote.priceChange24hPct).toBe(-2.5);
  });

  it("deixa explícito quando o câmbio de fallback vem do Frankfurter/BCE", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/onchain/simple/")) return new Response("forbidden", { status: 403 });
        if (url.includes("/simple/price?")) return new Response("busy", { status: 429 });
        if (url.includes("api.geckoterminal.com")) {
          const address = url.split("/token_price/")[1]?.split("?")[0] ?? "";
          return new Response(JSON.stringify({ data: { attributes: { token_prices: { [address]: "190" } } } }), { status: 200 });
        }
        if (url.includes("/exchange_rates")) return new Response("busy", { status: 429 });
        expect(url).toContain("frankfurter");
        return new Response(JSON.stringify({ rates: { BRL: 5.8 } }), { status: 200 });
      }),
    );
    const quote = await paymentPriceBrl("SOL");
    expect(quote.rate).toBeCloseTo(1102);
    expect(quote.sourceLabel).toContain("Frankfurter/BCE");
  });

});
