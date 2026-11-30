// Um slide do carrossel como Still do Remotion, desenhado pelo MESMO SlideStage do editor (Konva).
// Segura o screenshot (delayRender) até mídias e fontes carregarem e o Konva pintar o quadro.
import type Konva from "konva";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AbsoluteFill, cancelRender, continueRender, delayRender } from "remotion";
import type { SlideInputProps } from "../../../../convex/lib/render";
import { ASPECTS } from "../../../../convex/lib/slides";
import { loadSlideFonts } from "../../konva/fonts";
import { loadMedia, type Drawable } from "../../konva/media-cache";
import { SlideStage, slideMediaWants } from "../../konva/slide-stage";

export function SlideStill({ slide, aspect, media }: SlideInputProps) {
  const [handle] = useState(() => delayRender("Carregando mídias e fontes do slide"));
  const [images, setImages] = useState<Map<string, Drawable> | null>(null);
  const [stage, setStage] = useState<Konva.Stage | null>(null);
  const resolve = useCallback((id: string) => media[id], [media]);
  const W = (ASPECTS[aspect] ?? ASPECTS["4:5"]).w;

  const wants = useMemo(() => slideMediaWants(slide, resolve), [slide, resolve]);
  useEffect(() => {
    let alive = true;
    const out = new Map<string, Drawable>();
    // Mídia que não baixa derruba o render (nunca publica slide sem a foto real).
    // A logo da casa é opcional: se não baixar, o slide sai sem ela (a foto real continua obrigatória).
    Promise.all(
      wants.map(async (w) => {
        const d = w.optional ? await loadMedia(w.source, w.frameAt).catch(() => null) : await loadMedia(w.source, w.frameAt);
        if (d) out.set(w.key, d);
      }),
    )
      .then(() => loadSlideFonts([slide]))
      .then(() => alive && setImages(out))
      .catch((error: unknown) => cancelRender(error instanceof Error ? error : new Error(String(error))));
    return () => {
      alive = false;
    };
  }, [wants, slide]);

  // O Konva pinta no próximo frame (batchDraw); força o desenho antes de liberar o screenshot.
  useEffect(() => {
    if (!images || !stage) return;
    stage.draw();
    continueRender(handle);
  }, [images, stage, handle]);

  return (
    <AbsoluteFill style={{ backgroundColor: slide.bg ?? "#23170f" }}>
      {images && <SlideStage slide={slide} aspect={aspect} width={W} resolve={resolve} images={images} stageRef={setStage} />}
    </AbsoluteFill>
  );
}
