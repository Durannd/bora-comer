"use client";

// Composição Remotion do Reel: a MESMA peça desenha o preview (Player) e o MP4 (renderMediaOnWeb),
// então o que o dono vê é exatamente o que vai para o Instagram. Restrições do render no navegador:
// sem z-index (a ordem do JSX é a ordem de desenho), vídeo só com <Video> de @remotion/media.
import { Video } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { buildTimeline, CTA_SECONDS, type ReelTake } from "./timeline";

export type ReelProps = {
  takes: ReelTake[];
  hook: string;
  cta: string;
  handle?: string;
};

const DISPLAY = "var(--font-fraunces), Georgia, serif";
const SANS = "var(--font-inter), system-ui, sans-serif";
const FADE = 6;

function TakeMedia({ take, index, frames }: { take: ReelTake; index: number; frames: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const opacity = index === 0 ? 1 : interpolate(frame, [0, FADE], [0, 1], { extrapolateRight: "clamp" });
  // Ken Burns alternado nas fotos: aproxima nos pares, afasta nos ímpares.
  const zoom = interpolate(frame, [0, frames], index % 2 === 0 ? [1, 1.12] : [1.12, 1], { extrapolateRight: "clamp" });
  const fill = { width: "100%", height: "100%", objectFit: "cover" as const };
  return (
    <AbsoluteFill style={{ opacity }}>
      {take.kind === "video" ? (
        <Video
          src={take.src}
          trimBefore={Math.round(take.start * fps)}
          trimAfter={Math.round(take.end * fps)}
          objectFit="cover"
          style={fill}
        />
      ) : (
        <Img src={take.src} style={{ ...fill, transform: `scale(${zoom})` }} />
      )}
    </AbsoluteFill>
  );
}

function Overlay({ text, top }: { text: string; top?: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 160 } });
  if (!text.trim()) return null;
  // Gancho longo encolhe para caber em até ~4 linhas na zona segura do Reel.
  const len = text.trim().length;
  const hookSize = len <= 28 ? 96 : len <= 50 ? 80 : len <= 80 ? 66 : 56;
  return (
    <AbsoluteFill
      style={{
        justifyContent: top ? "flex-start" : "flex-end",
        alignItems: "center",
        padding: top ? "260px 70px 0" : "0 70px 420px",
      }}
    >
      <div
        style={{
          transform: `scale(${0.6 + 0.4 * pop}) translateY(${(1 - pop) * 40}px)`,
          opacity: pop,
          background: top ? "transparent" : "rgba(17,17,17,0.82)",
          color: "white",
          fontFamily: top ? DISPLAY : SANS,
          fontWeight: top ? 700 : 600,
          fontSize: top ? hookSize : 58,
          lineHeight: 1.08,
          textAlign: "center",
          padding: top ? 0 : "18px 34px",
          borderRadius: 28,
          textShadow: top ? "0 6px 30px rgba(0,0,0,0.65)" : "none",
          maxWidth: 940,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
}

function CtaCard({ cta, handle }: { cta: string; handle?: string }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 12 } });
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 300 }}>
      <div
        style={{
          transform: `translateY(${(1 - pop) * 120}px)`,
          background: "#E85D2A",
          color: "white",
          fontFamily: SANS,
          fontWeight: 700,
          fontSize: 60,
          padding: "26px 48px",
          borderRadius: 999,
          boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
        }}
      >
        {cta}
      </div>
      {handle && (
        <div style={{ marginTop: 26, color: "white", fontFamily: SANS, fontSize: 40, opacity: pop, textShadow: "0 2px 12px rgba(0,0,0,0.7)" }}>
          {handle}
        </div>
      )}
    </AbsoluteFill>
  );
}

export function ReelComposition({ takes, hook, cta, handle }: ReelProps) {
  const { fps } = useVideoConfig();
  const { items, total } = buildTimeline(takes, fps);
  const ctaFrames = Math.min(total, CTA_SECONDS * fps);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {items.map((it, i) => (
        <Sequence key={i} from={it.from} durationInFrames={it.frames} premountFor={fps}>
          <TakeMedia take={takes[i]} index={i} frames={it.frames} />
        </Sequence>
      ))}
      {/* Degradê para o texto ficar legível em qualquer foto. */}
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 60%, rgba(0,0,0,0.55) 100%)" }} />
      {items.map((it, i) => (
        <Sequence key={`o${i}`} from={it.from} durationInFrames={it.frames}>
          <Overlay text={takes[i].overlay} />
        </Sequence>
      ))}
      {items[0] && (
        <Sequence from={0} durationInFrames={Math.min(items[0].frames + fps, total)}>
          <Overlay text={hook} top />
        </Sequence>
      )}
      {cta.trim() && (
        <Sequence from={total - ctaFrames} durationInFrames={ctaFrames}>
          <CtaCard cta={cta} handle={handle} />
        </Sequence>
      )}
    </AbsoluteFill>
  );
}
