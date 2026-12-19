import type { MetadataRoute } from "next";
import { CONTENT_UPDATED_AT } from "@/lib/site";
import { activePublicSlugs, siteOrigin } from "@/lib/public-page-server";

// Sitemap: a home e as páginas públicas ativas dos negócios (/n/<slug>). A demo fica de fora (dados fictícios).
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await siteOrigin();
  const slugs = await activePublicSlugs();
  return [
    { url: `${origin}/`, lastModified: CONTENT_UPDATED_AT, changeFrequency: "weekly", priority: 1 },
    // W04: as páginas públicas indexáveis (a entrada e o llms.txt); /n/<slug> da demo é noindex e fica fora.
    { url: `${origin}/entrar`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${origin}/llms.txt`, changeFrequency: "weekly", priority: 0.3 },
    ...["privacidade", "termos", "excluir-dados"].map((p) => ({ url: `${origin}/${p}`, changeFrequency: "yearly" as const, priority: 0.2 })),
    ...slugs.map((s) => ({ url: `${origin}/n/${s}`, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
