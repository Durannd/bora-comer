// Arte 9:16 do story avulso: a foto manda e o texto é curto. Oito composições, escolhidas pelo formato da foto, pelo
// tamanho da frase e pelo que já saiu há pouco, com o estilo, as fontes e as cores da casa (lib/direcao, lib/arte).
// Nada importante fica nas faixas que o Instagram cobre (STORY_SAFE). Puro.
import { alturaDaFrase, fitaCor, letraDoRealce, PAR_FONTES, POUSO, segundaCor, sombraPintada, type Fonte } from "./arte";
import { destacarFrases } from "./destaque";
import { assuntoNaJanela, direcaoPadrao, enquadrar, FOCO_PADRAO, misturar, ordenarEstilos, paletaDe, sorteio, type Enquadramento, type Estilo, type Foco, type ParId } from "./direcao";
import { ASPECTS, type ImageLayer, type Layer, type ShapeLayer, type Slide, type Sombra, type TextoEstilo } from "./slides";
import { STORY_SAFE } from "./stories";

export const COMPOSICOES = ["cheia", "moldura", "cor", "papel", "cartaz", "polaroide", "arco", "rotulo"] as const;
export type Composicao = (typeof COMPOSICOES)[number];
/** Desenho que só existe num estilo; os outros servem a todos. */
const DO_ESTILO: Partial<Record<Composicao, Estilo>> = { polaroide: "colagem", arco: "vitrine", rotulo: "retro" };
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
  /** Letra do título, para reservar a altura certa. Quem compõe preenche. */
  fonte?: Fonte;
  /** Mantém a composição quando só o texto ou a foto mudou (se ainda servir). */
  manter?: string;
};

type Caixa = { x: number; y: number; w: number; h: number };
const { top } = STORY_SAFE;
/** A barra de resposta cobre uns 340 px de 1920: o texto vai até ali, sem sobrar página vazia embaixo. */
const bottom = 0.822;
const M = 0.08;
const TELA = ASPECTS["9:16"].w / ASPECTS["9:16"].h;
const CLARO = "#fffaf2";
/** Frase que ainda vira letra de cartaz. */
const CARTAZ_MAX = 26;

/** Foto deitada na tela cheia perderia mais da metade: ela pede moldura ou meia tela. */
const deitada = (f: { w: number; h: number }) => f.w / f.h > 0.95;

/** O apoio quase sempre é uma linha só. */
const alturaDoApoio = (e: EntradaStory) => (!e.apoio ? 0 : e.apoio.length <= 32 ? 0.056 : 0.082);
/** Altura que a frase e o apoio pedem nesta largura. */
const alturaDoTexto = (e: EntradaStory, w: number, max: number, teto: number) => alturaDaFrase(e.frase, w, { fonte: e.fonte ?? PAR_FONTES.bricolage.titulo, K: TELA, max, teto }).h + alturaDoApoio(e);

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
  // Em cima, o texto para onde o assunto começa: letra um pouco menor vale mais do que preço sobre o produto.
  const comeco = rostoNaTela({ ...e.foto, rosto: assunto }, TELA_TODA, "inteiro")!.y;
  const caixa = emCima ? { x: M, y: top + 0.005, w: 1 - 2 * M, h: Math.max(0.185, Math.min(0.27, comeco - top)) } : { x: M, y: bottom - 0.29, w: 1 - 2 * M, h: 0.28 };
  return !rosto || rosto.y >= caixa.y + caixa.h || rosto.y + rosto.h <= caixa.y ? { emCima, caixa } : null;
}

/**
 * Janela da foto na página. A faixa de cima, que o nome da conta cobre, é da foto: a deitada sangra até o topo
 * e a em pé começa pouco abaixo dele. Perde pouco nas beiradas; se cortaria um rosto, entra inteira.
 */
