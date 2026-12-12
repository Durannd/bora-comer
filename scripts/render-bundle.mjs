// Empacota as composições do Reel e dos slides (components/studio/reel/server) com o @remotion/bundler.
// Usado por render-snapshot.mjs (Vercel Sandbox) e render-local.mjs (desenvolvimento).
import { bundle } from "@remotion/bundler";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const bundleCompositions = (outDir) =>
  bundle({
    entryPoint: path.join(root, "components/studio/reel/server/index.ts"),
    outDir,
    // O app usa o alias "@/" (tsconfig); o webpack do Remotion não lê o tsconfig.
    webpackOverride: (config) => ({
      ...config,
      resolve: { ...config.resolve, alias: { ...(config.resolve?.alias ?? {}), "@": root } },
    }),
  });
