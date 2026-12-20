// O personagem dentro do estilo: ele apresenta a página em vez de flutuar num disco por cima do vídeo.
// Sempre no recorte 2D (retrato ou miniatura), que é o que o servidor consegue desenhar.
import { Audio } from "@remotion/media";
import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { AREA, type Cena, type Estilo } from "../../../../convex/lib/direcao";
import type { CharacterWindow } from "../../../../convex/lib/reel";
import type { ReelCharacterInput, ReelCharacterLine } from "../../../../convex/lib/render";
import { Cutout, useMouthAt } from "../character-layer";
import type { ReelTake } from "../timeline";
import { Foto, Grao, usePalco, type Caixa } from "./base";
import { Rotulo, Texto } from "./texto";
import { CRU, NOITE, QUENTE, SECO, SISTEMAS } from "./estilos";

const FILTRO: Record<Estilo, string | undefined> = { revista: undefined, cartaz: SECO, bastidor: CRU, cinema: NOITE, colagem: undefined, vitrine: undefined, retro: QUENTE };
/** Estilos de letra de cartaz: título em caixa alta, na largura toda. */
const CAIXA_ALTA: Estilo[] = ["cartaz", "retro"];

export const temFigura = (c: ReelCharacterInput) => Boolean(c.portraits?.neutro || c.thumbnailUrl);

/** Recorte animado com a boca na fala. `lado` é o lado do quadrado; a base encosta em `base`. */
function Figura({ win, character, lado, x, base, t0 = 0, adianta = 0 }: { win: CharacterWindow; character: ReelCharacterInput; lado: number; x: number; base: number; t0?: number; adianta?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const linha = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(linha, win.frames);
  // O vídeo abre com ele já chegando: o 1º quadro é a capa, e só a testa na tela não serve de capa.
  const sobe = spring({ frame: frame + adianta, fps, config: { damping: 18, stiffness: 150, mass: 0.8 } });
  return (
    <div style={{ position: "absolute", left: x, top: base - lado + (1 - sobe) * lado * 0.5 }}>
      <Cutout character={character} width={lado} expression={linha.expression ?? "feliz"} mouth={mouthAt(frame)} mouthAt={mouthAt} local={frame} t={frame + t0} face={face} shadow={false} />
    </div>
  );
}

const Voz = ({ win }: { win: CharacterWindow }) => {
  const url = (win.line as ReelCharacterLine).audioUrl;
  return url ? <Audio src={url} /> : null;
};

/** Abertura: a fala é o título, o personagem em primeiro plano e a foto da casa atrás dele. */
export function AberturaPersonagem({ win, character, take, cena }: { win: CharacterWindow; character: ReelCharacterInput; take: ReelTake; cena: Cena }) {
  const { d, par } = usePalco();
  const p = d.paleta;
  const { Fundo, Titulo } = SISTEMAS[d.estilo];
  const voz = { delay: 0, frames: win.frames };
  return (
    <Fundo>
      <Voz win={win} />
      {d.estilo === "revista" && <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 218, background: p.fundo2 }} />}
      {/* No cartaz, cor chapada; nos outros, a textura da foto bem de perto e mais escura. O prato inteiro vem na cena seguinte. */}
      {d.estilo === "cartaz" ? (
        <div style={{ position: "absolute", left: 0, top: 940, width: 1080, height: 980, background: p.fundo2 }} />
      ) : (
        <Foto take={take} caixa={{ x: 0, y: 940, w: 1080, h: 980 }} foco={cena.foco} modo="close" mov="aproxima" forca={0.12} frames={win.frames} filtro={`${FILTRO[d.estilo] ?? ""} brightness(${d.estilo === "cinema" ? 0.5 : 0.62})`.trim()} som={false} />
      )}
      {temFigura(character) && <Figura win={win} character={character} lado={1010} x={35} base={1945} adianta={d.efeitos ? 6 : 0} />}
      <Rotulo x={AREA.esq} y={AREA.topo} w={936} cor={p.tinta} fonte={par.corpo} px={38}>
        {character.name}
      </Rotulo>
      <Titulo texto={win.line.text} caixa={{ x: AREA.esq, y: AREA.topo + 70, w: 936, h: 560 }} voz={voz} atraso={-6} max={CAIXA_ALTA.includes(d.estilo) ? 420 : 170} />
      {d.estilo !== "cartaz" && <Grao cor={d.estilo === "revista" || d.estilo === "colagem" ? "#3a2a1a" : "#ffffff"} alfa={0.06} />}
    </Fundo>
  );
}

