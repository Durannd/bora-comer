import { closeError, closeGet } from "@/lib/close-server";
import type { BuyerConversation } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = new URL(req.url).searchParams.get("session") ?? "";
  try {
    const conversation = await closeGet<BuyerConversation | null>(`/close/conversation?session=${encodeURIComponent(session)}`);
    return Response.json(conversation, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error);
  }
}
