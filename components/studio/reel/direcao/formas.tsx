// Formas desenhadas pelos estilos: papel rasgado, fita, traço à mão, seta, raios, selo e faixa. Tudo em SVG ou
// recorte simples, com a semente da direção: o mesmo quadro sai igual em qualquer render.
import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { sorteio } from "../../../../convex/lib/direcao";
import type { Caixa } from "./base";
import { css, largura, type Fonte } from "./fontes";

const n1 = (x: number) => Math.round(x * 10) / 10;

/** Contorno de papel rasgado em volta de uma caixa. `lados`: cima, direita, baixo, esquerda. */
export function rasgo(w: number, h: number, semente: number, fundo = 12, lados: [boolean, boolean, boolean, boolean] = [true, true, true, true], dx = 0): string {
  const r = sorteio(semente);
  const pts: Array<[number, number]> = [];
  const lado = (de: [number, number], ate: [number, number], dentro: [number, number], viva: boolean) => {
    const comp = Math.hypot(ate[0] - de[0], ate[1] - de[1]);
    const k = viva ? Math.max(4, Math.round(comp / 34)) : 1;
    let onda = r();
    for (let i = 0; i < k; i++) {
      const t = i / k;
      onda = onda * 0.6 + r() * 0.4;
      const d = viva ? fundo * (onda * 0.75 + r() * 0.35) : 0;
      pts.push([de[0] + (ate[0] - de[0]) * t + dentro[0] * d, de[1] + (ate[1] - de[1]) * t + dentro[1] * d]);
    }
  };
  lado([0, 0], [w, 0], [0, 1], lados[0]);
  lado([w, 0], [w, h], [-1, 0], lados[1]);
  lado([w, h], [0, h], [0, -1], lados[2]);
  lado([0, h], [0, 0], [1, 0], lados[3]);
  return `polygon(${pts.map(([x, y]) => `${n1(x + dx)}px ${n1(y)}px`).join(",")})`;
}

/** Conteúdo recortado à mão: borda branca de papel por fora, sombra curta e o recorte por dentro. */
export function Papel({ caixa, semente, children, borda = 14, cor = "#fffdf8", giro = 0, fundo = 12, sombra = 0.28, lados, estilo }: { caixa: Caixa; semente: number; children?: ReactNode; borda?: number; cor?: string; giro?: number; fundo?: number; sombra?: number; lados?: [boolean, boolean, boolean, boolean]; estilo?: CSSProperties }) {
  const [W, H] = [caixa.w + borda * 2, caixa.h + borda * 2];
  const fora = rasgo(W, H, semente, fundo, lados);
  return (
    <div style={{ position: "absolute", left: caixa.x - borda, top: caixa.y - borda, width: W, height: H, transform: `rotate(${giro}deg)`, ...estilo }}>
      {sombra > 0 && <div style={{ position: "absolute", left: 10, top: 16, width: W, height: H, background: `rgba(20,12,6,${sombra})`, clipPath: fora }} />}
      <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H, background: cor, clipPath: fora }} />
      <div style={{ position: "absolute", left: borda, top: borda, width: caixa.w, height: caixa.h, clipPath: borda ? rasgo(caixa.w, caixa.h, semente + 7, fundo * 0.7, lados) : fora }}>{children}</div>
    </div>
  );
}

/** Pedaço de fita adesiva, com as pontas picotadas. */
export function Fita({ x, y, w = 210, h = 62, giro = -4, cor = "rgba(246,226,170,0.82)" }: { x: number; y: number; w?: number; h?: number; giro?: number; cor?: string }) {
  const d = 9;
  const k = 5;
  const pts: string[] = [];
  for (let i = 0; i <= k * 2; i++) pts.push(`${w - (i % 2 ? d : 0)}px ${n1((h * i) / (k * 2))}px`);
  for (let i = k * 2; i >= 0; i--) pts.push(`${i % 2 ? d : 0}px ${n1((h * i) / (k * 2))}px`);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, transform: `rotate(${giro}deg)`, background: cor, clipPath: `polygon(${pts.join(",")})` }}>
      <div style={{ position: "absolute", left: 0, top: h * 0.16, width: w, height: 3, background: "rgba(255,255,255,0.35)" }} />
      <div style={{ position: "absolute", left: 0, top: h * 0.78, width: w, height: 3, background: "rgba(120,90,30,0.1)" }} />
    </div>
  );
}

