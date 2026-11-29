// Peças comuns das rotas de render: segredo compartilhado com o Convex, snapshot do Vercel Sandbox
// (criado por scripts/render-snapshot.mjs) e opções do Chrome. Só roda no servidor (runtime Node).
import { createHash, timingSafeEqual } from "node:crypto";
import { head } from "@vercel/blob";
import { Sandbox } from "@vercel/sandbox";

/** Vida máxima do sandbox de um render (Hobby aceita até 45 min). */
export const SANDBOX_TIMEOUT_MS = 15 * 60_000;

/**
 * Chrome do sandbox: a página do bundle roda em localhost e as mídias vêm do storage do Convex e do
 * /public do site (sem CORS) — sem isso o <Video> do @remotion/media e o fetch do Konva falham.
 */
export const CHROMIUM_OPTIONS = { disableWebSecurity: true } as const;

/** Licença do Remotion (render no servidor): "free-license" serve para empresa de até 3 pessoas. */
export const remotionLicense = () => process.env.REMOTION_LICENSE_KEY || "free-license";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** `Authorization: Bearer <RENDER_SECRET>`, comparado em tempo constante. Sem segredo configurado, ninguém passa. */
export function authorized(req: Request): boolean {
  const secret = process.env.RENDER_SECRET;
  const got = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!secret || !got) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(got), digest(secret));
}

/** Motivo de não dar para renderizar agora (vira 503 e o Convex cai no link /previa). */
export function missingConfig(): string | null {
  if (!process.env.RENDER_SECRET) return "RENDER_SECRET ausente";
  if (!process.env.BLOB_READ_WRITE_TOKEN) return "BLOB_READ_WRITE_TOKEN ausente (crie um Blob store)";
  return null;
}

/** Id do snapshot: env REMOTION_SNAPSHOT_ID, senão o gravado no Blob para este deploy, senão o mais recente. */
export async function snapshotId(): Promise<string | null> {
  if (process.env.REMOTION_SNAPSHOT_ID) return process.env.REMOTION_SNAPSHOT_ID;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const keys = [...(process.env.VERCEL_DEPLOYMENT_ID ? [`render-snapshot/${process.env.VERCEL_DEPLOYMENT_ID}.json`] : []), "render-snapshot/latest.json"];
  for (const key of keys) {
    try {
      const meta = await head(key, { token });
      const res = await fetch(meta.url, { cache: "no-store" });
      if (!res.ok) continue;
      const { snapshotId } = (await res.json()) as { snapshotId?: string };
      if (snapshotId) return snapshotId;
    } catch {
      // Chave ausente: tenta a próxima.
    }
  }
  return null;
}

/** Sobe um sandbox a partir do snapshot (Chrome + Remotion + bundle já instalados): segundos. */
export async function restoreSandbox(id: string): Promise<Sandbox> {
  return Sandbox.create({ source: { type: "snapshot", snapshotId: id }, timeout: SANDBOX_TIMEOUT_MS });
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
