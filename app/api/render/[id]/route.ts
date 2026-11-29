// Progresso do Reel disparado em POST /api/render. Terminou (pronto/erro/expirado): para o sandbox.
import { getRenderProgress } from "@remotion/vercel";
import { Sandbox } from "@vercel/sandbox";
import { decodeJobId, jobStatusFromProgress } from "@/convex/lib/render";
import { authorized, errorText, json } from "../sandbox";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const job = decodeJobId((await params).id);
  if (!job) return json({ error: "id inválido" }, 400);
  try {
    const status = jobStatusFromProgress(await getRenderProgress(job));
    if (status.status !== "renderizando") {
      await Sandbox.get({ sandboxId: job.sandboxId })
        .then((s) => s.stop())
        .catch(() => undefined);
    }
    return json(status);
  } catch (error) {
    // Falha de rede/credencial ao consultar: o Convex tenta de novo no próximo ciclo.
    return json({ error: errorText(error) }, 502);
  }
}
