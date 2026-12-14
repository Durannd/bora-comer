// URL canônica do site (robots/sitemap/OG precisam de absoluta). SITE_URL vence quando configurada;
// o fallback é o deployment público documentado no README — em dev não importa, nada indexa localhost.
// Módulo próprio (e não o layout) para robots.ts/sitemap.ts não puxarem a árvore de UI inteira.
export const siteUrl = (process.env.SITE_URL ?? "https://boca-a-boca-ten.vercel.app").replace(/\/+$/, "");
