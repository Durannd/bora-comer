// Render no servidor: montagem das props (igual ao Estúdio), id do job, progresso e máquina de estados.
import { describe, expect, it } from "vitest";
import {
  afterFailure,
  decodeJobId,
  encodeJobId,
  jobStatusFromProgress,
  pollStep,
  reelInputProps,
  renderEndpoint,
  reelVideoBitrate,
  renderInFlight,
  RENDER_TIMEOUT_MS,
  slideStillProps,
  startAttempt,
} from "../convex/lib/render";

describe("props do Reel", () => {
  it("mesma montagem do navegador: corte sem URL sai, src é a URL, @ do perfil só se houver", () => {
    const post = {
      hook: "Gancho",
      cta: { text: "Peça já" },
      takes: [
        { url: "https://cdn/a.jpg", kind: "image" as const, start: 0, end: 2, overlay: "um", mediaId: "m1" },
        { url: null, kind: "video" as const, start: 1, end: 3, overlay: "sem url" },
        { url: "https://cdn/b.mp4", kind: "video" as const, start: 1, end: 4, overlay: "" },
      ],
    };
    expect(reelInputProps(post, "@bora")).toEqual({
      hook: "Gancho",
      cta: "Peça já",
      handle: "@bora",
      takes: [
        { src: "https://cdn/a.jpg", kind: "image", start: 0, end: 2, overlay: "um" },
        { src: "https://cdn/b.mp4", kind: "video", start: 1, end: 4, overlay: "" },
      ],
    });
    expect(reelInputProps(post, null)).not.toHaveProperty("handle");
  });
});

describe("props dos slides", () => {
  it("cada still leva só as mídias do próprio slide (fundo + foto sobreposta)", () => {
    const media = { a: { url: "https://cdn/a.jpg", kind: "image" as const }, b: { url: "https://cdn/b.jpg", kind: "image" as const }, c: { url: null, kind: "image" as const } };
    const slides = [
      { mediaId: "a", layers: [] },
      { mediaId: "c", layers: [{ id: "i", kind: "imagem" as const, mediaId: "b", x: 0.5, y: 0.5, w: 0.3, h: 0.3 }] },
    ];
    const stills = slideStillProps({ aspect: "4:5", slides, media });
    expect(stills.map((s) => Object.keys(s.media).sort())).toEqual([["a"], ["b", "c"]]);
    expect(stills[1].aspect).toBe("4:5");
  });
});

describe("id do job", () => {
  it("ida e volta; lixo e ids com caracteres estranhos são recusados", () => {
    const id = encodeJobId({ sandboxId: "sbx_ABC-123", cmdId: "cmd_9" });
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeJobId(id)).toEqual({ sandboxId: "sbx_ABC-123", cmdId: "cmd_9" });
    expect(decodeJobId("nao-e-base64-de-json")).toBeNull();
    expect(decodeJobId(encodeJobId({ sandboxId: "../etc", cmdId: "x" }))).toBeNull();
    expect(decodeJobId("a/b")).toBeNull();
  });
});

describe("progresso do @remotion/vercel", () => {
  it("done/error/expired viram pronto/erro; etapas viram renderizando com teto 0,99", () => {
    expect(jobStatusFromProgress({ stage: "done", url: "https://blob/x.mp4", size: 10, overallProgress: 1 })).toEqual({
      status: "pronto",
      progress: 1,
      url: "https://blob/x.mp4",
      size: 10,
    });
    expect(jobStatusFromProgress({ stage: "done" }).status).toBe("erro");
    expect(jobStatusFromProgress({ stage: "error", message: "Chrome caiu" })).toEqual({ status: "erro", error: "Chrome caiu" });
    expect(jobStatusFromProgress({ stage: "expired" }).status).toBe("erro");
    expect(jobStatusFromProgress({ stage: "uploading", overallProgress: 1 })).toEqual({ status: "renderizando", progress: 0.99 });
  });
});

describe("máquina de estados", () => {
  const t0 = 1_000_000;

  it("uma retentativa e depois erro", () => {
    const first = startAttempt("reel", t0);
    expect(first).toEqual({ kind: "reel", status: "fila", attempts: 1, startedAt: t0 });
    const a = afterFailure({ ...first, status: "renderizando", jobId: "j" }, "falhou", t0 + 5);
    expect(a.retry).toBe(true);
    expect(a.next).toMatchObject({ status: "fila", error: "falhou", jobId: undefined });
    const second = { ...startAttempt("reel", t0 + 10, first, true), status: "renderizando" as const };
    expect(second.attempts).toBe(2);
    const b = afterFailure(second, "de novo", t0 + 20);
    expect(b.retry).toBe(false);
    expect(b.next).toMatchObject({ status: "erro", error: "de novo", finishedAt: t0 + 20 });
  });

  it("render andando não é disparado de novo; travado há muito tempo libera", () => {
    const s = startAttempt("slides", t0);
    expect(renderInFlight(s, t0 + 60_000)).toBe(true);
    expect(renderInFlight({ ...s, status: "pronto" }, t0 + 1)).toBe(false);
    expect(renderInFlight(s, t0 + RENDER_TIMEOUT_MS + 3 * 60_000)).toBe(false);
    expect(renderInFlight(undefined, t0)).toBe(false);
  });

  it("polling: espera até o teto de 10 min", () => {
    expect(pollStep({ status: "renderizando", progress: 0.3 }, t0, t0 + 60_000)).toBe("esperar");
    expect(pollStep({ status: "renderizando", progress: 0.3 }, t0, t0 + RENDER_TIMEOUT_MS + 1)).toBe("estourou");
    expect(pollStep({ status: "erro", error: "x" }, t0, t0)).toBe("falhou");
    expect(pollStep({ status: "pronto", progress: 1, url: "u", size: 1 }, t0, t0)).toBe("pronto");
  });
});

describe("endereço da rota", () => {
  it("precisa de segredo e URL http(s); APP_URL vira /api/render", () => {
    expect(renderEndpoint({ APP_URL: "https://app.x/", RENDER_SECRET: "s" })).toEqual({ url: "https://app.x/api/render", secret: "s" });
    expect(renderEndpoint({ RENDER_API_URL: "https://r.x/api/render/", APP_URL: "https://app.x", RENDER_SECRET: "s" })?.url).toBe("https://r.x/api/render");
    expect(renderEndpoint({ APP_URL: "https://app.x" })).toBeNull();
    expect(renderEndpoint({ RENDER_SECRET: "s" })).toBeNull();
  });
});

describe("bitrate do Reel", () => {
  it("Reel longo cabe em ~13 MB; curto fica no teto de 6 Mbps; nunca abaixo do piso", () => {
    const sizeMb = (s: number) => ((parseInt(reelVideoBitrate(s)) + 128) * 1000 * s) / 8 / 1024 / 1024;
    expect(sizeMb(60)).toBeLessThanOrEqual(13.1);
    expect(sizeMb(30)).toBeLessThanOrEqual(13.1);
    expect(reelVideoBitrate(6)).toBe("6000k");
    expect(reelVideoBitrate(600)).toBe("1200k");
  });
});
