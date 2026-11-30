// SEO do site sem perfil no Google: só o que o PageSpeed (Lighthouse, celular) mediu de verdade.
// Usado na demo (negócio fictício, sem Place ID) para medir a página pública real /n/<slug>.
import type { PageSpeedSummary, SeoItem } from "./ingest";

export function siteSeoChecklist(input: { url: string; pageSpeed: PageSpeedSummary; noindex: boolean }): {
  score: number;
  items: SeoItem[];
} {
  const ps = input.pageSpeed;
  const items: SeoItem[] = [{ key: "site", label: "Site, catálogo ou cardápio online", ok: true, detail: input.url, weight: 1 }];
  if (ps.performance !== null) {
    items.push({
      key: "velocidade",
      label: "Site rápido no celular",
      ok: ps.performance >= 50,
      detail: `PageSpeed (celular): ${ps.performance}/100`,
      weight: 1,
    });
  }
  if (ps.seo !== null) {
    items.push({
      key: "seo_site",
      label: "SEO técnico do site",
      ok: ps.seo >= 80,
      detail: `Lighthouse SEO: ${ps.seo}/100${input.noindex ? " (a página da demo é noindex de propósito, o que baixa esta nota)" : ""}`,
      weight: 1,
    });
  }
  const total = items.reduce((s, i) => s + i.weight, 0);
  const got = items.filter((i) => i.ok).reduce((s, i) => s + i.weight, 0);
  return { score: Math.round((got / total) * 100), items };
}

/** Endereço público da página do negócio (/n/<slug>) a partir do SITE_URL/APP_URL; null sem um deles. */
export function publicPageUrl(base: string | undefined, publicSlug: string | undefined): string | null {
  const root = (base ?? "").trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(root) || !publicSlug) return null;
  return `${root}/n/${encodeURIComponent(publicSlug)}`;
}
