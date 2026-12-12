// Regras do render que não fazem I/O: qualidade do vídeo, nomes dos arquivos e imagens de cada pedido.
import { reelTimeline, REEL_FPS } from "../../components/studio/reel/timeline";
import { REEL_AUDIO_KBPS, reelVideoBitrate, slideStillProps, type ReelInputProps, type SlideInputProps } from "../../convex/lib/render";
import type { ReelRequest, SlidesRequest } from "./schemas";

/**
 * O Chrome do render abre a página do bundle em localhost e as mídias vêm do storage do Convex e do
 * /public do site (sem CORS): sem isso o <Video> do @remotion/media e o fetch do Konva falham.
 */
export const CHROMIUM_OPTIONS = { disableWebSecurity: true } as const;

export const JPEG_QUALITY = 92;

/** Parte do nome que muda a cada pedido (hora + aleatório). */
export const newStamp = () => `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

export const reelFileName = (stamp: string) => `reel-${stamp}.mp4`;
export const slideFileName = (stamp: string, index: number) => `slides-${stamp}-${index + 1}.jpg`;

/**
 * Codec e bitrate do MP4. A duração sai da mesma linha do tempo do preview (com o cartão final e as falas
 * do personagem), e o bitrate é o que cabe no WhatsApp.
 */
export function reelEncoding(inputProps: ReelRequest["inputProps"]) {
  const seconds = reelTimeline(inputProps as ReelInputProps).total / REEL_FPS;
  return {
    codec: "h264",
    audioCodec: "aac",
    videoBitrate: reelVideoBitrate(seconds),
    audioBitrate: `${REEL_AUDIO_KBPS}k`,
  } as const;
}

/** Um conjunto de props por slide, só com as mídias que ele usa. */
export const slideStills = (inputProps: SlidesRequest["inputProps"]): SlideInputProps[] =>
  slideStillProps(inputProps as Parameters<typeof slideStillProps>[0]);
