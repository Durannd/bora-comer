// Vitrine: o produto no palco. Fundo de cor limpa com luz de estúdio, uma janela só para a foto, um feixe de luz
// que passa nela, câmera lenta e contínua. Profundidade vem de três planos que andam em passos diferentes.
import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre, misturar, razao } from "../../../../convex/lib/direcao";
import { Foto, SAI, trecho, useAssunto, usePalco, VAIVEM, type Caixa } from "./base";
import { COL, COL_BAIXO, Qr, TELA, type Sistema } from "./comum";
import { Rotulo, Texto, useAltura } from "./texto";

/** Plano que anda devagar com a câmera: quanto maior o k, mais perto de quem olha. */
function Plano({ k, frames, children }: { k: number; frames: number; children: ReactNode }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  const p = Math.max(0, frame) / Math.max(1, frames);
  const f = d.efeitos === "calmo" ? 0.5 : 1;
  return <AbsoluteFill style={{ transform: `translateY(${(0.5 - p) * 60 * k * f}px) scale(${1 + 0.035 * k * p * f})`, transformOrigin: "540px 820px" }}>{children}</AbsoluteFill>;
}

/** Fundo infinito de estúdio: uma cor, luz no centro e o chão um tom abaixo. */
function Estudio({ cor, children, chao = 1330 }: { cor: string; children?: ReactNode; chao?: number }) {
  const claro = misturar(cor, "#ffffff", razao(cor, "#000000") > 10 ? 0.5 : 0.16);
  const escuro = misturar(cor, "#000000", 0.1);
  return (
    <AbsoluteFill style={{ background: cor, overflow: "hidden" }}>
      <AbsoluteFill style={{ background: `radial-gradient(circle at 540px 760px, ${claro} 0px, ${cor} 900px)` }} />
      <div style={{ position: "absolute", left: 0, top: chao, width: 1080, height: 1920 - chao, background: `linear-gradient(180deg, ${escuro} 0%, ${cor} 100%)` }} />
      {children}
    </AbsoluteFill>
  );
}

/** Janela da foto: cresce até o lugar e recebe um feixe de luz. */
function Janela({ caixa, raio, children, t = 0, luz = 16 }: { caixa: Caixa; raio: string; children: ReactNode; t?: number; luz?: number }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  const e = trecho(frame, t, t + 22, SAI);
  const f = trecho(frame, luz, luz + 26, VAIVEM);
  const alcance = caixa.w + caixa.h * 0.5 + 400;
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, borderRadius: raio, overflow: "hidden", transform: `translateY(${(1 - e) * 150}px) scale(${0.9 + 0.1 * e})`, transformOrigin: "50% 100%" }}>
      {children}
      {d.efeitos !== "calmo" && f > 0 && f < 1 && (
        <div style={{ position: "absolute", left: -caixa.h * 0.25 - 300 + alcance * f, top: -caixa.h * 0.1, width: 220, height: caixa.h * 1.2, transform: "rotate(16deg)", background: "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0) 100%)" }} />
      )}
    </div>
  );
}

/** Sombra no chão, embaixo do palco. */
const Sombra = ({ y, w }: { y: number; w: number }) => <div style={{ position: "absolute", left: 540 - w / 2, top: y - 34, width: w, height: 68, background: "radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0) 70%)" }} />;

const Cabeca = ({ cor, y = AREA.topo }: { cor: string; y?: number }) => {
  const { marca, par } = usePalco();
  return marca ? (
    <Rotulo x={AREA.esq} y={y} w={COL} cor={cor} fonte={par.corpo} px={36} espaco={0}>
      {marca}
    </Rotulo>
  ) : null;
};

const ARCO = "420px 420px 36px 36px";

