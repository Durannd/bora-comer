// /llms.txt do site: o que é o Boca a Boca e as páginas públicas dos negócios (cada uma com o próprio llms.txt).
import { activePublicSlugs, siteOrigin } from "@/lib/public-page-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const origin = await siteOrigin();
  const slugs = await activePublicSlugs();
  const lines = [
    "# Boca a Boca",
    "",
    "> Social media + influencer numa plataforma só, para pequenos comércios locais: escuta o que falam do negócio, produz conteúdo com a mídia real da casa e publica a página que o Google e as IAs leem.",
    "",
    // Sempre há ao menos um link: sem nenhum, o Lighthouse (agentic browsing) reprova o arquivo.
    `- [Entrar ou testar a demonstração](${origin}/entrar)`,
    "",
    "## Páginas dos negócios",
    "",
    ...(slugs.length ? slugs.map((s) => `- [${s}](${origin}/n/${s}): página pública ([texto](${origin}/n/${s}/llms.txt))`) : ["- Nenhuma página pública ainda."]),
    "",
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=600, s-maxage=600" },
  });
}
