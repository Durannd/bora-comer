// Render no Vercel Sandbox (o caminho de produção): restaura o snapshot criado por scripts/render-snapshot.mjs,
// roda o Remotion lá dentro e grava o resultado no Vercel Blob. Só roda no servidor (runtime Node).
import { getRenderProgress, renderMediaOnVercel, renderStillOnVercel, uploadToVercelBlob } from "@remotion/vercel";
import { head } from "@vercel/blob";
import { Sandbox } from "@vercel/sandbox";
import { decodeJobId, encodeJobId, jobStatusFromProgress } from "../../convex/lib/render";
import { errorText } from "./http";
import type { RenderProvider, RenderReply } from "./provider";
import { CHROMIUM_OPTIONS, JPEG_QUALITY, newStamp, reelEncoding, reelFileName, slideFileName, slideStills } from "./rules";
import type { ReelRequest, SlidesRequest } from "./schemas";

/** Máximo do plano grátis. O gasto conta por CPU usada: mais núcleos terminam antes pelo mesmo custo. */
const SANDBOX_VCPUS = 4;

/** Vida máxima do sandbox de um render (Hobby aceita até 45 min). */
const SANDBOX_TIMEOUT_MS = 15 * 60_000;

const NO_SNAPSHOT = "snapshot do render ausente (rode npm run render:snapshot)";

/** Licença do Remotion (render no servidor): "free-license" serve para empresa de até 3 pessoas. */
const remotionLicense = () => process.env.REMOTION_LICENSE_KEY || "free-license";

/** Motivo de não dar para renderizar agora (vira 503 e o Convex cai no link /previa). */
function missingConfig(): string | null {
  if (!process.env.RENDER_SECRET) return "RENDER_SECRET ausente";
  if (!process.env.BLOB_READ_WRITE_TOKEN) return "BLOB_READ_WRITE_TOKEN ausente (crie um Blob store)";
  return null;
}

/** Id do snapshot: env REMOTION_SNAPSHOT_ID, senão o gravado no Blob para este deploy, senão o mais recente. */
async function snapshotId(): Promise<string | null> {
  if (process.env.REMOTION_SNAPSHOT_ID) return process.env.REMOTION_SNAPSHOT_ID;
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  const keys = [...(process.env.VERCEL_DEPLOYMENT_ID ? [`render-snapshot/${process.env.VERCEL_DEPLOYMENT_ID}.json`] : []), "render-snapshot/latest.json"];
  for (const key of keys) {
    try {
      const meta = await head(key, { token });
      // O mesmo endereço é regravado a cada pacote novo, e a CDN do Blob guardaria o antigo: a data na URL fura o cache.
      const res = await fetch(`${meta.url}?v=${meta.uploadedAt.getTime()}`, { cache: "no-store" });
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
async function restoreSandbox(id: string): Promise<Sandbox> {
  return Sandbox.create({ source: { type: "snapshot", snapshotId: id }, timeout: SANDBOX_TIMEOUT_MS, resources: { vcpus: SANDBOX_VCPUS } });
}

/** Dispara o MP4 (detached): a rota volta logo e o próprio sandbox grava no Blob ao terminar. */
async function startReel(sandbox: Sandbox, blobToken: string, stamp: string, inputProps: ReelRequest["inputProps"]): Promise<RenderReply> {
  const encoding = reelEncoding(inputProps);
  try {
    const { sandboxId, cmdId } = await renderMediaOnVercel({
      sandbox,
      compositionId: "reel",
      inputProps,
      detached: true,
      vercelBlob: { blobToken, access: "public", blobPath: `renders/${reelFileName(stamp)}` },
      detachedSandboxTimeoutInMilliseconds: SANDBOX_TIMEOUT_MS,
      ...encoding,
      // O padrão do Remotion usa só metade dos núcleos.
      concurrency: SANDBOX_VCPUS,
      chromiumOptions: CHROMIUM_OPTIONS,
      licenseKey: remotionLicense(),
    });
    return { body: { id: encodeJobId({ sandboxId, cmdId }), status: "renderizando" } };
  } catch (error) {
    await sandbox.stop().catch(() => undefined);
    return { body: { error: `falha ao iniciar o render: ${errorText(error)}` }, status: 502 };
  }
}

/** Carrossel: um still JPEG por slide no mesmo sandbox, cada um no Blob. */
async function renderSlides(sandbox: Sandbox, blobToken: string, stamp: string, inputProps: SlidesRequest["inputProps"]): Promise<RenderReply> {
  try {
    const urls: string[] = [];
    for (const [i, props] of slideStills(inputProps).entries()) {
      const { sandboxFilePath, contentType } = await renderStillOnVercel({
        sandbox,
        compositionId: "slide",
        inputProps: props,
        imageFormat: "jpeg",
        jpegQuality: JPEG_QUALITY,
        outputFile: `/tmp/slide-${i}.jpg`,
        chromiumOptions: CHROMIUM_OPTIONS,
      });
      const { url } = await uploadToVercelBlob({
        sandbox,
        sandboxFilePath,
        contentType,
        blobToken,
        access: "public",
        blobPath: `renders/${slideFileName(stamp, i)}`,
      });
      urls.push(url);
    }
    return { body: { status: "pronto", urls } };
  } catch (error) {
    return { body: { error: `falha ao gerar os slides: ${errorText(error)}` }, status: 502 };
  } finally {
    await sandbox.stop().catch(() => undefined);
  }
}

export const vercelProvider: RenderProvider = {
  missingConfig,

  async health() {
    return missingConfig() ?? ((await snapshotId()) ? null : NO_SNAPSHOT);
  },

  async start(request) {
    const snap = await snapshotId();
    if (!snap) return { body: { error: NO_SNAPSHOT }, status: 503 };
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN!;
    const stamp = newStamp();
    let sandbox: Sandbox;
    try {
      sandbox = await restoreSandbox(snap);
    } catch (error) {
      return { body: { error: `não consegui subir o sandbox: ${errorText(error)}` }, status: 503 };
    }
    return request.kind === "reel"
      ? startReel(sandbox, blobToken, stamp, request.inputProps)
      : renderSlides(sandbox, blobToken, stamp, request.inputProps);
  },

  /** Terminou (pronto, erro ou expirado): para o sandbox. */
  async progress(id) {
    const job = decodeJobId(id);
    if (!job) return { body: { error: "id inválido" }, status: 400 };
    try {
      const status = jobStatusFromProgress(await getRenderProgress(job));
      if (status.status !== "renderizando") {
        await Sandbox.get({ sandboxId: job.sandboxId })
          .then((s) => s.stop())
          .catch(() => undefined);
      }
      return { body: status };
    } catch (error) {
      // Falha de rede/credencial ao consultar: o Convex tenta de novo no próximo ciclo.
      return { body: { error: errorText(error) }, status: 502 };
    }
  },
};