function janelaDaMoldura(e: EntradaStory): { caixa: Caixa; texto: number } {
  const larga = deitada(e.foto);
  const borda = larga ? 0 : M;
  const w = 1 - 2 * borda;
  const natural = (w * TELA) / (e.foto.w / e.foto.h);
  const inicio = !e.frase ? top : larga ? 0 : 0.075;
  const minimo = !e.frase ? 0 : 0.05 + alturaDoTexto(e, 1 - 2 * M, 0.17, 0.2);
  const fim = bottom;
  const h = Math.min(fim - minimo - inicio, natural * (larga && e.frase ? 1.42 : 1.1));
  const cortada = { x: borda, y: !e.frase ? top + (bottom - top - h) / 2 : inicio, w, h };
  if (dentro(rostoNaTela(e.foto, cortada, "inteiro"), cortada)) return { caixa: cortada, texto: fim - cortada.y - h };
  const livre = fim - minimo - top;
  const cabe = Math.min(1, livre / natural);
  const alto = natural * cabe;
  const y = e.frase ? top : top + (bottom - top - alto) / 2;
  return { caixa: { x: borda, y, w: w * cabe, h: alto }, texto: fim - y - alto };
}

/** Onde o papel começa: logo acima do que a frase pede, para a foto ficar com o resto. */
const alturaDoPapel = (e: EntradaStory) => bottom - 0.033 - alturaDoTexto(e, 0.72, 0.18, 0.28);

/** Janela da foto nas outras composições. */
const JANELAS = {
  cor: (e: EntradaStory, lado: boolean) => ({ x: lado ? 0.12 : 0, y: 0.455, w: 0.88, h: Math.max(0.4, Math.min(0.545, ((0.88 * TELA) / (e.foto.w / e.foto.h)) * 1.5)) }),
  papel: (e: EntradaStory) => ({ x: 0, y: 0, w: 1, h: alturaDoPapel(e) + 0.065 }),
  cartaz: () => ({ x: 0, y: 0.46, w: 1, h: 0.54 }),
  polaroide: (e: EntradaStory) => ({ x: 0.11, y: 0.1, w: 0.78, h: Math.max(0.3, Math.min(bottom - 0.18 - alturaDoTexto(e, 1 - 2 * M, 0.16, 0.22), ((0.78 * TELA) / (e.foto.w / e.foto.h)) * 1.35)) }),
  arco: () => ({ x: 0.1, y: 0.435, w: 0.8, h: 0.585 }),
  rotulo: () => ({ x: 0.1, y: 0.425, w: 0.8, h: 0.8 * TELA }),
};
/** O arco e a flor cortam os cantos: o rosto inteiro precisa caber na parte redonda. */
function naCurva(c: "arco" | "rotulo", r: Caixa | null, b: Caixa): boolean {
  if (!r) return true;
  const raio = b.w / 2;
  const cx = b.x + raio;
  const cy = b.y + raio * TELA;
  return [r.x, r.x + r.w].every((x) => [r.y, r.y + r.h].every((y) => (c === "arco" && y >= cy ? x >= b.x && x <= b.x + b.w : Math.hypot(x - cx, (y - cy) / TELA) <= raio * (c === "arco" ? 1 : 0.9))));
}
const ladoDe = (e: EntradaStory) => sorteio(e.semente + 1)() > 0.5;

function respeitaRosto(c: Composicao, e: EntradaStory): boolean {
  if (!e.foto.rosto) return true;
  if (c === "cheia") return dentro(rostoNaTela(e.foto, TELA_TODA, "inteiro"), TELA_TODA) && (!e.frase || faixaDaCheia(e) !== null);
  if (c === "moldura") {
    const { caixa } = janelaDaMoldura(e);
    return dentro(rostoNaTela(e.foto, caixa, "inteiro"), caixa);
  }
  const b = JANELAS[c](e, ladoDe(e));
  if (c === "arco" || c === "rotulo") return naCurva(c, rostoNaTela(e.foto, b, "medio"), b);
  return dentro(rostoNaTela(e.foto, b, c === "polaroide" ? "inteiro" : "medio"), c === "papel" ? { ...b, h: alturaDoPapel(e) } : b);
}

