// Vitrine: o produto no palco. Fundo de cor limpa com luz de estúdio, uma janela só para a foto, um feixe de luz
// que passa nela, câmera lenta e contínua. Profundidade vem de três planos que andam em passos diferentes.
import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, faixaLivre, misturar, razao } from "../../../../convex/lib/direcao";
import { Foto, meioDaCena, MOLA, SAI, trecho, useArranque, useAssunto, usePalco, useTapaRosto, useTempo, VAIVEM, type Caixa } from "./base";
import { tomDaCena, tonsDe } from "./cores";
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
  const t2 = meioDaCena(useTempo(), d.batida) + 10;
  // A luz passa na entrada e volta no segundo tempo da cena.
  const f = frame >= t2 ? trecho(frame, t2, t2 + 30, VAIVEM) : trecho(frame, luz, luz + 26, VAIVEM);
  const arranca = useArranque();
  const alcance = caixa.w + caixa.h * 0.5 + 400;
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, borderRadius: raio, overflow: "hidden", transform: `translateY(${(1 - e) * 150 + arranca * 70}px) scale(${0.9 + 0.1 * e + arranca * 0.07})`, transformOrigin: "50% 100%" }}>
      {children}
      {d.efeitos !== "calmo" && f > 0 && f < 1 && (
        <div style={{ position: "absolute", left: -caixa.h * 0.25 - 300 + alcance * f, top: -caixa.h * 0.1, width: 220, height: caixa.h * 1.2, transform: "rotate(16deg)", background: "linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.42) 50%, rgba(255,255,255,0) 100%)" }} />
      )}
    </div>
  );
}

/** Sombra no chão, embaixo do palco. */
const Sombra = ({ y, w }: { y: number; w: number }) => <div style={{ position: "absolute", left: 540 - w / 2, top: y - 34, width: w, height: 68, background: "radial-gradient(ellipse at 50% 50%, rgba(0,0,0,0.32) 0%, rgba(0,0,0,0) 70%)" }} />;

