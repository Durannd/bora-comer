"use client";

import { Player } from "@remotion/player";
import { ReelComposition, type ReelProps } from "./reel-composition";
import { buildTimeline, REEL_FPS, REEL_HEIGHT, REEL_WIDTH } from "./timeline";

/** Preview do Reel com a mesma composição que gera o MP4 (o que você vê é o que publica). */
export default function ReelPreview(props: ReelProps & { compact?: boolean; autoPlay?: boolean }) {
  const { total } = buildTimeline(props.takes);
  if (!props.takes.length)
    return (
      <div className="mx-auto grid aspect-[9/16] w-full max-w-[300px] place-items-center rounded-2xl bg-black text-xs text-white/70">
        Sem mídia
      </div>
    );
  return (
    <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl bg-black shadow-lg">
      <Player
        component={ReelComposition}
        inputProps={{ takes: props.takes, hook: props.compact ? "" : props.hook, cta: props.cta, handle: props.handle }}
        durationInFrames={total}
        compositionWidth={REEL_WIDTH}
        compositionHeight={REEL_HEIGHT}
        fps={REEL_FPS}
        controls={!props.compact}
        loop
        autoPlay={props.autoPlay ?? false}
        clickToPlay
        initiallyMuted
        acknowledgeRemotionLicense
        style={{ width: "100%", aspectRatio: "9 / 16" }}
      />
    </div>
  );
}
