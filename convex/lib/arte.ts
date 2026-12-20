// Direção de arte do carrossel e da foto ("Autoral"): cada slide recebe uma composição própria, escolhida
// pelo que a foto mostra e pelo tamanho do texto, em vez de um molde repetido. Usa a mesma base do Reel
// (lib/direcao): estilo, par de fontes, paleta com contraste calculado e recorte em torno do assunto.
// O resultado são camadas comuns do slide (foto, forma, texto): o dono edita tudo no Estúdio. Lógica pura.
import { ateContraste, direcaoPadrao, ESTILO, FOCO_PADRAO, misturar, paletaDe, sorteio, type Enquadramento, type Estilo, type Foco, type Paleta, type ParId } from "./direcao";
import type { ImageLayer, Layer, ShapeLayer, Slide, TextLayer, TextoEstilo } from "./slides";
import type { TextRole } from "./lookTypes";
import { hexToRgb } from "./reelStyle";

// ---------- fontes ----------

export type Fonte = { familia: string; peso: number; italico?: boolean; /** Espaço entre letras, em em. */ tracking?: number };
export type Par = { titulo: Fonte; enfase: Fonte; corpo: Fonte };
const par = (titulo: Fonte, enfase: Partial<Fonte>, corpo: Fonte): Par => ({ titulo, enfase: { ...titulo, ...enfase }, corpo });