function serve(c: Composicao, e: EntradaStory): boolean {
  if (!e.frase) return c === "cheia" || c === "moldura";
  if (c === "cheia") return !deitada(e.foto);
  if (c === "cartaz") return e.frase.length <= CARTAZ_MAX;
  if (c === "arco") return !deitada(e.foto);
  if (c === "rotulo") return e.foto.w / e.foto.h < 1.6;
  return true;
}

const estiloDe = (e: EntradaStory): Estilo => ordenarEstilos({ nicho: e.nicho, texto: [e.frase, e.apoio ?? ""].join(" "), semente: e.semente })[0].estilo;

export function escolherComposicao(e: EntradaStory, estilo: Estilo = estiloDe(e)): Composicao {
  const servem = COMPOSICOES.filter((c) => serve(c, e) && (!DO_ESTILO[c] || DO_ESTILO[c] === estilo || c === e.manter));
  const semCobrir = servem.filter((c) => respeitaRosto(c, e));
  // Gente demais para qualquer recorte: a moldura é a que mostra mais e nunca escreve por cima.
  const opcoes: Composicao[] = semCobrir.length ? semCobrir : ["moldura"];
  const manter = opcoes.find((c) => c === e.manter);
  if (manter) return manter;
  // Sem texto, a foto em pé enche a tela e a deitada aparece inteira: não há o que variar.
  if (!e.frase) return deitada(e.foto) || !opcoes.includes("cheia") ? "moldura" : "cheia";
  const recentes = (e.recentes ?? []).slice(0, 2);
  const novas = opcoes.filter((c) => !recentes.includes(c));
  const base = novas.length ? novas : opcoes;
  // O desenho próprio do estilo tem mais chance que os de todo mundo.
  const proprio = base.filter((c) => DO_ESTILO[c] === estilo);
  const lista = [...base, ...proprio, ...proprio];
  return lista[Math.floor(sorteio(e.semente)() * lista.length)];
}

