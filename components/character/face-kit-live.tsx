"use client";

// Prévia curta e animada do kit de rosto (D5) no criador: o personagem fala uma frase de exemplo com a mesma
// lógica do Reel (boca pelas letras, trilha de atuação, piscar, aceno e inclinação), em loop.
import { useEffect, useMemo, useState } from "react";
import { buildActing, headAt } from "@/convex/lib/acting";
import type { FaceKit, KitBox } from "@/convex/lib/contracts/character";
import { faceFrame } from "@/convex/lib/faceFrame";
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
  const ff = faceFrame({
    shapeAt: (f) => (f < 0 ? "repouso" : shapeAtMs(cues, (f * 1000) / FPS)),
    acting,
    frame,
    fps: FPS,
    hasMouth: (s) => s !== "repouso" && Boolean(kit.mouth[s]),
    hasUpper: (s) => s !== "N" && Boolean(kit.upper[s]),
    hasBlink: Boolean(kit.blink),
    baseBlink: 0,
  });
  const { nod, tilt } = headAt(acting, frame, FPS);
  const up = new Map(ff.upper.map((l) => [l.k, l.o]));
  if (ff.blink === "meio") up.set("semicerrado", 1);
  const mo = new Map(ff.mouth.map((l) => [l.k, l.o]));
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
      <img src={neutro} alt={alt} className="absolute inset-0 size-full object-contain" />
      {Object.entries(kit.upper).map(([k, p]) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`u-${k}`} src={p!.src} alt="" aria-hidden className={img} style={{ ...pct(p!.box, kit.size), opacity: up.get(k as never) ?? 0 }} />
      ))}
      {Object.entries(kit.mouth).map(([k, p]) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={`m-${k}`} src={p!.src} alt="" aria-hidden className={img} style={{ ...pct(p!.box, kit.size), opacity: mo.get(k as never) ?? 0, zIndex: 4 }} />
      ))}
      {kit.blink ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={kit.blink.src} alt="" aria-hidden className={img} style={{ ...pct(kit.blink.box, kit.size), opacity: ff.blink === "fechado" ? 1 : 0, zIndex: 5 }} />
      ) : null}
    </div>
  );
}
