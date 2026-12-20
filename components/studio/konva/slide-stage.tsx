"use client";

// Desenho ÚNICO do slide (editor, miniatura e exportação JPEG/PNG): o que se edita é o que se publica.
// Coordenadas lógicas em 1080 px de largura; o grupo de conteúdo é escalado para a largura exibida.
// Só carregue este arquivo no cliente (next/dynamic com ssr:false ou import() dentro de função).
import Konva from "konva";
import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { Ellipse, Group, Image as KImage, Layer as KLayer, Line, Rect, Shape, Stage, Star, Text as KText, Transformer } from "react-konva";
import {
  ASPECTS,
  DEFAULT_MAX_WIDTH,
  LINE_HEIGHT,
  PILL_PAD,
  snap,
  type Aspect,
  type ImageLayer,
  type Layer,
  type LayerPatch,
  type ShapeLayer,
  type Slide,
  type Sombra,
  type StickerLayer,
  type TextLayer,
  type TextoEstilo,
} from "@/convex/lib/slides";
import { INK, lookCard, lookPalette, lookScene, lookTextFx, lookUpper, type SlideLook } from "@/convex/lib/looks";
import { logoAverageColor, logoPlateColor } from "@/convex/lib/brandKit";
import type { MediaSource } from "../render-slide";
import { letraDoRealce, PAR_FONTES } from "@/convex/lib/arte";
import { fundoDoTexto, resolverRealce } from "@/convex/lib/destaque";
import { enquadrar, FOCO_PADRAO } from "@/convex/lib/direcao";
import { palavrasDe, realcePorPalavra } from "@/convex/lib/realce";
import { DEFAULT_BRAND } from "@/convex/lib/reelStyle";
import { caber, justificar, largura } from "../reel/direcao/fontes";
import { LookMarks } from "./look-scene";
import { brandFonts, EMOJI_FONT, familyOf, loadSlideFonts, themedFonts, type BrandFonts } from "./fonts";
import { caminho, estampaDe, rasgado, texturaDe, type Caneta } from "./formas";
import { compor, medir, type Composto, type Letra } from "./letras";
import { Letreiro, TextoEmAnel } from "./texto-rico";
import { coverCrop, layerBox, ROTATION_SNAPS, transformToPatch } from "./geometry";
import { drawableSize, loadMedia, mediaKey, type Drawable } from "./media-cache";

export type Resolve = (mediaId: string) => MediaSource | undefined;

export type StageEditing = {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** `key` agrupa mudanças contínuas (giro/redimensionar/digitação) num único passo de desfazer. */
  onChange: (id: string, patch: LayerPatch, key?: string) => void;
  editingId: string | null;
  onEditText: (id: string | null) => void;
};

export type SlideStageProps = {
  slide: Slide;
  aspect: Aspect;
  /** Largura exibida em px (a altura sai da proporção). */
  width: number;
  resolve: Resolve;
  /** Mídias já carregadas (exportação): desenha na primeira passada, sem esperar efeitos. */
  images?: Map<string, Drawable>;
  stageRef?: Ref<Konva.Stage>;
  edit?: StageEditing;
  /** Texto que some do desenho enquanto é reescrito por cima (texto-na-foto). */
  hiddenId?: string;
};

const BASE_W = 1080;
const GUIDE = "#d946ef";

/** Logo da casa no slide (capa e chamada com Identidade da Casa). */
const logoSource = (slide: Slide): MediaSource | undefined =>
  slide.theme?.showLogo && slide.theme.logoUrl ? { url: slide.theme.logoUrl, kind: "image" } : undefined;

/** O que o slide precisa baixar: fundo (foto ou quadro do vídeo) + fotos sobrepostas + logo (opcional: se falhar, sai sem). */
export function slideMediaWants(slide: Slide, resolve: Resolve) {
  const out: Array<{ key: string; source: MediaSource; frameAt?: number; optional?: boolean }> = [];
  const logo = logoSource(slide);
  if (logo) out.push({ key: mediaKey(logo), source: logo, optional: true });
  const add = (mediaId: string, frameAt?: number) => {
    const source = resolve(mediaId);
    if (!source?.url) return;
    const key = mediaKey(source, frameAt);
    if (!out.some((w) => w.key === key)) out.push({ key, source, frameAt });
  };
  if (slide.mediaId) add(slide.mediaId, slide.frameAt);
  for (const l of slide.layers) if (l.kind === "imagem" && !l.principal) add(l.mediaId);
  return out;
}

