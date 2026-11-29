"use client";

import { Player } from "@remotion/player";
import { ReelComposition, type ReelProps } from "./reel-composition";
import { REEL_FPS, REEL_HEIGHT, REEL_WIDTH, reelTimeline } from "./timeline";

/** Preview do Reel com a mesma composição que gera o MP4 (o que você vê é o que publica). */
export default function ReelPreview(props: ReelProps & { compact?: boolean; autoPlay?: boolean }) {
  const { compact, autoPlay, ...reel } = props;
  const inputProps: ReelProps = compact ? { ...reel, hook: "" } : reel;
  const { total } = reelTimeline(inputProps);
  if (!reel.takes.length)
    return (
      <div className="mx-auto grid aspect-[9/16] w-full max-w-[300px] place-items-center rounded-2xl bg-black text-xs text-white/70">
        Sem mídia
      </div>
    );
  return (
    <div className="mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl bg-black shadow-lg">
      <Player
        component={ReelComposition}
        inputProps={inputProps}
        durationInFrames={total}
        compositionWidth={REEL_WIDTH}
        compositionHeight={REEL_HEIGHT}
        fps={REEL_FPS}
        controls={!compact}
        loop
        autoPlay={autoPlay ?? false}
        clickToPlay
        initiallyMuted
        acknowledgeRemotionLicense
        style={{ width: "100%", aspectRatio: "9 / 16" }}
      />
    </div>
  );
}
