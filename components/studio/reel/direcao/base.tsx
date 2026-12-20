// Peças comuns dos estilos: o palco, o tempo da cena, a foto recortada em torno do assunto e o grão.
// Só o que o render no navegador também desenha: div, transform, opacity, overflow, filtro simples, SVG e
// clip-path de forma (polygon, path, circle, inset). Nada de máscara nem mistura de camadas.
import { Audio, Video } from "@remotion/media";
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { enquadrar, FOCO_PADRAO, type Cena, type Direcao, type Enquadramento, type Foco, type Movimento } from "../../../../convex/lib/direcao";
import type { Apoio, Entrada } from "../../../../convex/lib/movimento";
import type { Realce } from "../../../../convex/lib/realce";
import { duckVolume, type VoiceWindow } from "../../../../convex/lib/reel";
import { textureUrl } from "../../looks/textures";
import type { ReelTake } from "../timeline";
import { useSegura, type Par } from "./fontes";

export const SAI = Easing.bezier(0.16, 1, 0.3, 1);
export const VAIVEM = Easing.bezier(0.65, 0, 0.35, 1);
export const trecho = (f: number, de: number, ate: number, easing = SAI) => interpolate(f, [de, ate], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });

export type Voz = { delay: number; frames: number };
export type Caixa = { x: number; y: number; w: number; h: number };

export type Palco = { d: Direcao; par: Par; marca?: string; handle?: string; total: number; voices: VoiceWindow[] };
export const PalcoCtx = createContext<Palco | null>(null);
export const usePalco = () => useContext(PalcoCtx)!;

/** Tempo e escolhas da cena em volta de um texto. `texto` é a frase da cena: destaque e apoio valem só nela. */
export type Tempo = { from: number; frames: number; texto: string; destaques?: Realce[]; entrada?: Entrada; apoio?: Apoio };
export const TempoCtx = createContext<Tempo | null>(null);
export const useTempo = () => useContext(TempoCtx);

/** Direção nova (com movimento escolhido). A antiga sai sem nenhum enfeite, como foi feita. */
export const useVivo = () => usePalco().d.efeitos !== undefined;

/** Quadro da cena; na colagem anda de 12 em 12 por segundo, como recorte animado à mão. */
export function useQuadro() {
  const frame = useCurrentFrame();
  return usePalco().d.estilo === "colagem" ? Math.floor(frame / 2.5) * 2.5 : frame;
}

/** Leva um quadro da cena para a próxima batida da música, se ela estiver perto. */
export function naBatida(f: number, from: number, batida?: number) {
  if (!batida) return f;
  const passo = 1800 / batida;
  const alvo = Math.ceil((from + f) / passo - 0.2) * passo - from;
  return alvo - f <= 12 ? Math.round(alvo) : f;
}

/** Movimento de mola curta: passa um pouco do ponto e volta. */
export const MOLA = Easing.bezier(0.3, 1.5, 0.5, 1);

/** Uma cena pronta para o estilo desenhar. */
export type CenaProps = { take: ReelTake; cena: Cena; i: number; frames: number; from: number; texto: string; voz?: Voz };

/** Quanto a cena anterior continua por baixo enquanto a próxima entra. */
export const CAUDA = 22;

// ---------- foto ----------

const medidas = new Map<string, { w: number; h: number }>();
function useMedidas(src: string | undefined) {
  const [, avisa] = useState(0);
  const m = src ? medidas.get(src) : undefined;
  useSegura(Boolean(src) && !m, "Medindo a foto");
  useEffect(() => {
    if (!src || m) return;
    let vivo = true;
    const im = new Image();
    const fim = (w: number, h: number) => {
      medidas.set(src, { w, h });
      if (vivo) avisa((n) => n + 1);
    };
    im.onload = () => fim(im.naturalWidth || 1080, im.naturalHeight || 1920);
    im.onerror = () => fim(1080, 1920);
    im.src = src;
    return () => {
      vivo = false;
    };
  }, [src, m]);
  return m;
}

export type FotoProps = {
  take: ReelTake;
  caixa: Caixa;
  foco?: Foco;
  modo: Enquadramento;
  mov?: Movimento;
  frames: number;
  /** Força do movimento (0,08 = 8% de zoom na cena). */
  forca?: number;
  filtro?: string;
  from?: number;
  /** Som do vídeo: só uma janela por cena toca. */
  som?: boolean;
  desvio?: { x: number; y: number };
  estilo?: CSSProperties;
  rampa?: boolean;
  /** Direção nova: a foto chega junto com a cena (de baixo, ou abrindo de um lado). */
  entra?: "baixo" | "abre";
};

