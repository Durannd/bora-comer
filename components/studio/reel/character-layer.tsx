// Personagem/influencer da marca no Reel: gancho em tela cheia, PiP no canto e cartão final.
// ÚNICO ponto de dependência com o criador 3D (frente D): `renderCharacter`. Sem ele, o personagem é a
// miniatura PNG do criador animada em 2D (respiração, balanço, squash na fala, sombra, aro na cor da marca).
import { useState, type ReactNode } from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CharacterConfig, CharacterLine } from "../../../convex/lib/contracts/character";
import { blinkAt, mouthFromWords, SAFE, wordTimings, type CharacterWindow, type PipWindow } from "../../../convex/lib/reel";
import type { ReelCharacterInput, ReelCharacterLine } from "../../../convex/lib/render";
import { withAlpha, type ReelTheme } from "../../../convex/lib/reelStyle";
import { mouthFromEnvelope, useAudioEnvelope } from "./audio-envelope";
import { Character3D } from "./character-3d";
import { SANS } from "./fonts";
import { Karaoke } from "./karaoke";

export type CharacterExpression = NonNullable<CharacterLine["expression"]>;
export type CharacterRenderProps = {
  config?: CharacterConfig;
  modelUrl?: string | null;
  onFail?: () => void;
  expression: CharacterExpression;
  /** 0 = boca fechada, 1 = aberta (lip-sync). */
  mouthOpen: number;
  /** 0 = olhos abertos, 1 = fechados. */
  blink: number;
  /** Lado do quadrado onde o personagem é desenhado (px). */
  size: number;
  talking: boolean;
};
export type RenderCharacter = (p: CharacterRenderProps) => ReactNode;

// Palco 3D do criador (frente D) — o ÚNICO ponto de ligação com ele. Sem `config` (ou se o modelo não
// carrega), o personagem é a miniatura PNG animada em 2D. `character.mode = "2d"` força a miniatura
// (ex.: render no servidor, onde o WebGL é por software).
export const renderCharacter: RenderCharacter | undefined = (p) =>
  p.config ? <Character3D config={p.config} modelUrl={p.modelUrl} expression={p.expression} mouthOpen={p.mouthOpen} size={p.size} onFail={p.onFail} /> : null;


/** Boca da fala: envelope do áudio quando há voz; sem voz, segue as palavras da legenda. */
function useMouth(line: ReelCharacterLine, speechFrames: number, frame: number): number {
  const { fps } = useVideoConfig();
  const env = useAudioEnvelope(line.audioUrl, fps);
  if (env) return mouthFromEnvelope(env, frame);
  return mouthFromWords(wordTimings(line.text, speechFrames), frame);
}

/**
 * Figura do personagem (3D quando ligado; senão a miniatura em 2D). `frame` é o quadro local da fala,
 * `t` o quadro global (respiração e piscada contínuas entre cenas).
 */
