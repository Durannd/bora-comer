// Revista: página impressa, com margem, filete e foto em respiro.
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre } from "../../../../convex/lib/direcao";
import { Foto, Grao, trecho, useArranque, useAssunto, usePalco } from "./base";
import { Rotulo, Texto, useAltura } from "./texto";
import { COL, COL_BAIXO, Fio, Qr, TELA, type Sistema } from "./comum";

function CabecaRevista({ cor, folio }: { cor: string; folio?: string }) {
  const { d, par, marca } = usePalco();
  return (
    <>
      <Rotulo x={AREA.esq} y={AREA.topo} w={folio ? 720 : COL} cor={cor} fonte={par.corpo} px={34} espaco={0.02}>
        {marca ?? ""}
      </Rotulo>
      {folio && (
        <Rotulo x={AREA.dir - 160} y={AREA.topo} w={160} cor={cor} fonte={par.corpo} px={34} alinhar="right">
          {folio}
        </Rotulo>
      )}
      {/* Faixa da cor da casa atrás da barra do Instagram: o topo da página fica preenchido e os ícones, legíveis. */}
      <div style={{ position: "absolute", left: 0, top: 0, width: 1080, height: 218, background: d.paleta.fundo2 }} />
      <Fio x={AREA.esq} y={AREA.topo + 56} w={COL} cor={cor} />
    </>
  );
}

