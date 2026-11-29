// /n/<slug>/llms.txt: a página pública do negócio em texto simples, para assistentes de IA.
import { llmsTxt } from "@/convex/lib/publicPage";
import { getPublicPage, siteOrigin } from "@/lib/public-page-server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getPublicPage(slug);
  if (!page) return new Response("Página não encontrada.\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const body = llmsTxt(page, `${await siteOrigin()}/n/${page.slug}`);
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=300",
      ...(page.isDemo ? { "X-Robots-Tag": "noindex" } : {}),
    },
  });
}
