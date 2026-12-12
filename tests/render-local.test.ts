// Render local (só desenvolvimento): nomes de arquivo, proteção de caminho e escolha do provedor.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseProvider, providerOfJob } from "../lib/render/choose";
import { localProvider } from "../lib/render/local";
import { localFile, localJobId, localJobStamp } from "../lib/render/local-files";
import { newStamp, reelFileName, slideFileName } from "../lib/render/rules";
import { vercelProvider } from "../lib/render/vercel";

const stamp = newStamp();

beforeEach(() => {
  for (const name of ["BLOB_READ_WRITE_TOKEN", "REMOTION_SNAPSHOT_ID", "VERCEL_DEPLOYMENT_ID"]) vi.stubEnv(name, "");
  vi.stubEnv("RENDER_SECRET", "segredo");
});
afterEach(() => void vi.unstubAllEnvs());

describe("arquivos do render local", () => {
  it("aceita só os nomes que o próprio render gera", () => {
    expect(localFile(reelFileName(stamp), "/base")).toEqual({ path: `/base/reel-${stamp}.mp4`, contentType: "video/mp4" });
    expect(localFile(slideFileName(stamp, 9), "/base")).toEqual({ path: `/base/slides-${stamp}-10.jpg`, contentType: "image/jpeg" });
  });

  it("recusa saída da pasta, caminho absoluto, estado interno e nome parecido", () => {
    const good = reelFileName(stamp);
    for (const name of ["../.env.local", "..%2f.env.local", `../${good}`, `/etc/${good}`, `a/${good}`, `..\\${good}`, `${good}\0`, `${good}\n`, `${good}/..`, `${stamp}.json`, `${stamp}.job.json`, ".env", ""])
      expect(localFile(name), JSON.stringify(name)).toBeNull();
  });

  it("id do job vai e volta; id forjado não vira caminho", async () => {
    expect(localJobStamp(localJobId(stamp))).toBe(stamp);
    for (const id of ["local-../../x", "local-", stamp, `x${localJobId(stamp)}`]) {
      expect(localJobStamp(id)).toBeNull();
      expect(await localProvider.progress(id)).toMatchObject({ status: 400 });
    }
  });
});

describe("escolha do provedor", () => {
  it("em produção é sempre a Vercel, mesmo sem configuração ou com id local", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await chooseProvider()).toBe(vercelProvider);
    expect(await providerOfJob(localJobId(stamp))).toBe(vercelProvider);
    expect(await vercelProvider.progress(localJobId(stamp))).toEqual({ body: { error: "id inválido" }, status: 400 });
  });

  it("em desenvolvimento: local sem Blob e snapshot, Vercel com os dois", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await chooseProvider()).toBe(localProvider);
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "blob-teste");
    vi.stubEnv("REMOTION_SNAPSHOT_ID", "snap_1");
    expect(await chooseProvider()).toBe(vercelProvider);
    expect(await providerOfJob(localJobId(stamp))).toBe(localProvider);
    expect(await providerOfJob("WyJhIiwiYiJd")).toBe(vercelProvider);
  });
});
