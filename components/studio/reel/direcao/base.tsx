// Peças comuns dos estilos: o palco, o tempo da cena, a foto recortada em torno do assunto e o grão.
// Só o que o render no navegador também desenha: div, transform, opacity, overflow, filtro simples, SVG e
// clip-path de forma (polygon, path, circle, inset). Nada de máscara nem mistura de camadas.
import { Video } from "@remotion/media";
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { assuntoNaJanela, cabeca, enquadrar, FOCO_PADRAO, recortar, type Cena, type Direcao, type Enquadramento, type Estilo, type Foco, type Medido, type Movimento } from "../../../../convex/lib/direcao";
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

export type Palco = { d: Direcao; par: Par; marca?: string; handle?: string; total: number; voices: VoiceWindow[]; /** O que foi medido em cada foto, pelo endereço dela. */ medidos: Map<string, Medido> };
export const PalcoCtx = createContext<Palco | null>(null);
export const usePalco = () => useContext(PalcoCtx)!;

/** Tempo e escolhas da cena em volta de um texto. `texto` é a frase da cena: destaque e apoio valem só nela. */
export type Tempo = { from: number; frames: number; texto: string; destaques?: Realce[]; entrada?: Entrada; apoio?: Apoio; /** O começo do vídeo: tudo já está à vista no quadro 0 e se mexe com força logo em seguida. */ abertura?: boolean };
export const TempoCtx = createContext<Tempo | null>(null);
export const useTempo = () => useContext(TempoCtx);

/** Direção nova (com movimento escolhido). A antiga sai sem nenhum enfeite, como foi feita. */
export const useVivo = () => usePalco().d.efeitos !== undefined;

/** Quadro da cena; na colagem anda de 12 em 12 por segundo, como recorte animado à mão. */
export function useQuadro() {
  const frame = useCurrentFrame();
  const { d } = usePalco();
  return d.estilo === "colagem" && d.efeitos ? Math.floor(frame / 2.5) * 2.5 : frame;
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

/**
 * O quanto a abertura ainda está longe do lugar: 1 no quadro 0 (que já é bonito e legível, porque vira capa) e 0
 * quando assenta. Cada estilo tem o seu jeito de arrancar.
 */
function arranque(estilo: Estilo, f: number): number {
  const solta = (n: number, k = 4) => Math.pow(1 - Math.min(1, Math.max(0, f - 1) / n), k);
  switch (estilo) {
    // Cortes secos de escala, como quem bate o cartaz na parede.
    case "cartaz":
      return f < 4 ? 1 : f < 8 ? -0.35 : f < 11 ? 0.2 : 0;
    case "bastidor":
      return f < 5 ? 1 : f < 10 ? 0.35 : 0;
    case "retro": {
      const x = Math.min(1, Math.max(0, f - 1) / 20);
      return Math.pow(1 - x, 3) * Math.cos(x * Math.PI * 2.6);
    }
    case "cinema":
      return solta(34, 3);
    case "colagem":
      return solta(14, 2);
    default:
      return solta(20);
  }
}
/** Força do arranque na foto e na letra, por estilo. */
const ARRANQUE: Record<Estilo, { foto: number; letra: number; giro: number }> = {
  revista: { foto: 0.22, letra: 0.07, giro: 0 },
  cartaz: { foto: 0.3, letra: 0.1, giro: 0 },
  bastidor: { foto: 0, letra: 0.09, giro: 0 },
  cinema: { foto: 0.42, letra: -0.1, giro: 0 },
  colagem: { foto: 0.16, letra: 0.09, giro: -3 },
  vitrine: { foto: 0.3, letra: 0.08, giro: 0 },
  retro: { foto: 0.2, letra: 0.12, giro: -4 },
};
/** Arranque da abertura para quem desenha peças próprias (0 fora dela). */
export function useArranque(): number {
  const { d } = usePalco();
  const cena = useTempo();
  const frame = useQuadro();
  return cena?.abertura && d.efeitos && d.efeitos !== "calmo" ? arranque(d.estilo, frame) : 0;
}

/** Deriva da letra: chega quase do tamanho final e cresce até ele, num passo diferente do da foto. Nunca passa da caixa. */
export function useLetraViva(caixa: Caixa): CSSProperties | undefined {
  const { d } = usePalco();
  const cena = useTempo();
  const frame = useQuadro();
  const solta = useArranque();
  if (!d.efeitos || !cena) return undefined;
  const p = Math.min(1.1, Math.max(0, frame) / Math.max(1, cena.frames));
  const escala = 1 - (d.efeitos === "calmo" ? 0.012 : 0.035) * (1.1 - p);
  const a = ARRANQUE[d.estilo];
  return { transform: `scale(${(escala + a.letra * solta).toFixed(4)}) rotate(${(a.giro * solta).toFixed(3)}deg)`, transformOrigin: solta ? `${540 - caixa.x}px 50%` : "0% 50%" };
}

/** Meio da cena: quando o segundo tempo acontece. */
export const meioDaCena = (cena: Tempo | null, batida?: number) => naBatida(Math.round((cena?.frames ?? 90) * 0.5), cena?.from ?? 0, batida);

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
  /** Segundo tempo da câmera no meio da cena. Quem já corta por conta própria desliga. */
  golpe?: boolean;
  /** No meio da cena a janela se fecha este tanto em volta da foto, e o papel aparece. */
  aperta?: number;
};