function Figure({
  character,
  theme,
  size,
  expression,
  mouth,
  t,
  shape,
}: {
  character: ReelCharacterInput;
  theme: ReelTheme;
  size: number;
  expression: CharacterExpression;
  mouth: number;
  t: number;
  shape: "circulo" | "blob";
}) {
  const { fps } = useVideoConfig();
  const blink = blinkAt(t, fps);
  const breathe = Math.sin((t / fps) * Math.PI * 0.9);
  const sway = Math.sin((t / fps) * Math.PI * 0.45);
  const talking = mouth > 0.05;
  const [failed3d, setFailed3d] = useState(false);
  // 3D: o rig já respira, pisca e mexe a boca; o recorte (aro, sombra) é o mesmo do 2D.
  const use3d = Boolean(renderCharacter && character.config && character.mode !== "2d" && !failed3d);
  // 2D digno: respira (escala vertical sutil), balança, "fala com o corpo" (squash/stretch pela boca).
  const squashY = 1 + (use3d ? 0 : breathe * 0.008 + mouth * 0.035);
  const squashX = 1 - (use3d ? 0 : mouth * 0.018);
  const tilt = sway * 1.6 + (expression === "piscadinha" ? -4 : expression === "surpreso" ? 2 : 0);
  const radius = shape === "circulo" ? "50%" : "46% 54% 50% 50% / 52% 48% 52% 48%";
  const ring = Math.max(6, Math.round(size * 0.028));
  return (
    <div style={{ position: "relative", width: size, height: size * 1.08 }}>
      {/* Sombra no "chão": acompanha a respiração. */}
      <div
        style={{
          position: "absolute",
          left: size * 0.16,
          top: size * 0.95,
          width: size * 0.68,
          height: size * 0.11,
          borderRadius: "50%",
          background: "radial-gradient(closest-side, rgba(0,0,0,0.45), rgba(0,0,0,0))",
          transform: `scaleX(${1 - breathe * 0.03})`,
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          height: size,
          transformOrigin: "50% 100%",
          transform: `rotate(${tilt}deg) scale(${squashX}, ${squashY})`,
        }}
      >
        <div
          style={{
            width: size,
            height: size,
            borderRadius: radius,
            padding: ring,
            background: `linear-gradient(145deg, ${theme.accent}, ${theme.deep})`,
            // Aro "vivo": um halo na cor da marca pulsa com a fala (lê como "está falando" sem ícone).
            boxShadow: `0 0 0 ${Math.round(size * 0.035 * mouth)}px ${withAlpha(theme.accent, 0.35)}, 0 ${size * 0.05}px ${size * 0.12}px rgba(0,0,0,0.45)`,
          }}
        >
          <div
            style={{
              width: size - ring * 2,
              height: size - ring * 2,
              borderRadius: radius,
              overflow: "hidden",
              // Degradê linear: o render no navegador não desenha radial com posição ("circle at").
              background: `linear-gradient(180deg, #fff6ec 0%, ${withAlpha(theme.accent, 0.3)} 100%)`,
            }}
          >
            {use3d ? (
              renderCharacter!({
                config: character.config,
                modelUrl: character.modelUrl,
                expression,
                mouthOpen: mouth,
                blink,
                size: size - ring * 2,
                talking,
                onFail: () => setFailed3d(true),
              })
            ) : character.thumbnailUrl ? (
              <Img
                src={character.thumbnailUrl}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "50% 22%",
                  transform: `scale(${1.04 + mouth * 0.015}) translateY(${-mouth * size * 0.004}px)`,
                }}
              />
            ) : (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: SANS,
                  fontWeight: 800,
                  fontSize: size * 0.38,
                  color: theme.ink,
                }}
              >
                {character.name.trim().slice(0, 1).toUpperCase() || "•"}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NameTag({ name, theme, size = 30 }: { name: string; theme: ReelTheme; size?: number }) {
  return (
    <div
      style={{
        display: "inline-block",
        fontFamily: SANS,
        fontWeight: 700,
        fontSize: size,
        letterSpacing: "0.02em",
        color: theme.onAccent,
        background: theme.accent,
        padding: `${size * 0.22}px ${size * 0.6}px`,
        borderRadius: size,
        boxShadow: "0 6px 18px rgba(0,0,0,0.3)",
      }}
    >
      {name}
    </div>
  );
}

function LineAudio({ line }: { line: ReelCharacterLine }) {
  return line.audioUrl ? <Audio src={line.audioUrl} /> : null;
}