function useDrawables(slide: Slide, resolve: Resolve, preloaded?: Map<string, Drawable>) {
  const wants = slideMediaWants(slide, resolve);
  const signature = wants.map((w) => w.key).join("|");
  const [loaded, setLoaded] = useState<Map<string, Drawable>>(() => new Map());
  useEffect(() => {
    let alive = true;
    for (const w of wants) {
      if (preloaded?.has(w.key)) continue;
      loadMedia(w.source, w.frameAt)
        .then((d) => alive && setLoaded((m) => (m.get(w.key) === d ? m : new Map(m).set(w.key, d))))
        .catch(() => undefined);
    }
    return () => {
      alive = false;
    };
    // `wants` muda de identidade a cada render; a assinatura cobre o que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, preloaded]);
  return (key: string | undefined) => (key ? (preloaded?.get(key) ?? loaded.get(key)) : undefined);
}

/** Versão que muda quando as fontes da marca terminam de carregar (o Konva mede o texto uma vez só). */
export function useFontsVersion(slide: Slide) {
  const [version, setVersion] = useState(0);
  const weights = [
    ...new Set(slide.layers.flatMap((l) => (l.kind === "texto" ? [`${l.weight}${l.font ?? ""}`] : []))),
    slide.theme?.fonts?.heading ?? "",
    slide.theme?.fonts?.body ?? "",
    slide.arte?.par ?? "",
    slide.layers.some((l) => l.kind === "texto" && l.realces?.some((r) => r.modo === "enfase")) ? "enfase" : "",
  ].join(",");
  useEffect(() => {
    let alive = true;
    loadSlideFonts([slide]).then(() => alive && setVersion((v) => v + 1));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weights]);
  return version;
}

export type TextMetrics = {
  boxW: number;
  height: number;
  padX: number;
  fontSize: number;
  lines: Array<{ width: number; text: string }>;
  /** Direção de arte: cada linha com o próprio tamanho e lugar na caixa. */
  arte?: Array<{ text: string; px: number; y: number }>;
  /** Com destaque ou quebra fina: cada trecho com a própria letra, cor e lugar (letras.ts). */
  rico?: Composto;
};

/** O que o texto precisa saber do slide: o que há atrás dele, a cor da casa e a letra de ênfase do par. */
type Contexto = { fundo: string; foto: boolean; marca: string; enfase?: Letra };
export const contextoDe = (slide: Slide, layer: TextLayer): Contexto => {
  const { cor, foto } = fundoDoTexto(slide, layer);
  const f = slide.arte ? letraDoRealce(PAR_FONTES[slide.arte.par]) : undefined;
  return { fundo: cor, foto, marca: slide.arte?.cor ?? slide.theme?.colors.primary?.slice(0, 7) ?? slide.look?.accent ?? DEFAULT_BRAND, ...(f && { enfase: { ...f, familia: `"${f.familia}"` } }) };
};

/** Texto com destaque por palavra ou com a quebra fina da direção de arte. */
function medirRico(layer: TextLayer, letra: Letra, ctx: Contexto, W: number, H: number, upper: boolean): TextMetrics {
  const e = layer.estilo;
  const padX = layer.bgColor && !e ? PILL_PAD.x * layer.size * W : 0;
  const boxW = (layer.maxWidth ?? DEFAULT_MAX_WIDTH) * W;
  const cruas = palavrasDe(layer.text);
  const grupo = realcePorPalavra(cruas, layer.realces);
  const prontos = (layer.realces ?? []).map((r) => {
    const p = resolverRealce(r, { fundo: ctx.fundo, tinta: layer.color.slice(0, 7), marca: ctx.marca, foto: ctx.foto });
    // Par sem segunda letra: a ênfase vira cor, que é o que aparece.
    return p.modo === "enfase" && !ctx.enfase && e ? { ...p, modo: "cor" as const } : p;
  });
  const reserva = (layer.realces ?? []).map((r) => resolverRealce({ ...r, modo: "cor", cor: undefined }, { fundo: ctx.fundo, tinta: layer.color.slice(0, 7), marca: ctx.marca, foto: ctx.foto }));
  // Manuscrita em caixa alta não se lê: o trecho em outra letra continua como foi escrito.
  const palavras = cruas.map((t, i) => (upper && prontos[grupo[i]]?.modo !== "enfase" ? t.toLocaleUpperCase("pt-BR") : t));
  const base = { palavras, letra, grupo, prontos, enfase: ctx.enfase ?? { ...letra, italico: !letra.italico }, alinha: layer.align, reserva };
  if (e) {
    const margem = Math.min(0.055 * W, layer.x * W - boxW / 2 - 0.028 * W);
    const max = layer.size * W;
    const condensada = /Anton|League Gothic|Oswald/.test(e.familia);
    const rico = compor({ ...base, caixa: { w: boxW, h: e.h * H }, max, min: Math.min(max, 0.04 * W), linha: e.linha ?? (condensada ? 1.12 : 1.04), cartaz: e.cartaz, ancora: e.ancora ?? "topo", margem });
    return { boxW, height: e.h * H, padX, fontSize: rico.px, lines: rico.linhas.map((l) => ({ width: l.w, text: l.trechos.map((t) => t.texto).join(" ") })), rico };
  }
  // Texto comum: mesmo tamanho e as quebras que o dono vê; só o destaque entra por cima.
  const px = layer.size * W;
  const w = Math.max(1, boxW - padX * 2);
  const linhas: number[][] = [];
  let n = 0;
  for (const paragrafo of layer.text.split("\n")) {
    let linha: number[] = [];
    for (const _ of palavrasDe(paragrafo)) {
      void _;
      const i = n++;
      if (linha.length && medir([...linha, i].map((k) => palavras[k]).join(" "), letra, px) > w) {
        linhas.push(linha);
        linha = [];
      }
      linha.push(i);
    }
    if (linha.length) linhas.push(linha);
  }
  const rico = compor({ ...base, caixa: { w, h: H }, max: px, min: px, linha: LINE_HEIGHT, ancora: "topo", fixo: { px, linhas } });
  return { boxW, height: Math.max(1, linhas.length) * px * LINE_HEIGHT, padX, fontSize: px, lines: rico.linhas.map((l) => ({ width: l.w, text: l.trechos.map((t) => t.texto).join(" ") })), rico };
}

/** Texto da direção de arte: a letra cresce até encher a caixa, medida de verdade com a fonte do par. */
function medirArte(layer: TextLayer, e: TextoEstilo, W: number, H: number): TextMetrics {
  const boxW = (layer.maxWidth ?? DEFAULT_MAX_WIDTH) * W;
  const boxH = e.h * H;
  const fonte = { familia: e.familia, peso: e.peso, italico: e.italico, tracking: e.tracking };
  const texto = e.alta ? layer.text.toLocaleUpperCase("pt-BR") : layer.text;
  const max = layer.size * W;
  const linhas: Array<{ text: string; px: number; y: number; width: number }> = [];
  let altura = 0;
  if (e.cartaz) {
    const vao = 0.016 * W;
    for (const l of justificar(texto, fonte, { w: boxW, h: boxH }, { max, vao })) {
      linhas.push({ text: l.texto, px: l.px, y: altura + l.cima - l.base, width: l.w });
      altura += l.h + vao;
    }
    altura -= vao;
  } else {
    const linha = e.linha ?? 1.04;
    const { px, linhas: ls } = caber(texto, fonte, { w: boxW, h: boxH }, { max, min: Math.min(max, 0.04 * W), linha });
    for (const [i, l] of ls.entries()) linhas.push({ text: l.join(" "), px, y: i * px * linha + (px * (linha - 1)) / 2, width: largura(l.join(" "), fonte, px) });
    altura = ls.length * px * linha;
  }
  const topo = e.ancora === "base" ? boxH - altura : e.ancora === "meio" ? (boxH - altura) / 2 : 0;
  return { boxW, height: boxH, padX: 0, fontSize: linhas[0]?.px ?? max, lines: linhas, arte: linhas.map((l) => ({ ...l, y: l.y + topo })) };
}

/** Texto como aparece no slide (o estilo pode pôr em caixa alta sem mudar o texto do dono). */
const shownText = (layer: TextLayer, look?: SlideLook) => (lookUpper(look, layer.role) ? layer.text.toLocaleUpperCase("pt-BR") : layer.text) || " ";

export function measureText(layer: TextLayer, W: number, family: string, look?: SlideLook, H = W * 1.25, ctx?: Contexto): TextMetrics {
  if (ctx && layer.text.trim() && !layer.anel && (layer.realces?.length || layer.estilo?.fina)) {
    const e = layer.estilo;
    const letra: Letra = e ? { familia: `"${e.familia}"`, peso: e.peso, italico: e.italico, tracking: e.tracking } : { familia: family, peso: layer.weight };
    return medirRico(layer, letra, ctx, W, H, e ? Boolean(e.alta) : lookUpper(look, layer.role));
  }
  if (layer.estilo) return medirArte(layer, layer.estilo, W, H);
  const fontSize = layer.size * W;
  const boxW = (layer.maxWidth ?? DEFAULT_MAX_WIDTH) * W;
  const padX = layer.bgColor ? PILL_PAD.x * fontSize : 0;
  const t = new Konva.Text({
    text: shownText(layer, look),
    fontSize,
    fontFamily: family,
    fontStyle: String(layer.weight),
    lineHeight: LINE_HEIGHT,
    width: Math.max(1, boxW - padX * 2),
    wrap: "word",
  });
  const metrics = { boxW, height: t.height(), padX, fontSize, lines: t.textArr.map((l) => ({ width: l.width, text: l.text })) };
  t.destroy();
  return metrics;
}

type NodeCommon = {
  W: number;
  H: number;
  editable: boolean;
  onPick?: (id: string) => void;
  onDragMove?: (e: Konva.KonvaEventObject<DragEvent>) => void;
  onDragEnd?: (e: Konva.KonvaEventObject<DragEvent>, layer: Layer) => void;
};

function groupProps(layer: Layer, box: { w: number; h: number }, c: NodeCommon) {
  return {
    id: layer.id,
    name: "layer",
    x: layer.x * c.W,
    y: layer.y * c.H,
    offsetX: box.w / 2,
    offsetY: box.h / 2,
    rotation: layer.rotation ?? 0,
    draggable: c.editable && !layer.locked,
    listening: c.editable,
    onPointerDown: c.onPick ? () => c.onPick!(layer.id) : undefined,
    onDragMove: c.onDragMove,
    onDragEnd: c.onDragEnd ? (e: Konva.KonvaEventObject<DragEvent>) => c.onDragEnd!(e, layer) : undefined,
  };
}

function TextNode({
  layer,
  fonts,
  hidden,
  onEdit,
  look,
  slide,
  ...c
}: NodeCommon & { layer: TextLayer; fonts: BrandFonts; hidden: boolean; onEdit?: (id: string) => void; look?: SlideLook; slide: Slide }) {
  const family = familyOf(fonts, layer, look);
  const ctx = useMemo(() => contextoDe(slide, layer), [slide, layer]);
  const m = useMemo(() => measureText(layer, c.W, family, look, c.H, ctx), [layer, c.W, c.H, family, look, ctx]);
  const fx = lookTextFx(look, layer.role);
  const lineH = m.fontSize * LINE_HEIGHT;
  const pillPadY = PILL_PAD.y * m.fontSize;
  return (
    <Group
      {...groupProps(layer, { w: m.boxW, h: m.height }, c)}
      opacity={hidden ? 0 : 1}
      onDblClick={onEdit ? () => onEdit(layer.id) : undefined}
      onDblTap={onEdit ? () => onEdit(layer.id) : undefined}
    >
      {/* Área de toque: a letra da arte não enche a caixa. */}
      {c.editable && (m.rico || layer.anel) && <Rect width={m.boxW} height={m.height} fill="#000000" opacity={0} />}
      {layer.bgColor && !(m.rico && layer.estilo) &&
        m.lines.map((line, i) => {
          if (!line.text.trim()) return null;
          const x =
            layer.align === "left" ? 0 : layer.align === "right" ? m.boxW - line.width - m.padX * 2 : m.boxW / 2 - line.width / 2 - m.padX;
          return (
            <Rect
              key={i}
              x={x}
              y={i * lineH - pillPadY / 2}
              width={line.width + m.padX * 2}
              height={lineH + pillPadY}
              cornerRadius={m.fontSize * 0.22}
              fill={layer.bgColor}
              listening={false}
            />
          );
        })}
      {layer.anel ? (
        <TextoEmAnel layer={layer} caixa={m.boxW} />
      ) : m.rico ? (
        <Letreiro m={m.rico} layer={layer} W={c.W} padX={m.padX} foto={ctx.foto} seco={slide.arte?.estilo} />
      ) : m.arte && layer.estilo ? (
        m.arte.map((l, i) => (
          <KText
            key={i}
            y={l.y}
            width={m.boxW + l.px * 0.2}
            x={layer.align === "right" ? -l.px * 0.2 : layer.align === "center" ? -l.px * 0.1 : 0}
            text={l.text}
            fontSize={l.px}
            fontFamily={`"${layer.estilo!.familia}"`}
            fontStyle={`${layer.estilo!.italico ? "italic " : ""}${layer.estilo!.peso}`}
            letterSpacing={(layer.estilo!.tracking ?? 0) * l.px}
            lineHeight={1}
            align={layer.align}
            wrap="none"
            fill={layer.color}
          />
        ))
      ) : (
      <KText
        x={m.padX}
        width={Math.max(1, m.boxW - m.padX * 2)}
        text={shownText(layer, look)}
        fontSize={m.fontSize}
        fontFamily={family}
        fontStyle={String(layer.weight)}
        lineHeight={LINE_HEIGHT}
        align={layer.align}
        wrap="word"
        fill={layer.color}
        {...(!layer.bgColor && fx?.kind === "sombra" && { shadowColor: "black", shadowOpacity: 0.45, shadowBlur: m.fontSize * 0.25, shadowEnabled: true })}
        {...(!layer.bgColor &&
          fx?.kind === "registro" && {
            // Registro deslocado da risografia: a "segunda chapa" na cor da marca, sem desfoque.
            shadowColor: fx.color,
            shadowOpacity: 1,
            shadowBlur: 0,
            shadowOffsetX: fx.dx * c.W,
            shadowOffsetY: fx.dy * c.W,
            shadowEnabled: true,
          })}
      />
      )}
    </Group>
  );
}

const sombraDe = (s: Sombra | undefined, W: number) =>
  s ? { shadowColor: s.cor, shadowOpacity: s.op ?? 1, shadowBlur: (s.blur ?? 0) * W, shadowOffsetX: s.x * W, shadowOffsetY: s.y * W, shadowEnabled: true } : {};

/** Pontas do degradê de cor que atravessa a caixa no ângulo pedido. */
function rampa(w: number, h: number, angulo: number) {
  const a = ((angulo + 90) * Math.PI) / 180;
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  const l = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  return { de: { x: w / 2 - dx * l, y: h / 2 - dy * l }, ate: { x: w / 2 + dx * l, y: h / 2 + dy * l } };
}

const tracar = (forma: ShapeLayer["shape"], w: number, h: number, semente: number, raio: number) => (g: Konva.Context) => {
  if (forma === "circulo" || forma === "selo") g.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (forma === "retangulo" && raio) g.roundRect(0, 0, w, h, raio);
  else caminho(g as unknown as Caneta, forma, w, h, semente);
};

/** Forma da direção de arte: rasgo, fita, arco, raios... com degradê, estampa, textura, borda e sombra. */
function FormaRica({ layer, w, h, W }: { layer: ShapeLayer; w: number; h: number; W: number }) {
  const semente = layer.semente ?? 1;
  const raio = (layer.radius ?? 0) * Math.min(w, h);
  const desenho = tracar(layer.shape, w, h, semente, raio);
  const cena = (g: Konva.Context, s: Konva.Shape) => {
    g.beginPath();
    desenho(g);
    g.fillStrokeShape(s);
  };
  const r = layer.fill2 ? rampa(w, h, layer.angulo ?? 0) : null;
  const tinta = !r
    ? { fill: layer.fill }
    : layer.radial
      ? { fillRadialGradientStartPoint: { x: w / 2, y: h / 2 }, fillRadialGradientEndPoint: { x: w / 2, y: h / 2 }, fillRadialGradientStartRadius: 0, fillRadialGradientEndRadius: Math.max(w, h) / 2, fillRadialGradientColorStops: [0, layer.fill, 1, layer.fill2!] }
      : { fillLinearGradientStartPoint: r.de, fillLinearGradientEndPoint: r.ate, fillLinearGradientColorStops: [0, layer.fill, 1, layer.fill2!] };
  const b = layer.borda;
  const recuo = (b?.dentro ?? 0) * W;
  return (
    <>
      {/* Papel rasgado: a fibra branca aparece na beirada, atrás da folha. */}
      {layer.shape === "rasgado" && (
        <Line points={rasgado(w, h, semente + 7, 5)} closed fill="#fffdf8" {...sombraDe(layer.sombra, W)} />
      )}
      <Shape sceneFunc={cena} width={w} height={h} {...tinta} {...(layer.shape !== "rasgado" && sombraDe(layer.sombra, W))} {...(b && !recuo && { stroke: b.cor, strokeWidth: b.w * W })} />
      {(layer.padrao || layer.textura) && (
        <Group clipFunc={desenho as never} listening={false}>
          {layer.padrao && <Rect width={w} height={h} fillPatternImage={estampaDe(layer.padrao, W) as never} fillPatternRepeat="repeat" opacity={layer.padrao.op ?? 1} />}
          {layer.textura && <Rect width={w} height={h} fillPatternImage={texturaDe(layer.textura) as never} fillPatternRepeat="repeat" />}
        </Group>
      )}
      {b && recuo > 0 && <Rect x={recuo} y={recuo} width={w - recuo * 2} height={h - recuo * 2} cornerRadius={Math.max(0, raio - recuo)} stroke={b.cor} strokeWidth={b.w * W} listening={false} />}
    </>
  );
}

const NOVAS = new Set<ShapeLayer["shape"]>(["rasgado", "fita", "arco", "raios", "onda", "flor", "bilhete", "traco", "seta", "volta", "brilho"]);

function ShapeNode({ layer, ...c }: NodeCommon & { layer: ShapeLayer }) {
  const box = layerBox(layer, c.W, c.H);
  const { w, h } = box;
  let body;
  if (!layer.grad && (NOVAS.has(layer.shape) || layer.fill2 || layer.borda || layer.sombra || layer.padrao || layer.textura)) body = <FormaRica layer={layer} w={w} h={h} W={c.W} />;
  else
  if (layer.grad) {
    // Degradê em curva suave: sem a faixa visível que o linear puro deixa na foto.
    const cor = layer.fill.slice(0, 7);
    const paradas = [0, 0.35, 0.65, 1].flatMap((t, i) => [t, `${cor}${["00", "4d", "c4", "ff"][i]}`]);
    const [de, ate] = layer.grad === "baixo" ? [0, h] : [h, 0];
    body = <Rect width={w} height={h} fillLinearGradientStartPoint={{ x: 0, y: de }} fillLinearGradientEndPoint={{ x: 0, y: ate }} fillLinearGradientColorStops={paradas} />;
  } else if (layer.shape === "circulo") body = <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} fill={layer.fill} />;
  else if (layer.shape === "selo")
    body = <Star x={w / 2} y={h / 2} numPoints={16} outerRadius={w / 2} innerRadius={(w / 2) * 0.86} scaleY={h / w} fill={layer.fill} />;
  else if (layer.shape === "faixa") {
    const notch = Math.min(h * 0.4, w * 0.15);
    body = <Line points={[0, 0, w, 0, w - notch, h / 2, w, h, 0, h, notch, h / 2]} closed fill={layer.fill} />;
  } else body = <Rect width={w} height={h} cornerRadius={(layer.radius ?? 0) * Math.min(w, h)} fill={layer.fill} />;
  return (
    <Group {...groupProps(layer, box, c)} opacity={layer.opacity ?? 1}>
      {body}
    </Group>
  );
}

/** Recorte em torno do assunto (direção de arte) ou pelo centro. */
function recorte(layer: ImageLayer, size: { w: number; h: number }, box: { w: number; h: number }, focoVale: boolean) {
  if (!layer.modo) return coverCrop(size.w, size.h, box.w, box.h);
  const q = enquadrar(size, box, (focoVale && layer.foco) || FOCO_PADRAO, layer.modo);
  const k = q.w / size.w;
  return { x: -q.x / k, y: -q.y / k, width: box.w / k, height: box.h / k };
}

function ImageNode({ layer, image, focoVale = true, ...c }: NodeCommon & { layer: ImageLayer; image?: Drawable; focoVale?: boolean }) {
  const size = image ? drawableSize(image) : null;
  const janela = layerBox(layer, c.W, c.H);
  // `contida`: a foto aparece inteira; a janela encolhe até a proporção dela.
  const cabe = layer.contida && size?.w && size.h ? Math.min(janela.w / size.w, janela.h / size.h) : 0;
  const box = cabe ? { w: size!.w * cabe, h: size!.h * cabe } : janela;
  const radius = (layer.radius ?? 0) * Math.min(box.w, box.h);
  if (layer.forma || layer.borda || layer.sombra) {
    const semente = layer.semente ?? 1;
    const b = (layer.borda?.w ?? 0) * c.W;
    // Arco, círculo, flor e papel rasgado recortam a foto; a borda é a mesma forma, um pouco maior, por trás.
    const forma = layer.forma;
    const traco = (d: number) => (g: Konva.Context) => {
      g.translate(-d, -d);
      if (forma === "rasgado") {
        const ps = rasgado(box.w + d * 2, box.h + d * 2, semente, 0);
        g.moveTo(ps[0], ps[1]);
        for (let i = 2; i < ps.length; i += 2) g.lineTo(ps[i], ps[i + 1]);
        g.closePath();
      } else tracar(forma ?? "retangulo", box.w + d * 2, box.h + d * 2, semente, radius ? radius + d : 0)(g);
      g.translate(d, d);
    };
    return (
      <Group {...groupProps(layer, box, c)}>
        {(b > 0 || layer.sombra) && (
          <Shape
            sceneFunc={(g, s) => {
              g.beginPath();
              traco(b)(g);
              g.fillStrokeShape(s);
            }}
            fill={layer.borda?.cor ?? "#23170f"}
            {...sombraDe(layer.sombra, c.W)}
          />
        )}
        <Group clipFunc={traco(0) as never}>
          {image && size?.w && size.h ? (
            <KImage image={image} width={box.w} height={box.h} crop={recorte(layer, { w: size.w, h: size.h }, box, focoVale)} />
          ) : (
            <Rect width={box.w} height={box.h} fill="#ffffff" opacity={0.25} />
          )}
        </Group>
      </Group>
    );
  }
  return (
    <Group {...groupProps(layer, box, c)}>
      {image && size?.w && size.h ? (
        <KImage image={image} width={box.w} height={box.h} crop={recorte(layer, { w: size.w, h: size.h }, box, focoVale)} cornerRadius={radius} />
      ) : (
        <Rect width={box.w} height={box.h} cornerRadius={radius} fill="#ffffff" opacity={0.25} />
      )}
    </Group>
  );
}

function StickerNode({ layer, ...c }: NodeCommon & { layer: StickerLayer }) {
  const box = layerBox(layer, c.W, c.H);
  const fontSize = layer.size * c.W;
  const emojiW = useMemo(() => {
    const t = new Konva.Text({ text: layer.emoji, fontSize, fontFamily: EMOJI_FONT, lineHeight: 1.2, wrap: "none" });
    const w = t.width();
    t.destroy();
    return w;
  }, [layer.emoji, fontSize]);
  return (
    <Group {...groupProps(layer, box, c)}>
      {/* Sem `height` fixo e sem quebra: com altura fixa o Konva descarta a linha cujo glifo (emoji é
          mais alto que o fontSize) não cabe na caixa, e a figurinha some. Centraliza na mão. */}
      {/* L22: sem `width` também: o emoji colorido mede mais que a caixa e, no Konva 10, a linha que
          não cabe na largura fixa some (altura 0). Largura natural, centrada na mão. */}
      <KText
        x={(box.w - emojiW) / 2}
        y={(box.h - layer.size * c.W * 1.2) / 2}
        text={layer.emoji}
        fontSize={layer.size * c.W}
        fontFamily={EMOJI_FONT}
        lineHeight={1.2}
        wrap="none"
        align="center"
      />
    </Group>
  );
}

/**
 * Logo da casa no canto de cima (no Editorial, no centro: o canto esquerdo é do nome da casa), num selo
 * com a cor de fundo da identidade para aparecer sobre qualquer foto. Proporção da logo preservada.
 */
const logoColors = new WeakMap<Drawable, string | null>();
/** Cor média da logo (32 px, em cache por imagem). O canvas nunca fica "tainted" (media-cache usa blob). */
function logoColorOf(image: Drawable): string | null {
  if (logoColors.has(image)) return logoColors.get(image) ?? null;
  let color: string | null = null;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 32;
    const g = c.getContext("2d");
    if (g) {
      g.drawImage(image, 0, 0, 32, 32);
      color = logoAverageColor(g.getImageData(0, 0, 32, 32).data);
    }
  } catch {
    color = null;
  }
  logoColors.set(image, color);
  return color;
}

