// Letra do Reel: sempre cabe na caixa, entra do jeito que o estilo pede e destaca palavras dentro da frase.
// O destaque acontece NO TEMPO: quando a palavra é dita (com voz) ou logo depois que a frase entrou, e na batida
// quando os cortes já foram casados com a música.
import { useMemo, type CSSProperties, type ReactNode } from "react";
import { useCurrentFrame } from "remotion";
import { misturar, sementeDe } from "../../../../convex/lib/direcao";
import { itensDe, letrasAVista, numeroEm, type Entrada, type Item } from "../../../../convex/lib/movimento";
import { palavrasDe, realcePorPalavra, type Realce } from "../../../../convex/lib/realce";
import { activeWord, wordTimings } from "../../../../convex/lib/reel";
import { MOLA, naBatida, SAI, trecho, usePalco, useLetraViva, useQuadro, useTempo, useVivo, VAIVEM, type Caixa, type Tempo, type Voz } from "./base";
import { vestir, type Vestido } from "./cores";
import { alturas, caber, css, justificar, largura, type Fonte } from "./fontes";
import { Desenha, estrela, rasgo, riscoDe, voltaDe } from "./formas";

const CRESCE = 1.32;
/** Na abertura da direção nova a frase já está inteira no quadro 0 (ele vira capa); quem se mexe é o conjunto. */
const JA = -90;
/** Quanto veio antes de cada posição: [3, 2, 4] vira [0, 3, 5]. */
const somaAntes = (xs: number[]) => xs.map((_, i) => xs.slice(0, i).reduce((s, x) => s + x, 0));

/** Palavra que está sendo dita agora (−1 sem voz). */
function useFala(texto: string, voz?: Voz) {
  const frame = useCurrentFrame();
  const t = useMemo(() => (voz ? wordTimings(texto, voz.frames) : []), [texto, voz]);
  const agora = voz && frame - voz.delay <= voz.frames ? activeWord(t, frame - voz.delay) : -1;
  /** Quadro em que a palavra i é dita. */
  return { agora, quando: (i: number) => (voz && t[i] ? voz.delay + t[i].from : undefined) };
}

/** Destaques que valem para este texto: só a frase da cena (ou um pedaço dela), nunca nome da casa ou rótulo. */
function useRealces(texto: string): { realces: Realce[]; daCena: boolean } {
  const cena = useTempo();
  const vivo = useVivo();
  const daCena = Boolean(vivo && cena?.texto && texto && cena.texto.toLowerCase().includes(texto.toLowerCase()));
  return { realces: daCena ? (cena?.destaques ?? SEM) : SEM, daCena };
}
const SEM: Realce[] = [];
/** Letra de haste fina não aguenta contorno: some. Nela, a palavra troca de cor. */
const FINA = /Abril|Gloock|Instrument|Bodoni|Playfair|Cormorant|Newsreader/i;
const serveNaLetra = (r: Realce, f: Fonte): Realce => (r.modo === "contorno" && FINA.test(f.familia) ? { ...r, modo: "cor" } : r);

/** Segunda letra do par; no cinema a frase já vem na segunda, então o destaque usa a primeira. */
function useOutraFonte(fonte: Fonte): Fonte | undefined {
  const { par } = usePalco();
  const o = fonte === par.enfase ? par.titulo : par.enfase;
  return o.familia !== fonte.familia || o.italico !== fonte.italico ? o : undefined;
}

/** Letra e tamanho de cada palavra: ênfase muda a fonte, "maior" muda o corpo. Vale para medir e para desenhar. */
function useTipos(texto: string, fonte: Fonte, realces: Realce[], vestidos: Vestido[]) {
  const outra = useOutraFonte(fonte);
  return useMemo(() => {
    const mapa = realcePorPalavra(palavrasDe(texto), realces);
    const tipo = (i: number) => {
      const r = realces[mapa[i]];
      if (r?.modo === "enfase" && outra) return { fonte: outra, escala: outra.familia === "Caveat" ? 1.25 : 1 };
      if (r?.modo === "maior") return { fonte, escala: CRESCE };
      return { fonte, escala: 1 };
    };
    const medir = realces.length
      ? (de: number, ps: string[], px: number) => {
          const f = folgaDe(vestidos, mapa, de, ps.length);
          return {
            w: ps.reduce((s, p, k) => s + largura(p, tipo(de + k).fonte, px * tipo(de + k).escala), 0) + largura(" ", fonte, px) * (ps.length - 1) + f.lado * px,
            alto: (ps.some((_, k) => tipo(de + k).escala > 1) ? 1 + (CRESCE - 1) * 0.9 : 1) + f.ar * 2,
          };
        }
      : undefined;
    const colada = (i: number) => mapa[i] >= 0 && mapa[i] === mapa[i + 1];
    return { mapa, tipo, medir, colada };
  }, [texto, fonte, realces, outra, vestidos]);
}

/**
 * Espaço que cada jeito de destacar reserva em volta da palavra, em partes do corpo: `dentro` é da letra ao traço,
 * `fora` é do traço à palavra vizinha, `cima` é a folga vertical. Nada encosta em nada.
 */
const FOLGA: Partial<Record<Vestido["modo"], { dentro: number; fora: number; cima: number }>> = {
  placa: { dentro: 0.16, fora: 0.05, cima: 0.13 },
  marca: { dentro: 0.13, fora: 0.04, cima: 0.1 },
  circula: { dentro: 0.26, fora: 0.08, cima: 0.2 },
  sublinha: { dentro: 0, fora: 0, cima: 0.1 },
};

