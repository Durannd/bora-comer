// Progresso do Reel disparado em POST /api/render. Terminou (pronto/erro/expirado): para o sandbox.
import { authorized, json } from "@/lib/render/http";
import { vercelProvider as provider } from "@/lib/render/vercel";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const { body, status } = await provider.progress((await params).id);
  return json(body, status);
}
