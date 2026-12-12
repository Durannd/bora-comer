// Personagem/influencer da marca no Reel: gancho, PiP no canto e cartão final.
// ÚNICO ponto de dependência com o criador 3D (frente D): `renderCharacter`. Sem ele (ou no servidor, modo "2d"),
// o personagem é a miniatura recortada (PNG transparente em plano médio) animada em 2D: sobe da borda de baixo
// no gancho, "salta" de um disco na cor da marca no PiP e no CTA, respira, quica e amassa na fala e troca para a
// miniatura "feliz" nos picos da fala e nas piscadas. Sem 3D e sem miniatura, não aparece (nunca uma letra).
import { useState, type ReactNode } from "react";
import { Audio } from "@remotion/media";
import { AbsoluteFill, Img, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CharacterConfig, CharacterLine } from "../../../convex/lib/contracts/character";
import { headAt } from "../../../convex/lib/acting";
import { layerWeights, type MouthKey, type UpperKey, type Weights } from "../../../convex/lib/faceFrame";
import { portraitAt } from "../../../convex/lib/portraitFrame";
import { blinkAt, mouthFromWords, SAFE, wordTimings, type CharacterWindow, type PipWindow } from "../../../convex/lib/reel";
import type { ReelCharacterInput, ReelCharacterLine } from "../../../convex/lib/render";
import { withAlpha, type ReelTheme } from "../../../convex/lib/reelStyle";
import { mouthFromEnvelope, useAudioEnvelope } from "./audio-envelope";
import { Character3D } from "./character-3d";
import { KitFace, mouthOpenAt, useFaceDrive, type FaceDrive } from "./face-kit";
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
  /** (D8) Rosto da fala no quadro (formas de boca, parte de cima e piscada da atuação), como no kit de rosto. */
  face?: { mouth: Weights<MouthKey>; upper: Weights<UpperKey>; blink?: number };
};
export type RenderCharacter = (p: CharacterRenderProps) => ReactNode;

// Palco 3D do criador (frente D) — o ÚNICO ponto de ligação com ele. Sem `config` (ou se o modelo não
// carrega), o personagem é a miniatura recortada animada em 2D. `character.mode = "2d"` força a miniatura
// (ex.: render no servidor, onde o WebGL é por software).
export const renderCharacter: RenderCharacter | undefined = (p) =>
  p.config ? (
    <Character3D
      config={p.config}
      modelUrl={p.modelUrl}
      expression={p.expression}
      mouthOpen={p.mouthOpen}
      face={p.face}
      size={p.size}
      onFail={p.onFail}
    />
  ) : null;

/**
 * Boca da fala por quadro (0..1: envelope do áudio quando há voz; sem voz, as palavras da legenda) e o que move
 * o rosto do kit (D5: forma da boca pelas cues/letras e a trilha de atuação).
 */
export function useMouthAt(line: ReelCharacterLine, speechFrames: number): { mouthAt: (frame: number) => number; face: FaceDrive } {
  const { fps } = useVideoConfig();
  const env = useAudioEnvelope(line.audioUrl, fps);
  const face = useFaceDrive(line, speechFrames, fps, env);
  if (env) return { mouthAt: (f) => (f < 0 ? 0 : mouthFromEnvelope(env, f)), face };
  const timings = wordTimings(line.text, speechFrames);
  return { mouthAt: (f) => (f < 0 ? 0 : mouthFromWords(timings, f)), face };
}

/** 3D quando dá (navegador com config); se o 3D falha, cai para a miniatura; sem ela, nada. */
function useRenderMode(character: ReelCharacterInput): { mode: "3d" | "2d" | null; onFail: () => void } {
  const [failed3d, setFailed3d] = useState(false);
  // Retrato de estúdio (D4) vence o 3D: é o que fica bonito no Reel, no navegador e no servidor.
  if (character.portraits?.neutro) return { mode: "2d", onFail: () => setFailed3d(true) };
  const can3d = Boolean(renderCharacter && character.config && character.mode !== "2d" && !failed3d);
  return { mode: can3d ? "3d" : character.thumbnailUrl ? "2d" : null, onFail: () => setFailed3d(true) };
}

// ---------- 2D: miniatura recortada ----------

/**
 * Personagem recortado (PNG transparente em plano médio), ancorado pela base. Respira, balança, quica e amassa
 * com a boca; com a 2ª miniatura ("feliz"), troca para ela nos picos da fala e nas piscadas (olho apertado).
 * `t` é o quadro global (respiração e piscadas contínuas entre as cenas).
 */
