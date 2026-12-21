// Autorização, regras e o caminho de produção do render (Vercel Sandbox e Blob simulados).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const remotion = vi.hoisted(() => ({ renderMediaOnVercel: vi.fn(), renderStillOnVercel: vi.fn(), uploadToVercelBlob: vi.fn(), getRenderProgress: vi.fn() }));
const sandbox = vi.hoisted(() => ({ stop: vi.fn(async () => undefined) }));
const sandboxApi = vi.hoisted(() => ({ create: vi.fn(), get: vi.fn() }));
const blob = vi.hoisted(() => ({ head: vi.fn() }));
vi.mock("@remotion/vercel", () => remotion);
vi.mock("@vercel/sandbox", () => ({ Sandbox: sandboxApi }));
vi.mock("@vercel/blob", () => blob);

import { decodeJobId, encodeJobId } from "../convex/lib/render";
import { authorized } from "../lib/render/http";
import { reelEncoding, slideStills } from "../lib/render/rules";
import type { RenderRequest } from "../lib/render/schemas";
import { vercelProvider } from "../lib/render/vercel";

const reel: RenderRequest = {
  kind: "reel",
  inputProps: { takes: [{ src: "https://x.test/a.jpg", kind: "image", start: 0, end: 2, overlay: "Oi" }], hook: "Gancho", cta: "Peça" },
};
const slides: RenderRequest = {
  kind: "slides",
  inputProps: {
    aspect: "4:5",
    slides: [{ layers: [], mediaId: "m1" }, { layers: [], mediaId: "m2" }],
    media: { m1: { url: "https://x.test/1.jpg", kind: "image" }, m2: { url: "https://x.test/2.jpg", kind: "image" } },
  },
};

