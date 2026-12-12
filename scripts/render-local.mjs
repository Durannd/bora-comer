// Render na própria máquina, chamado por lib/render/local.ts no `npm run dev` (não rode à mão).
// Uso: node scripts/render-local.mjs <arquivo.job.json>. O andamento é gravado em job.statePath.
// No primeiro uso o Remotion baixa o Chrome Headless Shell para node_modules/.remotion.
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bundleCompositions } from "./render-bundle.mjs";

const job = JSON.parse(await readFile(process.argv[2], "utf8"));
const { chromiumOptions } = job;
/** Uma aba do Chrome por vez: mais lento, mas não esgota a memória de um notebook. */
const CONCURRENCY = 1;
const licenseKey = process.env.REMOTION_LICENSE_KEY || "free-license";

/** Troca o arquivo inteiro de uma vez: quem consulta nunca lê um JSON pela metade. */
async function setState(state) {
  await writeFile(`${job.statePath}.tmp`, JSON.stringify(state));
  await rename(`${job.statePath}.tmp`, job.statePath);
}

const outDir = await mkdtemp(path.join(tmpdir(), "ravi-render-"));
try {
  console.log("[render-local] Empacotando as composições…");
  const serveUrl = await bundleCompositions(outDir);

  if (job.kind === "reel") {
    const composition = await selectComposition({ serveUrl, id: "reel", inputProps: job.inputProps, chromiumOptions });
    let saving = Promise.resolve();
    let last = 0;
    await renderMedia({
      serveUrl,
      composition,
      inputProps: job.inputProps,
      outputLocation: job.output,
      ...job.encoding,
      concurrency: CONCURRENCY,
      chromiumOptions,
      licenseKey,
      onProgress: ({ progress }) => {
        if (progress - last < 0.02) return;
        last = progress;
        saving = saving.then(() => setState({ status: "renderizando", progress: Math.min(0.99, progress) }));
      },
    });
    await saving;
    await setState({ status: "pronto", progress: 1, url: job.url, size: (await stat(job.output)).size });
  } else {
    for (const { inputProps, output } of job.stills) {
      const composition = await selectComposition({ serveUrl, id: "slide", inputProps, chromiumOptions });
      await renderStill({ serveUrl, composition, inputProps, output, imageFormat: "jpeg", jpegQuality: job.jpegQuality, chromiumOptions, licenseKey });
    }
    await setState({ status: "pronto", progress: 1, url: "", size: 0 });
  }
  console.log("[render-local] Pronto.");
} catch (error) {
  console.error("[render-local]", error);
  await setState({ status: "erro", error: String(error?.message ?? error).slice(0, 300) });
  process.exitCode = 1;
} finally {
  await rm(outDir, { recursive: true, force: true });
}
