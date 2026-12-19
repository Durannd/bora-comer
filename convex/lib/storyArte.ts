// Arte 9:16 do story avulso: a foto manda e o texto é curto. Cinco composições, escolhidas pelo formato da foto, pelo
// tamanho da frase e pelo que já saiu há pouco, com o estilo, as fontes e as cores da casa (lib/direcao, lib/arte).
// Nada importante fica nas faixas que o Instagram cobre (STORY_SAFE). Puro.
import { PAR_FONTES, type Fonte } from "./arte";
import { assuntoNaJanela, direcaoPadrao, enquadrar, FOCO_PADRAO, misturar, ordenarEstilos, paletaDe, sorteio, type Enquadramento, type Estilo, type Foco, type ParId } from "./direcao";
import { ASPECTS, type Layer, type Slide, type TextoEstilo } from "./slides";
import { STORY_SAFE } from "./stories";

export const COMPOSICOES = ["cheia", "moldura", "cor", "papel", "cartaz"] as const;
export type Composicao = (typeof COMPOSICOES)[number];
/** Id da foto dentro da arte (o endereço vai à parte, no pedido de render). */
export const FOTO_ID = "foto";

export type EntradaStory = {
  frase: string;
  apoio?: string;
  foto: { w: number; h: number; foco?: Foco; /** Caixa em volta dos rostos: nunca cortada nem coberta. */ rosto?: Foco };
  nicho: string;
  cor?: string;
  fonteCasa?: string;
  semente: number;
  /** Composições dos últimos stories, da mais nova para a mais antiga. */
  recentes?: string[];
  /** Mantém a composição quando só o texto ou a foto mudou (se ainda servir). */
  manter?: string;
};

type Caixa = { x: number; y: number; w: number; h: number };
const { top, bottom } = STORY_SAFE;
const M = 0.08;
const TELA = ASPECTS["9:16"].w / ASPECTS["9:16"].h;
const CLARO = "#fffaf2";
/** Frase que ainda vira letra de cartaz. */
const CARTAZ_MAX = 26;

/** Largura média de uma letra, em relação ao tamanho da fonte (com folga). */
const LETRA = 0.56;

/** Foto deitada na tela cheia perderia mais da metade: ela pede moldura ou meia tela. */
const deitada = (f: { w: number; h: number }) => f.w / f.h > 0.95;

/** Assunto e rostos juntos: é isto que o recorte precisa manter à vista. */
function aVista({ foco = FOCO_PADRAO, rosto }: EntradaStory["foto"]): Foco {
  if (!rosto) return foco;
  const [x, y] = [Math.min(foco.x, rosto.x), Math.min(foco.y, rosto.y)];
  return { x, y, w: Math.max(foco.x + foco.w, rosto.x + rosto.w) - x, h: Math.max(foco.y + foco.h, rosto.y + rosto.h) - y };
}

/** Onde os rostos caem na tela (0 a 1), com a foto nesta janela. null = não há rosto. */
function rostoNaTela(foto: EntradaStory["foto"], b: Caixa, modo: Enquadramento): Caixa | null {
  if (!foto.rosto) return null;
  const { w, h } = ASPECTS["9:16"];
  const r = assuntoNaJanela(enquadrar(foto, { w: b.w * w, h: b.h * h }, aVista(foto), modo), foto.rosto);
  return { x: b.x + r.x / w, y: b.y + r.y / h, w: r.w / w, h: r.h / h };
}

/** Uma beirada de cabelo pode passar; rosto, não. */
const BEIRA = 0.015;
const dentro = (r: Caixa | null, b: Caixa) => !r || (r.x >= b.x - BEIRA && r.x + r.w <= b.x + b.w + BEIRA && r.y >= b.y - BEIRA && r.y + r.h <= b.y + b.h + BEIRA);

const TELA_TODA: Caixa = { x: 0, y: 0, w: 1, h: 1 };
/** Faixa do texto na foto de tela cheia: a com menos assunto. null = ali tem rosto, e a outra faixa taparia o produto. */
function faixaDaCheia(e: EntradaStory): { emCima: boolean; caixa: Caixa } | null {
  const assunto = e.foto.foco ?? FOCO_PADRAO;
  const rosto = rostoNaTela(e.foto, TELA_TODA, "inteiro");
  const emCima = assunto.y > 1 - (assunto.y + assunto.h) + 0.08;
  const caixa = emCima ? { x: M, y: top + 0.005, w: 1 - 2 * M, h: 0.27 } : { x: M, y: bottom - 0.29, w: 1 - 2 * M, h: 0.28 };
  return !rosto || rosto.y >= caixa.y + caixa.h || rosto.y + rosto.h <= caixa.y ? { emCima, caixa } : null;
}

