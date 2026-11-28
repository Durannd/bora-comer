// Gera o MP4 do Reel NO NAVEGADOR (WebCodecs, sem servidor de vídeo) com a mesma composição do
// preview e sobe para o storage do Convex: a URL pública vira o video_url da publicação no Instagram.
import { canRenderMediaOnWeb, renderMediaOnWeb } from "@remotion/web-renderer";
import type { Id } from "@/convex/_generated/dataModel";
import { ReelComposition, type ReelProps } from "./reel-composition";
import { buildTimeline, REEL_FPS, REEL_HEIGHT, REEL_WIDTH } from "./timeline";

export type RenderSupport = { ok: true; codec: "h264" | "h265" } | { ok: false; reason: string };

export async function reelRenderSupport(): Promise<RenderSupport> {
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined")
    return { ok: false, reason: "Este navegador não gera vídeo (falta WebCodecs). Use o Chrome atualizado." };
  for (const codec of ["h264", "h265"] as const) {
    const res = await canRenderMediaOnWeb({ width: REEL_WIDTH, height: REEL_HEIGHT, container: "mp4", videoCodec: codec, audioCodec: "aac" }).catch(
      () => null,
    );
    if (res?.canRender) return { ok: true, codec };
  }
  return { ok: false, reason: "Este aparelho não codifica MP4 (H.264/H.265) no navegador. Tente no Chrome do computador." };
}

/** Baixa cada mídia como blob: o render lê os pixels, então a origem precisa ser legível (CORS). */
async function localize(takes: ReelProps["takes"]): Promise<{ takes: ReelProps["takes"]; urls: string[] }> {
  const urls: string[] = [];
  const out = await Promise.all(
    takes.map(async (t) => {
      const res = await fetch(t.src);
      if (!res.ok) throw new Error("Não consegui baixar uma das mídias do Reel.");
      const url = URL.createObjectURL(await res.blob());
      urls.push(url);
      return { ...t, src: url };
    }),
  );
  return { takes: out, urls };
}

export async function renderReelMp4(
  props: ReelProps,
  codec: "h264" | "h265",
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const { takes, urls } = await localize(props.takes);
  try {
    const { total } = buildTimeline(takes);
    const result = await renderMediaOnWeb({
      composition: {
        component: ReelComposition,
        id: "reel",
        width: REEL_WIDTH,
        height: REEL_HEIGHT,
        fps: REEL_FPS,
        durationInFrames: total,
        defaultProps: { ...props, takes },
      },
      inputProps: { ...props, takes },
      container: "mp4",
      videoCodec: codec,
      audioCodec: "aac",
      videoBitrate: "high",
      licenseKey: "free-license",
      onProgress: (p) => onProgress(p.progress),
      signal: signal ?? null,
    });
    return await result.getBlob();
  } finally {
    for (const u of urls) URL.revokeObjectURL(u);
  }
}

export async function uploadReel(blob: Blob, generateUploadUrl: () => Promise<string>): Promise<Id<"_storage">> {
  const url = await generateUploadUrl();
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "video/mp4" }, body: blob });
  if (!res.ok) throw new Error(`Falha ao enviar o vídeo (HTTP ${res.status}).`);
  return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
}
