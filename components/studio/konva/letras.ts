// Composição do texto com destaque por palavra: mede cada trecho com a fonte dele, quebra as linhas sem
// deixar palavra órfã e devolve onde cada pedaço vai. A quebra em si é pura (testável sem navegador).
import type { RealcePronto } from "@/convex/lib/destaque";

export type Letra = { /** font-family já no formato do CSS. */ familia: string; peso: number; italico?: boolean; tracking?: number };
/** Pedaço de uma linha com o mesmo acabamento. `x`: começo da letra. `w`: avanço, já com a folga da placa. */
export type Trecho = { texto: string; letra: Letra; px: number; x: number; w: number; folga: number; n: number; pronto?: RealcePronto };
export type Linha = { trechos: Trecho[]; x: number; w: number; /** Linha de base, a partir do topo da caixa. */ base: number; px: number; /** Altura de maiúscula. */ alto: number };
export type Composto = { linhas: Linha[]; altura: number; px: number };

const FRACA = /^(a|o|as|os|um|uma|de|do|da|dos|das|no|na|nos|nas|em|por|para|pra|pro|com|sem|e|ou|que|se|à|às|ao|aos|até|seu|sua|é|r\$)$/i;
const CUSTO = { pendurada: 0.38, orfa: 1.4, curta: 0.4, vazia: 3, partido: 2.2, preco: 6 };

/**
 * Melhor quebra em exatamente `k` linhas: larguras parecidas, linha que não termina em "de" ou "para", última
 * linha sem palavra solta e trecho destacado inteiro na mesma linha. Programação dinâmica.
 */
export function quebrar(palavras: string[], larguras: number[], espaco: number, k: number, grupo: number[] = [], partido = CUSTO.partido): { linhas: number[][]; custo: number } {
  const n = palavras.length;
  const soma = [0];
  larguras.forEach((w, i) => soma.push(soma[i] + w + espaco));
  const larg = (i: number, j: number) => soma[j] - soma[i] - espaco;
  const alvo = larg(0, n) / k;
  const custo = (i: number, j: number) => {
    const w = larg(i, j);
    let c = 2.6 * ((w - alvo) / alvo) ** 2;
    if (j < n) {
      if (FRACA.test(palavras[j - 1])) c += /^r\$$/i.test(palavras[j - 1]) ? CUSTO.preco : CUSTO.pendurada;
      if (/^\d/.test(palavras[j - 1]) && /^(h|horas?|min|minutos?|dias?|anos?|kg|g|ml|reais)\b/i.test(palavras[j])) c += CUSTO.pendurada;
      if (grupo[j] >= 0 && grupo[j] === grupo[j - 1]) c += partido;
      // Linha feita só de "no" ou "por": a palavra mais fraca da frase não ganha uma linha só dela.
      if (palavras.slice(i, j).every((p) => FRACA.test(p))) c += CUSTO.vazia;
    } else if (k > 1) {
      if (j - i === 1 && palavras[i].length < 5) c += CUSTO.orfa;
      if (w < alvo * 0.5) c += CUSTO.curta;
    }
    return c;
  };
  const memo = new Map<number, { c: number; j: number }>();
  const resolve = (i: number, l: number): { c: number; j: number } => {
    if (l === 1) return { c: custo(i, n), j: n };
    const chave = i * 64 + l;
    const tem = memo.get(chave);
    if (tem) return tem;
    let m = { c: Infinity, j: i + 1 };
    for (let j = i + 1; j <= n - (l - 1); j++) {
      const c = custo(i, j) + resolve(j, l - 1).c;
      if (c < m.c) m = { c, j };
    }
    memo.set(chave, m);
    return m;
  };
  const linhas: number[][] = [];
  const total = resolve(0, k).c;
  for (let i = 0, l = k; l >= 1; l--) {
    const { j } = resolve(i, l);
    linhas.push(Array.from({ length: j - i }, (_, d) => i + d));
    i = j;
  }
  return { linhas, custo: total };
}

// ---------- medida ----------

