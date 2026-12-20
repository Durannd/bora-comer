// Cartaz: letra enorme e cor da casa.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre } from "../../../../convex/lib/direcao";
import { QrCode } from "../qr";
import { Foto, trecho, useAssunto, usePalco, useTempo } from "./base";
import { Faixa } from "./formas";
import { Cartazao, Rotulo } from "./texto";
import { COL, COL_BAIXO, TELA, type Sistema } from "./comum";

export const SECO = "contrast(1.14) saturate(1.12)";

/** Faixa com o nome da casa correndo na emenda entre a foto e a cor. */
function Corre({ y, inv, giro }: { y: number; inv: boolean; giro?: number }) {
  const { d, par, marca, handle } = usePalco();
  const cena = useTempo();
  const frame = useCurrentFrame();
  const nome = marca ?? handle;
  if (cena?.apoio !== "faixa" || !nome) return null;
  const p = d.paleta;
  const e = trecho(frame, 3, 17);
  return (
    <AbsoluteFill style={{ transform: `translateX(${(1 - e) * (inv ? -1200 : 1200)}px)` }}>
      <Faixa y={y} h={84} texto={nome} fonte={par.titulo} fundo={inv ? p.fundo : p.fundo2} tinta={inv ? p.tinta : p.tinta2} anda={(inv ? -1 : 1) * frame * 3.2} giro={giro} />
    </AbsoluteFill>
  );
}

