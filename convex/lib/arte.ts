// Direção de arte do carrossel e da foto ("Autoral"): cada slide recebe uma composição própria, escolhida
// pelo que a foto mostra e pelo tamanho do texto, em vez de um molde repetido. Usa a mesma base do Reel
// (lib/direcao): estilo, par de fontes, paleta com contraste calculado e recorte em torno do assunto.
// O resultado são camadas comuns do slide (foto, forma, texto): o dono edita tudo no Estúdio. Lógica pura.
import { destacarFrases, distancia, fundoDoTexto } from "./destaque";
import { assuntoNaJanela, ateContraste, direcaoPadrao, enquadrar, ESTILO, FOCO_PADRAO, misturar, paletaDe, paletaNoTom, razao, sorteio, type Enquadramento, type Estilo, type Foco, type Paleta, type ParId } from "./direcao";
import type { Aspect, ImageLayer, Layer, ShapeKind, ShapeLayer, Slide, TextLayer, TextoEstilo, Tom } from "./slides";
import type { TextRole } from "./lookTypes";
import { hexToRgb } from "./reelStyle";

// ---------- fontes ----------

export type Fonte = { familia: string; peso: number; italico?: boolean; /** Espaço entre letras, em em. */ tracking?: number };
/** `realce`: letra só para a palavra em destaque do slide, quando a ênfase do par é a própria fonte do título. */
export type Par = { titulo: Fonte; enfase: Fonte; corpo: Fonte; realce?: Fonte };
const par = (titulo: Fonte, enfase: Partial<Fonte>, corpo: Fonte, realce?: Fonte): Par => ({ titulo, enfase: { ...titulo, ...enfase }, corpo, ...(realce ? { realce } : {}) });
/** Serifada em itálico no meio da letra de bastão, e a letra de placa pintada: contrastes que um designer usa. */
const SERIFADA: Fonte = { familia: "Instrument Serif", peso: 400, italico: true, tracking: -0.01 };
const LETREIRO: Fonte = { familia: "Yellowtail", peso: 400 };