export function Foto({ take, caixa, foco, modo, mov = "parado", frames, forca = 0.07, filtro = "contrast(1.04) saturate(1.06)", from = 0, som = true, desvio, estilo, rampa, entra }: FotoProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { voices, d } = usePalco();
  const cena = useTempo();
  const video = take.kind === "video";
  const dim = useMedidas(video ? undefined : take.src);
  const reto = Math.max(0, frame) / Math.max(1, frames);
  // Direção nova: a câmera chega andando e vai parando, em vez de um zoom do mesmo passo o tempo todo.
  const p = d.efeitos ? 0.45 * reto + 0.55 * trecho(frame, 0, Math.max(30, frames * 0.8), Easing.out(Easing.cubic)) : reto;
  // Com música casada e bastante movimento, a foto pulsa de leve a cada dois tempos.
  const pulso = d.efeitos === "forte" && d.batida && cena ? 0.022 * Math.pow(1 - (((cena.from + frame) / (3600 / d.batida)) % 1), 5) : 0;
  const zoom = (mov === "aproxima" ? 1 + forca * p : mov === "afasta" ? 1 + forca * Math.max(0, 1 - p) : mov === "desliza" ? 1 + forca : d.efeitos ? 1 + 0.035 * p : 1) + pulso;
  const passo = mov === "desliza" ? (p - 0.5) * forca * caixa.w : 0;
  const chega = entra && d.efeitos && d.efeitos !== "calmo" ? trecho(frame, 0, 18) : 1;
  const chegando: CSSProperties | undefined = chega >= 1 ? undefined : entra === "baixo" ? { transform: `translateY(${(1 - chega) * 220}px)` } : { clipPath: `inset(0px ${((1 - chega) * 70).toFixed(2)}% 0px 0px)` };
  const moldura: CSSProperties = { position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, overflow: "hidden", background: "#1a1613", ...estilo, ...chegando };
  if (video) {
    const ini = Math.round(take.start * fps);
    const fim = Math.round(take.end * fps);
    // A cena continua CAUDA quadros por baixo da próxima: a sobra vem de antes do corte quando dá, para nunca
    // pedir quadro depois do fim do arquivo.
    const antes = ini >= CAUDA ? CAUDA : 0;
    const perto = modo === "detalhe" ? 1.9 : modo === "close" ? 1.2 : 1;
    if (rampa && antes && frames <= fim - ini && frames >= 50) return <VideoRampa take={take} moldura={moldura} caixa={caixa} ini={ini - antes} frames={frames} filtro={filtro} escala={zoom * perto} passo={passo} volume={(f) => (som && f < frames ? duckVolume(from + f, voices) : 0)} />;
    return (
      <div style={moldura}>
        <div style={{ position: "absolute", inset: 0, transform: `translateX(${passo}px) scale(${zoom * perto})`, filter: filtro }}>
          <Video
            src={take.src}
            trimBefore={ini - antes}
            trimAfter={antes ? fim : fim + CAUDA}
            loop={frames > fim - ini}
            objectFit="cover"
            volume={(f) => (som && f < frames ? duckVolume(from + f, voices) : 0)}
            style={{ width: caixa.w, height: caixa.h }}
          />
        </div>
      </div>
    );
  }
  if (!dim) return <div style={moldura} />;
  const f = foco ?? FOCO_PADRAO;
  const q = enquadrar(dim, caixa, f, modo, zoom, { x: passo + (desvio?.x ?? 0), y: desvio?.y ?? 0 });
  // Tamanho fixo e escala por transform: o zoom lento fica liso, sem pulo de pixel.
  return (
    <div style={moldura}>
      <Img
        src={take.src}
        style={{ position: "absolute", left: 0, top: 0, width: dim.w, height: dim.h, maxWidth: "none", transformOrigin: "0 0", transform: `translate(${q.x}px, ${q.y}px) scale(${q.w / dim.w})`, filter: filtro }}
      />
    </div>
  );
}

/**
 * Vídeo com velocidade variável: começa rápido e desacelera no assunto. Consome o mesmo trecho no mesmo tempo, em
 * dois pedaços de velocidade fixa; o som segue na velocidade normal, numa faixa só dele.
 */
function VideoRampa({ take, moldura, caixa, ini, frames, filtro, escala, passo, volume }: { take: ReelTake; moldura: CSSProperties; caixa: Caixa; ini: number; frames: number; filtro: string; escala: number; passo: number; volume: (f: number) => number }) {
  const total = frames;
  const n1 = Math.round(total * 0.3);
  const gasto1 = Math.round(n1 * 1.8);
  const lento = (total - gasto1) / (total - n1);
  const comum = { src: take.src, objectFit: "cover" as const, style: { width: caixa.w, height: caixa.h } };
  return (
    <div style={moldura}>
      <div style={{ position: "absolute", inset: 0, transform: `translateX(${passo}px) scale(${escala})`, filter: filtro }}>
        <Sequence durationInFrames={n1} layout="none">
          <Video {...comum} trimBefore={ini} playbackRate={1.8} muted />
        </Sequence>
        <Sequence from={n1} layout="none">
          <Video {...comum} trimBefore={ini + gasto1} playbackRate={Math.round(lento * 100) / 100} muted />
        </Sequence>
      </div>
      <Audio src={take.src} trimBefore={ini} volume={volume} />
    </div>
  );
}

/** Retângulo do assunto na tela, para o texto escolher a faixa livre. Sem medida ainda: centro. */
export function useAssunto(take: ReelTake, caixa: Caixa, foco: Foco | undefined, modo: Enquadramento) {
  const dim = useMedidas(take.kind === "video" ? undefined : take.src);
  if (!dim) return { y: caixa.y + caixa.h * 0.25, h: caixa.h * 0.4 };
  const f = foco ?? FOCO_PADRAO;
  const q = enquadrar(dim, caixa, f, modo);
  return { y: caixa.y + q.y + f.y * q.h, h: f.h * q.h };
}

/** Grão de filme ou papel, trocando de lugar a cada 2 quadros (ou parado no papel). */
export function Grao({ cor, alfa, vivo = false }: { cor: string; alfa: number; vivo?: boolean }) {
  const frame = useCurrentFrame();
  const src = textureUrl("grao", 1080, 1920, cor, 11);
  const k = vivo ? Math.floor(frame / 2) : 0;
  const dx = -((k * 167) % 512);
  const dy = -((k * 283) % 512);
  const pecas: ReactNode[] = [];
  for (let y = 0; y < 2432; y += 512) for (let x = 0; x < 1592; x += 512) pecas.push(<Img key={`${x}:${y}`} src={src} style={{ position: "absolute", left: x + dx, top: y + dy, width: 512, height: 512 }} />);
  return <AbsoluteFill style={{ opacity: alfa, overflow: "hidden" }}>{pecas}</AbsoluteFill>;
}
