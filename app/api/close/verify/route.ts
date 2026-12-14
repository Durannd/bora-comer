import type { NextRequest } from "next/server";
import { closeError, closePost, closeVisitor } from "@/lib/close-server";
import type { PublicOrder } from "@/lib/close-types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { code?: string };
    const order = await closePost<PublicOrder | null>("/close/verify", { code: body.code ?? "", visitor: await closeVisitor(req) }, 15000);
    return Response.json(order, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para verificar o pagamento agora.");
  }
}