/** Câmera da direção nova: anda a cena inteira, dá um segundo passo no meio e se inclina para a saída no fim. */
function useCamera(mov: Movimento, frames: number, forca: number, golpe: boolean, caixa: Caixa) {
  const frame = useCurrentFrame();
  const { d } = usePalco();
  const cena = useTempo();
  const solta = useArranque();
  const calmo = d.efeitos === "calmo";
  const f = Math.max(0, frame);
  const reto = f / Math.max(1, frames);
  const p = 0.7 * reto + 0.3 * trecho(f, 0, Math.max(30, frames * 0.8), Easing.out(Easing.cubic));
  const k = Math.max(forca, 0.1) * (calmo ? 1.2 : 1.35);
  // Com música casada e bastante movimento, a foto pulsa de leve a cada dois tempos.
  const pulso = d.efeitos === "forte" && d.batida && cena ? 0.022 * Math.pow(1 - (((cena.from + f) / (3600 / d.batida)) % 1), 5) : 0;
  const t2 = meioDaCena(cena, d.batida);
  const lento = d.estilo === "cinema" || d.estilo === "revista";
  const g = golpe && !calmo && cena && frames >= 54 ? trecho(f, t2, t2 + (lento ? 26 : 12), lento ? VAIVEM : SAI) : 0;
  const tipo = cena ? Math.floor(cena.from / 7 + d.semente) % 3 : 0;
  const sai = calmo || !cena ? 0 : trecho(f, frames - 9, frames + 10, Easing.in(Easing.quad));
  const base = mov === "afasta" ? 1 + k * (1.25 - p) : mov === "desliza" ? 1 + k * (0.6 + 0.8 * p) : mov === "parado" ? 1 + k * 0.8 * p : 1 + k * p;
  return {
    // A soma tem teto: aproximar demais transforma o prato em textura.
    zoom: Math.max(1, Math.min(1.24, base + g * (tipo === 0 ? 0.09 : 0.05) + sai * 0.06) + pulso + ARRANQUE[d.estilo].foto * Math.max(0, solta)),
    x: (mov === "desliza" ? (p - 0.5) * k * caixa.w : 0) + (tipo === 1 ? g * 0.035 * caixa.w : 0),
    y: tipo === 2 ? g * 0.035 * caixa.h : 0,
  };
}