/** Cena comentada: foto em cima; embaixo, o personagem sai do painel do estilo ao lado do texto. */
export function CenaPersonagem({ win, character, take, cena, frames, from, texto }: { win: CharacterWindow; character: ReelCharacterInput; take: ReelTake; cena: Cena; frames: number; from: number; texto: string }) {
  const { d, par } = usePalco();
  const p = d.paleta;
  const { Fundo, Titulo } = SISTEMAS[d.estilo];
  const frame = useCurrentFrame();
  const local = win.from - from;
  const coluna: Caixa = { x: AREA.esq, y: 1010, w: 500, h: 510 };
  const topo = texto ? 120 : 0;
  return (
    <Fundo>
      <Foto take={take} caixa={{ x: 0, y: 0, w: 1080, h: 960 }} foco={cena.foco} modo={cena.enquadramento} mov={cena.movimento} frames={frames} from={from} filtro={FILTRO[d.estilo]} />
      {texto && <Texto texto={texto} caixa={{ ...coluna, h: 108 }} fonte={par.corpo} max={48} min={36} linha={1.1} cor={p.tinta} entrada="corta" atraso={0} />}
      {frame >= local && <Titulo texto={win.line.text} caixa={{ ...coluna, y: coluna.y + topo, h: coluna.h - topo }} atraso={local} voz={{ delay: local, frames: win.frames }} max={CAIXA_ALTA.includes(d.estilo) ? 230 : 124} />}
      {temFigura(character) && <FiguraNoTempo win={win} character={character} local={local} />}
    </Fundo>
  );
}

function FiguraNoTempo({ win, character, local }: { win: CharacterWindow; character: ReelCharacterInput; local: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const linha = win.line as ReelCharacterLine;
  const { mouthAt, face } = useMouthAt(linha, win.frames);
  const f = frame - local;
  const sobe = spring({ frame, fps, config: { damping: 18, stiffness: 150, mass: 0.8 } });
  const lado = 820;
  // O corpo nasce da borda de baixo da tela: nada de busto cortado no ar.
  return (
    <div style={{ position: "absolute", left: 1080 - lado * 0.82, top: 1938 - lado + (1 - sobe) * lado * 0.6 }}>
      <Cutout character={character} width={lado} expression={linha.expression ?? "feliz"} mouth={f >= 0 && f <= win.frames ? mouthAt(f) : 0} mouthAt={(q) => (q > win.frames ? 0 : mouthAt(q))} local={f} t={frame + win.from} face={face} shadow={false} />
    </div>
  );
}

/** Fecho: a chamada em cima, o personagem falando embaixo e o @ da casa. */
export function FechoPersonagem({ win, character, cta, handle, nome }: { win: CharacterWindow; character: ReelCharacterInput; cta: string; handle?: string; nome?: string }) {
  const { d, par } = usePalco();
  const p = d.paleta;
  const { Titulo } = SISTEMAS[d.estilo];
  const inv = d.estilo === "revista" || d.estilo === "vitrine" || d.estilo === "colagem";
  const tinta = inv ? p.tinta2 : p.tinta;
  return (
    <AbsoluteFill style={{ background: inv ? p.fundo2 : p.fundo }}>
      <Titulo texto={cta} caixa={{ x: AREA.esq, y: AREA.topo, w: 936, h: 430 }} max={CAIXA_ALTA.includes(d.estilo) ? 380 : 190} invertido={inv} atraso={-2} />
      <Rotulo x={AREA.esq} y={716} w={936} cor={tinta} fonte={par.corpo} px={46}>
        {handle ?? nome ?? ""}
      </Rotulo>
      {/* A fala igual à chamada já está escrita em cima, grande: repetir embaixo só suja. */}
      {!(d.efeitos && win.line.text.trim() === cta.trim()) && <Texto texto={win.line.text} caixa={{ x: AREA.esq, y: 790, w: 936, h: 130 }} fonte={par.corpo} max={48} min={40} linha={1.15} cor={tinta} realce={inv ? undefined : p.destaque} entrada="corta" atraso={win.from} voz={{ delay: win.from, frames: win.frames }} />}
      {temFigura(character) && <Figura win={{ ...win, from: 0 }} character={character} lado={1000} x={40} base={1945} />}
    </AbsoluteFill>
  );
}