/** Quanto o destaque das palavras [de, de+n) pede a mais na linha: largura e respiro em cima e embaixo. */
function folgaDe(vestidos: Vestido[], mapa: number[], de: number, n: number) {
  const aqui = mapa.slice(de, de + n);
  let [lado, ar] = [0, 0];
  new Set(aqui).forEach((k) => {
    const f = k >= 0 ? FOLGA[vestidos[k].modo] : undefined;
    if (!f) return;
    // Na ponta da linha não há vizinha: só entra o espaço do próprio traço.
    lado += (f.dentro + f.fora) * 2 - (aqui[0] === k ? f.fora : 0) - (aqui[n - 1] === k ? f.fora : 0);
    ar = Math.max(ar, f.cima + 0.04);
  });
  return { lado, ar };
}

// ---------- linha com trechos destacados ----------

type LinhaProps = {
  palavras: string[];
  /** Índice da primeira palavra da linha na frase. */
  de: number;
  px: number;
  /** Altura da linha em px. */
  alto: number;
  fonte: Fonte;
  cor: string;
  fundo: string;
  realces: Realce[];
  vestidos: Vestido[];
  mapa: number[];
  tipo: (i: number) => { fonte: Fonte; escala: number };
  /** Quadro em que o destaque n acontece. */
  quando: (n: number) => number;
  frame: number;
  falada: number;
  realceFala?: string;
  estiloDe?: (i: number) => CSSProperties;
  conteudo?: (p: string, i: number, f: Fonte, px: number) => ReactNode;
  semente: number;
};

function Linha({ palavras, de, px, alto, fonte, cor, fundo, vestidos, mapa, tipo, quando, frame, falada, realceFala, estiloDe, conteudo, semente }: LinhaProps) {
  const esp = largura(" ", fonte, px);
  const { d } = usePalco();
  const palavra = (p: string, i: number, pintada = 0) => {
    const n = mapa[i] ?? -1;
    const v = vestidos[n];
    const { fonte: f, escala } = tipo(i);
    const corpo = px * escala;
    const e = v ? trecho(frame, quando(n), quando(n) + 7, VAIVEM) : 0;
    const base: CSSProperties = { position: v ? "relative" : undefined, display: "inline-block", ...css(f), fontSize: corpo, lineHeight: `${alto * escala}px`, whiteSpace: "nowrap", color: i === falada && realceFala && !(v && e > 0) ? realceFala : cor };
    if (v) {
      const troca = v.modo === "marca" || v.modo === "placa" ? pintada : e;
      if (v.modo === "contorno") Object.assign(base, e > 0 ? { color: misturar(cor, fundo, e), WebkitTextStroke: `${Math.max(5, corpo * 0.075) * e}px ${v.letra}`, paintOrder: "stroke fill", textShadow: "none" } : {});
      else if (troca > 0) base.color = misturar(cor, v.letra, troca);
    }
    const extra = estiloDe?.(i);
    return (
      <span key={i} style={{ ...base, ...extra }}>
        {conteudo ? conteudo(p, i, f, corpo) : p}
      </span>
    );
  };
  // Palavras vizinhas do mesmo destaque formam um trecho só: o traço passa por baixo do espaço entre elas.
  const partes: ReactNode[] = [];
  // Antes de o destaque acontecer a frase está junta, como texto comum; quando ele abre, empurra as vizinhas.
  let recolhe = 0;
  const poe = (no: ReactNode, chave: string, antes: number) => partes.push(antes > 0.05 ? <span key={chave} style={{ display: "inline-block", transform: `translateX(${(-antes).toFixed(2)}px)` }}>{no}</span> : no);
  for (let k = 0; k < palavras.length; ) {
    const n = mapa[de + k] ?? -1;
    let fim = k + 1;
    while (n >= 0 && fim < palavras.length && mapa[de + fim] === n) fim++;
    const grupo = palavras.slice(k, fim);
    const v = vestidos[n];
    const cresce = n >= 0 && tipo(de + k).escala === CRESCE;
    if (!cresce && (!v || v.modo === "cor" || v.modo === "enfase" || v.modo === "contorno" || v.modo === "maior")) grupo.forEach((p, x) => poe(palavra(p, de + k + x), `p${de + k + x}`, recolhe));
    else if (cresce && v.modo !== "placa" && v.modo !== "marca")
      // O trecho cresce inteiro, de uma vez: palavra por palavra abriria buraco entre "R$" e o número.
      partes.push(
        <span key={`g${de + k}`} style={{ position: "relative", display: "inline-flex", gap: esp, alignItems: "baseline", transform: `scale(${1 / CRESCE + (1 - 1 / CRESCE) * trecho(frame, quando(n), quando(n) + 12, MOLA)})`, transformOrigin: "0 80%" }}>
          {grupo.map((p, x) => palavra(p, de + k + x))}
        </span>,
      );
    else {
      const w = grupo.reduce((s, p, x) => s + largura(p, tipo(de + k + x).fonte, px * tipo(de + k + x).escala), 0) + esp * (grupo.length - 1);
      const { fonte: letra, escala } = tipo(de + k);
      const corpo = px * escala;
      const folga = FOLGA[v.modo]!;
      const caixaAlta = alturas("H", letra, corpo);
      // Altura de verdade das letras do trecho: acento, "R$", "j" e "p" ficam dentro do desenho.
      const real = alturas(grupo.join(" "), letra, corpo);
      const pe = caixaAlta.base + (alto * escala - corpo) / 2;
      const margem = (ponta: boolean) => (folga.dentro + (ponta ? 0 : folga.fora)) * corpo;
      const giro = v.modo === "placa" ? ({ colagem: -2.2, retro: -2.5, bastidor: 0, cartaz: 0, revista: 0, cinema: 0, vitrine: 0 } as const)[d.estilo] : 0;
      const inicio = quando(n) + (mapa[de + k - 1] === n ? 5 : 0);
      const abre = trecho(frame, inicio - 2, inicio + 8, VAIVEM);
      const esconde = v.modo === "sublinha" ? 0 : 1 - abre;
      const atras = recolhe + margem(k === 0) * esconde;
      // A letra troca de cor na borda do bloco que avança: meio a meio no mesmo quadro, nunca cinza nem sem contraste.
      const bloco = v.modo === "placa" || v.modo === "marca";
      const passou = bloco ? trecho(frame, inicio, inicio + (v.modo === "placa" ? 8 : 11), VAIVEM) : 1;
      const borda = passou * (w + folga.dentro * corpo * 2) - folga.dentro * corpo;
      const sobra = corpo * 0.6;
      const letras = (pintada: number) => grupo.map((p, x) => palavra(p, de + k + x, pintada));
      recolhe = atras + margem(fim === palavras.length) * esconde;
      poe(
        <span key={`t${de + k}`} style={{ position: "relative", display: "inline-flex", gap: esp, alignItems: "baseline", marginLeft: margem(k === 0), marginRight: margem(fim === palavras.length), transform: giro ? `rotate(${giro * trecho(frame, inicio, inicio + 8)}deg)` : undefined }}>
          <Traco v={v} w={w} px={corpo} folga={folga} topo={pe - Math.max(caixaAlta.cima, real.cima)} pe={pe} baixo={pe + real.baixo} e={(dur) => trecho(frame, inicio, inicio + dur, VAIVEM)} semente={semente + de + k} />
          {passou >= 1 || passou <= 0 ? (
            letras(passou)
          ) : (
            <>
              <span style={{ position: "relative", display: "inline-flex", gap: esp, alignItems: "baseline", clipPath: `inset(${-sobra}px ${-sobra}px ${-sobra}px ${borda}px)` }}>{letras(0)}</span>
              <span style={{ position: "absolute", left: 0, top: 0, display: "inline-flex", gap: esp, alignItems: "baseline", clipPath: `inset(${-sobra}px ${w - borda}px ${-sobra}px ${-sobra}px)` }}>{letras(1)}</span>
            </>
          )}
        </span>,
        `t${de + k}`,
        atras,
      );
    }
    k = fim;
  }
  return <div style={{ display: "flex", gap: esp, alignItems: "baseline" }}>{partes}</div>;
}

