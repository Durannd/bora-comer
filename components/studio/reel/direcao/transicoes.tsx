// Como uma cena troca de lugar com a outra. A cena nova entra por cima; nas transições em que as duas andam
// juntas, a que sai recebe o mesmo tipo e o mesmo lado, então o movimento é um só.
import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, useCurrentFrame } from "remotion";
import type { Transicao } from "../../../../convex/lib/direcao";
import { CAUDA, trecho, usePalco, useQuadro, VAIVEM } from "./base";
import { estrela, rasgo } from "./formas";

export const DURA: Record<Transicao, number> = { corte: 0, pagina: 16, cortina: 16, bloco: 12, funde: 20, empurra: 15, atravessa: 15, iris: 17, rasga: 18, chicote: 10, fatias: 15, clarao: 16, encaixe: 18, varre: 17, estrela: 18 };

const FORTE = Easing.bezier(0.76, 0, 0.18, 1);

export type Saida = { tipo: Transicao; em: number; espelho: boolean; foco: { x: number; y: number }; /** Sentido da câmera da cena que sai: a transição só aumenta ou diminui a tela a favor dele. */ sentido?: 1 | -1 };
type Entra = { tipo: Transicao; cor: string; espelho?: boolean; /** Ponto da tela de onde a forma abre. */ foco: { x: number; y: number }; semente: number };

/** Cena que está saindo: só se mexe nas transições em que as duas andam juntas. */
function estiloDaSaida(s: Saida, frame: number): CSSProperties | undefined {
  const f = frame - s.em;
  if (f < 0 || f > CAUDA) return undefined;
  const lado = s.espelho ? 1 : -1;
  const n = DURA[s.tipo];
  if (s.tipo === "empurra") return { transform: `translateX(${lado * 1080 * trecho(f, 0, n, FORTE)}px)` };
  if (s.tipo === "chicote") {
    const e = trecho(f, 0, n, FORTE);
    return { transform: `translateX(${lado * 1080 * e}px)`, ...(e > 0.1 && e < 0.9 ? { filter: "blur(14px)" } : {}) };
  }
  if (s.tipo === "atravessa" && s.sentido === 1) return { transform: `scale(${1 + 1.1 * trecho(f, 0, n, Easing.in(Easing.cubic))})`, transformOrigin: `${s.foco.x}px ${s.foco.y}px` };
  if (s.tipo === "encaixe" && s.sentido === -1) return { transform: `scale(${1 - 0.09 * trecho(f, 0, n, VAIVEM)})` };
  return undefined;
}

type Pele = { /** Recorte ou movimento da cena que entra. */ cena?: CSSProperties; /** Desenho por baixo e por cima dela. */ baixo?: ReactNode; cima?: ReactNode };

/**
 * A árvore é sempre a mesma, com ou sem transição: trocar de elemento no meio da cena recarregaria o vídeo dela.
 */
export function EntradaCena({ entra, sai, children }: { entra: Entra; sai?: Saida; children: ReactNode }) {
  // Papel anda a 12 quadros (colagem); o resto da tela em movimento precisa de todos, senão engasga.
  const corrido = useCurrentFrame();
  const papel = useQuadro();
  const frame = entra.tipo === "rasga" ? papel : corrido;
  const { d } = usePalco();
  const n = DURA[entra.tipo];
  const { cena, baixo, cima } = n && frame < n + 1 ? pele(entra, frame, n, d.estilo === "cinema" || !d.efeitos) : ({} as Pele);
  return (
    <AbsoluteFill style={{ overflow: "hidden", ...(sai ? estiloDaSaida(sai, corrido) : undefined) }}>
      {baixo ?? null}
      <AbsoluteFill key="cena" style={cena}>
        {children}
      </AbsoluteFill>
      {cima}
    </AbsoluteFill>
  );
}

/** Borda de fora do anel colorido das transições que abrem de um ponto. */
const aro = (r: number) => r + Math.min(150, r * 0.9 + 8);
const some: CSSProperties = { opacity: 0 };