/** Pares tipográficos (só famílias OFL). Quem carrega os arquivos é reel/direcao/fontes.ts. */
export const PAR_FONTES: Record<ParId, Par> = {
  instrument: par({ familia: "Instrument Serif", peso: 400, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
  bodoni: par({ familia: "Bodoni Moda", peso: 600, tracking: -0.025 }, { italico: true }, { familia: "Jost", peso: 500 }),
  playfair: par({ familia: "Playfair Display", peso: 600, tracking: -0.02 }, { italico: true }, { familia: "DM Sans", peso: 600 }),
  anton: par({ familia: "Anton", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
  league: par({ familia: "League Gothic", peso: 400 }, {}, { familia: "DM Sans", peso: 700 }),
  oswald: par({ familia: "Oswald", peso: 700 }, {}, { familia: "DM Sans", peso: 700 }),
  hanken: par({ familia: "Hanken Grotesk", peso: 800, tracking: -0.025 }, {}, { familia: "IBM Plex Mono", peso: 600 }),
  archivo: par({ familia: "Archivo", peso: 800, tracking: -0.02 }, {}, { familia: "Space Mono", peso: 700 }),
  cormorant: par({ familia: "Cormorant Garamond", peso: 600, tracking: -0.01 }, { italico: true }, { familia: "Jost", peso: 500 }),
  newsreader: par({ familia: "Newsreader", peso: 500, tracking: -0.02 }, { italico: true }, { familia: "Figtree", peso: 600 }),
  gloock: par({ familia: "Gloock", peso: 400, tracking: -0.015 }, { familia: "Caveat", peso: 700, tracking: 0 }, { familia: "Work Sans", peso: 600 }),
  familjen: par({ familia: "Familjen Grotesk", peso: 700, tracking: -0.025 }, { familia: "Caveat", peso: 700, tracking: 0 }, { familia: "Work Sans", peso: 600 }),
  bricolage: par({ familia: "Bricolage Grotesque", peso: 800, tracking: -0.03 }, {}, { familia: "Figtree", peso: 600 }),
  manrope: par({ familia: "Manrope", peso: 800, tracking: -0.035 }, {}, { familia: "Manrope", peso: 600 }),
  bowlby: par({ familia: "Bowlby One", peso: 400 }, {}, { familia: "Work Sans", peso: 600 }),
  abril: par({ familia: "Abril Fatface", peso: 400, tracking: -0.01 }, {}, { familia: "Work Sans", peso: 600 }),
};

// ---------- composições ----------

export const CAPAS = ["manchete", "cartao", "cor", "poster"] as const;
export type Capa = (typeof CAPAS)[number];
export const MIOLOS = ["cheia", "detalhe", "margem", "palavra", "ponte"] as const;
export type Miolo = (typeof MIOLOS)[number];

type Receita = { capas: readonly Capa[]; miolos: readonly Miolo[] };
/** O que cada estilo sabe fazer. A ordem é a preferência quando nada na foto decide. */
export const RECEITA: Record<Estilo, Receita> = {
  revista: { capas: ["cartao", "cor"], miolos: ["margem", "ponte", "detalhe", "palavra", "cheia"] },
  cartaz: { capas: ["poster", "cor"], miolos: ["palavra", "cheia", "ponte", "margem", "detalhe"] },
  bastidor: { capas: ["manchete", "poster"], miolos: ["cheia", "margem", "detalhe", "ponte"] },
  cinema: { capas: ["manchete", "cartao"], miolos: ["cheia", "detalhe", "ponte", "palavra"] },
  colagem: { capas: ["cartao", "cor"], miolos: ["margem", "palavra", "detalhe", "ponte", "cheia"] },
  vitrine: { capas: ["cor", "cartao"], miolos: ["margem", "detalhe", "cheia", "palavra", "ponte"] },
  retro: { capas: ["poster", "cor"], miolos: ["palavra", "margem", "cheia", "ponte", "detalhe"] },
};

export type CenaArte = { mediaId?: string; frameAt?: number; video?: boolean; foco?: Foco; /** Ponto da foto que rende um close (textura, recheio, acabamento). */ perto?: { x: number; y: number }; texto: string };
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
};

type Caixa = { x: number; y: number; w: number; h: number };
const M = 0.07;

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
  const p = paletaDe(e.estilo, e.cor, e.estilo === "cartaz" ? Math.round(r()) : 0);
  const receita = RECEITA[e.estilo];
  const varias = e.cenas.length > 1;
  const comFecho = varias && Boolean(e.cta?.trim());
  const total = e.cenas.length + (comFecho ? 1 : 0);
  const lado = r() > 0.5;
  const t = ferramentas(fontes, p);
  const slides: Slide[] = [];
  const vistas = new Map<string, number>();
  let anterior: string | undefined;

  for (let i = 0; i < e.cenas.length; i++) {
    const c = e.cenas[i];
    const repetida = vistas.get(c.mediaId ?? "") ?? 0;
    vistas.set(c.mediaId ?? "", repetida + 1);
    const desenho = i === 0 ? escolherCapa(e, receita, r) : escolherMiolo(e, receita, i, anterior, repetida > 0, r);
    const ctx: Ctx = { c, i, lado: i % 2 ? !lado : lado, total, varias, proxima: e.cenas[i + 1], marca: e.marca?.trim(), repetida };
    const camadas = DESENHOS[desenho](t, ctx);
    if (varias) camadas.push(...(i === 0 ? t.arrasta(camadas.at(-1)?.cor ?? p.tinta) : t.folio(i + 1, total, camadas.at(-1)?.topo ?? p.tinta)));
    slides.push(slide(c, p.fundo, camadas, i));
    anterior = desenho;
  }
  ligarPontes(slides, e.cenas, t, p);
  if (comFecho) {
    const escolhida = [...e.cenas].reverse().find((c, k) => c.mediaId && !c.video && (k > 0 || e.cenas.length < 3)) ?? e.cenas[0];
    slides.push(slide(escolhida, p.fundo2, t.fecho(e.cta!.trim(), escolhida, e.marca?.trim(), e.handle?.trim(), r() > 0.5), slides.length));
  }
  return slides.map((s) => ({ ...s, arte: { estilo: e.estilo, par: parId, semente: e.semente, ...(e.cor ? { cor: e.cor } : {}) } }));

  function slide(c: CenaArte, bg: string, camadas: Camada[], i: number): Slide {
    return {
      ...(c.mediaId ? { mediaId: c.mediaId, ...(c.frameAt !== undefined ? { frameAt: c.frameAt } : {}) } : {}),
      bg: camadas.find((x) => x.fundo)?.fundo ?? bg,
      layers: camadas.flatMap((x) => (x.layer ? [x.layer] : [])).map((l, n) => ({ ...l, id: `l${i}-${n}` }) as Layer),
    };
  }
}

function escolherCapa(e: EntradaArte, receita: Receita, r: () => number): Capa {
  const c = e.cenas[0];
  if (!c.mediaId) return "cor";
  // Frase comprida não vira letra de cartaz; assunto que ocupa a foto toda não deixa faixa para manchete.
  const longa = c.texto.length > 46;
  const cheia = (c.foco?.h ?? 0.6) > 0.72;
  const serve = (x: Capa) => !(x === "poster" && longa) && !(x === "manchete" && cheia && !c.video);
  const pedida = receita.capas.find((x) => x === e.capa && serve(x));
  if (pedida) return pedida;
  const opcoes = receita.capas.filter(serve);
  return opcoes.length ? opcoes[Math.floor(r() * opcoes.length)] : "cartao";
}

function escolherMiolo(e: EntradaArte, receita: Receita, i: number, anterior: string | undefined, repetida: boolean, r: () => number): Miolo {
  const c = e.cenas[i];
  // A ponte toma o lugar da foto do slide anterior: só quando aquela foto já apareceu inteira antes.
  const anteriorRepetida = e.cenas.slice(0, i - 1).some((x) => x.mediaId === e.cenas[i - 1].mediaId);
  if (!c.mediaId) return "palavra";
  const serve = (x: Miolo) => {
    if (x === anterior) return false;
    // Recorte muito fechado só em foto, com o assunto medido.
    if (x === "detalhe") return !c.video && Boolean(c.foco);
    // A ponte divide a foto entre este slide e o anterior, que precisa ter lugar na borda.
    if (x === "ponte") return !c.video && !repetida && anterior === "palavra" && anteriorRepetida;
    if (x === "palavra") return c.texto.length > 0 && c.texto.length <= 40;
    return true;
  };
  // A mesma foto de novo: só como detalhe ou atrás da palavra, nunca igual à primeira vez.
  if (repetida) {
    const seguinte = e.cenas[i + 1];
    const abrePonte = receita.miolos.includes("ponte") && seguinte?.mediaId && !seguinte.video && !e.cenas.slice(0, i + 1).some((x) => x.mediaId === seguinte.mediaId);
    const outra = (abrePonte ? (["palavra", "detalhe"] as const) : (["detalhe", "palavra"] as const)).find(serve);
    if (outra) return outra;
  }
  const sugerido = e.miolos?.[i - 1] as Miolo | undefined;
  if (sugerido && receita.miolos.includes(sugerido) && serve(sugerido)) return sugerido;
  // Depois da palavra, a ponte: a foto atravessa a borda e puxa o dedo.
  if (receita.miolos.includes("ponte") && serve("ponte")) return "ponte";
  const opcoes = receita.miolos.filter((x) => x !== "ponte" && serve(x));
  return opcoes[(i - 1 + Math.floor(r() * 2)) % Math.max(1, opcoes.length)] ?? "cheia";
}

// ---------- peças ----------

type Camada = { layer?: ImageLayer | ShapeLayer | TextLayer; /** Cor do "Arrasta" na base. */ cor?: string; /** Cor do número no topo. */ topo?: string; fundo?: string };
type Ctx = { c: CenaArte; i: number; lado: boolean; total: number; varias: boolean; proxima?: CenaArte; marca?: string; repetida: number };
type Ferramentas = ReturnType<typeof ferramentas>;

/** Tinta do véu sobre a foto: o escuro da própria paleta, para o degradê não ficar cinza. */
const VEU = (p: Paleta) => misturar(p.fundo2, "#0b0908", 0.82);
const CLARO = "#fffaf2";

function ferramentas(f: Par, p: Paleta) {
  const centro = (b: Caixa) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  const foto = (c: CenaArte, b: Caixa, modo: Enquadramento, principal = true): Camada => ({
    layer: { id: "", kind: "imagem", mediaId: c.mediaId!, ...centro(b), modo, ...(c.foco ? { foco: c.foco } : {}), ...(principal ? { principal: true } : {}) },
  });
  const forma = (b: Caixa, fill: string, extra: Partial<ShapeLayer> = {}): Camada => ({ layer: { id: "", kind: "forma", shape: "retangulo", ...centro(b), fill, role: "arte", ...extra } });
  const texto = (role: TextRole, text: string, b: Caixa, fonte: Fonte, cor: string, o: { max: number; align?: TextLayer["align"] } & Omit<TextoEstilo, "familia" | "peso" | "h">): Camada => {
    const { max, align = "left", ...estilo } = o;
    // Letra condensada tem acento alto: sem esta folga, "À MÃO" encosta na linha de cima.
    const folga = !estilo.cartaz && /^(Anton|League Gothic|Oswald)$/.test(fonte.familia) ? { linha: 1.18 } : {};
    return {
      layer: { id: "", kind: "texto", text: text.replace(/\s*\n\s*/g, " ").trim(), x: b.x + b.w / 2, y: b.y + b.h / 2, maxWidth: b.w, size: max, weight: 700, color: cor, align, role, estilo: { familia: fonte.familia, peso: fonte.peso, ...(fonte.italico ? { italico: true } : {}), ...(fonte.tracking ? { tracking: fonte.tracking } : {}), ...estilo, ...folga, h: b.h } },
    };
  };
  const veu = VEU(p);
  return {
    f,
    p,
    foto,
    forma,
    texto,
    /** Degradê escuro em cima ou embaixo, para o texto claro ter contraste sobre qualquer foto. */
    degrade: (onde: "cima" | "baixo", h = 0.55): Camada[] => [forma({ x: 0, y: onde === "baixo" ? 1 - h : 0, w: 1, h }, veu, { grad: onde, opacity: 0.94 })],
    arrasta: (cor: string): Camada[] => [texto("arrasta", "Arrasta →", { x: 1 - M - 0.34, y: 0.936, w: 0.34, h: 0.03 }, f.corpo, cor, { max: 0.03, align: "right", ancora: "base" })],
    folio: (n: number, total: number, cor: string): Camada[] => [texto("numero", `${n}/${total}`, { x: 1 - M - 0.2, y: 0.04, w: 0.2, h: 0.026 }, f.corpo, cor, { max: 0.026, align: "right", ancora: "topo" })],
    fecho: (cta: string, c: CenaArte, marca: string | undefined, handle: string | undefined, alto: boolean): Camada[] => {
      const temFoto = Boolean(c.mediaId);
      const hFoto = temFoto ? 0.42 : 0;
      const y = alto ? hFoto : 0;
      const cor2 = ateContraste(misturar(p.tinta2, p.fundo2, 0.18), p.fundo2, p.tinta2);
      return [
        { fundo: p.fundo2 },
        ...(temFoto ? [foto(c, { x: 0, y: alto ? 0 : 1 - hFoto, w: 1, h: hFoto }, "close")] : []),
        texto("cta", cta, { x: M, y: y + 0.07, w: 1 - M * 2, h: 0.28 }, f.titulo, p.tinta2, { max: 0.17, linha: 0.98, ancora: "topo" }),
        forma({ x: M, y: y + 0.4, w: 1 - M * 2, h: 0.0022 }, p.tinta2, { opacity: 0.55 }),
        ...(marca ? [texto("assinatura", marca, { x: M, y: y + 0.425, w: 0.5, h: 0.06 }, f.titulo, p.tinta2, { max: 0.05, ancora: "topo" })] : []),
        texto("apoio", handle && marca ? handle : "Salva para não esquecer", { x: 0.5, y: y + 0.432, w: 0.5 - M, h: 0.04 }, f.corpo, cor2, { max: 0.03, align: "right", ancora: "topo" }),
      ];
    },
  };
}

/** Faixa da foto com menos assunto: é lá que o texto entra. */
const faixaDoTexto = (c: CenaArte): "cima" | "baixo" => {
  const f = c.foco ?? FOCO_PADRAO;
  return f.y > 1 - (f.y + f.h) + 0.08 ? "cima" : "baixo";
};

const DESENHOS: Record<Capa | Miolo, (t: Ferramentas, x: Ctx) => Camada[]> = {
  // Foto na tela toda e o título grande na faixa livre.
  manchete: (t, { c }) => {
    const onde = c.video ? "baixo" : faixaDoTexto(c);
    const y = onde === "baixo" ? 0.52 : 0.065;
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...t.degrade(onde, 0.66),
      t.texto("titulo", c.texto, { x: M, y, w: 1 - M * 2, h: 0.385 }, t.f.titulo, CLARO, { max: 0.17, linha: 0.98, ancora: onde === "baixo" ? "base" : "topo" }),
      ...(onde === "cima" ? t.degrade("baixo", 0.16) : []),
      { cor: CLARO },
    ];
  },
  // Foto grande e um bloco de papel que sobe por cima dela, com o título.
  cartao: (t, { c, lado, marca }) => {
    const x = lado ? 0 : 0.16;
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 0.7 }, "medio"),
      t.forma({ x, y: 0.585, w: 0.84, h: 0.335 }, t.p.fundo),
      ...(marca ? [t.texto("assinatura", marca, { x: x + M, y: 0.622, w: 0.6, h: 0.03 }, t.f.corpo, t.p.destaque, { max: 0.028, ancora: "topo" })] : []),
      t.texto("titulo", c.texto, { x: x + M, y: marca ? 0.668 : 0.63, w: 0.84 - M * 1.7, h: marca ? 0.235 : 0.27 }, t.f.titulo, t.p.tinta, { max: 0.12, linha: 1, ancora: "topo" }),
      { cor: t.p.tinta },
    ];
  },
  // Cor da casa na página toda; a foto sai pela borda.
  cor: (t, { c, lado }) => [
    { fundo: t.p.fundo2 },
    t.texto("titulo", c.texto, { x: M, y: 0.07, w: 1 - M * 2, h: c.mediaId ? 0.33 : 0.8 }, t.f.titulo, t.p.tinta2, { max: 0.17, linha: 0.98, ancora: "topo" }),
    ...(c.mediaId ? [t.foto(c, { x: lado ? 0.2 : 0, y: 0.44, w: 0.8, h: 0.48 }, "medio")] : []),
    { cor: t.p.tinta2 },
  ],
  // Letra de cartaz: cada linha cresce até a margem.
  poster: (t, { c }) => [
    { fundo: t.p.fundo },
    t.foto(c, { x: 0, y: 0.5, w: 1, h: 0.5 }, "medio"),
    t.texto("titulo", c.texto, { x: M * 0.8, y: 0.055, w: 1 - M * 1.6, h: 0.41 }, t.f.titulo, t.p.tinta, { max: 0.42, linha: 1, alta: true, cartaz: true, ancora: "topo" }),
    ...t.degrade("baixo", 0.16),
    { cor: CLARO },
  ],
  // A foto manda; o texto é uma linha na faixa livre.
  cheia: (t, { c }) => {
    const onde = c.video ? "baixo" : faixaDoTexto(c);
    return [
      t.foto(c, { x: 0, y: 0, w: 1, h: 1 }, "inteiro"),
      ...(onde === "baixo" ? t.degrade("cima", 0.14) : []),
      ...(c.texto ? [...t.degrade(onde, 0.45), t.texto("corpo", c.texto, { x: M, y: onde === "baixo" ? 0.7 : 0.09, w: 0.8, h: 0.23 }, t.f.titulo, CLARO, { max: 0.1, linha: 1.02, ancora: onde === "baixo" ? "base" : "topo" })] : []),
      { topo: CLARO },
    ];
  },
  // A textura de perto na página toda e a foto inteira pequena, como prova.
  detalhe: (t, { c, lado }) => [
    t.foto(c.perto ? { ...c, foco: { x: Math.max(0, c.perto.x - 0.12), y: Math.max(0, c.perto.y - 0.12), w: 0.24, h: 0.24 } } : c, { x: 0, y: 0, w: 1, h: 1 }, "detalhe"),
    ...t.degrade("cima", 0.14),
    ...t.degrade("baixo", 0.5),
    t.forma({ x: lado ? M : 1 - M - 0.3, y: 0.095, w: 0.3, h: 0.3 }, CLARO),
    t.foto(c, { x: (lado ? M : 1 - M - 0.3) + 0.012, y: 0.1046, w: 0.276, h: 0.2808 }, "inteiro"),
    ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y: 0.68, w: 0.8, h: 0.25 }, t.f.enfase, CLARO, { max: 0.115, linha: 1, ancora: "base" })] : []),
    { topo: CLARO },
  ],
  // Página com margem larga: foto deslocada, fio e legenda.
  margem: (t, { c, lado }) => {
    const x = lado ? 0 : 0.2;
    return [
      t.foto(c, { x, y: 0.085, w: 0.8, h: 0.6 }, "medio"),
      t.forma({ x: M, y: 0.735, w: 0.11, h: 0.004 }, t.p.destaque),
      ...(c.texto ? [t.texto("corpo", c.texto, { x: M, y: 0.762, w: 1 - M * 2, h: 0.18 }, t.f.titulo, t.p.tinta, { max: 0.1, linha: 1.02, ancora: "topo" })] : []),
      { topo: t.p.tinta },
    ];
  },
  // Respiro: a frase ocupa a página e a foto vira uma faixa.
  palavra: (t, { c }) => [
    { fundo: t.p.fundo2 },
    t.texto("corpo", c.texto || " ", { x: M, y: 0.085, w: 1 - M * 2, h: 0.44 }, t.f.enfase, t.p.tinta2, { max: 0.2, linha: 0.98, ancora: "topo", ...(t.f.titulo.italico === undefined && !t.f.enfase.italico ? { alta: true } : {}) }),
    ...(c.mediaId ? [t.foto(c, { x: 0, y: 0.6, w: 1, h: 0.4 }, "close")] : []),
    { topo: t.p.tinta2 },
  ],
  // Segunda metade da foto que começou no slide anterior (ligarPontes põe a primeira).
  ponte: (t, { c }) => [
    t.foto(c, PONTE.aqui, "medio"),
    ...(c.texto ? [t.forma({ x: 0.56, y: 0.3, w: 0.11, h: 0.004 }, t.p.destaque), t.texto("corpo", c.texto, { x: 0.56, y: 0.33, w: 0.44 - M, h: 0.4 }, t.f.titulo, t.p.tinta, { max: 0.085, linha: 1.04, ancora: "topo" })] : []),
    { topo: t.p.tinta },
  ],
};

