"use client";

// Estilo visual no Reel (E2): o gancho vira a CAPA desenhada do estilo (a mesma cena do carrossel,
// convex/lib/looks) com a mídia do 1º corte na moldura, título palavra a palavra e rabiscos que se
// desenham; depois a capa sobe e o vídeo segue em tela cheia com o acabamento (grão) do estilo; o cartão
// final usa o fundo do estilo. A cena 4:5 cabe na zona segura do Instagram (1080×1320 a partir de 220 px).
//
// Só primitivas que o render no navegador desenha: div com fundo/borda/sombra/raio, transform, opacity,
// <Img>, SVG simples (path, text) e filtros CSS comuns. Nada de mix-blend, máscara ou clip-path.
import { Video } from "@remotion/media";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { AbsoluteFill, continueRender, delayRender, Img, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  balancedFor,
  INK,
  lookPalette,
  lookScene,
  lookSlots,
  lookTextFx,
  type Face,
  type LookId,
  type Mark,
  type Slot,
} from "../../../convex/lib/looks";
import { LOOK_FAMILIES } from "../looks/fonts";
import { duotone, textureCanvas, textureUrl } from "../looks/textures";
import { useReelFonts, type ReelFonts } from "./fonts";
import type { ReelTake } from "./timeline";

/** A capa 4:5 centrada no 9:16: é exatamente o recorte que o Instagram mostra na grade do perfil, e o
 *  título cai acima da zona da legenda/botões (SAFE.bottom). */
const CARD_H = 1350;
const CARD_TOP = (1920 - CARD_H) / 2;

/** Família do texto do estilo; com Identidade da Casa (S2), título/impacto e texto seguem as fontes da casa. */
export const faceCss = (face: Face, fonts: ReelFonts) =>
  face === "display" ? fonts.display : face === "sans" ? fonts.sans : face === "impact" ? fonts.impact : LOOK_FAMILIES[face];

const shadowCss = (s?: { dx: number; dy: number; blur: number; color: string }) => (s ? `${s.dx}px ${s.dy}px ${s.blur}px ${s.color}` : undefined);

/** Foto do corte em duas cores (só imagem; vídeo cai no P&B). Segura o quadro até o duotone ficar pronto. */
function useDuotone(src: string | undefined, dark: string, light: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const [handle] = useState(() => (src ? delayRender("Duotone da foto do estilo") : null));
  useEffect(() => {
    if (!src || handle === null) return;
    let alive = true;
    fetch(src, { mode: "cors" })
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
      .then((bmp) => {
        const c = document.createElement("canvas");
        c.width = bmp.width;
        c.height = bmp.height;
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        if (alive) setUrl(duotone(c, dark, light).toDataURL("image/jpeg", 0.9));
      })
      .catch(() => undefined)
      .finally(() => continueRender(handle));
    return () => {
      alive = false;
    };
  }, [src, dark, light, handle]);
  return url;
}

function TakeInFrame({ take, filter }: { take: ReelTake; filter?: Extract<Mark, { t: "photo" }>["filter"] }) {
  const frame = useCurrentFrame();
  const duo = useDuotone(filter?.kind === "duotone" && take.kind === "image" ? take.src : undefined, filter?.kind === "duotone" ? filter.dark : "", filter?.kind === "duotone" ? filter.light : "");
  const fill: CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };
  const css = filter ? (duo ? undefined : "grayscale(1) contrast(1.15)") : "contrast(1.07) saturate(1.14) brightness(1.02)";
  if (take.kind === "video")
    return <Video src={take.src} trimBefore={Math.round(take.start * 30)} volume={0} objectFit="cover" style={{ ...fill, filter: css }} />;
  return <Img src={duo ?? take.src} style={{ ...fill, filter: css, transform: `scale(${1.04 + frame * 0.0012})` }} />;
}

