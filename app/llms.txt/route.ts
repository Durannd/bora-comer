// /llms.txt do site: o que é o Ravi e as páginas públicas dos negócios (cada uma com o próprio llms.txt).
import { rootLlmsTxt } from "@/convex/lib/publicPage";
import { itensDoPlano, NOS_DOIS_PLANOS, ORDEM_PLANOS, PLANOS } from "@/convex/lib/planos";
import { FAQ, LINKS, ONE_LINER, RESEARCH } from "@/lib/site";
import { activePublicPages, siteOrigin } from "@/lib/public-page-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const origin = await siteOrigin();
  // W05: todas as páginas no ar, inclusive a da demo (marcada); o sitemap só leva as indexáveis.
  const pages = await activePublicPages();
  const about = [
    ONE_LINER,
    "",
    "## Como funciona",
    "",
    "1. Escuta: junta avaliações e comentários numa fila só.",
    "2. Prepara: escreve a resposta e cria o post com as fotos da casa.",
    "3. O dono aprova: lê a prévia no Telegram, no WhatsApp ou no site e dá o ok.",
    "4. Publica: o post sai no Instagram na hora ou no horário escolhido.",
    "",
    `## ${RESEARCH.title}`,
    "",
    `- ${RESEARCH.intro} ${RESEARCH.note}`,
    `- ${RESEARCH.findings.map((r) => `${r.who}: ${r.text}`).join(" ")}`,
    "",
    "## Preços",
    "",
    ...ORDEM_PLANOS.map((p) => `- ${PLANOS[p].nome}: R$ ${PLANOS[p].precoMes} por mês (${itensDoPlano(p).join("; ")})`),
    "",
    "Nos dois planos:",
    ...NOS_DOIS_PLANOS.map((item) => `- ${item}`),
    "",
    "## Perguntas comuns",
    "",
    ...FAQ.flatMap((f) => [`### ${f.q}`, "", f.a, ""]),
    "## Links",
    "",
    `- [Página inicial](${origin}/)`,
    `- [Vídeo da demonstração](${LINKS.video})`,
    `- [Código aberto](${LINKS.repo})`,
    "",
  ].join("\n");
  return new Response(`${rootLlmsTxt(origin, pages)}\n${about}`, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=600, s-maxage=600" },
  });
}