/** O desenho atrás (ou em volta) do trecho. */
function Traco({ v, w, px, folga, topo, pe, baixo, e, semente }: { v: Vestido; w: number; px: number; folga: { dentro: number; cima: number }; topo: number; /** Linha de base. */ pe: number; /** Fim da letra que desce. */ baixo: number; e: (dur: number) => number; semente: number }) {
  const [fx, fy] = [folga.dentro * px, folga.cima * px];
  const alto = baixo - topo;
  if (v.modo === "placa") {
    const a = e(8);
    return a > 0 ? <span style={{ position: "absolute", left: -fx, top: topo - fy, width: (w + fx * 2) * a, height: alto + fy * 2, background: v.traco }} /> : null;
  }
  if (v.modo === "marca") {
    const [W, H] = [w + fx * 2, alto + fy * 2];
    const a = e(11);
    return a > 0 ? (
      <span style={{ position: "absolute", left: -fx, top: topo - fy, width: W * a, height: H, overflow: "hidden" }}>
        <span style={{ position: "absolute", left: 0, top: 0, width: W, height: H, background: v.traco, clipPath: rasgo(W, H, semente, px * 0.05, [true, true, true, true]) }} />
      </span>
    ) : null;
  }
  if (v.modo === "sublinha") return <Desenha d={riscoDe(w, px * 0.22, semente)} e={e(14)} cor={v.traco} px={Math.max(5, px * 0.065)} w={w} h={px * 0.22} x={0} y={Math.max(pe + px * 0.05, baixo - px * 0.02)} />;
  return <Desenha d={voltaDe(w, alto, fx, fy, semente)} e={e(20)} cor={v.traco} px={Math.max(5, px * 0.05)} w={w} h={alto} x={0} y={topo} />;
}

/** Número que chega com todos os algarismos certos: cada um sobe no seu passo e o valor inteiro bate no lugar. */
function Numero({ p, f, px, alto, quadro }: { p: string; f: Fonte; px: number; alto: number; quadro: number }) {
  const { letras, batida } = numeroEm(p, quadro);
  return (
    <span style={{ position: "relative", display: "inline-block", transform: `scale(${1 + 0.16 * batida})`, transformOrigin: "50% 60%" }}>
      <span style={{ opacity: 0 }}>{p}</span>
      {letras.map(({ ch, e }, j) => (
        <span key={j} style={{ position: "absolute", left: largura(p.slice(0, j), f, px) - px * 0.04, top: 0, width: largura(p.slice(0, j + 1), f, px) - largura(p.slice(0, j), f, px) + px * 0.08, height: alto, overflow: e < 1 ? "hidden" : "visible" }}>
          <span style={{ position: "absolute", left: px * 0.04, top: 0, transform: `translateY(${(1 - e) * alto}px)` }}>{ch}</span>
        </span>
      ))}
    </span>
  );
}

