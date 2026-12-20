// Retrô: placa de rua e rótulo antigo. Raios que giram atrás do produto, foto em medalhão, faixas de cor dos anos
// 70, letra com sombra chapada e grão de impressão por cima de tudo.
import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { AREA, misturar, razao, type Paleta } from "../../../../convex/lib/direcao";
import { QrCode } from "../qr";
import { Foto, Grao, meioDaCena, MOLA, trecho, useArranque, usePalco, useTapaRosto, useTempo, type Caixa } from "./base";
import { vestir } from "./cores";
import { COL, COL_BAIXO, type Sistema } from "./comum";
import { Raios, Selo } from "./formas";
import { Cartazao, Rotulo } from "./texto";

export const QUENTE = "contrast(1.1) saturate(1.08) sepia(0.14)";

/** Terceira cor do cartaz: a que o destaque usaria neste fundo. */
const acento = (p: Paleta, fundo: string, tinta: string) => {
  const c = vestir({ trecho: "", modo: "cor" }, fundo, tinta, p);
  return c.modo === "cor" ? c.letra : c.traco;
};

function Parede({ cor, children, x = 540, y = 1180, raios = true }: { cor: string; children?: ReactNode; x?: number; y?: number; raios?: boolean }) {
  const frame = useCurrentFrame();
  const { d } = usePalco();
  const claro = razao(cor, "#000000") > 8;
  const arranca = useArranque();
  return (
    <AbsoluteFill style={{ background: cor, overflow: "hidden" }}>
      {raios && <Raios x={x} y={y} giro={frame * (d.efeitos === "calmo" ? 0.08 : 0.34) - arranca * 34} cor={claro ? misturar(cor, "#7a3208", 0.14) : misturar(cor, "#ffffff", 0.1)} />}
      {children}
      {/* Grão de papel impresso por cima de tudo. */}
      <Grao cor={claro ? "#2a1408" : "#ffffff"} alfa={0.1} />
    </AbsoluteFill>
  );
}

/** Foto redonda com aro duplo, que chega girando um pouco e passa do ponto. */
function Medalhao({ cx, cy, r, aro, fio, t = 0, children }: { cx: number; cy: number; r: number; aro: string; fio: string; t?: number; children: ReactNode }) {
  const frame = useCurrentFrame();
  const e = trecho(frame, t, t + 16, MOLA);
  const R = r + 44;
  const { d } = usePalco();
  const arranca = useArranque();
  // No segundo tempo o medalhão dá um pulo curto, como prato girado na mesa.
  const t2 = meioDaCena(useTempo(), d.batida);
  const q = (frame - t2) / 18;
  const pulo = d.efeitos !== "calmo" && q > 0 && q < 1 ? Math.sin(q * Math.PI * 2) * (1 - q) : 0;
  return (
    <div style={{ position: "absolute", left: cx - R, top: cy - R, width: R * 2, height: R * 2, transform: `scale(${0.4 + 0.6 * e + arranca * 0.12 + pulo * 0.035}) rotate(${(1 - e) * -24 - arranca * 16 + pulo * 5}deg)`, opacity: frame >= t ? 1 : 0 }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: R * 2, height: R * 2, borderRadius: "50%", background: aro }} />
      <div style={{ position: "absolute", left: 14, top: 14, width: R * 2 - 28, height: R * 2 - 28, borderRadius: "50%", background: fio }} />
      <div style={{ position: "absolute", left: 22, top: 22, width: R * 2 - 44, height: R * 2 - 44, borderRadius: "50%", background: aro }} />
      <div style={{ position: "absolute", left: 44, top: 44, width: r * 2, height: r * 2, borderRadius: "50%", overflow: "hidden" }}>{children}</div>
    </div>
  );
}

/** Arcos concêntricos dos anos 70, que crescem um depois do outro de um canto. */
function Arcos({ x, y, cores, t = 0, base = 420, passo = 92 }: { x: number; y: number; cores: string[]; t?: number; base?: number; passo?: number }) {
  const frame = useCurrentFrame();
  return (
    <>
      {cores.map((c, i) => {
        const r = (base + passo * (cores.length - 1 - i)) * trecho(frame, t + i * 2, t + i * 2 + 22);
        return <div key={i} style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: c }} />;
      })}
    </>
  );
}

