// /llms.txt do site: o que é o Boca a Boca e as páginas públicas dos negócios (cada uma com o próprio llms.txt).
import { rootLlmsTxt } from "@/convex/lib/publicPage";
import { activePublicPages, siteOrigin } from "@/lib/public-page-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const origin = await siteOrigin();
  // W05: todas as páginas no ar, inclusive a da demo (marcada); o sitemap só leva as indexáveis.
  const pages = await activePublicPages();
  return new Response(rootLlmsTxt(origin, pages), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=600, s-maxage=600" },
  });
}