/** Janela da foto na página: a em pé ocupa a largura da margem, a deitada vai de borda a borda. Perde pouco nas beiradas. */
function janelaDaMoldura(e: EntradaStory): { caixa: Caixa; texto: number } {
  const util = bottom - top;
  const texto = !e.frase ? 0 : e.apoio ? 0.235 : 0.185;
  const borda = deitada(e.foto) ? 0 : M;
  const w = 1 - 2 * borda;
  const natural = (w * TELA) / (e.foto.w / e.foto.h);
  const h = Math.min(util - texto, deitada(e.foto) ? natural * 1.25 : natural);
  // O recorte cortaria um rosto: a foto entra inteira, mais estreita, alinhada com o texto.
  const cortada = { x: borda, y: 0, w, h };
  if (!dentro(rostoNaTela(e.foto, cortada, "inteiro"), cortada)) {
    const cabe = Math.min(1, (util - texto) / natural);
    const alto = natural * cabe;
    return { caixa: { x: borda, y: top + (util - texto - alto) / 2, w: w * cabe, h: alto }, texto };
  }
  // Sobrou altura: o conjunto fica no meio da área livre.
  return { caixa: { x: borda, y: top + (util - texto - h) / 2, w, h }, texto };
}

/** Janela da foto nas outras composições. */
const JANELAS = {
  cor: (e: EntradaStory, lado: boolean) => ({ x: lado ? 0.12 : 0, y: 0.46, w: 0.88, h: deitada(e.foto) ? 0.38 : 0.46 }),
  papel: () => ({ x: 0, y: 0, w: 1, h: 0.6 }),
  cartaz: () => ({ x: 0, y: 0.46, w: 1, h: 0.54 }),
};
const ladoDe = (e: EntradaStory) => sorteio(e.semente + 1)() > 0.5;

function respeitaRosto(c: Composicao, e: EntradaStory): boolean {
  if (!e.foto.rosto) return true;
  if (c === "cheia") return dentro(rostoNaTela(e.foto, TELA_TODA, "inteiro"), TELA_TODA) && (!e.frase || faixaDaCheia(e) !== null);
  if (c === "moldura") {
    const { caixa } = janelaDaMoldura(e);
    return dentro(rostoNaTela(e.foto, caixa, "inteiro"), caixa);
  }
  const b = JANELAS[c](e, ladoDe(e));
  return dentro(rostoNaTela(e.foto, b, "medio"), c === "papel" ? { ...b, h: 0.535 } : b);
}

function serve(c: Composicao, e: EntradaStory): boolean {
  if (!e.frase) return c === "cheia" || c === "moldura";
  if (c === "cheia") return !deitada(e.foto);
  if (c === "cartaz") return e.frase.length <= CARTAZ_MAX;
  return true;
}

export function escolherComposicao(e: EntradaStory): Composicao {
  const servem = COMPOSICOES.filter((c) => serve(c, e));
  const semCobrir = servem.filter((c) => respeitaRosto(c, e));
  // Gente demais para qualquer recorte: a moldura é a que mostra mais e nunca escreve por cima.
  const opcoes: Composicao[] = semCobrir.length ? semCobrir : ["moldura"];
  const manter = opcoes.find((c) => c === e.manter);
  if (manter) return manter;
  // Sem texto, a foto em pé enche a tela e a deitada aparece inteira: não há o que variar.
  if (!e.frase) return deitada(e.foto) || !opcoes.includes("cheia") ? "moldura" : "cheia";
  const recentes = (e.recentes ?? []).slice(0, 2);
  const novas = opcoes.filter((c) => !recentes.includes(c));
  const lista = novas.length ? novas : opcoes;
  return lista[Math.floor(sorteio(e.semente)() * lista.length)];
}

