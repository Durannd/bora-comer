// Rosto "vivo" pelo kit de rosto (frente D5): neutro + parte de cima + boca + piscar, compostos por quadro
// (convex/lib/faceFrame). A boca segue as cues da fala (visemas do TTS) ou, sem elas, o envelope do áudio com
// as letras, ou só as letras (voz "nenhuma"); a parte de cima segue a trilha de atuação (lib/acting).
// Vale para gente, pet ou objeto animado: o kit traz os recortes do desenho dele.
import { useMemo, useState } from "react";
import { Img } from "remotion";
import { buildActing } from "../../../convex/lib/acting";
import type { ActingTrack, FaceKit, KitBox, MouthShape, UpperState } from "../../../convex/lib/contracts/character";
import { faceFrame } from "../../../convex/lib/faceFrame";
import type { ReelCharacterLine } from "../../../convex/lib/render";
import { mouthCuesFromText, shapeAtMs, shapeFromEnvelope } from "../../../convex/lib/visemes";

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

const pct = (b: KitBox, size: number) => ({
  left: `${(b[0] / size) * 100}%`,
  top: `${(b[1] / size) * 100}%`,
  width: `${((b[2] - b[0]) / size) * 100}%`,
  height: `${((b[3] - b[1]) / size) * 100}%`,
});

/**
 * Camadas do rosto dentro do quadrado do retrato (o pai cuida de respiração, balanço e sombra). Todos os
 * recortes ficam montados (pré-carregados); só os do quadro aparecem. Recorte que falha sai da troca.
 */
export function KitFace({
  neutro,
  kit,
  drive,
  frame,
  fps,
  baseBlink,
  onBroken,
}: {
  neutro: string;
  kit: FaceKit;
  drive: FaceDrive;
  frame: number;
  fps: number;
  baseBlink: number;
  onBroken: () => void;
}) {
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const ff = faceFrame({
    shapeAt: drive.shapeAt,
    acting: drive.acting,
    frame,
    fps,
    hasMouth: (s) => s !== "repouso" && Boolean(kit.mouth[s]) && !missing.has(`m:${s}`),
    hasUpper: (s) => s !== "N" && Boolean(kit.upper[s]) && !missing.has(`u:${s}`),
    hasBlink: Boolean(kit.blink) && !missing.has("b"),
    baseBlink,
  });
  const full = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" } as const;
  const up = new Map(ff.upper.map((l) => [l.k, l.o]));
  const mo = new Map(ff.mouth.map((l) => [l.k, l.o]));
  const miss = (key: string) => () => setMissing((m) => new Set([...m, key]));
  // Meia piscada: o semicerrado por cima de tudo da parte de cima (opaco: sem íris através da pálpebra).
  if (ff.blink === "meio") up.set("semicerrado", 1);
  const upperKeys = Object.keys(kit.upper) as Array<Exclude<UpperState, "N">>;
  const mouthKeys = Object.keys(kit.mouth) as Array<Exclude<MouthShape, "repouso">>;
  // Ordem de desenho da parte de cima: a camada que entra fica por cima da que sai.
  const order = (k: string) => (ff.upper.length === 2 && ff.upper[1].k === k ? 2 : k === "semicerrado" && ff.blink === "meio" ? 3 : 1);
  return (
    <>
      <Img src={neutro} style={full} onError={onBroken} />
      {upperKeys.map((k) => (
        <Img
          key={`u-${k}`}
          src={kit.upper[k]!.src}
          style={{ position: "absolute", ...pct(kit.upper[k]!.box, kit.size), opacity: up.get(k) ?? 0, zIndex: order(k) }}
          onError={miss(`u:${k}`)}
        />
      ))}
      {mouthKeys.map((k) => (
        <Img
          key={`m-${k}`}
          src={kit.mouth[k]!.src}
          style={{ position: "absolute", ...pct(kit.mouth[k]!.box, kit.size), opacity: mo.get(k) ?? 0, zIndex: 4 }}
          onError={miss(`m:${k}`)}
        />
      ))}
      {kit.blink ? (
        <Img
          src={kit.blink.src}
          style={{ position: "absolute", ...pct(kit.blink.box, kit.size), opacity: ff.blink === "fechado" ? 1 : 0, zIndex: 5 }}
          onError={miss("b")}
        />
      ) : null}
    </>
  );
}
