import type { MetadataRoute } from "next";
import { activePublicSlugs, siteOrigin } from "@/lib/public-page-server";

// Sitemap: a home e as páginas públicas ativas dos negócios (/n/<slug>). A demo fica de fora (dados fictícios).
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await siteOrigin();
  const slugs = await activePublicSlugs();
  return [
    { url: `${origin}/`, changeFrequency: "weekly", priority: 0.5 },
    ...slugs.map((s) => ({ url: `${origin}/n/${s}`, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
