// Linha do tempo do Reel: a lógica pura mora em convex/lib/reel (testável no vitest). Preview, MP4 no
// navegador e render no servidor pedem a duração SEMPRE por `reelTimeline`, para nunca divergirem.
import { buildReelTimeline, REEL_FPS, type ReelTimeline } from "../../../convex/lib/reel";
import { drawableCharacter, type ReelInputProps } from "../../../convex/lib/render";

export {
  buildTimeline,
  CTA_SECONDS,
  REEL_FPS,
  REEL_HEIGHT,
  REEL_MAX_SECONDS,
  REEL_WIDTH,
  takeSeconds,
  type TimelineItem,
} from "../../../convex/lib/reel";

export type ReelTake = ReelInputProps["takes"][number];

export function reelTimeline(props: Pick<ReelInputProps, "takes" | "cta" | "character">, fps = REEL_FPS): ReelTimeline {
  return buildReelTimeline({ takes: props.takes, cta: props.cta, lines: drawableCharacter(props.character)?.lines }, fps);
}