/** Disco de cor atrás do palco: a segunda cor da cena, no plano mais fundo. */
function Disco({ x, y, r, cor, frames }: { x: number; y: number; r: number; cor: string; frames: number }) {
  const frame = useCurrentFrame();
  const arranca = useArranque();
  const { d } = usePalco();
  const e = useTempo()?.abertura ? 1 : trecho(frame, 0, 24);
  const R = r * (0.75 + 0.25 * e) * (1 - arranca * 0.12) * (d.efeitos === "calmo" ? 1 : 1 + (0.14 * Math.max(0, frame)) / Math.max(1, frames));
  return (
    <Plano k={-0.8} frames={frames}>
      <div style={{ position: "absolute", left: x - R, top: y - R, width: R * 2, height: R * 2, borderRadius: "50%", background: cor }} />
    </Plano>
  );
}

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
    const tons = tonsDe(p);
    const cor = d.abertura === 1;
    const tom = cor ? tons.casa : tons.claro;
    const h = useAltura(texto, par.titulo, { w: COL, h: 420 }, { max: 176, min: 76, linha: 0.98 });
    const topo = AREA.topo + Math.round(h) + 70;
    return (
      <Estudio cor={tom.fundo} chao={1500}>
        <Disco x={540} y={topo + 830} r={680} cor={cor ? tons.apoio.fundo : misturar(p.fundo, p.fundo2, 0.3)} frames={frames} />
        <Plano k={1.3} frames={frames}>
          <Sombra y={1900} w={960} />
          <Janela caixa={{ x: 110, y: topo, w: 860, h: 1900 - topo }} raio={ARCO} t={-14} luz={8}>
            <Foto take={take} caixa={{ x: 0, y: 0, w: 860, h: 1900 - topo }} foco={cena.foco} modo="medio" mov="aproxima" forca={0.1} frames={frames} som={false} />
          </Janela>
        </Plano>
        <Texto texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: h + 6 }} fonte={par.titulo} max={176} min={76} linha={0.98} cor={tom.tinta} fundo={tom.fundo} realce={cor ? undefined : p.destaque} atraso={-8} voz={voz} />
      </Estudio>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const frame = useCurrentFrame();
    const p = d.paleta;
    const esp = cena.espelho;
    const img = take.kind === "image";
    const foto = { take, rampa: cena.rampa, foco: cena.foco, frames, from };
    // O palco troca de luz a cada cena: escuro, claro, apoio e a cor da casa, sem repetir a da abertura.
    const tom = tomDaCena(d, i);
    const { fundo, tinta } = tom;
    const assunto = useAssunto(take, TELA, cena.foco, cena.enquadramento);
    const pe = useAltura(texto, par.titulo, { w: COL_BAIXO - 70, h: 300 }, { max: 150, min: 60, linha: 1 });
    const h = useAltura(texto, par.titulo, { w: COL, h: 380 }, { max: 180, min: 64, linha: 1 });
    const letra = { texto, fonte: par.titulo, min: 60, linha: 1, cor: tinta, fundo, realce: fundo === p.fundo ? p.destaque : undefined, voz };
    const tempo = useTempo();
    const palco: Caixa = { x: 110, y: AREA.topo + Math.round(h) + 70, w: 860, h: 1900 - AREA.topo - Math.round(h) - 70 };
    const tapa = useTapaRosto(take, palco, cena.enquadramento);
    if (!texto) return <Foto {...foto} caixa={TELA} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />;
    if (cena.layout === "cheia" && faixaLivre(assunto, pe + 130) === "baixo") {
      // Foto na tela toda e um cartão que sobe com a frase.
      const e = trecho(frame, 0, 20);
      const cartao: Caixa = { x: 36, y: AREA.base - Math.round(pe) - 80, w: COL_BAIXO + 60, h: Math.round(pe) + 110 };
      return (
        <AbsoluteFill style={{ background: fundo }}>
          <Foto {...foto} caixa={TELA} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />
          <AbsoluteFill style={{ transform: `translateY(${(1 - e) * 260}px)`, opacity: Math.min(1, e * 3) }}>
            <div style={{ position: "absolute", left: cartao.x, top: cartao.y, width: cartao.w, height: cartao.h, background: fundo, borderRadius: 56 }} />
            <Texto {...letra} max={150} caixa={{ x: AREA.esq + 24, y: cartao.y + 54, w: COL_BAIXO - 70, h: pe + 6 }} atraso={8} />
          </AbsoluteFill>
        </AbsoluteFill>
      );
    }
    // A abertura já mostrou a 1ª foto no arco: a 1ª cena mostra de perto, na lente.
    const layout = i === 0 && cena.layout === "palco" ? "close" : cena.layout;
    if (layout === "close") {
      // Lente: um círculo enorme que escapa da tela. O assunto fica no meio da parte que se vê, não no meio do círculo.
      const D = 1240;
      const x = esp ? -330 : 170;
      return (
        <Estudio cor={fundo} chao={1920}>
          <Disco x={esp ? 1000 : 80} y={1080} r={420} cor={tom.solta} frames={frames} />
          <Plano k={1.8} frames={frames}>
            <Janela caixa={{ x, y: 690, w: D, h: D }} raio="50%" t={-9}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: D, h: D }} modo="medio" mov="aproxima" forca={0.12} desvio={{ x: x + D / 2 - 540 - (esp ? -60 : 60), y: 0 }} />
            </Janela>
          </Plano>
          <Texto {...letra} max={190} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 400 }} atraso={5} ancora="base" />
        </Estudio>
      );
    }
    if (layout === "palco" || layout === "cheia") {
      // O produto no arco e, no segundo tempo, uma lente pequena com o detalhe.
      const R = 430;
      const lente: Caixa = { x: esp ? 36 : 1044 - R, y: 1400, w: R, h: R };
      const t2 = meioDaCena(tempo, d.batida) - 6;
      const abre = trecho(frame, t2, t2 + 16, MOLA);
      return (
        <Estudio cor={fundo} chao={1560}>
          <Disco x={540} y={palco.y + 800} r={620} cor={tom.solta} frames={frames} />
          <Plano k={1.3} frames={frames}>
            <Sombra y={1900} w={900} />
            <Janela caixa={palco} raio={ARCO} t={-9}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: palco.w, h: palco.h }} modo={cena.enquadramento} mov={cena.movimento} forca={0.1} />
            </Janela>
          </Plano>
          {img && cena.foco && abre > 0 && !tapa(lente) && (
            <div style={{ position: "absolute", left: lente.x, top: lente.y, width: R, height: R, borderRadius: "50%", overflow: "hidden", border: `12px solid ${fundo}`, transform: `scale(${abre})` }}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: R, h: R }} modo="detalhe" mov="aproxima" som={false} golpe={false} />
            </div>
          )}
          <Texto {...letra} max={180} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: h + 6 }} atraso={5} />
        </Estudio>
      );
    }
    // Página: a frase em cima e a foto num cartão largo que nasce do chão.
    return (
      <Estudio cor={fundo} chao={1920}>
        <Cabeca cor={tinta} />
        <Texto {...letra} max={176} caixa={{ x: AREA.esq, y: AREA.topo + 70, w: COL, h: 400 }} atraso={4} />
        <Plano k={1.1} frames={frames}>
          <Janela caixa={{ x: 40, y: 770, w: 1000, h: 1250 }} raio="72px" t={-9}>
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
        {comFoto && <Disco x={540} y={1720} r={640} cor={tonsDe(p).apoio.fundo} frames={frames} />}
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
