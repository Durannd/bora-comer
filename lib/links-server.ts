// Só no servidor do Next (route handler e página de exemplo do link rastreado). Nunca importar em componente cliente:
// lê LINKS_SECRET/CLICK_SALT, que não podem ir para o navegador (sem prefixo NEXT_PUBLIC_, o Next nunca os embute no cliente).

/** HTTP actions vivem em *.convex.site (o NEXT_PUBLIC_CONVEX_URL é *.convex.cloud). */
export function convexSiteUrl(): string | null {
  const explicit = process.env.CONVEX_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  // O CLI do Convex já grava a URL de HTTP actions em desenvolvimento (inclusive local, onde ela
  // não é derivável trocando .cloud por .site: a API roda numa porta e as actions em outra).
  const publicSite = process.env.NEXT_PUBLIC_CONVEX_SITE_URL;
  if (publicSite) return publicSite.replace(/\/$/, "");
  const cloud = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!cloud) return null;
  return cloud.replace(/\/$/, "").replace(/\.convex\.cloud$/, ".convex.site");
}

export function linksSecret(): string | null {
  return process.env.LINKS_SECRET || null;
}

/** Sal do hash diário do visitante (fica só na Vercel). Sem CLICK_SALT, deriva do segredo compartilhado. */
export function clickSalt(): string | null {
  return process.env.CLICK_SALT || process.env.LINKS_SECRET || null;
}

export async function callConvex<T>(path: string, init: RequestInit, timeoutMs = 5000): Promise<T> {
  const site = convexSiteUrl();
  const secret = linksSecret();
  if (!site || !secret) throw new Error("links não configurados");
  const res = await fetch(`${site}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), "x-links-secret": secret, "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`convex ${res.status}`);
  return (await res.json()) as T;
}
