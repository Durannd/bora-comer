// PageSpeed Insights v5: desempenho e SEO técnico do site (celular). Sem chave a cota diária é 0 — exige key.
import { parsePageSpeed, type PageSpeedSummary } from "../lib/ingest";
import { fetchJson } from "./http";

export async function fetchPageSpeed(siteUrl: string, apiKey: string): Promise<PageSpeedSummary> {
  const params = new URLSearchParams({ url: siteUrl, strategy: "mobile", key: apiKey });
  params.append("category", "performance");
  params.append("category", "seo");
  const data = await fetchJson(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`, {}, 90000, "PageSpeed Insights");
  return parsePageSpeed(data);
}
