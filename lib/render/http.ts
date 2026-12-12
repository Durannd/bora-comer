// Respostas e autorização das rotas de render. O segredo é compartilhado só com o Convex (convex/render.ts).
import { createHash, timingSafeEqual } from "node:crypto";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

/** `Authorization: Bearer <RENDER_SECRET>`, comparado em tempo constante. Sem segredo configurado, ninguém passa. */
export function authorized(req: Request): boolean {
  const secret = process.env.RENDER_SECRET;
  const got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !got) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(got), digest(secret));
}
