import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/**
 * Sitemap só com rotas públicas indexáveis. `/` continua por ser a entrada do produto para quem não
 * está logado; `/para-negocios-locais` é a landing estática e rastreável. Nada de rotas privadas aqui:
 * sitemap com URL que o crawler não consegue renderizar vira ruído no Search Console. `/entrar` fica
 * de fora por ser utilitário e `/r/` por ser redirect rastreado (ver robots.ts).
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: `${siteUrl}/`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/para-negocios-locais`,
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