export function Cutout({
  character,
  width,
  expression,
  mouth,
  mouthAt,
  local,
  t,
  shadow = true,
  face,
}: {
  character: ReelCharacterInput;
  width: number;
  expression: CharacterExpression;
  mouth: number;
  /** Boca por quadro da cena (histerese do retrato) e o quadro local da cena. */
  mouthAt: (frame: number) => number;
  local: number;
  t: number;
  shadow?: boolean;
  /** (D5) Boca e atuação da fala, para o kit de rosto. */
  face?: FaceDrive;
}) {
  const [broken, setBroken] = useState(false);
  const { fps } = useVideoConfig();
  if (character.portraits?.neutro && !broken)
    return (
      <PortraitCutout
        portraits={character.portraits}
        width={width}
        expression={expression}
        mouth={mouth}
        mouthAt={mouthAt}
        local={local}
        t={t}
        shadow={shadow}
        face={character.faceKit ? face : undefined}
        faceKit={character.faceKit}
        onBroken={() => setBroken(true)}
      />
    );
  const sec = t / fps;
  const breathe = Math.sin(sec * Math.PI * 0.9);
  const sway = Math.sin(sec * Math.PI * 0.45);
  // Quique na fala: sobe e estica no pico da sílaba, amassa quando a boca fecha.
  const bounce = mouth * width * 0.022;
  const squashY = 1 + breathe * 0.007 + mouth * 0.032;
  const squashX = 1 - mouth * 0.016 - breathe * 0.003;
  // Inclinação em graus pesa mais num recorte grande (gancho): limita pelo tamanho.
  const k = Math.min(1, 420 / width);
  const tilt =
    k * (sway * 1.3 + (expression === "piscadinha" ? -2.5 : expression === "surpreso" ? 1.5 : 0) + mouth * Math.sin(sec * 9) * 0.8);
  // Miniatura "feliz" no lugar da neutra: nos picos da fala (boca aberta com dentes) e nas piscadas (olho
  // apertado, 4 quadros). Troca seca, sem meio-termo: a pose das duas difere um tico (cabeça e braços) e uma
  // mistura desenharia contorno duplo.
  const alt = Boolean(character.thumbnailAltUrl) && (mouth >= 0.62 || blinkAt(t, fps) >= 0.4);
  const img = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" } as const;
  // Miniatura que não carrega (404, site fora do ar) não derruba o render: o personagem só não aparece.
  if (broken || !character.thumbnailUrl) return null;
  return (
    <div
      style={{
        position: "relative",
        width,
        height: width,
        transformOrigin: "50% 100%",
        transform: `translateY(${-bounce}px) rotate(${tilt}deg) scale(${squashX}, ${squashY})`,
        // Sombra que contorna o recorte (não uma caixa): descola o personagem da foto de fundo.
        filter: shadow ? `drop-shadow(0 ${width * 0.02}px ${width * 0.035}px rgba(0,0,0,0.45))` : undefined,
      }}
    >
      <Img src={character.thumbnailUrl!} style={{ ...img, opacity: alt ? 0 : 1 }} onError={() => setBroken(true)} />
      {character.thumbnailAltUrl ? (
        <Img src={character.thumbnailAltUrl} style={{ ...img, opacity: alt ? 1 : 0 }} onError={() => setBroken(true)} />
      ) : null}
    </div>
  );
}

const easeIn = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/**
 * Retrato de estúdio (D4): neutro/falando/feliz/piscando alinhados ao pixel, trocados por quadro (portraitAt:
 * boca pela voz com histerese, piscadas). Movimento discreto de gente — respira, balança de leve, sobe um
 * tico na sílaba — sem o "amassa e estica" do boneco (num retrato bonito, isso deforma o rosto).
 */