/** Pares tipográficos (só famílias OFL). Quem carrega os arquivos é reel/direcao/fontes.ts. */
export const PAR_FONTES: Record<ParId, Par> = {
  instrument: par({ familia: "Instrument Serif", peso: 400, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
  bodoni: par({ familia: "Bodoni Moda", peso: 600, tracking: -0.025 }, { italico: true }, { familia: "Jost", peso: 500 }),
  playfair: par({ familia: "Playfair Display", peso: 600, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
  anton: par({ familia: "Anton", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
  league: par({ familia: "League Gothic", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
  oswald: par({ familia: "Oswald", peso: 700 }, {}, { familia: "DM Sans", peso: 700 }),
  hanken: par({ familia: "Hanken Grotesk", peso: 800, tracking: -0.025 }, {}, { familia: "IBM Plex Mono", peso: 600 }, SERIFADA),
  archivo: par({ familia: "Archivo", peso: 800, tracking: -0.02 }, {}, { familia: "Space Mono", peso: 700 }, SERIFADA),
  cormorant: par({ familia: "Cormorant Garamond", peso: 600, tracking: -0.01 }, { italico: true }, { familia: "Jost", peso: 500 }),
  newsreader: par({ familia: "Newsreader", peso: 500, tracking: -0.02 }, { italico: true }, { familia: "Figtree", peso: 600 }),
  gloock: par({ familia: "Gloock", peso: 400, tracking: -0.015 }, { familia: "Caveat", peso: 700, tracking: 0 }, { familia: "Work Sans", peso: 600 }),
  familjen: par({ familia: "Familjen Grotesk", peso: 700, tracking: -0.025 }, { familia: "Caveat", peso: 700, tracking: 0 }, { familia: "Work Sans", peso: 600 }),
  bricolage: par({ familia: "Bricolage Grotesque", peso: 800, tracking: -0.03 }, {}, { familia: "Figtree", peso: 600 }, SERIFADA),
  manrope: par({ familia: "Manrope", peso: 800, tracking: -0.035 }, {}, { familia: "Manrope", peso: 600 }, SERIFADA),
  bowlby: par({ familia: "Bowlby One", peso: 400 }, {}, { familia: "Work Sans", peso: 600 }, LETREIRO),
  abril: par({ familia: "Abril Fatface", peso: 400, tracking: -0.01 }, {}, { familia: "Work Sans", peso: 600 }, LETREIRO),
};

/** Letra da palavra em destaque no modo "outra letra", ou undefined quando o par não tem. */
export const letraDoRealce = (p: Par): Fonte | undefined =>
  p.realce ?? (p.enfase.familia !== p.titulo.familia || p.enfase.italico !== p.titulo.italico ? p.enfase : undefined);

// ---------- composições ----------

export const CAPAS = ["manchete", "cartao", "cor", "poster", "janela", "tarja", "filme", "mesa", "rasgo", "palco", "disco", "letreiro", "rotulo"] as const;
export type Capa = (typeof CAPAS)[number];
export const MIOLOS = ["cheia", "detalhe", "margem", "palavra", "ponte", "coluna", "lateral", "legenda", "tira", "horizonte", "polaroide", "bilhete", "rasgada", "cartela", "bolha", "metade", "medalha", "listras"] as const;
export type Miolo = (typeof MIOLOS)[number];
/** A foto sem recorte nenhum: só quando há rosto e nenhum outro desenho o respeita. */
type Desenho = Capa | Miolo | "inteira";

type Receita = { capas: readonly Capa[]; miolos: readonly Miolo[] };
/** O que cada estilo sabe fazer. A ordem é a preferência quando nada na foto decide. */
export const RECEITA: Record<Estilo, Receita> = {
  revista: { capas: ["janela", "cartao", "cor"], miolos: ["margem", "coluna", "detalhe", "palavra", "ponte", "cheia"] },
  cartaz: { capas: ["poster", "tarja", "cor"], miolos: ["palavra", "lateral", "coluna", "legenda", "ponte", "margem"] },
  bastidor: { capas: ["tarja", "manchete", "poster"], miolos: ["legenda", "tira", "cheia", "margem", "detalhe", "ponte"] },
  cinema: { capas: ["filme", "manchete", "cartao"], miolos: ["horizonte", "cheia", "detalhe", "palavra", "ponte"] },
  colagem: { capas: ["mesa", "rasgo"], miolos: ["polaroide", "bilhete", "rasgada", "palavra", "ponte"] },
  vitrine: { capas: ["palco", "disco"], miolos: ["cartela", "bolha", "metade", "palavra", "ponte"] },
  retro: { capas: ["letreiro", "rotulo"], miolos: ["medalha", "listras", "cartela", "palavra", "ponte"] },
};

export type CenaArte = { mediaId?: string; frameAt?: number; video?: boolean; foco?: Foco; /** Caixa em volta dos rostos: nunca cortada nem coberta. */ rosto?: Foco | null; /** Ponto da foto que rende um close (textura, recheio, acabamento). */ perto?: { x: number; y: number }; texto: string };
export type EntradaArte = {
  estilo: Estilo;
  cenas: CenaArte[];
  /** Chamada: vira o slide de fecho quando há mais de uma cena. */
  cta?: string;
  marca?: string;
  handle?: string;
  cor?: string | null;
  par?: ParId;
  semente: number;
  /** Sugestões da IA; o que não couber no estilo ou na foto é ignorado. */
  capa?: string;
  miolos?: string[];
  /** Palavras que quem escreveu quer em destaque. Só valem as que estão na frase. */
  destaques?: string[];
  aspecto?: Aspect;
  /** O que o dono pediu em palavras: fundo mais claro, letra maior. */
  tom?: Tom;
  escala?: number;
};

type Caixa = { x: number; y: number; w: number; h: number };
/** Onde o rosto costuma estar numa foto de gente que ninguém mediu. Largo de propósito. */
export const ROSTO_PROVAVEL: Foco = { x: 0.2, y: 0.06, w: 0.6, h: 0.42 };
/** Margem única do carrossel. */
const M = 0.075;

/** Cor de destaque tirada das fotos: a mais viva, nem quase branca nem quase preta. Sem nenhuma viva: nada. */
export function corViva(cores: Array<string | undefined>): string | undefined {
  let melhor: string | undefined;
  let nota = 0.28;
  for (const c of cores) {
    const rgb = hexToRgb(c ?? "");
    if (!rgb) continue;
    const [max, min] = [Math.max(...rgb) / 255, Math.min(...rgb) / 255];
    const luz = (max + min) / 2;
    const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * luz - 1));
    const n = sat * (1 - Math.abs(luz - 0.42) * 1.4);
    if (n > nota) [nota, melhor] = [n, c!.toLowerCase()];
  }
  return melhor;
}

/** Monta os slides do post. Mesma entrada, mesmo resultado (prévia, editor e servidor batem). */
export function comporArte(e: EntradaArte): Slide[] {
  const r = sorteio(e.semente);
  const base = direcaoPadrao({ estilo: e.estilo, motivo: "-", cenas: [], marca: e.cor, semente: e.semente });
  const parId = e.par && ESTILO[e.estilo].pares.includes(e.par) ? e.par : base.fontes;
  const fontes = PAR_FONTES[parId];
  const p = paletaNoTom(paletaDe(e.estilo, e.cor, e.estilo === "cartaz" || e.estilo === "retro" ? Math.round(r()) : 0), e.tom, e.cor);
  const receita = RECEITA[e.estilo];
  const varias = e.cenas.length > 1;
  const comFecho = varias && Boolean(e.cta?.trim());
  const total = e.cenas.length + (comFecho ? 1 : 0);
  const lado = r() > 0.5;
  const t = ferramentas(fontes, p, e);
  const slides: Slide[] = [];
  const usados: string[] = [];
  const vistas = new Map<string, number>();

  for (let i = 0; i < e.cenas.length; i++) {
    const c = e.cenas[i];
    const repetida = vistas.get(c.mediaId ?? "") ?? 0;
    vistas.set(c.mediaId ?? "", repetida + 1);
    const ctx: Ctx = { c, i, lado: i % 2 ? !lado : lado, total, varias, marca: e.marca?.trim(), semente: e.semente + i * 31 };
    const desenhar = (x: Desenho, de: CenaArte = c) =>
      respeitando(de, ESCREVE_NA_FOTO.has(x), t.K, (cena) => {
        const cs = DESENHOS[x](t, { ...ctx, c: cena });
        if (varias) cs.push(...(i === 0 ? t.arrasta(achar(cs, "cor") ?? p.tinta, cs.find((y) => y.puxa)?.puxa) : t.folio(i + 1, total, achar(cs, "topo") ?? p.tinta)));
        return cs;
      });
    const cabe = (x: Desenho) => !c.rosto || Boolean(desenhar(x));
    const desenho = i === 0 ? escolherCapa(e, receita, r, cabe) : escolherMiolo(e, receita, i, usados, repetida > 0, r, cabe);
    // Nenhum desenho passou na conferência do rosto: a foto inteira, sem corte, sem conferir. Nunca fica sem slide.
    const camadas = desenhar(desenho) ?? desenhar("inteira") ?? desenhar("inteira", { ...c, rosto: undefined })!;
    slides.push(slide(c, p.fundo, camadas, i));
    usados.push(desenho);
  }
  ligarPontes(slides, usados, e, t, p);
  if (comFecho) {
    const servem = [...e.cenas].reverse().filter((c, k) => c.mediaId && !c.video && (k > 0 || e.cenas.length < 3));
    const fecha = (c: CenaArte, faz: (typeof FECHOS)[Estilo]) =>
      respeitando(c, false, t.K, (cena) => faz(t, { c: cena, i: total - 1, lado, total, varias, marca: e.marca?.trim(), handle: e.handle?.trim(), semente: e.semente + 977 }, e.cta!.trim()));
    const opcoes = servem.length ? servem : [e.cenas[0]];
    const escolhida = opcoes.find((c) => fecha(c, FECHOS[e.estilo])) ?? opcoes[0];
    slides.push(slide(escolhida, p.fundo2, fecha(escolhida, FECHOS[e.estilo]) ?? fecha(escolhida, fechoInteiro) ?? fecha({ ...escolhida, rosto: undefined }, fechoInteiro)!, slides.length));
  }
  costurar(slides, usados, e, t, p);
  destacar(slides, e, Boolean(letraDoRealce(fontes)));
  return slides.map((s) => ({ ...s, arte: { estilo: e.estilo, par: parId, semente: e.semente, ...(e.cor ? { cor: e.cor } : {}), ...(e.tom ? { tom: e.tom } : {}), ...(e.escala && e.escala !== 1 ? { escala: e.escala } : {}) } }));

  function slide(c: CenaArte, bg: string, camadas: Camada[], i: number): Slide {
    return {
      ...(c.mediaId ? { mediaId: c.mediaId, ...(c.frameAt !== undefined ? { frameAt: c.frameAt } : {}) } : {}),
      bg: achar(camadas, "fundo") ?? bg,
      layers: camadas.flatMap((x) => (x.layer ? [x.layer] : [])).map((l, n) => ({ ...l, id: `l${i}-${n}` }) as Layer),
    };
  }
}

const achar = (cs: Camada[], k: "cor" | "topo" | "fundo") => cs.find((x) => x[k])?.[k];
const principalDe = (s: Slide) => s.layers.find((l): l is TextLayer => l.kind === "texto" && (l.role === "titulo" || l.role === "corpo" || l.role === "cta"));

/** Escolhe a palavra de cada slide, olhando o carrossel inteiro, e grava como destaque do texto principal. */
function destacar(slides: Slide[], e: EntradaArte, temEnfase: boolean): void {
  const frases = slides.map((s, i) => {
    const l = principalDe(s);
    return { texto: l?.text ?? "", papel: l?.role === "cta" ? ("fecho" as const) : i ? ("miolo" as const) : ("capa" as const), foto: l ? fundoDoTexto(s, l).foto : false, cartaz: Boolean(l?.estilo?.cartaz), tarja: Boolean(l?.bgColor) };
  });
  destacarFrases(frases, { estilo: e.estilo, semente: e.semente, pedidos: e.destaques, temEnfase }).forEach((realces, i) => {
    const l = principalDe(slides[i]);
    if (!l || !realces?.length) return;
    // Dentro da tarja só cabe cor: placa sobre placa embola.
    const prontos = frases[i].tarja ? realces.map((x) => ({ ...x, modo: "cor" as const })) : realces;
    slides[i].layers = slides[i].layers.map((x) => (x === l ? { ...l, realces: prontos } : x));
  });
}

// ---------- rosto ----------

/** A proporção da foto não vem com o post: o rosto tem de estar a salvo em todas as que um celular faz. */
const PROPORCOES = [0.5625, 0.6667, 0.75, 1, 1.3333, 1.5, 1.7778];
const junta = (a: Foco, b: Foco): Foco => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
/** Onde o rosto cai no slide (0 a 1) com a foto nesta camada, em cada proporção possível. */
export function rostosNaTela(l: ImageLayer, rosto: Foco, K: number): Caixa[] {
  const [W, H] = [1080, 1080 / K];
  const janela = { w: l.w * W, h: l.h * H };
  return PROPORCOES.map((prop) => {
    const foto = prop > 1 ? { w: 1600, h: 1600 / prop } : { w: 1600 * prop, h: 1600 };
    const cabe = Math.min(janela.w / foto.w, janela.h / foto.h);
    const q = l.contida ? { w: foto.w * cabe, h: foto.h * cabe, x: (janela.w - foto.w * cabe) / 2, y: (janela.h - foto.h * cabe) / 2 } : enquadrar(foto, janela, l.foco ?? FOCO_PADRAO, l.modo ?? "inteiro");
    const r = assuntoNaJanela(q, rosto);
    return { x: l.x - l.w / 2 + r.x / W, y: l.y - l.h / 2 + r.y / H, w: r.w / W, h: r.h / H };
  });
}

/** O rosto está inteiro dentro do recorte (com a forma dele) e dentro do slide? */
function rostoInteiro(l: ImageLayer, r: Caixa, K: number): boolean {
  const folga = l.forma === "rasgado" ? 0.02 : (l.rotation ?? 0) % 360 ? 0.018 : 0.008;
  const [x0, y0, x1, y1] = [l.x - l.w / 2, l.y - l.h / 2, l.x + l.w / 2, l.y + l.h / 2];
  if (r.x < Math.max(0, x0 + folga) - 0.001 || r.y < Math.max(0, y0 + folga / K) - 0.001 || r.x + r.w > Math.min(1, x1 - folga) + 0.001 || r.y + r.h > Math.min(1, y1 - folga / K) + 0.001) return false;
  if (l.contida) return true;
  // Cantos que a forma come: tudo em fração da largura para o círculo ser círculo.
  const [w, h] = [l.w, l.h / K];
  const raio = l.forma === "circulo" || l.forma === "flor" ? Math.min(w, h) / 2 : l.forma === "arco" ? w / 2 : (l.radius ?? 0) * Math.min(w, h);
  if (!raio) return true;
  return [r.x, r.x + r.w].every((x) =>
    [r.y, r.y + r.h].every((y) => {
      const [px, py] = [x - x0, (y - y0) / K];
      const cx = Math.min(Math.max(px, raio), w - raio);
      const cy = l.forma === "arco" ? Math.max(py, raio) : Math.min(Math.max(py, raio), h - raio);
      return Math.hypot(px - cx, py - cy) <= raio * (l.forma === "flor" ? 0.9 : 1) + 0.004;
    }),
  );
}

/** Alguma coisa desenhada depois da foto passa por cima do rosto? Grão fininho e a ponta fraca do véu não contam. */
function cobre(l: Layer, r: Caixa, K: number): boolean {
  if (l.kind === "forma") {
    if ((l.opacity ?? 1) <= 0.08) return false;
    const b = { x: l.x - l.w / 2, y: l.y - l.h / 2, w: l.w, h: l.h };
    if (!sobrepoe(b, r, 0)) return false;
    if (!l.grad) return true;
    const forca = (y: number) => Math.min(1, Math.max(0, l.grad === "baixo" ? (y - b.y) / b.h : 1 - (y - b.y) / b.h)) * (l.opacity ?? 1);
    return Math.max(forca(r.y), forca(r.y + r.h)) > 0.38;
  }
  if (l.kind === "imagem") return sobrepoe({ x: l.x - l.w / 2, y: l.y - l.h / 2, w: l.w, h: l.h }, r, 0);
  if (l.kind !== "texto") return false;
  return sobrepoe(caixaDoTexto(l, K), r, l.bgColor ? 0.02 : 0);
}
/** Caixa do texto no slide; número e "Arrasta" ocupam só a ponta da deles. */
function caixaDoTexto(l: TextLayer, K: number): Caixa {
  const [w, h] = l.rotation === 270 ? [l.estilo!.h / K, (l.maxWidth ?? 1) * K] : [l.maxWidth ?? 1, l.estilo?.h ?? 0.1];
  const b = { x: l.x - w / 2, y: l.y - h / 2, w, h };
  const real = l.role === "numero" ? 0.07 : l.role === "arrasta" ? 0.19 : w;
  return { ...b, w: Math.min(w, real), x: l.align === "right" ? b.x + w - Math.min(w, real) : l.align === "center" ? l.x - Math.min(w, real) / 2 : b.x };
}

/** Os rostos desta foto aparecem inteiros e livres neste conjunto de camadas, seja qual for a proporção dela? */
export function rostoLivre(camadas: Layer[], mediaId: string, rosto: Foco, K: number): boolean {
  return camadas.every((l, i) => l.kind !== "imagem" || l.mediaId !== mediaId || rostosNaTela(l, rosto, K).every((r) => rostoInteiro(l, r, K) && !camadas.slice(i + 1).some((x) => cobre(x, r, K))));
}

/** Desenha procurando o recorte que guarda produto e rosto; se não der, o que guarda o rosto. null = este desenho não serve. */
function respeitando(c: CenaArte, escreveNaFoto: boolean, K: number, desenhar: (c: CenaArte) => Camada[]): Camada[] | null {
  if (!c.rosto || !c.mediaId) return desenhar(c);
  const { rosto } = c;
  const folgado = { x: Math.max(0, rosto.x - 0.03), y: Math.max(0, rosto.y - 0.03), w: Math.min(1, rosto.w + 0.06), h: Math.min(1, rosto.h + 0.06) };
  // Com texto em cima da foto, só serve o recorte que leva o produto em conta: senão a frase o taparia.
  for (const foco of [c.foco ? junta(c.foco, rosto) : folgado, ...(escreveNaFoto ? [] : [folgado])]) {
    const cs = desenhar({ ...c, foco });
    if (rostoLivre(cs.flatMap((x) => (x.layer ? [x.layer] : [])), c.mediaId, rosto, K)) return cs;
  }
  return null;
}

/** Faixa da foto sem assunto, em fração da altura. Vídeo e foto sem medida: a de baixo, com véu. */
function faixaLivre(c: CenaArte): { onde: "cima" | "baixo"; sobra: number } {
  if (c.video || !c.foco) return { onde: "baixo", sobra: 0.3 };
  const [cima, baixo] = [c.foco.y, 1 - (c.foco.y + c.foco.h)];
  return cima > baixo + 0.08 ? { onde: "cima", sobra: cima } : { onde: "baixo", sobra: baixo };
}
/** O texto entra por cima da foto só quando há onde: assunto grande demais pede texto fora dela. */
const cabeNaFoto = (c: CenaArte, minimo = 0.2) => faixaLivre(c).sobra >= (c.texto.length > 46 ? minimo + 0.1 : minimo);
/** Teto da altura do texto em cima da foto: até onde o assunto começa, sem subir nele. */
const ateOAssunto = (c: CenaArte, teto: number) => (c.video || !c.foco ? teto : Math.min(teto, Math.max(c.texto.length > 46 ? 0.2 : 0.15, faixaLivre(c).sobra - 0.09)));
/** Desenhos com o texto em cima da foto escurecida. */
const ESCUROS = new Set<string>(["manchete", "cheia", "detalhe", "filme"]);
const ESCREVE_NA_FOTO = new Set<string>(["manchete", "cheia", "tarja", "legenda"]);
/** Close e foto inteira lado a lado só rendem quando são imagens diferentes: foto que já é close não serve. */
const temClose = (c: CenaArte) => !c.video && !c.rosto && Boolean(c.perto && c.foco) && c.foco!.w * c.foco!.h < 0.66;
/** Na coluna a foto já entra fechada no assunto: o close só é outra imagem quando o assunto é grande. */
const temCloseNaColuna = (c: CenaArte) => temClose(c) && c.foco!.w * c.foco!.h >= 0.25;
const focoDoClose = (c: CenaArte, meio: number): CenaArte => (c.perto ? { ...c, foco: { x: Math.max(0, c.perto.x - meio), y: Math.max(0, c.perto.y - meio), w: meio * 2, h: meio * 2 } } : c);

function escolherCapa(e: EntradaArte, receita: Receita, r: () => number, cabe: (x: Desenho) => boolean): Desenho {
  const c = e.cenas[0];
  if (!c.mediaId) return "cor";
  // Frase comprida não vira letra de cartaz.
  const longa = c.texto.length > 46;
  const serve = (x: Capa) =>
    !(x === "poster" && longa) && !(x === "letreiro" && c.texto.length > 40) && !((x === "manchete" || x === "tarja") && !cabeNaFoto(c, 0.16)) && !(e.tom === "claro" && ESCUROS.has(x)) && !(x === "filme" && e.tom === "vivo") && cabe(x);
  const pedida = receita.capas.find((x) => x === e.capa && serve(x));
  if (pedida) return pedida;
  const opcoes = receita.capas.filter(serve);
  return opcoes.length ? opcoes[Math.floor(r() * opcoes.length)] : cabe("cartao") ? "cartao" : "inteira";
}

/** Páginas de cor chapada, para não cair duas seguidas. */
const COLORIDOS = new Set<string>(["palavra", "lateral", "metade", "medalha", "cor"]);

function escolherMiolo(e: EntradaArte, receita: Receita, i: number, usados: string[], repetida: boolean, r: () => number, cabe: (x: Desenho) => boolean): Desenho {
  const c = e.cenas[i];
  const anterior = usados[i - 1];
  // A ponte toma o lugar da foto do slide anterior: só quando aquela foto já apareceu inteira antes.
  const anteriorRepetida = e.cenas.slice(0, i - 1).some((x) => x.mediaId === e.cenas[i - 1].mediaId);
  if (!c.mediaId) return "palavra";
  const n = c.texto.length;
  const serve = (x: Miolo) => cabe(x) && combina(x);
  const combina = (x: Miolo) => {
    if (x === anterior) return false;
    if (e.tom === "claro" && ESCUROS.has(x)) return false;
    // Recorte muito fechado só em foto, com o assunto medido.
    if (x === "detalhe") return temClose(c) && n <= 46;
    if (x === "tira") return temClose(c) && n <= 75;
    // A ponte divide a foto entre este slide e o anterior, que precisa ter lugar na borda.
    if (x === "ponte") return !c.video && !c.rosto && !repetida && anterior === "palavra" && anteriorRepetida;
    if (x === "palavra") return n > 0 && n <= 40;
    if (x === "lateral") return n > 0 && n <= 22;
    if (x === "cheia") return !n || cabeNaFoto(c);
    if (x === "legenda") return n <= 60 && cabeNaFoto(c, 0.14);
    if (x === "coluna") return n > 0 && n <= 75 && (temCloseNaColuna(c) || n >= 56);
    return true;
  };
  // A ponte é o truque mais marcante: dois carrosséis em três, senão toda casa tem a mesma.
  const pontes = receita.miolos.includes("ponte") && e.semente % 3 > 0;
  // A mesma foto de novo: só como detalhe ou atrás da palavra, nunca igual à primeira vez.
  if (repetida) {
    const seguinte = e.cenas[i + 1];
    const abrePonte = pontes && seguinte?.mediaId && !seguinte.video && !e.cenas.slice(0, i + 1).some((x) => x.mediaId === seguinte.mediaId);
    const outra = (abrePonte ? (["palavra", "detalhe", "lateral"] as const) : (["detalhe", "lateral", "palavra"] as const)).find((x) => (receita.miolos.includes(x) || x === "palavra") && serve(x));
    if (outra) return outra;
  }
  const sugerido = e.miolos?.[i - 1] as Miolo | undefined;
  if (sugerido && receita.miolos.includes(sugerido) && serve(sugerido)) return sugerido;
  // Depois da palavra, a ponte: a foto atravessa a borda e puxa o dedo.
  if (pontes && serve("ponte")) return "ponte";
  const opcoes = receita.miolos.filter((x) => x !== "ponte" && serve(x));
  // Ritmo: o que ainda não saiu vem primeiro, cor e foto cheia não se repetem em seguida.
  const nota = (x: Miolo, k: number) =>
    k * 0.5 + usados.filter((u) => u === x).length * 4 + (COLORIDOS.has(x) && COLORIDOS.has(anterior) ? 5 : 0) + (ESCUROS.has(x) && ESCUROS.has(anterior) ? 3 : 0) + (x === "palavra" && i === 1 ? 2 : 0) + r() * 1.6;
  return opcoes.map((x, k) => ({ x, n: nota(x, k) })).sort((a, b) => a.n - b.n)[0]?.x ?? (cabe("margem") ? "margem" : "inteira");
}

// ---------- peças ----------

type Camada = { layer?: ImageLayer | ShapeLayer | TextLayer; /** Cor do "Arrasta" na base. */ cor?: string; /** Onde o "Arrasta" tem lugar; sem isto, à direita. */ puxa?: "left" | "center"; /** Cor do número no topo. */ topo?: string; fundo?: string };
type Ctx = { c: CenaArte; i: number; lado: boolean; total: number; varias: boolean; marca?: string; handle?: string; semente: number };
type Ferramentas = ReturnType<typeof ferramentas>;

/** Tinta do véu sobre a foto: o escuro da própria paleta, para o degradê não ficar cinza. */
const VEU = (p: Paleta) => misturar(p.fundo2, "#0b0908", 0.82);
const CLARO = "#fffaf2";
const CONDENSADA = /^(Anton|League Gothic|Oswald)$/;
/** Largura média da letra de cada família, em relação ao tamanho: serve para reservar a altura do texto. */
const LARGURA: Record<string, number> = { Anton: 0.45, "League Gothic": 0.36, Oswald: 0.47, "Bowlby One": 0.72, "Abril Fatface": 0.53, "Cormorant Garamond": 0.44, "Instrument Serif": 0.41, Caveat: 0.4, "Playfair Display": 0.5, "Bodoni Moda": 0.5, Gloock: 0.52, Newsreader: 0.47 };

/**
 * Altura (fração do slide) que a frase pede nesta largura, até o teto, e o tamanho de letra que cabe nela: a
 * foto fica com tudo o que sobra, sem buraco no meio. `K`: largura dividida pela altura do slide.
 */
export function alturaDaFrase(t: string, w: number, { fonte, K, max, teto, alta, min = 0 }: { fonte: Fonte; K: number; max: number; teto: number; alta?: boolean; min?: number }): { h: number; max: number } {
  const l = (LARGURA[fonte.familia] ?? 0.55) * (alta ? 1.16 : 1) + (fonte.tracking ?? 0);
  const linha = CONDENSADA.test(fonte.familia) ? 1.14 : 1.02;
  const palavras = t.split(/\s+/).map((x) => x.length);
  const maior = Math.max(...palavras, 1);
  let px = max;
  let h = teto;
  for (; px > 0.03; px -= 0.004) {
    if (maior * l * px > w) continue;
    const cabem = w / (l * px);
    let linhas = 1;
    let usada = 0;
    for (const n of palavras) {
      if (usada && usada + 1 + n > cabem) [linhas, usada] = [linhas + 1, n];
      else usada += (usada ? 1 : 0) + n;
    }
    h = (linhas * linha + 0.16) * px * K;
    if (h <= teto) break;
  }
  return { h: Math.max(min, Math.min(teto, h)), max: Math.min(max, px * 1.12) };
}

function ferramentas(f: Par, p: Paleta, e: Pick<EntradaArte, "estilo" | "aspecto" | "escala">) {
  /** Largura dividida pela altura: transforma fração da largura em fração da altura. */
  const K = e.aspecto === "1:1" ? 1 : e.aspecto === "9:16" ? 0.5625 : 0.8;
  const E = e.escala ?? 1;
  const centro = (b: Caixa) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  const foto = (c: CenaArte, b: Caixa, modo: Enquadramento, extra: Partial<ImageLayer> = {}): Camada => ({
    layer: { id: "", kind: "imagem", mediaId: c.mediaId!, ...centro(b), modo: c.rosto ? "inteiro" : modo, ...(c.foco ? { foco: c.foco } : {}), principal: true, ...extra },
  });
  const desenho = (shape: ShapeKind, b: Caixa, fill: string, extra: Partial<ShapeLayer> = {}): Camada => ({ layer: { id: "", kind: "forma", shape, ...centro(b), fill, role: "arte", ...extra } });
  const forma = (b: Caixa, fill: string, extra: Partial<ShapeLayer> = {}) => desenho("retangulo", b, fill, extra);
  type OpcoesTexto = { max: number; align?: TextLayer["align"]; camada?: Partial<TextLayer> } & Omit<TextoEstilo, "familia" | "peso" | "h">;
  const texto = (role: TextRole, text: string, b: Caixa, fonte: Fonte, cor: string, o: OpcoesTexto): Camada => {
    const { max, align = "left", camada = {}, ...estilo } = o;
    // Letra condensada em caixa alta tem acento alto: "À MÃO" precisa de mais entrelinha.
    const folga = CONDENSADA.test(fonte.familia) && !estilo.cartaz ? { linha: estilo.alta ? 1.2 : 1.1 } : {};
    return {
      layer: { id: "", kind: "texto", text: text.replace(/\s*\n\s*/g, " ").trim(), x: b.x + b.w / 2, y: b.y + b.h / 2, maxWidth: b.w, size: max, weight: 700, color: cor, align, role, estilo: { familia: fonte.familia, peso: fonte.peso, ...(fonte.italico ? { italico: true } : {}), ...(fonte.tracking ? { tracking: fonte.tracking } : {}), ...estilo, ...folga, fina: true, h: b.h }, ...camada },
    };
  };
  const zona = (t: string, w: number, o: { max: number; teto: number; fonte?: Fonte; alta?: boolean; min?: number }) =>
    alturaDaFrase(t, w, { ...o, fonte: o.fonte ?? f.titulo, K, max: Math.min(0.42, o.max * E), teto: Math.min(0.62, o.teto * E) });
  return {
    f,
    p,
    K,
    E,
    estilo: e.estilo,
    foto,
    forma,
    desenho,
    texto,
    zona,
    /** Lado do quadrado (ou do círculo) em fração da altura. */
    q: (w: number) => w * K,
    veu: VEU(p),
    /** Degradê escuro em cima ou embaixo, para o texto claro ter contraste sobre qualquer foto. */
    degrade: (onde: "cima" | "baixo", h = 0.55, op = 0.94): Camada[] => [forma({ x: 0, y: onde === "baixo" ? 1 - h : 0, w: 1, h }, VEU(p), { grad: onde, opacity: op })],
    assina: (t: string, b: Caixa, cor: string, o: Partial<OpcoesTexto> = {}) => texto("assinatura", t, b, f.corpo, cor, { max: 0.029, ancora: "topo", ...o }),
    arrasta: (cor: string, align: "left" | "center" | "right" = "right"): Camada[] => [texto("arrasta", "Arrasta →", { x: align === "left" ? M : align === "center" ? 0.33 : 1 - M - 0.34, y: align === "center" ? 0.898 : 0.925, w: 0.34, h: 0.034 }, f.corpo, cor, { max: 0.034, align, ancora: "base" })],
    folio: (n: number, total: number, cor: string): Camada[] => [texto("numero", `${n}/${total}`, { x: 1 - M - 0.2, y: 0.042, w: 0.2, h: 0.026 }, f.corpo, cor, { max: 0.026, align: "right", ancora: "topo" })],
  };
}

/** A cor do fundo mais perto da luz: bem mais clara com letra escura, só um pouco com letra clara. */
const luz = (p: Paleta, n: number) => misturar(p.fundo, "#ffffff", razao("#ffffff", p.tinta) < 3 ? n * 0.1 : n);
/** Sombra de objeto pousado na mesa. */
export const POUSO = { x: 0.004, y: 0.014, blur: 0.03, cor: "#2a1608", op: 0.32 };
export const fitaCor = (p: Paleta) => (distancia("#f3d48c", p.fundo2) < 130 ? "#fff2cc" : "#f3d48c");
/** Sombra dura de letreiro: escura atrás de letra clara, clara atrás de letra escura. */
export const sombraPintada = (p: Paleta) => (razao("#ffffff", p.tinta2) < 3 ? misturar(p.fundo2, "#1a0c06", 0.72) : misturar(p.fundo2, "#fffaf0", 0.7));
/** Mostarda de placa antiga, ou o creme quando a casa já é amarela. */
export const segundaCor = (p: Paleta) => (razao("#e5a336", p.fundo2) > 1.7 ? "#e5a336" : misturar(p.tinta, "#b4532a", 0.5));

/** Desenho da capa e dos slides do meio. Nada aqui escreve texto que não seja do post ou o nome da casa. */
const DESENHOS: Record<Desenho, (t: Ferramentas, x: Ctx) => Camada[]> = {
  // ---- capas ----
  // Foto na tela toda e o título grande na faixa livre.
  manchete: (t, { c }) => {
    const { onde } = faixaLivre(c);
    const centro = t.estilo === "cinema";
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.17, teto: ateOAssunto(c, 0.36) });
    const y = onde === "baixo" ? 0.885 - z.h : 0.085;
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...t.degrade(onde, Math.min(0.8, z.h + 0.34)),
      ...t.degrade(onde === "cima" ? "baixo" : "cima", 0.16, 0.7),
      t.texto("titulo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, CLARO, { max: z.max, linha: 0.98, align: centro ? "center" : "left", ancora: onde === "baixo" ? "base" : "topo" }),
      { cor: CLARO },
    ];
  },
  // Foto grande e um bloco de papel que sobe por cima dela, com o título.
  cartao: (t, { c, lado, marca }) => {
    const x = lado ? 0 : 0.14;
    const w = 0.86 - M * 1.6;
    const z = t.zona(c.texto, w, { max: 0.135, teto: 0.3 });
    const topo = 0.895 - z.h - (marca ? 0.06 : 0.02);
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: topo + 0.07 }, "medio"),
      t.forma({ x, y: topo - 0.035, w: 0.86, h: 1.04 - topo }, t.p.fundo),
      ...(marca ? [t.assina(marca, { x: x + M, y: topo + 0.004, w: 0.6, h: 0.03 }, t.p.destaque)] : []),
      t.texto("titulo", c.texto, { x: x + M, y: topo + (marca ? 0.055 : 0.015), w, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, ancora: "topo" }),
      { cor: t.p.tinta },
    ];
  },
  // Cor da casa na página toda; a foto sai pela borda.
  cor: (t, { c, lado, semente }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.19, teto: c.mediaId ? 0.36 : 0.75 });
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", semente }),
      t.texto("titulo", c.texto, { x: M, y: 0.085, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 0.98, ancora: "topo" }),
      ...(c.mediaId ? [t.foto(c, { x: lado ? 0.16 : 0, y: 0.085 + z.h + 0.05, w: 0.84, h: 0.91 - 0.135 - z.h }, "medio")] : []),
      { cor: t.p.tinta2 },
    ];
  },
  // Letra de cartaz: cada linha cresce até a margem.
  poster: (t, { c }) => {
    const h = c.texto.length <= 20 ? 0.36 : 0.44;
    return [
      { fundo: t.p.fundo },
      t.foto(c, { x: 0, y: h + 0.1, w: 1, h: 0.9 - h }, "medio"),
      t.texto("titulo", c.texto, { x: M * 0.75, y: 0.055, w: 1 - M * 1.5, h }, t.f.titulo, t.p.tinta, { max: 0.42, linha: 1, alta: true, cartaz: true, ancora: "meio" }),
      ...t.degrade("baixo", 0.16),
      { cor: CLARO },
    ];
  },
  // Página de revista: cabeçalho com fio, foto com margem e título que conversa com ela.
  janela: (t, { c, marca, semente }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.165, teto: 0.34 });
    const y = 0.91 - z.h;
    return [
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "papel", semente }),
      ...(marca ? [t.assina(marca, { x: M, y: 0.042, w: 0.6, h: 0.03 }, t.p.tinta)] : []),
      t.forma({ x: M, y: 0.078, w: 1 - M * 2, h: 0.0016 }, t.p.tinta),
      t.foto(c, { x: M, y: 0.1, w: 1 - M, h: y - 0.15 }, "medio"),
      t.texto("titulo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.96, ancora: "topo" }),
      { cor: t.p.tinta },
    ];
  },
  // Foto na tela toda e cada linha do título numa tarja: lê-se em cima de qualquer foto.
  tarja: (t, { c }) => {
    const { onde } = faixaLivre(c);
    const cartaz = t.estilo === "cartaz";
    const z = t.zona(c.texto, 0.82, { max: cartaz ? 0.2 : 0.145, teto: ateOAssunto(c, 0.4), alta: cartaz });
    const y = onde === "baixo" ? 0.885 - z.h : 0.09;
    const fundo = cartaz ? t.p.fundo2 : "#0d0c0b";
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...t.degrade("baixo", 0.3, 0.75),
      t.texto("titulo", c.texto, { x: M + 0.015, y, w: 0.82, h: z.h }, t.f.titulo, cartaz ? t.p.tinta2 : CLARO, { max: z.max * 0.9, linha: 1.16, alta: cartaz, ancora: onde === "baixo" ? "base" : "topo", camada: { bgColor: fundo } }),
      { cor: CLARO },
    ];
  },
  // Cartaz de filme: a foto escurece até virar a página, título no centro e a casa como crédito.
  filme: (t, { c, marca, semente, varias }) => {
    const z = t.zona(c.texto, 0.82, { max: 0.15, teto: 0.3 });
    const y = (varias ? 0.86 : 0.91) - z.h;
    return [
      { fundo: t.p.fundo },
      t.foto(c, { x: 0, y: 0, w: 1, h: Math.min(0.8, y + 0.12) }, "medio"),
      t.forma({ x: 0, y: 0.12, w: 1, h: Math.min(0.8, y + 0.12) - 0.118 }, t.p.fundo, { grad: "baixo" }),
      ...t.degrade("cima", 0.2, 0.7),
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "grao", opacity: 0.05, semente }),
      ...(marca ? [t.assina(marca, { x: 0.15, y: y - 0.05, w: 0.7, h: 0.03 }, t.p.destaque, { align: "center", tracking: 0.22, alta: true, max: 0.022 })] : []),
      t.texto("titulo", c.texto, { x: 0.09, y, w: 0.82, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.98, align: "center", ancora: "topo" }),
      { cor: t.p.tinta },
    ];
  },
  // Mesa de recortes: foto revelada com fita e o título num pedaço de papel rasgado.
  mesa: (t, { c, lado, semente }) => {
    const z = t.zona(c.texto, 0.74, { max: 0.135, teto: 0.28 });
    const y = 0.885 - z.h;
    const g = lado ? -2.4 : 2.2;
    const hf = y - 0.1;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "papel", semente }),
      t.desenho("rasgado", { x: lado ? 0.42 : -0.1, y: -0.05, w: 0.7, h: 0.5 }, misturar(t.p.fundo2, "#ffffff", 0.16), { semente: semente + 2, rotation: lado ? 5 : 355, textura: "papel" }),
      t.foto(c, { x: 0.12, y: 0.07, w: 0.76, h: hf }, "medio", { rotation: (g + 360) % 360, borda: { cor: "#fffdf7", w: 0.026 }, sombra: POUSO }),
      t.desenho("fita", { x: lado ? 0.06 : 0.66, y: 0.035, w: 0.28, h: 0.05 }, fitaCor(t.p), { rotation: lado ? 330 : 28, opacity: 0.9, semente: semente + 3 }),
      t.desenho("rasgado", { x: 0.05, y: y - 0.045, w: 0.9, h: z.h + 0.085 }, "#fdf8ee", { semente: semente + 4, rotation: lado ? 0.8 : 359.2, textura: "papel", sombra: POUSO }),
      t.texto("titulo", c.texto, { x: 0.13, y, w: 0.74, h: z.h }, t.f.titulo, "#1d1511", { max: z.max, linha: 0.98, ancora: "meio" }),
      { cor: t.p.tinta2 },
    ];
  },
  // A foto em cima e o papel rasgado subindo por cima dela.
  rasgo: (t, { c, semente, marca }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.155, teto: 0.34 });
    const y = 0.885 - z.h;
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: y - 0.01 }, "medio"),
      t.desenho("rasgado", { x: -0.04, y: y - 0.085, w: 1.08, h: 1.12 - y }, t.p.fundo, { semente, textura: "papel", sombra: { ...POUSO, y: -0.006 } }),
      ...(marca ? [t.desenho("fita", { x: M - 0.02, y: y - 0.1, w: Math.min(0.64, marca.length * 0.018 + 0.1), h: 0.05 }, fitaCor(t.p), { rotation: 357.5, semente: semente + 1, opacity: 0.95 }), t.assina(marca, { x: M + 0.015, y: y - 0.0875, w: 0.58, h: 0.03 }, "#1d1511", { ancora: "meio", camada: { rotation: 357.5 } })] : []),
      t.texto("titulo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.98, ancora: "topo" }),
      { cor: t.p.tinta },
    ];
  },
  // O produto num palco em arco, com luz atrás e a sombra no chão.
  palco: (t, { c, marca }) => {
    const z = t.zona(c.texto, 0.84, { max: 0.16, teto: 0.32 });
    const y = marca ? 0.105 : 0.075;
    const topo = y + z.h + 0.045;
    return [
      { fundo: t.p.fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, luz(t.p, 0.55), { fill2: misturar(t.p.fundo, t.p.fundo2, 0.22) }),
      t.desenho("circulo", { x: 0.02, y: topo - 0.06, w: 0.96, h: t.q(0.96) }, luz(t.p, 0.6), { opacity: 0.55 }),
      ...(marca ? [t.assina(marca, { x: 0.1, y: 0.048, w: 0.8, h: 0.03 }, t.p.destaque, { align: "center" })] : []),
      t.texto("titulo", c.texto, { x: 0.08, y, w: 0.84, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.98, align: "center", ancora: "topo" }),
      t.foto(c, { x: 0.13, y: topo, w: 0.74, h: 0.91 - topo }, "medio", { forma: "arco", sombra: { x: 0, y: 0.02, blur: 0.05, cor: t.p.tinta, op: 0.28 } }),
      { cor: t.p.tinta },
    ];
  },
  // Um círculo enorme que sai pela borda: a foto puxa para o próximo slide.
  disco: (t, { c, marca }) => {
    const z = t.zona(c.texto, 0.84, { max: 0.165, teto: 0.34 });
    const y = marca ? 0.11 : 0.08;
    const topo = y + z.h + 0.04;
    const d = Math.min(1.05, (1.02 - topo) / t.K);
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { fill2: misturar(t.p.fundo2, "#000000", 0.16), angulo: 20 }),
      t.desenho("circulo", { x: 1.06 - d - 0.05, y: topo - t.q(0.05) + 0.01, w: Math.min(1.55, d + 0.1), h: t.q(d + 0.1) }, misturar(t.p.fundo2, t.p.tinta2, 0.08)),
      t.foto(c, { x: 1.06 - d, y: topo + 0.01, w: d, h: t.q(d) }, "medio", { forma: "circulo" }),
      ...(marca ? [t.assina(marca, { x: M, y: 0.048, w: 0.6, h: 0.03 }, t.p.tinta2)] : []),
      t.texto("titulo", c.texto, { x: M, y, w: 0.84, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 0.96, ancora: "topo" }),
      { cor: t.p.tinta2, puxa: "left" },
    ];
  },
  // Letreiro de rua: raios, foto redonda com aros e letra com sombra pintada.
  letreiro: (t, { c, semente }) => {
    const z = t.zona(c.texto, 0.86, { max: 0.17, teto: 0.34, alta: t.f.titulo.familia === "Bowlby One" });
    const topo = 0.075 + z.h + 0.04;
    const d = Math.min(0.8, (0.91 - topo) / t.K);
    const cx = 0.5 - d / 2;
    const aro = (n: number, cor: string) => t.desenho("circulo", { x: cx - n, y: topo - t.q(n) + t.q(0.035), w: d + n * 2, h: t.q(d + n * 2) }, cor);
    const segunda = segundaCor(t.p);
    return [
      { fundo: t.p.fundo2 },
      t.desenho("raios", { x: -0.25, y: topo + t.q(d) / 2 - 0.8 + t.q(0.035), w: 1.5, h: 1.6 }, misturar(t.p.fundo2, t.p.tinta2, 0.12), { semente }),
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", opacity: 0.05, semente }),
      aro(0.05, t.p.fundo),
      aro(0.032, segunda),
      aro(0.014, t.p.fundo),
      t.foto(c, { x: cx, y: topo + t.q(0.035), w: d, h: t.q(d) }, "medio", { forma: "circulo" }),
      t.texto("titulo", c.texto, { x: 0.07, y: 0.075, w: 0.86, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 1.04, align: "center", ancora: "meio", alta: t.f.titulo.familia === "Bowlby One", camada: { sombra: { x: 0.008, y: 0.009, cor: sombraPintada(t.p) } } }),
      { cor: t.p.tinta2 },
    ];
  },
  // Rótulo antigo: moldura dupla, foto em arco e o nome da casa no alto.
  rotulo: (t, { c, marca, semente }) => {
    const z = t.zona(c.texto, 0.76, { max: 0.135, teto: 0.3 });
    const y = 0.86 - z.h;
    const segunda = segundaCor(t.p);
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", semente }),
      t.forma({ x: 0.04, y: 0.032, w: 0.92, h: 0.936 }, t.p.fundo, { radius: 0.06, borda: { cor: t.p.fundo2, w: 0.005, dentro: 0.018 }, textura: "papel", semente }),
      ...(marca ? [t.assina(marca, { x: 0.14, y: 0.075, w: 0.72, h: 0.035 }, t.p.destaque, { align: "center", alta: true, tracking: 0.16, max: 0.026 })] : []),
      t.desenho("arco", { x: 0.135, y: 0.118, w: 0.73, h: y - 0.15 }, segunda),
      t.foto(c, { x: 0.155, y: 0.134, w: 0.69, h: y - 0.166 }, "medio", { forma: "arco" }),
      t.texto("titulo", c.texto, { x: 0.12, y, w: 0.76, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, align: "center", ancora: "meio" }),
      { cor: t.p.tinta, puxa: "center" },
    ];
  },

  // ---- meio ----
  // A foto manda; o texto é uma linha na faixa livre.
  cheia: (t, { c }) => {
    const { onde } = faixaLivre(c);
    const centro = t.estilo === "cinema";
    const z = t.zona(c.texto, 0.82, { max: 0.12, teto: ateOAssunto(c, 0.26) });
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...(onde === "baixo" ? t.degrade("cima", 0.14, 0.8) : []),
      ...(c.texto ? [...t.degrade(onde, z.h + 0.3), t.texto("corpo", c.texto, { x: centro ? 0.09 : M, y: onde === "baixo" ? 0.935 - z.h : 0.1, w: 0.82, h: z.h }, t.f.titulo, CLARO, { max: z.max, linha: 1, align: centro ? "center" : "left", ancora: onde === "baixo" ? "base" : "topo" })] : []),
      { topo: CLARO },
    ];
  },
  // A textura de perto na página toda e a foto inteira pequena, como prova.
  detalhe: (t, { c, lado }) => {
    const z = t.zona(c.texto, 0.82, { max: 0.13, teto: 0.26, fonte: t.f.enfase });
    const w = 0.31;
    return [
      t.foto(focoDoClose(c, 0.12), { x: 0, y: 0, w: 1, h: 1 }, "detalhe"),
      ...t.degrade("cima", 0.14, 0.8),
      ...t.degrade("baixo", z.h + 0.3),
      t.foto(c, { x: lado ? M : 1 - M - w, y: 0.1, w, h: t.q(w * 1.2) }, "inteiro", { borda: { cor: CLARO, w: 0.01 }, sombra: { x: 0, y: 0.01, blur: 0.03, cor: "#000000", op: 0.35 } }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y: 0.935 - z.h, w: 0.82, h: z.h }, t.f.enfase, CLARO, { max: z.max, linha: 1, ancora: "base" })] : []),
      { topo: CLARO },
    ];
  },
  // Página com margem larga: foto deslocada, fio e legenda.
  margem: (t, { c, lado }) => {
    const x = lado ? 0 : 0.17;
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.125, teto: 0.24 });
    const y = 0.93 - z.h;
    return [
      t.foto(c, { x, y: 0.095, w: 0.83, h: (c.texto ? y - 0.055 : 0.93) - 0.095 }, "medio"),
      ...(c.texto ? [t.forma({ x: M, y: y - 0.028, w: 0.12, h: 0.0045 }, t.p.destaque), t.texto("corpo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Respiro: a frase ocupa a página e a foto vira uma faixa.
  palavra: (t, { c, semente, lado }) => {
    const alta = t.f.titulo.italico === undefined && !t.f.enfase.italico && t.f.enfase.familia === t.f.titulo.familia && t.estilo !== "vitrine";
    const teto = c.mediaId ? 0.47 : 0.8;
    const z = t.zona(c.texto || " ", 1 - M * 2, { max: 0.25, teto, fonte: t.f.enfase, alta, min: c.mediaId ? 0.2 : 0.3 });
    const y = Math.max(0.6, z.h + 0.16);
    const b = { x: 0, y, w: 1, h: 1 - y };
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, t.estilo === "vitrine" ? { fill2: misturar(t.p.fundo2, "#000000", 0.16), angulo: 20 } : { textura: t.estilo === "colagem" ? "papel" : "grao", semente }),
      t.texto("corpo", c.texto || " ", { x: M, y: 0.1, w: 1 - M * 2, h: y - 0.16 }, t.f.enfase, t.p.tinta2, { max: z.max, linha: alta ? 1.12 : 0.98, ancora: "meio", ...(alta ? { alta: true } : {}) }),
      ...(c.mediaId
        ? t.estilo === "colagem"
          ? [t.foto(c, { x: -0.04, y: y - 0.01, w: 1.08, h: 1.05 - y }, "close", { forma: "rasgado", borda: { cor: "#fffdf7", w: 0.008 }, semente })]
          : t.estilo === "vitrine"
            ? [t.foto(c, { x: lado ? M : 0.2, y: y - 0.02, w: 0.8 - M, h: 1.06 - y }, "close", { radius: 0.08 })]
            : [t.foto(c, b, "close")]
        : []),
      { topo: t.p.tinta2 },
    ];
  },
  // Segunda metade da foto que começou no slide anterior (ligarPontes põe a primeira).
  ponte: (t, { c }) => [
    t.foto(c, PONTE.aqui, "medio", acabamentoDaPonte(t.estilo)),
    ...(c.texto ? [t.texto("corpo", c.texto, { x: 0.485, y: 0.2, w: 0.515 - M, h: 0.6 }, t.f.titulo, t.p.tinta, { max: 0.15, linha: 1.02, ancora: "meio" })] : []),
    { topo: t.p.tinta },
  ],
  // Foto em coluna alta; na outra, o close em cima e o texto grande embaixo, sem buraco.
  coluna: (t, { c, lado, marca, semente }) => {
    const cor = t.estilo === "cartaz";
    const [fundo, tinta] = cor ? [t.p.fundo2, t.p.tinta2] : [t.p.fundo, t.p.tinta];
    const corte = t.E > 1.1 || !temCloseNaColuna(c) ? 0.36 : 0.45;
    const x = lado ? M : corte + 0.045;
    const w = 1 - corte - 0.045 - M;
    const z = t.zona(c.texto, w, { max: cor ? 0.24 : 0.17, teto: temCloseNaColuna(c) ? 0.46 : 0.7, alta: cor });
    const base = marca ? 0.862 : 0.935;
    const alto = temCloseNaColuna(c) ? base - z.h - 0.05 : 0;
    return [
      { fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, fundo, { textura: cor ? "grao" : "papel", semente }),
      t.foto(c, { x: lado ? 1 - corte : 0, y: 0, w: corte, h: 1 }, "medio"),
      ...(alto > 0.12 ? [t.foto(focoDoClose(c, 0.14), { x: lado ? 0 : corte + 0.012, y: 0, w: 1 - corte - 0.012, h: alto }, "detalhe")] : []),
      t.texto("corpo", c.texto, alto > 0.12 ? { x, y: base - z.h, w, h: z.h } : { x, y: 0.1, w, h: base - 0.1 }, t.f.titulo, tinta, { max: z.max, linha: 1, ancora: "meio", ...(cor ? { alta: true } : {}) }),
      ...(marca ? [t.forma({ x, y: 0.89, w, h: 0.0016 }, tinta), t.assina(marca, { x, y: 0.908, w, h: 0.03 }, tinta)] : []),
      { topo: lado || alto > 0.12 ? CLARO : tinta },
      ...(alto > 0.12 ? t.degrade("cima", 0.14, 0.7) : lado ? [t.forma({ x: 1 - corte, y: 0, w: corte, h: 0.14 }, t.veu, { grad: "cima", opacity: 0.7 })] : []),
    ];
  },
  // Palavra gigante deitada na lateral, foto ao lado.
  lateral: (t, { c, lado, semente }) => {
    const w = 0.34;
    const x = lado ? 0.035 : 1 - w - 0.035;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", semente }),
      t.foto(c, { x: lado ? w + 0.07 : 0, y: 0, w: 1 - w - 0.07, h: 1 }, "medio"),
      // Girada: a largura da caixa corre na vertical.
      t.texto("corpo", c.texto, { x: x + w / 2 - 0.42 / t.K, y: 0.52 - (w * t.K) / 2, w: 0.84 / t.K, h: w * t.K }, t.f.titulo, t.p.tinta2, { max: 0.42, linha: 1, alta: true, cartaz: true, ancora: "meio", align: "center", camada: { rotation: 270 } }),
      { topo: lado ? CLARO : t.p.tinta2 },
      ...(lado ? [t.forma({ x: w + 0.07, y: 0, w: 1 - w - 0.07, h: 0.14 }, t.veu, { grad: "cima", opacity: 0.7 })] : []),
    ];
  },
  // Legenda de documentário: cada linha na sua tarja, direto na foto.
  legenda: (t, { c, lado }) => {
    const { onde } = faixaLivre(c);
    const z = t.zona(c.texto, 0.8, { max: t.estilo === "cartaz" ? 0.15 : 0.115, teto: ateOAssunto(c, 0.3) });
    const branca = lado && t.estilo === "bastidor";
    const [fundo, tinta] = branca ? [CLARO, "#14100d"] : t.estilo === "cartaz" ? [t.p.fundo2, t.p.tinta2] : ["#0d0c0b", CLARO];
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...t.degrade("cima", 0.14, 0.7),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M + 0.015, y: onde === "baixo" ? 0.92 - z.h : 0.1, w: 0.8, h: z.h }, t.f.titulo, tinta, { max: z.max * 0.9, linha: 1.18, ancora: onde === "baixo" ? "base" : "topo", camada: { bgColor: fundo } })] : []),
      { topo: CLARO },
    ];
  },
  // Dois quadros da mesma foto que mostram coisas diferentes: ela inteira e a textura bem de perto.
  tira: (t, { c, lado }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.125, teto: 0.22 });
    const y = 0.93 - z.h;
    const g = 0.016 * t.K;
    const alto = y - 0.045 - 0.095 - g;
    const [geral, perto] = lado ? [0.095, 0.095 + alto * 0.64 + g] : [0.095 + alto * 0.36 + g, 0.095];
    return [
      t.foto(c, { x: M, y: geral, w: 1 - M * 2, h: alto * 0.64 }, "inteiro"),
      t.foto(focoDoClose(c, 0.1), { x: M, y: perto, w: 1 - M * 2, h: alto * 0.36 }, "detalhe"),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Tela larga: faixa de cinema com preto em volta e o texto como legenda.
  horizonte: (t, { c, semente }) => {
    const z = t.zona(c.texto, 0.8, { max: 0.1, teto: 0.22 });
    const h = Math.min(0.62, 0.83 - z.h);
    const y = (1 - h - z.h - 0.05) / 2;
    return [
      { fundo: t.p.fundo },
      t.foto(c, { x: 0, y, w: 1, h }, "medio"),
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "grao", opacity: 0.05, semente }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: 0.1, y: y + h + 0.045, w: 0.8, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1.02, align: "center", ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Foto revelada, torta, presa com fita; a legenda embaixo, como anotação.
  polaroide: (t, { c, lado, semente }) => {
    const z = t.zona(c.texto, 0.84, { max: 0.125, teto: 0.22 });
    const y = 0.925 - z.h;
    const g = lado ? 2.6 : 357.2;
    const hf = y - 0.175;
    return [
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "papel", semente }),
      t.forma({ x: 0.1, y: 0.1, w: 0.8, h: hf + 0.055 }, "#fffdf7", { rotation: g, sombra: POUSO }),
      t.foto(c, { x: 0.135, y: 0.119, w: 0.73, h: hf - 0.022 }, "medio", { rotation: g }),
      t.desenho("fita", { x: 0.35, y: 0.077, w: 0.3, h: 0.048 }, fitaCor(t.p), { rotation: lado ? 358 : 3, opacity: 0.9, semente }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: 0.08, y, w: 0.84, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, align: "center", ancora: "meio" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Recado em folha pautada, com a foto presa no canto.
  bilhete: (t, { c, lado, semente }) => {
    const g = lado ? 358.4 : 1.6;
    const x = lado ? M : 0.43;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "papel", semente }),
      t.desenho("rasgado", { x: 0.07, y: 0.36, w: 0.86, h: 0.57 }, "#fdf9ef", { rotation: g, semente, textura: "papel", padrao: { tipo: "pauta", cor: "#9db4c9", op: 0.5, passo: 0.062 }, sombra: POUSO }),
      t.foto(c, { x: x - 0.01, y: 0.085, w: 0.5, h: 0.38 }, "medio", { rotation: lado ? 356.5 : 3.5, borda: { cor: "#fffdf7", w: 0.018 }, sombra: POUSO }),
      t.desenho("fita", { x: x + 0.12, y: 0.06, w: 0.24, h: 0.046 }, fitaCor(t.p), { rotation: lado ? 352 : 6, opacity: 0.9, semente: semente + 1 }),
      t.texto("corpo", c.texto || " ", { x: 0.15, y: 0.505, w: 0.7, h: 0.36 }, t.f.titulo, "#1d1511", { max: 0.145, linha: 1.02, ancora: "meio", camada: { rotation: g } }),
      { topo: t.p.tinta2 },
    ];
  },
  // A foto rasgada em cima da página, com a palavra embaixo.
  rasgada: (t, { c, semente, lado }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.135, teto: 0.24 });
    const y = 0.93 - z.h;
    return [
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "papel", semente }),
      t.desenho("rasgado", { x: lado ? 0.2 : -0.12, y: 0.13, w: 0.92, h: y - 0.18 }, t.p.fundo2, { semente: semente + 5, rotation: lado ? 2 : 358, textura: "papel" }),
      t.foto(c, { x: lado ? M : -0.03, y: 0.1, w: 0.955, h: y - 0.165 }, "medio", { forma: "rasgado", borda: { cor: "#fffdf7", w: 0.009 }, sombra: POUSO, semente, rotation: lado ? 359.2 : 0.8 }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Cartela de produto: foto de cantos redondos, sombra macia e o texto no centro.
  cartela: (t, { c, semente }) => {
    const retro = t.estilo === "retro";
    const z = t.zona(c.texto, 0.82, { max: 0.12, teto: 0.22 });
    const y = 0.925 - z.h;
    return [
      { fundo: t.p.fundo },
      retro ? t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "papel", semente }) : t.forma({ x: 0, y: 0, w: 1, h: 1 }, luz(t.p, 0.6), { fill2: misturar(t.p.fundo, t.p.fundo2, 0.16) }),
      ...(retro ? [t.forma({ x: 0.105, y: 0.112, w: 0.82, h: y - 0.155 }, t.p.fundo2, { radius: 0.09 })] : []),
      t.foto(c, { x: M + (retro ? 0 : 0.005), y: 0.095, w: 0.84, h: y - 0.15 }, "medio", { radius: 0.09, ...(retro ? { borda: { cor: t.p.tinta, w: 0.005 } } : { sombra: { x: 0, y: 0.022, blur: 0.06, cor: t.p.tinta, op: 0.25 } }) }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: 0.09, y, w: 0.82, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1, align: "center", ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Círculo grande com a foto e um disco de cor fazendo sombra.
  bolha: (t, { c, lado }) => {
    const z = t.zona(c.texto, 0.84, { max: 0.14, teto: 0.26 });
    const d = Math.min(0.92, (0.83 - z.h) / t.K);
    const x = lado ? 1.03 - d : -0.03;
    const y = 0.075 + Math.max(0, 0.8 - z.h - t.q(d)) / 2;
    return [
      { fundo: t.p.fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { fill2: luz(t.p, 0.5) }),
      t.desenho("circulo", { x: x + (lado ? -0.07 : 0.07), y: y + 0.01 + t.q(0.02), w: d, h: t.q(d) }, t.p.fundo2),
      t.foto(c, { x, y, w: d, h: t.q(d) }, "medio", { forma: "circulo" }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y: 0.93 - z.h, w: 0.84, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.98, ancora: "base" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Metade cor, metade foto, com o canto redondo que encaixa uma na outra.
  metade: (t, { c, lado }) => {
    const z = t.zona(c.texto || " ", 1 - M * 2, { max: 0.17, teto: 0.34 });
    const h = z.h + 0.17;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { fill2: misturar(t.p.fundo2, "#000000", 0.14), angulo: lado ? 20 : 340 }),
      t.foto(c, { x: lado ? M : -0.1, y: h, w: 1.1 - M, h: 1.06 - h }, "medio", { radius: 0.13 }),
      t.texto("corpo", c.texto || " ", { x: M, y: 0.11, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 0.98, ancora: "topo" }),
      { topo: t.p.tinta2 },
    ];
  },
  // Foto em beirada de bolacha, como medalha de embalagem.
  medalha: (t, { c, semente }) => {
    const z = t.zona(c.texto, 0.82, { max: 0.125, teto: 0.24 });
    const d = Math.min(0.84, (0.8 - z.h) / t.K);
    const x = 0.5 - d / 2;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { padrao: { tipo: "bolinhas", cor: misturar(t.p.fundo2, t.p.tinta2, 0.2), passo: 0.035 }, textura: "grao", semente }),
      t.desenho("flor", { x: x - 0.035, y: 0.085 - t.q(0.035) + 0.01, w: d + 0.07, h: t.q(d + 0.07) }, t.p.fundo, { semente }),
      t.foto(c, { x, y: 0.095, w: d, h: t.q(d) }, "medio", { forma: "flor", semente }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: 0.09, y: 0.93 - z.h, w: 0.82, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 1.02, align: "center", ancora: "meio" })] : []),
      { topo: t.p.tinta2 },
    ];
  },
  // Listras de carro antigo passando por trás da foto e seguindo para o próximo slide.
  listras: (t, { c, semente }) => {
    const z = t.zona(c.texto, 1 - M * 2, { max: 0.135, teto: 0.26 });
    const y = 0.93 - z.h;
    const cores = [t.p.fundo2, segundaCor(t.p), t.p.tinta];
    const meio = 0.095 + (y - 0.15) / 2;
    return [
      { fundo: t.p.fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "papel", semente }),
      ...cores.map((cor, k) => t.forma({ x: -0.02, y: meio - 0.105 + k * 0.07, w: 1.04, h: 0.062 }, cor)),
      t.foto(c, { x: 0.13, y: 0.1, w: 0.74, h: y - 0.155 }, "medio", { radius: 0.5, borda: { cor: t.p.fundo, w: 0.018 } }),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 1.02, align: "center", ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // A foto sem corte nenhum, com margem, e a frase embaixo: ninguém perde a cabeça.
  inteira: (t, { c, i, marca, semente, varias }) => {
    const cor = i % 2 === 1 && ["cartaz", "colagem", "retro"].includes(t.estilo);
    const [fundo, tinta] = cor ? [t.p.fundo2, t.p.tinta2] : [t.p.fundo, t.p.tinta];
    const z = t.zona(c.texto || " ", 0.84, { max: i ? 0.13 : 0.16, teto: 0.27 });
    const assina = i === 0 && Boolean(marca);
    const solta = ["vitrine", "colagem", "retro"].includes(t.estilo);
    const topo = assina ? 0.1 : 0.085;
    const y = c.texto ? (i === 0 && varias ? 0.89 : 0.93) - z.h : 0.93;
    return [
      { fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.estilo === "vitrine" ? luz(t.p, 0.6) : fundo, t.estilo === "vitrine" ? { fill2: misturar(t.p.fundo, t.p.fundo2, 0.2) } : { textura: t.estilo === "cartaz" || t.estilo === "bastidor" || t.estilo === "cinema" ? "grao" : "papel", semente }),
      ...(assina ? [t.assina(marca!, { x: 0.15, y: 0.045, w: 0.7, h: 0.03 }, tinta, { align: "center" })] : []),
      // De borda a borda: a deitada ganha a largura toda, a em pé é limitada pela altura.
      t.foto(c, { x: solta ? 0.05 : 0, y: topo, w: solta ? 0.9 : 1, h: y - 0.045 - topo }, "inteiro", { contida: true, ...(t.estilo === "vitrine" ? { radius: 0.07 } : t.estilo === "colagem" ? { borda: { cor: "#fffdf7", w: 0.02 }, sombra: POUSO } : t.estilo === "retro" ? { radius: 0.05, borda: { cor: segundaCor(t.p), w: 0.012 } } : {}) }),
      ...(c.texto ? [t.texto(i ? "corpo" : "titulo", c.texto, { x: 0.08, y, w: 0.84, h: z.h }, t.f.titulo, tinta, { max: z.max, linha: 1, align: "center", ancora: "topo" })] : []),
      { cor: tinta, topo: tinta, puxa: "center" },
    ];
  },
};

