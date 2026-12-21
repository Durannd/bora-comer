// Foto do storage do Convex com cache de CDN: o id do storage é imutável (arquivo novo = id novo), então a
// resposta vale para sempre e a Vercel a guarda; o Convex entrega cada arquivo uma vez por região, não a
// cada visita. Só busca no NOSSO Convex (NEXT_PUBLIC_CONVEX_URL) e só ids válidos: não é open proxy.
// Arquivo grande demais para a função (ou que não é foto) é redirecionado para a URL original.
import { PROXY_IMAGE_TYPES, PROXY_MAX_BYTES, STORAGE_ID_RE } from "@/lib/media-url";

const IMMUTABLE = "public, max-age=31536000, s-maxage=31536000, immutable";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const base = process.env.NEXT_PUBLIC_CONVEX_URL?.replace(/\/$/, "");
  if (!STORAGE_ID_RE.test(id)) return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });
  if (!base) return new Response("Not configured", { status: 503, headers: { "Cache-Control": "no-store" } });
  const upstream = `${base}/api/storage/${id}`;
  const direct = (cache: string) => new Response(null, { status: 307, headers: { Location: upstream, "Cache-Control": cache } });

  let res: Response;
  try {
    // Guardada também no cache de dados, que sobrevive a uma publicação nova do site (o da CDN não sobrevive).
    res = await fetch(upstream, { cache: "force-cache", signal: AbortSignal.timeout(20_000) });
  } catch {
    return direct("no-store");
  }
  if (res.status === 404) {
    await res.body?.cancel();
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    return direct("no-store");
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const length = Number(res.headers.get("content-length"));
  if (!PROXY_IMAGE_TYPES.has(type) || !Number.isFinite(length) || length <= 0 || length > PROXY_MAX_BYTES) {
    await res.body.cancel();
    // O destino também é imutável: o redirecionamento pode ficar no cache.
    return direct(IMMUTABLE);
  }
  return new Response(res.body, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(length),
      "Cache-Control": IMMUTABLE,
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
