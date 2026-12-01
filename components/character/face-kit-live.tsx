"use client";

// Prévia curta e animada do kit de rosto (D5) no criador: o personagem fala uma frase de exemplo com a mesma
// lógica do Reel (boca pelas letras, trilha de atuação, piscar, aceno e inclinação), em loop.
import { imageSrc } from "@/lib/media-url";
import { useEffect, useMemo, useState } from "react";
import { buildActing } from "@/convex/lib/acting";
import type { FaceKit, KitBox } from "@/convex/lib/contracts/character";
import { layerWeights, MOUTH_ORDER, UPPER_ORDER } from "@/convex/lib/faceFrame";
import { mouthCuesFromText, shapeAtMs } from "@/convex/lib/visemes";

const FPS = 30;
const pct = (b: KitBox, size: number) => ({
  left: `${(b[0] / size) * 100}%`,
  top: `${(b[1] / size) * 100}%`,
  width: `${((b[2] - b[0]) / size) * 100}%`,
  height: `${((b[3] - b[1]) / size) * 100}%`,
});

export function FaceKitLive({ neutro, kit, text, alt }: { neutro: string; kit: FaceKit; text: string; alt: string }) {
  const durationMs = useMemo(() => Math.max(1500, 350 + text.split(/\s+/).length * 260 + text.length * 18), [text]);
  const cues = useMemo(() => mouthCuesFromText(text, durationMs), [text, durationMs]);
  const acting = useMemo(() => buildActing({ text, durationMs, cues, expression: "feliz" }), [text, durationMs, cues]);
  const loop = Math.round(((durationMs + 1400) * FPS) / 1000);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    // Respeita quem pediu menos movimento: fica no quadro parado (neutro).
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      setFrame(Math.floor(((now - t0) / 1000) * FPS) % loop);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [loop]);
  // Mesma lógica do Reel (D6): pesos contínuos por camada, opacidades por alfa acumulado.
  const ff = layerWeights({
    shapeAt: (f) => (f < 0 ? "repouso" : shapeAtMs(cues, (f * 1000) / FPS)),
    acting,
    frame,
    fps: FPS,
    hasMouth: (s) => s !== "repouso" && Boolean(kit.mouth[s]),
    hasUpper: (s) => s !== "N" && Boolean(kit.upper[s]),
    hasBlink: Boolean(kit.blink),
  });
  const { nod, tilt } = ff;
  const breathe = Math.sin((frame / FPS) * Math.PI * 0.8);
  const img = "absolute select-none";
  return (
    <div
      className="absolute inset-0"
      style={{
        transformOrigin: "50% 100%",
        transform: `translateY(${nod * 2.5 - breathe * 0.6}px) rotate(${tilt * 2.2 + Math.sin(frame / 40) * 0.6}deg) scale(${1 + breathe * 0.004})`,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={imageSrc(neutro)} alt={alt} className="absolute inset-0 size-full object-contain" />
      {UPPER_ORDER.filter((k) => kit.upper[k]).map((k) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`u-${k}`} src={imageSrc(kit.upper[k]!.src)} alt="" aria-hidden className={img} style={{ ...pct(kit.upper[k]!.box, kit.size), opacity: ff.upperOpacity[k] ?? 0, zIndex: 1 }} />
      ))}
      {MOUTH_ORDER.filter((k) => kit.mouth[k]).map((k) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`m-${k}`} src={imageSrc(kit.mouth[k]!.src)} alt="" aria-hidden className={img} style={{ ...pct(kit.mouth[k]!.box, kit.size), opacity: ff.mouthOpacity[k] ?? 0, zIndex: 3 }} />
      ))}
      {kit.upper.semicerrado ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageSrc(kit.upper.semicerrado.src)} alt="" aria-hidden className={img} style={{ ...pct(kit.upper.semicerrado.box, kit.size), opacity: ff.blinkSemi, zIndex: 2 }} />
      ) : null}
      {kit.blink ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageSrc(kit.blink.src)} alt="" aria-hidden className={img} style={{ ...pct(kit.blink.box, kit.size), opacity: ff.blinkClosed, zIndex: 4 }} />
      ) : null}
    </div>
  );
}
