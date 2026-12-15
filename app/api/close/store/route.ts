import { closeError, closeGet } from "@/lib/close-server";
import type { PublicStore } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const slug = url.searchParams.get("slug") ?? "";
  const preview = url.searchParams.get("previa") ? `&previa=${encodeURIComponent(url.searchParams.get("previa")!.slice(0, 64))}` : "";
  try {
    const store = await closeGet<PublicStore | null>(`/close/store?slug=${encodeURIComponent(slug)}${preview}`);
    return Response.json(store, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error);
  }
}
