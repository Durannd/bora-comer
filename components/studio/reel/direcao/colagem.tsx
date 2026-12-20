// Colagem: mesa de papel, foto rasgada e colada torta, fita, caneta. Tudo anda a 12 quadros por segundo, como
// recorte animado à mão: a peça cai no lugar em poucos passos, assenta e continua com um tremor mínimo.
import type { ReactNode } from "react";
import { AbsoluteFill, Img, useCurrentFrame } from "remotion";
import { AREA, misturar, sorteio } from "../../../../convex/lib/direcao";
import { textureUrl } from "../../looks/textures";
import { CAUDA, Foto, Grao, trecho, useArranque, useAssenta, usePalco, useQuadro, useTapaRosto, useTempo, type Caixa } from "./base";
import { tomDaCena, tonsDe } from "./cores";
import { COL, COL_BAIXO, Qr, type Sistema } from "./comum";
import { Fita, Papel, rasgo, Seta } from "./formas";
import { Rotulo, Texto, useAltura } from "./texto";

/**
 * A foto colada: escorrega até o lugar já do tamanho certo e depois gira bem devagar, num sentido só, nos 30 quadros
 * por segundo. Quem treme como papel recortado à mão é a fita, nunca a foto.
 */
function Pousa({ children, t, giro, eixo }: { children: ReactNode; t: number; giro: number; eixo: string }) {
  const { d } = usePalco();
  const cena = useTempo();
  const frame = useCurrentFrame();
  const assenta = useAssenta();
  if (frame < t) return null;
  const longe = 1 - trecho(frame, t - 2, t + 14);
  const p = Math.max(0, frame) / ((cena?.frames ?? 90) + CAUDA);
  const lado = giro < 0 ? -1 : 1;
  // Chega mais torta do que fica e segue endireitando: o giro inteiro é para o mesmo lado.
  const torta = giro * (1 - (d.efeitos === "calmo" ? 0.15 : 0.4) * p) + lado * (longe * 7 + assenta * 3);
  return <AbsoluteFill style={{ transform: `translate(${longe * 40}px, ${longe * 120 + assenta * 50}px) rotate(${torta}deg)`, transformOrigin: eixo }}>{children}</AbsoluteFill>;
}

/** Peça que cai na mesa: vem maior e torta, encosta, e depois só treme de leve a cada meio segundo. */
function Peca({ children, t, giro, semente, eixo = "540px 960px", tranco = 1 }: { children: ReactNode; t: number; giro: number; semente: number; eixo?: string; /** Força do arranque: a folha que leva a frase anda junto com ela. */ tranco?: number }) {
  const { d } = usePalco();
  const arranca = useArranque() * tranco;
  const frame = useQuadro();
  if (frame < t) return null;
  const e = trecho(frame, t - 2.5, t + 7.5);
  const r = sorteio(semente + Math.floor(Math.max(0, frame - t) / 15));
  const treme = d.efeitos === "calmo" ? 0 : 1;
  const [x, y, g] = [(r() - 0.5) * 5 * treme, (r() - 0.5) * 5 * treme, (r() - 0.5) * 0.7 * treme];
  return <AbsoluteFill style={{ transform: `translate(${x + (1 - e) * 40}px, ${y - (1 - e) * 90 + arranca * 70}px) rotate(${giro + g + (1 - e + arranca * 0.8) * (giro < 0 ? 9 : -9)}deg) scale(${1 + (1 - e) * 0.22 + arranca * 0.05})`, transformOrigin: eixo }}>{children}</AbsoluteFill>;
}

function Mesa({ children, cor, solta, tira }: { children?: ReactNode; cor?: string; /** Cor da folha rasgada. */ solta?: string; tira?: "alto" | "baixo" }) {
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
          <AbsoluteFill style={{ background: solta ?? p.fundo2, clipPath: rasgo(1080, 560, d.semente + 5, 34, [false, false, true, false]), top: tira === "alto" ? 0 : -460, height: 560 }} />
          <AbsoluteFill style={{ background: solta ?? p.fundo2, clipPath: rasgo(1080, 670, d.semente + 6, 34, [true, false, false, false]), top: tira === "baixo" ? 1250 : 1660, height: 670 }} />
        </>
      )}
      {children}
      <Grao cor="#3a2a1a" alfa={0.06} />
    </AbsoluteFill>
  );
}