const APOIO = "Salva para não esquecer";

/** O último slide: a chamada manda, a casa assina. Cada estilo fecha do jeito dele. */
const FECHOS: Record<Estilo, (t: Ferramentas, x: Ctx, cta: string) => Camada[]> = {
  revista: (t, x, cta) => {
    const z = t.zona(cta, 1 - M * 2, { max: 0.2, teto: 0.36 });
    const y = 0.83 - z.h;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "papel", semente: x.semente }),
      ...(x.c.mediaId ? [t.foto(x.c, { x: x.lado ? 0.36 : 0, y: 0, w: 0.64, h: y - 0.07 }, "close")] : []),
      t.texto("cta", cta, { x: M, y, w: 1 - M * 2, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 0.96, ancora: "base" }),
      ...rodape(t, x, t.p.tinta2, t.p.fundo2),
    ];
  },
  cartaz: (t, x, cta) => [
    { fundo: t.p.fundo2 },
    t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", semente: x.semente }),
    ...(x.c.mediaId ? [t.foto(x.c, { x: 0, y: 0, w: 1, h: 0.34 }, "close")] : []),
    t.texto("cta", cta, { x: M * 0.75, y: x.c.mediaId ? 0.385 : 0.1, w: 1 - M * 1.5, h: x.c.mediaId ? 0.46 : 0.74 }, t.f.titulo, t.p.tinta2, { max: 0.42, alta: true, cartaz: true, ancora: "meio" }),
    ...rodape(t, x, t.p.tinta2, t.p.fundo2),
  ],
  bastidor: (t, x, cta) => {
    const z = t.zona(cta, 0.82, { max: 0.17, teto: cta.length > 40 ? 0.26 : 0.34 });
    const y = 0.825 - z.h;
    // A foto acaba onde a chamada começa: o produto aparece inteiro e a tarja só morde a beirada.
    const veu = t.veu;
    return [
      { fundo: veu },
      ...(x.c.mediaId ? [t.foto(x.c, { x: 0, y: 0, w: 1, h: y + 0.005 }, "medio")] : []),
      t.texto("cta", cta, { x: M + 0.02, y: y + 0.012, w: 0.82, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max * 0.92, linha: 1.16, ancora: "topo", camada: { bgColor: t.p.fundo2 } }),
      ...rodape(t, x, CLARO, veu),
    ];
  },
  cinema: (t, x, cta) => {
    const z = t.zona(cta, 0.82, { max: 0.17, teto: 0.34 });
    return [
      { fundo: t.p.fundo },
      // Foto que derrete na página só fica bonita no escuro; em página clara ela termina num corte reto.
      ...(x.c.mediaId ? (razao("#ffffff", t.p.fundo) > 7 ? [t.foto(x.c, { x: 0, y: 0, w: 1, h: 0.66 }, "close"), t.forma({ x: 0, y: 0.04, w: 1, h: 0.622 }, t.p.fundo, { grad: "baixo" })] : [t.foto(x.c, { x: 0, y: 0, w: 1, h: 0.75 - z.h }, "medio")]) : []),
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo, { textura: "grao", opacity: 0.05, semente: x.semente }),
      t.texto("cta", cta, { x: 0.09, y: 0.82 - z.h, w: 0.82, h: z.h }, t.f.titulo, t.p.tinta, { max: z.max, linha: 0.98, align: "center", ancora: "base" }),
      ...rodape(t, x, t.p.tinta, t.p.fundo, true),
    ];
  },
  colagem: (t, x, cta) => {
    const g = x.lado ? 358.2 : 1.8;
    return [
      { fundo: t.p.fundo2 },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "papel", semente: x.semente }),
      ...(x.c.mediaId ? [t.foto(x.c, { x: x.lado ? 0.4 : 0.06, y: 0.06, w: 0.54, h: 0.4 }, "medio", { rotation: x.lado ? 4 : 356, borda: { cor: "#fffdf7", w: 0.02 }, sombra: POUSO })] : []),
      t.desenho("rasgado", { x: 0.06, y: 0.37, w: 0.88, h: 0.44 }, "#fdf8ee", { rotation: g, semente: x.semente + 1, textura: "papel", sombra: POUSO }),
      t.desenho("fita", { x: x.lado ? 0.1 : 0.62, y: 0.35, w: 0.27, h: 0.05 }, fitaCor(t.p), { rotation: x.lado ? 348 : 12, opacity: 0.92, semente: x.semente + 2 }),
      t.texto("cta", cta, { x: 0.14, y: 0.44, w: 0.72, h: 0.3 }, t.f.titulo, "#1d1511", { max: 0.17, linha: 0.98, ancora: "meio", camada: { rotation: g } }),
      ...rodape(t, x, t.p.tinta2, t.p.fundo2),
    ];
  },
  vitrine: (t, x, cta) => {
    const d = Math.min(0.86, 0.5 / t.K);
    const z = t.zona(cta, 0.7, { max: 0.1, teto: 0.2 });
    const h = z.h + 0.075;
    // O botão morde a beirada do círculo em qualquer formato, e o conjunto fica no meio do que sobra.
    const topo = Math.max(0.085, (0.86 - t.q(d) - h * 0.72) / 2);
    const meio = Math.min(0.715, topo + t.q(d) + h * 0.22);
    return [
      { fundo: t.p.fundo },
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, luz(t.p, 0.55), { fill2: misturar(t.p.fundo, t.p.fundo2, 0.22) }),
      ...(x.c.mediaId ? [t.desenho("circulo", { x: 0.5 - d / 2 - 0.05, y: topo - t.q(0.05), w: d + 0.1, h: t.q(d + 0.1) }, luz(t.p, 0.6)), t.foto(x.c, { x: 0.5 - d / 2, y: topo, w: d, h: t.q(d) }, "medio", { forma: "circulo" })] : []),
      // A chamada é um botão: forma que todo mundo já sabe para que serve.
      t.forma({ x: 0.09, y: meio - h / 2, w: 0.82, h }, t.p.fundo2, { radius: 0.5, sombra: { x: 0, y: 0.016, blur: 0.04, cor: t.p.tinta, op: 0.3 } }),
      t.texto("cta", cta, { x: 0.15, y: meio - z.h / 2, w: 0.7, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 1, align: "center", ancora: "meio" }),
      ...rodape(t, x, t.p.tinta, misturar(t.p.fundo, t.p.fundo2, 0.2), true),
    ];
  },
  retro: (t, x, cta) => {
    // O selo cabe acima da assinatura em qualquer formato, no meio do que sobra.
    const d = Math.min(0.9, 0.77 / t.K);
    const y = (0.86 - t.q(d)) / 2;
    const e = d / 0.9;
    return [
      { fundo: t.p.fundo2 },
      t.desenho("raios", { x: -0.25, y: y + t.q(d) / 2 - 0.8, w: 1.5, h: 1.6 }, misturar(t.p.fundo2, t.p.tinta2, 0.12), { semente: x.semente }),
      t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", opacity: 0.05 }),
      t.desenho("flor", { x: 0.5 - d / 2, y, w: d, h: t.q(d) }, t.p.fundo, { semente: x.semente, sombra: { x: 0.01, y: 0.012, cor: misturar(t.p.fundo2, "#1a0c06", 0.6) } }),
      t.desenho("circulo", { x: 0.5 - 0.375 * e, y: y + t.q(0.075 * e), w: 0.75 * e, h: t.q(0.75 * e) }, t.p.fundo, { borda: { cor: t.p.destaque, w: 0.005 } }),
      ...(x.marca ? [t.texto("assinatura", x.marca, { x: 0.5 - 0.365 * e, y: y + t.q(0.085 * e), w: 0.73 * e, h: t.q(0.73 * e) }, t.f.corpo, t.p.tinta, { max: 0.026, camada: { anel: true } })] : []),
      t.texto("cta", cta, { x: 0.5 - 0.26 * e, y: y + t.q(0.25 * e), w: 0.52 * e, h: t.q(0.4 * e) }, t.f.titulo, t.p.tinta, { max: 0.13, linha: 1.04, align: "center", ancora: "meio" }),
      ...rodape(t, x, t.p.tinta2, t.p.fundo2, true),
    ];
  },
};

