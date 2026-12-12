// Os quatro estilos da direção de arte. Cada um é um sistema: a grade, a letra, o ritmo e a forma de usar a
// foto mudam juntos. Cada estilo entrega Abertura (gancho), Cena e Fecho (chamada final), mais o Titulo
// que o personagem usa quando apresenta.
import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre, type Cena as CenaDir, type Estilo } from "../../../../convex/lib/direcao";
import type { ReelTake } from "../timeline";
import { QrCode } from "../qr";
import { Cartazao, Foto, Grao, Rotulo, Texto, trecho, useAltura, useAssunto, usePalco, type Caixa, type CenaProps, type Voz } from "./base";

export type AberturaProps = { texto: string; take: ReelTake; cena: CenaDir; frames: number; voz?: Voz };
export type FechoProps = { cta: string; nome?: string; handle?: string; logo?: ReactNode; ctaUrl?: string; ultima?: ReelTake; cena?: CenaDir; voz?: Voz; frames: number };
export type TituloProps = { texto: string; caixa: Caixa; voz?: Voz; atraso?: number; max?: number; invertido?: boolean };
type Sistema = { Fundo: (p: { children?: ReactNode }) => ReactNode; Titulo: (p: TituloProps) => ReactNode; Abertura: (p: AberturaProps) => ReactNode; Cena: (p: CenaProps) => ReactNode; Fecho: (p: FechoProps) => ReactNode };

const TELA: Caixa = { x: 0, y: 0, w: 1080, h: 1920 };
const COL = AREA.dir - AREA.esq;
const COL_BAIXO = AREA.dirBaixo - AREA.esq;

function Qr({ url, x, y, cor, texto }: { url?: string; x: number; y: number; cor: string; texto: string }) {
  const { par } = usePalco();
  const frame = useCurrentFrame();
  if (!url) return null;
  return (
    <div style={{ opacity: trecho(frame, 16, 26) }}>
      <div style={{ position: "absolute", left: x, top: y, background: "#fff", padding: 8 }}>
        <QrCode url={url} size={180} />
      </div>
      <Rotulo x={x + 224} y={y + 56} w={300} cor={cor} fonte={par.corpo} px={36}>
        {texto}
      </Rotulo>
    </div>
  );
}

// ======================================================================= Revista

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
      <div style={{ position: "absolute", left: AREA.esq, top: AREA.topo + 56, width: COL, height: 3, background: cor }} />
    </>
  );
}