export const Cartaz: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <AbsoluteFill style={{ background: d.paleta.fundo }}>{children}</AbsoluteFill>;
  },
  Titulo({ texto, caixa, voz, atraso = 0, max = 420, invertido }) {
    const { d, par } = usePalco();
    void voz;
    return <Cartazao texto={texto} caixa={caixa} fonte={par.titulo} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} max={max} atraso={atraso} fundo={invertido ? d.paleta.fundo2 : d.paleta.fundo} />;
  },
  Abertura({ texto, take, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const alto = d.abertura === 0 || Boolean(d.efeitos && cena.rosto);
    return (
      <AbsoluteFill style={{ background: p.fundo }}>
        <Foto take={take} caixa={alto ? { x: 0, y: 1010, w: 1080, h: 910 } : { x: 0, y: 0, w: 1080, h: 790 }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} filtro={SECO} som={false} />
        {!alto && <Foto take={take} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} foco={cena.foco} modo="close" frames={frames} filtro={SECO} som={false} />}
        <Cartazao texto={texto} caixa={alto ? { x: AREA.esq, y: AREA.topo, w: COL, h: 710 } : { x: AREA.esq, y: 840, w: COL, h: 680 }} fonte={par.titulo} cor={p.tinta} atraso={-4} ancora={d.efeitos && !alto ? "meio" : "topo"} />
      </AbsoluteFill>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, mov: cena.movimento, frames, from, filtro: SECO };
    // As cenas alternam o painel: cor da casa, escuro, cor da casa.
    const inv = (i + (d.semente % 2)) % 2 === 1;
    const [fundo, tinta] = inv ? [p.fundo2, p.tinta2] : [p.fundo, p.tinta];
    const ps = texto.split(/\s+/).filter(Boolean);
    const assunto = useAssunto(take, TELA, cena.foco, cena.enquadramento);
    if (!texto) return <Foto {...foto} caixa={TELA} modo={cena.enquadramento} />;
    if (cena.layout === "janela" && ps.length >= 2 && !(d.efeitos && cena.rosto)) {
      const meio = Math.ceil(ps.length / 2);
      return (
        <AbsoluteFill style={{ background: fundo }}>
          <Cartazao texto={ps.slice(0, meio).join(" ")} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 340 }} fonte={par.titulo} cor={tinta} fundo={fundo} ancora="base" />
          <Foto {...foto} caixa={{ x: 0, y: 630, w: 1080, h: 540 }} modo={cena.enquadramento} />
          <Cartazao texto={ps.slice(meio).join(" ")} caixa={{ x: AREA.esq, y: 1210, w: COL_BAIXO, h: 310 }} fonte={par.titulo} cor={tinta} fundo={fundo} atraso={5} ancora="meio" />
          <Foto {...foto} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} modo="detalhe" som={false} entra="abre" />
        </AbsoluteFill>
      );
    }
    const faixa = faixaLivre(assunto, 420);
    if (cena.layout === "cheia" && faixa) {
      const alto = faixa === "alto";
      return (
        <AbsoluteFill>
          <Foto {...foto} caixa={TELA} modo={cena.enquadramento} />
          <Cartazao texto={texto} caixa={{ x: alto ? AREA.esq : AREA.esq, y: alto ? AREA.topo : AREA.base - 420, w: alto ? 860 : COL_BAIXO, h: 420 }} fonte={par.titulo} cor={p.tinta} placa={p.fundo} max={220} ancora={alto ? "topo" : "base"} />
        </AbsoluteFill>
      );
    }
    const alto = cena.espelho || Boolean(d.efeitos && cena.rosto);
    return (
      <AbsoluteFill style={{ background: fundo }}>
        <Foto {...foto} caixa={alto ? { x: 0, y: 960, w: 1080, h: 960 } : { x: 0, y: 0, w: 1080, h: 900 }} modo={cena.enquadramento} />
        {!alto && <Foto {...foto} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} modo="detalhe" som={false} />}
        <Cartazao texto={texto} caixa={alto ? { x: AREA.esq, y: AREA.topo, w: COL, h: 660 } : { x: AREA.esq, y: 950, w: COL_BAIXO, h: 570 }} fonte={par.titulo} cor={tinta} fundo={fundo} voz={voz} ancora={alto ? "base" : "meio"} />
        <Corre y={alto ? 918 : 858} inv={inv} giro={-2} />
      </AbsoluteFill>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    // Na tira baixa não cabe gente: com rosto na foto, a janela é a grande.
    const foto = (d.fechamento === 1 || (d.efeitos && cena?.rosto)) && ultima;
    return (
      <AbsoluteFill style={{ background: p.fundo }}>
        <Cartazao texto={cta} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: foto ? 560 : 830 }} fonte={par.titulo} cor={p.tinta} />
        {foto && ultima && <Foto take={ultima} caixa={{ x: 0, y: 1100, w: 1080, h: 820 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} filtro={SECO} som={false} />}
        <div style={{ position: "absolute", left: 0, top: foto ? 850 : 1130, width: 1080, height: foto ? 250 : 800, background: p.fundo2 }} />
        {!foto && ultima && <Foto take={ultima} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} foco={cena?.foco} modo="medio" mov="parado" frames={frames} filtro={SECO} som={false} />}
        {logo && <div style={{ position: "absolute", left: AREA.esq, top: foto ? 900 : 1180 }}>{logo}</div>}
        <Cartazao texto={nome ?? handle ?? ""} caixa={{ x: AREA.esq + (logo ? 150 : 0), y: foto ? 896 : 1180, w: (ctaUrl && !logo ? 560 : COL_BAIXO) - (logo ? 150 : 0), h: 130 }} fonte={par.titulo} cor={p.tinta2} fundo={p.fundo2} atraso={6} max={150} />
        {nome && handle && (
          <Rotulo x={AREA.esq + (logo ? 150 : 0)} y={foto ? 1024 : 1340} w={560} cor={p.tinta2} fonte={par.corpo} px={42}>
            {handle}
          </Rotulo>
        )}
        {ctaUrl && !logo && (
          <div style={{ position: "absolute", left: 722, top: foto ? 871 : 1180, background: "#fff", padding: 8 }}>
            <QrCode url={ctaUrl} size={192} />
          </div>
        )}
      </AbsoluteFill>
    );
  },
};