beforeEach(() => {
  vi.stubEnv("RENDER_SECRET", "segredo");
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "blob-teste");
  vi.stubEnv("REMOTION_SNAPSHOT_ID", "snap_1");
  vi.stubEnv("REMOTION_LICENSE_KEY", "");
  sandboxApi.create.mockResolvedValue(sandbox);
  sandboxApi.get.mockResolvedValue(sandbox);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("autorização", () => {
  const req = (authorization?: string) => new Request("http://x.test", { headers: authorization ? { authorization } : {} });
  it("só passa com o segredo certo; sem segredo no servidor, ninguém passa", () => {
    expect(authorized(req("Bearer segredo"))).toBe(true);
    expect(authorized(req("Bearer outro"))).toBe(false);
    expect(authorized(req())).toBe(false);
    vi.stubEnv("RENDER_SECRET", "");
    expect(authorized(req("Bearer "))).toBe(false);
  });
});

describe("regras", () => {
  it("bitrate sai da duração real e nunca passa do teto", () => {
    expect(reelEncoding(reel.inputProps as never)).toEqual({ codec: "h264", audioCodec: "aac", videoBitrate: "6000k", audioBitrate: "128k" });
  });
  it("cada slide leva só a própria mídia", () => {
    expect(slideStills(slides.inputProps as never).map((s) => Object.keys(s.media))).toEqual([["m1"], ["m2"]]);
  });
});

describe("provedor da Vercel", () => {
  it("diz o que falta, na ordem, e fica pronto com tudo", async () => {
    expect(await vercelProvider.health()).toBeNull();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    expect(await vercelProvider.health()).toContain("BLOB_READ_WRITE_TOKEN");
    vi.stubEnv("RENDER_SECRET", "");
    expect(vercelProvider.missingConfig()).toContain("RENDER_SECRET");
  });

  it("sem snapshot responde 503 sem subir sandbox", async () => {
    vi.stubEnv("REMOTION_SNAPSHOT_ID", "");
    blob.head.mockRejectedValue(new Error("não existe"));
    expect(await vercelProvider.start(reel, "http://x.test")).toMatchObject({ status: 503, body: { error: expect.stringContaining("snapshot") } });
    expect(sandboxApi.create).not.toHaveBeenCalled();
  });

  it("Reel: dispara detached com os mesmos parâmetros e devolve o id do job", async () => {
    remotion.renderMediaOnVercel.mockResolvedValue({ sandboxId: "sbx_1", cmdId: "cmd_1" });
    const { body, status } = await vercelProvider.start(reel, "http://x.test");
    expect(status).toBeUndefined();
    expect(body).toEqual({ id: encodeJobId({ sandboxId: "sbx_1", cmdId: "cmd_1" }), status: "renderizando" });
    expect(decodeJobId((body as { id: string }).id)).toEqual({ sandboxId: "sbx_1", cmdId: "cmd_1" });
    expect(sandboxApi.create).toHaveBeenCalledWith({ source: { type: "snapshot", snapshotId: "snap_1" }, timeout: 900_000, resources: { vcpus: 4 } });
    expect(remotion.renderMediaOnVercel).toHaveBeenCalledWith({
      sandbox,
      compositionId: "reel",
      inputProps: reel.inputProps,
      detached: true,
      vercelBlob: { blobToken: "blob-teste", access: "public", blobPath: expect.stringMatching(/^renders\/reel-\d+-[0-9a-f]{8}\.mp4$/) },
      detachedSandboxTimeoutInMilliseconds: 900_000,
      codec: "h264",
      audioCodec: "aac",
      videoBitrate: "6000k",
      audioBitrate: "128k",
      concurrency: 4,
      chromiumOptions: { disableWebSecurity: true },
      licenseKey: "free-license",
    });
    expect(sandbox.stop).not.toHaveBeenCalled();
  });

  it("Reel que não dispara: 502 e sandbox parado", async () => {
    remotion.renderMediaOnVercel.mockRejectedValue(new Error("quebrou"));
    expect(await vercelProvider.start(reel, "http://x.test")).toEqual({ body: { error: "falha ao iniciar o render: quebrou" }, status: 502 });
    expect(sandbox.stop).toHaveBeenCalledOnce();
  });

  it("slides: um JPEG por slide, na ordem, e sandbox parado no fim", async () => {
    remotion.renderStillOnVercel.mockImplementation(async ({ outputFile }) => ({ sandboxFilePath: outputFile, contentType: "image/jpeg" }));
    remotion.uploadToVercelBlob.mockImplementation(async ({ blobPath }) => ({ url: `https://blob.test/${blobPath}` }));
    const { body } = await vercelProvider.start(slides, "http://x.test");
    expect((body as { urls: string[] }).urls).toEqual([expect.stringMatching(/renders\/slides-.+-1\.jpg$/), expect.stringMatching(/renders\/slides-.+-2\.jpg$/)]);
    expect(remotion.renderStillOnVercel).toHaveBeenCalledWith(expect.objectContaining({ compositionId: "slide", imageFormat: "jpeg", jpegQuality: 92, outputFile: "/tmp/slide-0.jpg" }));
    expect(sandbox.stop).toHaveBeenCalledOnce();
  });

  it("andamento: id inválido é 400, rendendo mantém o sandbox, pronto para o sandbox, falha de rede é 502", async () => {
    const id = encodeJobId({ sandboxId: "sbx_1", cmdId: "cmd_1" });
    expect(await vercelProvider.progress("../x")).toEqual({ body: { error: "id inválido" }, status: 400 });
    remotion.getRenderProgress.mockResolvedValueOnce({ stage: "render-progress", overallProgress: 0.4 });
    expect(await vercelProvider.progress(id)).toEqual({ body: { status: "renderizando", progress: 0.4 } });
    expect(sandbox.stop).not.toHaveBeenCalled();
    remotion.getRenderProgress.mockResolvedValueOnce({ stage: "done", url: "https://blob.test/a.mp4", size: 9 });
    expect(await vercelProvider.progress(id)).toEqual({ body: { status: "pronto", progress: 1, url: "https://blob.test/a.mp4", size: 9 } });
    expect(sandbox.stop).toHaveBeenCalledOnce();
    remotion.getRenderProgress.mockRejectedValueOnce(new Error("rede"));
    expect(await vercelProvider.progress(id)).toEqual({ body: { error: "rede" }, status: 502 });
  });
});
