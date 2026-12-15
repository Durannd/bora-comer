// CoinGecko: cotação independente para converter preço em reais no checkout.
// A chave fica somente no Convex; o endpoint usado é copiado no pedido para auditoria do recibo.
import type { MutationCtx } from "../_generated/server";
import type { PaymentToken } from "./solana";

export type CoinGeckoPrice = {
  id: string;
  currency: "brl";
  rate: number;
  usdRate?: number;
  lastUpdatedAt?: number;
  marketAt?: number;
  volume24hUsd?: number;
  reserveUsd?: number;
  priceChange24hPct?: number;
  referenceDeviationPct?: number;
  endpoint: string;
  sourceLabel?: string;
};

export type PaymentMarketCheck = {
  status: "verificado" | "atencao" | "parcial";
  summary: string;
};

export type TokenQuote = {
  token: PaymentToken;
  amountToken: string;
  priceBrl: number;
  priceUsd: number;
  quotedAt: number;
  expiresAt: number;
  source: "coingecko";
  endpoint: string;
};

const API_BASE = "https://api.coingecko.com/api/v3";
const PRO_BASE = "https://pro-api.coingecko.com/api/v3";
const GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2";
const FRANKFURTER_USD_BRL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL";
const WRAPPED_SOLANA = "So11111111111111111111111111111111111111112";
const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MEMORY_TTL_MS = 20_000;
const ONCHAIN_MARKET_PARAMS = "include_24hr_price_change=true&include_24hr_vol=true&include_total_reserve_in_usd=true";
const MAX_PRICE_AGE_MS = 120_000;
const memoryCache = new Map<string, { value: TokenQuote; cachedAt: number }>();

function keyType(): "demo" | "pro" {
  return (process.env.COINGECKO_KEY_TYPE || "pro").toLowerCase() === "demo" ? "demo" : "pro";
}

function baseUrl(): string {
  if (!process.env.COINGECKO_API_KEY) return API_BASE;
  return keyType() === "demo" ? API_BASE : PRO_BASE;
}

function authHeaders(): Record<string, string> {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) return {};
  return keyType() === "demo" ? { "x-cg-demo-api-key": key } : { "x-cg-pro-api-key": key };
}

function metric(map: Record<string, string | number> | undefined, key: string, allowNegative = false): number | undefined {
  const raw = map?.[key];
  const value = typeof raw === "string" ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (!allowNegative && value < 0) return undefined;
  return value;
}

function marketFacts(
  attributes:
    | {
        total_reserve_in_usd?: Record<string, string | number>;
        h24_volume_usd?: Record<string, string | number>;
        h24_price_change_percentage?: Record<string, string | number>;
        last_trade_timestamp?: Record<string, number>;
      }
    | undefined,
  address: string,
): Pick<CoinGeckoPrice, "volume24hUsd" | "reserveUsd" | "priceChange24hPct" | "marketAt"> {
  const lastTrade = attributes?.last_trade_timestamp?.[address];
  return {
    volume24hUsd: metric(attributes?.h24_volume_usd, address),
    reserveUsd: metric(attributes?.total_reserve_in_usd, address),
    priceChange24hPct: metric(attributes?.h24_price_change_percentage, address, true),
    marketAt: typeof lastTrade === "number" && Number.isFinite(lastTrade) ? lastTrade * 1000 : undefined,
  };
}

export function assessPaymentMarket(token: PaymentToken, facts: Pick<CoinGeckoPrice, "volume24hUsd" | "reserveUsd" | "priceChange24hPct" | "referenceDeviationPct">): PaymentMarketCheck {
  const problems: string[] = [];
  if (facts.reserveUsd !== undefined && facts.reserveUsd < 250_000) problems.push("liquidez reportada abaixo de US$ 250 mil");
  if (facts.volume24hUsd !== undefined && facts.volume24hUsd < 50_000) problems.push("volume de 24h abaixo de US$ 50 mil");
  if (facts.priceChange24hPct !== undefined && Math.abs(facts.priceChange24hPct) >= 8) problems.push(`variação de 24h elevada em ${token} (${facts.priceChange24hPct.toFixed(1)}%)`);
  if (facts.referenceDeviationPct !== undefined && facts.referenceDeviationPct >= 3) problems.push(`preço onchain ${facts.referenceDeviationPct.toFixed(1)}% distante da referência agregada`);
  if (problems.length) return { status: "atencao", summary: `Atenção de mercado: ${problems.join("; ")}.` };
  const complete = facts.reserveUsd !== undefined && facts.volume24hUsd !== undefined && facts.priceChange24hPct !== undefined;
  if (!complete) return { status: "parcial", summary: "Cotação válida, mas liquidez/volume de mercado não vieram completos nesta fonte." };
  return { status: "verificado", summary: "Mercado verificado: liquidez, volume e movimento de 24h dentro dos limites do checkout." };
}

