// Prepara o render no servidor: empacota as composições (components/studio/reel/server), cria um Vercel
// Sandbox com Chrome + Remotion, copia o bundle, tira um SNAPSHOT (sem expiração) e grava o id no Blob
// (render-snapshot/latest.json e, no build da Vercel, render-snapshot/<VERCEL_DEPLOYMENT_ID>.json).
// A rota app/api/render restaura esse snapshot a cada render (segundos, sem reinstalar nada).
//
// Uso: `npm run render:snapshot` — precisa de BLOB_READ_WRITE_TOKEN e credenciais do Sandbox
// (VERCEL_OIDC_TOKEN via `vercel env pull`, ou automático no build da Vercel). Rode de novo sempre que
// a composição do Reel/slide mudar. Ver docs/render-servidor.md.
import { bundle } from "@remotion/bundler";
import { addBundleToSandbox, createSandbox } from "@remotion/vercel";
import { put } from "@vercel/blob";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) {
  console.error("[render-snapshot] BLOB_READ_WRITE_TOKEN ausente (crie um Blob store e ligue ao projeto).");
  process.exit(1);
}

console.log("[render-snapshot] Empacotando as composições…");
const bundleDir = await bundle({
  entryPoint: path.join(root, "components/studio/reel/server/index.ts"),
  outDir: path.join(root, ".remotion"),
  // O app usa o alias "@/" (tsconfig); o webpack do Remotion não lê o tsconfig.
  webpackOverride: (config) => ({
    ...config,
    resolve: { ...config.resolve, alias: { ...(config.resolve?.alias ?? {}), "@": root } },
  }),
});

const sandbox = await createSandbox({
  onProgress: ({ progress, message }) => console.log(`[render-snapshot] ${message} (${Math.round(progress * 100)}%)`),
});
try {
  // O addBundleToSandbox cria as subpastas mas não a raiz "remotion-bundle" (o mkdir do sandbox não é -p).
  await sandbox.mkDir("remotion-bundle").catch(() => undefined);
  await addBundleToSandbox({ sandbox, bundleDir: path.relative(process.cwd(), bundleDir) });
  console.log("[render-snapshot] Tirando o snapshot…");
  const { snapshotId } = await sandbox.snapshot({ expiration: 0 });
  const body = JSON.stringify({ snapshotId, createdAt: new Date().toISOString() });
  const keys = ["render-snapshot/latest.json"];
  if (process.env.VERCEL_DEPLOYMENT_ID) keys.push(`render-snapshot/${process.env.VERCEL_DEPLOYMENT_ID}.json`);
  for (const key of keys)
    await put(key, body, { access: "public", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, token });
  console.log(`[render-snapshot] Pronto: ${snapshotId} (gravado em ${keys.join(", ")})`);
} catch (error) {
  // snapshot() já para o sandbox; aqui só garante que um erro antes disso não deixa ele rodando.
  await sandbox.stop().catch(() => undefined);
  throw error;
}
