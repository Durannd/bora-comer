// Link de WhatsApp rastreado: /r/<code> → 302 para wa.me (ou para a página de exemplo, no tenant demo).
// O IP real do cliente é lido aqui (x-forwarded-for na Vercel) e vira um hash diário NA HORA: o IP cru nunca
// sai deste processo nem é logado. Bots e prefetch recebem o mesmo 302 (a prévia do WhatsApp funciona), sem contar.
import type { NextRequest } from "next/server";
import { clientIp, deviceOf, brDay, visitorHash, CODE_RE } from "@/convex/lib/clicks";
import { callConvex, clickSalt } from "@/lib/links-server";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };
type Result = { kind: "redirect"; url: string } | { kind: "exemplo" } | { kind: "notfound" };

const HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: location } });
}

const UNAVAILABLE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Tente de novo</title></head><body style="font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem;color:#2b1d14"><h1 style="font-size:1.25rem">Não deu para abrir agora</h1><p>Tente de novo em alguns segundos.</p></body></html>`;

async function handle(req: NextRequest, { params }: Ctx): Promise<Response> {
  const { code } = await params;
  const home = new URL("/", req.nextUrl.origin).toString();
  if (!CODE_RE.test(code)) return redirect(home);
  const salt = clickSalt();
  if (!salt) return new Response(UNAVAILABLE, { status: 503, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });

  const ua = req.headers.get("user-agent") ?? "";
  const ip = clientIp(req.headers.get("x-forwarded-for"), (req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip")));
  const now = Date.now();
  const visitor = await visitorHash(ip, ua, brDay(now), salt);
  const purpose = req.headers.get("sec-purpose") || req.headers.get("purpose") || req.headers.get("x-moz") || undefined;

  let result: Result;
  try {
    result = await callConvex<Result>("/clicks/record", {
      method: "POST",
      body: JSON.stringify({ code, visitor, device: deviceOf(ua), ua: ua.slice(0, 400), method: req.method, purpose }),
    });
  } catch {
    return new Response(UNAVAILABLE, { status: 503, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
  }
  if (result.kind === "redirect") return redirect(result.url);
  if (result.kind === "exemplo") return redirect(new URL(`/r/${code}/exemplo`, req.nextUrl.origin).toString());
  // Código inexistente ou desativado: a MESMA resposta (não dá para enumerar códigos).
  return redirect(home);
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx);
}

export async function HEAD(req: NextRequest, ctx: Ctx) {
  return handle(req, ctx);
}
