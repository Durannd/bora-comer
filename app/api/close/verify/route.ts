import type { NextRequest } from "next/server";
import { closeBadJson, closeError, closeJsonBody, closePost, closeVisitor } from "@/lib/close-server";
import type { PublicOrder } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await closeJsonBody(req);
    if (!body) return closeBadJson();
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!code) return Response.json(null, { headers: { "Cache-Control": "no-store" } });
    const order = await closePost<PublicOrder | null>("/close/verify", { code, visitor: await closeVisitor(req) }, 15000);
    return Response.json(order, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para verificar o pagamento agora.");
  }
}