const Revista: Sistema = {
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
    if (d.abertura === 1)
      return (
        <AbsoluteFill style={{ background: p.fundo2 }}>
          <Foto take={take} caixa={{ x: 0, y: 0, w: 1080, h: topoPe }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} som={false} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: topoPe + 54, w: COL_BAIXO, h: pe + 6 }} fonte={par.titulo} max={200} min={76} linha={0.94} cor={p.tinta2} atraso={-8} voz={voz} />
        </AbsoluteFill>
      );
    return (
      <Revista.Fundo>
        <CabecaRevista cor={p.tinta} />
        <Texto texto={texto} caixa={{ x: AREA.esq, y: 336, w: COL, h: 520 }} fonte={par.titulo} max={230} min={76} linha={0.92} cor={p.tinta} realce={p.destaque} atraso={-8} voz={voz} />
        <Foto take={take} caixa={{ x: AREA.esq, y: 900, w: 1080 - AREA.esq, h: 1020 }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} som={false} />
      </Revista.Fundo>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par, total } = usePalco();
    const p = d.paleta;
    const folio = `${i + 1}/${total}`;
    const foto = { take, foco: cena.foco, mov: cena.movimento, frames, from };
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
          <Foto {...foto} caixa={{ x: esp ? 0 : AREA.esq, y: 350, w: 1080 - AREA.esq, h: 1570 }} modo={cena.enquadramento} />
        </Revista.Fundo>
      );
    const h = cartao + 96;
    const faixa = faixaLivre(assunto, h);
    if (cena.layout === "sangria" && faixa) {
      const y = faixa === "alto" ? AREA.topo : AREA.base - h;
      return (
        <AbsoluteFill>
          <Foto {...foto} caixa={TELA} modo={cena.enquadramento} />
          <div style={{ position: "absolute", left: AREA.esq, top: y, width: COL_BAIXO, height: h, background: p.fundo, overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 0, top: 0, width: 12, height: h, background: p.destaque }} />
            <Texto texto={texto} caixa={{ x: 52, y: 44, w: COL_BAIXO - 96, h: cartao + 4 }} fonte={par.titulo} max={112} min={60} linha={1} cor={p.tinta} realce={p.destaque} voz={voz} />
          </div>
        </AbsoluteFill>
      );
    }
    if (cena.layout === "detalhe" && take.kind === "image") {
      return (
        <Revista.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: 900 }} modo="inteiro" />
          <div style={{ position: "absolute", left: esp ? 500 : 0, top: 900, width: 580, height: 1020, background: p.fundo2 }} />
          <Foto {...foto} caixa={{ x: esp ? 0 : 580, y: 900, w: 500, h: 1020 }} modo="detalhe" mov="aproxima" forca={0.14} som={false} />
          <Texto texto={texto} caixa={{ x: esp ? 548 : AREA.esq, y: 960, w: esp ? 382 : 460, h: 560 }} fonte={par.enfase} max={136} min={56} linha={1} ancora="meio" cor={p.tinta2} voz={voz} atraso={6} />
        </Revista.Fundo>
      );
    }
    if (cena.layout === "citacao")
      return (
        <AbsoluteFill style={{ background: p.fundo2 }}>
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo + 10, w: COL, h: 680 }} fonte={par.enfase} max={230} min={76} linha={0.98} ancora="meio" cor={p.tinta2} voz={voz} />
          <Foto {...foto} caixa={{ x: 0, y: 1010, w: 1080, h: 910 }} modo={cena.enquadramento} />
          <Grao cor="#1a0f08" alfa={0.06} />
        </AbsoluteFill>
      );
    // Página: texto em cima e foto sangrando embaixo, ou o contrário.
    if (!esp)
      return (
        <Revista.Fundo>
          <CabecaRevista cor={p.tinta} folio={folio} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: 344, w: COL, h: 380 }} fonte={par.titulo} max={210} min={64} linha={0.96} ancora="meio" cor={p.tinta} realce={p.destaque} voz={voz} />
          <Foto {...foto} caixa={{ x: esp ? 0 : AREA.esq, y: 770, w: 1080 - AREA.esq, h: 1150 }} modo={cena.enquadramento} />
        </Revista.Fundo>
      );
    return (
      <Revista.Fundo>
        <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topoPe }} modo={cena.enquadramento} />
        <div style={{ position: "absolute", left: 0, top: topoPe, width: 1080, height: 1920 - topoPe, background: p.fundo2 }} />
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
        <div style={{ position: "absolute", left: AREA.esq, top: claro ? 806 : 1050, width: COL_BAIXO, height: 3, background: tinta }} />
        {logo && <div style={{ position: "absolute", left: AREA.esq, top: claro ? 838 : 1084 }}>{logo}</div>}
        <Texto texto={nome ?? handle ?? ""} caixa={{ x: AREA.esq + (logo ? 150 : 0), y: claro ? 834 : 1080, w: COL_BAIXO - (logo ? 150 : 0), h: 84 }} fonte={par.enfase} max={76} min={44} linha={1.05} cor={tinta} atraso={8} />
        {nome && handle && (
          <Rotulo x={AREA.esq + (logo ? 150 : 0)} y={claro ? 920 : 1168} w={COL_BAIXO - (logo ? 150 : 0)} cor={tinta} fonte={par.corpo} px={40}>
            {handle}
          </Rotulo>
        )}
        {!claro && <Qr url={ctaUrl} x={AREA.esq} y={1280} cor={tinta} texto="Aponte a câmera" />}
        {!claro && !ctaUrl && ultima && <Foto take={ultima} caixa={{ x: AREA.esq, y: 1290, w: 1080 - AREA.esq, h: 630 }} foco={cena?.foco} modo="medio" mov="afasta" frames={frames} som={false} />}
        <Grao cor="#1a0f08" alfa={0.06} />
      </AbsoluteFill>
    );
  },
};

// ======================================================================= Cartaz

const SECO = "contrast(1.14) saturate(1.12)";

