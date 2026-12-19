// Prepara o render no servidor: empacota as composições (components/studio/reel/server), cria um Vercel
// Sandbox com Chrome + Remotion, copia o bundle, tira um SNAPSHOT (sem expiração) e grava o id no Blob
// (render-snapshot/latest.json e, no build da Vercel, render-snapshot/<VERCEL_DEPLOYMENT_ID>.json).
// A rota app/api/render restaura esse snapshot a cada render (segundos, sem reinstalar nada).
//
// Uso: `npm run render:snapshot` — precisa de BLOB_READ_WRITE_TOKEN e credenciais do Sandbox
// (VERCEL_OIDC_TOKEN via `vercel env pull`, ou automático no build da Vercel). Ver docs/render-servidor.md.
// Com `--if-changed` (o build de produção, script `vercel-build`) só refaz se o desenho do Reel ou dos slides mudou.
import { addBundleToSandbox, createSandbox } from "@remotion/vercel";
import { head, put } from "@vercel/blob";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { bundleCompositions, root } from "./render-bundle.mjs";

const ifChanged = process.argv.includes("--if-changed");
if (ifChanged && process.env.VERCEL_ENV !== "production") {
  console.log("[render-snapshot] Fora da produção: nada a fazer.");
  process.exit(0);
}

const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) {
  console.error("[render-snapshot] BLOB_READ_WRITE_TOKEN ausente (crie um Blob store e ligue ao projeto).");
  process.exit(1);
}

console.log("[render-snapshot] Empacotando as composições…");
const bundleDir = await bundleCompositions(path.join(root, ".remotion"));
const hash = await hashOf(bundleDir);
if (ifChanged && (await currentHash()) === hash) {
  console.log("[render-snapshot] O desenho não mudou: o pacote atual continua valendo.");
  process.exit(0);
}

const sandbox = await createSandbox({
  onProgress: ({ progress, message }) => console.log(`[render-snapshot] ${message} (${Math.round(progress * 100)}%)`),
});
try {
  // O addBundleToSandbox cria as subpastas mas não a raiz "remotion-bundle" (o mkdir do sandbox não é -p).
  await sandbox.mkDir("remotion-bundle").catch(() => undefined);
  await addBundleToSandbox({ sandbox, bundleDir: path.relative(process.cwd(), bundleDir) });
  console.log("[render-snapshot] Tirando o snapshot…");
  const { snapshotId } = await sandbox.snapshot({ expiration: 0 });
  const body = JSON.stringify({ snapshotId, createdAt: new Date().toISOString(), hash });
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

async function hashOf(dir) {
  const sum = createHash("sha256");
  const files = (await readdir(dir, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
  for (const file of files.sort()) if (!file.endsWith(".map")) sum.update(path.relative(dir, file)).update(await readFile(file));
  return sum.digest("hex");
}

async function currentHash() {
  try {
    const meta = await head("render-snapshot/latest.json", { token });
    return (await (await fetch(`${meta.url}?v=${meta.uploadedAt.getTime()}`, { cache: "no-store" })).json()).hash;
  } catch {
    return undefined;
  }
}