/** Entrada/saída com mola, escala consistente entre as cenas. */
function useEnterExit(frames: number, exitFrames = 8) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 13, stiffness: 170, mass: 0.7 } });
  const exit = interpolate(frame, [frames - exitFrames, frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return { frame, enter, exit, presence: Math.min(enter, exit) };
}

/**
 * Gancho: o personagem em plano médio, grande, sobre a 1ª mídia desfocada, falando a frase com a
 * legenda karaokê embaixo. No fim, ele encolhe e sai, o desfoque some e a foto "revela".
 */
export function HookCharacter({ win, character, theme, firstImage }: { win: CharacterWindow; character: ReelCharacterInput; theme: ReelTheme; firstImage?: string }) {
  const { frame, enter, exit } = useEnterExit(win.frames + 6, 10);
  const line = win.line as ReelCharacterLine;
  const mouth = useMouth(line, win.frames, frame);
  const size = 600;
  const veil = interpolate(frame, [win.frames - 4, win.frames + 6], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <LineAudio line={line} />
      <AbsoluteFill style={{ opacity: veil }}>
        {firstImage ? (
          <Img
            src={firstImage}
            style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(36px) saturate(1.2) brightness(0.62)", transform: "scale(1.2)" }}
          />
        ) : null}
        <AbsoluteFill style={{ background: `linear-gradient(180deg, ${withAlpha(theme.ink, 0.55)} 0%, ${withAlpha(theme.ink, 0.15)} 45%, ${withAlpha(theme.ink, 0.7)} 100%)` }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ alignItems: "center", paddingTop: SAFE.top + 120 }}>
        <div
          style={{
            transform: `translateY(${(1 - enter) * 260 - (1 - exit) * 120}px) scale(${(0.7 + 0.3 * enter) * (0.6 + 0.4 * exit)})`,
            opacity: Math.min(1, enter * 1.4) * exit,
          }}
        >
          <Figure character={character} theme={theme} size={size} expression={line.expression ?? "feliz"} mouth={mouth} t={frame} shape="blob" />
        </div>
        <div style={{ marginTop: 18, opacity: enter * exit }}>
          <NameTag name={character.name} theme={theme} size={32} />
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", padding: `0 ${SAFE.side}px ${SAFE.bottom + 70}px`, opacity: exit }}>
        <Karaoke text={line.text} theme={theme} speechFrames={win.frames} fontSize={82} maxChars={16} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** PiP: pequeno no canto inferior (acima da zona da UI), com o balão da fala ao lado. */
export function PipCharacter({ win, character, theme }: { win: PipWindow; character: ReelCharacterInput; theme: ReelTheme }) {
  const { frame, enter, exit } = useEnterExit(win.frames + 10, 9);
  const { width } = useVideoConfig();
  const line = win.line as ReelCharacterLine;
  const mouth = useMouth(line, win.frames, frame);
  const size = 300;
  const right = win.side === "direita";
  const dx = (right ? 1 : -1) * (1 - enter) * (size + SAFE.side);
  const bubbleW = width - SAFE.side * 2 - size - 28;
  return (
    <AbsoluteFill>
      <LineAudio line={line} />
      <div
        style={{
          position: "absolute",
          bottom: SAFE.bottom + 30,
          left: SAFE.side,
          right: SAFE.side,
          display: "flex",
          flexDirection: right ? "row-reverse" : "row",
          alignItems: "flex-end",
          gap: 28,
        }}
      >
        <div style={{ transform: `translateX(${dx}px) scale(${0.85 + 0.15 * exit})`, opacity: exit }}>
          <Figure character={character} theme={theme} size={size} expression={line.expression ?? "feliz"} mouth={mouth} t={frame + win.from} shape="circulo" />
        </div>
        <div
          style={{
            width: bubbleW,
            marginBottom: size * 0.3,
            display: "flex",
            justifyContent: right ? "flex-end" : "flex-start",
            transform: `scale(${0.8 + 0.2 * enter})`,
            transformOrigin: right ? "100% 100%" : "0% 100%",
            opacity: Math.min(1, enter * 1.5) * exit,
          }}
        >
          <div
            style={{
              background: withAlpha("#111111", 0.78),
              borderRadius: 34,
              padding: "22px 26px 24px",
              border: `3px solid ${withAlpha(theme.accent, 0.9)}`,
              boxShadow: "0 14px 40px rgba(0,0,0,0.35)",
            }}
          >
            <Karaoke text={line.text} theme={theme} speechFrames={win.frames} fontSize={50} maxChars={18} align={right ? "center" : "center"} />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** Personagem no cartão final: ao lado do botão, falando a chamada. */
export function CtaCharacter({ win, character, theme, size = 300 }: { win: CharacterWindow; character: ReelCharacterInput; theme: ReelTheme; size?: number }) {
  const { frame, enter } = useEnterExit(win.frames + 200, 1);
  const line = win.line as ReelCharacterLine;
  const mouth = useMouth(line, win.frames, frame);
  return (
    <div style={{ transform: `translateY(${(1 - enter) * 80}px) scale(${0.75 + 0.25 * enter})`, opacity: Math.min(1, enter * 1.4) }}>
      <LineAudio line={line} />
      <Figure character={character} theme={theme} size={size} expression={line.expression ?? "piscadinha"} mouth={mouth} t={frame + win.from} shape="blob" />
    </div>
  );
}

/** Todas as aparições do personagem numa camada só (desenhada por cima dos cortes). */
export function CharacterLayer({
  character,
  theme,
  hook,
  pips,
  firstImage,
}: {
  character: ReelCharacterInput;
  theme: ReelTheme;
  hook: CharacterWindow | null;
  pips: PipWindow[];
  firstImage?: string;
}) {
  const { fps } = useVideoConfig();
  return (
    <>
      {hook && (
        <Sequence from={hook.from} durationInFrames={hook.frames + 8} premountFor={fps}>
          <HookCharacter win={hook} character={character} theme={theme} firstImage={firstImage} />
        </Sequence>
      )}
      {pips.map((p) => (
        <Sequence key={p.lineIndex} from={p.from} durationInFrames={p.frames + 10} premountFor={fps}>
          <PipCharacter win={p} character={character} theme={theme} />
        </Sequence>
      ))}
    </>
  );
}