const Cartaz: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <AbsoluteFill style={{ background: d.paleta.fundo }}>{children}</AbsoluteFill>;
  },
  Titulo({ texto, caixa, voz, atraso = 0, max = 420, invertido }) {
    const { d, par } = usePalco();
    void voz;
    return <Cartazao texto={texto} caixa={caixa} fonte={par.titulo} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} max={max} atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const alto = d.abertura === 0;
    return (
      <AbsoluteFill style={{ background: p.fundo }}>
        <Foto take={take} caixa={alto ? { x: 0, y: 1010, w: 1080, h: 910 } : { x: 0, y: 0, w: 1080, h: 790 }} foco={cena.foco} modo="medio" mov="aproxima" frames={frames} filtro={SECO} som={false} />
        {!alto && <Foto take={take} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} foco={cena.foco} modo="close" frames={frames} filtro={SECO} som={false} />}
        <Cartazao texto={texto} caixa={alto ? { x: AREA.esq, y: AREA.topo, w: COL, h: 710 } : { x: AREA.esq, y: 840, w: COL, h: 680 }} fonte={par.titulo} cor={p.tinta} atraso={-4} />
      </AbsoluteFill>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = { take, foco: cena.foco, mov: cena.movimento, frames, from, filtro: SECO };
    // As cenas alternam o painel: cor da casa, escuro, cor da casa.
    const inv = (i + (d.semente % 2)) % 2 === 1;
    const [fundo, tinta] = inv ? [p.fundo2, p.tinta2] : [p.fundo, p.tinta];
    const ps = texto.split(/\s+/).filter(Boolean);
    const assunto = useAssunto(take, TELA, cena.foco, cena.enquadramento);
    if (!texto) return <Foto {...foto} caixa={TELA} modo={cena.enquadramento} />;
    if (cena.layout === "janela" && ps.length >= 2) {
      const meio = Math.ceil(ps.length / 2);
      return (
        <AbsoluteFill style={{ background: fundo }}>
          <Cartazao texto={ps.slice(0, meio).join(" ")} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 340 }} fonte={par.titulo} cor={tinta} ancora="base" />
          <Foto {...foto} caixa={{ x: 0, y: 630, w: 1080, h: 540 }} modo={cena.enquadramento} />
          <Cartazao texto={ps.slice(meio).join(" ")} caixa={{ x: AREA.esq, y: 1210, w: COL_BAIXO, h: 310 }} fonte={par.titulo} cor={tinta} atraso={5} ancora="meio" />
          <Foto {...foto} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} modo="detalhe" som={false} />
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
    const alto = cena.espelho;
    return (
      <AbsoluteFill style={{ background: fundo }}>
        <Foto {...foto} caixa={alto ? { x: 0, y: 960, w: 1080, h: 960 } : { x: 0, y: 0, w: 1080, h: 900 }} modo={cena.enquadramento} />
        {!alto && <Foto {...foto} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} modo="detalhe" som={false} />}
        <Cartazao texto={texto} caixa={alto ? { x: AREA.esq, y: AREA.topo, w: COL, h: 660 } : { x: AREA.esq, y: 950, w: COL_BAIXO, h: 570 }} fonte={par.titulo} cor={tinta} voz={voz} ancora={alto ? "base" : "meio"} />
      </AbsoluteFill>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = d.fechamento === 1 && ultima;
    return (
      <AbsoluteFill style={{ background: p.fundo }}>
        <Cartazao texto={cta} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: foto ? 560 : 830 }} fonte={par.titulo} cor={p.tinta} />
        {foto && ultima && <Foto take={ultima} caixa={{ x: 0, y: 1100, w: 1080, h: 820 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} filtro={SECO} som={false} />}
        <div style={{ position: "absolute", left: 0, top: foto ? 850 : 1130, width: 1080, height: foto ? 250 : 800, background: p.fundo2 }} />
        {!foto && ultima && <Foto take={ultima} caixa={{ x: 0, y: 1570, w: 1080, h: 350 }} foco={cena?.foco} modo="medio" mov="parado" frames={frames} filtro={SECO} som={false} />}
        {logo && <div style={{ position: "absolute", left: AREA.esq, top: foto ? 900 : 1180 }}>{logo}</div>}
        <Cartazao texto={nome ?? handle ?? ""} caixa={{ x: AREA.esq + (logo ? 150 : 0), y: foto ? 896 : 1180, w: (ctaUrl && !logo ? 560 : COL_BAIXO) - (logo ? 150 : 0), h: 130 }} fonte={par.titulo} cor={p.tinta2} atraso={6} max={150} />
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

// ======================================================================= Bastidor

/** Câmera na mão: deriva pequena e irregular, igual no mesmo quadro em qualquer render. */
function Mao({ children, k = 1 }: { children: ReactNode; k?: number }) {
  const f = useCurrentFrame();
  const x = (Math.sin(f * 0.11) * 5 + Math.sin(f * 0.29 + 1.3) * 2.4) * k;
  const y = (Math.cos(f * 0.13 + 0.6) * 5 + Math.sin(f * 0.23) * 2.6) * k;
  return <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) rotate(${Math.sin(f * 0.07) * 0.25 * k}deg) scale(1.025)` }}>{children}</AbsoluteFill>;
}

const CRU = "contrast(1.1) saturate(0.88)";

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

const Bastidor: Sistema = {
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
    const foto = { take, foco: cena.foco, frames, from, filtro: CRU };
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

// ======================================================================= Cinema

const NOITE = "contrast(1.1) saturate(1) brightness(0.9)";
/** Vídeo de cozinha já vem escuro: ganha luz em vez de perder. */
const NOITE_VIDEO = "contrast(1.02) saturate(1.06) brightness(1.3)";
const noite = (t: ReelTake) => (t.kind === "video" ? NOITE_VIDEO : NOITE);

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

const Cinema: Sistema = {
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
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    return (
      <Cinema.Fundo>
        <Foto take={take} caixa={TELA} foco={cena.foco} modo="medio" mov="aproxima" forca={0.12} frames={frames} filtro={noite(take)} som={false} />
        <Veu onde={onde} />
        <Texto texto={texto} caixa={{ x: AREA.esq, y: onde === "alto" ? AREA.topo : AREA.base - 440, w: onde === "alto" ? COL : COL_BAIXO, h: 440 }} fonte={par.enfase} max={176} min={84} linha={1} ancora={onde === "alto" ? "topo" : "base"} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={-16} sai={frames - 9} voz={voz} />
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
  Cena({ take, cena, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const foto = { take, foco: cena.foco, frames: frames + 20, from, filtro: noite(take) };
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
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    if (texto && !onde)
      return (
        <Cinema.Fundo>
          <Foto {...foto} caixa={{ x: 0, y: AREA.topo + topo - 30, w: 1080, h: 1700 - topo }} modo={revela ? "inteiro" : modo} mov={revela ? "afasta" : cena.movimento} forca={revela ? 0.34 : 0.12} />
          <AbsoluteFill style={{ background: `linear-gradient(180deg, ${p.fundo} 0px, ${p.fundo} ${AREA.topo + topo - 10}px, rgba(6,4,3,0) ${AREA.topo + topo + 240}px)` }} />
          <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: topo + 6 }} fonte={par.enfase} max={160} min={64} linha={1.02} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />
          <Grao cor="#ffffff" alfa={0.07} vivo />
        </Cinema.Fundo>
      );
    return (
      <Cinema.Fundo>
        {revela ? <Foto {...foto} caixa={TELA} modo="inteiro" mov="afasta" forca={0.34} /> : <Foto {...foto} caixa={TELA} modo={modo} mov={cena.movimento} forca={0.12} />}
        {texto && onde && <Veu onde={onde} />}
        {texto && <Texto texto={texto} caixa={{ x: AREA.esq, y: onde === "alto" ? AREA.topo : AREA.base - 340, w: onde === "alto" ? COL : COL_BAIXO, h: 340 }} fonte={par.enfase} max={132} min={64} linha={1.04} ancora={onde === "alto" ? "topo" : "base"} cor={p.tinta} realce={p.destaque} entrada="suave" atraso={16} sai={frames - 9} voz={voz} />}
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    return (
      <Cinema.Fundo>
        {ultima && (
          <>
            <Foto take={ultima} caixa={TELA} foco={cena?.foco} modo={d.fechamento === 1 ? "close" : "medio"} mov="aproxima" forca={0.1} frames={frames} filtro="contrast(1.05) saturate(0.85) brightness(0.42)" som={false} />
            <AbsoluteFill style={{ background: "rgba(6,4,3,0.42)" }} />
          </>
        )}
        {logo && <div style={{ position: "absolute", left: 475, top: 330 }}>{logo}</div>}
        <Rotulo x={AREA.esq} y={500} w={COL} cor={p.tinta} fonte={par.corpo} px={48} alinhar="center">
          {nome ?? handle ?? ""}
        </Rotulo>
        <Texto texto={cta} caixa={{ x: AREA.esq, y: 600, w: COL, h: 460 }} fonte={par.enfase} max={200} min={92} linha={1} alinhar="centro" ancora="meio" cor={p.tinta} realce={p.destaque} entrada="suave" atraso={2} voz={voz} />
        {nome && handle && (
          <Rotulo x={AREA.esq} y={1110} w={COL} cor={p.tinta} fonte={par.corpo} px={42} alinhar="center">
            {handle}
          </Rotulo>
        )}
        {ctaUrl && (
          <div style={{ position: "absolute", left: 442, top: 1230, background: "#fff", padding: 8 }}>
            <QrCode url={ctaUrl} size={180} />
          </div>
        )}
        <Grao cor="#ffffff" alfa={0.07} vivo />
      </Cinema.Fundo>
    );
  },
};

// ======================================================================= Letreiro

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

export const SISTEMAS: Record<Estilo, Sistema> = { revista: Revista, cartaz: Cartaz, bastidor: Bastidor, cinema: Cinema };
export { CRU, NOITE, SECO };
