// Enquadramento do personagem 3D (criador, miniatura e Reel). Lógica pura: recebe as medidas do modelo (altura,
// centro e raio da cabeça, medidos no próprio modelo, ex.: pelo osso Head do GLB) e devolve alvo e posição da
// câmera. Vale para o boneco, o mascote e o avatar realista: tudo é proporcional à cabeça (rosto) ou à altura (corpo).

export type FramingFocus = "rosto" | "corpo" | "reel" | "retrato";

export type FramingMeasures = {
  /** Altura total (pés em y = 0). */
  height: number;
  /** Centro da cabeça (altura dos olhos, mais ou menos). */
  headY: number;
  /** Meia altura da cabeça (do queixo ao topo). */
  headR: number;
  /** Caixa real do modelo (opcional): topo (orelhas, chapéu, cabelo) e largura (braços, barriga do mascote). */
  top?: number;
  width?: number;
};

export type Framing = { target: [number, number, number]; position: [number, number, number]; distance: number };

/**
 * Faixas do quadro cobertas por controles da tela (fração da altura, 0..0,45 cada): a barra de cima do criador
 * e as expressões embaixo. O personagem é enquadrado só na faixa livre do meio, nunca atrás dos botões.
 */
export type FramingInsets = { top?: number; bottom?: number };

/** Quanto de cena (meia altura e meia largura, em raios de cabeça ou em alturas) cada foco mostra. */
// `minH`: piso da meia altura em fração da altura do corpo. Gente de verdade tem cabeça pequena (1/8 da altura):
// sem o piso, o "rosto" do avatar realista cortaria os ombros; no boneco/mascote (cabeção) quem manda é a cabeça.
const SPANS: Record<FramingFocus, { centerHead?: number; centerBody?: number; halfH: number; halfW: number; byHead: boolean; minH?: number }> = {
  // Rosto: cabeça inteira com respiro e o começo dos ombros.
  rosto: { centerHead: -0.22, halfH: 1.85, halfW: 1.4, byHead: true, minH: 0.15 },
  // Reel (PiP / gancho): plano médio curto, rosto e ombros.
  reel: { centerHead: -0.5, halfH: 1.95, halfW: 1.7, byHead: true, minH: 0.17 },
  // Miniatura: cabeça e tronco.
  retrato: { centerHead: -0.9, halfH: 2.4, halfW: 2.1, byHead: true, minH: 0.19 },
  // Corpo inteiro: um tico abaixo do meio, para os pés não ficarem atrás dos botões do criador.
  corpo: { centerBody: 0.47, halfH: 0.56, halfW: 0.36, byHead: false },
};

/** Medidas seguras: sem cabeça medida, estima pela altura (cabeça no topo, ~1/8 da altura). */
export function safeMeasures(m: Partial<FramingMeasures>): FramingMeasures {
  const height = m.height && m.height > 0.05 ? m.height : 1.25;
  const headR = m.headR && m.headR > 0.005 ? m.headR : height / 14;
  const headY = m.headY && m.headY > 0 && m.headY <= height * 1.05 ? m.headY : height - headR;
  return { height, headY, headR, top: m.top, width: m.width };
}

/**
 * Câmera que enquadra o personagem. `fov` é o vertical em graus; `aspect` = largura / altura do quadro.
 * A distância cobre a altura E a largura pedidas (no quadro estreito do celular, a largura manda).
 */
export function frameCharacter(
  input: Partial<FramingMeasures>,
  focus: FramingFocus,
  fov = 30,
  aspect = 1,
  insets: FramingInsets = {},
): Framing {
  const m = safeMeasures(input);
  const s = SPANS[focus];
  const tan = Math.tan(((fov / 2) * Math.PI) / 180);
  const a = aspect > 0 ? aspect : 1;
  let cy: number;
  let halfH: number;
  let halfW: number;
  if (s.byHead) {
    // A cabeça manda; com o piso, o quadro cresce para baixo (o topo da cabeça fica no mesmo lugar).
    const k = Math.max(1, ((s.minH ?? 0) * m.height) / (s.halfH * m.headR));
    halfH = s.halfH * m.headR * k;
    halfW = s.halfW * m.headR * k;
    // No "rosto" a cabeça fica no centro (o piso abre o quadro para os dois lados); no Reel e na miniatura o
    // topo da cabeça fica onde estava e o quadro cresce para baixo (ombros e tronco).
    cy = m.headY + (s.centerHead ?? 0) * m.headR - (focus === "rosto" ? 0 : halfH - s.halfH * m.headR);
    // Cabelo alto, chapéu ou orelha de bicho acima da cabeça: abre o quadro para cima até caber.
    const need = (m.top ?? 0) + halfH * 0.04;
    const over = need - (cy + halfH);
    if (over > 0 && (m.top ?? 0) <= m.height * 2) {
      halfH += over / 2;
      halfW += over / 2;
      cy += over / 2;
    }
  } else {
    // Corpo inteiro: cabe a caixa real (orelhas do mascote, chapéu, braços abertos).
    const top = Math.max(m.height, m.top ?? 0);
    halfH = Math.max(s.halfH * m.height, top * 0.6);
    halfW = Math.max(s.halfW * m.height, (m.width ?? 0) * 0.62);
    cy = top * (s.centerBody ?? 0.5);
  }
  // Faixa livre: o quadro inteiro cresce para que o pedido caiba entre as faixas cobertas, e o centro desloca para
  // o meio da faixa livre (barra em cima → personagem um pouco mais baixo).
  const t = clampInset(insets.top);
  const b = clampInset(insets.bottom);
  const free = 1 - t - b;
  const frameH = halfH / free;
  cy += frameH * (t - b);
  halfH = frameH;
  const distance = Math.max(halfH / tan, halfW / (tan * a));
  // Levemente de três-quartos e um tico acima (volume no rosto, sem olhar de baixo).
  const position: [number, number, number] = [distance * 0.12, cy + halfH * 0.06, distance];
  return { target: [0, cy, 0], position, distance };
}

function clampInset(x: number | undefined): number {
  return x && Number.isFinite(x) ? Math.min(0.45, Math.max(0, x)) : 0;
}

/**
 * Medidas da cabeça a partir do osso Head (base do crânio) e do topo do modelo: o topo é o alto do cabelo, o
 * queixo fica abaixo do osso cerca de 30% da distância osso → topo. Serve para GLB realista e VRM.
 */
export function headFromBone(headBoneY: number, topY: number): { headY: number; headR: number } {
  const above = Math.max(0.01, topY - headBoneY);
  const chin = headBoneY - above * 0.3;
  return { headY: (chin + topY) / 2, headR: (topY - chin) / 2 };
}
