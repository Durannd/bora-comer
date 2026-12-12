// Render no servidor (Remotion), chamado pelo Convex (convex/render.ts).
//   GET  /api/render          → saúde: segredo, Blob e snapshot prontos? (503 se não: o fluxo usa o /previa)
//   POST /api/render          → { kind: "reel", inputProps }   → dispara o MP4 (detached) e devolve { id }
//                               { kind: "slides", inputProps } → gera um JPEG por slide e devolve { urls }
// Protegido por `Authorization: Bearer <RENDER_SECRET>`. Progresso do Reel em GET /api/render/[id].
// A rota só autoriza, confere o formato e responde: esquemas, regras e execução ficam em lib/render/.
// Em produção executa no Vercel Sandbox; em desenvolvimento sem Blob e snapshot, na própria máquina.
import { chooseProvider } from "@/lib/render/choose";
import { authorized, json } from "@/lib/render/http";
import { renderBody } from "@/lib/render/schemas";

export const runtime = "nodejs";
// Carrossel roda síncrono (até 10 stills num sandbox); o Reel só dispara e volta.
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const provider = await chooseProvider();
  const error = await provider.health();
  return error ? json({ ok: false, error }, 503) : json({ ok: true });
}

export async function POST(req: Request) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const provider = await chooseProvider();
  const missing = provider.missingConfig();
  if (missing) return json({ error: missing }, 503);
  const parsed = renderBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "pedido inválido", issues: parsed.error.issues.slice(0, 5) }, 400);
  const { body, status } = await provider.start(parsed.data, new URL(req.url).origin);
  return json(body, status);
}