export function quoteTtlMsForMarket(check: PaymentMarketCheck): number {
  if (check.status === "atencao") return 5 * 60 * 1000;
  if (check.status === "parcial") return 8 * 60 * 1000;
  return 10 * 60 * 1000;
}

async function simplePrice(id: "solana" | "usd-coin", timeoutMs = 10000): Promise<CoinGeckoPrice> {
  const endpoint = `${baseUrl()}/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd,brl&include_last_updated_at=true`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, { headers: { Accept: "application/json", ...authHeaders() }, signal: controller.signal });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, { brl?: number; usd?: number; last_updated_at?: number }>;
    const row = data[id];
    if (!row || typeof row.brl !== "number" || !Number.isFinite(row.brl) || row.brl <= 0) throw new Error("CoinGecko sem cotação válida");
    if (typeof row.usd !== "number" || !Number.isFinite(row.usd) || row.usd <= 0) throw new Error("CoinGecko sem cotação USD válida");
    return {
      id,
      currency: "brl",
      rate: row.brl,
      usdRate: row.usd,
      lastUpdatedAt: typeof row.last_updated_at === "number" ? row.last_updated_at * 1000 : undefined,
      endpoint,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function simplePricePair(timeoutMs = 10000): Promise<{ solana: CoinGeckoPrice; usdc: CoinGeckoPrice; endpoint: string }> {
  const endpoint = `${baseUrl()}/simple/price?ids=solana,usd-coin&vs_currencies=usd,brl&include_last_updated_at=true`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, { headers: { Accept: "application/json", ...authHeaders() }, signal: controller.signal });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
    const data = (await res.json()) as Record<string, { brl?: number; usd?: number; last_updated_at?: number }>;
    const one = (id: "solana" | "usd-coin"): CoinGeckoPrice => {
      const row = data[id];
      if (!row || typeof row.brl !== "number" || !Number.isFinite(row.brl) || row.brl <= 0) throw new Error("CoinGecko sem cotação válida");
      if (typeof row.usd !== "number" || !Number.isFinite(row.usd) || row.usd <= 0) throw new Error("CoinGecko sem cotação USD válida");
      return {
        id,
        currency: "brl",
        rate: row.brl,
        usdRate: row.usd,
        lastUpdatedAt: typeof row.last_updated_at === "number" ? row.last_updated_at * 1000 : undefined,
        endpoint,
      };
    };
    return { solana: one("solana"), usdc: one("usd-coin"), endpoint };
  } finally {
    clearTimeout(timer);
  }
}

type OnchainSimplePrice = {
  data?: {
    attributes?: {
      token_prices?: Record<string, string | number>;
      total_reserve_in_usd?: Record<string, string | number>;
      h24_volume_usd?: Record<string, string | number>;
      h24_price_change_percentage?: Record<string, string | number>;
      last_trade_timestamp?: Record<string, number>;
    };
  };
};