function PortraitCutout({
  portraits,
  width,
  expression,
  mouth,
  mouthAt,
  local,
  t,
  shadow,
  face,
  faceKit,
  onBroken,
}: {
  portraits: NonNullable<ReelCharacterInput["portraits"]>;
  width: number;
  expression: CharacterExpression;
  mouth: number;
  mouthAt: (frame: number) => number;
  local: number;
  t: number;
  shadow: boolean;
  face?: FaceDrive;
  faceKit?: ReelCharacterInput["faceKit"];
  onBroken: () => void;
}) {
  const { fps } = useVideoConfig();
  // Variação que não carrega (ex.: regerada no meio de um render) sai da troca; sem o neutro, o personagem some.
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const sec = t / fps;
  const breathe = Math.sin(sec * Math.PI * 0.8);
  const sway = Math.sin(sec * Math.PI * 0.37);
  const k = Math.min(1, 420 / width);
  // (D5/D6) Kit de rosto: aceno na ênfase e inclinação na pergunta, da trilha de atuação (curvas suaves); a
  // subida na sílaba vem da abertura ponderada da boca (contínua), não do degrau da forma.
  const head = face && faceKit ? headAt(face.acting, local, fps) : { nod: 0, tilt: 0 };
  const open = face && faceKit ? mouthOpenAt(face, faceKit, local, fps) : mouth;
  const lift = open * width * 0.006 + breathe * width * 0.002;
  // A pose da expressão da fala entra com ease no começo da cena (sem salto de ângulo).
  const pose = (expression === "piscadinha" ? -1.2 : expression === "surpreso" ? 0.8 : 0) * easeIn(local / (0.5 * fps));
  const tilt = k * (sway * 0.9 + pose + head.tilt * 2.6);
  const scale = 1 + breathe * 0.004 - head.nod * 0.004;
  const nodY = head.nod * width * 0.008;
  const key = portraitAt({
    mouthAt,
    frame: local,
    blink: blinkAt(t, fps),
    expression,
    has: {
      feliz: Boolean(portraits.feliz) && !missing.has("feliz"),
      falando: Boolean(portraits.falando) && !missing.has("falando"),
      piscando: Boolean(portraits.piscando) && !missing.has("piscando"),
    },
  });
  const img = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" } as const;
  // Todos montados (pré-carregados); só o do quadro aparece. Os quadros são ao pixel: troca seca, sem contorno duplo.
  const entries = (["neutro", "falando", "feliz", "piscando"] as const).filter((k2) => portraits[k2] && !missing.has(k2));
  return (
    <div
      style={{
        position: "relative",
        width,
        height: width,
        transformOrigin: "50% 100%",
        transform: `translateY(${nodY - lift}px) rotate(${tilt}deg) scale(${scale})`,
        filter: shadow ? `drop-shadow(0 ${width * 0.018}px ${width * 0.03}px rgba(0,0,0,0.42))` : undefined,
      }}
    >
      {face && faceKit ? (
        <KitFace
          neutro={portraits.neutro}
          kit={faceKit}
          drive={face}
          frame={local}
          fps={fps}
          baseBlinkAt={(f) => blinkAt(t - local + f, fps)}
          onBroken={onBroken}
        />
      ) : null}
      {(face && faceKit ? [] : entries).map((k2) => (
        <Img
          key={k2}
          src={portraits[k2]!}
          style={{ ...img, opacity: k2 === key ? 1 : 0 }}
          // Sempre com onError: sem ele, o <Img> do Remotion cancela o render inteiro.
          onError={k2 === "neutro" ? onBroken : () => setMissing((m) => new Set([...m, k2]))}
        />
      ))}
    </div>
  );
}

/**
 * Personagem "saltando" de um disco na cor da marca (PiP e CTA): o corpo some na borda de baixo do disco e a
 * cabeça passa por cima da borda de cima — recorte suave, sem moldura quadrada.
 */