export const Revista: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return (
      <AbsoluteFill style={{ background: d.paleta.fundo }}>
        {children}
        <Grao cor="#3a2a1a" alfa={0.07} />
      </AbsoluteFill>
    );
  },
  Titulo({ texto, caixa, voz, atraso = 4, max = 190, invertido }) {
    const { d, par } = usePalco();
    return <Texto texto={texto} caixa={caixa} fonte={par.titulo} max={max} min={64} linha={0.98} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} realce={invertido ? undefined : d.paleta.destaque} voz={voz} atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 400 }, { max: 200, min: 76, linha: 0.94 });
    const topoPe = AREA.base - Math.round(pe) - 54;
    const arranca = useArranque();
    const pe2 = d.efeitos && take.kind === "image" && !cena.rosto;
    if (d.abertura === 1 && (pe2 || !d.efeitos))
      return (
        <AbsoluteFill style={{ background: p.fundo2 }}>
          <Foto take={take} caixa={{ x: 0, y: 0, w: 1080, h: topoPe }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} som={false} />
          {pe2 && <Foto take={take} caixa={{ x: 0, y: 1590 + arranca * 120, w: 1080, h: 330 }} foco={cena.foco} modo="detalhe" mov="desliza" frames={frames} som={false} />}
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 54, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={200} min={76} linha={0.94} cor={p.tinta2} atraso={-8} voz={voz} />
        </AbsoluteFill>
      );
    return (
      <Revista.Fundo>
        <CabecaRevista cor={p.tinta} />
        <Texto texto={texto} caixa={{ x: AREA.esq, y: 336, w: COL, h: 520 }} fonte={par.titulo} max={230} min={76} linha={0.92} cor={p.tinta} realce={p.destaque} atraso={-8} voz={voz} />
        <Foto take={take} caixa={{ x: AREA.esq, y: 900, w: 1080 - AREA.esq, h: 1020 }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} som={false} estilo={arranca > 0.001 ? { clipPath: `inset(${(arranca * 190).toFixed(1)}px 0px 0px ${(arranca * 150).toFixed(1)}px)` } : undefined} />
      </Revista.Fundo>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par, total } = usePalco();
    const p = d.paleta;
    const frame = useCurrentFrame();
    // O cartão entra de lado, depois que a foto já tomou a tela.
    const chega = d.efeitos ? trecho(frame, 2, 20) : 1;
    const folio = `${i + 1}/${total}`;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, mov: cena.movimento, frames, from };
    const esp = cena.espelho;
    const cartao = useAltura(texto, par.titulo, { w: COL_BAIXO - 96, h: 320 }, { max: 112, min: 60, linha: 1 });
    // Texto embaixo encosta no fim da área segura; a foto fica com todo o resto.
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 330 }, { max: 190, min: 64, linha: 0.96 });
    const topoPe = AREA.base - Math.round(pe) - 54;
    const assunto = useAssunto(take, TELA, cena.foco, cena.enquadramento);
    if (!texto)
      return (
        <Revista.Fundo>
          <CabecaRevista cor={p.tinta} folio={folio} />
          <Foto {...foto} caixa={{ x: esp ? 0 : AREA.esq, y: 350, w: 1080 - AREA.esq, h: 1570 }} modo={cena.enquadramento} entra="baixo" />
        </Revista.Fundo>
      );
    const h = cartao + 96;
    const faixa = faixaLivre(assunto, h);
    if (cena.layout === "sangria" && faixa) {
      const y = faixa === "alto" ? AREA.topo : AREA.base - h;
      return (
        <AbsoluteFill>
          <Foto {...foto} caixa={TELA} modo={cena.enquadramento} />
          <div style={{ position: "absolute", left: AREA.esq, top: y, width: COL_BAIXO, height: h, background: p.fundo, overflow: "hidden", transform: chega < 1 ? `translateX(${(1 - chega) * -1080}px)` : undefined }}>
            <div style={{ position: "absolute", left: 0, top: 0, width: 12, height: h, background: p.destaque }} />
            <Texto texto={texto} caixa={{ x: 52, y: 44, w: COL_BAIXO - 96, h: cartao + 4 }} fonte={par.titulo} max={112} min={60} linha={1} cor={p.tinta} realce={p.destaque} voz={voz} />
          </div>
        </AbsoluteFill>
      );
    }
    if (cena.layout === "detalhe" && take.kind === "image" && !(d.efeitos && cena.rosto)) {
      const meio = d.efeitos ? 1060 : 900;
      return (
        <Revista.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: meio }} modo="inteiro" />
          <div style={{ position: "absolute", left: esp ? 500 : 0, top: meio, width: 580, height: 1920 - meio, background: p.fundo2 }} />
          <Foto {...foto} caixa={{ x: esp ? 0 : 580, y: meio, w: 500, h: 1920 - meio }} modo="detalhe" mov="aproxima" forca={0.14} som={false} entra="baixo" />
          <Texto texto={texto} caixa={{ x: esp ? 548 : AREA.esq, y: meio + 60, w: esp ? 382 : 460, h: d.efeitos ? 500 : 560 }} fonte={par.enfase} max={136} min={56} linha={1} ancora="meio" cor={p.tinta2} voz={voz} atraso={6} />
        </Revista.Fundo>
      );
    }
    if (cena.layout === "citacao")
      return (
        <AbsoluteFill style={{ background: p.fundo2 }}>
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 680 }} fonte={par.enfase} max={230} min={76} linha={0.98} ancora="meio" cor={p.tinta2} voz={voz} />
          <Foto {...foto} caixa={{ x: 0, y: 1010, w: 1080, h: 910 }} modo={cena.enquadramento} entra="abre" />
          <Grao cor="#1a0f08" alfa={0.06} />
        </AbsoluteFill>
      );
    // Página: texto em cima e foto sangrando embaixo, ou o contrário.
    const pe2 = Boolean(d.efeitos) && take.kind === "image" && !cena.rosto;
    if (!esp || (d.efeitos && !pe2))
      return (
        <Revista.Fundo>
          <CabecaRevista cor={p.tinta} folio={folio} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: 344, w: COL, h: 380 }} fonte={par.titulo} max={210} min={64} linha={0.96} ancora="meio" cor={p.tinta} realce={p.destaque} voz={voz} />
          <Foto {...foto} caixa={{ x: esp ? 0 : AREA.esq, y: 770, w: 1080 - AREA.esq, h: 1150 }} modo={cena.enquadramento} entra="baixo" aperta={34} />
        </Revista.Fundo>
      );
    return (
      <Revista.Fundo>
        <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topoPe }} modo={cena.enquadramento} />
        <div style={{ position: "absolute", left: 0, top: topoPe, width: 1080, height: 1920 - topoPe, background: p.fundo2 }} />
        {pe2 && <Foto {...foto} caixa={{ x: 0, y: 1590, w: 1080, h: 330 }} modo="detalhe" mov="desliza" som={false} entra="abre" />}
        <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 54, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={190} min={64} linha={0.96} cor={p.tinta2} voz={voz} />
      </Revista.Fundo>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const claro = d.fechamento === 1 && Boolean(ultima) && !ctaUrl;
    const tinta = claro ? p.tinta : p.tinta2;
    return (
      <AbsoluteFill style={{ background: claro ? p.fundo : p.fundo2 }}>
        {claro && ultima && <Foto take={ultima} caixa={{ x: 0, y: 1010, w: 1080, h: 910 }} foco={cena?.foco} modo="medio" mov="afasta" frames={frames} som={false} />}
        <Texto texto={cta} caixa={claro ? { x: AREA.esq, y: AREA.topo + 10, w: COL, h: 500 } : { x: AREA.esq, y: 290, w: COL, h: 700 }} fonte={par.titulo} max={250} min={84} linha={0.92} cor={tinta} voz={voz} atraso={2} />
        <Fio x={AREA.esq} y={claro ? 806 : 1050} w={COL_BAIXO} cor={tinta} atraso={6} />
        {logo && <div style={{ position: "absolute", left: AREA.esq, top: claro ? 838 : 1084 }}>{logo}</div>}
        <Texto texto={nome ?? handle ?? ""} caixa={{ x: AREA.esq + (logo ? 150 : 0), y: claro ? 834 : 1080, w: COL_BAIXO - (logo ? 150 : 0), h: 84 }} fonte={par.enfase} max={76} min={44} linha={1.05} cor={tinta} atraso={8} />
        {nome && handle && (
          <Rotulo x={AREA.esq + (logo ? 150 : 0)} y={claro ? 920 : 1168} w={COL_BAIXO - (logo ? 150 : 0)} cor={tinta} fonte={par.corpo} px={40}>
            {handle}
          </Rotulo>
        )}
        {!claro && <Qr url={ctaUrl} x={AREA.esq} y={1280} cor={tinta} texto="Aponte a câmera" />}
        {!claro && !ctaUrl && ultima && <Foto take={ultima} caixa={{ x: AREA.esq, y: 1290, w: 1080 - AREA.esq, h: 630 }} foco={cena?.foco} modo="medio" mov="afasta" frames={frames} som={false} entra="baixo" />}
        <Grao cor="#1a0f08" alfa={0.06} />
      </AbsoluteFill>
    );
  },
};