export function comporStory(entrada: EntradaStory): { slide: Slide; composicao: Composicao } {
  const estilo = estiloDe(entrada);
  const parId: ParId = direcaoPadrao({ estilo, motivo: "-", cenas: [], marca: entrada.cor, fonteCasa: entrada.fonteCasa, semente: entrada.semente }).fontes;
  const f = PAR_FONTES[parId];
  const e = { ...entrada, fonte: f.titulo };
  const composicao = escolherComposicao(e, estilo);
  const p = paletaDe(estilo, e.cor ?? null, 0);
  const veu = misturar(p.fundo2, "#0b0908", 0.82);
  const lado = ladoDe(e);
  const foco = e.foto.foco || e.foto.rosto ? aVista(e.foto) : undefined;

  const centro = (b: Caixa) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h });
  const foto = (b: Caixa, modo: Enquadramento, extra: Partial<ImageLayer> = {}): Layer => ({ id: "", kind: "imagem", mediaId: FOTO_ID, ...centro(b), modo, ...(foco ? { foco } : {}), ...extra });
  const forma = (b: Caixa, fill: string, extra: Partial<ShapeLayer> = {}): Layer => ({ id: "", kind: "forma", shape: "retangulo", ...centro(b), fill, role: "arte", ...extra });
  const escrever = (text: string, b: Caixa, fonte: Fonte, color: string, o: { max: number; align?: "left" | "center"; sombra?: Sombra } & Omit<TextoEstilo, "familia" | "peso" | "h">): Layer => {
    const { max, align = "left", sombra, ...estiloTexto } = o;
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
      estilo: { familia: fonte.familia, peso: fonte.peso, ...(fonte.italico ? { italico: true } : {}), ...(fonte.tracking ? { tracking: fonte.tracking } : {}), ...estiloTexto, ...folga, fina: true, h: b.h },
      ...(sombra ? { sombra } : {}),
      ...(text === e.frase && destaque ? { realces: destaque } : {}),
    };
  };
  /** Papel, grão ou nada atrás de tudo, conforme o estilo. */
  const chao = (cor: string): Layer[] => (estilo === "colagem" || estilo === "revista" ? [forma(TELA_TODA, cor, { textura: "papel", semente: e.semente })] : estilo === "vitrine" ? [forma(TELA_TODA, misturar(cor, "#ffffff", cor === p.fundo ? 0.5 : 0.06), { fill2: cor })] : [forma(TELA_TODA, cor, { textura: "grao", semente: e.semente })]);
  /** Título e apoio empilhados numa caixa, colados em cima ou embaixo. */
  const bloco = (b: Caixa, cor: string, corApoio: string, o: { max: number; base?: boolean; align?: "center"; sombra?: Sombra }): Layer[] => {
    const hApoio = e.apoio ? alturaDoApoio(e) - 0.02 : 0;
    const vao = e.apoio ? 0.02 : 0;
    // Frase curta não enche a caixa: o apoio encosta nela em vez de ficar solto lá embaixo.
    const usada = alturaDaFrase(e.frase, b.w, { fonte: f.titulo, K: TELA, max: o.max, teto: b.h - hApoio - vao }).h;
    const titulo = o.base || !e.apoio ? { ...b, h: b.h - hApoio - vao } : { ...b, h: usada };
    return [
      escrever(e.frase, titulo, f.titulo, cor, { max: o.max, linha: 1, ancora: o.base ? "base" : "topo", align: o.align, sombra: o.sombra }),
      ...(e.apoio ? [escrever(e.apoio, { ...b, y: titulo.y + titulo.h + vao, h: hApoio }, f.corpo, corApoio, { max: 0.046, linha: 1.22, ancora: "topo", align: o.align })] : []),
    ];
  };
  const [destaque] = e.frase ? destacarFrases([{ texto: e.frase, papel: "capa", foto: composicao === "cheia", cartaz: composicao === "cartaz" }], { estilo, semente: e.semente, temEnfase: Boolean(letraDoRealce(f)) }) : [];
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
          ...chao(p.fundo),
          foto(caixa, "inteiro"),
          ...(e.frase ? [forma({ x: M, y, w: 0.12, h: 0.004 }, p.destaque), ...bloco({ x: M, y: y + 0.018, w: 1 - 2 * M, h: texto - 0.046 }, p.tinta, p.tinta, { max: 0.17 })] : []),
        ],
      };
    },
    // A cor da casa na tela toda e a foto saindo pela borda.
    cor: () => ({
      bg: p.fundo2,
      layers: [
        ...chao(p.fundo2),
        ...bloco({ x: M, y: top + 0.01, w: 1 - 2 * M, h: 0.27 }, p.tinta2, p.tinta2, { max: 0.15, base: true }),
        foto(JANELAS.cor(e, lado), "medio"),
      ],
    }),
    // Foto grande e uma folha de papel que sobe por cima dela, com a frase.
    papel: () => {
      const y = alturaDoPapel(e);
      const x = lado ? M : 0.1 + M * 0.75;
      return {
        bg: p.fundo,
        layers: [
          foto(JANELAS.papel(e), "medio"),
          ...(estilo === "colagem"
            ? [forma({ x: -0.04, y, w: 1.08, h: 1.04 - y }, p.fundo, { shape: "rasgado", textura: "papel", semente: e.semente, sombra: { ...POUSO, y: -0.006 } })]
            : [forma({ x: lado ? 0 : 0.1, y, w: 0.9, h: 0.08 }, p.fundo)]),
          ...bloco({ x, y: y + 0.033, w: (lado ? 0.87 : 1 - M) - x, h: bottom - y - 0.033 }, p.tinta, p.tinta, { max: 0.18 }),
        ],
      };
    },
    // Letra de cartaz: cada linha cresce até a margem.
    cartaz: () => ({
      bg: p.fundo2,
      layers: [
        ...chao(p.fundo2),
        foto(JANELAS.cartaz(), "medio"),
        escrever(e.frase, { x: M * 0.85, y: top + 0.005, w: 1 - M * 1.7, h: e.apoio ? 0.235 : 0.295 }, f.titulo, p.tinta2, { max: 0.34, linha: 1, alta: true, cartaz: true, ancora: "base" }),
        ...(e.apoio ? [escrever(e.apoio, { x: M, y: 0.392, w: 1 - 2 * M, h: 0.05 }, f.corpo, p.tinta2, { max: 0.042, linha: 1.2, ancora: "meio" })] : []),
      ],
    }),
    // Foto revelada presa com fita, a frase embaixo.
    polaroide: () => {
      const b = JANELAS.polaroide(e);
      const g = lado ? 2 : 358;
      const y = b.y + b.h + 0.08;
      return {
        bg: p.fundo,
        layers: [
          ...chao(p.fundo),
          forma({ x: b.x - 0.04, y: b.y - 0.022, w: b.w + 0.08, h: b.h + 0.08 }, "#fffdf7", { rotation: g, sombra: POUSO }),
          foto(b, "inteiro", { rotation: g }),
          forma({ x: 0.34, y: b.y - 0.045, w: 0.32, h: 0.04 }, fitaCor(p), { shape: "fita", rotation: lado ? 357 : 4, opacity: 0.92, semente: e.semente }),
          ...bloco({ x: M, y, w: 1 - 2 * M, h: bottom - y }, p.tinta, p.tinta, { max: 0.16, align: "center" }),
        ],
      };
    },
    // Palco em arco subindo da base da tela.
    arco: () => {
      const b = JANELAS.arco();
      return {
        bg: p.fundo,
        layers: [
          forma(TELA_TODA, misturar(p.fundo, "#ffffff", 0.55), { fill2: misturar(p.fundo, p.fundo2, 0.22) }),
          ...bloco({ x: M, y: top + 0.01, w: 1 - 2 * M, h: 0.265 }, p.tinta, p.tinta, { max: 0.145, align: "center" }),
          forma({ x: b.x - 0.045, y: b.y - 0.045 * TELA, w: b.w + 0.09, h: b.h + 0.1 }, p.fundo2, { shape: "arco" }),
          foto(b, "medio", { forma: "arco" }),
        ],
      };
    },
    // Letreiro pintado: raios, foto em beirada de bolacha e letra com sombra dura.
    rotulo: () => {
      const b = JANELAS.rotulo();
      const aro = (n: number, cor: string) => forma({ x: b.x - n, y: b.y - n * TELA, w: b.w + n * 2, h: b.h + n * 2 * TELA }, cor, { shape: "flor", semente: e.semente });
      return {
        bg: p.fundo2,
        layers: [
          forma({ x: -0.6, y: b.y + b.h / 2 - 1.1 * TELA, w: 2.2, h: 2.2 * TELA }, misturar(p.fundo2, p.tinta2, 0.12), { shape: "raios", semente: e.semente }),
          forma(TELA_TODA, p.fundo2, { textura: "grao", opacity: 0.05, semente: e.semente }),
          aro(0.055, segundaCor(p)),
          aro(0.035, p.fundo),
          foto(b, "medio", { forma: "flor", semente: e.semente }),
          ...bloco({ x: M, y: top + 0.005, w: 1 - 2 * M, h: 0.255 }, p.tinta2, p.tinta2, { max: 0.15, align: "center", sombra: { x: 0.008, y: 0.005, cor: sombraPintada(p) } }),
        ],
      };
    },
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