function PopOut({
  character,
  theme,
  size,
  expression,
  mouth,
  mouthAt,
  local,
  t,
  face,
}: {
  character: ReelCharacterInput;
  theme: ReelTheme;
  size: number;
  expression: CharacterExpression;
  mouth: number;
  mouthAt: (frame: number) => number;
  local: number;
  t: number;
  face?: FaceDrive;
}) {
  const { fps } = useVideoConfig();
  const breathe = Math.sin((t / fps) * Math.PI * 0.9);
  // Rosto no centro do disco e o topo da cabeça passando ~20% acima da borda (medidas do retrato em plano médio).
  const fig = size * 1.55;
  const tall = size * 1.4;
  return (
    <div style={{ position: "relative", width: size, height: tall }}>
      {/* Disco: degradê da marca, aro claro, sombra; pulsa de leve com a fala. */}
      <div
        style={{
          position: "absolute",
          left: 0,
          bottom: 0,
          width: size,
          height: size,
          borderRadius: "50%",
          background: `linear-gradient(160deg, ${withAlpha(theme.accent, 0.95)} 0%, ${theme.deep} 100%)`,
          boxShadow: `0 0 0 ${Math.round(size * 0.022 + size * 0.03 * mouth)}px ${withAlpha("#ffffff", 0.22)}, 0 ${size * 0.06}px ${size * 0.14}px rgba(0,0,0,0.45)`,
          transform: `scale(${1 + breathe * 0.006})`,
        }}
      />
      {/* Recorte: caixa alta com a base em semicírculo (= metade de baixo do disco); o topo fica livre. */}
      <div
        style={{
          position: "absolute",
          left: 0,
          bottom: 0,
          width: size,
          height: tall,
          overflow: "hidden",
          borderBottomLeftRadius: size / 2,
          borderBottomRightRadius: size / 2,
        }}
      >
        <div style={{ position: "absolute", left: (size - fig) / 2, bottom: -size * 0.25 }}>
          <Cutout character={character} width={fig} expression={expression} mouth={mouth} mouthAt={mouthAt} local={local} t={t} face={face} />
        </div>
      </div>
    </div>
  );
}

// ---------- 3D: palco do criador num recorte com aro ----------