export function comporStory(e: EntradaStory): { slide: Slide; composicao: Composicao } {
  const composicao = escolherComposicao(e);
  const texto = [e.frase, e.apoio ?? ""].join(" ");
  const estilo: Estilo = ordenarEstilos({ nicho: e.nicho, texto, semente: e.semente })[0].estilo;
  const parId: ParId = direcaoPadrao({ estilo, motivo: "-", cenas: [], marca: e.cor, fonteCasa: e.fonteCasa, semente: e.semente }).fontes;
  const f = PAR_FONTES[parId];
  const p = paletaDe(estilo, e.cor ?? null, 0);
  const veu = misturar(p.fundo2, "#0b0908", 0.82);
  const lado = ladoDe(e);
  const foco = e.foto.foco || e.foto.rosto ? aVista(e.foto) : undefined;

  const centro = (b: Caixa) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  const foto = (b: Caixa, modo: Enquadramento): Layer => ({ id: "", kind: "imagem", mediaId: FOTO_ID, ...centro(b), modo, ...(foco ? { foco } : {}) });
  const forma = (b: Caixa, fill: string, extra: object = {}): Layer => ({ id: "", kind: "forma", shape: "retangulo", ...centro(b), fill, ...extra });
  const escrever = (text: string, b: Caixa, fonte: Fonte, color: string, o: { max: number; align?: "left" | "center" } & Omit<TextoEstilo, "familia" | "peso" | "h">): Layer => {
    const { max, align = "left", ...estiloTexto } = o;
    // Letra condensada tem acento alto: sem esta folga, o til encosta na linha de cima.
    const folga = !estiloTexto.cartaz && /^(Anton|League Gothic|Oswald)$/.test(fonte.familia) ? { linha: 1.18 } : {};
    return {
      id: "",
      kind: "texto",
      text,
      x: b.x + b.w / 2,
      y: b.y + b.h / 2,
      maxWidth: b.w,
      size: max,
      weight: 700,
      color,
      align,
      estilo: { familia: fonte.familia, peso: fonte.peso, ...(fonte.italico ? { italico: true } : {}), ...(fonte.tracking ? { tracking: fonte.tracking } : {}), ...estiloTexto, ...folga, h: b.h },
    };
  };
  /** Título e apoio empilhados numa caixa, colados em cima ou embaixo. */
  const bloco = (b: Caixa, cor: string, corApoio: string, o: { max: number; base?: boolean }): Layer[] => {
    const hApoio = e.apoio ? 0.062 : 0;
    const vao = e.apoio ? 0.014 : 0;
    // Frase curta não enche a caixa: o apoio encosta nela em vez de ficar solto lá embaixo.
    const linhas = Math.ceil((e.frase.length * LETRA * o.max) / b.w);
    const alturaUsada = Math.min(b.h - hApoio - vao, (linhas * 1.18 + 0.12) * o.max * TELA);
    const titulo = o.base || !e.apoio ? { ...b, h: b.h - hApoio - vao } : { ...b, h: alturaUsada };
    return [
      escrever(e.frase, titulo, f.titulo, cor, { max: o.max, linha: 1, ancora: o.base ? "base" : "topo" }),
      ...(e.apoio ? [escrever(e.apoio, { ...b, y: titulo.y + titulo.h + vao, h: hApoio }, f.corpo, corApoio, { max: 0.04, linha: 1.22, ancora: "topo" })] : []),
    ];
  };
  const desenhar: Record<Composicao, () => { bg: string; layers: Layer[] }> = {
    // Foto na tela toda; a frase entra na faixa com menos assunto.
    cheia: () => {
      const { emCima, caixa } = faixaDaCheia(e) ?? { emCima: false, caixa: { x: M, y: bottom - 0.29, w: 1 - 2 * M, h: 0.28 } };
      return {
        bg: veu,
        layers: [
          foto(TELA_TODA, "inteiro"),
          ...(e.frase
            ? [
                forma(emCima ? { x: 0, y: 0, w: 1, h: 0.7 } : { x: 0, y: 0.3, w: 1, h: 0.7 }, veu, { grad: emCima ? "cima" : "baixo", opacity: 0.95 }),
                ...bloco(caixa, CLARO, CLARO, { max: 0.13, base: !emCima }),
              ]
            : []),
        ],
      };
    },
    // Página clara, foto inteira e a frase embaixo, como legenda de revista.
    moldura: () => {
      const { caixa, texto } = janelaDaMoldura(e);
      const y = caixa.y + caixa.h + 0.028;
      return {
        bg: p.fundo,
        layers: [
          foto(caixa, "inteiro"),
          ...(e.frase ? [forma({ x: M, y, w: 0.12, h: 0.004 }, p.destaque), ...bloco({ x: M, y: y + 0.018, w: 1 - 2 * M, h: texto - 0.046 }, p.tinta, p.tinta, { max: 0.115 })] : []),
        ],
      };
    },
    // A cor da casa na tela toda e a foto saindo pela borda.
    cor: () => ({
      bg: p.fundo2,
      layers: [
        ...bloco({ x: M, y: top + 0.01, w: 1 - 2 * M, h: 0.27 }, p.tinta2, p.tinta2, { max: 0.15, base: true }),
        foto(JANELAS.cor(e, lado), "medio"),
      ],
    }),
    // Foto grande e uma folha de papel que sobe por cima dela, com a frase.
    papel: () => ({
      bg: p.fundo,
      layers: [
        foto(JANELAS.papel(), "medio"),
        forma({ x: lado ? 0 : 0.1, y: 0.535, w: 0.9, h: 0.08 }, p.fundo),
        ...bloco({ x: lado ? M : 0.1 + M * 0.75, y: 0.568, w: 1 - M - (lado ? M : 0.1 + M * 0.75), h: bottom - 0.568 }, p.tinta, p.tinta, { max: 0.12 }),
      ],
    }),
    // Letra de cartaz: cada linha cresce até a margem.
    cartaz: () => ({
      bg: p.fundo2,
      layers: [
        foto(JANELAS.cartaz(), "medio"),
        escrever(e.frase, { x: M * 0.85, y: top + 0.005, w: 1 - M * 1.7, h: e.apoio ? 0.235 : 0.295 }, f.titulo, p.tinta2, { max: 0.34, linha: 1, alta: true, cartaz: true, ancora: "base" }),
        ...(e.apoio ? [escrever(e.apoio, { x: M, y: 0.392, w: 1 - 2 * M, h: 0.05 }, f.corpo, p.tinta2, { max: 0.042, linha: 1.2, ancora: "meio" })] : []),
      ],
    }),
  };
  const { bg, layers } = desenhar[composicao]();
  return {
    composicao,
    slide: { bg, arte: { estilo, par: parId, semente: e.semente, ...(e.cor ? { cor: e.cor } : {}) }, layers: layers.map((l, i) => ({ ...l, id: `s${i}` })) },
  };
}

