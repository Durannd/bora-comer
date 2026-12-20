// Conectores autorizados: feeds públicos, APIs oficiais e Firecrawl (sites públicos).
// Nenhum conector contorna captcha, login ou limites de plataforma.
import { geminiGrounded } from "./gemini";
import { claimLines, parseFindings, type Finding } from "./research";
import { cut, isAllowedSource, corta } from "./text";

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Google Trends "Trending Now" (RSS público) ----------
export type TrendingSearch = {
  term: string;
  traffic: string;
  news: Array<{ title: string; url: string; source: string }>;
  pubDate: string;
};

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : "";
};

export function parseTrendsRss(xml: string): TrendingSearch[] {
  const items = xml
    .split("<item>")
    .slice(1)
    .map((chunk) => chunk.split("</item>")[0]);
  return items
    .map((item) => ({
      term: tag(item, "title"),
      traffic: tag(item, "ht:approx_traffic"),
      pubDate: tag(item, "pubDate"),
      news: item
        .split("<ht:news_item>")
        .slice(1)
        .map((n) => ({ title: tag(n, "ht:news_item_title"), url: tag(n, "ht:news_item_url"), source: tag(n, "ht:news_item_source") }))
        .filter((n) => n.title)
        .slice(0, 2),
    }))
    .filter((i) => i.term);
}

export async function googleTrendingNow(geo = "BR"): Promise<TrendingSearch[]> {
  const res = await fetchWithTimeout(`https://trends.google.com/trending/rss?geo=${geo}`, { headers: { Accept: "application/rss+xml" } });
  if (!res.ok) throw new Error(`Google Trends RSS HTTP ${res.status}`);
  return parseTrendsRss(await res.text()).slice(0, 25);
}

// ---------- Open-Meteo (clima, sem chave) ----------
export type WeatherDay = { date: string; tMax: number; tMin: number; rainMm: number; code: number };

export async function weatherForecast(lat: number, lon: number): Promise<WeatherDay[]> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&timezone=America%2FSao_Paulo&forecast_days=7`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const data = (await res.json()) as {
    daily?: {
      time: string[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_sum: number[];
      weather_code: number[];
    };
  };
  const d = data.daily;
  if (!d) return [];
  return d.time.map((date, i) => ({
    date,
    tMax: d.temperature_2m_max[i],
    tMin: d.temperature_2m_min[i],
    rainMm: d.precipitation_sum[i],
    code: d.weather_code[i],
  }));
}

/** Gatilhos de clima que mudam o movimento do comércio local: frio, chuva, calor. */
export function weatherTriggers(days: WeatherDay[]): Array<{ label: string; date: string; detail: string }> {
  const out: Array<{ label: string; date: string; detail: string }> = [];
  for (const d of days.slice(0, 5)) {
    if (d.tMin <= 12) out.push({ label: "Frente fria", date: d.date, detail: `mínima de ${Math.round(d.tMin)}°C` });
    else if (d.rainMm >= 8) out.push({ label: "Dia de chuva", date: d.date, detail: `${Math.round(d.rainMm)} mm de chuva previstos` });
    else if (d.tMax >= 30) out.push({ label: "Calorão", date: d.date, detail: `máxima de ${Math.round(d.tMax)}°C` });
  }
  // Um gatilho por tipo, o mais próximo.
  return out.filter((t, i, arr) => arr.findIndex((o) => o.label === t.label) === i).slice(0, 2);
}

// ---------- Firecrawl (patrocinador) ----------
export function hasFirecrawl(): boolean {
  return Boolean(process.env.FIRECRAWL_API_KEY);
}

export type WebResult = { title: string; url: string; snippet: string; markdown?: string };

export async function firecrawlSearch(query: string, limit = 6, scrape = false): Promise<WebResult[]> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new Error("FIRECRAWL_API_KEY não configurada.");
  const res = await fetchWithTimeout(
    "https://api.firecrawl.dev/v2/search",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        limit,
        country: "BR",
        location: "Brazil",
        ...(scrape ? { scrapeOptions: { formats: ["markdown"], onlyMainContent: true } } : {}),
      }),
    },
    45000,
  );
  if (!res.ok) throw new Error(`Firecrawl search HTTP ${res.status}: ${corta(await res.text(), 200)}`);
  const data = (await res.json()) as {
    data?:
      | { web?: Array<{ title?: string; url?: string; description?: string; markdown?: string }> }
      | Array<{ title?: string; url?: string; description?: string; markdown?: string }>;
  };
  const list = Array.isArray(data.data) ? data.data : (data.data?.web ?? []);
  return list
    .filter((r) => isAllowedSource(r.url))
    .map((r) => ({
      title: cut(r.title, 160),
      url: r.url!,
      snippet: cut(r.description, 500),
      markdown: r.markdown ? cut(r.markdown, 4000) : undefined,
    }));
}

export async function firecrawlScrape(url: string): Promise<{ title: string; markdown: string }> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new Error("FIRECRAWL_API_KEY não configurada.");
  const res = await fetchWithTimeout(
    "https://api.firecrawl.dev/v2/scrape",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true }),
    },
    60000,
  );
  if (!res.ok) throw new Error(`Firecrawl scrape HTTP ${res.status}`);
  const data = (await res.json()) as { data?: { markdown?: string; metadata?: { title?: string } } };
  return { title: cut(data.data?.metadata?.title, 200), markdown: cut(data.data?.markdown, 8000) };
}

// ---------- YouTube Data API (oficial) ----------
export async function youtubeMostPopular(
  regionCode = "BR",
  categoryId = "26",
): Promise<Array<{ title: string; url: string; views: number }>> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  const url = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=${regionCode}&videoCategoryId=${categoryId}&maxResults=15&key=${key}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: Array<{ id: string; snippet: { title: string }; statistics: { viewCount?: string } }> };
  return (data.items ?? []).map((i) => ({
    title: i.snippet.title,
    url: `https://www.youtube.com/watch?v=${i.id}`,
    views: Number(i.statistics.viewCount ?? 0),
  }));
}

