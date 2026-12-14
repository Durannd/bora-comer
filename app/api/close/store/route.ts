import { closeError, closeGet } from "@/lib/close-server";
import type { PublicStore } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug") ?? "";
  try {
    const store = await closeGet<PublicStore | null>(`/close/store?slug=${encodeURIComponent(slug)}`);
    return Response.json(store, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error);
  }
}
