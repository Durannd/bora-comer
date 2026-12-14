import { closeError, closeGet } from "@/lib/close-server";
import type { PublicOrder } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code") ?? "";
  try {
    const order = await closeGet<PublicOrder | null>(`/close/order?code=${encodeURIComponent(code)}`);
    return Response.json(order, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error);
  }
}