export function Foto({ take, caixa, foco, modo, mov = "parado", frames, forca = 0.07, filtro = "contrast(1.04) saturate(1.06)", from = 0, som = true, desvio, estilo, rampa, entra, golpe = true, aperta = 0 }: FotoProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { voices, d, medidos } = usePalco();
  const camera = useCamera(mov, frames, forca, golpe, caixa);
  const video = take.kind === "video";
  const dim = useMedidas(video ? undefined : take.src);
  const p = Math.max(0, frame) / Math.max(1, frames);
  const zoom = d.efeitos ? camera.zoom : mov === "aproxima" ? 1 + forca * p : mov === "afasta" ? 1 + forca * Math.max(0, 1 - p) : mov === "desliza" ? 1 + forca : 1;
  const passo = d.efeitos ? camera.x : mov === "desliza" ? (p - 0.5) * forca * caixa.w : 0;
  const chega = entra && d.efeitos && d.efeitos !== "calmo" ? trecho(frame, 0, 18) : 1;
  const chegando: CSSProperties | undefined = chega >= 1 ? undefined : entra === "baixo" ? { transform: `translateY(${(1 - chega) * 220}px)` } : { clipPath: `inset(0px ${((1 - chega) * 70).toFixed(2)}% 0px 0px)` };
  const cena = useTempo();
  const fecha = aperta && d.efeitos && d.efeitos !== "calmo" ? aperta * trecho(frame, meioDaCena(cena, d.batida), meioDaCena(cena, d.batida) + 24, VAIVEM) : 0;
  const apertada: CSSProperties | undefined = fecha > 0 ? { clipPath: `inset(${fecha.toFixed(1)}px)` } : undefined;
  const moldura: CSSProperties = { position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, overflow: "hidden", background: "#1a1613", ...estilo, ...apertada, ...chegando };
  if (video) {
    const ini = Math.round(take.start * fps);
    const fim = Math.round(take.end * fps);
    // A cena continua CAUDA quadros por baixo da próxima: a sobra vem de antes do corte quando dá, para nunca
    // pedir quadro depois do fim do arquivo.
    const antes = ini >= CAUDA ? CAUDA : 0;
    const perto = modo === "detalhe" ? 1.9 : modo === "close" ? 1.2 : 1;
    if (rampa && antes && frames <= fim - ini && frames >= 50) return <VideoRampa take={take} moldura={moldura} caixa={caixa} ini={ini - antes} frames={frames} filtro={filtro} escala={zoom * perto} passo={passo} />;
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
  const puxa = { x: passo + (desvio?.x ?? 0), y: (d.efeitos ? camera.y : 0) + (desvio?.y ?? 0) };
  const q = d.efeitos ? recortar(dim, caixa, { ...medidos.get(take.src), foco }, modo, zoom, puxa) : { ...enquadrar(dim, caixa, f, modo, zoom, puxa), falta: false };
  const cheia = q.falta ? recortar(dim, caixa, {}, "inteiro", 1.12 + (zoom - 1) * 0.4) : undefined;
  // Tamanho fixo e escala por transform: o zoom lento fica liso, sem pulo de pixel.
  return (
    <div style={moldura}>
      {/* Foto de grupo numa janela em pé: entra inteira, para não cortar ninguém, sobre ela mesma desfocada. */}
      {cheia && <Img src={take.src} style={{ position: "absolute", left: 0, top: 0, width: dim.w, height: dim.h, maxWidth: "none", transformOrigin: "0 0", transform: `translate(${cheia.x}px, ${cheia.y}px) scale(${cheia.w / dim.w})`, filter: "blur(26px) brightness(0.86) saturate(1.1)" }} />}
      <Img
        src={take.src}
        style={{ position: "absolute", left: 0, top: 0, width: dim.w, height: dim.h, maxWidth: "none", transformOrigin: "0 0", transform: `translate(${q.x}px, ${q.y}px) scale(${q.w / dim.w})`, filter: filtro }}
      />
    </div>
  );
}

/**
 * Vídeo com velocidade variável: começa rápido e desacelera no assunto. Consome o mesmo trecho no mesmo tempo, em
 * dois pedaços de velocidade fixa. Só para vídeo sem som (quem decide é a direção): fala nunca muda de velocidade.
 */
function VideoRampa({ take, moldura, caixa, ini, frames, filtro, escala, passo }: { take: ReelTake; moldura: CSSProperties; caixa: Caixa; ini: number; frames: number; filtro: string; escala: number; passo: number }) {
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
    </div>
  );
}

/** Retângulo do assunto na tela, para o texto escolher a faixa livre. Sem medida ainda: centro. */
export function useAssunto(take: ReelTake, caixa: Caixa, foco: Foco | undefined, modo: Enquadramento) {
  const dim = useMedidas(take.kind === "video" ? undefined : take.src);
  const { d, medidos } = usePalco();
  if (!dim) return { y: caixa.y + caixa.h * 0.25, h: caixa.h * 0.4 };
  const f = foco ?? FOCO_PADRAO;
  if (!d.efeitos) {
    const q = enquadrar(dim, caixa, f, modo);
    return { y: caixa.y + q.y + f.y * q.h, h: f.h * q.h };
  }
  const m = medidos.get(take.src);
  const q = recortar(dim, caixa, { ...m, foco }, modo, m?.rosto ? 1.14 : 1.06);
  const r = m?.rosto && assuntoNaJanela(q, cabeca(m.rosto));
  return { y: caixa.y + q.y + f.y * q.h, h: f.h * q.h, ...(r ? { rosto: { y: caixa.y + r.y - 20, h: r.h + 40 } } : {}) };
}

/** Diz se uma peça solta (selo, fita, seta, recorte) cairia em cima de um rosto da foto desta janela. */
export function useTapaRosto(take: ReelTake, caixa: Caixa, modo: Enquadramento) {
  const dim = useMedidas(take.kind === "video" ? undefined : take.src);
  const { medidos } = usePalco();
  const m = medidos.get(take.src);
  return (b: Caixa) => {
    if (!dim || !m?.rosto) return false;
    const r = assuntoNaJanela(recortar(dim, caixa, m, modo, 1.14), cabeca(m.rosto));
    const [x, y] = [caixa.x + r.x - 24, caixa.y + r.y - 24];
    return b.x < x + r.w + 48 && b.x + b.w > x && b.y < y + r.h + 48 && b.y + b.h > y;
  };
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