/** Palavra que sobe letra por letra, com cada letra já no lugar final. */
function Letras({ p, f, px, e }: { p: string; f: Fonte; px: number; e: (k: number) => number }) {
  return (
    <span style={{ position: "relative", display: "inline-block" }}>
      <span style={{ opacity: 0 }}>{p}</span>
      {[...p].map((ch, j) => {
        const a = e(j);
        return a > 0 ? (
          <span key={j} style={{ position: "absolute", left: largura(p.slice(0, j + 1), f, px) - largura(ch, f, px), top: 0, opacity: Math.min(1, a * 1.6), transform: `translateY(${(1 - a) * px * 0.55}px)` }}>
            {ch}
          </span>
        ) : null;
      })}
    </span>
  );
}

// ---------- lista ----------

const ALTO_ITEM = 1.14;
function corpoDaLista(itens: Item[], fonte: Fonte, caixa: { w: number; h: number }, max: number, alta: boolean) {
  for (let px = max; px > 30; px -= 4) if (itens.length * px * ALTO_ITEM <= caixa.h && itens.every((i) => largura(alta ? i.texto.toLocaleUpperCase("pt-BR") : i.texto, fonte, px) + px * 0.95 <= caixa.w)) return px;
  return 30;
}

/** "Burger, batata e milkshake" montado item a item, com o marcador do estilo. */
function Lista({ itens, fonte, caixa, max, cor, fundo, alta, ancora, atraso, quando, tarja }: { itens: Item[]; fonte: Fonte; caixa: Caixa; max: number; cor: string; fundo: string; alta: boolean; ancora: "topo" | "meio" | "base"; atraso: number; quando: (i: number) => number | undefined; tarja?: string }) {
  const { d } = usePalco();
  const cena = useTempo();
  const frame = useQuadro();
  const px = useMemo(() => corpoDaLista(itens, fonte, caixa, max, alta), [itens, fonte, caixa, max, alta]);
  const marca = vestir({ trecho: "", modo: "cor" }, fundo, cor, d.paleta).letra;
  const L = px * ALTO_ITEM;
  const H = L * itens.length;
  const y0 = ancora === "topo" ? 0 : ancora === "base" ? caixa.h - H : (caixa.h - H) / 2;
  const m = px * 0.52;
  // Todos os itens chegam até a metade da cena: sobra tempo de ler a lista inteira.
  const viva = useLetraViva(caixa);
  const passo = Math.min(11, Math.max(5, ((cena?.frames ?? 80) * 0.45) / itens.length));
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y + y0, width: caixa.w, height: H, ...viva }}>
      {itens.map((it, i) => {
        const t0 = quando(it.palavra) ?? Math.max(0, atraso) + i * passo;
        // O primeiro item não espera a batida: cena sem letra parece erro.
        const t = i ? naBatida(t0, cena?.from ?? 0, d.batida) : t0;
        const e = trecho(frame, t, t + 12);
        const g = trecho(frame, t + 3, t + 12, MOLA);
        if (frame < t) return null;
        const [cx, cy] = [m / 2, L * 0.5];
        const forma =
          d.estilo === "retro" ? (
            <path d={estrela(m / 2, m / 2, m / 2, m / 4.6, 5, -90)} fill={marca} />
          ) : d.estilo === "colagem" || d.estilo === "bastidor" ? (
            <path d={`M ${m * 0.08} ${m * 0.5} L ${m * 0.38} ${m * 0.85} L ${m * 0.98} ${m * 0.08}`} fill="none" stroke={marca} strokeWidth={m * 0.19} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1.2" strokeDashoffset={1 - g} />
          ) : d.estilo === "cartaz" ? (
            <rect x={0} y={0} width={m * 0.86} height={m * 0.86} fill={marca} />
          ) : (
            <circle cx={m / 2} cy={m / 2} r={m * 0.24} fill={marca} />
          );
        return (
          <div key={i} style={{ position: "absolute", left: 0, top: i * L, width: caixa.w, height: L }}>
            {/* Sobre a foto, cada item tem a tarja dele: letra solta no meio da comida não se lê. */}
            {tarja && <div style={{ position: "absolute", left: -px * 0.22, top: 0, height: L, width: (largura(it.texto, fonte, px) + px * 1.34) * e, background: tarja }} />}
            <svg width={m} height={m} viewBox={`0 0 ${m} ${m}`} style={{ position: "absolute", left: cx - m / 2, top: cy - m / 2, overflow: "visible", transform: d.estilo === "colagem" || d.estilo === "bastidor" ? undefined : `scale(${g})` }}>
              {forma}
            </svg>
            <div style={{ position: "absolute", left: px * 0.9, top: 0, height: L, width: caixa.w - px * 0.8, overflow: e < 1 ? "hidden" : "visible" }}>
              <div style={{ ...css(fonte), fontSize: px, lineHeight: `${L}px`, color: cor, whiteSpace: "nowrap", transform: `translateY(${(1 - e) * 100}%)` }}>{alta ? it.texto.toLocaleUpperCase("pt-BR") : it.texto}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function useLista(texto: string): Item[] | null {
  const cena = useTempo();
  const { daCena } = useRealces(texto);
  const liga = Boolean(daCena && cena?.apoio === "lista" && cena.texto === texto);
  return useMemo(() => (liga ? itensDe(texto) : null), [liga, texto]);
}

/**
 * O destaque é o segundo tempo da cena: a frase entra, é lida, e só então a palavra acende. Com voz, acende
 * quando é dita.
 */
function quandoDestaca(dita: number | undefined, pronto: number, n: number, cena: Tempo | null, batida?: number) {
  const frames = cena?.frames ?? 90;
  const t = dita === undefined ? Math.max(pronto + 4, frames * 0.36) + n * 10 : Math.max(dita, pronto - 6, 0);
  return Math.round(Math.min(naBatida(t, cena?.from ?? 0, batida), Math.max(8, frames * 0.62)));
}

// ---------- texto corrido ----------

export type TextoProps = {
  texto: string;
  caixa: Caixa;
  fonte: Fonte;
  max: number;
  min?: number;
  linha?: number;
  linhas?: number;
  cor: string;
  /** Cor da palavra falada. */
  realce?: string;
  alinhar?: "esq" | "centro" | "dir";
  ancora?: "topo" | "meio" | "base";
  entrada?: Entrada;
  atraso?: number;
  voz?: Voz;
  /** Tarja atrás de cada linha. */
  tarja?: string;
  /** Quadro em que o texto começa a sair (na fusão, duas frases nunca aparecem juntas). */
  sai?: number;
  /** Cor atrás da letra, quando não é a da página. */
  fundo?: string;
  /** A frase está em cima da foto. */
  foto?: boolean;
};

export function Texto({ texto, caixa, fonte, max, min, linha: linhaBase = 1.04, linhas, cor, realce, alinhar = "esq", ancora = "topo", entrada: pedida = "linha", atraso: pedido = 4, voz, tarja, sai, fundo: atras, foto }: TextoProps) {
  const { d } = usePalco();
  const p = d.paleta;
  const cena = useTempo();
  const frame = useQuadro();
  const { realces, daCena } = useRealces(texto);
  const atraso = daCena && cena?.abertura ? JA : pedido;
  const linha = linhaBase;
  const { agora: falada, quando: dita } = useFala(texto, voz);
  const temEnfase = Boolean(useOutraFonte(fonte));
  const lista = useLista(texto);
  const vivo = useVivo();
  const fundo = tarja ?? atras ?? (cor === p.tinta2 && cor !== p.tinta ? p.fundo2 : p.fundo);
  const vestidos = useMemo(() => realces.map((r) => vestir(serveNaLetra(r, fonte), fundo, cor, p, foto, temEnfase)), [realces, fonte, fundo, cor, p, foto, temEnfase]);
  const { mapa, tipo, medir, colada } = useTipos(texto, fonte, realces, vestidos);
  // Com tarja a frase é corte seco; a tarja já é o efeito.
  const entrada: Entrada = tarja ? "corta" : daCena && cena?.entrada ? cena.entrada : pedida;
  const pad = tarja ? 0.2 : 0;
  const { px, linhas: ls } = useMemo(
    () => caber(texto, fonte, { w: caixa.w / (1 + (tarja ? 0.06 : 0)) - (tarja ? 24 : 0), h: caixa.h }, { max, min, linha: linha + (tarja ? 0.3 : 0), linhas, medir, cuidada: vivo, colada }),
    [texto, fonte, caixa.w, caixa.h, max, min, linha, linhas, tarja, medir, vivo, colada],
  );
  const semente = useMemo(() => sementeDe(texto) % 9973, [texto]);
  const viva = useLetraViva(caixa);
  if (!ls.length) return null;
  if (lista) return <Lista itens={lista} fonte={fonte} caixa={caixa} max={Math.min(max, 150)} cor={cor} fundo={fundo} alta={false} ancora={ancora} atraso={atraso} quando={dita} tarja={tarja} />;
  const total = ls.reduce((s, l) => s + l.length, 0);
  const letras = texto.length;
  // Frase comprida entra mais depressa por palavra: o bloco inteiro está na tela em menos de um segundo.
  const passo = (n: number, teto: number) => Math.min(n, teto / Math.max(1, total));
  const porLetra = Math.min(1.1, 20 / Math.max(1, letras));
  const chegou: Record<Entrada, number> = { linha: ls.length * 3 + 13, suave: total * passo(2.5, 26) + 14, corta: total * passo(1.5, 16), mola: total * passo(2.4, 20) + 10, letra: letras * porLetra + 12, cruza: ls.length * 4 + 11, maquina: letras * Math.min(0.9, 24 / letras), carimbo: ls.length * 5 + 5 };
  const pronto = atraso + chegou[entrada];
  const primeira = realces.map((_, n) => mapa.indexOf(n));
  const quando = (n: number) => {
    return quandoDestaca(dita(primeira[n]), pronto, n, cena, d.batida);
  };
  const numero = daCena && cena?.apoio === "numero";
  const alto = px * linha;
  const palavrasAntes = somaAntes(ls.map((l) => l.length));
  const letrasAntes = somaAntes(ls.map((l) => l.join(" ").length + 1));
  return (
    <div
      style={{
        position: "absolute",
        left: caixa.x,
        top: caixa.y,
        width: caixa.w,
        height: caixa.h,
        display: "flex",
        flexDirection: "column",
        justifyContent: ancora === "topo" ? "flex-start" : ancora === "base" ? "flex-end" : "center",
        alignItems: alinhar === "esq" ? "flex-start" : alinhar === "dir" ? "flex-end" : "center",
        opacity: sai === undefined ? 1 : 1 - trecho(frame, sai, sai + 8, VAIVEM),
        ...viva,
      }}
    >
      {ls.map((ps, li) => {
        const de = palavrasAntes[li];
        const antes = letrasAntes[li];
        const t = atraso + li * (entrada === "carimbo" ? 5 : entrada === "cruza" ? 4 : 3);
        const e = entrada === "linha" ? trecho(frame, t, t + 16) : entrada === "cruza" ? trecho(frame, t, t + 15) : 1;
        const batido = entrada === "carimbo" ? trecho(frame, t, t + 5, (x) => x * x * x) : 1;
        const assenta = entrada === "carimbo" ? Math.max(0, 1 - Math.max(0, frame - t - 5) / 6) * (frame >= t + 5 ? 1 : 0) : 0;
        const deLinha = Array.from(ps, (_, k) => ps.slice(0, k).join(" ").length + (k ? 1 : 0));
        const estiloDe = (i: number): CSSProperties => {
          const a = atraso + i * passo(entrada === "suave" ? 2.5 : entrada === "corta" ? 1.5 : 2.4, entrada === "suave" ? 26 : entrada === "corta" ? 16 : 20);
          if (entrada === "suave") {
            const s = trecho(frame, a, a + 20);
            return { opacity: s, transform: `translateY(${(1 - s) * 18}px)` };
          }
          if (entrada === "corta" && !tarja) return { opacity: frame >= a ? 1 : 0 };
          if (entrada === "mola") {
            const s = trecho(frame, a, a + 13, MOLA);
            return { opacity: trecho(frame, a, a + 3), transform: `translateY(${(1 - s) * px * 0.35}px) rotate(${(1 - s) * (i % 2 ? 7 : -7)}deg) scale(${0.7 + 0.3 * s})`, transformOrigin: "50% 90%" };
          }
          return {};
        };
        const conteudo = (p2: string, i: number, f: Fonte, corpo: number): ReactNode => {
          const inicio = antes + deLinha[i - de];
          if (numero && /\d/.test(p2)) {
            // O número sobe quando a palavra dele chega, nunca antes do resto da frase.
            const t0 = Math.max(atraso === JA ? JA : 0, atraso + (entrada === "linha" || entrada === "cruza" ? li * 3 : entrada === "letra" ? inicio * porLetra : entrada === "maquina" ? inicio * Math.min(0.9, 24 / letras) : entrada === "carimbo" ? li * 5 : i * 1.5));
            if (frame < t0 + 24) return <Numero p={p2} f={f} px={corpo} alto={alto * tipo(i).escala} quadro={frame - t0} />;
          }
          const numerada = /\d/.test(p2);
          if (entrada === "letra" && frame < pronto + 2 && !numerada) return <Letras p={p2} f={f} px={corpo} e={(j) => trecho(frame, atraso + (inicio + j) * porLetra, atraso + (inicio + j) * porLetra + 13)} />;
          if (entrada === "maquina" && frame < pronto + 2) {
            const vistas = letrasAVista(p2, Math.floor((frame - atraso) / Math.min(0.9, 24 / letras)) - inicio);
            return (
              <>
                {vistas}
                <span style={{ opacity: 0 }}>{p2.slice(vistas.length)}</span>
              </>
            );
          }
          // Entrando letra a letra, o número espera a vez dele e aparece inteiro.
          if (entrada === "letra" && numerada && frame < atraso + inicio * porLetra) return <span style={{ opacity: 0 }}>{p2}</span>;
          return p2;
        };
        const ar = folgaDe(vestidos, mapa, de, ps.length).ar * px * linha;
        const dentro = (
          <div
            style={{
              opacity: entrada === "carimbo" ? (frame >= t ? 1 : 0) : 1,
              transform:
                entrada === "linha" ? `translateY(${(1 - e) * 115}%)` : entrada === "cruza" ? `translateX(${(1 - e) * (li % 2 ? 108 : -108)}%)` : entrada === "carimbo" ? `scale(${1.25 - 0.25 * batido + 0.025 * assenta}) rotate(${-1.4 * assenta}deg)` : undefined,
              transformOrigin: alinhar === "centro" ? "50% 50%" : "0 50%",
            }}
          >
            <Linha palavras={ps} de={de} px={px} alto={alto} fonte={fonte} cor={cor} fundo={fundo} realces={realces} vestidos={vestidos} mapa={mapa} tipo={tipo} quando={quando} frame={frame} falada={falada} realceFala={realce} estiloDe={estiloDe} conteudo={conteudo} semente={semente} />
          </div>
        );
        if (tarja)
          return (
            <div key={li} style={{ background: tarja, paddingLeft: px * pad, paddingRight: px * pad, paddingTop: px * 0.04 + ar, paddingBottom: px * 0.1 + ar, marginTop: li ? -1 : 0, opacity: frame >= atraso + li * 3 ? 1 : 0 }}>
              {dentro}
            </div>
          );
        // Folga em volta da linha: a máscara da entrada nunca corta acento, cedilha nem itálico.
        return (
          <div key={li} style={{ overflow: e < 1 ? "hidden" : "visible", padding: `${px * 0.2}px ${px * 0.16}px`, margin: `${ar - px * 0.2}px ${-px * 0.16}px` }}>
            {dentro}
          </div>
        );
      })}
    </div>
  );
}

const maior = (a: Vestido, b: Vestido) => ((FOLGA[a.modo]?.cima ?? 0) >= (FOLGA[b.modo]?.cima ?? 0) ? a : b);

/** Altura que um texto ocupa na caixa (para o cartão abraçar o texto). */
export function useAltura(texto: string, fonte: Fonte, caixa: { w: number; h: number }, o: { max: number; min?: number; linha?: number; linhas?: number }) {
  const { max, min, linhas } = o;
  const { realces } = useRealces(texto);
  const { linha } = o;
  const { d } = usePalco();
  // Para medir basta o jeito do destaque; a cor não muda o tamanho. No pior caso ele vira placa.
  const vestidos = useMemo(() => realces.map((r) => maior(vestir(serveNaLetra(r, fonte), d.paleta.fundo, d.paleta.tinta, d.paleta), vestir(serveNaLetra(r, fonte), d.paleta.fundo2, d.paleta.tinta2, d.paleta))), [realces, fonte, d.paleta]);
  const { medir, colada } = useTipos(texto, fonte, realces, vestidos);
  const lista = useLista(texto);
  const vivo = useVivo();
  return useMemo(() => {
    if (lista) return corpoDaLista(lista, fonte, caixa, Math.min(max, 150), false) * ALTO_ITEM * lista.length;
    const r = caber(texto, fonte, caixa, { max, min, linha, linhas, medir, cuidada: vivo, colada });
    if (!medir) return r.linhas.length * r.px * (linha ?? 1.05);
    let de = 0;
    return r.linhas.reduce((s, l) => {
      const m = medir(de, l, r.px);
      de += l.length;
      return s + m.alto;
    }, 0) * r.px * (linha ?? 1.05);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, fonte, caixa.w, caixa.h, max, min, linha, linhas, medir, lista, vivo, colada]);
}

// ---------- letra de cartaz ----------

/** Palavra "maior" ganha a linha só dela: na letra de cartaz, ocupar a largura é crescer. */
function quebraDoMaior(ps: string[], mapa: number[], realces: Realce[]): string[] | undefined {
  const n = realces.findIndex((r) => r.modo === "maior");
  const i = n < 0 ? -1 : mapa.indexOf(n);
  if (i < 0) return undefined;
  const f = mapa.lastIndexOf(n) + 1;
  return [ps.slice(0, i), ps.slice(i, f), ps.slice(f)].filter((l) => l.length).map((l) => l.join(" "));
}

export type CartazaoProps = { texto: string; caixa: Caixa; fonte: Fonte; cor: string; max?: number; vao?: number; atraso?: number; passo?: number; ancora?: "topo" | "base" | "meio"; placa?: string; voz?: Voz; realce?: string; fundo?: string; alinhar?: "esq" | "centro"; entrada?: Entrada; /** Sombra chapada, de cartaz impresso em duas passadas. */ sombra?: string };

/** Letra de cartaz, linha por linha na largura toda. `placa` põe um bloco de cor atrás de cada linha. */
export function Cartazao({ texto, caixa, fonte, cor, max = 620, vao: vaoBase = 22, atraso: pedido = 0, passo = 3, ancora = "topo", placa, voz, realce, fundo: atras, alinhar = "esq", entrada: pedida, sombra }: CartazaoProps) {
  const { d } = usePalco();
  const p = d.paleta;
  const cena = useTempo();
  const frame = useQuadro();
  const t = texto.toLocaleUpperCase("pt-BR");
  const { agora: falada, quando: dita } = useFala(t, voz);
  const { realces, daCena } = useRealces(texto);
  const atraso = daCena && cena?.abertura ? JA : pedido;
  const lista = useLista(texto);
  const vivo = useVivo();
  const borda = placa ? 26 : 0;
  const fundo = placa ?? atras ?? (cor === p.tinta2 && cor !== p.tinta ? p.fundo2 : p.fundo);
  const vestidos = useMemo(() => realces.map((r) => vestir(r.modo === "maior" ? { ...r, modo: "cor" } : serveNaLetra(r, fonte), fundo, cor, p, false, false)), [realces, fonte, fundo, cor, p]);
  const vao = vaoBase;
  const { mapa, ls } = useMemo(() => {
    const ps = palavrasDe(t);
    const mapa = realcePorPalavra(ps, realces);
    return { mapa, ls: justificar(t, fonte, { w: caixa.w - borda * 2, h: caixa.h - (placa ? borda * 2 * Math.min(4, t.split(" ").length) : 0) }, { max, vao: placa ? 0 : vao, placa: Boolean(placa), fixas: quebraDoMaior(ps, mapa, realces), evitaSolta: vivo, colada: (i) => mapa[i] >= 0 && mapa[i] === mapa[i + 1], folga: realces.length ? (de, n) => ({ ...folgaDe(vestidos, mapa, de, n), ...(placa ? { ar: 0 } : {}) }) : undefined }) };
  }, [t, fonte, caixa.w, caixa.h, max, vao, placa, borda, realces, vestidos, vivo]);
  const semente = useMemo(() => sementeDe(t) % 9973, [t]);
  const viva = useLetraViva(caixa);
  if (lista) return <Lista itens={lista} fonte={fonte} caixa={caixa} max={Math.min(max, 210)} cor={cor} fundo={fundo} alta ancora={ancora} atraso={atraso} quando={dita} />;
  const entrada: Entrada = placa ? "corta" : daCena && cena?.entrada ? cena.entrada : (pedida ?? "corta");
  const salto = entrada === "carimbo" ? 5 : passo;
  const pronto = atraso + ls.length * salto + 7;
  const quando = (n: number) => {
    return quandoDestaca(dita(mapa.indexOf(n)), pronto, n, cena, d.batida);
  };
  const numero = daCena && cena?.apoio === "numero";
  const palavrasAntes = somaAntes(ls.map((l) => l.texto.split(" ").length));
  return (
    <div style={{ position: "absolute", left: caixa.x, top: caixa.y, width: caixa.w, height: caixa.h, display: "flex", flexDirection: "column", justifyContent: ancora === "topo" ? "flex-start" : ancora === "base" ? "flex-end" : "center", alignItems: alinhar === "centro" ? "center" : "flex-start", ...viva }}>
      {ls.map((l, i) => {
        const ini = atraso + i * salto;
        const vis = frame >= ini ? 1 : 0;
        const ps = l.texto.split(" ");
        const de = palavrasAntes[i];
        const move = { transform: "", mascara: false };
        if (entrada === "cruza" || entrada === "linha" || entrada === "letra") {
          const e = trecho(frame, ini, ini + 14, SAI);
          move.transform = entrada === "cruza" ? `translateX(${(1 - e) * (i % 2 ? 110 : -110)}%)` : `translateY(${(1 - e) * 112}%)`;
          move.mascara = e < 1;
        } else if (entrada === "carimbo") {
          const b = trecho(frame, ini, ini + 5, (x) => x * x * x);
          const a = frame >= ini + 5 ? Math.max(0, 1 - (frame - ini - 5) / 7) : 0;
          move.transform = `scale(${1.16 - 0.16 * b + 0.025 * a}) rotate(${(i % 2 ? 1.6 : -1.6) * a}deg)`;
        } else if (entrada === "mola") {
          const e = trecho(frame, ini, ini + 13, MOLA);
          move.transform = `translateY(${(1 - e) * l.h * 0.4}px) scale(${0.75 + 0.25 * e})`;
        } else move.transform = `translateX(${(1 - trecho(frame, ini, ini + 7)) * 56}px)`;
        return (
          <div key={i} style={{ position: "relative", width: l.w + borda * 2, height: l.h + borda * 2, marginTop: (i && !placa ? vao : 0) + l.ar, marginBottom: l.ar, opacity: vis }}>
            <div style={{ position: "absolute", left: -20, top: -vao / 2 - l.ar, width: l.w + borda * 2 + 40, height: l.h + borda * 2 + vao + l.ar * 2, overflow: move.mascara ? "hidden" : "visible" }}>
              <div style={{ position: "absolute", left: 20, top: vao / 2 + l.ar, width: l.w + borda * 2, height: l.h + borda * 2, background: placa, transform: move.transform, transformOrigin: "50% 60%" }}>
                <div style={{ position: "absolute", left: borda, top: borda + l.cima - l.base, whiteSpace: "nowrap", ...(sombra ? { textShadow: `${(l.px * 0.035).toFixed(1)}px ${(l.px * 0.04).toFixed(1)}px 0px ${sombra}` } : {}) }}>
                  <Linha
                    palavras={ps}
                    de={de}
                    px={l.px}
                    alto={l.px}
                    fonte={fonte}
                    cor={cor}
                    fundo={fundo}
                    realces={realces}
                    vestidos={vestidos}
                    mapa={mapa}
                    tipo={() => ({ fonte, escala: 1 })}
                    quando={quando}
                    frame={frame}
                    falada={falada}
                    realceFala={realce}
                    semente={semente}
                    conteudo={(w, _i, f, corpo) => {
                      const t0 = Math.max(atraso === JA ? JA : 0, ini);
                      return numero && /\d/.test(w) && frame < t0 + 24 ? <Numero p={w} f={f} px={corpo} alto={corpo} quadro={frame - t0} /> : w;
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Rótulo pequeno (nome da casa, número da página): nunca menor que 30 px. */
export function Rotulo({ children, x, y, w, cor, fonte, px = 36, alinhar = "left", espaco = 0.02, caixaAlta = false }: { children: string; x: number; y: number; w: number; cor: string; fonte: Fonte; px?: number; alinhar?: "left" | "right" | "center"; espaco?: number; caixaAlta?: boolean }) {
  const t = caixaAlta ? children.toLocaleUpperCase("pt-BR") : children;
  const f = { ...fonte, tracking: espaco };
  // Nome comprido encolhe até 30 px em vez de cortar.
  let tam = px;
  while (tam > 30 && largura(t, f, tam) > w) tam -= 1;
  return <div style={{ position: "absolute", left: x, top: y, width: w, textAlign: alinhar, ...css(f), fontSize: tam, lineHeight: 1.2, color: cor, whiteSpace: largura(t, f, tam) > w ? "normal" : "nowrap" }}>{t}</div>;
}
