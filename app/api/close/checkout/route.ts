import type { NextRequest } from "next/server";
import { closeBadJson, closeError, closeJsonBody, closePost, closeVisitor } from "@/lib/close-server";
import type { CheckoutCreateResult } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await closeJsonBody(req);
    if (!body) return closeBadJson();
    const result = await closePost<CheckoutCreateResult>("/close/checkout", { ...body, sourceChannel: "loja", visitor: await closeVisitor(req) }, 15000);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para criar o checkout agora.");
  }
}
