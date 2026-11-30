// Só no servidor do Next: dados da página pública /n/<slug> (sem login) e a origem do site para links absolutos.
import { fetchQuery } from "convex/nextjs";
import { headers } from "next/headers";
import { cache } from "react";
import { api } from "@/convex/_generated/api";
import type { PublicPage } from "@/convex/lib/publicPage";
import { PUBLIC_SLUG_RE } from "@/convex/lib/publicPage";

/** Uma ida ao Convex por request (metadata, página e JSON-LD leem o mesmo resultado). */
export const getPublicPage = cache(async (slug: string): Promise<PublicPage | null> => {
  if (!PUBLIC_SLUG_RE.test(slug)) return null;
  try {
    return await fetchQuery(api.businesses.publicPage, { slug });
  } catch {
    return null;
  }
});

export type PublicPageRef = { slug: string; name: string; demo: boolean };

/** Páginas públicas no ar (a demo vem marcada: entra no llms.txt, fica fora do sitemap). */
export async function activePublicPages(): Promise<PublicPageRef[]> {
  try {
    return await fetchQuery(api.businesses.publicPages, {});
  } catch {
    return [];
  }
}

/** Só as indexáveis (sitemap): sem a demo, que é noindex. */
export async function activePublicSlugs(): Promise<string[]> {
  return (await activePublicPages()).filter((p) => !p.demo).map((p) => p.slug);
}

/** Origem pública do site: NEXT_PUBLIC_SITE_URL se houver; senão o host do próprio request (Vercel/local). */
export async function siteOrigin(): Promise<string> {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
