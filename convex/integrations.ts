import { query } from "./_generated/server";

/** Quais conectores estão ativos (só booleanos — nunca expõe as chaves). */
export const status = query({
  args: {},
  handler: async () => [
    {
      key: "gemini",
      label: "Gemini (agentes e visão)",
      connected: Boolean(process.env.GEMINI_API_KEY),
      note: "Cérebro dos agentes; sem ele, modo heurístico",
    },
    {
      key: "firecrawl",
      label: "Firecrawl",
      connected: Boolean(process.env.FIRECRAWL_API_KEY),
      note: "Concorrentes, eventos e buzz em páginas públicas",
    },
    { key: "resend", label: "Resend", connected: Boolean(process.env.RESEND_API_KEY), note: "Relatório semanal por e-mail" },
    { key: "trends", label: "Google Trends (RSS público)", connected: true, note: "Buscas em alta no Brasil, sem chave" },
    { key: "meteo", label: "Open-Meteo", connected: true, note: "Clima da cidade, sem chave" },
    { key: "youtube", label: "YouTube Data API", connected: Boolean(process.env.YOUTUBE_API_KEY), note: "Vídeos em alta no BR" },
    {
      key: "shotstack",
      label: "Shotstack",
      connected: Boolean(process.env.SHOTSTACK_API_KEY),
      note: "Render MP4 9:16; sem ele, preview no navegador",
    },
    {
      key: "instagram",
      label: "Instagram Graph API",
      connected: Boolean(process.env.IG_USER_ID && process.env.IG_ACCESS_TOKEN),
      note: "Publicação real; sem ele, simulada",
    },
    { key: "gbp", label: "Google Business Profile", connected: false, note: "Produção: OAuth do dono (todas as avaliações + resposta)" },
    { key: "ifood", label: "iFood Merchant API", connected: false, note: "Produção: avaliações da loja autorizada pelo dono" },
  ],
});
