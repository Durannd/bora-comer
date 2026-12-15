// Proxy server-side do Ravi Close: o navegador fala só com a Vercel; LINKS_SECRET fica aqui.
import type { NextRequest } from "next/server";
import { brDay, clientIp, visitorHash } from "@/convex/lib/clicks";
import { callConvex, clickSalt } from "@/lib/links-server";

export async function closeJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await req.json()) as unknown;
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function closeBadJson(): Response {
  return Response.json({ ok: false, error: "Pedido inválido. Confira os dados e tente de novo." }, { status: 400, headers: { "Cache-Control": "no-store" } });
}

/** Erros de validação/estado já chegam do backend com copy segura para o comprador; o status HTTP
 * precisa dizer a mesma coisa para fetch, cache e monitoramento. */
export function closeFailureStatus(message: string): number {
  const text = message.toLowerCase();
  if (/muitos|muitas|sequência|tente de novo em alguns minutos/.test(text)) return 429;
  if (/item não encontrado|loja indisponível/.test(text)) return 404;
  if (/quantidade|pedido inválido|escreva uma pergunta/.test(text)) return 400;
  if (/acabou|pausado|reservado|livres|sem preço|não está pronta|pedidos abertos|sinal menor/.test(text)) return 409;
  return 502;
}

export async function closeGet<T>(path: string, timeoutMs = 8000): Promise<T> {
  return callConvex<T>(path, { method: "GET" }, timeoutMs);
}

export async function closePost<T>(path: string, body: unknown, timeoutMs = 12000): Promise<T> {
  return callConvex<T>(path, { method: "POST", body: JSON.stringify(body) }, timeoutMs);
}

/** Visitante pseudonimizado para rate limit público. O IP cru não sai da Vercel. */
export async function closeVisitor(req: NextRequest): Promise<string | undefined> {
  const salt = clickSalt();
  if (!salt) return undefined;
  const now = Date.now();
  return visitorHash(clientIp(req.headers.get("x-forwarded-for"), (req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip"))), req.headers.get("user-agent") ?? "", brDay(now), salt);
}

export function closeError(error: unknown, fallback = "Não deu para carregar agora."): Response {
  // Exceções aqui são de infraestrutura (URL/status interno do Convex), não validação de negócio.
  // O detalhe fica no log da Vercel; o chamador anônimo recebe só a copy segura.
  console.error("close proxy error", error);
  return Response.json({ ok: false, error: fallback }, { status: 502, headers: { "Cache-Control": "no-store" } });
}
