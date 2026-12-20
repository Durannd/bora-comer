// Cinema: foto inteira, escura, movimento lento.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre } from "../../../../convex/lib/direcao";
import type { ReelTake } from "../timeline";
import { QrCode } from "../qr";
import { Foto, Grao, trecho, useAssunto, usePalco, VAIVEM } from "./base";
import { Rotulo, Texto, useAltura } from "./texto";
import { COL, COL_BAIXO, TELA, type Sistema } from "./comum";

export const NOITE = "contrast(1.1) saturate(1) brightness(0.9)";
/** Vídeo de cozinha já vem escuro: ganha luz em vez de perder. */
const NOITE_VIDEO = "contrast(1.02) saturate(1.06) brightness(1.3)";
export const noite = (t: ReelTake) => (t.kind === "video" ? NOITE_VIDEO : NOITE);

function Veu({ onde }: { onde: "alto" | "baixo" }) {
  // Sombra só do lado do texto; o assunto fica limpo.
  return (
    <AbsoluteFill
      style={{
        background:
          onde === "alto"
            ? "linear-gradient(180deg, rgba(6,4,3,0.94) 0%, rgba(6,4,3,0.82) 24%, rgba(6,4,3,0.5) 36%, rgba(6,4,3,0) 52%, rgba(6,4,3,0.3) 100%)"
            : "linear-gradient(0deg, rgba(6,4,3,0.92) 0%, rgba(6,4,3,0.8) 28%, rgba(6,4,3,0.55) 40%, rgba(6,4,3,0) 56%, rgba(6,4,3,0.12) 100%)",
      }}
    />
  );
}

/** Barras de tela de cinema que se fecham devagar e um fio de luz quente que atravessa a cena. */
function Tela({ abre }: { abre?: boolean }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  if (!d.efeitos) return null;
  // Fecham uma vez, na abertura; daí em diante a tela já é essa.
  const h = abre ? 150 * trecho(frame, 1, 18) : 150;
  const x = -700 + frame * 11;
  return (
    <>
      {d.efeitos !== "calmo" && x < 1500 && <div style={{ position: "absolute", left: x, top: -300, width: 620, height: 2500, transform: "rotate(14deg)", background: "linear-gradient(90deg, rgba(255,170,90,0) 0%, rgba(255,186,110,0.1) 50%, rgba(255,170,90,0) 100%)" }} />}
      <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: h, background: "#050403" }} />
      <div style={{ position: "absolute", left: 0, top: 1920 - h, width: 1080, height: h, background: "#050403" }} />
    </>
  );
}

