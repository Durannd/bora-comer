// Rosto "vivo" pelo kit de rosto (frente D5): neutro + parte de cima + boca + piscar, compostos por quadro
// (convex/lib/faceFrame). A boca segue as cues da fala (visemas do TTS) ou, sem elas, o envelope do áudio com
// as letras, ou só as letras (voz "nenhuma"); a parte de cima segue a trilha de atuação (lib/acting).
// Vale para gente, pet ou objeto animado: o kit traz os recortes do desenho dele.
import { useMemo, useState } from "react";
import { Img } from "remotion";
import { buildActing } from "../../../convex/lib/acting";
import type { ActingTrack, FaceKit, KitBox, MouthShape } from "../../../convex/lib/contracts/character";
import { layerWeights, mouthWeights, MOUTH_ORDER, UPPER_ORDER } from "../../../convex/lib/faceFrame";
import type { ReelCharacterLine } from "../../../convex/lib/render";
import { mouthCuesFromText, SHAPE_OPEN, shapeAtMs, shapeFromEnvelope } from "../../../convex/lib/visemes";

/** O que move o rosto numa fala: forma da boca por quadro e a trilha de atuação. */
export type FaceDrive = { shapeAt: (frame: number) => MouthShape; acting: ActingTrack };

/** Monta o FaceDrive de uma fala (puro a partir do texto/cues; `env` = envelope do áudio por quadro). */
export function useFaceDrive(line: ReelCharacterLine, speechFrames: number, fps: number, env: number[] | null): FaceDrive {
  const durationMs = line.audioUrl && line.audioMs && line.audioMs > 0 ? line.audioMs : (speechFrames * 1000) / fps;
  const textCues = useMemo(() => mouthCuesFromText(line.text, durationMs), [line.text, durationMs]);
  // Trilha guardada só vale com a voz (a duração é a do áudio); sem voz, a fala dura o que a linha do tempo
  // deu (gancho ≤ 3 s, às vezes menos) e a trilha é refeita nessa duração.
  const acting = useMemo(
    () =>
      (line.audioUrl ? line.acting : undefined) ??
      buildActing({ text: line.text, durationMs, cues: line.mouthCues ?? (line.audioUrl ? undefined : textCues), expression: line.expression }),
    [line.acting, line.text, line.mouthCues, line.audioUrl, line.expression, durationMs, textCues],
  );
  const cues = line.mouthCues;
  const shapeAt = (f: number): MouthShape => {
    if (f < 0) return "repouso";
    const ms = (f * 1000) / fps;
    if (cues?.length) return shapeAtMs(cues, ms);
    const t = shapeAtMs(textCues, ms);
    // Áudio antigo (sem cues): o volume decide abrir/fechar; as letras dão a forma.
    if (line.audioUrl && env) return shapeFromEnvelope(env[f] ?? 0, t);
    return t;
  };
  return { shapeAt, acting };
}

/** Abertura 0..1 da boca do kit no quadro (pesos contínuos × abertura de cada forma). */
export function mouthOpenAt(drive: FaceDrive, kit: FaceKit, frame: number, fps: number): number {
  const w = mouthWeights(drive.shapeAt, frame, fps, (s) => s !== "repouso" && Boolean(kit.mouth[s]));
  return (Object.keys(w) as Array<keyof typeof w>).reduce((s, k) => s + (w[k] ?? 0) * SHAPE_OPEN[k], 0);
}

const pct = (b: KitBox, size: number) => ({
  left: `${(b[0] / size) * 100}%`,
  top: `${(b[1] / size) * 100}%`,
  width: `${((b[2] - b[0]) / size) * 100}%`,
  height: `${((b[3] - b[1]) / size) * 100}%`,
});

/**
 * Camadas do rosto dentro do quadrado do retrato (o pai cuida de respiração, balanço e sombra). Todos os
 * recortes ficam montados (pré-carregados) na ordem de desenho; cada um aparece com a opacidade do seu peso (D6: pesos contínuos com
 * alfa acumulado, na ordem fixa de convex/lib/faceFrame). Recorte que falha sai da troca.
 */
export function KitFace({
  neutro,
  kit,
  drive,
  frame,
  fps,
  baseBlinkAt,
  onBroken,
}: {
  neutro: string;
  kit: FaceKit;
  drive: FaceDrive;
  frame: number;
  fps: number;
  /** Piscada de base por quadro da fala (0..1). */
  baseBlinkAt?: (frame: number) => number;
  onBroken: () => void;
}) {
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const ff = layerWeights({
    shapeAt: drive.shapeAt,
    acting: drive.acting,
    frame,
    fps,
    hasMouth: (s) => s !== "repouso" && Boolean(kit.mouth[s]) && !missing.has(`m:${s}`),
    hasUpper: (s) => s !== "N" && Boolean(kit.upper[s]) && !missing.has(`u:${s}`),
    hasBlink: Boolean(kit.blink) && !missing.has("b"),
    baseBlinkAt,
  });
  const full = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" } as const;
  const miss = (key: string) => () => setMissing((m) => new Set([...m, key]));
  const semi = kit.upper.semicerrado;
  return (
    <>
      <Img src={neutro} style={full} onError={onBroken} />
      {UPPER_ORDER.filter((k) => kit.upper[k]).map((k) => (
        <Img
          key={`u-${k}`}
          src={kit.upper[k]!.src}
          style={{ position: "absolute", ...pct(kit.upper[k]!.box, kit.size), opacity: ff.upperOpacity[k] ?? 0, zIndex: 1 }}
          onError={miss(`u:${k}`)}
        />
      ))}
      {MOUTH_ORDER.filter((k) => kit.mouth[k]).map((k) => (
        <Img
          key={`m-${k}`}
          src={kit.mouth[k]!.src}
          style={{ position: "absolute", ...pct(kit.mouth[k]!.box, kit.size), opacity: ff.mouthOpacity[k] ?? 0, zIndex: 3 }}
          onError={miss(`m:${k}`)}
        />
      ))}
      {/* Piscada: pálpebra a meio (semicerrado, opaco) e olhos fechados por cima de toda a parte de cima. */}
      {semi ? (
        <Img src={semi.src} style={{ position: "absolute", ...pct(semi.box, kit.size), opacity: ff.blinkSemi, zIndex: 2 }} />
      ) : null}
      {kit.blink ? (
        <Img
          src={kit.blink.src}
          style={{ position: "absolute", ...pct(kit.blink.box, kit.size), opacity: ff.blinkClosed, zIndex: 4 }}
          onError={miss("b")}
        />
      ) : null}
    </>
  );
}
