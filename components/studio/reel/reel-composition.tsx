"use client";

// Composição Remotion do Reel: a MESMA peça desenha o preview (Player), o MP4 no navegador
// (renderMediaOnWeb) e o render no servidor — o que o dono vê é o que vai para o Instagram.
// Restrições do render no navegador: sem z-index (a ordem do JSX é a ordem de desenho), vídeo/áudio só
// com @remotion/media, texto em blocos simples (inline-block por palavra), filtros e degradês CSS comuns.
//
// Linguagem visual: gancho que "bate" na tela nos primeiros 0,5 s, cortes no ritmo com entrada por zoom,
// deslize ou chicote, cor levemente tratada + vinheta, legenda karaokê com marca-texto na cor da marca,
// tudo dentro das zonas seguras do Instagram, barra de progresso fina e cartão final com a marca.
import { Audio, Video } from "@remotion/media";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, Img, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { duckVolume, SAFE, speechMs, TRANSITION_FRAMES, voiceWindows, type CharacterWindow, type NarrationWindow, type VoiceWindow } from "../../../convex/lib/reel";
import { drawableCharacter, type ReelInputProps } from "../../../convex/lib/render";
import { fitLines, hookFontSize, keywordIndex, monogram, reelTheme, withAlpha, type ReelTheme } from "../../../convex/lib/reelStyle";
import { CharacterLayer, CtaCharacter } from "./character-layer";
import { ensureBrandFonts } from "../brand/fonts";
import { ReelFontsContext, reelFontsOf, useReelFonts } from "./fonts";
import { Karaoke } from "./karaoke";
import { lookCtaInk, LookCtaBackdrop, LookFinish, LookHook } from "./look-layer";
import { reelTimeline, type ReelTake } from "./timeline";

export type ReelProps = ReelInputProps;

type Enter = "corte" | "zoom" | "deslize" | "chicote" | "afasta";
const ENTERS: Enter[] = ["zoom", "deslize", "chicote", "afasta"];
/** Tratamento de cor leve (comida mais apetitosa sem ficar "filtro de app"). */
const GRADE = "contrast(1.07) saturate(1.14) brightness(1.02)";

/**
 * Trecho do vídeo com a "cauda" da transição (o próximo corte entra por cima): a cauda vem ANTES do
 * início pedido quando dá (nunca lê além do fim do arquivo, que pode ser o fim do corte); só em corte
 * que começa no 0 ela vai depois do fim.
 */
function videoWindow(take: ReelTake, fps: number, tail: number): { from: number; to: number } {
  const from = Math.round(take.start * fps);
  const to = Math.round(take.end * fps);
  if (!tail) return { from, to };
  return from >= tail ? { from: from - tail, to } : { from, to: to + tail };
}