// ---------- Busca do Google via Gemini (grounding oficial) ----------
const GROUNDING_REDIRECT = /^https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\//;

/**
 * Link do grounding → endereço da página (o Google entrega um redirecionador). Devolve null quando o
 * destino é de plataforma que não usamos (Instagram, TikTok, X...), e o próprio redirecionador se a
 * resolução falhar (ele ainda leva à fonte).
 */
export async function resolveGroundingUrl(uri: string): Promise<string | null> {
  if (!GROUNDING_REDIRECT.test(uri)) return isAllowedSource(uri) ? uri : null;
  try {
    const res = await fetchWithTimeout(uri, { redirect: "manual" }, 6000);
    const location = res.headers.get("location");
    if (!location) return uri;
    return isAllowedSource(location) ? location : null;
  } catch {
    return uri;
  }
}

export type GroundedResearch = { findings: Finding[]; searchEntryPoint?: string; queries: string[]; withoutSource: number };

/** Uma consulta de pesquisa com grounding: achados com fonte, links já resolvidos. Falha rápido (1 tentativa extra). */
export async function groundedResearch(prompt: string, now: number, opts: { withKind?: boolean; max?: number } = {}): Promise<GroundedResearch> {
  const answer = await geminiGrounded(prompt, 45000, true, { temperature: 0.2, attempts: 2 });
  const findings = parseFindings(answer, now, opts);
  const cache = new Map<string, string | null>();
  for (const f of findings) {
    const resolved: Finding["sources"] = [];
    for (const s of f.sources) {
      if (!cache.has(s.url)) cache.set(s.url, await resolveGroundingUrl(s.url));
      const url = cache.get(s.url);
      if (url) resolved.push({ title: s.title, url });
    }
    f.sources = resolved.filter((s, i, arr) => arr.findIndex((o) => o.url === s.url) === i);
  }
  const kept = findings.filter((f) => f.sources.length);
  return {
    findings: kept,
    searchEntryPoint: answer.searchEntryPoint,
    queries: answer.queries,
    withoutSource: Math.max(0, Math.min(claimLines(answer.text), opts.max ?? 6) - kept.length),
  };
}
