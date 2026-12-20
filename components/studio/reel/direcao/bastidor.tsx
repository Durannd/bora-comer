// Bastidor: corte seco e registro do dia a dia.
import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre } from "../../../../convex/lib/direcao";
import { Foto, Grao, trecho, useAssunto, usePalco } from "./base";
import { Texto, useAltura } from "./texto";
import { COL, COL_BAIXO, Qr, TELA, type Sistema } from "./comum";

/** Câmera na mão: deriva pequena e irregular, igual no mesmo quadro em qualquer render. */
function Mao({ children, k = 1 }: { children: ReactNode; k?: number }) {
  const f = useCurrentFrame();
  const x = (Math.sin(f * 0.11) * 5 + Math.sin(f * 0.29 + 1.3) * 2.4) * k;
  const y = (Math.cos(f * 0.13 + 0.6) * 5 + Math.sin(f * 0.23) * 2.6) * k;
  return <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) rotate(${Math.sin(f * 0.07) * 0.25 * k}deg) scale(1.025)` }}>{children}</AbsoluteFill>;
}

/** Cantos de foco: correm até o assunto, travam e somem. Só onde a frase não está em cima. */
function Mira({ caixa }: { caixa: { x: number; y: number; w: number; h: number } }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  if (!d.efeitos || d.efeitos === "calmo" || frame > 34) return null;
  const e = trecho(frame, 2, 14);
  const trava = frame >= 14 && frame < 20 && Math.floor((frame - 14) / 2) % 2 === 1;
  const k = 1.5 - 0.5 * e;
  const [w, h] = [caixa.w * k, caixa.h * k];
  const [x, y] = [caixa.x + (caixa.w - w) / 2, caixa.y + (caixa.h - h) / 2];
  const c = 58;
  const cantos = `M ${x} ${y + c} L ${x} ${y} L ${x + c} ${y} M ${x + w - c} ${y} L ${x + w} ${y} L ${x + w} ${y + c} M ${x + w} ${y + h - c} L ${x + w} ${y + h} L ${x + w - c} ${y + h} M ${x + c} ${y + h} L ${x} ${y + h} L ${x} ${y + h - c}`;
  return (
    <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", left: 0, top: 0, opacity: trava ? 0.25 : 1 - trecho(frame, 27, 34) }}>
      <path d={cantos} fill="none" stroke="#ffffff" strokeWidth={6} />
    </svg>
  );
}

export const CRU = "contrast(1.1) saturate(0.88)";

/** Nome comprido perde as últimas palavras, nunca letras. */
function nomeCurto(nome: string, max = 30) {
  let t = nome;
  while (t.length > max && t.includes(" ")) t = t.slice(0, t.lastIndexOf(" "));
  return t.replace(/\s+(e|de|da|do|das|dos|&)$/i, "").slice(0, max + 4);
}

function EtiquetaBastidor({ folio }: { folio?: string }) {
  const { par, marca, d } = usePalco();
  if (!marca && !folio) return null;
  const letra = { fontFamily: `"${par.corpo.familia}"`, fontWeight: par.corpo.peso, fontSize: 34, lineHeight: "60px", whiteSpace: "nowrap" as const };
  return (
    <div style={{ position: "absolute", left: AREA.esq, top: AREA.topo, height: 60, display: "flex", alignItems: "center", background: d.paleta.fundo, padding: "0 20px", gap: 20, maxWidth: COL, overflow: "hidden" }}>
      {marca && <span style={{ ...letra, color: d.paleta.tinta }}>{nomeCurto(marca)}</span>}
      {folio && <span style={{ ...letra, color: d.paleta.destaque }}>{folio}</span>}
    </div>
  );
}

/** Logo e @ da casa numa placa; nome comprido encolhe até caber na coluna. */
function Placa({ x, y, logo, texto, cor, fundo }: { x: number; y: number; logo?: ReactNode; texto: string; cor: string; fundo: string }) {
  const { par } = usePalco();
  const px = texto.length > 26 ? 34 : texto.length > 20 ? 40 : 48;
  return (
    <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "stretch", height: 126 }}>
      {logo}
      <div style={{ display: "flex", alignItems: "center", background: fundo, padding: "0 30px" }}>
        <span style={{ fontFamily: `"${par.corpo.familia}"`, fontWeight: par.corpo.peso, fontSize: px, color: cor, whiteSpace: "nowrap" }}>{texto}</span>
      </div>
    </div>
  );
}

export const Bastidor: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <AbsoluteFill style={{ background: d.paleta.fundo }}>{children}</AbsoluteFill>;
  },
  Titulo({ texto, caixa, voz, atraso = 2, max = 130 }) {
    const { d, par } = usePalco();
    return <Texto texto={texto} caixa={caixa} fonte={par.titulo} max={max} min={60} linha={1.02} cor={d.paleta.tinta} realce={d.paleta.destaque} voz={voz} entrada="corta" atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames }) {
    const { d, par } = usePalco();
    const frame = useCurrentFrame();
    // Três cortes secos na mesma foto já no primeiro segundo e meio.
    const corte = frame < 16 ? 0 : frame < 30 ? 1 : 2;
    const modo = (["medio", "close", "inteiro"] as const)[take.kind === "image" ? corte : 0];
    const assunto = useAssunto(take, TELA, cena.foco, "medio");
    // Texto sobre a foto só quando a parte de baixo está livre; senão, a faixa separa os dois.
    const faixa = d.abertura === 1 || faixaLivre(assunto, 500) !== "baixo";
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 480 }, { max: 170, min: 76, linha: 0.98 });
    const topoPe = AREA.base - Math.round(pe) - 54;
    return (
      <Bastidor.Fundo>
        <Mao>
          <Foto take={take} caixa={faixa ? { x: 0, y: 0, w: 1080, h: topoPe + 14 } : TELA} foco={cena.foco} modo={modo} frames={frames} filtro={CRU} som={false} desvio={corte === 1 ? { x: 120, y: 60 } : undefined} />
        </Mao>
        {faixa ? (
          <>
            <div style={{ position: "absolute", left: 0, top: topoPe, width: 1080, height: 1920 - topoPe, background: d.paleta.fundo }} />
            <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 54, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={170} min={76} linha={0.98} cor={d.paleta.tinta} entrada="corta" atraso={-9} />
          </>
        ) : (
          <Texto texto={texto} caixa={{ x: AREA.esq, y: 1020, w: COL_BAIXO, h: 500 }} fonte={par.titulo} max={128} min={76} linha={1} cor={d.paleta.tinta2} tarja={d.paleta.fundo2} entrada="corta" ancora="base" atraso={-9} />
        )}
        <EtiquetaBastidor />
        <Grao cor="#ffffff" alfa={0.1} vivo />
      </Bastidor.Fundo>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par, total } = usePalco();
    const frame = useCurrentFrame();
    const p = d.paleta;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames, from, filtro: CRU };
    const folio = `${i + 1}/${total}`;
    const assunto = useAssunto(take, TELA, cena.foco, "inteiro");
    const img = take.kind === "image";
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 300 }, { max: 136, min: 60, linha: 1 });
    const topoPe = AREA.base - Math.round(pe) - 54;
    // Corte dentro da cena: do plano geral para o detalhe, sem transição.
    const corte = img && frames >= 40 && frame >= Math.round(frames * 0.48);
    if (cena.layout === "dupla" && img)
      return (
        <Bastidor.Fundo>
          <Mao k={0.7}>
            <Foto {...foto} caixa={{ x: -20, y: -20, w: 1120, h: 860 }} modo="inteiro" />
            {frame >= 7 && <Foto {...foto} caixa={{ x: -20, y: texto ? 1170 : 860, w: 1120, h: texto ? 780 : 1080 }} modo="detalhe" som={false} />}
          </Mao>
          {texto && <div style={{ position: "absolute", left: 0, top: 830, width: 1080, height: 350, background: p.fundo }} />}
          {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: 862, w: COL_BAIXO, h: 286 }} fonte={par.titulo} max={124} min={60} linha={1.02} ancora="meio" cor={p.tinta} realce={p.destaque} voz={voz} entrada="corta" atraso={3} />}
          <EtiquetaBastidor folio={folio} />
          <Grao cor="#ffffff" alfa={0.1} vivo />
        </Bastidor.Fundo>
      );
    if (cena.layout === "contato" && img)
      return (
        <Bastidor.Fundo>
          <EtiquetaBastidor folio={folio} />
          {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: 344, w: COL, h: 256 }} fonte={par.titulo} max={122} min={60} linha={1} ancora="base" cor={p.tinta} realce={p.destaque} voz={voz} entrada="corta" atraso={0} />}
          <Foto {...foto} caixa={{ x: 0, y: texto ? 640 : 340, w: 1080, h: texto ? 1280 : 1580 }} modo={corte ? "detalhe" : "medio"} mov="aproxima" />
          <Grao cor="#ffffff" alfa={0.1} vivo />
        </Bastidor.Fundo>
      );
    const faixa = faixaLivre(assunto, 330);
    if (texto && !faixa)
      return (
        <Bastidor.Fundo>
          <Mao>
            <Foto {...foto} caixa={{ x: 0, y: -10, w: 1080, h: topoPe + 30 }} modo={corte ? "close" : "inteiro"} mov={cena.movimento} />
          </Mao>
          {cena.layout === "contato" && <Mira caixa={{ x: 210, y: Math.max(AREA.topo + 90, topoPe * 0.3), w: 660, h: topoPe * 0.48 }} />}
          <div style={{ position: "absolute", left: 0, top: topoPe, width: 1080, height: 1920 - topoPe, background: p.fundo }} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 50, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={136} min={60} linha={1} cor={p.tinta} realce={p.destaque} voz={voz} entrada="corta" atraso={2} />
          <EtiquetaBastidor folio={folio} />
          <Grao cor="#ffffff" alfa={0.1} vivo />
        </Bastidor.Fundo>
      );
    const alto = faixa === "alto";
    return (
      <Bastidor.Fundo>
        <Mao>
          <Foto {...foto} caixa={TELA} modo={corte ? "close" : "inteiro"} mov={cena.movimento} />
        </Mao>
        {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: alto ? 336 : AREA.base - 360, w: COL_BAIXO, h: 360 }} fonte={par.titulo} max={96} min={60} linha={1.02} cor={p.tinta} realce={p.destaque} tarja={p.fundo} ancora={alto ? "topo" : "base"} voz={voz} entrada="corta" atraso={2} />}
        <EtiquetaBastidor folio={folio} />
        <Grao cor="#ffffff" alfa={0.1} vivo />
      </Bastidor.Fundo>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = d.fechamento === 1 && ultima;
    if (foto && ultima && !ctaUrl)
      return (
        <Bastidor.Fundo>
          <Mao k={0.7}>
            <Foto take={ultima} caixa={{ x: -20, y: -20, w: 1120, h: 1960 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} filtro={CRU} som={false} />
          </Mao>
          <Texto texto={cta} caixa={{ x: AREA.esq, y: 900, w: COL_BAIXO, h: 440 }} fonte={par.titulo} max={150} min={76} linha={1} cor={p.tinta2} tarja={p.fundo2} ancora="base" entrada="corta" atraso={0} />
          <Placa x={AREA.esq} y={1372} logo={logo} texto={handle ?? nome ?? ""} cor={p.tinta} fundo={p.fundo} />
          <Grao cor="#ffffff" alfa={0.1} vivo />
        </Bastidor.Fundo>
      );
    return (
      <Bastidor.Fundo>
        <EtiquetaBastidor />
        <Texto texto={cta} caixa={{ x: AREA.esq, y: 350, w: COL, h: 440 }} fonte={par.titulo} max={210} min={84} linha={0.96} ancora="base" cor={p.tinta} realce={p.destaque} entrada="corta" atraso={0} voz={voz} />
        <Placa x={AREA.esq} y={846} logo={logo} texto={handle ?? nome ?? ""} cor={p.tinta2} fundo={p.fundo2} />
        <Qr url={ctaUrl} x={AREA.esq} y={1010} cor={p.tinta} texto="Aponte a câmera" />
        {ultima && <Foto take={ultima} caixa={{ x: 0, y: ctaUrl ? 1260 : 1010, w: 1080, h: ctaUrl ? 660 : 910 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} filtro={CRU} som={false} />}
        <Grao cor="#ffffff" alfa={0.1} vivo />
      </Bastidor.Fundo>
    );
  },
};