/** Placa esmaltada: fio por dentro e cantos redondos; com `luzes`, as lâmpadas correm em volta como letreiro. */
function Placa({ caixa, fundo, fio, children, t = 0, luzes }: { caixa: Caixa; fundo: string; fio: string; children?: ReactNode; t?: number; luzes?: string }) {
  const frame = useCurrentFrame();
  const e = trecho(frame, t, t + 15, MOLA);
  const lampadas: ReactNode[] = [];
  if (luzes) {
    const m = 30;
    const nx = Math.round((caixa.w - m * 2) / 74);
    const ny = Math.round((caixa.h - m * 2) / 74);
    const aceso = Math.floor(frame / 7);
    let n = 0;
    const ponto = (px: number, py: number) => lampadas.push(<div key={n} style={{ position: "absolute", left: px - 12, top: py - 12, width: 24, height: 24, borderRadius: "50%", background: luzes, opacity: (n++ + aceso) % 3 === 0 ? 0.35 : 1 }} />);
    for (let i = 0; i <= nx; i++) ponto(m + ((caixa.w - m * 2) * i) / nx, m);
    for (let i = 1; i <= ny; i++) ponto(caixa.w - m, m + ((caixa.h - m * 2) * i) / ny);
    for (let i = nx - 1; i >= 0; i--) ponto(m + ((caixa.w - m * 2) * i) / nx, caixa.h - m);
    for (let i = ny - 1; i >= 1; i--) ponto(m, m + ((caixa.h - m * 2) * i) / ny);
  }
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, transform: `scale(${0.82 + 0.18 * e}) rotate(${(1 - e) * -4}deg)`, opacity: frame >= t ? 1 : 0 }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: caixa.w, height: caixa.h, borderRadius: 64, background: fundo }} />
      {luzes ? lampadas : <div style={{ position: "absolute", left: 20, top: 20, width: caixa.w - 52, height: caixa.h - 52, borderRadius: 46, border: `6px solid ${fio}` }} />}
      {children}
    </div>
  );
}

function SeloDaCasa({ x, y, lado, fundo, tinta, sempre, t = 14, tapa }: { /** Diz se a peça cairia sobre um rosto. */ tapa?: (b: Caixa) => boolean; x: number; y: number; lado: number; fundo: string; tinta: string; sempre?: boolean; t?: number }) {
  const { marca, handle, par } = usePalco();
  const tempo = useTempo();
  const frame = useCurrentFrame();
  const nome = marca ?? handle;
  if (!nome || nome.length > 26 || !(sempre || tempo?.apoio === "selo") || tapa?.({ x, y, w: lado, h: lado })) return null;
  return <Selo x={x} y={y} lado={lado} texto={nome} fonte={par.corpo} fundo={fundo} tinta={tinta} giro={frame * 0.9} escala={trecho(frame, t, t + 14, MOLA)} />;
}

