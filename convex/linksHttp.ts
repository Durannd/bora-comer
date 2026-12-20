// HTTP actions do link rastreado. NÃO são públicas de fato: exigem o segredo compartilhado LINKS_SECRET,
// que só existe no servidor da Vercel (route handler app/r/[code]) e no Convex. Falham fechadas sem ele.
// O IP cru nunca chega aqui: o handler manda só o hash diário do visitante.
import { corta } from "./lib/text";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { safeEqual } from "./lib/clicks";

function authorized(req: Request): boolean {
  const expected = process.env.LINKS_SECRET;
  const got = req.headers.get("x-links-secret") ?? "";
  return Boolean(expected) && safeEqual(got, expected!);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

const DEVICES = new Set(["mobile", "desktop", "outro"]);

/** POST /clicks/record { code, visitor, device, ua, method, purpose } → { kind, url? }. */
export const recordClickHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json({ kind: "notfound" }, 401);
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ kind: "notfound" }, 400);
  }
  const str = (k: string, max: number) => (typeof body[k] === "string" ? corta(body[k] as string, max) : "");
  const device = DEVICES.has(str("device", 10)) ? (str("device", 10) as "mobile" | "desktop" | "outro") : "outro";
  const result = await ctx.runMutation(internal.links.recordClick, {
    code: str("code", 16),
    visitor: str("visitor", 32),
    device,
    ua: str("ua", 400),
    method: str("method", 8) || "GET",
    purpose: str("purpose", 40) || undefined,
  });
  return json(result);
});

/** GET /clicks/preview?code= → { businessName, message } só para link ativo de tenant demo. */
export const previewHttp = httpAction(async (ctx, req) => {
  if (!authorized(req)) return json(null, 401);
  const code = new URL(req.url).searchParams.get("code") ?? "";
  return json(await ctx.runQuery(internal.links.preview, { code: code.slice(0, 16) }));
});