function Tex({ m, full }: { m: Extract<Mark, { t: "tex" }>; full: boolean }) {
  // `full`: a textura cobre o vídeo inteiro (de cima a baixo), não só a capa.
  const y = full ? -CARD_TOP : m.y;
  const h = full ? 1920 : m.h;
  const { tile } = textureCanvas(m.tex, m.w, h, m.color, m.seed);
  const src = textureUrl(m.tex, m.w, h, m.color, m.seed);
  if (!tile) return <Img src={src} style={{ position: "absolute", left: m.x, top: y, width: m.w, height: h, opacity: m.alpha }} />;
  const tiles: ReactNode[] = [];
  for (let ty = 0; ty < h; ty += 512) for (let tx = 0; tx < m.w; tx += 512) tiles.push(<Img key={`${tx}:${ty}`} src={src} style={{ position: "absolute", left: m.x + tx, top: y + ty, width: 512, height: 512, opacity: m.alpha }} />);
  return <>{tiles}</>;
}

const toD = (pts: number[], closed?: boolean) => {
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 2; i < pts.length; i += 2) d += `L${pts[i].toFixed(1)} ${pts[i + 1].toFixed(1)}`;
  return closed ? `${d}Z` : d;
};

/** Marcas do estilo em HTML/SVG. `drawAt(ordem)` dá o progresso (0–1) do traço animado. */
export function LookMarksHtml({ marks, take, drawAt, W, H }: { marks: Mark[]; take?: ReelTake; drawAt: (order: number) => number; W: number; H: number }) {
  const fonts = useReelFonts();
  return (
    <>
      {marks.map((m, i) => {
        // Fundo de largura inteira encostado na borda da capa continua até a borda do vídeo.
        const wide = (m.t === "rect" || m.t === "tex") && m.x <= 0 && m.w >= W;
        const full = wide && m.y <= 0 && m.h >= H;
        const toTop = wide && m.y <= 0;
        const toBottom = wide && m.y + m.h >= H - 1;
        switch (m.t) {
          case "rect":
            if (m.h === 0)
              return (
                <svg key={i} width={W} height={H} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }}>
                  <path d={`M${m.x} ${m.y}H${m.x + m.w}`} stroke={m.stroke} strokeWidth={m.sw} strokeDasharray={m.dash?.join(" ")} />
                </svg>
              );
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: m.x,
                  top: toTop ? -CARD_TOP : m.y,
                  width: m.w,
                  height: (toTop ? CARD_TOP + m.y : 0) + m.h + (toBottom ? CARD_TOP : 0),
                  background: m.fill,
                  border: m.stroke ? `${m.sw}px solid ${m.stroke}` : undefined,
                  boxSizing: "border-box",
                  borderRadius: m.r,
                  opacity: m.opacity ?? 1,
                  transform: m.rot ? `rotate(${m.rot}deg)` : undefined,
                  boxShadow: shadowCss(m.shadow),
                }}
              />
            );
          case "tex":
            return <Tex key={i} m={m} full={full} />;
          case "path": {
            const p = m.draw ? drawAt(m.draw) : 1;
            if (p <= 0) return null;
            const filled = Boolean(m.fill);
            return (
              <svg
                key={i}
                width={W}
                height={H}
                style={{ position: "absolute", left: 0, top: 0, overflow: "visible", opacity: m.opacity ?? 1, filter: m.shadow ? `drop-shadow(${shadowCss(m.shadow)})` : undefined }}
              >
                <path
                  d={toD(m.pts, m.closed)}
                  fill={m.fill ?? "none"}
                  stroke={m.stroke}
                  strokeWidth={m.sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={!filled && m.draw ? "1 1" : m.dash?.join(" ")}
                  pathLength={!filled && m.draw ? 1 : undefined}
                  strokeDashoffset={!filled && m.draw ? 1 - p : undefined}
                  style={filled && m.draw ? { transformBox: "fill-box", transformOrigin: "center", transform: `scale(${p})` } : undefined}
                />
              </svg>
            );
          }
          case "label":
            return m.stroke ? (
              <svg key={i} width={W} height={H} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", opacity: m.opacity ?? 1 }}>
                <text x={m.x} y={m.y + m.size * 0.86} fontFamily={faceCss(m.face, fonts)} fontWeight={m.weight} fontSize={m.size} fill="none" stroke={m.color} strokeWidth={m.stroke}>
                  {m.text}
                </text>
              </svg>
            ) : (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: m.x,
                  top: m.y,
                  width: m.w,
                  fontFamily: faceCss(m.face, fonts),
                  fontWeight: m.weight,
                  fontSize: m.size,
                  lineHeight: 1,
                  letterSpacing: `${m.spacing ?? 0}em`,
                  color: m.color,
                  textAlign: m.align,
                  whiteSpace: "nowrap",
                  opacity: m.opacity ?? 1,
                }}
              >
                {m.text}
              </div>
            );
          case "photo": {
            const b = m.border?.w ?? 0;
            const circle = m.shape === "circle";
            return (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: m.x,
                  top: m.y,
                  width: m.w,
                  height: m.h,
                  transform: m.rot ? `rotate(${m.rot}deg)` : undefined,
                  borderRadius: circle ? "50%" : m.r,
                  overflow: "hidden",
                  boxShadow: [b ? `0 0 0 ${b}px ${m.border!.color}` : "", m.shadow ? `${m.shadow.dx}px ${m.shadow.dy}px ${m.shadow.blur}px ${b}px ${m.shadow.color}` : ""]
                    .filter(Boolean)
                    .join(", ") || undefined,
                  background: "#222",
                }}
              >
                {take && <TakeInFrame take={take} filter={m.filter} />}
              </div>
            );
          }
        }
      })}
    </>
  );
}

