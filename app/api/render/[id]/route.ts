// Progresso do Reel disparado em POST /api/render. Terminou (pronto/erro/expirado): para o sandbox.
import { providerOfJob } from "@/lib/render/choose";
import { authorized, json } from "@/lib/render/http";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const { id } = await params;
  const { body, status } = await (await providerOfJob(id)).progress(id);
  return json(body, status);
}