async function fetchJson<T>(endpoint: string, timeoutMs: number, headers: Record<string, string> = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, { headers: { Accept: "application/json", ...headers }, signal: controller.signal });
    if (!res.ok) throw new Error(`${new URL(endpoint).hostname} HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

type GeckoTerminalSimplePrice = {
  data?: {
    attributes?: {
      token_prices?: Record<string, string | number>;
      total_reserve_in_usd?: Record<string, string | number>;
      h24_volume_usd?: Record<string, string | number>;
      h24_price_change_percentage?: Record<string, string | number>;
      last_trade_timestamp?: Record<string, number>;
    };
  };
};

async function usdBrlFallbackRate(timeoutMs: number): Promise<{ rate: number; endpoint: string; sourceLabel: string }> {
  // CoinGecko exchange_rates informa quantas unidades de cada moeda valem 1 BTC.
  // brl/usd é, portanto, o câmbio BRL por USD. Se a API pública estiver saturada,
  // Frankfurter (BCE) é o fallback explícito e auditável — nunca uma constante inventada.
  const exchangeEndpoint = `${baseUrl()}/exchange_rates`;
  try {
    const data = await fetchJson<{ rates?: Record<string, { value?: number }> }>(exchangeEndpoint, timeoutMs, authHeaders());
    const brl = data.rates?.brl?.value;
    const usd = data.rates?.usd?.value;
    if (typeof brl === "number" && typeof usd === "number" && brl > 0 && usd > 0) {
      return { rate: brl / usd, endpoint: exchangeEndpoint, sourceLabel: "CoinGecko exchange_rates" };
    }
  } catch {
    // Tenta o câmbio público abaixo antes de falhar a cotação.
  }
  const data = await fetchJson<{ rates?: { BRL?: number } }>(FRANKFURTER_USD_BRL, timeoutMs);
  if (typeof data.rates?.BRL !== "number" || !Number.isFinite(data.rates.BRL) || data.rates.BRL <= 0) throw new Error("câmbio USD/BRL inválido");
  return { rate: data.rates.BRL, endpoint: FRANKFURTER_USD_BRL, sourceLabel: "Frankfurter/BCE" };
}

async function publicFallbackPrice(token: PaymentToken, timeoutMs: number): Promise<CoinGeckoPrice> {
  const address = token === "SOL" ? WRAPPED_SOLANA : USDC_MAINNET;
  const tokenEndpoint = `${GECKOTERMINAL_BASE}/simple/networks/solana/token_price/${address}?${ONCHAIN_MARKET_PARAMS}`;
  const [tokenData, fx] = await Promise.all([fetchJson<GeckoTerminalSimplePrice>(tokenEndpoint, timeoutMs), usdBrlFallbackRate(timeoutMs)]);
  const rawUsd = tokenData.data?.attributes?.token_prices?.[address];
  const tokenUsd = typeof rawUsd === "string" ? Number(rawUsd) : rawUsd;
  if (typeof tokenUsd !== "number" || !Number.isFinite(tokenUsd) || tokenUsd <= 0) throw new Error("GeckoTerminal sem preço válido");
  const market = marketFacts(tokenData.data?.attributes, address);
  return {
    id: token === "SOL" ? "solana" : "usd-coin",
    currency: "brl",
    rate: tokenUsd * fx.rate,
    usdRate: tokenUsd,
    ...market,
    lastUpdatedAt: market.marketAt,
    endpoint: `${tokenEndpoint} | fx:${fx.endpoint}`,
    sourceLabel: `GeckoTerminal/CoinGecko + ${fx.sourceLabel}`,
  };
}

/**
 * Preço de pagamento em BRL usando o endpoint onchain/GeckoTerminal da CoinGecko para o token Solana
 * e o par simples USDC/USD/BRL como câmbio de referência. Assim o dado de mercado não é só um câmbio
 * genérico: o preço do ativo vem de pools Solana (com liquidez/volume/trade no endpoint auditável).
 * Sem chave/sem cobertura onchain, cai para simple/price — nunca inventa cotação.
 */
export async function paymentPriceBrl(token: PaymentToken, timeoutMs = 10000): Promise<CoinGeckoPrice> {
  const address = token === "SOL" ? WRAPPED_SOLANA : USDC_MAINNET;
  const onchainEndpoint =
    `${baseUrl()}/onchain/simple/networks/solana/token_price/${address}` +
    `?${ONCHAIN_MARKET_PARAMS}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let data: OnchainSimplePrice;
    try {
      const res = await fetch(onchainEndpoint, { headers: { Accept: "application/json", ...authHeaders() }, signal: controller.signal });
      if (!res.ok) throw new Error(`CoinGecko onchain HTTP ${res.status}`);
      data = (await res.json()) as OnchainSimplePrice;
    } finally {
      clearTimeout(timer);
    }
    const attrs = data.data?.attributes;
    const rawUsd = attrs?.token_prices?.[address];
    const tokenUsd = typeof rawUsd === "string" ? Number(rawUsd) : rawUsd;
    if (typeof tokenUsd !== "number" || !Number.isFinite(tokenUsd) || tokenUsd <= 0) throw new Error("CoinGecko onchain sem preço do token");

    const pair = await simplePricePair(timeoutMs);
    const brlPerUsd = pair.usdc.rate / (pair.usdc.usdRate ?? 1);
    if (!Number.isFinite(brlPerUsd) || brlPerUsd <= 0) throw new Error("CoinGecko sem par BRL/USD válido");
    const referenceUsd = token === "SOL" ? pair.solana.usdRate : pair.usdc.usdRate;
    const referenceDeviationPct = referenceUsd && referenceUsd > 0 ? (Math.abs(tokenUsd - referenceUsd) / referenceUsd) * 100 : undefined;
    const lastTrade = attrs?.last_trade_timestamp?.[address];
    const updatedCandidates = [pair.solana.lastUpdatedAt, pair.usdc.lastUpdatedAt, typeof lastTrade === "number" ? lastTrade * 1000 : undefined].filter(
      (value): value is number => typeof value === "number",
    );
    return {
      id: token === "SOL" ? "solana" : "usd-coin",
      currency: "brl",
      rate: tokenUsd * brlPerUsd,
      usdRate: tokenUsd,
      lastUpdatedAt: updatedCandidates.length ? Math.min(...updatedCandidates) : undefined,
      ...marketFacts(attrs, address),
      referenceDeviationPct,
      endpoint: `${onchainEndpoint} | fx:${pair.endpoint}`,
    };
  } catch {
    try {
      return await publicFallbackPrice(token, timeoutMs);
    } catch {
      return simplePrice(token === "SOL" ? "solana" : "usd-coin", timeoutMs);
    }
  }
}

