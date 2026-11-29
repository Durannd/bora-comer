// Composições do render no servidor: "reel" é a MESMA ReelComposition do preview/Estúdio; "slide" desenha
// um slide do carrossel com o MESMO SlideStage (Konva) do editor. Ids usados pela rota app/api/render.
import { Composition, Still } from "remotion";
import { ASPECTS, type Aspect } from "../../../../convex/lib/slides";
import type { SlideInputProps } from "../../../../convex/lib/render";
import { ReelComposition, type ReelProps } from "../reel-composition";
import { buildTimeline, REEL_FPS, REEL_HEIGHT, REEL_WIDTH } from "../timeline";
import { SlideStill } from "./slide-still";

export const REEL_COMPOSITION_ID = "reel";
export const SLIDE_COMPOSITION_ID = "slide";

const emptyReel: ReelProps = { takes: [], hook: "", cta: "" };
const emptySlide: SlideInputProps = { slide: { layers: [] }, aspect: "4:5", media: {} };

export function RenderRoot() {
  return (
    <>
      <Composition
        id={REEL_COMPOSITION_ID}
        component={ReelComposition}
        width={REEL_WIDTH}
        height={REEL_HEIGHT}
        fps={REEL_FPS}
        durationInFrames={1}
        defaultProps={emptyReel}
        calculateMetadata={({ props }) => ({ durationInFrames: buildTimeline(props.takes).total })}
      />
      <Still
        id={SLIDE_COMPOSITION_ID}
        component={SlideStill}
        width={ASPECTS["4:5"].w}
        height={ASPECTS["4:5"].h}
        defaultProps={emptySlide}
        calculateMetadata={({ props }) => {
          const a = ASPECTS[props.aspect as Aspect] ?? ASPECTS["4:5"];
          return { width: a.w, height: a.h };
        }}
      />
    </>
  );
}
