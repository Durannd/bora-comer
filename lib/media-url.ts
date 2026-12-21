// Fotos do storage do Convex servidas pela rota /api/m/<id> do próprio site, com cache de CDN de 1 ano:
// cada arquivo sai do Convex uma vez só (o plano grátis tem 1 GB/mês de "Data Egress"). O que fica gravado
// no banco não muda: só a URL que o navegador pede. (Sem alias "@/": o vitest importa este arquivo.)

/** Id do arquivo no caminho /api/storage/<id> (UUID no Convex atual). Só isso entra no proxy: sem open proxy. */
export const STORAGE_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/** Teto do que a rota repassa (a Vercel corta respostas de função acima de 4,5 MB): maior vai direto ao Convex. */
export const PROXY_MAX_BYTES = 4_000_000;

/** Tipos que a rota serve no próprio domínio. SVG fica de fora (rodaria script no nosso domínio). */
export const PROXY_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);

/** Id do storage se a URL é do NOSSO Convex (mesma origem do NEXT_PUBLIC_CONVEX_URL), senão null. */
export function storageIdOf(url: string, convexUrl: string | undefined): string | null {
  if (!convexUrl) return null;
  let u: URL;
  let base: URL;
  try {
    u = new URL(url);
    base = new URL(convexUrl);
  } catch {
    return null;
  }
  if (u.origin !== base.origin || u.search || u.hash) return null;
  const m = /^\/api\/storage\/([^/]+)$/.exec(u.pathname);
  return m && STORAGE_ID_RE.test(m[1]) ? m[1] : null;
}

/** URL da foto pelo cache do site; qualquer outra URL (Blob, /public, Instagram) volta igual. */
export function cachedImageUrl(url: string, convexUrl: string | undefined): string {
  const id = storageIdOf(url, convexUrl);
  return id ? `/api/m/${id}` : url;
}

/** Atalho do navegador: usa o NEXT_PUBLIC_CONVEX_URL embutido no build. Só para FOTOS (vídeo vai direto). */
export function imageSrc(url: string): string;
export function imageSrc(url: string | null | undefined): string | undefined;
export function imageSrc(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return cachedImageUrl(url, process.env.NEXT_PUBLIC_CONVEX_URL);
}

/** Como imageSrc, mas absoluta (para a composição do Remotion no navegador, que não deve depender de caminho relativo). */
export function absoluteImageSrc(url: string, origin: string | undefined, convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL): string {
  const src = cachedImageUrl(url, convexUrl);
  return origin && src.startsWith("/") ? `${origin}${src}` : src;
}

/**
 * Fonte de mídia do editor/miniaturas NO NAVEGADOR com a foto pelo cache do site; vídeo fica como está.
 * Nunca usar no render do servidor (a página roda em localhost no sandbox e o caminho relativo não abre).
 */
export function cachedSource<T extends { url: string | null; kind: "image" | "video" }>(source: T): T {
  return source.kind === "image" && source.url ? { ...source, url: imageSrc(source.url) } : source;
}