function LogoMark({ slide, image, W, top }: { slide: Slide; image?: Drawable; W: number; top: number }) {
  // Na direção de arte o nome da casa já faz parte da composição.
  if (!image || !slide.theme?.showLogo || slide.arte) return null;
  const size = drawableSize(image);
  if (!size.w || !size.h) return null;
  const box = 0.12 * W;
  const k = Math.min(box / size.w, box / size.h);
  const w = size.w * k;
  const h = size.h * k;
  const pad = 0.018 * W;
  const center = slide.look?.id === "editorial";
  const x = center ? W / 2 - w / 2 : 0.05 * W;
  const y = top + 0.04 * W;
  return (
    <Group listening={false}>
      <Rect x={x - pad} y={y - pad} width={w + pad * 2} height={h + pad * 2} cornerRadius={pad * 1.4} fill={logoPlateColor(logoColorOf(image), slide.theme.colors.background)} opacity={0.94} />
      <KImage image={image} x={x} y={y} width={w} height={h} />
    </Group>
  );
}

const isCoarse = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export function SlideStage({ slide, aspect, width, resolve, images, stageRef, edit, hiddenId }: SlideStageProps) {
  const W = BASE_W;
  const H = (ASPECTS[aspect].h / ASPECTS[aspect].w) * BASE_W;
  const scale = width / W;
  const height = Math.round(H * scale);
  const drawable = useDrawables(slide, resolve, images);
  const fontsVersion = useFontsVersion(slide);
  const fonts = useMemo(() => themedFonts(brandFonts(), slide.theme), [slide.theme]);
  const trRef = useRef<Konva.Transformer>(null);
  const [guides, setGuides] = useState({ x: false, y: false });
  const gesture = useRef("");
  const editable = Boolean(edit);
  const selected = edit ? (slide.layers.find((l) => l.id === edit.selectedId) ?? null) : null;

  // Prende o Transformer no nó selecionado (os nós remontam quando as fontes carregam).
  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node = selected ? tr.getStage()?.findOne((n: Konva.Node) => n.id() === selected.id && n.name() === "layer") : undefined;
    const want = node && edit?.editingId !== selected?.id ? [node] : [];
    // Só troca quando muda: refazer nodes() no meio de um giro/redimensionar interromperia o gesto.
    if (tr.nodes()[0] !== want[0]) tr.nodes(want);
    else if (!tr.isTransforming()) tr.forceUpdate();
    tr.getLayer()?.batchDraw();
  }, [selected, fontsVersion, edit?.editingId]);

  const bgSource = slide.mediaId ? resolve(slide.mediaId) : undefined;
  const bg = drawable(bgSource?.url ? mediaKey(bgSource, slide.frameAt) : undefined);
  const bgSize = bg ? drawableSize(bg) : null;
  const styled = slide.look && slide.look.id !== "classico" && !slide.arte ? slide.look : undefined;
  const scene = useMemo(() => {
    if (!styled) return null;
    // Caixa do texto principal (a faixa de papel da Colagem e o sublinhado acompanham o tamanho real).
    const main = slide.layers.find((l): l is TextLayer => l.kind === "texto" && (l.role === "titulo" || l.role === "corpo" || l.role === "cta"));
    const card = lookCard(aspect);
    const cardH = card.h * H;
    const top = card.top * H;
    const titleBox = main ? { y: main.y * H - top, h: main.text.split("\n").length * main.size * W * LINE_HEIGHT } : undefined;
    const p = lookPalette(styled.id, styled.accent);
    return { top, cardH, bg: p.bg, ...lookScene({ look: styled, W, H: cardH, title: main?.text ?? "", titleBox, hasPhoto: Boolean(slide.mediaId) }) };
  }, [styled, slide.layers, slide.mediaId, W, H, aspect]);

  const common: NodeCommon = {
    W,
    H,
    editable,
    onPick: edit ? (id) => edit.selectedId !== id && edit.onSelect(id) : undefined,
    onDragMove: edit
      ? (e) => {
          const node = e.target;
          const sx = snap(node.x() / W);
          const sy = snap(node.y() / H);
          if (sx.guide !== null) node.x(sx.value * W);
          if (sy.guide !== null) node.y(sy.value * H);
          const next = { x: sx.guide !== null, y: sy.guide !== null };
          if (next.x !== guides.x || next.y !== guides.y) setGuides(next);
        }
      : undefined,
    onDragEnd: edit
      ? (e, layer) => {
          setGuides({ x: false, y: false });
          edit.onChange(layer.id, { x: Math.min(1, Math.max(0, e.target.x() / W)), y: Math.min(1, Math.max(0, e.target.y() / H)) });
        }
      : undefined,
  };

  function onTransformStart() {
    gesture.current = `tr:${Date.now()}`;
  }

  // Ao redimensionar/girar: a escala do Konva vira tamanho no modelo na hora (o texto refaz a quebra de linha).
  function onTransform() {
    const tr = trRef.current;
    const node = tr?.nodes()[0];
    if (!edit || !tr || !node || !selected) return;
    const patch = transformToPatch(
      selected,
      { x: node.x(), y: node.y(), scaleX: node.scaleX(), scaleY: node.scaleY(), rotation: node.rotation() },
      W,
      H,
      tr.getActiveAnchor(),
    );
    node.scale({ x: 1, y: 1 });
    edit.onChange(selected.id, patch, `${gesture.current}:${selected.id}`);
  }

  const anchors =
    selected?.kind === "figurinha"
      ? ["top-left", "top-right", "bottom-left", "bottom-right"]
      : selected?.kind === "texto"
        ? ["top-left", "top-right", "bottom-left", "bottom-right", "middle-left", "middle-right"]
        : ["top-left", "top-center", "top-right", "middle-right", "middle-left", "bottom-left", "bottom-center", "bottom-right"];
  const coarse = editable && isCoarse();
  // No editor o palco tem uma margem em volta do slide: as alças (inclusive a de girar) não somem na borda.
  const margin = editable ? 30 : 0;
  const editingLayer = edit?.editingId ? slide.layers.find((l): l is TextLayer => l.id === edit.editingId && l.kind === "texto") : undefined;

  return (
    <div className="relative" style={{ width, height }}>
      <Stage
        ref={stageRef}
        width={width + margin * 2}
        height={height + margin * 2}
        style={margin ? { position: "absolute", left: -margin, top: -margin } : undefined}
        listening={editable}
        onPointerDown={(e) => {
          if (!edit) return;
          const target = e.target;
          if (target === target.getStage() || target.name() === "bg") {
            edit.onSelect(null);
            edit.onEditText(null);
          }
        }}
      >
        <KLayer listening={editable}>
          <Group x={margin} y={margin} scaleX={scale} scaleY={scale} {...(margin && { clipX: 0, clipY: 0, clipWidth: W, clipHeight: H })}>
            <Rect name="bg" width={W} height={H} fill={slide.bg ?? "#23170f"} />
            {scene ? (
              <Group listening={false}>
                {/* Fora da capa (9:16): continua o fundo do estilo; no Bloco, a metade de baixo é o bloco escuro. */}
                {scene.top > 0 && <Rect width={W} height={H} fill={scene.bg} />}
                {scene.top > 0 && styled?.id === "bloco" && <Rect y={H / 2} width={W} height={H / 2} fill={INK} />}
                <Group y={scene.top}>
                  <LookMarks marks={scene.under} photo={bg} fonts={fonts} />
                </Group>
              </Group>
            ) : !slide.arte && bg && bgSize?.w && bgSize.h ? (
              <KImage name="bg" image={bg} width={W} height={H} crop={coverCrop(bgSize.w, bgSize.h, W, H)} />
            ) : null}
            {slide.layers.map((layer) => {
              switch (layer.kind) {
                case "texto":
                  return (
                    <TextNode
                      key={`${layer.id}:${fontsVersion}`}
                      layer={layer}
                      fonts={fonts}
                      hidden={edit?.editingId === layer.id || hiddenId === layer.id}
                      onEdit={edit && !layer.locked ? edit.onEditText : undefined}
                      look={slide.look}
                      slide={slide}
                      {...common}
                    />
                  );
                case "forma":
                  return <ShapeNode key={layer.id} layer={layer} {...common} />;
                case "imagem": {
                  // A foto principal segue a mídia do slide: trocar a foto no Estúdio ou no chat vale aqui também.
                  if (layer.principal) return <ImageNode key={layer.id} layer={layer} image={bg} focoVale={layer.mediaId === slide.mediaId} {...common} />;
                  const src = resolve(layer.mediaId);
                  return <ImageNode key={layer.id} layer={layer} image={drawable(src?.url ? mediaKey(src) : undefined)} {...common} />;
                }
                case "figurinha":
                  return <StickerNode key={layer.id} layer={layer} {...common} />;
              }
            })}
            {scene && (
              <Group listening={false} y={scene.top}>
                <LookMarks marks={scene.over} fonts={fonts} />
              </Group>
            )}
            <LogoMark slide={slide} image={drawable(logoSource(slide) ? mediaKey(logoSource(slide)!) : undefined)} W={W} top={scene?.top ?? 0} />
            {guides.x && <Line points={[W / 2, 0, W / 2, H]} stroke={GUIDE} strokeWidth={2 / scale} listening={false} />}
            {guides.y && <Line points={[0, H / 2, W, H / 2]} stroke={GUIDE} strokeWidth={2 / scale} listening={false} />}
          </Group>
          {edit && (
            <Transformer
              ref={trRef}
              rotateEnabled={!selected?.locked}
              resizeEnabled={!selected?.locked}
              enabledAnchors={anchors}
              keepRatio
              flipEnabled={false}
              rotationSnaps={ROTATION_SNAPS}
              rotationSnapTolerance={6}
              anchorSize={coarse ? 22 : 11}
              rotateAnchorOffset={coarse ? 34 : 26}
              anchorCornerRadius={coarse ? 11 : 3}
              anchorStroke="#c2410c"
              borderStroke="#c2410c"
              borderDash={selected?.locked ? [4, 4] : undefined}
              ignoreStroke
              boundBoxFunc={(oldBox, newBox) => (Math.abs(newBox.width) < 16 || Math.abs(newBox.height) < 12 ? oldBox : newBox)}
              onTransformStart={onTransformStart}
              onTransform={onTransform}
            />
          )}
        </KLayer>
      </Stage>
      {edit && editingLayer && (
        <InlineTextEditor
          key={editingLayer.id}
          layer={editingLayer}
          W={W}
          H={H}
          scale={scale}
          family={familyOf(fonts, editingLayer, slide.look)}
          onChange={(text) => edit.onChange(editingLayer.id, { text }, `text:${editingLayer.id}`)}
          onDone={() => edit.onEditText(null)}
        />
      )}
    </div>
  );
}

