// Gera o MP4 do Reel NO NAVEGADOR (WebCodecs, sem servidor de vídeo) com a mesma composição do
// preview e sobe para o storage do Convex: a URL pública vira o video_url da publicação no Instagram.
import { canRenderMediaOnWeb, renderMediaOnWeb } from "@remotion/web-renderer";
import type { Id } from "@/convex/_generated/dataModel";
import { resolveFaceKit } from "@/convex/lib/characterCatalog";
import { ReelComposition, type ReelProps } from "./reel-composition";
import { REEL_FPS, REEL_HEIGHT, REEL_WIDTH, reelTimeline } from "./timeline";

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

/**
 * Baixa cada mídia como blob: o render lê os pixels (e o áudio), então a origem precisa ser legível
 * (CORS). Vale para os cortes, a miniatura do personagem e o áudio de cada fala.
 */
async function localize(props: ReelProps): Promise<{ props: ReelProps; urls: string[] }> {
  const urls: string[] = [];
  const seen = new Map<string, Promise<string>>();
  const local = (src: string) => {
    if (!seen.has(src))
      seen.set(
        src,
        fetch(src).then(async (res) => {
          if (!res.ok) throw new Error("Não consegui baixar uma das mídias do Reel.");
          const url = URL.createObjectURL(await res.blob());
          urls.push(url);
          return url;
        }),
      );
    return seen.get(src)!;
  };
  try {
    const takes = await Promise.all(props.takes.map(async (t) => ({ ...t, src: await local(t.src) })));
    const c = props.character;
    const character = c
      ? {
          ...c,
          ...(c.thumbnailUrl ? { thumbnailUrl: await local(c.thumbnailUrl) } : {}),
          ...(c.thumbnailAltUrl ? { thumbnailAltUrl: await local(c.thumbnailAltUrl) } : {}),
          ...(c.portraits
            ? {
                portraits: Object.fromEntries(
                  await Promise.all(Object.entries(c.portraits).map(async ([k, u]) => [k, u ? await local(u) : u])),
                ) as typeof c.portraits,
              }
            : {}),
          ...(c.faceKit ? { faceKit: await resolveFaceKit(c.faceKit, local) } : {}),
          lines: await Promise.all(c.lines.map(async (l) => (l.audioUrl ? { ...l, audioUrl: await local(l.audioUrl) } : l))),
        }
      : undefined;
    // (V1) Narração: o áudio também vira blob local (senão o MP4 do navegador sai mudo nesses trechos).
    const narration = props.narration ? await Promise.all(props.narration.map(async (b) => ({ ...b, audioUrl: await local(b.audioUrl) }))) : undefined;
    return { props: { ...props, takes, ...(character ? { character } : {}), ...(narration ? { narration } : {}) }, urls };
  } catch (error) {
    for (const u of urls) URL.revokeObjectURL(u);
    throw error;
  }
}

export async function renderReelMp4(
  props: ReelProps,
  codec: "h264" | "h265",
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const { props: local, urls } = await localize(props);
  try {
    const { total } = reelTimeline(local);
    const result = await renderMediaOnWeb({
      composition: {
        component: ReelComposition,
        id: "reel",
        width: REEL_WIDTH,
        height: REEL_HEIGHT,
        fps: REEL_FPS,
        durationInFrames: total,
        defaultProps: local,
      },
      inputProps: local,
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
