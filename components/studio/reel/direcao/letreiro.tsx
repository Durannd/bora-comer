// Letreiro: a cena de respiro que existe nos quatro estilos.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA } from "../../../../convex/lib/direcao";
import { Cartazao, Foto, Grao, Texto, trecho, usePalco, type Caixa, type CenaProps } from "./base";
import { COL_BAIXO, TELA } from "./comum";
import { SECO } from "./cartaz";
import { CRU } from "./bastidor";
import { noite } from "./cinema";

/**
 * Cena de respiro, igual em ideia e diferente em desenho nos quatro estilos: primeiro só a frase, do tamanho
 * da tela; depois a foto inteira, sem nada por cima.
 */
export function Letreiro({ take, cena, frames, from, texto, voz }: CenaProps) {
  const { d, par } = usePalco();
  const frame = useCurrentFrame();
  const p = d.paleta;
  const lido = voz ? voz.delay + Math.min(48, Math.round(voz.frames * 0.6)) : Math.round(frames * 0.52);
  const corte = Math.max(24, Math.min(lido, frames - 20));
  const funde = d.estilo === "cinema" ? 12 : 0;
  const sobra = funde ? 1 - trecho(frame, corte, corte + funde) : frame < corte ? 1 : 0;
  const filtro = { revista: undefined, cartaz: SECO, bastidor: CRU, cinema: noite(take) }[d.estilo];
  const caixa: Caixa = { x: AREA.esq, y: AREA.topo, w: COL_BAIXO, h: AREA.base - AREA.topo };
  const fundo = d.estilo === "bastidor" ? p.fundo2 : p.fundo;
  return (
    <AbsoluteFill>
      <Foto take={take} caixa={TELA} foco={cena.foco} modo="medio" mov="aproxima" forca={0.1} frames={frames} from={from} filtro={filtro} />
      {sobra > 0 && (
        <AbsoluteFill style={{ background: fundo, opacity: sobra }}>
          {d.estilo === "cartaz" ? (
            <Cartazao texto={texto} caixa={caixa} fonte={par.titulo} cor={p.tinta} max={560} ancora="meio" />
          ) : d.estilo === "cinema" ? (
            <Texto texto={texto} caixa={caixa} fonte={par.enfase} max={220} min={84} linha={1} ancora="meio" cor={p.tinta} realce={p.destaque} entrada="suave" atraso={10} sai={corte - 8} voz={voz} />
          ) : (
            <Texto texto={texto} caixa={caixa} fonte={d.estilo === "revista" ? par.enfase : par.titulo} max={300} min={84} linha={0.94} ancora="meio" cor={d.estilo === "bastidor" ? p.tinta2 : p.destaque} entrada={d.estilo === "bastidor" ? "corta" : "linha"} atraso={3} voz={voz} />
          )}
          {d.estilo !== "cartaz" && <Grao cor={d.estilo === "revista" ? "#3a2a1a" : "#ffffff"} alfa={0.06} />}
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
}