/** A foto da ponte fica centrada na borda entre dois slides: metade em cada um. */
export const PONTE = { aqui: { x: -0.5, y: 0.16, w: 1, h: 0.68 }, antes: { x: 0.5, y: 0.16, w: 1, h: 0.68 } };

/** Slide anterior à ponte: a faixa de foto dele sai e entra a primeira metade da foto do próximo. */
function ligarPontes(slides: Slide[], cenas: CenaArte[], t: Ferramentas, p: Paleta): void {
  slides.forEach((s, i) => {
    const prox = slides[i + 1]?.layers.find((l): l is ImageLayer => l.kind === "imagem" && l.x === 0);
    // Quadro centrado na borda esquerda: só a ponte tem um.
    if (!prox || !cenas[i + 1]?.mediaId) return;
    const ponte = t.foto(cenas[i + 1], PONTE.antes, "medio", false).layer as ImageLayer;
    const frase = s.layers.find((l): l is TextLayer => l.kind === "texto" && l.role === "corpo");
    s.layers = [
      { ...ponte, id: `l${i}-p` },
      ...s.layers.filter((l) => l.kind !== "imagem").map((l) => (l === frase ? ({ ...l, x: M + 0.19, y: 0.5, maxWidth: 0.38, size: 0.11, estilo: { ...l.estilo!, h: 0.6, ancora: "meio" } } as TextLayer) : l)),
    ];
    s.bg = p.fundo2;
  });
}