export const Cinema: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <AbsoluteFill style={{ background: d.paleta.fundo }}>{children}</AbsoluteFill>;
  },
  Titulo({ texto, caixa, voz, atraso = 6, max = 150 }) {
    const { d, par } = usePalco();
    return <Texto texto={texto} caixa={caixa} fonte={par.enfase} max={max} min={64} linha={1.02} cor={d.paleta.tinta} realce={d.paleta.destaque} voz={voz} entrada="suave" atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const assunto = useAssunto(take, TELA, cena.foco, "medio");
    const onde = faixaLivre(assunto, 420);
    if (d.abertura === 1 || !onde)
      return (
        <Cinema.Fundo>
          <Foto take={take} caixa={{ x: 0, y: 760, w: 1080, h: 1160 }} foco={cena.foco} modo="medio" mov="aproxima" forca={0.12} frames={frames} filtro={noite(take)} som={false} />
          <AbsoluteFill style={{ background: `linear-gradient(180deg, ${p.fundo} 0px, ${p.fundo} 760px, rgba(6,4,3,0) 1060px)` }} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 500 }} fonte={par.enfase} max={190} min={84} linha={1} alinhar="centro" ancora="meio" cor={p.tinta} realce={p.destaque} entrada="suave" atraso={-16} sai={frames - 9} voz={voz} />
          <Tela abre />
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    return (
      <Cinema.Fundo>
        <Foto take={take} caixa={TELA} foco={cena.foco} modo="medio" mov="aproxima" forca={0.12} frames={frames} filtro={noite(take)} som={false} />
        <Veu onde={onde} />
        <Texto texto={texto} caixa={{ x: AREA.esq, y: onde === "alto" ? AREA.topo : AREA.base - 440, w: onde === "alto" ? COL : COL_BAIXO, h: 440 }} fonte={par.enfase} max={176} min={84} linha={1} ancora={onde === "alto" ? "topo" : "base"} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={-16} sai={frames - 9} voz={voz} />
        <Tela abre />
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
  Cena({ take, cena, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames: frames + 20, from, filtro: noite(take) };
    const modo = cena.layout === "close" ? ("close" as const) : cena.enquadramento;
    const assunto = useAssunto(take, TELA, cena.foco, modo);
    const pe = Math.round(useAltura(texto, par.enfase, { w: COL_BAIXO, h: 300 }, { max: 140, min: 64, linha: 1.02 }));
    const topo = Math.round(useAltura(texto, par.enfase, { w: COL, h: 360 }, { max: 160, min: 64, linha: 1.02 }));
    const topoPe = AREA.base - pe;
    if (cena.layout === "horizonte")
      return (
        <Cinema.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: texto ? 190 : 420, w: 1080, h: texto ? topoPe - 240 : 1080 }} modo="inteiro" mov={cena.movimento === "parado" ? "aproxima" : cena.movimento} forca={0.1} />
          {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} fonte={par.enfase} max={140} min={64} linha={1.02} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />}
          <Tela />
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    const onde = faixaLivre(assunto, 340);
    const revela = cena.layout === "revela";
    // Assunto ocupando tudo: a foto desce e o texto entra no escuro, acima dela.
    if (texto && !onde && cena.espelho)
      return (
        <Cinema.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topoPe + 60 }} modo={revela ? "inteiro" : modo} mov={revela ? "afasta" : cena.movimento} forca={revela ? 0.34 : 0.12} />
          <AbsoluteFill style={{ background: `linear-gradient(0deg, ${p.fundo} 0px, ${p.fundo} ${1920 - topoPe - 20}px, rgba(6,4,3,0) ${1920 - topoPe + 220}px)` }} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} fonte={par.enfase} max={140} min={64} linha={1.02} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />
          <Tela />
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    if (texto && !onde)
      return (
        <Cinema.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: AREA.topo + topo - 30, w: 1080, h: 1700 - topo }} modo={revela ? "inteiro" : modo} mov={revela ? "afasta" : cena.movimento} forca={revela ? 0.34 : 0.12} />
          <AbsoluteFill style={{ background: `linear-gradient(180deg, ${p.fundo} 0px, ${p.fundo} ${AREA.topo + topo - 10}px, rgba(6,4,3,0) ${AREA.topo + topo + 240}px)` }} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: topo + 6 }} fonte={par.enfase} max={160} min={64} linha={1.02} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />
          <Tela />
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    return (
      <Cinema.Fundo>
        {revela ? <Foto {...foto} caixa={TELA} modo="inteiro" mov="afasta" forca={0.34} /> : <Foto {...foto} caixa={TELA} modo={modo} mov={cena.movimento} forca={0.12} />}
        {texto && onde && <Veu onde={onde} />}
        {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: onde === "alto" ? AREA.topo : AREA.base - 340, w: onde === "alto" ? COL : COL_BAIXO, h: 340 }} fonte={par.enfase} max={132} min={64} linha={1.04} ancora={onde === "alto" ? "topo" : "base"} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />}
        <Tela />
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    // Com gente na foto, a chamada fica no escuro de cima e a pessoa inteira embaixo: nunca letra sobre o rosto.
    const gente = Boolean(d.efeitos && cena?.rosto && ultima);
    const sobe = gente ? -210 : 0;
    return (
      <Cinema.Fundo>
        {gente && ultima && !ctaUrl && (
          <>
            <Foto take={ultima} caixa={{ x: 0, y: 900, w: 1080, h: 1020 }} foco={cena?.foco} modo="medio" mov="aproxima" forca={0.1} frames={frames} filtro={noite(ultima)} som={false} />
            <div style={{ position: "absolute", left: 0, top: 890, width: 1080, height: 200, background: `linear-gradient(${p.fundo}, ${p.fundo}00)` }} />
          </>
        )}
        {!gente && ultima && (
          <>
            <Foto take={ultima} caixa={TELA} foco={cena?.foco} modo={d.fechamento === 1 ? "close" : "medio"} mov="aproxima" forca={0.1} frames={frames} filtro={`contrast(1.05) saturate(0.85) brightness(${d.efeitos ? 0.56 : 0.42})`} som={false} />
            <AbsoluteFill style={{ background: "rgba(6,4,3,0.42)" }} />
          </>
        )}
        {logo && !gente && <div style={{ position: "absolute", left: 475, top: 330 }}>{logo}</div>}
        <Rotulo x={AREA.esq} y={500 + sobe} w={COL} cor={p.tinta} fonte={par.corpo} px={48} alinhar="center">
          {nome ?? handle ?? ""}
        </Rotulo>
        <Texto texto={cta} caixa={{ x: AREA.esq, y: 600 + sobe, w: COL, h: gente ? 340 : 460 }} fonte={par.enfase} max={200} min={92} linha={1} alinhar="centro" ancora="meio" cor={p.tinta} realce={p.destaque} entrada="suave" atraso={2} voz={voz} />
        {nome && handle && (
          <Rotulo x={AREA.esq} y={gente ? 770 : 1110} w={COL} cor={p.tinta} fonte={par.corpo} px={42} alinhar="center">
            {handle}
          </Rotulo>
        )}
        {ctaUrl && (
          <div style={{ position: "absolute", left: 442, top: 1230, background: "#fff", padding: 8 }}>
            <QrCode url={ctaUrl} size={180} />
          </div>
        )}
        <Tela />
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
};
