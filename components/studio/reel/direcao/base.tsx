// Peças comuns dos estilos: foto recortada em torno do assunto, textos que sempre cabem e entradas de cena.
// Só o que o render no navegador também desenha: div, transform, opacity, overflow, filtros simples. Nada de
// clip-path, máscara ou mistura de camadas.
import { Video } from "@remotion/media";
import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AbsoluteFill, Easing, Img, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { enquadrar, FOCO_PADRAO, type Cena, type Direcao, type Enquadramento, type Foco, type Movimento, type Transicao } from "../../../../convex/lib/direcao";
import { activeWord, duckVolume, wordTimings, type VoiceWindow } from "../../../../convex/lib/reel";
import { textureUrl } from "../../looks/textures";
import type { ReelTake } from "../timeline";
import { alturas, caber, css, justificar, largura, useSegura, type Fonte, type Par } from "./fontes";

export const SAI = Easing.bezier(0.16, 1, 0.3, 1);
export const VAIVEM = Easing.bezier(0.65, 0, 0.35, 1);
export const trecho = (f: number, de: number, ate: number, easing = SAI) => interpolate(f, [de, ate], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });

export type Voz = { delay: number; frames: number };
export type Caixa = { x: number; y: number; w: number; h: number };

export type Palco = { d: Direcao; par: Par; marca?: string; handle?: string; total: number; voices: VoiceWindow[] };
export const PalcoCtx = createContext<Palco | null>(null);
export const usePalco = () => useContext(PalcoCtx)!;

/** Uma cena pronta para o estilo desenhar. */
export type CenaProps = { take: ReelTake; cena: Cena; i: number; frames: number; from: number; texto: string; voz?: Voz };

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
};

