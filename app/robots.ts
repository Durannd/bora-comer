import type { MetadataRoute } from "next";
import { PRIVATE_PATHS } from "@/convex/lib/publicPage";
import { siteOrigin } from "@/lib/public-page-server";

// W03: /robots.txt. Páginas públicas (/n/<slug>, /entrar, llms.txt) liberadas; telas do app (login) fora.
export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await siteOrigin();
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: `${origin}/sitemap.xml`,
  };
}
