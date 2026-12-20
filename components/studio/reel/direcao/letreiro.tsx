// Letreiro: a cena de respiro que existe em todo estilo.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA } from "../../../../convex/lib/direcao";
import { Foto, Grao, trecho, useAssunto, usePalco, VAIVEM, type Caixa, type CenaProps } from "./base";
import { tomDaCena } from "./cores";
import { Cartazao, Texto } from "./texto";
import { misturar } from "../../../../convex/lib/direcao";
import { COL, COL_BAIXO, TELA } from "./comum";
import { SECO } from "./cartaz";
import { Raios, rasgo } from "./formas";
import { QUENTE } from "./retro";
import { CRU } from "./bastidor";
import { noite } from "./cinema";

/** Altura do painel da frase; embaixo dele a foto já aparece. */
const PAINEL = 1180;

/**
 * Cena de respiro: a frase manda e a foto aparece embaixo dela; depois o painel sobe e a foto toma a tela.
 * No cinema a foto fica no escuro, atrás da frase, e acende.
 */
export function Letreiro({ take, cena, i, frames, from, texto, voz }: CenaProps) {
  const { d, par } = usePalco();
  const frame = useCurrentFrame();
  const p = d.paleta;
  const lido = voz ? voz.delay + Math.min(48, Math.round(voz.frames * 0.6)) : Math.round(frames * 0.52);
  const corte = Math.max(24, Math.min(lido, frames - 20));
  // Post gravado antes do motor de movimento: estes três ainda não tinham letreiro próprio.
  const estilo = !d.efeitos && (d.estilo === "colagem" || d.estilo === "vitrine" || d.estilo === "retro") ? "antigo" : d.estilo;
  const cinema = estilo === "cinema";
  const abre = trecho(frame, corte, corte + 14, VAIVEM);
  const filtro = { revista: undefined, cartaz: SECO, bastidor: CRU, cinema: noite(take), colagem: undefined, vitrine: undefined, retro: QUENTE, antigo: d.estilo === "retro" ? SECO : undefined }[estilo];
  const caixa: Caixa = cinema ? { x: AREA.esq, y: AREA.topo, w: COL_BAIXO, h: AREA.base - AREA.topo } : { x: AREA.esq, y: AREA.topo, w: COL, h: PAINEL - AREA.topo - 90 };
  const emCor = estilo === "bastidor" || estilo === "colagem" || estilo === "vitrine";
  // A cor segue o rodízio das outras cenas do estilo: o letreiro nunca repete o fundo da vizinha.
  const tom = d.efeitos && (estilo === "colagem" || estilo === "vitrine") ? tomDaCena(d, i) : undefined;
  const inv = Boolean(d.efeitos) && (estilo === "cartaz" || estilo === "retro") && (i + (d.semente % 2)) % 2 === 1;
  const fundo = tom ? tom.fundo : emCor || inv ? p.fundo2 : p.fundo;
  const letra = tom ? tom.tinta : emCor || inv ? p.tinta2 : estilo === "revista" || estilo === "antigo" ? p.destaque : p.tinta;
  const colagem = estilo === "colagem";
  const rasgada = colagem ? rasgo(1080, PAINEL, d.semente + from, 40, [false, false, true, false]) : undefined;
  const assunto = useAssunto(take, TELA, cena.foco, "medio");
  // O topo do assunto encosta no pé do painel: copo sem boca e pão sem tampa não dizem o que são.
  const desce = d.efeitos && take.kind === "image" ? Math.min(PAINEL - 40, Math.max(300, PAINEL + 20 - assunto.y)) : 480;
  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {/* A foto começa mais baixa, com o assunto na faixa livre, e sobe junto com o painel. */}
      <AbsoluteFill style={{ transform: cinema ? undefined : `translateY(${(1 - abre) * desce}px)` }}>
        <Foto take={take} caixa={TELA} foco={cena.foco} modo="medio" mov="aproxima" forca={0.1} frames={frames} from={from} filtro={filtro} />
      </AbsoluteFill>
      {abre < 1 && (
        <div style={{ position: "absolute", left: 0, top: cinema ? 0 : -abre * PAINEL, width: 1080, height: cinema ? 1920 : PAINEL, overflow: "hidden", ...(cinema ? { opacity: 1 - abre } : {}) }}>
          {/* Na colagem o painel é uma folha rasgada: primeiro o branco do papel, depois a cor. */}
          {colagem && <AbsoluteFill style={{ background: "#fffdf8", clipPath: rasgo(1080, PAINEL, d.semente + from + 8, 26, [false, false, true, false]) }} />}
          <AbsoluteFill style={{ background: estilo === "vitrine" ? `radial-gradient(circle at 540px 700px, ${misturar(fundo, "#ffffff", 0.14)} 0px, ${fundo} 900px)` : fundo, opacity: cinema ? 0.8 : 1, clipPath: rasgada, height: colagem ? PAINEL - 14 : undefined }} />
          {estilo === "retro" && <Raios x={540} y={720} giro={frame * 0.22} cor={misturar(fundo, "#ffffff", 0.1)} />}
          {estilo === "cartaz" || estilo === "retro" ? (
            <Cartazao texto={texto} caixa={caixa} fonte={par.titulo} cor={letra} fundo={fundo} max={560} ancora="meio" sombra={estilo === "retro" && !inv ? p.fundo2 : undefined} />
          ) : cinema ? (
            <Texto texto={texto} caixa={caixa} fonte={par.enfase} max={220} min={84} linha={1} ancora="meio" cor={p.tinta} realce={p.destaque} entrada="suave" atraso={10} sai={corte - 8} voz={voz} />
          ) : (
            <Texto texto={texto} caixa={caixa} fonte={estilo === "revista" ? par.enfase : par.titulo} max={300} min={84} linha={0.94} ancora="meio" cor={letra} fundo={fundo} entrada={estilo === "bastidor" || colagem ? "corta" : "linha"} atraso={3} voz={voz} />
          )}
          {d.estilo !== "cartaz" && <Grao cor={estilo === "revista" ? "#3a2a1a" : "#ffffff"} alfa={0.06} />}
        </div>
      )}
    </AbsoluteFill>
  );
}