/** Foto colada: recorte rasgado, borda branca e fita. */
function Colada({ children, caixa, giro, t, semente, fita = "topo" }: { children: ReactNode; caixa: Caixa; giro: number; t: number; semente: number; fita?: "topo" | "cantos" | "nada" }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  const treme = (n: number) => (d.efeitos === "calmo" ? 0 : (sorteio(semente + n * 97 + Math.floor(Math.max(0, frame) / 15))() - 0.5) * 2.4);
  const meio = `${caixa.x + caixa.w / 2}px ${caixa.y + caixa.h / 2}px`;
  return (
    <Pousa t={t} giro={giro} eixo={meio}>
      <Papel caixa={caixa} semente={semente} borda={18} fundo={16}>
        {children}
      </Papel>
      {fita === "topo" && <Fita x={caixa.x + caixa.w / 2 - 105} y={caixa.y - 48} giro={-3 + treme(1)} />}
      {fita === "cantos" && (
        <>
          <Fita x={caixa.x - 78} y={caixa.y + 4} giro={-42 + treme(2)} w={190} />
          <Fita x={caixa.x + caixa.w - 112} y={caixa.y + 4} giro={41 + treme(3)} w={190} />
        </>
      )}
    </Pousa>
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
    const tons = tonsDe(p);
    const img = take.kind === "image";
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 430 }, { max: 190, min: 76, linha: 0.98 });
    const foto = { take, foco: cena.foco, frames, som: false };
    const tapa = useTapaRosto(take, { x: 30, y: 820, w: 1020, h: 1140 }, "medio");
    const topo = AREA.base - Math.round(pe) - 60;
    if (d.abertura === 1 && img && !cena.rosto)
      // A folha da casa atravessa a foto: em cima o prato, embaixo o detalhe, e a frase colada no meio.
      return (
        <Mesa>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topo + 40 }} modo="medio" mov="aproxima" />
          <Foto {...foto} caixa={{ x: 0, y: 1480, w: 1080, h: 440 }} modo="detalhe" mov="desliza" />
          <Peca t={-10} giro={1.2} semente={d.semente} eixo={`540px ${topo + pe / 2 + 46}px`} tranco={0.35}>
            <Papel caixa={{ x: -40, y: topo - 34, w: 1160, h: pe + 160 }} semente={d.semente} borda={0} cor="#fffdf8" fundo={40} sombra={0.3} lados={[true, false, true, false]} />
            <Papel caixa={{ x: -40, y: topo - 12, w: 1160, h: pe + 116 }} semente={d.semente + 2} borda={0} cor={p.fundo2} fundo={34} sombra={0} lados={[true, false, true, false]} />
          </Peca>
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topo + 44, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={190} min={76} linha={0.98} cor={p.tinta2} fundo={p.fundo2} entrada="corta" atraso={-8} voz={voz} />
        </Mesa>
      );
    const detalhe = { x: 610, y: 1400, w: 420, h: 420 };
    return (
      <Mesa tira="baixo" solta={tons.casa.fundo}>
        <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 500 }} fonte={par.titulo} max={220} min={76} linha={0.96} cor={p.tinta} realce={p.destaque} entrada="corta" atraso={-8} voz={voz} />
        <Colada caixa={{ x: 30, y: 820, w: 1020, h: 1140 }} giro={-2.6} t={-8} semente={d.semente} fita="cantos">
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1020, h: 1140 }} modo="medio" mov="aproxima" />
        </Colada>
        {img && !tapa(detalhe) && (
          <Colada caixa={detalhe} giro={7} t={10} semente={d.semente + 31}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 420, h: 420 }} modo="detalhe" />
          </Colada>
        )}
      </Mesa>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const tempo = useTempo();
    const frame = useQuadro();
    const s = d.semente + from;
    const esp = cena.espelho;
    const img = take.kind === "image";
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames, from };
    // O fundo muda a cada cena, na ordem em que o olho descansa: apoio, claro, casa, escuro.
    const tom = tomDaCena(d, i);
    const letra = { texto, fonte: par.titulo, linha: 1, cor: tom.tinta, fundo: tom.fundo, realce: tom.fundo === d.paleta.fundo ? d.paleta.destaque : undefined, entrada: "corta" as const, voz };
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 330 }, { max: 170, min: 64, linha: 1 });
    const topoPe = AREA.base - Math.round(pe) - 10;
    // Tira estreita cortaria gente: com rosto na foto, só a janela grande.
    const alto = esp || !img || Boolean(cena.rosto);
    const janela: Caixa = alto ? { x: 40, y: 770, w: 1000, h: 1200 } : { x: 60, y: 180, w: 960, h: topoPe - 250 };
    const tapa = useTapaRosto(take, cena.layout === "bloco" ? { x: 0, y: 880, w: 1080, h: 1040 } : janela, cena.enquadramento);
    if (!texto)
      return (
        <Mesa cor={tom.fundo} solta={tom.solta} tira={esp ? "alto" : "baixo"}>
          <Colada caixa={{ x: 60, y: 230, w: 960, h: 1500 }} giro={esp ? 2.5 : -2.5} t={-5} semente={s} fita="cantos">
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 960, h: 1500 }} modo={cena.enquadramento} mov={cena.movimento} />
          </Colada>
        </Mesa>
      );
    if (cena.layout === "dupla" && img && !cena.rosto)
      // A frase entre o geral e o detalhe, os dois colados e saindo da mesa.
      return (
        <Mesa cor={tom.fundo} solta={tom.solta}>
          <Colada caixa={{ x: esp ? 150 : 30, y: 130, w: 900, h: 660 }} giro={esp ? 2.4 : -2.6} t={-5} semente={s}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 900, h: 660 }} modo="inteiro" mov={cena.movimento} />
          </Colada>
          <Colada caixa={{ x: esp ? 40 : 190, y: 1260, w: 850, h: 720 }} giro={esp ? -3 : 3} t={-2} semente={s + 13} fita="cantos">
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 850, h: 720 }} modo="detalhe" mov="aproxima" som={false} />
          </Colada>
          <Texto {...letra} caixa={{ x: AREA.esq, y: 850, w: COL_BAIXO, h: 340 }} max={180} min={64} ancora="meio" atraso={1} />
        </Mesa>
      );
    if (cena.layout === "bloco") {
      // A frase manda: folha rasgada em cima, foto saindo por baixo dela.
      const seta = { x: esp ? 720 : 150, y: 900, w: 210, h: 200 };
      return (
        <Mesa>
          <Foto {...foto} caixa={{ x: 0, y: 880, w: 1080, h: 1040 }} modo={cena.enquadramento} mov={cena.movimento} />
          <Peca t={-1} giro={0} semente={s}>
            <Papel caixa={{ x: -40, y: -60, w: 1160, h: 1010 }} semente={s} borda={0} cor="#fffdf8" fundo={42} lados={[false, false, true, false]} />
            <Papel caixa={{ x: -40, y: -60, w: 1160, h: 978 }} semente={s + 4} borda={0} cor={tom.fundo} fundo={36} sombra={0} lados={[false, false, true, false]} />
          </Peca>
          <Texto {...letra} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 580 }} max={240} min={72} linha={0.98} ancora="meio" atraso={1} />
          {tempo?.apoio === "seta" && !tapa(seta) && <Seta {...seta} e={trecho(frame, 30, 47)} cor="#fffdf8" espelho={esp} />}
        </Mesa>
      );
    }
    // Página: foto colada e a frase em cima, ou embaixo com a tira do detalhe fechando a folha.
    const seta = { x: alto ? 800 : 730, y: alto ? 840 : topoPe - 130, w: 190, h: 180 };
    return (
      <Mesa cor={tom.fundo} solta={tom.solta} tira={alto ? "baixo" : undefined}>
        {!alto && <Foto {...foto} caixa={{ x: 0, y: 1560, w: 1080, h: 360 }} modo="detalhe" mov="desliza" som={false} estilo={{ clipPath: rasgo(1080, 360, s + 5, 30, [true, false, false, false]) }} />}
        <Colada caixa={janela} giro={alto ? 2 : -2.2} t={-5} semente={s} fita={alto ? "topo" : "cantos"}>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: janela.w, h: janela.h }} modo={cena.enquadramento} mov={cena.movimento} />
        </Colada>
        <Texto {...letra} caixa={alto ? { x: AREA.esq, y: AREA.topo + 10, w: COL, h: 440 } : { x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} max={alto ? 210 : 170} min={64} ancora={alto ? "base" : "topo"} atraso={2} />
        {tempo?.apoio === "seta" && !tapa(seta) && <Seta {...seta} e={trecho(frame, 30, 47)} cor="#fffdf8" espelho={alto} />}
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
          <Colada caixa={{ x: d.fechamento ? 30 : 190, y: 1130, w: 860, h: 860 }} giro={d.fechamento ? -4 : 4} t={2} semente={d.semente + 71} fita="nada">
            <Foto take={ultima} caixa={{ x: 0, y: 0, w: 860, h: 860 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} som={false} />
          </Colada>
        )}
        <Peca t={-3} giro={-1.4} semente={d.semente + 81} eixo="540px 620px">
          <Papel caixa={{ x: 62, y: 240, w: 940, h: 660 }} semente={d.semente + 9} borda={0} cor={folha} fundo={16} />
          <Fita x={430} y={206} giro={-2} />
          <Texto texto={cta} caixa={{ x: 120, y: 300, w: 820, h: 540 }} fonte={par.titulo} max={210} min={84} linha={0.98} ancora="meio" cor={p.tinta} realce={p.destaque} fundo={folha} entrada="corta" atraso={0} voz={voz} />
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
