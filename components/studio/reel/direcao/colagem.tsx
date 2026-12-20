// Colagem: mesa de papel, foto rasgada e colada torta, fita, caneta. Tudo anda a 12 quadros por segundo, como
// recorte animado à mão: a peça cai no lugar em poucos passos, assenta e continua com um tremor mínimo.
import type { ReactNode } from "react";
import { AbsoluteFill, Img } from "remotion";
import { AREA, misturar, sorteio } from "../../../../convex/lib/direcao";
import { textureUrl } from "../../looks/textures";
import { Foto, Grao, trecho, usePalco, useQuadro, useTempo, type Caixa } from "./base";
import { vestir } from "./cores";
import { COL, COL_BAIXO, Qr, type Sistema } from "./comum";
import { Fita, Papel, rasgo, Seta } from "./formas";
import { Rotulo, Texto, useAltura } from "./texto";

/** Peça que cai na mesa: vem maior e torta, encosta, e depois só treme de leve a cada meio segundo. */
function Peca({ children, t, giro, semente, eixo = "540px 960px" }: { children: ReactNode; t: number; giro: number; semente: number; eixo?: string }) {
  const { d } = usePalco();
  const frame = useQuadro();
  if (frame < t) return null;
  const e = trecho(frame, t - 2.5, t + 7.5);
  const r = sorteio(semente + Math.floor(Math.max(0, frame - t) / 15));
  const treme = d.efeitos === "calmo" ? 0 : 1;
  const [x, y, g] = [(r() - 0.5) * 5 * treme, (r() - 0.5) * 5 * treme, (r() - 0.5) * 0.7 * treme];
  return <AbsoluteFill style={{ transform: `translate(${x + (1 - e) * 40}px, ${y - (1 - e) * 90}px) rotate(${giro + g + (1 - e) * (giro < 0 ? 9 : -9)}deg) scale(${1 + (1 - e) * 0.22})`, transformOrigin: eixo }}>{children}</AbsoluteFill>;
}

function Mesa({ children, cor, tira }: { children?: ReactNode; cor?: string; tira?: "alto" | "baixo" }) {
  const { d } = usePalco();
  const p = d.paleta;
  const fibras = textureUrl("fibras", 512, 512, "#5a4630", 5);
  const pecas: ReactNode[] = [];
  for (let y = 0; y < 1920; y += 512) for (let x = 0; x < 1080; x += 512) pecas.push(<Img key={`${x}:${y}`} src={fibras} style={{ position: "absolute", left: x, top: y, width: 512, height: 512 }} />);
  return (
    <AbsoluteFill style={{ background: cor ?? p.fundo, overflow: "hidden" }}>
      <AbsoluteFill style={{ opacity: 0.1 }}>{pecas}</AbsoluteFill>
      {tira && (
        <>
          <AbsoluteFill style={{ background: p.fundo2, clipPath: rasgo(1080, 560, d.semente + 5, 34, [false, false, true, false]), top: tira === "alto" ? 0 : -460, height: 560 }} />
          <AbsoluteFill style={{ background: p.fundo2, clipPath: rasgo(1080, 670, d.semente + 6, 34, [true, false, false, false]), top: tira === "baixo" ? 1250 : 1660, height: 670 }} />
        </>
      )}
      {children}
      <Grao cor="#3a2a1a" alfa={0.06} />
    </AbsoluteFill>
  );
}

/** Foto colada: recorte rasgado, borda branca e fita. */
function Colada({ children, caixa, giro, t, semente, fita = "topo" }: { children: ReactNode; caixa: Caixa; giro: number; t: number; semente: number; fita?: "topo" | "cantos" | "nada" }) {
  const meio = `${caixa.x + caixa.w / 2}px ${caixa.y + caixa.h / 2}px`;
  return (
    <Peca t={t} giro={giro} semente={semente} eixo={meio}>
      <Papel caixa={caixa} semente={semente} borda={18} fundo={16}>
        {children}
      </Papel>
      {fita === "topo" && <Fita x={caixa.x + caixa.w / 2 - 105} y={caixa.y - 48} giro={-3} />}
      {fita === "cantos" && (
        <>
          <Fita x={caixa.x - 78} y={caixa.y + 4} giro={-42} w={190} />
          <Fita x={caixa.x + caixa.w - 112} y={caixa.y + 4} giro={41} w={190} />
        </>
      )}
    </Peca>
  );
}

