// Render na própria máquina, SÓ em desenvolvimento, para quem não tem Vercel Blob nem snapshot.
// Roda scripts/render-local.mjs em outro processo (Remotion + Chrome), que grava em .render-local/;
// os arquivos saem por GET /api/render/local/<arquivo>. Escolha do provedor em lib/render/choose.ts.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { JobStatus } from "../../convex/lib/render";
import { errorText } from "./http";
import { localDir, localJobId, localJobStamp } from "./local-files";
import type { RenderProvider } from "./provider";
import { CHROMIUM_OPTIONS, JPEG_QUALITY, newStamp, reelEncoding, reelFileName, slideFileName, slideStills } from "./rules";

/** Teto de um render local; o Convex desiste antes (10 min no Reel). */
const TIMEOUT_MS = 15 * 60_000;

const inProject = (...parts: string[]) => path.join(/*turbopackIgnore: true*/ process.cwd(), ...parts);
const statePath = (stamp: string) => path.join(/*turbopackIgnore: true*/ localDir(), `${stamp}.json`);

async function readState(stamp: string): Promise<JobStatus | null> {
  try {
    return JSON.parse(await readFile(/*turbopackIgnore: true*/ statePath(stamp), "utf8")) as JobStatus;
  } catch {
    return null;
  }
}

/** Um render por vez nesta máquina: cada um abre um Chrome e um empacotador, que pesam na memória. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue(stamp: string, job: Record<string, unknown>): Promise<JobStatus> {
  const next = queue.then(() => run(stamp, job));
  queue = next.catch(() => undefined);
  return next;
}

/** Roda o script até o fim e devolve o estado que ele gravou. Processo que morre no meio vira "erro". */
async function run(stamp: string, job: Record<string, unknown>): Promise<JobStatus> {
  const jobPath = path.join(/*turbopackIgnore: true*/ localDir(), `${stamp}.job.json`);
  await writeFile(jobPath, JSON.stringify({ ...job, statePath: statePath(stamp), chromiumOptions: CHROMIUM_OPTIONS }));
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn(process.execPath, [inProject("scripts", "render-local.mjs"), jobPath], { stdio: ["ignore", "inherit", "inherit"], timeout: TIMEOUT_MS });
    child.on("error", () => resolve(null));
    child.on("exit", resolve);
  });
  await rm(jobPath, { force: true });
  const state = await readState(stamp);
  if (state && state.status !== "renderizando") return state;
  const failed: JobStatus = { status: "erro", error: `o render local parou antes do fim (código ${code ?? "nenhum"}); veja o terminal do npm run dev` };
  await writeFile(statePath(stamp), JSON.stringify(failed));
  return failed;
}

export const localProvider: RenderProvider = {
  missingConfig: () =>
    existsSync(inProject("node_modules", "@remotion", "bundler")) ? null : "render local precisa das dependências de desenvolvimento (rode npm ci)",

  async health() {
    return this.missingConfig();
  },

  async start(request, origin) {
    const stamp = newStamp();
    const dir = localDir();
    const url = (name: string) => `${origin}/api/render/local/${name}`;
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(statePath(stamp), JSON.stringify({ status: "renderizando", progress: 0 } satisfies JobStatus));
    } catch (error) {
      return { body: { error: `não consegui preparar o render local: ${errorText(error)}` }, status: 503 };
    }
    if (request.kind === "reel") {
      const name = reelFileName(stamp);
      const job = { kind: "reel", inputProps: request.inputProps, encoding: reelEncoding(request.inputProps), output: path.join(/*turbopackIgnore: true*/ dir, name), url: url(name) };
      // Igual ao caminho da Vercel: dispara e volta; o andamento sai em GET /api/render/<id>.
      void enqueue(stamp, job).catch((error) => console.error("[render-local]", errorText(error)));
      return { body: { id: localJobId(stamp), status: "renderizando" } };
    }
    const stills = slideStills(request.inputProps).map((inputProps, i) => ({ inputProps, name: slideFileName(stamp, i) }));
    const state = await enqueue(stamp, {
      kind: "slides",
      jpegQuality: JPEG_QUALITY,
      stills: stills.map(({ inputProps, name }) => ({ inputProps, output: path.join(/*turbopackIgnore: true*/ dir, name) })),
    });
    if (state.status === "erro") return { body: { error: `falha ao gerar os slides: ${state.error}` }, status: 502 };
    return { body: { status: "pronto", urls: stills.map(({ name }) => url(name)) } };
  },

  async progress(id) {
    const stamp = localJobStamp(id);
    const state = stamp ? await readState(stamp) : null;
    return state ? { body: state } : { body: { error: "id inválido" }, status: 400 };
  },
};