export const Vitrine: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <Estudio cor={d.paleta.fundo}>{children}</Estudio>;
  },
  Titulo({ texto, caixa, voz, atraso = 4, max = 160, invertido }) {
    const { d, par } = usePalco();
    return <Texto texto={texto} caixa={caixa} fonte={par.titulo} max={max} min={60} linha={1} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} realce={invertido ? undefined : d.paleta.destaque} voz={voz} atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const cor = d.abertura === 1;
    const [fundo, tinta] = cor ? [p.fundo2, p.tinta2] : [p.fundo, p.tinta];
    const h = useAltura(texto, par.titulo, { w: COL, h: 420 }, { max: 176, min: 76, linha: 0.98 });
    const topo = AREA.topo + Math.round(h) + 70;
    return (
      <Estudio cor={fundo} chao={1500}>
        <Plano k={0.5} frames={frames}>
          <div style={{ position: "absolute", left: -160, top: topo + 120, width: 1400, height: 1400, borderRadius: "50%", background: cor ? misturar(p.fundo2, "#ffffff", 0.12) : misturar(p.fundo, p.fundo2, 0.16) }} />
        </Plano>
        <Plano k={1.3} frames={frames}>
          <Sombra y={1836} w={960} />
          <Janela caixa={{ x: 110, y: topo, w: 860, h: 1836 - topo }} raio={ARCO} t={-14} luz={10}>
            <Foto take={take} caixa={{ x: 0, y: 0, w: 860, h: 1836 - topo }} foco={cena.foco} modo="medio" mov="aproxima" forca={0.1} frames={frames} som={false} />
          </Janela>
        </Plano>
        <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: h + 6 }} fonte={par.titulo} max={176} min={76} linha={0.98} cor={tinta} fundo={fundo} realce={cor ? undefined : p.destaque} atraso={-8} voz={voz} />
      </Estudio>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const frame = useCurrentFrame();
    const p = d.paleta;
    const esp = cena.espelho;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames, from };
    // Uma cena na cor da casa, outra no claro: o palco muda de luz.
    const cor = (i + d.abertura) % 2 === 0;
    const [fundo, tinta] = cor ? [p.fundo2, p.tinta2] : [p.fundo, p.tinta];
    const assunto = useAssunto(take, TELA, cena.foco, cena.enquadramento);
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO, h: 300 }, { max: 150, min: 60, linha: 1 });
    const topoPe = AREA.base - Math.round(pe);
    const realce = cor ? undefined : p.destaque;
    const letra = { texto, fonte: par.titulo, max: 150, min: 60, linha: 1, cor: tinta, fundo, realce, voz };
    if (!texto) return <Foto {...foto} caixa={TELA} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />;
    if (cena.layout === "cheia" && faixaLivre(assunto, pe + 120) === "baixo") {
      // Foto na tela toda e uma bandeja clara que sobe com a frase.
      const e = trecho(frame, 0, 20);
      const topo = topoPe - 70;
      return (
        <AbsoluteFill style={{ background: fundo }}>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: topo + 230 }} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />
          <div style={{ position: "absolute", left: 0, top: topo + (1 - e) * 160, width: 1080, height: 1920 - topo, background: fundo, borderRadius: "64px 64px 0px 0px" }} />
          <Texto {...letra} caixa={{ x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} atraso={10} />
        </AbsoluteFill>
      );
    }
    // A abertura já mostrou a 1ª foto no arco: a 1ª cena mostra de perto, na lente.
    const layout = i === 0 && cena.layout === "palco" ? "close" : cena.layout;
    if (layout === "close") {
      // Lente: o detalhe num círculo enorme que escapa da tela e anda mais rápido que a letra.
      const D = 1180;
      const x = esp ? -330 : 230;
      return (
        <Estudio cor={fundo} chao={1920}>
          <Plano k={1.8} frames={frames}>
            <Janela caixa={{ x, y: 700, w: D, h: D }} raio="50%" t={-4}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: D, h: D }} modo="close" mov="aproxima" forca={0.14} />
            </Janela>
          </Plano>
          <Texto {...letra} max={190} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 400 }} atraso={5} ancora="base" />
        </Estudio>
      );
    }
    if (layout === "palco" || layout === "cheia") {
      const base = topoPe - 70;
      return (
        <Estudio cor={fundo} chao={base - 130}>
          <Plano k={1.3} frames={frames}>
            <Sombra y={base} w={900} />
            <Janela caixa={{ x: 130, y: 250, w: 820, h: base - 250 }} raio={ARCO} t={-3}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: 820, h: base - 250 }} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />
            </Janela>
          </Plano>
          <Texto {...letra} caixa={{ x: AREA.esq, y: topoPe, w: COL_BAIXO, h: pe + 6 }} atraso={7} />
        </Estudio>
      );
    }
    // Página: a frase em cima e a foto num cartão largo que nasce do chão.
    return (
      <Estudio cor={fundo} chao={1920}>
        <Cabeca cor={tinta} />
        <Texto {...letra} max={176} caixa={{ x: AREA.esq, y: AREA.topo + 70, w: COL, h: 400 }} atraso={4} />
        <Plano k={1.1} frames={frames}>
          <Janela caixa={{ x: 40, y: 770, w: 1000, h: 1250 }} raio="72px" t={-3}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 1000, h: 1250 }} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />
          </Janela>
        </Plano>
      </Estudio>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, voz, frames }) {
    const { d, par } = usePalco();
    const frame = useCurrentFrame();
    const p = d.paleta;
    const comFoto = ultima && !ctaUrl;
    const linha = comFoto ? 700 : 1010;
    const e = trecho(frame, 8, 26);
    return (
      <Estudio cor={p.fundo2} chao={1600}>
        <Texto texto={cta} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: linha - AREA.topo - 40 }} fonte={par.titulo} max={220} min={84} linha={0.96} ancora="base" cor={p.tinta2} fundo={p.fundo2} atraso={1} voz={voz} />
        <div style={{ opacity: e, transform: `translateY(${(1 - e) * 24}px)` }}>
          {logo && <div style={{ position: "absolute", left: AREA.esq, top: linha + 14, borderRadius: 28, overflow: "hidden" }}>{logo}</div>}
          <Rotulo x={AREA.esq + (logo ? 154 : 0)} y={linha + 16} w={COL_BAIXO - (logo ? 154 : 0)} cor={p.tinta2} fonte={par.titulo} px={58} espaco={-0.02}>
            {nome ?? handle ?? ""}
          </Rotulo>
          {nome && handle && (
            <Rotulo x={AREA.esq + (logo ? 154 : 0)} y={linha + 92} w={COL_BAIXO - (logo ? 154 : 0)} cor={p.tinta2} fonte={par.corpo} px={40} espaco={0}>
              {handle}
            </Rotulo>
          )}
        </div>
        <Qr url={ctaUrl} x={AREA.esq} y={1220} cor={p.tinta2} texto="Aponte a câmera" />
        {comFoto && ultima && (
          <Plano k={1.2} frames={frames}>
            <Janela caixa={{ x: 130, y: 930, w: 820, h: 1100 }} raio={ARCO} t={0} luz={18}>
              <Foto take={ultima} caixa={{ x: 0, y: 0, w: 820, h: 1100 }} foco={cena?.foco} modo="medio" mov="aproxima" forca={0.08} frames={frames} som={false} />
            </Janela>
          </Plano>
        )}
      </Estudio>
    );
  },
};