function TakeMedia({
  take,
  index,
  frames,
  enter,
  tail,
  from,
  voices,
}: {
  take: ReelTake;
  index: number;
  frames: number;
  enter: Enter;
  tail: number;
  /** Início do corte no Reel e trechos com voz: o som do vídeo abaixa enquanto alguém fala. */
  from: number;
  voices: VoiceWindow[];
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const s = spring({ frame, fps, config: { damping: 18, stiffness: 190, mass: 0.7 } });
  let transform = "";
  let opacity = 1;
  let filter = GRADE;
  if (enter === "zoom") {
    transform = `scale(${1.32 - 0.32 * s})`;
    opacity = interpolate(frame, [0, 4], [0, 1], { extrapolateRight: "clamp" });
  } else if (enter === "afasta") {
    transform = `scale(${0.82 + 0.18 * s})`;
    opacity = interpolate(frame, [0, 3], [0, 1], { extrapolateRight: "clamp" });
  } else if (enter === "deslize") {
    transform = `translateY(${(1 - s) * height}px)`;
  } else if (enter === "chicote") {
    const w = spring({ frame, fps, config: { damping: 22, stiffness: 320, mass: 0.6 } });
    transform = `translateX(${(1 - w) * width}px)`;
    const blur = interpolate(frame, [0, 6], [16, 0], { extrapolateRight: "clamp" });
    if (blur > 0.5) filter = `${GRADE} blur(${blur}px)`;
  }
  // Movimento contínuo nas fotos (aproxima/afasta alternado com leve deriva) — nunca parado.
  const p = frame / Math.max(1, frames);
  const zoom = index % 2 === 0 ? 1.04 + 0.1 * p : 1.14 - 0.1 * p;
  const drift = (index % 3 === 0 ? -1 : 1) * 14 * p;
  const fill = { width: "100%", height: "100%", objectFit: "cover" as const };
  const win = videoWindow(take, fps, tail);
  return (
    <AbsoluteFill style={{ opacity, transform, filter, overflow: "hidden" }}>
      {take.kind === "video" ? (
        <Video
          src={take.src}
          trimBefore={win.from}
          trimAfter={win.to}
          objectFit="cover"
          // Som original do corte (chapa, salão) só no tempo do próprio corte: na sobreposição da
          // transição quem soa é o próximo, sem dois áudios ao mesmo tempo. Com voz, abaixa (ducking).
          volume={(f) => (f < frames ? duckVolume(from + f, voices) : 0)}
          // Corte esticado para caber a fala: o trecho volta do começo em vez de acabar antes do corte.
          loop={frames > win.to - win.from}
          style={fill}
        />
      ) : (
        <Img src={take.src} style={{ ...fill, transform: `scale(${zoom}) translateX(${drift}px)` }} />
      )}
    </AbsoluteFill>
  );
}

/** Clarão curto no corte de zoom (dá "batida" na troca). */
function Flash() {
  const frame = useCurrentFrame();
  const o = interpolate(frame, [0, 5], [0.32, 0], { extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ backgroundColor: "#ffffff", opacity: o }} />;
}

/** Gancho sem personagem: palavras "batem" uma a uma (≤ 0,5 s), palavra-chave no marca-texto da marca. */
function HookTitle({ text, theme, frames }: { text: string; theme: ReelTheme; frames: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fonts = useReelFonts();
  const size = hookFontSize(text);
  const lines = fitLines(text, size >= 112 ? 11 : size >= 96 ? 14 : 17);
  const key = keywordIndex(text);
  const exit = interpolate(frame, [frames - 8, frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const total = lines.flat().length;
  // Atraso entre palavras encolhe com frases longas: tudo na tela antes de ~0,6 s (capa em 1,2 s).
  const step = Math.min(3, 14 / Math.max(1, total));
  let index = 0;
  return (
    <AbsoluteFill style={{ alignItems: "center", padding: `${SAFE.top + 70}px ${SAFE.side}px 0`, opacity: exit }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: size * 0.06, transform: `translateY(${(1 - exit) * -40}px)` }}>
        {lines.map((words, li) => (
          <div key={li} style={{ display: "flex", gap: size * 0.22, justifyContent: "center" }}>
            {words.map((word) => {
              const i = index++;
              const s = spring({ frame: frame - i * step, fps, config: { damping: 12, stiffness: 260, mass: 0.55 } });
              const isKey = i === key;
              return (
                <span
                  key={i}
                  style={{
                    display: "inline-block",
                    fontFamily: fonts.impact,
                    fontWeight: 800,
                    fontSize: size,
                    lineHeight: 1,
                    letterSpacing: "-0.03em",
                    color: isKey ? theme.onAccent : "#ffffff",
                    background: isKey ? theme.accent : "transparent",
                    padding: isKey ? `${size * 0.02}px ${size * 0.14}px ${size * 0.08}px` : `${size * 0.02}px 0 ${size * 0.08}px`,
                    borderRadius: size * 0.14,
                    transform: `translateY(${(1 - s) * 70}px) scale(${1.35 - 0.35 * s}) rotate(${isKey ? -2 : 0}deg)`,
                    opacity: Math.min(1, s * 2),
                    textShadow: isKey ? "none" : "0 4px 0 rgba(0,0,0,0.3), 0 10px 34px rgba(0,0,0,0.6)",
                    boxShadow: isKey ? "0 14px 36px rgba(0,0,0,0.4)" : "none",
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
}

/** Texto do corte: karaokê na parte de baixo (ou no alto, quando o personagem está no canto). */
function TakeCaption({
  text,
  theme,
  frames,
  top,
  voice,
}: {
  text: string;
  theme: ReelTheme;
  frames: number;
  top: boolean;
  /** (V1) Narração deste texto (quadros relativos ao início da legenda): o marca-texto segue a voz. */
  voice?: { delay: number; frames: number };
}) {
  const frame = useCurrentFrame();
  const exit = interpolate(frame, [frames - 6, frames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const speech = voice ? voice.frames : Math.min(Math.round(frames * 0.75), Math.round((speechMs({ text }) / 1000) * 30 * 1.1));
  return (
    <AbsoluteFill
      style={{
        justifyContent: top ? "flex-start" : "flex-end",
        alignItems: "center",
        padding: top ? `${SAFE.top + 60}px ${SAFE.side}px 0` : `0 ${SAFE.side}px ${SAFE.bottom + 150}px`,
        opacity: exit,
      }}
    >
      <Karaoke text={text} theme={theme} speechFrames={speech} delay={voice ? voice.delay : 2} fontSize={text.length > 38 ? 64 : 74} maxChars={text.length > 38 ? 22 : 18} />
    </AbsoluteFill>
  );
}

function QrCode({ url, size }: { url: string; size: number }) {
  const qr = useMemo(() => {
    try {
      return QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
    } catch {
      return null;
    }
  }, [url]);
  if (!qr) return null;
  const n = qr.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.data[y * n + x]) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} style={{ display: "block" }}>
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#ffffff" />
      <path d={d} fill="#111111" />
    </svg>
  );
}

/** Cartão final: marca, chamada clara num botão na cor da marca, @ e QR opcional; personagem ao lado. */
function CtaCard({
  props,
  theme,
  bgImage,
  ctaLine,
}: {
  props: ReelProps;
  theme: ReelTheme;
  bgImage?: string;
  ctaLine: CharacterWindow | null;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fonts = useReelFonts();
  const [logoOk, setLogoOk] = useState(true);
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 150 } });
  const late = (d: number) => spring({ frame: frame - d, fps, config: { damping: 14, stiffness: 170 } });
  const btn = late(6);
  const pulse = 1 + 0.025 * Math.max(0, Math.sin(((frame - 18) / fps) * Math.PI * 2.2)) * Math.min(1, Math.max(0, (frame - 18) / 6));
  const name = props.brandName?.trim();
  const local = ctaLine;
  const showChar = Boolean(local && props.character);
  // (E2) Estilo: o cartão usa o fundo do estilo; sobre a cor da marca, botão e selo invertem (contraste).
  const look = props.look && props.look !== "classico" ? props.look : null;
  const ink = look ? lookCtaInk(look, props.brandColor) : { text: "#ffffff", muted: withAlpha("#ffffff", 0.8) };
  const onBrandBg = look === "recorte" || look === "bloco";
  const btnBg = onBrandBg ? ink.text : theme.accent;
  const btnInk = onBrandBg ? theme.accent : theme.onAccent;
  return (
    <AbsoluteFill style={{ opacity: interpolate(frame, [0, 5], [0, 1], { extrapolateRight: "clamp" }) }}>
      {look ? (
        <LookCtaBackdrop look={look} accent={props.brandColor} brandName={name} cta={props.cta} />
      ) : (
        <>
          {bgImage ? (
            <Img src={bgImage} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(40px) saturate(1.3)", transform: "scale(1.25)" }} />
          ) : null}
          <AbsoluteFill
            style={{
              background: `linear-gradient(170deg, ${withAlpha(theme.deep, 0.7)} 0%, ${withAlpha(theme.ink, 0.82)} 55%, ${withAlpha(theme.ink, 0.95)} 100%)`,
            }}
          />
          <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 30%, ${withAlpha(theme.accent, 0.35)}, rgba(0,0,0,0) 60%)` }} />
        </>
      )}
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", padding: `${SAFE.top}px ${SAFE.side}px ${SAFE.bottom}px` }}>
        {/* Marca */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", transform: `translateY(${(1 - enter) * -50}px)`, opacity: enter }}>
          <div
            style={{
              width: 170,
              height: 170,
              borderRadius: "50%",
              background: btnBg,
              color: btnInk,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: fonts.display,
              fontWeight: 800,
              fontSize: 76,
              boxShadow: `0 0 0 10px ${withAlpha("#ffffff", 0.14)}, 0 18px 40px rgba(0,0,0,0.4)`,
              ...(props.logoUrl && logoOk && { background: "#ffffff", overflow: "hidden" }),
            }}
          >
            {/* (S2) Logo da casa no selo; se não carregar, volta o monograma (o vídeo nunca quebra por ela). */}
            {props.logoUrl && logoOk ? (
              <Img src={props.logoUrl} onError={() => setLogoOk(false)} style={{ width: "78%", height: "78%", objectFit: "contain" }} />
            ) : (
              monogram(name || props.handle?.replace(/^@/, "") || "•")
            )}
          </div>
          {(name || props.handle) && (
            <div
              style={{
                marginTop: 30,
                fontFamily: fonts.display,
                fontWeight: 700,
                fontSize: (name || props.handle || "").length > 20 ? 60 : 76,
                color: ink.text,
                textAlign: "center",
                lineHeight: 1.05,
                textShadow: look ? undefined : "0 6px 24px rgba(0,0,0,0.4)",
              }}
            >
              {name || props.handle}
            </div>
          )}
          {name && props.handle && (
            <div style={{ marginTop: 14, fontFamily: fonts.sans, fontWeight: 600, fontSize: 38, color: ink.muted }}>{props.handle}</div>
          )}
        </div>
        {/* Fala do personagem */}
        {showChar && local && (
          <Sequence from={local.from} layout="none">
            <div style={{ marginTop: 70, width: "100%" }}>
              <Karaoke text={local.line.text} theme={theme} speechFrames={local.frames} fontSize={60} maxChars={20} ink={look ? ink.text : undefined} />
            </div>
          </Sequence>
        )}
        {/* Personagem + botão */}
        <div style={{ marginTop: showChar ? 36 : 90, display: "flex", alignItems: "center", gap: 28 }}>
          {showChar && local && props.character && (
            <Sequence from={local.from} layout="none">
              <CtaCharacter win={local} character={props.character} theme={theme} size={280} />
            </Sequence>
          )}
          <div
            style={{
              transform: `translateY(${(1 - btn) * 90}px) scale(${(0.85 + 0.15 * btn) * pulse})`,
              opacity: Math.min(1, btn * 1.5),
              background: btnBg,
              color: btnInk,
              fontFamily: fonts.impact,
              fontWeight: 800,
              fontSize: props.cta.length > 22 ? 56 : 68,
              lineHeight: 1.05,
              maxWidth: showChar ? 560 : 900,
              textAlign: "center",
              padding: "30px 52px 34px",
              borderRadius: 999,
              boxShadow: look ? "0 10px 0 rgba(0,0,0,0.25)" : `0 22px 50px ${withAlpha(theme.accent, 0.45)}, 0 8px 20px rgba(0,0,0,0.35)`,
            }}
          >
            {props.cta}
          </div>
        </div>
        {props.ctaUrl && (
          <div
            style={{
              marginTop: 44,
              display: "flex",
              alignItems: "center",
              gap: 24,
              background: withAlpha("#ffffff", 0.1),
              borderRadius: 28,
              padding: 16,
              opacity: late(14),
            }}
          >
            <div style={{ borderRadius: 16, overflow: "hidden" }}>
              <QrCode url={props.ctaUrl} size={showChar ? 170 : 210} />
            </div>
            <div style={{ fontFamily: fonts.sans, fontWeight: 600, fontSize: 32, color: ink.text, lineHeight: 1.2, paddingRight: 12 }}>
              Aponte a<br />câmera
            </div>
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

function ProgressBar({ total, theme }: { total: number; theme: ReelTheme }) {
  const frame = useCurrentFrame();
  const { width } = useVideoConfig();
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 0, top: 0, width, height: 7, background: withAlpha("#ffffff", 0.18) }} />
      <div style={{ position: "absolute", left: 0, top: 0, width: (width * (frame + 1)) / total, height: 7, background: theme.accent }} />
    </AbsoluteFill>
  );
}

/** (S2) Espera as fontes da casa antes do primeiro quadro (preview, MP4 no navegador e servidor). */
function useBrandFontsReady(fonts: ReelProps["brandFonts"]) {
  const key = fonts ? `${fonts.heading}|${fonts.body}` : "";
  const [handle] = useState(() => (key ? delayRender("Carregando as fontes da casa") : null));
  useEffect(() => {
    if (handle === null) return;
    ensureBrandFonts(fonts).finally(() => continueRender(handle));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, key]);
}

export function ReelComposition(input: ReelProps) {
  useBrandFontsReady(input.brandFonts);
  const reelFonts = useMemo(() => reelFontsOf(input.brandFonts), [input.brandFonts]);
  // Personagem sem 3D e sem miniatura não aparece (nada de letra no lugar do rosto).
  const props: ReelProps = { ...input, character: drawableCharacter(input.character) };
  const { takes, hook } = props;
  const { fps } = useVideoConfig();
  const theme = reelTheme(props.brandColor);
  const look = props.look && props.look !== "classico" ? props.look : null;
  const tl = reelTimeline(props, fps);
  const images = takes.filter((t) => t.kind === "image").map((t) => t.src);
  const firstImage = takes[0]?.kind === "image" ? takes[0].src : images[0];
  const lastImage = images[images.length - 1];
  const charHook = props.character ? tl.hook : null;
  const pipTakes = new Set(tl.pips.map((p) => p.takeIndex));
  const takesEnd = tl.cta.from;
  const voices = voiceWindows(tl);
  const narration = props.narration ?? [];
  const takeVoice = new Map<number, NarrationWindow>(tl.narration.filter((w) => w.slot === "corte" && w.takeIndex !== undefined).map((w) => [w.takeIndex!, w]));
  return (
    <ReelFontsContext.Provider value={reelFonts}>
    <AbsoluteFill style={{ backgroundColor: theme.ink }}>
      {tl.items.map((it, i) => {
        const enter: Enter = i === 0 ? "corte" : ENTERS[(i - 1) % ENTERS.length];
        // Cada corte fica um pouco além do fim: o próximo entra por cima dele (sem fundo preto na troca).
        const tail = i < tl.items.length - 1 || tl.cta.frames ? TRANSITION_FRAMES : 0;
        return (
          <Sequence key={i} from={it.from} durationInFrames={it.frames + tail} premountFor={fps}>
            <TakeMedia take={takes[i]} index={i} frames={it.frames} enter={enter} tail={tail} from={it.from} voices={voices} />
            {enter === "zoom" && <Flash />}
          </Sequence>
        );
      })}
      {/* Vinheta + degradês: profundidade e texto legível em qualquer foto. */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.42) 100%)" }} />
      <AbsoluteFill
        style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.5) 0%, rgba(0,0,0,0) 32%, rgba(0,0,0,0) 52%, rgba(0,0,0,0.62) 100%)" }}
      />
      {look && <LookFinish look={look} />}
      {tl.items.map((it, i) => {
        const text = takes[i].overlay.trim();
        if (!text) return null;
        // No 1º corte com o personagem falando o gancho, a legenda do corte entra depois da fala.
        const offset = i === 0 && charHook ? charHook.frames + 6 : 4;
        const frames = it.frames - offset;
        if (frames < 12) return null;
        const w = takeVoice.get(i);
        const voice = w ? { delay: w.from - (it.from + offset), frames: w.frames } : undefined;
        return (
          <Sequence key={`o${i}`} from={it.from + offset} durationInFrames={frames}>
            <TakeCaption text={text} theme={theme} frames={frames} top={pipTakes.has(i)} voice={voice} />
          </Sequence>
        );
      })}
      {hook.trim() && !charHook && tl.items[0] && (
        <Sequence from={0} durationInFrames={Math.min(tl.items[0].frames + Math.round(fps * 0.5), takesEnd)}>
          {look ? (
            // (E2) Gancho como a capa desenhada do estilo, com o 1º corte na moldura.
            <LookHook look={look} hook={hook.trim()} take={takes[0]} brandName={props.brandName} accent={props.brandColor} frames={Math.min(tl.items[0].frames + Math.round(fps * 0.5), takesEnd)} />
          ) : (
            <HookTitle text={hook.trim()} theme={theme} frames={Math.min(tl.items[0].frames + Math.round(fps * 0.5), takesEnd)} />
          )}
        </Sequence>
      )}
      {props.character && (
        <CharacterLayer character={props.character} theme={theme} hook={charHook} pips={tl.pips} firstImage={firstImage} />
      )}
      {tl.cta.frames > 0 && (
        <Sequence from={tl.cta.from} durationInFrames={tl.cta.frames}>
          <CtaCard
            props={props}
            theme={theme}
            bgImage={lastImage}
            ctaLine={tl.ctaLine ? { ...tl.ctaLine, from: tl.ctaLine.from - tl.cta.from } : null}
          />
        </Sequence>
      )}
      {/* (V1) Narração contínua: a voz lê a tela quando o personagem não fala (em fila, sem sobrepor). */}
      {tl.narration.map((w) => {
        const block = narration[w.blockIndex];
        if (!block?.audioUrl) return null;
        return (
          <Sequence key={`n${w.blockIndex}`} from={w.from} durationInFrames={w.frames + 2} layout="none">
            <Audio src={block.audioUrl} />
          </Sequence>
        );
      })}
      <ProgressBar total={tl.total} theme={theme} />
    </AbsoluteFill>
    </ReelFontsContext.Provider>
  );
}
