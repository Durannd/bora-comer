import type { NextRequest } from "next/server";
import { closeBadJson, closeError, closeFailureStatus, closeJsonBody, closePost, closeVisitor } from "@/lib/close-server";
import type { BuyerMessageResult } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await closeJsonBody(req);
    if (!body) return closeBadJson();
    const result = await closePost<BuyerMessageResult>("/close/message", { ...body, visitor: await closeVisitor(req) }, 22000);
    return Response.json(result, { status: result.ok ? 200 : closeFailureStatus(result.error), headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para responder agora.");
  }
}