/** Fecho com a foto sem corte, para quando há gente nela e o desenho do estilo cortaria ou cobriria o rosto. */
const fechoInteiro = (t: Ferramentas, x: Ctx, cta: string): Camada[] => {
  const z = t.zona(cta, 0.84, { max: 0.15, teto: 0.26 });
  const y = 0.83 - z.h;
  return [
    { fundo: t.p.fundo2 },
    t.forma({ x: 0, y: 0, w: 1, h: 1 }, t.p.fundo2, { textura: "grao", semente: x.semente }),
    t.foto(x.c, { x: 0, y: 0.07, w: 1, h: y - 0.11 }, "inteiro", { contida: true }),
    t.texto("cta", cta, { x: 0.08, y, w: 0.84, h: z.h }, t.f.titulo, t.p.tinta2, { max: z.max, linha: 1, align: "center", ancora: "topo" }),
    ...rodape(t, x, t.p.tinta2, t.p.fundo2, true),
  ];
};

/** Assinatura da casa na base do último slide, sempre na mesma linha. */
function rodape(t: Ferramentas, x: Ctx, cor: string, fundo: string, centro = false): Camada[] {
  const apoio = x.handle && x.marca ? x.handle : APOIO;
  const suave = ateContraste(misturar(cor, fundo, 0.12), fundo, cor);
  if (centro)
    return [
      ...(x.marca ? [t.texto("assinatura", x.marca, { x: 0.15, y: 0.868, w: 0.7, h: 0.042 }, t.f.titulo, cor, { max: 0.05, align: "center", ancora: "meio" })] : []),
      t.texto("apoio", apoio, { x: 0.15, y: x.marca ? 0.92 : 0.895, w: 0.7, h: 0.03 }, t.f.corpo, suave, { max: 0.028, align: "center", ancora: "meio" }),
    ];
  return [
    t.forma({ x: M, y: 0.876, w: 1 - M * 2, h: 0.0016 }, cor, { opacity: 0.6 }),
    ...(x.marca ? [t.texto("assinatura", x.marca, { x: M, y: 0.9, w: 0.5, h: 0.045 }, t.f.titulo, cor, { max: 0.048, ancora: "meio" })] : []),
    t.texto("apoio", apoio, { x: x.marca ? 0.5 : M, y: 0.9, w: x.marca ? 0.5 - M : 1 - M * 2, h: 0.045 }, t.f.corpo, suave, { max: 0.028, align: x.marca ? "right" : "left", ancora: "meio" }),
  ];
}