/** Compatibilidade: preço simples de um ativo em BRL. */
export async function simplePriceBrl(id: "solana" | "usd-coin", timeoutMs = 10000): Promise<CoinGeckoPrice> {
  return simplePrice(id, timeoutMs);
}

export function brlCentsToTokenAmount(amountBrlCents: number, tokenPriceBrl: number, decimals: number): string {
  if (!Number.isInteger(amountBrlCents) || amountBrlCents <= 0) throw new Error("valor em centavos deve ser inteiro positivo");
  if (!Number.isFinite(tokenPriceBrl) || tokenPriceBrl <= 0) throw new Error("preço inválido");
  const tokenAmount = amountBrlCents / 100 / tokenPriceBrl;
  return tokenAmount.toFixed(decimals).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

/** Apenas para testes: evita que uma cotação cacheada atravesse casos independentes. */
export function resetQuoteCacheForTests(): void {
  memoryCache.clear();
}

/**
 * Converte centavos BRL para SOL/USDC usando CoinGecko. Cache de segundos reduz chamada e custo;
 * cache persistente só aceita cotação ainda válida — RPC/CoinGecko indisponível nunca inventa preço.
 */
export async function quoteTokenAmount(
  amountBrlCents: number,
  token: PaymentToken,
  ttlSeconds: number,
  ctx?: MutationCtx,
  now = Date.now(),
): Promise<TokenQuote> {
  const ttlMs = Math.max(5, Math.round(ttlSeconds)) * 1000;
  const key = token;
  const mem = memoryCache.get(key);
  if (mem && now - mem.cachedAt < MEMORY_TTL_MS) {
    const price = mem.value;
    return {
      ...price,
      amountToken: brlCentsToTokenAmount(amountBrlCents, price.priceBrl, token === "SOL" ? 9 : 6),
      quotedAt: now,
      expiresAt: now + ttlMs,
    };
  }

  const readDbCache = async () => {
    if (!ctx) return null;
    const cached = await ctx.db
      .query("priceCache")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!cached || now - cached.fetchedAt > MAX_PRICE_AGE_MS || cached.rate <= 0) return null;
    const price: TokenQuote = {
      token,
      amountToken: "",
      priceBrl: cached.rate,
      priceUsd: cached.usdRate ?? cached.rate,
      quotedAt: cached.fetchedAt,
      expiresAt: 0,
      source: "coingecko",
      endpoint: cached.endpoint,
    };
    return price;
  };

  let base: TokenQuote | null = null;
  try {
    const pair = await simplePricePair();
    const selected = token === "SOL" ? pair.solana : pair.usdc;
    const updatedAt = selected.lastUpdatedAt ?? now;
    if (now - updatedAt > MAX_PRICE_AGE_MS) throw new Error("cotação desatualizada da CoinGecko");
    base = {
      token,
      amountToken: "",
      priceBrl: selected.rate,
      priceUsd: selected.usdRate ?? selected.rate,
      quotedAt: updatedAt,
      expiresAt: 0,
      source: "coingecko",
      endpoint: pair.endpoint,
    };
    const other = token === "SOL" ? pair.usdc : pair.solana;
    const otherToken: PaymentToken = token === "SOL" ? "USDC" : "SOL";
    memoryCache.set(otherToken, {
      value: {
        token: otherToken,
        amountToken: "",
        priceBrl: other.rate,
        priceUsd: other.usdRate ?? other.rate,
        quotedAt: other.lastUpdatedAt ?? now,
        expiresAt: 0,
        source: "coingecko",
        endpoint: pair.endpoint,
      },
      cachedAt: now,
    });
    if (ctx) {
      for (const [cacheKey, price] of [
        [token, selected],
        [otherToken, other],
      ] as Array<[PaymentToken, CoinGeckoPrice]>) {
        const existing = await ctx.db
          .query("priceCache")
          .withIndex("by_key", (q) => q.eq("key", cacheKey))
          .unique();
        const row = { key: cacheKey, rate: price.rate, usdRate: price.usdRate ?? price.rate, fetchedAt: now, endpoint: pair.endpoint, stale: false };
        if (existing) await ctx.db.patch(existing._id, row);
        else await ctx.db.insert("priceCache", row);
      }
    }
  } catch (error) {
    base = await readDbCache();
    if (!base) throw error;
  }

  memoryCache.set(key, { value: base, cachedAt: now });
  return {
    ...base,
    amountToken: brlCentsToTokenAmount(amountBrlCents, base.priceBrl, token === "SOL" ? 9 : 6),
    quotedAt: now,
    expiresAt: now + ttlMs,
  };
}