function Figure3D({
  character,
  theme,
  size,
  expression,
  mouth,
  t,
  shape,
  onFail,
  face,
  local,
}: {
  character: ReelCharacterInput;
  theme: ReelTheme;
  size: number;
  expression: CharacterExpression;
  mouth: number;
  t: number;
  shape: "circulo" | "blob";
  onFail: () => void;
  /** (D8) Fala e atuação, e o quadro local da fala: o rosto 3D usa os mesmos pesos do kit de rosto. */
  face?: FaceDrive;
  local?: number;
}) {
  const { fps } = useVideoConfig();
  const blink = blinkAt(t, fps);
  const weights =
    face && local !== undefined
      ? layerWeights({
          shapeAt: face.shapeAt,
          acting: face.acting,
          frame: local,
          fps,
          hasMouth: () => true,
          hasUpper: () => true,
          hasBlink: true,
          baseBlinkAt: (f) => blinkAt(t - local + f, fps),
        })
      : null;
  const sway = Math.sin((t / fps) * Math.PI * 0.45);
  const tilt = sway * 1.6 + (expression === "piscadinha" ? -4 : expression === "surpreso" ? 2 : 0);
  const radius = shape === "circulo" ? "50%" : "46% 54% 50% 50% / 52% 48% 52% 48%";
  const ring = Math.max(6, Math.round(size * 0.028));
  return (
    <div style={{ position: "relative", width: size, height: size * 1.08 }}>
      <div
        style={{
          position: "absolute",
          left: size * 0.16,
          top: size * 0.95,
          width: size * 0.68,
          height: size * 0.11,
          borderRadius: "50%",
          background: "radial-gradient(closest-side, rgba(0,0,0,0.45), rgba(0,0,0,0))",
        }}
      />
      <div style={{ position: "absolute", inset: 0, height: size, transformOrigin: "50% 100%", transform: `rotate(${tilt}deg)` }}>
        <div
          style={{
            width: size,
            height: size,
            borderRadius: radius,
            padding: ring,
            background: `linear-gradient(145deg, ${theme.accent}, ${theme.deep})`,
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
            {renderCharacter!({
              config: character.config,
              modelUrl: character.modelUrl,
              expression,
              mouthOpen: mouth,
              blink,
              size: size - ring * 2,
              talking: mouth > 0.05,
              onFail,
              face: weights ? { mouth: weights.mouth, upper: weights.upper, blink: Math.max(weights.blinkSemi * 0.5, weights.blinkClosed) } : undefined,
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/** PiP/CTA: 3D no aro ou 2D saltando do disco (mesmo tamanho de caixa nos dois). */
function Badge({
  character,
  theme,
  size,
  expression,
  mouth,
  mouthAt,
  local,
  t,
  shape,
  face,
}: {
  character: ReelCharacterInput;
  theme: ReelTheme;
  size: number;
  expression: CharacterExpression;
  mouth: number;
  mouthAt: (frame: number) => number;
  local: number;
  t: number;
  shape: "circulo" | "blob";
  face?: FaceDrive;
}) {
  const { mode, onFail } = useRenderMode(character);
  if (mode === "3d")
    return (
      <Figure3D
        character={character}
        theme={theme}
        size={size}
        expression={expression}
        mouth={mouth}
        t={t}
        shape={shape}
        onFail={onFail}
        face={face}
        local={local}
      />
    );
  if (mode === "2d") return (
      <PopOut character={character} theme={theme} size={size} expression={expression} mouth={mouth} mouthAt={mouthAt} local={local} t={t} face={face} />
    );
  return null;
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

/** Fundo do gancho: 1ª mídia desfocada; some no fim da fala e a foto "revela". */
function HookBackdrop({ theme, firstImage, veil }: { theme: ReelTheme; firstImage?: string; veil: number }) {
  return (
    <AbsoluteFill style={{ opacity: veil }}>
      {firstImage ? (
        <Img
          src={firstImage}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            filter: "blur(36px) saturate(1.2) brightness(0.62)",
            transform: "scale(1.2)",
          }}
        />
      ) : null}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, ${withAlpha(theme.ink, 0.55)} 0%, ${withAlpha(theme.ink, 0.15)} 45%, ${withAlpha(theme.ink, 0.7)} 100%)`,
        }}
      />
    </AbsoluteFill>
  );
}

/**
 * Gancho 2D: o personagem recortado, grande, sobe da borda de baixo (cabeça acima da zona da interface) com um
 * halo na cor da marca atrás; a fala em karaokê fica no terço de cima. No fim ele desce e a foto revela.
 */
function HookCutout({
  win,
  character,
  theme,
  firstImage,
  figure = true,
}: {
  win: CharacterWindow;
  character: ReelCharacterInput;
  theme: ReelTheme;
  firstImage?: string;
  /** false: só a fala (3D falhou e não há miniatura) — a legenda segue, sem rosto improvisado. */
  figure?: boolean;
}) {
  const { frame, enter, exit } = useEnterExit(win.frames + 6, 10);
  const { fps, width } = useVideoConfig();
  const line = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(line, win.frames);
  const mouth = mouthAt(frame);
  const fig = Math.round(width * 1.12);
  const veil = interpolate(frame, [win.frames - 4, win.frames + 6], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  // Sobe com mola (passa um tico e assenta); na saída, desce de volta.
  const rise = spring({ frame, fps, config: { damping: 11, stiffness: 120, mass: 0.8 } });
  // Nunca acima do repouso: a base do recorte fica sempre abaixo da borda da tela.
  const dy = Math.max(0, (1 - rise) * fig * 0.75) + (1 - exit) * fig * 0.7;
  const text = spring({ frame: frame - 4, fps, config: { damping: 15, stiffness: 160 } });
  return (
    <AbsoluteFill>
      <LineAudio line={line} />
      <HookBackdrop theme={theme} firstImage={firstImage} veil={veil} />
      {/* Halo atrás da cabeça (radial sem posição: o render no navegador desenha igual). */}
      {figure && (
        <div
          style={{
            position: "absolute",
            left: (width - fig * 1.15) / 2,
            bottom: fig * 0.12 - dy * 0.6,
            width: fig * 1.15,
            height: fig * 1.15,
            borderRadius: "50%",
            background: `radial-gradient(closest-side, ${withAlpha(theme.accent, 0.55)}, ${withAlpha(theme.accent, 0.18)} 55%, rgba(0,0,0,0))`,
            opacity: enter * exit,
          }}
        />
      )}
      {figure && (
        <div style={{ position: "absolute", left: (width - fig) / 2, bottom: -fig * 0.1, transform: `translateY(${dy}px)` }}>
          <Cutout
            character={character}
            width={fig}
            expression={line.expression ?? "feliz"}
            mouth={mouth}
            mouthAt={mouthAt}
            local={frame}
            t={frame}
            face={face}
          />
        </div>
      )}
      <AbsoluteFill
        style={{
          alignItems: "center",
          padding: `${SAFE.top + 40}px ${SAFE.side}px 0`,
          opacity: Math.min(1, text * 1.4) * exit,
          transform: `translateY(${(1 - text) * -40}px)`,
        }}
      >
        {figure && (
          <div style={{ marginBottom: 26 }}>
            <NameTag name={character.name} theme={theme} size={34} />
          </div>
        )}
        <Karaoke text={line.text} theme={theme} speechFrames={win.frames} fontSize={84} maxChars={16} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** Gancho 3D (navegador): o personagem no aro, grande, com a legenda karaokê embaixo. */
function Hook3D({
  win,
  character,
  theme,
  firstImage,
  onFail,
}: {
  win: CharacterWindow;
  character: ReelCharacterInput;
  theme: ReelTheme;
  firstImage?: string;
  onFail: () => void;
}) {
  const { frame, enter, exit } = useEnterExit(win.frames + 6, 10);
  const line = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(line, win.frames);
  const mouth = mouthAt(frame);
  const size = 600;
  const veil = interpolate(frame, [win.frames - 4, win.frames + 6], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill>
      <LineAudio line={line} />
      <HookBackdrop theme={theme} firstImage={firstImage} veil={veil} />
      <AbsoluteFill style={{ alignItems: "center", paddingTop: SAFE.top + 120 }}>
        <div
          style={{
            transform: `translateY(${(1 - enter) * 260 - (1 - exit) * 120}px) scale(${(0.7 + 0.3 * enter) * (0.6 + 0.4 * exit)})`,
            opacity: Math.min(1, enter * 1.4) * exit,
          }}
        >
          <Figure3D
            character={character}
            theme={theme}
            size={size}
            expression={line.expression ?? "feliz"}
            mouth={mouth}
            t={frame}
            shape="blob"
            onFail={onFail}
            face={face}
            local={frame}
          />
        </div>
        <div style={{ marginTop: 18, opacity: enter * exit }}>
          <NameTag name={character.name} theme={theme} size={32} />
        </div>
      </AbsoluteFill>
      <AbsoluteFill
        style={{ justifyContent: "flex-end", alignItems: "center", padding: `0 ${SAFE.side}px ${SAFE.bottom + 70}px`, opacity: exit }}
      >
        <Karaoke text={line.text} theme={theme} speechFrames={win.frames} fontSize={82} maxChars={16} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

/** Gancho: 3D no aro (navegador) ou o recorte 2D subindo da borda de baixo. Sem nenhum dos dois, só a fala. */
export function HookCharacter({
  win,
  character,
  theme,
  firstImage,
}: {
  win: CharacterWindow;
  character: ReelCharacterInput;
  theme: ReelTheme;
  firstImage?: string;
}) {
  const { mode, onFail } = useRenderMode(character);
  if (mode === "3d") return <Hook3D win={win} character={character} theme={theme} firstImage={firstImage} onFail={onFail} />;
  return <HookCutout win={win} character={character} theme={theme} firstImage={firstImage} figure={mode === "2d"} />;
}

/** PiP: pequeno no canto inferior (acima da zona da UI), com o balão da fala ao lado. */
export function PipCharacter({ win, character, theme }: { win: PipWindow; character: ReelCharacterInput; theme: ReelTheme }) {
  const { frame, enter, exit } = useEnterExit(win.frames + 10, 9);
  const { width } = useVideoConfig();
  const line = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(line, win.frames);
  const mouth = mouthAt(frame);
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
        <div style={{ transform: `translateX(${dx}px) scale(${0.85 + 0.15 * exit})`, transformOrigin: "50% 100%", opacity: exit }}>
          <Badge
            character={character}
            theme={theme}
            size={size}
            expression={line.expression ?? "feliz"}
            mouth={mouth}
            mouthAt={mouthAt}
            local={frame}
            t={frame + win.from}
            shape="circulo"
            face={face}
          />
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
            <Karaoke text={line.text} theme={theme} speechFrames={win.frames} fontSize={50} maxChars={18} align="center" />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** Personagem no cartão final: ao lado do botão, falando a chamada. */
export function CtaCharacter({
  win,
  character,
  theme,
  size = 300,
}: {
  win: CharacterWindow;
  character: ReelCharacterInput;
  theme: ReelTheme;
  size?: number;
}) {
  const { frame, enter } = useEnterExit(win.frames + 200, 1);
  const line = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(line, win.frames);
  const mouth = mouthAt(frame);
  return (
    <div
      style={{
        transform: `translateY(${(1 - enter) * 80}px) scale(${0.75 + 0.25 * enter})`,
        transformOrigin: "50% 100%",
        opacity: Math.min(1, enter * 1.4),
      }}
    >
      <LineAudio line={line} />
      <Badge
        character={character}
        theme={theme}
        size={size}
        expression={line.expression ?? "piscadinha"}
        mouth={mouth}
        mouthAt={mouthAt}
        local={frame}
        t={frame + win.from}
        shape="blob"
        face={face}
      />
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
