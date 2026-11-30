// Legenda palavra a palavra ("karaokê"): a frase inteira aparece de uma vez (a capa do Reel em 1,2 s já
// mostra o texto completo) e um marca-texto na cor da marca acompanha a palavra falada. Cada palavra é um
// inline-block: desenha igual no Chrome do servidor e no render do navegador (DOM → canvas).
import type { CSSProperties } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { activeWord, wordTimings } from "../../../convex/lib/reel";
import { fitLines, keywordIndex, type ReelTheme } from "../../../convex/lib/reelStyle";
import { useReelFonts } from "./fonts";

type Props = {
  text: string;
  theme: ReelTheme;
  /** Quadros em que a fala acontece (a partir do início da Sequence). */
  speechFrames: number;
  /** Atraso até a 1ª palavra. */
  delay?: number;
  fontSize?: number;
  maxChars?: number;
  /** "marca": palavra falada no marca-texto; "chave": só a palavra-chave fica marcada (sem acompanhar a fala). */
  mode?: "marca" | "chave";
  align?: "center" | "left";
  style?: CSSProperties;
  /** (E2) Cor do texto sobre fundo sólido do estilo (sem sombra); padrão: branco sobre o vídeo. */
  ink?: string;
};

export function Karaoke({ text, theme, speechFrames, delay = 0, fontSize = 76, maxChars = 18, mode = "marca", align = "center", style, ink }: Props) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fonts = useReelFonts();
  const lines = fitLines(text, maxChars);
  if (!lines.length) return null;
  const timings = wordTimings(text, speechFrames);
  const spoken = activeWord(timings, frame - delay);
  const key = keywordIndex(text);
  const pop = spring({ frame, fps, config: { damping: 15, stiffness: 210, mass: 0.6 } });
  let index = 0;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: align === "center" ? "center" : "flex-start",
        gap: fontSize * 0.08,
        transform: `translateY(${(1 - pop) * 36}px) scale(${0.9 + 0.1 * pop})`,
        opacity: Math.min(1, pop * 1.6),
        ...style,
      }}
    >
      {lines.map((words, li) => (
        <div key={li} style={{ display: "flex", gap: fontSize * 0.3, justifyContent: align === "center" ? "center" : "flex-start" }}>
          {words.map((word) => {
            const i = index++;
            const current = mode === "marca" ? i === spoken : i === key;
            // Marca-texto entra com mola curta a cada palavra falada.
            const local = mode === "marca" && timings[i] ? frame - delay - timings[i].from : 99;
            const hit = current ? interpolate(local, [0, 4], [0.86, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 1;
            const past = mode === "marca" && spoken >= 0 && i < spoken;
            return (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  fontFamily: fonts.impact,
                  fontWeight: 800,
                  fontSize,
                  lineHeight: 1.02,
                  letterSpacing: "-0.02em",
                  color: current ? theme.onAccent : (ink ?? "#ffffff"),
                  background: current ? theme.accent : "transparent",
                  padding: `${fontSize * 0.04}px ${fontSize * 0.14}px ${fontSize * 0.1}px`,
                  margin: `0 ${-fontSize * 0.1}px`,
                  borderRadius: fontSize * 0.16,
                  transform: `scale(${current ? 1.06 * hit : 1}) rotate(${current ? -1.5 : 0}deg)`,
                  textShadow: current || ink ? "none" : "0 3px 0 rgba(0,0,0,0.35), 0 6px 22px rgba(0,0,0,0.55)",
                  boxShadow: current ? "0 10px 28px rgba(0,0,0,0.35)" : "none",
                  opacity: past || spoken < 0 || current || mode === "chave" ? 1 : 0.92,
                }}
              >
                {word}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