function pele({ tipo, cor, espelho, foco, semente }: Entra, frame: number, n: number, cruza: boolean): Pele {
  const lado = espelho ? -1 : 1;
  const { x, y } = foco;
  // Distância do ponto até o canto mais longe: é o tamanho que cobre a tela.
  const longe = Math.hypot(Math.max(x, 1080 - x), Math.max(y, 1920 - y));
  const px = (v: number) => `${v.toFixed(1)}px`;
  switch (tipo) {
    case "funde":
      if (cruza) return { cena: { opacity: trecho(frame, 0, n, VAIVEM) } };
      // Fora do cinema há letra nas duas cenas: a fusão passa pela cor da casa e as frases nunca se misturam.
      return { baixo: <AbsoluteFill style={{ background: cor, opacity: trecho(frame, 0, 7, VAIVEM) }} />, cena: { opacity: trecho(frame, 4, 13, VAIVEM) } };
    case "pagina":
      return { cena: { transform: `translateY(${(1 - trecho(frame, 0, n)) * 1920}px)` } };
    case "cortina": {
      // A janela abre de lado e o conteúdo fica parado atrás dela.
      const w = 1080 - Math.round(1080 * trecho(frame, 0, n, VAIVEM));
      return { cena: { clipPath: espelho ? `inset(0px ${w}px 0px 0px)` : `inset(0px 0px 0px ${w}px)` } };
    }
    case "empurra":
      return { cena: { transform: `translateX(${lado * 1080 * (1 - trecho(frame, 0, n, FORTE))}px)` } };
    case "chicote": {
      const e = trecho(frame, 0, n, FORTE);
      return { cena: { transform: `translateX(${lado * 1080 * (1 - e)}px)`, ...(e > 0.1 && e < 0.9 ? { filter: "blur(14px)" } : {}) } };
    }
    case "atravessa": {
      // A câmera entra no assunto: a cena nova nasce dentro dele e cresce até tomar a tela.
      const e = trecho(frame, 2, n, FORTE);
      if (e <= 0) return { cena: some };
      const k = 0.55 + 0.45 * e;
      // O recorte é medido antes da escala.
      const borda = (total: number) => px(Math.max(0, total * (1 - e / k)));
      return { cena: { clipPath: `inset(${borda(y)} ${borda(1080 - x)} ${borda(1920 - y)} ${borda(x)})`, transform: `scale(${k})`, transformOrigin: `${x}px ${y}px` } };
    }
    case "iris":
      return {
        // O aro tem largura fixa: a cor passa como um anel, nunca como uma tela inteira chapada.
        baixo: <AbsoluteFill style={{ background: cor, clipPath: `circle(${px(aro(trecho(frame, 0, n, FORTE) * longe))} at ${px(x)} ${px(y)})` }} />,
        cena: { clipPath: `circle(${px(trecho(frame, 0, n, FORTE) * longe)} at ${px(x)} ${px(y)})` },
      };
    case "estrela": {
      const raio = trecho(frame, 0, n, FORTE) * longe * 1.08;
      const forma = (r: number) => `path("${estrela(x, y, Math.max(1, r) * 1.45, Math.max(1, r), 14, frame * 2.4)}")`;
      return { baixo: <AbsoluteFill style={{ background: cor, clipPath: forma(aro(raio)) }} />, cena: { clipPath: forma(raio) } };
    }
    case "fatias": {
      const k = 5;
      const w = 1080 / k;
      let d = "";
      for (let i = 0; i < k; i++) {
        const h = 1920 * trecho(frame, i * 1.2, n - (k - 1 - i) * 0.8, FORTE);
        const c = espelho ? k - 1 - i : i;
        const [x0, x1] = [c * w, (c + 1) * w + 0.6];
        const [y0, y1] = i % 2 ? [1920 - h, 1920] : [0, h];
        if (h > 1) d += `M ${x0} ${y0.toFixed(1)} L ${x1} ${y0.toFixed(1)} L ${x1} ${y1.toFixed(1)} L ${x0} ${y1.toFixed(1)} Z `;
      }
      return { cena: d ? { clipPath: `path("${d.trim()}")` } : some };
    }
    case "varre": {
      const b = -420 + trecho(frame, 0, n, FORTE) * 1920;
      const fio = espelho ? 1080 - b - 210 : b + 210;
      return {
        cena: { clipPath: espelho ? `polygon(${px(1080 - b - 420)} 0px, 1080px 0px, 1080px 1920px, ${px(1080 - b)} 1920px)` : `polygon(0px 0px, ${px(b + 420)} 0px, ${px(b)} 1920px, 0px 1920px)` },
        cima: <div style={{ position: "absolute", left: fio - 170, top: -200, width: 340, height: 2320, transform: `rotate(${espelho ? -12.3 : 12.3}deg)`, background: "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.85) 50%, rgba(255,255,255,0) 100%)" }} />,
      };
    }
    case "clarao": {
      // A luz cresce por cima da cena velha, estoura no corte e se apaga na nova.
      const luz = frame < 5 ? trecho(frame, 0, 5, Easing.in(Easing.quad)) : 1 - trecho(frame, 5, n, Easing.out(Easing.quad));
      return {
        cena: frame < 5 ? some : undefined,
        cima: <AbsoluteFill style={{ opacity: luz, background: `radial-gradient(circle at ${espelho ? 12 : 88}% ${26 + frame * 2}%, rgba(255,250,235,1) 0%, rgba(255,214,140,0.96) 26%, rgba(255,138,60,0.8) 55%, rgba(190,60,20,0.5) 100%)` }} />,
      };
    }
    case "encaixe": {
      const e = trecho(frame, 0, n - 5);
      return { baixo: <AbsoluteFill style={{ background: `rgba(10,6,4,${0.7 * e})` }} />, cena: { transform: `translateY(${(1 - e) * 1960}px) rotate(${(1 - e) * lado * 5}deg)` } };
    }
    case "rasga": {
      // Três folhas com a borda rasgada: sombra, o branco do papel e a cena nova.
      const w = 1080 * 1.12 * trecho(frame, 0, n, FORTE);
      const folha = (largo: number, s: number) => (largo > 4 ? rasgo(largo, 2000, s, 46, espelho ? [false, false, false, true] : [false, true, false, false], espelho ? 1080 - largo : 0) : "inset(0px 1080px 0px 0px)");
      return {
        baixo: (
          <AbsoluteFill>
            <AbsoluteFill style={{ background: "rgba(20,12,6,0.3)", clipPath: folha(w + 34, semente + 3) }} />
            <AbsoluteFill style={{ background: "#fffdf8", clipPath: folha(w, semente) }} />
          </AbsoluteFill>
        ),
        cena: { clipPath: folha(w - 44, semente + 1) },
      };
    }
    case "bloco": {
      // Uma faixa na cor da casa cruza a tela e a cena nova vem colada atrás dela. Nunca cobre tudo.
      const faixa = 460;
      const anda = trecho(frame, 0, n, VAIVEM) * (1920 + faixa);
      const resto = 1920 - Math.max(0, Math.round(anda - faixa));
      return {
        cena: { clipPath: espelho ? `inset(${resto}px 0px 0px 0px)` : `inset(0px 0px ${resto}px 0px)` },
        cima: <div style={{ position: "absolute", left: 0, top: espelho ? 1920 - anda : anda - faixa, width: 1080, height: faixa, background: cor }} />,
      };
    }
    default:
      return {};
  }
}