// ---------- continuidade entre slides ----------

/** A foto da ponte fica centrada na borda entre dois slides: metade em cada um. */
export const PONTE = { aqui: { x: -0.42, y: 0.15, w: 0.84, h: 0.7 }, antes: { x: 0.58, y: 0.15, w: 0.84, h: 0.7 } };
const acabamentoDaPonte = (estilo: Estilo): Partial<ImageLayer> =>
  estilo === "colagem" ? { borda: { cor: "#fffdf7", w: 0.02 }, sombra: POUSO } : estilo === "vitrine" ? { radius: 0.06 } : estilo === "retro" ? { radius: 0.06, borda: { cor: "#fff6e2", w: 0.014 } } : {};

/** Slide anterior à ponte: a faixa de foto dele sai e entra a primeira metade da foto do próximo. */
function ligarPontes(slides: Slide[], usados: string[], e: EntradaArte, t: Ferramentas, p: Paleta): void {
  slides.forEach((s, i) => {
    if (usados[i + 1] !== "ponte") return;
    const ponte = t.foto(e.cenas[i + 1], PONTE.antes, "medio", { ...acabamentoDaPonte(e.estilo), principal: undefined }).layer as ImageLayer;
    delete ponte.principal;
    const frase = principalDe(s);
    s.layers = [
      ...s.layers.filter((l) => l.kind === "forma"),
      { ...ponte, id: `l${i}-p` },
      ...s.layers.filter((l) => l.kind === "texto").map((l) => (l === frase ? ({ ...l, x: M + 0.22, y: 0.5, maxWidth: 0.44, size: 0.17, estilo: { ...l.estilo!, h: 0.6, ancora: "meio" } } as TextLayer) : l)),
    ];
    s.bg = p.fundo2;
  });
}