/** Edição no lugar: textarea por cima do nó, com a mesma fonte, cor, alinhamento e giro. */
function InlineTextEditor({
  layer,
  W,
  H,
  scale,
  family,
  onChange,
  onDone,
}: {
  layer: TextLayer;
  W: number;
  H: number;
  scale: number;
  family: string;
  onChange: (text: string) => void;
  onDone: () => void;
}) {
  const m = useMemo(() => measureText(layer, W, family, undefined, H), [layer, W, H, family]);
  const w = m.boxW * scale;
  const h = Math.max(m.height, m.fontSize * LINE_HEIGHT) * scale;
  return (
    <textarea
      ref={(el) => {
        if (el && el.dataset.init !== layer.id) {
          el.dataset.init = layer.id;
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }}
      aria-label="Editar texto do slide"
      value={layer.text}
      maxLength={220}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          e.stopPropagation();
          onDone();
        }
      }}
      spellCheck={false}
      className="absolute m-0 resize-none overflow-hidden border-0 p-0 outline-2 outline-offset-4 outline-[#c2410c] outline-dashed"
      style={{
        left: layer.x * W * scale - w / 2,
        top: layer.y * H * scale - h / 2,
        width: w,
        height: h,
        transform: `rotate(${layer.rotation ?? 0}deg)`,
        transformOrigin: "center",
        fontFamily: layer.estilo ? `"${layer.estilo.familia}"` : family,
        fontWeight: layer.estilo?.peso ?? layer.weight,
        fontStyle: layer.estilo?.italico ? "italic" : undefined,
        textTransform: layer.estilo?.alta ? "uppercase" : undefined,
        fontSize: m.fontSize * scale,
        lineHeight: LINE_HEIGHT,
        color: layer.color,
        textAlign: layer.align,
        paddingInline: m.padX * scale,
        background: layer.bgColor ?? "transparent",
        borderRadius: m.fontSize * 0.22 * scale,
        textShadow: layer.bgColor ? undefined : `0 0 ${m.fontSize * 0.25 * scale}px rgba(0,0,0,0.45)`,
        whiteSpace: "pre-wrap",
        overflowWrap: "break-word",
      }}
    />
  );
}