/** Largura e altura como a foto aparece (com o giro do celular), lidas do começo do arquivo JPEG, PNG ou WebP. */
export function tamanhoDaImagem(b: Uint8Array): { w: number; h: number } | undefined {
  if (b.length < 30) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) };
  const letras = (i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  if (letras(0) === "RIFF" && letras(8) === "WEBP") {
    const tipo = letras(12);
    if (tipo === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (tipo === "VP8 ") return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (tipo === "VP8L") {
      const n = v.getUint32(21, true);
      return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff) };
    }
    return undefined;
  }
  if (v.getUint16(0) !== 0xffd8) return undefined;
  let girada = false;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return undefined;
    const marca = b[i + 1];
    if (marca === 0xff) {
      i++;
      continue;
    }
    const tamanho = v.getUint16(i + 2);
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
      const [h, w] = [v.getUint16(i + 5), v.getUint16(i + 7)];
      return girada ? { w: h, h: w } : { w, h };
    }
    if (marca === 0xe1 && i + 18 < b.length && letras(i + 4) === "Exif") girada = giroDoExif(v, i + 10, Math.min(b.length, i + 2 + tamanho));
    i += 2 + tamanho;
  }
  return undefined;
}

function giroDoExif(v: DataView, inicio: number, fim: number): boolean {
  const le = v.getUint16(inicio) === 0x4949;
  if (inicio + 8 > fim) return false;
  const ifd = inicio + v.getUint32(inicio + 4, le);
  if (ifd + 2 > fim) return false;
  const n = v.getUint16(ifd, le);
  for (let k = 0; k < n && ifd + 14 + k * 12 <= fim; k++) {
    const e = ifd + 2 + k * 12;
    if (v.getUint16(e, le) === 0x0112) return v.getUint16(e + 8, le) >= 5;
  }
  return false;
}