export function Foto({ take, caixa, foco, modo, mov = "parado", frames, forca = 0.07, filtro = "contrast(1.04) saturate(1.06)", from = 0, som = true, desvio, estilo }: FotoProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { voices } = usePalco();
  const video = take.kind === "video";
  const dim = useMedidas(video ? undefined : take.src);
  const p = Math.max(0, frame) / Math.max(1, frames);
  const zoom = mov === "aproxima" ? 1 + forca * p : mov === "afasta" ? 1 + forca * Math.max(0, 1 - p) : mov === "desliza" ? 1 + forca : 1;
  const passo = mov === "desliza" ? (p - 0.5) * forca * caixa.w : 0;
  const moldura: CSSProperties = { position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, overflow: "hidden", background: "#1a1613", ...estilo };
  if (video) {
    const ini = Math.round(take.start * fps);
    const fim = Math.round(take.end * fps);
    // A cena continua CAUDA quadros por baixo da próxima: a sobra vem de antes do corte quando dá, para nunca
    // pedir quadro depois do fim do arquivo.
    const antes = ini >= CAUDA ? CAUDA : 0;
    const perto = modo === "detalhe" ? 1.9 : modo === "close" ? 1.2 : 1;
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

// ---------- texto ----------

/** Palavra que está sendo dita agora (−1 sem voz). */
function useFalada(texto: string, voz?: Voz) {
  const frame = useCurrentFrame();
  const t = useMemo(() => (voz ? wordTimings(texto, voz.frames) : []), [texto, voz]);
  return voz && frame - voz.delay <= voz.frames ? activeWord(t, frame - voz.delay) : -1;
}

export type TextoProps = {
  texto: string;
  caixa: Caixa;
  fonte: Fonte;
  max: number;
  min?: number;
  linha?: number;
  linhas?: number;
  cor: string;
  /** Cor da palavra falada. */
  realce?: string;
  alinhar?: "esq" | "centro" | "dir";
  ancora?: "topo" | "meio" | "base";
  entrada?: "linha" | "suave" | "corta";
  atraso?: number;
  voz?: Voz;
  /** Tarja atrás de cada linha. */
  tarja?: string;
  /** Quadro em que o texto começa a sair (na fusão, duas frases nunca aparecem juntas). */
  sai?: number;
};

export function Texto({ texto, caixa, fonte, max, min, linha = 1.04, linhas, cor, realce, alinhar = "esq", ancora = "topo", entrada = "linha", atraso = 4, voz, tarja, sai }: TextoProps) {
  const frame = useCurrentFrame();
  const falada = useFalada(texto, voz);
  const pad = tarja ? 0.2 : 0;
  const { px, linhas: ls } = useMemo(
    () => caber(texto, fonte, { w: caixa.w / (1 + (tarja ? 0.06 : 0)) - (tarja ? 24 : 0), h: caixa.h }, { max, min, linha: linha + (tarja ? 0.3 : 0), linhas }),
    [texto, fonte, caixa.w, caixa.h, max, min, linha, linhas, tarja],
  );
  if (!ls.length) return null;
  const esp = largura(" ", fonte, px);
  let n = 0;
  return (
    <div
      style={{
        position: "absolute",
        left: caixa.x,
        top: caixa.y,
        width: caixa.w,
        height: caixa.h,
        display: "flex",
        flexDirection: "column",
        justifyContent: ancora === "topo" ? "flex-start" : ancora === "base" ? "flex-end" : "center",
        alignItems: alinhar === "esq" ? "flex-start" : alinhar === "dir" ? "flex-end" : "center",
        opacity: sai === undefined ? 1 : 1 - trecho(frame, sai, sai + 8, VAIVEM),
      }}
    >
      {ls.map((ps, li) => {
        const e = entrada === "linha" ? trecho(frame, atraso + li * 3, atraso + li * 3 + 16) : 1;
        const dentro = (
          <div style={{ display: "flex", gap: esp, transform: entrada === "linha" ? `translateY(${(1 - e) * 115}%)` : undefined }}>
            {ps.map((p) => {
              const i = n++;
              const s = entrada === "suave" ? trecho(frame, atraso + i * 2.5, atraso + i * 2.5 + 20) : entrada === "corta" && !tarja ? (frame >= atraso + i * 1.5 ? 1 : 0) : 1;
              return (
                <span
                  key={i}
                  style={{
                    display: "inline-block",
                    ...css(fonte),
                    fontSize: px,
                    lineHeight: `${px * linha}px`,
                    whiteSpace: "nowrap",
                    color: i === falada && realce ? realce : cor,
                    opacity: s,
                    transform: entrada === "suave" ? `translateY(${(1 - s) * 18}px)` : undefined,
                  }}
                >
                  {p}
                </span>
              );
            })}
          </div>
        );
        if (tarja)
          return (
            <div key={li} style={{ background: tarja, padding: `${px * 0.04}px ${px * pad}px ${px * 0.1}px`, marginTop: li ? -1 : 0, opacity: frame >= atraso + li * 3 ? 1 : 0 }}>
              {dentro}
            </div>
          );
        // Folga em volta da linha: a máscara da entrada nunca corta acento, cedilha nem itálico.
        return (
          <div key={li} style={{ overflow: entrada === "linha" && e < 1 ? "hidden" : "visible", padding: `${px * 0.2}px ${px * 0.16}px`, margin: `${-px * 0.2}px ${-px * 0.16}px` }}>
            {dentro}
          </div>
        );
      })}
    </div>
  );
}

/** Altura que um texto ocupa na caixa (para o cartão abraçar o texto). */
export function useAltura(texto: string, fonte: Fonte, caixa: { w: number; h: number }, o: { max: number; min?: number; linha?: number; linhas?: number }) {
  const { max, min, linha, linhas } = o;
  return useMemo(() => {
    const r = caber(texto, fonte, caixa, { max, min, linha, linhas });
    return r.linhas.length * r.px * (linha ?? 1.05);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, fonte, caixa.w, caixa.h, max, min, linha, linhas]);
}

/** Letra de cartaz, linha por linha na largura toda. `placa` põe um bloco de cor atrás de cada linha. */
export function Cartazao({ texto, caixa, fonte, cor, max = 620, vao = 22, atraso = 0, passo = 3, ancora = "topo", placa, voz, realce }: { texto: string; caixa: Caixa; fonte: Fonte; cor: string; max?: number; vao?: number; atraso?: number; passo?: number; ancora?: "topo" | "base" | "meio"; placa?: string; voz?: Voz; realce?: string }) {
  const frame = useCurrentFrame();
  const t = texto.toLocaleUpperCase("pt-BR");
  const falada = useFalada(t, voz);
  const borda = placa ? 26 : 0;
  const ls = useMemo(
    () => justificar(t, fonte, { w: caixa.w - borda * 2, h: caixa.h - (placa ? borda * 2 * Math.min(4, t.split(" ").length) : 0) }, { max, vao: placa ? 0 : vao, placa: Boolean(placa) }),
    [t, fonte, caixa.w, caixa.h, max, vao, placa, borda],
  );
  let n = 0;
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, display: "flex", flexDirection: "column", justifyContent: ancora === "topo" ? "flex-start" : ancora === "base" ? "flex-end" : "center", alignItems: "flex-start" }}>
      {ls.map((l, i) => {
        const e = trecho(frame, atraso + i * passo, atraso + i * passo + 7);
        const vis = frame >= atraso + i * passo ? 1 : 0;
        return (
          <div key={i} style={{ position: "relative", width: l.w + borda * 2, height: l.h + borda * 2, marginTop: i && !placa ? vao : 0, background: placa, opacity: vis, transform: `translateX(${(1 - e) * 56}px)` }}>
            <div style={{ position: "absolute", left: borda, top: borda + l.cima - l.base, display: "flex", gap: largura(" ", fonte, l.px), whiteSpace: "nowrap" }}>
              {l.texto.split(" ").map((p) => {
                const k = n++;
                return (
                  <span key={k} style={{ display: "inline-block", ...css(fonte), fontSize: l.px, lineHeight: `${l.px}px`, color: realce && k === falada ? realce : cor }}>
                    {p}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Rótulo pequeno (nome da casa, número da página): nunca menor que 34 px. */
export function Rotulo({ children, x, y, w, cor, fonte, px = 36, alinhar = "left", espaco = 0.02, caixaAlta = false }: { children: string; x: number; y: number; w: number; cor: string; fonte: Fonte; px?: number; alinhar?: "left" | "right" | "center"; espaco?: number; caixaAlta?: boolean }) {
  const t = caixaAlta ? children.toLocaleUpperCase("pt-BR") : children;
  const f = { ...fonte, tracking: espaco };
  // Nome comprido encolhe até 30 px em vez de cortar.
  let tam = px;
  while (tam > 30 && largura(t, f, tam) > w) tam -= 1;
  return <div style={{ position: "absolute", left: x, top: y, width: w, textAlign: alinhar, ...css(f), fontSize: tam, lineHeight: 1.2, color: cor, whiteSpace: largura(t, f, tam) > w ? "normal" : "nowrap" }}>{t}</div>;
}

export { alturas };

// ---------- entrada da cena ----------

export const DURA: Record<Transicao, number> = { corte: 0, pagina: 16, cortina: 16, bloco: 12, funde: 20 };
/** Quanto a cena anterior continua por baixo enquanto a próxima entra. */
export const CAUDA = 22;

export function EntradaCena({ tipo, cor, children, espelho }: { tipo: Transicao; cor: string; children: ReactNode; espelho?: boolean }) {
  const frame = useCurrentFrame();
  const n = DURA[tipo];
  if (!n || frame >= n + 1) return <AbsoluteFill>{children}</AbsoluteFill>;
  if (tipo === "funde") return <AbsoluteFill style={{ opacity: trecho(frame, 0, n, VAIVEM) }}>{children}</AbsoluteFill>;
  if (tipo === "pagina") return <AbsoluteFill style={{ transform: `translateY(${(1 - trecho(frame, 0, n)) * 1920}px)` }}>{children}</AbsoluteFill>;
  if (tipo === "cortina") {
    // A janela abre de lado e o conteúdo fica parado atrás dela.
    const e = trecho(frame, 0, n, VAIVEM);
    const w = Math.round(1080 * e);
    const x = espelho ? 0 : 1080 - w;
    return (
      <div style={{ position: "absolute", left: x, top: 0, width: w, height: 1920, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: -x, top: 0, width: 1080, height: 1920 }}>{children}</div>
      </div>
    );
  }
  // bloco: uma faixa na cor da casa cruza a tela e a cena nova vem colada atrás dela. Nunca cobre tudo.
  const faixa = 460;
  const anda = trecho(frame, 0, n, VAIVEM) * (1920 + faixa);
  const visto = Math.max(0, Math.round(anda - faixa));
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 0, top: espelho ? 1920 - visto : 0, width: 1080, height: visto, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 0, top: espelho ? visto - 1920 : 0, width: 1080, height: 1920 }}>{children}</div>
      </div>
      <div style={{ position: "absolute", left: 0, top: espelho ? 1920 - anda : anda - faixa, width: 1080, height: faixa, background: cor }} />
    </AbsoluteFill>
  );
}