const sobrepoe = (a: Caixa, b: Caixa, folga = 0.012) => a.x < b.x + b.w + folga && b.x < a.x + a.w + folga && a.y < b.y + b.h + folga && b.y < a.y + a.h + folga;

/**
 * Um elemento por borda, metade em cada slide: fita que emenda duas páginas, disco, listra, seta. Só entra onde
 * não encosta em texto dos dois lados, e nunca onde a foto já atravessa.
 */
function costurar(slides: Slide[], usados: string[], e: EntradaArte, t: Ferramentas, p: Paleta): void {
  const peca: Record<Estilo, { w: number; h: number; faz: (b: Caixa, n: number) => Camada } | null> = {
    revista: null,
    cinema: null,
    cartaz: { w: 0.2, h: t.q(0.2), faz: (b) => t.desenho("circulo", b, p.fundo2 === slides[0].bg ? p.fundo : p.fundo2) },
    bastidor: { w: 0.3, h: 0.1, faz: (b, n) => t.desenho("seta", b, razao(p.destaque, "#0d0c0b") > 3 ? p.destaque : CLARO, { semente: n }) },
    colagem: { w: 0.24, h: 0.05, faz: (b, n) => t.desenho("fita", b, fitaCor(p), { semente: n, opacity: 0.92, rotation: n % 2 ? 357 : 4 }) },
    vitrine: null,
    retro: { w: 0.2, h: t.q(0.2), faz: (b, n) => t.desenho("flor", b, segundaCor(p), { semente: n }) },
  };
  const molde = peca[e.estilo];
  if (!molde) return;
  // Caixa que o texto ocupa de verdade não dá para medir aqui: vale a caixa inteira da camada.
  const rostos = new Map(e.cenas.flatMap((c) => (c.mediaId && c.rosto ? [[c.mediaId, c.rosto] as const] : [])));
  const textos = (s: Slide) =>
    s.layers.flatMap((l): Caixa[] => {
      const rosto = l.kind === "imagem" ? rostos.get(l.mediaId) : undefined;
      if (l.kind === "imagem") return rosto ? rostosNaTela(l, rosto, t.K) : [];
      if (l.kind !== "texto") return [];
      const [w, h] = l.rotation === 270 ? [l.estilo!.h / t.K, (l.maxWidth ?? 1) * t.K] : [l.maxWidth ?? 1, l.estilo?.h ?? 0.1];
      return [{ x: l.x - w / 2, y: l.y - h / 2, w, h }];
    });
  for (let i = 0; i + 1 < slides.length; i++) {
    if (usados[i + 1] === "ponte") continue;
    // Não em toda borda: o que aparece sempre deixa de ser surpresa.
    if ((i + e.semente) % 2) continue;
    const alturas = [0.56, 0.48, 0.64, 0.4, 0.3, 0.2, 0.72];
    const y = alturas.find((c) => {
      const b = { x: 1 - molde.w / 2, y: c - molde.h / 2, w: molde.w, h: molde.h };
      return !textos(slides[i]).some((x) => sobrepoe(x, b)) && !textos(slides[i + 1]).some((x) => sobrepoe(x, { ...b, x: -molde.w / 2 }));
    });
    if (y === undefined) continue;
    const n = e.semente + i;
    const b = (x: number) => ({ x: x - molde.w / 2, y: y - molde.h / 2, w: molde.w, h: molde.h });
    slides[i].layers.push({ ...molde.faz(b(1), n).layer!, id: `l${i}-c` } as Layer);
    slides[i + 1].layers.push({ ...molde.faz(b(0), n).layer!, id: `l${i + 1}-d` } as Layer);
  }
}
