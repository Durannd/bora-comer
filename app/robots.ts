import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/**
 * robots: as rotas públicas indexáveis são `/` e `/para-negocios-locais`; a landing é o conteúdo estático principal. Tudo o mais é bloqueado por um destes motivos:
 * - telas do app (`/plano`, `/escuta` …): dados privados do negócio atrás de login; para o crawler
 *   seriam só duplicatas da tela de entrada, diluindo o sinal da home;
 * - `/entrar`: utilitário do link mágico, mesmo conteúdo da `/` (duplicata);
 * - `/novo-negocio`: formulário de onboarding, não é conteúdo;
 * - `/r/`: redirects rastreados de WhatsApp — indexar queimaria cliques com bots e expõe códigos.
 * O sitemap só lista o que aqui é permitido (os dois arquivos contam a mesma história).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/entrar",
        "/novo-negocio",
        "/r/",
        "/configuracoes",
        "/copiloto",
        "/escuta",
        "/estudio",
        "/mercado",
        "/ordens",
        "/parcerias",
        "/plano",
        "/tendencias",
        "/visibilidade",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