/** Título do estilo palavra a palavra, na posição e tipografia do slot (capa do estilo). */
function LookTitle({ text, slot, look, accent, W, H, delay = 3 }: { text: string; slot: Slot; look: LookId; accent?: string; W: number; H: number; delay?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fonts = useReelFonts();
  const size = slot.size * W;
  const shown = slot.upper ? text.toLocaleUpperCase("pt-BR") : text;
  const lines = balancedFor(shown, slot.size, slot.maxWidth, slot.face, slot.upper).split("\n");
  const fx = lookTextFx({ id: look, accent }, "titulo");
  const total = lines.join(" ").split(" ").length;
  const step = Math.min(3, 14 / Math.max(1, total));
  let index = 0;
  const lineH = size * 1.12;
  const boxW = slot.maxWidth * W;
  return (
    <div
      style={{
        position: "absolute",
        left: slot.x * W - boxW / 2,
        top: slot.y * H - (lines.length * lineH) / 2,
        width: boxW,
        transform: slot.rotation ? `rotate(${slot.rotation}deg)` : undefined,
        display: "flex",
        flexDirection: "column",
        alignItems: slot.align === "center" ? "center" : slot.align === "right" ? "flex-end" : "flex-start",
      }}
    >
      {lines.map((line, li) => (
        <div key={li} style={{ display: "flex", gap: size * 0.24, height: lineH, alignItems: "center" }}>
          {line.split(" ").map((word) => {
            const i = index++;
            const s = spring({ frame: frame - delay - i * step, fps, config: { damping: 13, stiffness: 240, mass: 0.6 } });
            return (
              <span
                key={i}
                style={{
                  display: "inline-block",
                  fontFamily: faceCss(slot.face, fonts),
                  fontWeight: slot.weight,
                  fontSize: size,
                  lineHeight: 1,
                  letterSpacing: slot.face === "impact" ? "-0.02em" : slot.face === "display" ? "-0.01em" : undefined,
                  color: slot.color,
                  opacity: Math.min(1, s * 2),
                  transform: `translateY(${(1 - s) * 50}px)`,
                  textShadow: fx?.kind === "registro" ? `${fx.dx * W}px ${fx.dy * W}px 0 ${fx.color}` : undefined,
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

/** Fundo além da zona segura: continua a cor do estilo (Bloco: a metade de baixo é o bloco escuro). */
const outerBg = (look: LookId, bg: string) => (look === "bloco" ? `linear-gradient(180deg, ${bg} 0%, ${bg} 50%, ${INK} 50%, ${INK} 100%)` : bg);

/** Capa do estilo no gancho do Reel: entra pronta (o 1º quadro já é a capa) e sobe no fim. */
export function LookHook({ look, hook, take, brandName, accent, frames }: { look: LookId; hook: string; take?: ReelTake; brandName?: string; accent?: string; frames: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const W = 1080;
  const H = CARD_H;
  const p = lookPalette(look, accent);
  const slot = lookSlots(look, "capa", p, hook).titulo;
  const lines = slot ? balancedFor(hook, slot.size, slot.maxWidth, slot.face, slot.upper).split("\n").length : 1;
  const titleBox = slot ? { y: slot.y * H, h: lines * slot.size * W * 1.12 } : undefined;
  const scene = lookScene({ look: { id: look, part: "capa", n: 1, ...(accent && { accent }), ...(brandName && { brand: brandName }) }, W, H, title: hook, titleBox, hasPhoto: Boolean(take) });
  // Rabiscos se desenham um depois do outro a partir de ~0,4 s.
  const drawAt = (order: number) => interpolate(frame, [6 + order * 4, 16 + order * 4], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const exit = spring({ frame: frame - (frames - 10), fps, config: { damping: 20, stiffness: 160 } });
  return (
    <AbsoluteFill style={{ transform: `translateY(${-exit * 1920}px)`, background: outerBg(look, p.bg) }}>
      <div style={{ position: "absolute", left: 0, top: CARD_TOP, width: W, height: H }}>
        <LookMarksHtml marks={scene.under} take={take} drawAt={drawAt} W={W} H={H} />
        {slot && <LookTitle text={hook} slot={slot} look={look} accent={accent} W={W} H={H} />}
        <LookMarksHtml marks={scene.over} drawAt={drawAt} W={W} H={H} />
      </div>
    </AbsoluteFill>
  );
}

/** Acabamento do estilo por cima do vídeo inteiro: grão leve (filme/papel) nas texturas de impressão. */
export function LookFinish({ look }: { look: LookId }) {
  if (look === "classico") return null;
  const alpha = look === "risografia" ? 0.16 : look === "colagem" || look === "quadro" ? 0.1 : 0.06;
  const m: Extract<Mark, { t: "tex" }> = { t: "tex", tex: "grao", x: 0, y: -CARD_TOP, w: 1080, h: 1920, color: look === "quadro" ? "#ffffff" : "#1a120a", alpha, seed: 11 };
  return (
    <AbsoluteFill>
      <Tex m={{ ...m, y: 0 }} full={false} />
    </AbsoluteFill>
  );
}

/** Fundo do cartão final no estilo (a cena "cta", sem foto) + cores do texto por cima. */
export function LookCtaBackdrop({ look, accent, brandName, cta }: { look: LookId; accent?: string; brandName?: string; cta: string }) {
  const W = 1080;
  const H = CARD_H;
  const p = lookPalette(look, accent);
  const scene = lookScene({ look: { id: look, part: "cta", n: 1, ...(accent && { accent }), ...(brandName && { brand: brandName }) }, W, H, title: cta, titleBox: { y: 0.52 * H, h: 0.3 * H }, hasPhoto: false });
  // Tira as marcas que disputam com o conteúdo do cartão (fios e rabiscos no meio): fica o "papel".
  // Fica o "papel": fundos, molduras grandes e texturas; fios, rótulos e rabiscos disputariam com o cartão.
  const keep = scene.under.filter(
    (m) =>
      (m.t === "rect" && !(look === "bloco" && m.fill === INK) && m.w >= 0.5 * W && m.h >= 0.3 * H) ||
      m.t === "tex" ||
      (m.t === "path" && m.closed && !m.draw && look !== "colagem"),
  );
  return (
    <AbsoluteFill style={{ background: look === "bloco" ? p.bg : outerBg(look, p.bg) }}>
      <div style={{ position: "absolute", left: 0, top: CARD_TOP, width: W, height: H }}>
        <LookMarksHtml marks={keep} drawAt={() => 1} W={W} H={H} />
      </div>
    </AbsoluteFill>
  );
}

/** Cores do cartão final sobre o fundo do estilo (texto principal e secundário). */
export function lookCtaInk(look: LookId, accent?: string): { text: string; muted: string } {
  const p = lookPalette(look, accent);
  // Bloco: o cartão fica no bloco de cima (cor da marca); comanda: sobre o papel; os outros, a superfície.
  const text = look === "bloco" ? p.onAccent : p.text;
  return { text, muted: text };
}