let tela: CanvasRenderingContext2D | null = null;
export function pincel(l: Letra, px: number) {
  tela ??= document.createElement("canvas").getContext("2d")!;
  tela.font = `${l.italico ? "italic " : ""}${l.peso} ${px}px ${l.familia}`;
  return tela;
}
export const medir = (t: string, l: Letra, px: number) => pincel(l, px).measureText(t).width + (l.tracking ?? 0) * px * t.length;
/** Linha de base dentro de uma linha de altura = tamanho (é assim que o Konva centra a letra). */
export function baseDa(l: Letra, px: number) {
  const m = pincel(l, px).measureText("H");
  return (px - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
}
const tinta = (t: string, l: Letra, px: number) => {
  const m = pincel(l, px).measureText(t);
  return { cima: m.actualBoundingBoxAscent, baixo: Math.max(0, m.actualBoundingBoxDescent), esq: m.actualBoundingBoxLeft };
};

export type Pedido = {
  palavras: string[];
  letra: Letra;
  /** Destaque de cada palavra (índice em `prontos`) ou -1. */
  grupo: number[];
  prontos: RealcePronto[];
  /** A segunda fonte do par, com a correção de tamanho dela. */
  enfase: Letra;
  caixa: { w: number; h: number };
  max: number;
  min: number;
  linha: number;
  cartaz?: boolean;
  alinha: "left" | "center" | "right";
  ancora: "topo" | "meio" | "base";
  /** Espaço livre à esquerda da caixa: a placa e o círculo saem para lá, e a letra fica na margem. */
  margem?: number;
  /** O mesmo destaque só na cor, para quando o trecho não cabe inteiro numa linha. */
  reserva?: RealcePronto[];
  /** Tamanho e quebras fixos (texto comum, sem caixa): só distribui. */
  fixo?: { px: number; linhas: number[][] };
};

/** Quanto o trecho cresce: manuscrita tem corpo pequeno; "maior" é maior mesmo. */
const escalaDe = (p: RealcePronto | undefined, l: Letra) => (p?.modo === "maior" ? 1.42 : p?.modo === "enfase" && /Caveat/.test(l.familia) ? 1.28 : 1);
/** Folga dos lados, em relação ao tamanho da letra. */
const folgaDe = (p: RealcePronto | undefined) => (p?.modo === "placa" ? 0.21 : p?.modo === "circula" ? 0.19 : p?.modo === "marca" ? 0.11 : 0);
/** Respiro entre o desenho e a palavra vizinha, além do espaço normal. */
const arDe = (p: RealcePronto | undefined) => (p?.modo === "circula" ? 0.2 : p?.modo === "placa" ? 0.07 : p?.modo === "marca" ? 0.05 : 0);
/** Quanto a volta à mão passa do trecho de cada lado (texto-rico desenha assim): não pode sair do slide. */
const sobraDe = (p: RealcePronto | undefined, px: number) => (p?.modo === "circula" ? px * 0.17 : 0);
/** Desenho em volta ou embaixo do trecho: partido em duas linhas parece erro. */
const EM_VOLTA = new Set(["marca", "placa", "sublinha", "circula"]);

/**
 * Compõe a frase. Trecho com círculo, placa, marca ou sublinha fica numa linha só: muda a quebra e encolhe um
 * pouco; se nem assim couber bem, o destaque passa a ser só na cor.
 */
export function compor(p: Pedido): Composto {
  if (!p.reserva || p.fixo || !p.prontos.some((x) => EM_VOLTA.has(x.modo))) return montarFrase(p);
  const livre = montarFrase(p);
  const partido = (c: Composto) => p.prontos.some((x, i) => EM_VOLTA.has(x.modo) && c.linhas.filter((l) => l.trechos.some((t) => t.n === i)).length > 1);
  if (!partido(livre)) return livre;
  const inteiro = montarFrase({ ...p, junto: true });
  if (!partido(inteiro) && inteiro.px >= livre.px * 0.72) return inteiro;
  return montarFrase({ ...p, prontos: p.prontos.map((x, i) => (EM_VOLTA.has(x.modo) ? p.reserva![i] : x)) });
}

function montarFrase(p: Pedido & { junto?: boolean }): Composto {
  const n = p.palavras.length;
  if (!n) return { linhas: [], altura: 0, px: p.max };
  const pronto = (i: number) => (p.grupo[i] >= 0 ? p.prontos[p.grupo[i]] : undefined);
  const letraDa = (i: number) => (pronto(i)?.modo === "enfase" ? p.enfase : p.letra);
  const ponta = (i: number, d: 1 | -1) => p.grupo[i] >= 0 && p.grupo[i + d] !== p.grupo[i];
  // Tudo é medido uma vez a 100 px e escalado: a largura cresce junto com o tamanho.
  const larg = p.palavras.map((t, i) => {
    const l = letraDa(i);
    const e = escalaDe(pronto(i), l);
    return medir(t, l, 100) * e + folgaDe(pronto(i)) * 100 * e * (Number(ponta(i, 1)) + Number(ponta(i, -1)));
  });
  const custoPartido = p.junto ? 60 : CUSTO.partido;
  /** Respiro entre palavras vizinhas da mesma linha (em 100 px): existe onde um desenho começa ou acaba. */
  const ar = (a: number, b: number) => (p.grupo[a] === p.grupo[b] ? 0 : Math.max(arDe(pronto(a)), arDe(pronto(b))) * 100);
  /** Quanto da folga sai para fora da margem, por linha que começa com desenho. */
  const fora = (i: number, px: number) => {
    const folga = folgaDe(pronto(i)) * px * escalaDe(pronto(i), letraDa(i));
    return p.alinha === "left" && !p.fixo ? Math.min(folga, Math.max(0, (p.margem ?? 0) - sobraDe(pronto(i), px))) : 0;
  };
  const espaco = medir("a a", p.letra, 100) - medir("aa", p.letra, 100);
  const largura = (l: number[]) => l.reduce((s, i, k) => s + larg[i] + (k ? espaco + ar(l[k - 1], i) : 0), 0);
  const cabeEm = (l: number[], px: number) => (largura(l) * px) / 100 - fora(l[0], px);

  /** Distribui uma linha em trechos (palavras vizinhas com o mesmo acabamento viram um pedaço só). */
  const montar = (idx: number[], px: number): { trechos: Trecho[]; w: number } => {
    const trechos: Trecho[] = [];
    let x = 0;
    const esp = (espaco * px) / 100;
    for (let a = 0; a < idx.length; ) {
      let b = a + 1;
      while (b < idx.length && p.grupo[idx[b]] === p.grupo[idx[a]]) b++;
      const i = idx[a];
      const pr = pronto(i);
      const letra = letraDa(i);
      const e = escalaDe(pr, letra);
      const folga = folgaDe(pr) * px * e;
      const texto = idx.slice(a, b).map((k) => p.palavras[k]).join(" ");
      const w = medir(texto, letra, px * e) + folga * 2;
      trechos.push({ texto, letra, px: px * e, x: x + folga, w, folga, n: p.grupo[i], ...(pr ? { pronto: pr } : {}) });
      x += w + (b < idx.length ? esp + (ar(idx[b - 1], idx[b]) * px) / 100 : 0);
      a = b;
    }
    return { trechos, w: x };
  };

  const fechar = (linhas: Array<{ trechos: Trecho[]; w: number; px: number; base: number }>, altura: number): Composto => ({
    altura,
    px: linhas[0]?.px ?? p.max,
    linhas: linhas.map((l) => {
      const t0 = l.trechos[0];
      // Margem óptica: a tinta da primeira letra encosta na margem; aspas e travessão ficam para fora.
      const recuo = t0.folga ? -(p.alinha === "left" ? Math.min(t0.folga, Math.max(0, (p.margem ?? 0) - sobraDe(t0.pronto, t0.px))) : 0) : Math.max(-0.12 * t0.px, Math.min(0.12 * t0.px, tinta(t0.texto[0], t0.letra, t0.px).esq)) - (/^["“'‘]/.test(t0.texto) ? medir(t0.texto[0], t0.letra, t0.px) * 0.9 : 0);
      const x = p.alinha === "right" ? p.caixa.w - l.w : p.alinha === "center" ? (p.caixa.w - l.w) / 2 : p.fixo ? 0 : recuo;
      return { trechos: l.trechos, w: l.w, px: l.px, base: l.base, x, alto: tinta("H", p.letra, l.px).cima };
    }),
  });

  if (p.cartaz && !p.fixo) {
    let melhor: { nota: number; ls: Array<{ idx: number[]; px: number; cima: number; h: number }>; vao: number } | undefined;
    for (let k = 1; k <= Math.min(5, n); k++) {
      const { linhas, custo } = quebrar(p.palavras, larg, espaco, k, p.grupo, custoPartido);
      const bruto = linhas.map((l) => Math.min(p.max, ((p.caixa.w + fora(l[0], (p.caixa.w / largura(l)) * 100)) / largura(l)) * 100));
      const menor = Math.min(...bruto);
      const medidas = (e: number) =>
        linhas.map((idx, i) => {
          // Diferença exagerada entre linhas vira grito: a maior fica em até 2,4 vezes a menor.
          const px = Math.min(bruto[i], menor * 2.4) * e;
          const t = idx.map((j) => p.palavras[j]).join(" ");
          const a = tinta(t, p.letra, px);
          const placa = idx.some((j) => pronto(j)?.modo === "placa" || pronto(j)?.modo === "marca");
          const cima = (i ? tinta(/[ÁÀÂÃÉÊÍÓÔÕÚ]/.test(t) ? t : "H", p.letra, px).cima : a.cima) + (placa ? px * 0.1 : 0);
          return { idx, px, cima, h: cima + Math.max(a.baixo * 0.8, placa ? px * 0.1 : 0) };
        });
      const vao = 0.022 * p.caixa.w;
      let ls = medidas(1);
      const vaos = vao * (k - 1);
      const soma = ls.reduce((s, l) => s + l.h, 0);
      if (soma + vaos > p.caixa.h) ls = medidas((p.caixa.h - vaos) / soma);
      const area = ls.reduce((s, l) => s + l.h * p.caixa.w * Math.min(1, (largura(l.idx) * l.px) / 100 / p.caixa.w) ** 2, 0);
      const nota = custo >= 60 ? -1 : area * (1 - Math.min(0.75, custo * 0.3));
      if (!melhor || nota > melhor.nota) melhor = { nota, ls, vao };
    }
    const { ls, vao } = melhor!;
    const altura = ls.reduce((s, l) => s + l.h, 0) + vao * (ls.length - 1);
    let y = p.ancora === "base" ? p.caixa.h - altura : p.ancora === "meio" ? (p.caixa.h - altura) / 2 : 0;
    const linhas = ls.map((l) => {
      const base = y + l.cima;
      y += l.h + vao;
      return { ...montar(l.idx, l.px), px: l.px, base };
    });
    return fechar(linhas, altura);
  }

  // Altura de um conjunto de linhas: da maiúscula da primeira até a perna da última, sem folga escondida.
  const capital = tinta("H", p.letra, 100).cima / 100;
  // Palavra maior e volta à mão pedem ar em cima: sem isso encostam na linha anterior.
  const cresce = (idx: number[]) => Math.max(...idx.map((i) => (pronto(i)?.modo === "circula" ? 1.26 : pronto(i)?.modo === "placa" ? 1.1 : escalaDe(pronto(i), letraDa(i)) > 1.3 ? escalaDe(pronto(i), letraDa(i)) : 1)));
  const idxMaior = (l: number[]) => l.some((i) => pronto(i)?.modo === "maior");
  const passos = (ls: number[][], px: number) => ls.map((l, i) => (i ? px * p.linha + (cresce(l) - 1 + (ls[i - 1].some((j) => pronto(j)?.modo === "circula") ? 0.2 : 0)) * px * capital : px * capital * (idxMaior(l) ? cresce(l) : 1)));
  const perna = (ls: number[][], px: number) => tinta(ls.at(-1)!.map((i) => p.palavras[i]).join(" "), p.letra, px).baixo;

  let escolha: { px: number; linhas: number[][] } | undefined = p.fixo;
  if (!escolha) {
    let teto = 0;
    let nota = -1;
    const quebras = Array.from({ length: Math.min(n, 9) }, (_, k) => quebrar(p.palavras, larg, espaco, k + 1, p.grupo, custoPartido));
    for (let px = p.max; px >= 18; px -= px > 60 ? 3 : 1.5) {
      // Depois do maior tamanho que cabe, só vale diminuir um pouco se a quebra melhorar muito.
      if (teto && px < teto * 0.68) break;
      for (const { linhas, custo } of quebras) {
        if (linhas.length > 6 && px > p.min) continue;
        if (custo >= 60 || linhas.some((l) => cabeEm(l, px) > p.caixa.w)) continue;
        const h = passos(linhas, px).reduce((a, b) => a + b, 0);
        if (h + perna(linhas, px) * 0.6 > p.caixa.h) continue;
        teto ||= px;
        const n1 = px * (1 - Math.min(0.5, custo * 0.15));
        if (n1 > nota) [nota, escolha] = [n1, { px, linhas }];
      }
    }
    escolha ??= { px: 18, linhas: quebras.at(-1)!.linhas };
  }
  const { px, linhas } = escolha;
  const ps = p.fixo ? linhas.map((_, i) => (i ? px * p.linha : (px * p.linha - px) / 2 + baseDa(p.letra, px))) : passos(linhas, px);
  const altura = ps.reduce((a, b) => a + b, 0) + (p.fixo ? 0 : perna(linhas, px));
  let y = p.fixo ? 0 : p.ancora === "base" ? p.caixa.h - altura : p.ancora === "meio" ? (p.caixa.h - altura) / 2 : 0;
  return fechar(
    linhas.map((l, i) => {
      y += ps[i];
      return { ...montar(l, px), px, base: y };
    }),
    altura,
  );
}