export const Colagem: Sistema = {
  Fundo({ children }) {
    return <Mesa>{children}</Mesa>;
  },
  Titulo({ texto, caixa, voz, atraso = 4, max = 170, invertido }) {
    const { d, par } = usePalco();
    return <Texto texto={texto} caixa={caixa} fonte={par.titulo} max={max} min={60} linha={1} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} realce={invertido ? undefined : d.paleta.destaque} voz={voz} entrada="corta" atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 430 }, { max: 190, min: 76, linha: 0.98 });
    const topoPe = AREA.base - Math.round(pe) - 30;
    const foto = { take, foco: cena.foco, frames, som: false };
    if (d.abertura === 1)
      // Foto tomando a mesa, com a folha da casa rasgada por cima embaixo.
      return (
        <Mesa>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topoPe + 40 }} modo="medio" mov="aproxima" forca={0.05} />
          <Papel caixa={{ x: -30, y: topoPe - 64, w: 1140, h: 2100 - topoPe }} semente={d.semente} borda={0} cor="#fffdf8" fundo={40} sombra={0.3} lados={[true, false, false, false]} />
          <Papel caixa={{ x: -30, y: topoPe - 40, w: 1140, h: 2100 - topoPe }} semente={d.semente + 2} borda={0} cor={p.fundo2} fundo={34} sombra={0} lados={[true, false, false, false]} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 30, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={190} min={76} linha={0.98} cor={p.tinta2} entrada="corta" atraso={-8} voz={voz} />
        </Mesa>
      );
    return (
      <Mesa tira="baixo">
        <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 520 }} fonte={par.titulo} max={220} min={76} linha={0.96} cor={p.tinta} realce={p.destaque} entrada="corta" atraso={-8} voz={voz} />
        <Colada caixa={{ x: 96, y: 860, w: 850, h: 900 }} giro={-3} t={-8} semente={d.semente} fita="cantos">
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 850, h: 900 }} modo="medio" mov="aproxima" forca={0.05} />
        </Colada>
        {take.kind === "image" && (
          <Colada caixa={{ x: 650, y: 1430, w: 360, h: 360 }} giro={7} t={15} semente={d.semente + 31}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 360, h: 360 }} modo="detalhe" />
          </Colada>
        )}
      </Mesa>
    );
  },
  Cena({ take, cena, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const tempo = useTempo();
    const frame = useQuadro();
    const s = d.semente + from;
    const esp = cena.espelho;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames, from };
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 330 }, { max: 170, min: 64, linha: 1 });
    const topoPe = AREA.base - Math.round(pe) - 20;
    const traco = vestir({ trecho: "", modo: "cor" }, p.fundo, p.tinta, p).letra;
    if (!texto)
      return (
        <Mesa tira={esp ? "alto" : "baixo"}>
          <Colada caixa={{ x: 80, y: 300, w: 900, h: 1180 }} giro={esp ? 2.5 : -2.5} t={0} semente={s} fita="cantos">
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 900, h: 1180 }} modo={cena.enquadramento} mov={cena.movimento} />
          </Colada>
        </Mesa>
      );
    if (cena.layout === "dupla" && take.kind === "image")
      // Geral e detalhe colados um por cima do outro; a frase fica embaixo, na folha da casa.
      return (
        <Mesa cor={p.fundo2}>
          <Colada caixa={{ x: esp ? 170 : 40, y: 230, w: 860, h: 640 }} giro={esp ? 2.4 : -2.6} t={0} semente={s}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 860, h: 640 }} modo="inteiro" mov={cena.movimento} />
          </Colada>
          <Colada caixa={{ x: esp ? 70 : 500, y: 700, w: 500, h: 460 }} giro={esp ? -5 : 4.5} t={7.5} semente={s + 13} fita="nada">
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 500, h: 460 }} modo="detalhe" som={false} />
          </Colada>
          <Texto texto={texto} caixa={{ x: AREA.esq, y: 1200, w: COL_BAIXO, h: 320 }} fonte={par.titulo} max={170} min={64} linha={1} ancora="base" cor={p.tinta2} entrada="corta" atraso={5} voz={voz} />
        </Mesa>
      );
    if (cena.layout === "bloco") {
      // A frase manda: folha rasgada da casa em cima, foto colada saindo por baixo dela.
      return (
        <Mesa>
          <Foto {...foto} caixa={{ x: 0, y: 880, w: 1080, h: 1040 }} modo={cena.enquadramento} mov={cena.movimento} />
          <Peca t={-1} giro={0} semente={s}>
            <Papel caixa={{ x: -40, y: -60, w: 1160, h: 1010 }} semente={s} borda={0} cor="#fffdf8" fundo={42} lados={[false, false, true, false]} />
            <Papel caixa={{ x: -40, y: -60, w: 1160, h: 978 }} semente={s + 4} borda={0} cor={p.fundo2} fundo={36} sombra={0} lados={[false, false, true, false]} />
          </Peca>
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 560 }} fonte={par.titulo} max={230} min={72} linha={0.98} ancora="meio" cor={p.tinta2} entrada="corta" atraso={1} voz={voz} />
          {tempo?.apoio === "seta" && <Seta x={esp ? 720 : 150} y={860} w={210} h={200} e={trecho(frame, 25, 42)} cor="#fffdf8" espelho={esp} />}
        </Mesa>
      );
    }
    // Página: foto colada e a frase embaixo (ou em cima), com a seta de caneta ligando as duas.
    const alto = esp;
    return (
      <Mesa tira={alto ? "baixo" : "alto"}>
        <Colada caixa={alto ? { x: 110, y: 800, w: 860, h: 960 } : { x: 100, y: 270, w: 860, h: topoPe - 350 }} giro={alto ? 2.2 : -2.4} t={0} semente={s} fita={alto ? "topo" : "cantos"}>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 860, h: alto ? 960 : topoPe - 350 }} modo={cena.enquadramento} mov={cena.movimento} forca={0.05} />
        </Colada>
        <Texto texto={texto} caixa={alto ? { x: AREA.esq, y: AREA.topo + 10, w: COL, h: 440 } : { x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={alto ? 200 : 170} min={64} linha={1} ancora={alto ? "base" : "topo"} cor={p.tinta} realce={p.destaque} entrada="corta" atraso={2} voz={voz} />
        {tempo?.apoio === "seta" && <Seta x={alto ? 800 : 730} y={alto ? 690 : topoPe - 120} w={190} h={180} e={trecho(frame, 25, 42)} cor={alto ? traco : "#fffdf8"} espelho={alto} />}
      </Mesa>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const folha = misturar(p.fundo, "#ffffff", 0.5);
    return (
      <Mesa cor={p.fundo2}>
        {ultima && !ctaUrl && (
          <Colada caixa={{ x: d.fechamento ? 60 : 330, y: 1130, w: 700, h: 700 }} giro={d.fechamento ? -4 : 4} t={2} semente={d.semente + 71} fita="nada">
            <Foto take={ultima} caixa={{ x: 0, y: 0, w: 700, h: 700 }} foco={cena?.foco} modo="medio" mov="aproxima" forca={0.04} frames={frames} som={false} />
          </Colada>
        )}
        <Peca t={-3} giro={-1.4} semente={d.semente + 81} eixo="540px 620px">
          <Papel caixa={{ x: 62, y: 240, w: 940, h: 660 }} semente={d.semente + 9} borda={0} cor={folha} fundo={16} />
          <Fita x={430} y={206} giro={-2} />
          <Texto texto={cta} caixa={{ x: 120, y: 300, w: 820, h: 540 }} fonte={par.titulo} max={210} min={84} linha={0.98} ancora="meio" cor={p.tinta} realce={p.destaque} entrada="corta" atraso={0} voz={voz} />
        </Peca>
        {logo && (
          <Peca t={8} giro={-5} semente={d.semente + 91} eixo="140px 1000px">
            <div style={{ position: "absolute", left: AREA.esq, top: 940 }}>{logo}</div>
          </Peca>
        )}
        <Texto texto={nome ?? handle ?? ""} caixa={{ x: AREA.esq + (logo ? 160 : 0), y: 936, w: COL_BAIXO - (logo ? 160 : 0), h: 96 }} fonte={par.enfase} max={92} min={52} linha={1} cor={p.tinta2} entrada="corta" atraso={8} />
        {nome && handle && (
          <Rotulo x={AREA.esq + (logo ? 160 : 0)} y={1036} w={COL_BAIXO - (logo ? 160 : 0)} cor={p.tinta2} fonte={par.corpo} px={40}>
            {handle}
          </Rotulo>
        )}
        <Qr url={ctaUrl} x={AREA.esq} y={1180} cor={p.tinta2} texto="Aponte a câmera" />
      </Mesa>
    );
  },
};