/** Caminho que se desenha: `e` de 0 a 1. */
export function Desenha({ d, e, cor, px, w, h, x, y, estilo }: { d: string; e: number; cor: string; px: number; w: number; h: number; x: number; y: number; estilo?: CSSProperties }) {
  if (e <= 0.001) return null;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${n1(w)} ${n1(h)}`} style={{ position: "absolute", left: x, top: y, overflow: "visible", ...estilo }}>
      <path d={d} fill="none" stroke={cor} strokeWidth={px} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1.2" strokeDashoffset={1 - e} />
    </svg>
  );
}

/** Risco embaixo da palavra: vai, e às vezes volta. */
export function riscoDe(w: number, h: number, semente: number): string {
  const r = sorteio(semente);
  const y = h * (0.35 + r() * 0.15);
  const ida = `M ${n1(w * 0.01)} ${n1(y + h * 0.12)} C ${n1(w * 0.3)} ${n1(y - h * (0.2 + r() * 0.2))}, ${n1(w * 0.62)} ${n1(y + h * 0.1)}, ${n1(w * 0.99)} ${n1(y - h * 0.12)}`;
  return r() > 0.45 && w > 160 ? `${ida} C ${n1(w * 0.8)} ${n1(y + h * 0.25)}, ${n1(w * 0.5)} ${n1(y + h * 0.3)}, ${n1(w * 0.28)} ${n1(y + h * 0.55)}` : ida;
}

/**
 * Volta à mão em torno de uma caixa de letras `w` x `h`: passa SEMPRE por fora dela. É um oval de cantos cheios: a
 * elipse pura cortaria a primeira e a última letra. Devolve os pontos da linha, com a origem no canto da caixa.
 */
export function pontosDaVolta(w: number, h: number, fx: number, fy: number, semente: number): Array<[number, number]> {
  const r = sorteio(semente);
  const [a, b] = [w / 2 + fx, h / 2 + fy];
  let n = 2;
  while (n < 9 && Math.pow(w / 2 / a, n) + Math.pow(h / 2 / b, n) > 0.8) n += 0.25;
  const inicio = -2.3 - r() * 0.35;
  const torto = (r() - 0.5) * 0.05;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 60; i++) {
    const t = i / 60;
    const g = inicio + t * (Math.PI * 2 + 0.42);
    const [c, s] = [Math.cos(g), Math.sin(g)];
    // A volta abre enquanto anda: a ponta termina por fora de onde começou.
    const k = (1 + t * 0.07) / Math.pow(Math.pow(Math.abs(c), n) + Math.pow(Math.abs(s), n), 1 / n);
    pts.push([w / 2 + c * a * k, h / 2 + s * b * k + c * a * torto * 0.3]);
  }
  return pts;
}
export function voltaDe(w: number, h: number, fx: number, fy: number, semente: number): string {
  const pts = pontosDaVolta(w, h, fx, fy, semente);
  let d = `M ${n1(pts[0][0])} ${n1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) d += ` Q ${n1(pts[i][0])} ${n1(pts[i][1])} ${n1((pts[i][0] + pts[i + 1][0]) / 2)} ${n1((pts[i][1] + pts[i + 1][1]) / 2)}`;
  return d;
}

/** Seta à mão: o corpo se desenha e a ponta vem depois. */
export function Seta({ x, y, w, h, e, cor, px = 11, espelho = false }: { x: number; y: number; w: number; h: number; e: number; cor: string; px?: number; espelho?: boolean }) {
  const corpo = `M ${w * 0.08} ${h * 0.06} C ${w * 0.02} ${h * 0.6}, ${w * 0.4} ${h * 0.86}, ${w * 0.92} ${h * 0.82}`;
  const ponta = `M ${w * 0.7} ${h * 0.62} L ${w * 0.95} ${h * 0.82} L ${w * 0.72} ${h * 1.02}`;
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, transform: espelho ? "scaleX(-1)" : undefined }}>
      <Desenha d={corpo} e={Math.min(1, e / 0.7)} cor={cor} px={px} w={w} h={h} x={0} y={0} />
      <Desenha d={ponta} e={Math.max(0, (e - 0.7) / 0.3)} cor={cor} px={px} w={w} h={h} x={0} y={0} />
    </div>
  );
}

