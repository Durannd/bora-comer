import type { MetadataRoute } from "next";
import { PRIVATE_PATHS } from "@/convex/lib/publicPage";
import { siteOrigin } from "@/lib/public-page-server";

// W03: /robots.txt. Páginas públicas (/n/<slug>, /entrar, llms.txt) liberadas; telas do app (login) fora.
export const dynamic = "force-dynamic";

const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "FirecrawlAgent",
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await siteOrigin();
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      // Assistentes de IA são bem-vindos nas páginas públicas: é onde o cliente do comércio pergunta.
      { userAgent: AI_CRAWLERS, allow: "/", disallow: PRIVATE_PATHS },
    ],
    sitemap: `${origin}/sitemap.xml`,
  };
}