export const Retro: Sistema = {
  Fundo({ children }) {
    const { d } = usePalco();
    return <Parede cor={d.paleta.fundo}>{children}</Parede>;
  },
  Titulo({ texto, caixa, voz, atraso = 0, max = 360, invertido }) {
    const { d, par } = usePalco();
    void voz;
    return <Cartazao texto={texto} caixa={caixa} fonte={par.titulo} cor={invertido ? d.paleta.tinta2 : d.paleta.tinta} fundo={invertido ? d.paleta.fundo2 : d.paleta.fundo} max={max} atraso={atraso} />;
  },
  Abertura({ texto, take, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const ac = acento(p, p.fundo, p.tinta);
    const tapa = useTapaRosto(take, { x: 100, y: 900, w: 880, h: 880 }, "medio");
    if (d.abertura === 1)
      return (
        <Parede cor={p.fundo} raios={false}>
          <Arcos x={540} y={1960} base={700} passo={120} t={-14} cores={[misturar(p.fundo, p.fundo2, 0.35), ac, p.tinta]} />
          <div style={{ position: "absolute", left: 540 - 660, top: 1300, width: 1320, height: 1320, borderRadius: "50%", overflow: "hidden" }}>
            <Foto take={take} caixa={{ x: 0, y: 0, w: 1320, h: 1320 }} foco={cena.foco} modo="medio" mov="aproxima" forca={0.08} frames={frames} filtro={QUENTE} som={false} desvio={{ x: 0, y: 260 }} />
          </div>
          <Cartazao texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 700 }} fonte={par.titulo} cor={p.tinta} fundo={p.fundo} atraso={-4} sombra={p.fundo2} ancora="meio" />
        </Parede>
      );
    return (
      <Parede cor={p.fundo} y={1330}>
        <Medalhao cx={540} cy={1340} r={440} aro={p.tinta} fio={p.fundo} t={-12}>
          <Foto take={take} caixa={{ x: 0, y: 0, w: 880, h: 880 }} foco={cena.foco} modo="medio" mov="aproxima" forca={0.08} frames={frames} filtro={QUENTE} som={false} />
        </Medalhao>
        <Cartazao texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 570 }} fonte={par.titulo} cor={p.tinta} fundo={p.fundo} atraso={-4} sombra={p.fundo2} />
        <SeloDaCasa x={40} y={1540} lado={290} fundo={ac} tinta={razao(p.fundo2, ac) > 3 ? p.fundo2 : p.fundo} sempre tapa={tapa} />
      </Parede>
    );
  },
  Cena({ take, cena, i, frames, from, texto, voz }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const inv = (i + (d.semente % 2)) % 2 === 1;
    const creme = misturar("#fff1dc", p.fundo, 0.05);
    const esp = cena.espelho;
    const foto = { take, rampa: cena.rampa, foco: cena.foco, mov: cena.movimento, frames, from, filtro: QUENTE };
    const [fundo, tinta] = inv ? [p.fundo2, p.tinta2] : [p.fundo, p.tinta];
    const ac = acento(p, fundo, tinta);
    const bloco = esp ? { cx: 540, cy: 1400, r: 460 } : { cx: 600, cy: 1480, r: 600 };
    const tapa = useTapaRosto(take, cena.layout === "pagina" ? { x: (esp ? 480 : 600) - 540, y: 940, w: 1080, h: 1080 } : { x: bloco.cx - bloco.r, y: bloco.cy - bloco.r, w: bloco.r * 2, h: bloco.r * 2 }, cena.enquadramento);
    const esmalte = razao(creme, fundo) < 1.6 ? p.fundo2 : creme;
    if (!texto)
      return (
        <Parede cor={fundo} y={960}>
          <Placa caixa={{ x: 60, y: 260, w: 960, h: 1300 }} fundo={esmalte} fio={p.fundo} t={-6}>
            <div style={{ position: "absolute", left: 44, top: 44, width: 872, height: 1212, borderRadius: 30, overflow: "hidden" }}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: 872, h: 1212 }} modo={cena.enquadramento} />
            </div>
          </Placa>
        </Parede>
      );
    if (cena.layout === "janela")
      // Rótulo: a foto na placa com fio duplo, a frase embaixo e os arcos da época subindo do pé da tela.
      return (
        <Parede cor={fundo} raios={false}>
          <Arcos x={esp ? 1080 : 0} y={0} base={420} passo={110} t={-4} cores={[misturar(fundo, tinta, 0.12), misturar(fundo, ac, 0.55), ac]} />
          <Arcos x={540} y={2560} base={700} passo={110} t={6} cores={[misturar(fundo, tinta, 0.12), misturar(fundo, ac, 0.55), ac]} />
          <Placa caixa={{ x: 40, y: 190, w: 1000, h: 930 }} fundo={esmalte} fio={p.fundo} t={-6}>
            <div style={{ position: "absolute", left: 40, top: 40, width: 920, height: 850, borderRadius: 32, overflow: "hidden" }}>
              <Foto {...foto} caixa={{ x: 0, y: 0, w: 920, h: 850 }} modo={cena.enquadramento} />
            </div>
          </Placa>
          <Cartazao texto={texto} caixa={{ x: AREA.esq, y: 1160, w: COL_BAIXO, h: 370 }} fonte={par.titulo} cor={tinta} fundo={fundo} atraso={1} max={240} ancora="meio" voz={voz} sombra={inv ? undefined : p.fundo2} />
          <SeloDaCasa x={esp ? 30 : 770} y={1600} lado={270} fundo={esmalte} tinta={razao(p.fundo, esmalte) > 3 ? p.fundo : p.fundo2} />
        </Parede>
      );
    if (cena.layout === "pagina") {
      // Papel creme: a frase em cima e o medalhão enorme saindo pelo pé da tela, com as faixas da época por trás.
      const cor = razao(p.fundo, creme) >= 3 ? p.fundo : p.fundo2;
      const centro = esp ? 480 : 600;
      return (
        <Parede cor={creme} raios={false}>
          <Arcos x={centro} y={1480} base={610} passo={84} t={0} cores={[p.fundo2, ac === creme ? p.fundo : misturar(p.fundo, "#ffd23f", 0.6), p.fundo]} />
          <Medalhao cx={centro} cy={1480} r={540} aro={creme} fio={cor} t={-7}>
            <Foto {...foto} caixa={{ x: 0, y: 0, w: 1080, h: 1080 }} modo={cena.enquadramento} />
          </Medalhao>
          <Cartazao texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: 380 }} fonte={par.titulo} cor={cor} fundo={creme} atraso={1} max={250} ancora="meio" voz={voz} />
          <SeloDaCasa x={esp ? 770 : 40} y={1620} lado={270} fundo={p.fundo2} tinta={creme} tapa={tapa} />
        </Parede>
      );
    }
    // Bloco: raios girando e o medalhão sangrando embaixo, com a frase em cima.
    return (
      <Parede cor={fundo} x={bloco.cx} y={bloco.cy}>
        <Medalhao cx={bloco.cx} cy={bloco.cy} r={bloco.r} aro={tinta} fio={fundo} t={-7}>
          <Foto {...foto} caixa={{ x: 0, y: 0, w: bloco.r * 2, h: bloco.r * 2 }} modo={cena.enquadramento} />
        </Medalhao>
        <Cartazao texto={texto} caixa={{ x: AREA.esq, y: AREA.topo, w: COL, h: bloco.cy - bloco.r - 44 - AREA.topo - 40 }} fonte={par.titulo} cor={tinta} fundo={fundo} atraso={1} max={320} ancora="meio" voz={voz} sombra={inv ? undefined : p.fundo2} />
        <SeloDaCasa x={esp ? 40 : 770} y={1580} lado={270} fundo={ac} tinta={razao(p.fundo2, ac) > 3 ? p.fundo2 : p.fundo} tapa={tapa} />
      </Parede>
    );
  },
  Fecho({ cta, nome, handle, logo, ctaUrl, ultima, cena, frames }) {
    const { d, par } = usePalco();
    const p = d.paleta;
    const creme = misturar("#fff1dc", p.fundo, 0.05);
    // Parede creme: a placa vem na cor da casa, senão ela some.
    const claro = razao(creme, p.fundo) < 1.6;
    const placa = claro ? p.fundo2 : creme;
    const cor = claro ? p.tinta2 : razao(p.fundo, creme) >= 4 ? p.fundo : p.fundo2;
    const ac = claro ? "#ffd23f" : acento(p, p.fundo, p.tinta);
    return (
      <Parede cor={p.fundo} y={620}>
        {ultima && !ctaUrl && (
          // Com gente na foto o medalhão entra inteiro na tela, para o queixo não sair pelo pé.
          <Medalhao cx={540} cy={cena?.rosto ? 1525 : 1640} r={cena?.rosto ? 345 : 420} aro={p.tinta} fio={p.fundo} t={5}>
            <Foto take={ultima} caixa={cena?.rosto ? { x: 0, y: 0, w: 690, h: 690 } : { x: 0, y: 0, w: 840, h: 840 }} foco={cena?.foco} modo="medio" mov="aproxima" frames={frames} filtro={QUENTE} som={false} desvio={{ x: 0, y: cena?.rosto ? 0 : 120 }} />
          </Medalhao>
        )}
        <Placa caixa={{ x: 50, y: 250, w: 980, h: 700 }} fundo={placa} fio={cor} luzes={razao(ac, placa) > 1.35 ? ac : p.fundo}>
          <Cartazao texto={cta} caixa={{ x: 86, y: 86, w: 808, h: 528 }} fonte={par.titulo} cor={cor} fundo={placa} atraso={5} max={300} ancora="meio" alinhar="centro" entrada="carimbo" />
        </Placa>
        {logo && <div style={{ position: "absolute", left: AREA.esq, top: 994 }}>{logo}</div>}
        <Rotulo x={AREA.esq + (logo ? 154 : 0)} y={994} w={COL_BAIXO - (logo ? 154 : 0)} cor={p.tinta} fonte={par.titulo} px={56} espaco={0} alinhar={logo ? "left" : "center"}>
          {nome ?? handle ?? ""}
        </Rotulo>
        {nome && handle && (
          <Rotulo x={AREA.esq + (logo ? 154 : 0)} y={1074} w={COL_BAIXO - (logo ? 154 : 0)} cor={p.tinta} fonte={par.corpo} px={42} alinhar={logo ? "left" : "center"}>
            {handle}
          </Rotulo>
        )}
        {ctaUrl && (
          <div style={{ position: "absolute", left: 416, top: 1200, background: "#fff", padding: 14, borderRadius: 24 }}>
            <QrCode url={ctaUrl} size={220} />
          </div>
        )}
      </Parede>
    );
  },
};