/** Raios de cartaz antigo saindo de um ponto. */
export function Raios({ x, y, giro, cor, n = 16, alfa = 1 }: { x: number; y: number; giro: number; cor: string; n?: number; alfa?: number }) {
  const R = 2300;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = a + Math.PI / n;
    d += `M 0 0 L ${n1(Math.cos(a) * R)} ${n1(Math.sin(a) * R)} L ${n1(Math.cos(b) * R)} ${n1(Math.sin(b) * R)} Z `;
  }
  return (
    <AbsoluteFill style={{ overflow: "hidden", opacity: alfa }}>
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute", left: 0, top: 0 }}>
        <g transform={`translate(${x} ${y}) rotate(${n1(giro * 10) / 10})`}>
          <path d={d} fill={cor} />
        </g>
      </svg>
    </AbsoluteFill>
  );
}

/** Contorno de estrela/engrenagem com `pontas` pontas. */
export function estrela(cx: number, cy: number, R: number, r: number, pontas: number, giro = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < pontas * 2; i++) {
    const a = (i / (pontas * 2)) * Math.PI * 2 + (giro * Math.PI) / 180;
    const k = i % 2 ? r : R;
    pts.push(`${n1(cx + Math.cos(a) * k)} ${n1(cy + Math.sin(a) * k)}`);
  }
  return `M ${pts.join(" L ")} Z`;
}

/** Selo redondo: o nome da casa gira em volta e a estrela fica no meio. */
export function Selo({ x, y, lado, texto, fonte, fundo, tinta, giro, escala = 1 }: { x: number; y: number; lado: number; texto: string; fonte: Fonte; fundo: string; tinta: string; giro: number; escala?: number }) {
  if (escala <= 0.01) return null;
  const t = `${texto.toLocaleUpperCase("pt-BR")} ★ `;
  const raio = 74;
  const volta = 2 * Math.PI * raio;
  // Nome curto repete até dar a volta; a letra se ajusta ao comprimento do círculo.
  const px = 21;
  const vezes = Math.max(1, Math.round(volta / Math.max(1, largura(t, fonte, px) * 1.12)));
  const linha = t.repeat(vezes).trimEnd();
  return (
    <svg width={lado} height={lado} viewBox="0 0 220 220" style={{ position: "absolute", left: x, top: y, transform: `scale(${escala}) rotate(${n1(giro)}deg)` }}>
      <path d={estrela(110, 110, 109, 99, 26)} fill={fundo} />
      <circle cx={110} cy={110} r={58} fill="none" stroke={tinta} strokeWidth={3} />
      <path id="volta" d={`M 110 ${110 - raio} A ${raio} ${raio} 0 1 1 109.9 ${110 - raio}`} fill="none" />
      <text fill={tinta} style={{ ...css({ ...fonte, tracking: 0 }), fontSize: px }} textLength={volta - 14} lengthAdjust="spacingAndGlyphs">
        <textPath href="#volta">{linha}</textPath>
      </text>
      <path d={estrela(110, 110, 38, 16, 5, -90 - giro)} fill={tinta} />
    </svg>
  );
}

/** Faixa com o nome da casa correndo. */
export function Faixa({ y, h, texto, fonte, fundo, tinta, anda, giro = 0 }: { y: number; h: number; texto: string; fonte: Fonte; fundo: string; tinta: string; anda: number; giro?: number }) {
  const px = h * 0.56;
  const peca = `${texto.toLocaleUpperCase("pt-BR")}  ✦  `;
  const w = largura(peca, fonte, px);
  const k = Math.ceil(1400 / w) + 2;
  return (
    <div style={{ position: "absolute", left: -120, top: y, width: 1320, height: h, background: fundo, overflow: "hidden", transform: giro ? `rotate(${giro}deg)` : undefined }}>
      <div style={{ position: "absolute", left: -(((anda % w) + w) % w), top: 0, whiteSpace: "pre", ...css(fonte), fontSize: px, lineHeight: `${h}px`, color: tinta }}>{peca.repeat(k)}</div>
    </div>
  );
}
