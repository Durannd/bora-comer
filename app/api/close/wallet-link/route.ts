import type { NextRequest } from "next/server";
import { closeBadJson, closeError, closeGet, closeJsonBody, closePost } from "@/lib/close-server";

export const dynamic = "force-dynamic";

type WalletLinkResult = { ok: true } | { ok: false; error: string };

export async function GET(req: NextRequest) {
  try {
    const code = req.nextUrl.searchParams.get("code") ?? "";
    const preview = await closeGet<unknown>(`/close/wallet-link?code=${encodeURIComponent(code.slice(0, 80))}`, 8000);
    return Response.json(preview, { status: preview ? 200 : 404, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para abrir este link agora.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await closeJsonBody(req);
    if (!body) return closeBadJson();
    const result = await closePost<WalletLinkResult>("/close/wallet-link", { code: body.code, address: body.address, signature: body.signature }, 10000);
    const status = result.ok ? 200 : /endereço|assinatura|carteira/i.test(result.error) ? 400 : 410;
    return Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return closeError(error, "Não deu para conectar a carteira agora.");
  }
}
