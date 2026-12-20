"use client";

import { useMutation, useQuery } from "convex/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  Award,
  BringToFront,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleDashed,
  Copy,
  Download,
  DoorOpen,
  Flag,
  Flower2,
  ImageIcon,
  ImagePlus,
  Loader2,
  Lock,
  LockOpen,
  Minus,
  Plus,
  RectangleHorizontal,
  Redo2,
  Save,
  SendToBack,
  Shapes,
  Sparkles,
  Square,
  Sticker,
  StickyNote,
  Sun,
  Ticket,
  Trash2,
  Type,
  Undo2,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import {
  ASPECTS,
  duplicateSlide,
  historyOf,
  imageLayer,
  LIMITS,
  moveItem,
  newLayerId,
  renumberSlides,
  normalizeSlides,
  PALETTE,
  parseHashtags,
  PILL_COLORS,
  pushHistory,
  RADIUS_RANGE,
  redo,
  replacePresent,
  SHAPE_COLORS,
  shapeLayer,
  SHAPES,
  SIZE_RANGE,
  slideTexts,
  STICKER_RANGE,
  stickerLayer,
  STICKERS,
  textLayer,
  undo,
  validateSlides,
  type Aspect,
  type History,
  type ImageLayer,
  type Layer,
  type LayerPatch,
  type ShapeKind,
  type ShapeLayer,
  type Slide,
  type StickerLayer,
  type TextLayer,
} from "@/convex/lib/slides";
import { deriveThemedSlides } from "@/convex/lib/brandKit";
import type { BrandKit } from "@/convex/lib/contracts/brand";
import { resolverRealce, fundoDoTexto } from "@/convex/lib/destaque";
import { restyleSlides, slidesLook, type LookId, type OpcoesArte } from "@/convex/lib/looks";
import { palavrasDe, realcePorPalavra, type ModoRealce } from "@/convex/lib/realce";
import { mudarAparencia, tocarPalavra, type Aparencia } from "@/convex/lib/visual";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { LookPicker } from "./look-picker";
import { ThemePicker } from "./theme-picker";
import { cn } from "@/lib/utils";
import { GuardChips, useProfileText } from "./guard-chips";
import { SlideAiSwap } from "./media-ai-actions";
import { cachedSource } from "@/lib/media-url";
import { MediaPicker } from "./media-picker";
import { downloadBlob, pause, renderSlide, type MediaSource, type ResolveMedia } from "./render-slide";
import { SlideCanvas, SlideThumb } from "./slide-canvas";

export type EditablePost = {
  _id: Id<"posts">;
  businessId: Id<"businesses">;
  title: string;
  format: "reel" | "carrossel" | "foto";
  hook: string;
  caption: string;
  hashtags: string[];
  slides?: Slide[];
  aspect?: Aspect;
  /** E2: estilo visual do post (a Nina escolhe; o dono troca no seletor "Estilo"). */
  look?: { id: LookId; brand?: string; reason?: string; by?: "nina" | "dono"; arte?: OpcoesArte } | null;
  takes: Array<{ mediaId: Id<"media">; start: number; end: number; overlay: string; url: string | null; kind: "image" | "video" }>;
};

type Draft = { aspect: Aspect; slides: Slide[]; caption: string; hashtags: string };
type Panel = null | "forma" | "figurinha" | "imagem" | "fundo";

const COALESCE_MS = 1200;
/** Alvo de toque confortável no celular (≥ 44 px). */
const TAP = "max-sm:min-h-11 max-sm:min-w-11";

const WIDE = "(min-width: 1024px)";
const subscribeWide = (cb: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
/** Tela de computador (lg): o layout do editor muda (estilos na coluna da direita). */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => false);

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "post";

function initialDraft(post: EditablePost, brandKit?: BrandKit | null): Draft {
  // Post ainda sem slides: derivados do roteiro com o estilo e o tema padrão da casa (o mesmo do servidor).
  const derived = post.slides?.length ? { slides: post.slides, aspect: post.aspect ?? "4:5" } : deriveThemedSlides(post, brandKit);
  return { aspect: post.aspect ?? derived.aspect, slides: derived.slides, caption: post.caption, hashtags: post.hashtags.join(" ") };
}

/** Aplica o patch removendo as chaves com undefined (o Convex não aceita undefined aninhado). */
function patchLayer(layer: Layer, patch: LayerPatch): Layer {
  const next: Record<string, unknown> = { ...layer, ...patch };
  for (const [k, value] of Object.entries(patch)) if (value === undefined) delete next[k];
  return next as Layer;
}

const SHAPE_ICONS: Record<ShapeKind, LucideIcon> = {
  retangulo: Square,
  circulo: Circle,
  selo: Award,
  faixa: Flag,
  rasgado: StickyNote,
  fita: RectangleHorizontal,
  arco: DoorOpen,
  flor: Flower2,
  raios: Sun,
  onda: Waves,
  bilhete: Ticket,
  traco: Minus,
  seta: ArrowRight,
  volta: CircleDashed,
  brilho: Sparkles,
};

export function layerLabel(l: Layer): string {
  switch (l.kind) {
    case "texto":
      return `Texto: ${l.text.trim().slice(0, 28) || "vazio"}`;
    case "forma":
      return `Forma: ${SHAPES.find((s) => s.value === l.shape)?.label ?? l.shape}`;
    case "imagem":
      return "Foto sobreposta";
    case "figurinha":
      return `Figurinha ${l.emoji}`;
  }
}

export function SlideEditor({
  post,
  business,
  onDone,
  onDirtyChange,
}: {
  post: EditablePost;
  business: Doc<"businesses">;
  onDone: () => void;
  /** S-13: quem abre o editor pergunta antes de fechar com mudanças não salvas. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const media = useQuery(api.media.list, { businessId: post.businessId });
  const saveSlides = useMutation(api.posts.saveSlides);
  const [history, setHistory] = useState<History<Draft>>(() => historyOf(initialDraft(post, business.brandKit)));
  // O rascunho de partida (desfazer até o começo volta a ele: mesmo objeto = nada mudou).
  const [pristine] = useState(() => history.present);
  const changed = history.present !== pristine;
  useEffect(() => onDirtyChange?.(changed), [changed, onDirtyChange]);
  const say = useRaviVoice();
  const [rawActive, setActive] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const wide = useWide();
  const [busy, setBusy] = useState<null | "save" | "export">(null);
  const last = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const draft = history.present;
  // Desfazer pode remover o slide aberto: o índice sempre cabe na lista atual.
  const active = Math.min(rawActive, draft.slides.length - 1);
  const slide = draft.slides[active];
  const layer = slide.layers.find((l) => l.id === selectedId) ?? null;
  // QA-S S-01: a troca da foto com IA chega depois; o slide é achado pela foto de origem no rascunho ATUAL
  // (o dono pode ter reordenado os slides enquanto gerava), não pela posição do clique.
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);

  const sources = useMemo(() => {
    const map = new Map<string, MediaSource>();
    for (const t of post.takes) map.set(t.mediaId, cachedSource({ url: t.url, kind: t.kind }));
    for (const m of media ?? []) map.set(m._id, cachedSource({ url: m.url, kind: m.kind }));
    return map;
  }, [media, post.takes]);
  const resolve = useCallback<ResolveMedia>((id) => sources.get(id), [sources]);

  /** Aplica uma edição; mudanças com a mesma `key` em sequência viram um único passo de desfazer. */
  const apply = useCallback((fn: (d: Draft) => Draft, key?: string) => {
    const now = Date.now();
    const coalesce = key !== undefined && last.current.key === key && now - last.current.at < COALESCE_MS;
    last.current = { key: key ?? "", at: now };
    setHistory((h) => (coalesce ? replacePresent(h, fn(h.present)) : pushHistory(h, fn(h.present))));
  }, []);

  // Desfazer/refazer encerram o agrupamento: a próxima digitação vira um passo novo (e limpa o "refazer").
  const travel = useCallback((fn: (h: History<Draft>) => History<Draft>) => {
    last.current = { key: "", at: 0 };
    setEditingId(null);
    setHistory(fn);
  }, []);

  const updateSlide = useCallback(
    (index: number, fn: (s: Slide) => Slide, key?: string) =>
      apply((d) => ({ ...d, slides: d.slides.map((s, i) => (i === index ? fn(s) : s)) }), key),
    [apply],
  );

  const updateLayer = useCallback(
    (id: string, patch: LayerPatch, key?: string) =>
      updateSlide(active, (s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? patchLayer(l, patch) : l)) }), key),
    [active, updateSlide],
  );

  const removeLayer = useCallback(
    (id: string) => {
      updateSlide(active, (s) => ({ ...s, layers: s.layers.filter((l) => l.id !== id) }));
      setSelectedId(null);
      setEditingId(null);
    },
    [active, updateSlide],
  );

  /** Reordena camadas: a ordem do array é a ordem de desenho (última = por cima). */
  const restack = useCallback(
    (id: string, where: "up" | "down" | "front" | "back") =>
      updateSlide(active, (s) => {
        const from = s.layers.findIndex((l) => l.id === id);
        const last = s.layers.length - 1;
        const to = where === "up" ? from + 1 : where === "down" ? from - 1 : where === "front" ? last : 0;
        return { ...s, layers: moveItem(s.layers, from, Math.max(0, Math.min(last, to))) };
      }),
    [active, updateSlide],
  );

  function addLayer(l: Layer) {
    if (slide.layers.length >= LIMITS.layers) {
      toast.error(`No máximo ${LIMITS.layers} elementos por slide.`);
      return false;
    }
    updateSlide(active, (s) => ({ ...s, layers: [...s.layers, l] }));
    setSelectedId(l.id);
    setEditingId(null);
    return true;
  }

  function duplicateLayer(l: Layer) {
    const copy = { ...l, id: newLayerId(), x: Math.min(1, l.x + 0.04), y: Math.min(1, l.y + 0.04) } as Layer;
    if (slide.layers.length >= LIMITS.layers) return toast.error(`No máximo ${LIMITS.layers} elementos por slide.`);
    updateSlide(active, (s) => {
      const i = s.layers.findIndex((x) => x.id === l.id);
      return { ...s, layers: [...s.layers.slice(0, i + 1), copy, ...s.layers.slice(i + 1)] };
    });
    setSelectedId(copy.id);
  }

  // Atalhos: desfazer/refazer, apagar, mover com as setas, Enter edita o texto, Esc solta a seleção.
  // Ignorados enquanto digita.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        travel(e.shiftKey ? redo : undo);
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        travel(redo);
      } else if (mod && e.key.toLowerCase() === "d" && layer) {
        e.preventDefault();
        duplicateLayer(layer);
      } else if (layer && e.key === "Escape") {
        setSelectedId(null);
      } else if (layer?.kind === "texto" && e.key === "Enter" && !layer.locked && !t?.closest("button, a, [role]")) {
        e.preventDefault();
        setEditingId(layer.id);
      } else if (layer && !layer.locked && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        removeLayer(layer.id);
      } else if (!layer && !mod && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !t?.closest("[role=radiogroup], [role=slider], [role=tablist], [role=menu]")) {
        // L21: sem elemento selecionado, as setas trocam de slide (como as setas ‹ › e as miniaturas).
        e.preventDefault();
        goTo(active + (e.key === "ArrowRight" ? 1 : -1));
      } else if (layer && !layer.locked && e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.05 : 0.01;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        updateLayer(
          layer.id,
          { x: Math.min(1, Math.max(0, layer.x + dx)), y: Math.min(1, Math.max(0, layer.y + dy)) },
          `nudge:${layer.id}`,
        );
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const error = validateSlides(draft.slides);
  const profileText = useProfileText(business);
  const guardText = [draft.caption, ...draft.slides.flatMap(slideTexts)].join(" ");
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  function goTo(i: number) {
    setActive(Math.max(0, Math.min(draft.slides.length - 1, i)));
    setSelectedId(null);
    setEditingId(null);
  }

  function addSlide() {
    if (draft.slides.length >= LIMITS.slides) return toast.error(`No máximo ${LIMITS.slides} slides.`);
    apply((d) => ({
      ...d,
      slides: renumberSlides([...d.slides.slice(0, active + 1), { ...duplicateSlide({ ...slide, layers: [] }) }, ...d.slides.slice(active + 1)]),
    }));
    goTo(active + 1);
  }

  function duplicate() {
    if (draft.slides.length >= LIMITS.slides) return toast.error(`No máximo ${LIMITS.slides} slides.`);
    apply((d) => ({ ...d, slides: renumberSlides([...d.slides.slice(0, active + 1), duplicateSlide(slide), ...d.slides.slice(active + 1)]) }));
    goTo(active + 1);
  }

  function removeSlide() {
    if (draft.slides.length <= 1) return toast.error("O post precisa de pelo menos 1 slide.");
    apply((d) => ({ ...d, slides: renumberSlides(d.slides.filter((_, i) => i !== active)) }));
    goTo(Math.max(0, active - 1));
  }

  function reorder(from: number, to: number) {
    if (to < 0 || to >= draft.slides.length) return;
    apply((d) => ({ ...d, slides: renumberSlides(moveItem(d.slides, from, to)) }));
    setActive(to);
  }

  function addText() {
    const texts = slide.layers.filter((l) => l.kind === "texto").length;
    addLayer(textLayer("Seu texto aqui", { y: Math.min(0.85, 0.3 + 0.08 * texts), size: 0.06 }));
  }

  async function save() {
    if (error) return toast.error(error);
    setBusy("save");
    try {
      const slides = normalizeSlides(draft.slides).map((s) => {
        const out = { ...s };
        delete out.publicPath;
        if (!out.mediaId) delete out.mediaId;
        return out;
      });
      await saveSlides({
        postId: post._id,
        // Ids de mídia vêm da biblioteca (Id<"media">); o servidor confere que são deste negócio.
        slides: slides as NonNullable<Doc<"posts">["slides"]>,
        aspect: draft.aspect,
        caption: draft.caption,
        hashtags: parseHashtags(draft.hashtags),
      });
      toast.success("Edição salva. Revise e aprove no card do post.");
      onDone();
    } catch (e) {
      toast.error(errorMessage(e, "Não consegui salvar a edição agora. Tente de novo."));
    } finally {
      setBusy(null);
    }
  }

  async function exportSlides(indexes: number[]) {
    setBusy("export");
    try {
      for (const [n, i] of indexes.entries()) {
        const blob = await renderSlide(draft.slides[i], draft.aspect, resolve);
        downloadBlob(blob, `${slug(post.title)}-${String(i + 1).padStart(2, "0")}.png`);
        // Navegadores bloqueiam rajadas de downloads; um respiro entre arquivos evita isso.
        if (n < indexes.length - 1) await pause(400);
      }
      toast.success(indexes.length > 1 ? `${indexes.length} PNGs baixados` : "PNG baixado");
    } catch {
      toast.error("Não consegui exportar os slides. Tente de novo.");
    } finally {
      setBusy(null);
    }
  }

  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));
  // L23: no computador os estilos vão para a coluna da direita; o slide e as miniaturas cabem sem rolar.
  const looks = (
    <LookPicker
      slides={draft.slides}
      aspect={draft.aspect}
      resolve={resolve}
      value={slidesLook(draft.slides)}
      brand={post.look?.brand}
      reason={post.look?.by === "nina" && post.look.id === slidesLook(draft.slides) ? `${say("A Nina escolheu")}: ${post.look.reason}` : undefined}
      accent={accentOf(draft.slides)}
      onChange={(id) => apply((d) => ({ ...d, slides: restyleSlides(d.slides, id, { brand: post.look?.brand, aspect: d.aspect, accent: accentOf(d.slides) }) }))}
    />
  );
  const themes = (
    <ThemePicker
      businessId={post.businessId}
      slides={draft.slides}
      aspect={draft.aspect}
      resolve={resolve}
      brand={post.look?.brand}
      onChange={(slides) => apply((d) => ({ ...d, slides }))}
    />
  );
  const mudar = (a: Aparencia) => {
    const r = mudarAparencia(draft.slides, a, { aspect: draft.aspect, brand: post.look?.brand, arte: post.look?.arte, accent: accentOf(draft.slides) });
    if ("erro" in r) return void toast.message(`${r.erro.charAt(0).toUpperCase()}${r.erro.slice(1)}.`);
    setSelectedId(null);
    setEditingId(null);
    apply((d) => ({ ...d, slides: r.slides }));
  };
  const full = slide.layers.length >= LIMITS.layers;

  return (
    <div className="flex h-full min-h-0 flex-col" data-slide-editor="" data-escape-local={selectedId || editingId ? "" : undefined}>
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 pr-12">
        <div className="mr-auto min-w-0">
          <h2 className="font-display truncate text-lg leading-tight">Editar: {post.title}</h2>
          <p className="text-muted-foreground text-xs">Só fotos e vídeos reais da sua biblioteca. Nada sai sem você aprovar.</p>
        </div>
        <Button size="icon-sm" variant="ghost" className={TAP} aria-label="Desfazer (Ctrl+Z)" disabled={!canUndo} onClick={() => travel(undo)}>
          <Undo2 />
        </Button>
        <Button size="icon-sm" variant="ghost" className={TAP} aria-label="Refazer (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => travel(redo)}>
          <Redo2 />
        </Button>
        <Button size="sm" className={cn("bg-basil hover:bg-basil/90 text-white", TAP)} disabled={busy !== null} onClick={save}>
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Salvar
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[1fr_360px] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 p-4 lg:overflow-y-auto lg:[--slide-chrome:470px]">
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Proporção">
            {(Object.keys(ASPECTS) as Aspect[]).map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={draft.aspect === a}
                onClick={() =>
                  apply((d) => {
                    // Com estilo, a cena se reorganiza para a proporção nova (no 9:16 a capa 4:5 fica centrada).
                    const look = slidesLook(d.slides);
                    return {
                      ...d,
                      aspect: a,
                      slides: look === "classico" ? d.slides : restyleSlides(d.slides, look, { brand: post.look?.brand, aspect: a, accent: accentOf(d.slides) }),
                    };
                  })
                }
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs",
                  TAP,
                  draft.aspect === a ? "bg-foreground text-background" : "hover:bg-muted",
                )}
              >
                {ASPECTS[a].label}
              </button>
            ))}
            <span className="text-muted-foreground ml-auto text-xs">
              Slide {active + 1}/{draft.slides.length}
            </span>
          </div>

          {!wide && themes}
          {!wide && looks}

          <div className="flex flex-wrap justify-center gap-1.5" role="toolbar" aria-label="Adicionar ao slide">
            <Button size="sm" variant="outline" className={TAP} onClick={addText} disabled={full}>
              <Type /> Texto
            </Button>
            <Button size="sm" variant="outline" className={TAP} onClick={() => togglePanel("forma")} aria-expanded={panel === "forma"} disabled={full}>
              <Shapes /> Forma
            </Button>
            <Button
              size="sm"
              variant="outline"
              className={TAP}
              onClick={() => togglePanel("figurinha")}
              aria-expanded={panel === "figurinha"}
              disabled={full}
            >
              <Sticker /> Figurinha
            </Button>
            <Button size="sm" variant="outline" className={TAP} onClick={() => togglePanel("imagem")} aria-expanded={panel === "imagem"} disabled={full}>
              <ImagePlus /> Imagem
            </Button>
            <Button size="sm" variant="outline" className={TAP} onClick={() => togglePanel("fundo")} aria-expanded={panel === "fundo"}>
              <ImageIcon /> Trocar fundo
            </Button>
          </div>

          {panel === "forma" && (
            <div className="flex flex-wrap justify-center gap-1.5 rounded-lg border p-2" role="menu" aria-label="Formas">
              {SHAPES.map((s) => {
                const Icon = SHAPE_ICONS[s.value];
                return (
                  <Button
                    key={s.value}
                    role="menuitem"
                    size="sm"
                    variant="ghost"
                    className={TAP}
                    onClick={() => addLayer(shapeLayer(s.value)) && setPanel(null)}
                  >
                    <Icon /> {s.label}
                  </Button>
                );
              })}
            </div>
          )}

          {panel === "figurinha" && (
            <div className="grid grid-cols-8 gap-1 rounded-lg border p-2" role="menu" aria-label="Figurinhas">
              {STICKERS.map((emoji) => (
                <button
                  key={emoji}
                  role="menuitem"
                  aria-label={`Figurinha ${emoji}`}
                  onClick={() => addLayer(stickerLayer(emoji)) && setPanel(null)}
                  className="hover:bg-muted flex min-h-11 items-center justify-center rounded-md text-2xl"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {panel === "imagem" && (
            <MediaPicker
              media={media}
              onlyImages
              title="Escolha uma foto para colocar por cima (ex.: outro produto)"
              onPick={(m) => {
                const H = ASPECTS[draft.aspect].h / ASPECTS[draft.aspect].w;
                // Caixa quadrada na tela: h é fração da altura do slide.
                if (addLayer(imageLayer(m._id, { w: 0.42, h: 0.42 / H }))) setPanel(null);
              }}
            />
          )}

          {panel === "fundo" && (
            <SlideAiSwap
              businessId={post.businessId}
              mediaId={slide.mediaId}
              theme={post.title}
              onUse={(id, from) => {
                const slides = latest.current.slides;
                const at = !from || slides[active]?.mediaId === from ? active : slides.findIndex((s) => s.mediaId === from);
                if (at < 0) {
                  toast.message("A foto desse slide mudou enquanto eu trabalhava: a versão nova ficou na biblioteca.");
                  setPanel(null);
                  return;
                }
                updateSlide(at, (s) => {
                  const next: Slide = { ...s, mediaId: id };
                  delete next.publicPath;
                  delete next.frameAt;
                  return next;
                });
                setPanel(null);
              }}
            />
          )}
          {panel === "fundo" && (
            <MediaPicker
              media={media}
              selected={slide.mediaId}
              onPick={(m) => {
                const scene = m.kind === "video" ? (m.scenes?.slice().sort((a, b) => b.score - a.score)[0]?.start ?? 0.5) : undefined;
                updateSlide(active, (s) => {
                  const next: Slide = { ...s, mediaId: m._id };
                  delete next.publicPath;
                  if (scene === undefined) delete next.frameAt;
                  else next.frameAt = scene;
                  return next;
                });
                setPanel(null);
              }}
            />
          )}

          <div className="lg:order-2">
          <SlideCanvas
            slide={slide}
            aspect={draft.aspect}
            resolve={resolve}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              if (id !== editingId) setEditingId(null);
            }}
            onLayerChange={updateLayer}
            editingId={editingId}
            onEditText={(id) => {
              setEditingId(id);
              if (id) setSelectedId(id);
            }}
          />
          </div>

          <div className="flex flex-wrap justify-center gap-2 lg:order-2">
            <Button size="sm" variant="ghost" className={TAP} disabled={busy !== null} onClick={() => exportSlides([active])}>
              {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />} PNG
            </Button>
            <Button size="sm" variant="ghost" className={TAP} disabled={busy !== null} onClick={() => exportSlides(draft.slides.map((_, i) => i))}>
              <Download /> Baixar tudo
            </Button>
          </div>

          {/* L23: no computador as miniaturas vêm antes do slide (acima da dobra em 1440x900). */}
          <div className="lg:order-1">
          <SlideStrip slides={draft.slides} aspect={draft.aspect} active={active} resolve={resolve} onSelect={goTo} onReorder={reorder} />
          <div className="flex flex-wrap justify-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              className={TAP}
              aria-label="Slide anterior"
              disabled={active === 0}
              onClick={() => goTo(active - 1)}
            >
              <ArrowLeft />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={TAP}
              aria-label="Próximo slide"
              disabled={active === draft.slides.length - 1}
              onClick={() => goTo(active + 1)}
            >
              <ArrowRight />
            </Button>
            <Button size="sm" variant="ghost" className={TAP} onClick={addSlide} disabled={draft.slides.length >= LIMITS.slides}>
              <Plus /> Slide
            </Button>
            <Button size="sm" variant="ghost" className={TAP} onClick={duplicate} disabled={draft.slides.length >= LIMITS.slides}>
              <Copy /> Duplicar
            </Button>
            <Button size="sm" variant="ghost" className={TAP} onClick={removeSlide} disabled={draft.slides.length <= 1}>
              <Trash2 /> Remover
            </Button>
          </div>
          </div>
        </section>

        <aside className="space-y-4 border-t p-4 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <VisualRapido onPick={mudar} />
          {wide && themes}
          {wide && looks}
          {layer ? (
            <div className="space-y-3 rounded-lg border p-3" aria-label={`Selecionado: ${layerLabel(layer)}`}>
              <LayerActions
                layer={layer}
                index={slide.layers.indexOf(layer)}
                count={slide.layers.length}
                onRestack={(where) => restack(layer.id, where)}
                onDuplicate={() => duplicateLayer(layer)}
                onLock={() => updateLayer(layer.id, { locked: layer.locked ? undefined : true })}
                onRemove={() => removeLayer(layer.id)}
              />
              <fieldset disabled={layer.locked} className="space-y-3 disabled:opacity-60">
                {layer.kind === "texto" && <Destacar slide={slide} layer={layer} house={houseColors(slide)} onChange={(patch) => updateLayer(layer.id, patch)} />}
                {layer.kind === "texto" && <TextPanel layer={layer} house={houseColors(slide)} onChange={(patch, key) => updateLayer(layer.id, patch, key)} />}
                {layer.kind === "forma" && <ShapePanel layer={layer} house={houseColors(slide)} onChange={(patch, key) => updateLayer(layer.id, patch, key)} />}
                {layer.kind === "imagem" && <ImagePanel layer={layer} onChange={(patch, key) => updateLayer(layer.id, patch, key)} />}
                {layer.kind === "figurinha" && <StickerPanel layer={layer} onChange={(patch, key) => updateLayer(layer.id, patch, key)} />}
                <RangeField
                  label="Girar"
                  min={0}
                  max={359}
                  step={1}
                  value={layer.rotation ?? 0}
                  format={(v) => `${Math.round(v)}°`}
                  onChange={(rotation) => updateLayer(layer.id, { rotation }, `rot:${layer.id}`)}
                />
              </fieldset>
            </div>
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">
              Toque num elemento do slide para editar. Arraste para mover (ele encosta no centro), use as alças para redimensionar e a de cima
              para girar. Duplo toque num texto edita no lugar.
            </p>
          )}

          <LayerList layers={slide.layers} selectedId={selectedId} onSelect={setSelectedId} />

          <label className="block text-xs font-medium" htmlFor="editor-caption">
            Legenda
          </label>
          <textarea
            id="editor-caption"
            value={draft.caption}
            maxLength={LIMITS.caption}
            onChange={(e) => apply((d) => ({ ...d, caption: e.target.value }), "caption")}
            rows={6}
            className="bg-background focus-visible:ring-ring/40 -mt-3 w-full rounded-lg border p-2.5 text-sm outline-none focus-visible:ring-2"
          />
          <label className="block text-xs font-medium" htmlFor="editor-hashtags">
            Hashtags
          </label>
          <input
            id="editor-hashtags"
            value={draft.hashtags}
            onChange={(e) => apply((d) => ({ ...d, hashtags: e.target.value }), "hashtags")}
            placeholder="#seubairro #suacidade"
            className="bg-background focus-visible:ring-ring/40 -mt-3 w-full rounded-lg border p-2.5 text-sm outline-none focus-visible:ring-2"
          />
          <GuardChips text={guardText} profileText={profileText} />
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function SlideStrip({
  slides,
  aspect,
  active,
  resolve,
  onSelect,
  onReorder,
}: {
  slides: Slide[];
  aspect: Aspect;
  active: number;
  resolve: ResolveMedia;
  onSelect: (i: number) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const dragFrom = useRef<number | null>(null);
  return (
    <ol className="flex shrink-0 gap-2 overflow-x-auto p-1.5" aria-label="Slides (arraste para reordenar)">
      {slides.map((s, i) => (
        <li
          key={i}
          draggable
          onDragStart={() => (dragFrom.current = i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (dragFrom.current !== null) onReorder(dragFrom.current, i);
            dragFrom.current = null;
          }}
          className="shrink-0"
        >
          <button
            onClick={() => onSelect(i)}
            aria-label={`Slide ${i + 1}`}
            aria-current={i === active}
            className={cn(
              "relative block w-16 overflow-hidden rounded-md ring-offset-2",
              i === active ? "ring-2 ring-ember" : "opacity-80 hover:opacity-100",
            )}
          >
            <SlideThumb slide={s} aspect={aspect} resolve={resolve} />
            <span className="absolute top-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] text-white">{i + 1}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Lista DOM das camadas (de cima para baixo): seleção pelo teclado/leitor de tela, já que o canvas é opaco. */
function LayerList({ layers, selectedId, onSelect }: { layers: Layer[]; selectedId: string | null; onSelect: (id: string) => void }) {
  if (!layers.length) return null;
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium">Camadas (a de cima fica na frente)</p>
      <ul className="space-y-1" aria-label="Camadas do slide">
        {layers
          .map((l, i) => ({ l, i }))
          .reverse()
          .map(({ l }) => (
            <li key={l.id}>
              <button
                onClick={() => onSelect(l.id)}
                aria-pressed={l.id === selectedId}
                className={cn(
                  "flex w-full min-h-9 items-center gap-2 rounded-md border px-2 py-1 text-left text-xs max-sm:min-h-11",
                  l.id === selectedId ? "border-ember bg-ember/10" : "hover:bg-muted",
                )}
              >
                <span className="truncate">{layerLabel(l)}</span>
                {l.locked && <Lock className="ml-auto size-3.5 shrink-0" aria-label="travada" />}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

function IconAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button size="icon-sm" variant="ghost" className={TAP} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  );
}

function LayerActions({
  layer,
  index,
  count,
  onRestack,
  onDuplicate,
  onLock,
  onRemove,
}: {
  layer: Layer;
  index: number;
  count: number;
  onRestack: (where: "up" | "down" | "front" | "back") => void;
  onDuplicate: () => void;
  onLock: () => void;
  onRemove: () => void;
}) {
  const top = index === count - 1;
  const bottom = index === 0;
  return (
    <div className="flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="Camada">
      <span className="mr-auto truncate text-xs font-medium">{layerLabel(layer)}</span>
      <IconAction label="Subir uma camada" onClick={() => onRestack("up")} disabled={top}>
        <ChevronUp />
      </IconAction>
      <IconAction label="Descer uma camada" onClick={() => onRestack("down")} disabled={bottom}>
        <ChevronDown />
      </IconAction>
      <IconAction label="Trazer para a frente" onClick={() => onRestack("front")} disabled={top}>
        <BringToFront />
      </IconAction>
      <IconAction label="Enviar para trás" onClick={() => onRestack("back")} disabled={bottom}>
        <SendToBack />
      </IconAction>
      <IconAction label="Duplicar (Ctrl+D)" onClick={onDuplicate}>
        <Copy />
      </IconAction>
      <IconAction label={layer.locked ? "Destravar" : "Travar posição"} onClick={onLock}>
        {layer.locked ? <Lock /> : <LockOpen />}
      </IconAction>
      <IconAction label="Apagar (Delete)" onClick={onRemove}>
        <Trash2 className="text-destructive" />
      </IconAction>
    </div>
  );
}

function RangeField({
  label,
  min,
  max,
  step,
  value,
  onChange,
  format,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <label className="flex items-center gap-2 text-xs max-sm:min-h-11">
      <span className="w-16 shrink-0">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="accent-ember flex-1"
      />
      {format && <span className="text-muted-foreground w-10 text-right tabular-nums">{format(value)}</span>}
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Cor principal do tema da casa gravado nos slides (vira o destaque dos estilos). */
const accentOf = (slides: Slide[]) => slides[0]?.theme?.colors.primary?.toLowerCase();

type Swatch = { value: string; name: string };
/** Cores da casa (tema do slide) para os seletores de cor, antes da paleta padrão. */
function houseColors(slide: Slide): Swatch[] {
  const c = slide.theme?.colors;
  if (!c) return [];
  const named: Array<[string | undefined, string]> = [
    [c.primary, "Principal da casa"],
    [c.secondary, "Secundária da casa"],
    [c.accent, "Destaque da casa"],
    [c.background, "Fundo da casa"],
    [c.text, "Texto da casa"],
  ];
  const out: Swatch[] = [];
  for (const [v, name] of named) if (v && !out.some((s) => s.value === v.toLowerCase())) out.push({ value: v.toLowerCase(), name });
  return out;
}
const withHouse = (house: Swatch[], base: Swatch[]) => [...house, ...base.filter((b) => !house.some((h) => h.value === b.value.toLowerCase()))];

const VISUAIS: Array<[Aparencia, string]> = [
  ["letra_maior", "Letra maior"],
  ["letra_menor", "Letra menor"],
  ["outra_fonte", "Trocar a letra"],
  ["fundo_claro", "Fundo mais claro"],
  ["fundo_escuro", "Fundo mais escuro"],
  ["mais_colorido", "Mais colorido"],
  ["cores_da_casa", "Voltar ao normal"],
];
/** Mudanças que valem para todos os slides de uma vez, com as palavras que o dono usaria. */
function VisualRapido({ onPick }: { onPick: (a: Aparencia) => void }) {
  return (
    <section aria-labelledby="visual-rapido" className="space-y-2">
      <h3 id="visual-rapido" className="text-xs font-medium">
        Mudar todos os slides
      </h3>
      <div className="flex flex-wrap gap-1.5">
        {VISUAIS.map(([a, nome]) => (
          <button key={a} type="button" onClick={() => onPick(a)} className={cn("hover:bg-muted rounded-md border px-2.5 py-1.5 text-xs", TAP)}>
            {nome}
          </button>
        ))}
      </div>
    </section>
  );
}

const JEITOS: Array<[ModoRealce, string]> = [
  ["cor", "Outra cor"],
  ["marca", "Marca-texto"],
  ["sublinha", "Sublinhar"],
  ["circula", "Circular"],
  ["placa", "Com fundo"],
  ["maior", "Maior"],
  ["enfase", "Outra letra"],
];
/** Toque na palavra para destacar; depois, a cor e o jeito. */
function Destacar({ slide, layer, house, onChange }: { slide: Slide; layer: TextLayer; house: Swatch[]; onChange: (patch: LayerPatch) => void }) {
  const palavras = palavrasDe(layer.text);
  if (palavras.length < 2 || layer.anel) return null;
  const mapa = realcePorPalavra(palavras, layer.realces);
  const primeiro = layer.realces?.[0];
  const todos = (patch: { modo?: ModoRealce; cor?: string }) => onChange({ realces: layer.realces?.map((r) => ({ ...r, ...patch })), realcesDoDono: true });
  const { cor: fundo, foto } = fundoDoTexto(slide, layer);
  const automatica = resolverRealce({ trecho: "", modo: "cor" }, { fundo, foto, tinta: layer.color.slice(0, 7), marca: slide.arte?.cor ?? slide.theme?.colors.primary }).cor;
  const cores = withHouse(house, [
    { value: "#ffd21f", name: "Amarelo" },
    { value: "#f26b1d", name: "Laranja" },
    { value: "#d7263d", name: "Vermelho" },
    { value: "#ec4f8f", name: "Rosa" },
    { value: "#1f5fd0", name: "Azul" },
    { value: "#1f8a4c", name: "Verde" },
  ]);
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">Toque na palavra que você quer destacar</p>
      <div className="flex flex-wrap gap-1.5">
        {palavras.map((p, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={mapa[i] >= 0}
            onClick={() => {
              const r = tocarPalavra(layer, i);
              if ("erro" in r) return void toast.message(r.erro);
              onChange({ realces: r.realces, realcesDoDono: true });
            }}
            className={cn("rounded-md border px-2.5 py-1.5 text-sm", TAP, mapa[i] >= 0 ? "bg-foreground text-background" : "hover:bg-muted")}
          >
            {p}
          </button>
        ))}
      </div>
      {primeiro && (
        <>
          <Swatches label="Cor do destaque" colors={[{ value: automatica, name: "Cor automática" }, ...cores.filter((c) => c.value !== automatica)]} value={primeiro.cor ?? automatica} onPick={(cor) => todos({ cor: cor === automatica ? undefined : cor })} />
          <div role="radiogroup" aria-label="Jeito do destaque" className="flex flex-wrap gap-1.5">
            {JEITOS.map(([modo, nome]) => (
              <button
                key={modo}
                type="button"
                role="radio"
                aria-checked={primeiro.modo === modo}
                onClick={() => todos({ modo })}
                className={cn("rounded-md border px-2.5 py-1.5 text-xs", TAP, primeiro.modo === modo ? "bg-foreground text-background" : "hover:bg-muted")}
              >
                {nome}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => onChange({ realces: undefined, realcesDoDono: true })} className={cn("hover:bg-muted rounded-md border px-2.5 py-1.5 text-xs", TAP)}>
            Tirar o destaque
          </button>
        </>
      )}
    </div>
  );
}

function TextPanel({ layer, house, onChange }: { layer: TextLayer; house: Swatch[]; onChange: (patch: LayerPatch, key?: string) => void }) {
  return (
    <>
      <div className="flex items-center justify-between">
        <label htmlFor="layer-text" className="text-xs font-medium">
          Texto
        </label>
        <span className="text-muted-foreground text-[11px] tabular-nums">
          {layer.text.length}/{LIMITS.text}
        </span>
      </div>
      <textarea
        id="layer-text"
        value={layer.text}
        maxLength={LIMITS.text}
        rows={2}
        onChange={(e) => onChange({ text: e.target.value }, `text:${layer.id}`)}
        className="bg-background focus-visible:ring-ring/40 -mt-2 w-full rounded-lg border p-2 text-sm outline-none focus-visible:ring-2"
      />
      <RangeField
        label="Tamanho"
        min={SIZE_RANGE.min}
        max={layer.estilo ? 0.42 : SIZE_RANGE.max}
        step={0.002}
        value={layer.size}
        // Na direção de arte a letra enche a caixa: os dois crescem juntos.
        onChange={(size) => onChange(layer.estilo ? { size, estilo: { ...layer.estilo, h: Math.min(0.9, (layer.estilo.h * size) / layer.size) } } : { size }, `size:${layer.id}`)}
      />
      {!layer.estilo && <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["sans", "Inter", "font-sans"],
            ["display", "Fraunces", "font-display"],
          ] as const
        ).map(([font, label, cls]) => (
          <button
            key={font}
            onClick={() => onChange({ font: font === "sans" ? undefined : font })}
            aria-pressed={(layer.font ?? "sans") === font}
            className={cn(
              "rounded-md border px-2 py-1 text-xs",
              cls,
              TAP,
              (layer.font ?? "sans") === font ? "bg-foreground text-background" : "hover:bg-muted",
            )}
          >
            {label}
          </button>
        ))}
        <span className="bg-border mx-1 h-5 w-px" />
        {(
          [
            [500, "Médio"],
            [700, "Negrito"],
            [800, "Extra"],
          ] as const
        ).map(([w, label]) => (
          <button
            key={w}
            onClick={() => onChange({ weight: w })}
            aria-pressed={layer.weight === w}
            className={cn("rounded-md border px-2 py-1 text-xs", TAP, layer.weight === w ? "bg-foreground text-background" : "hover:bg-muted")}
            style={{ fontWeight: w }}
          >
            {label}
          </button>
        ))}
      </div>}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["left", AlignLeft, "Alinhar à esquerda"],
            ["center", AlignCenter, "Centralizar"],
            ["right", AlignRight, "Alinhar à direita"],
          ] as const
        ).map(([a, Icon, label]) => (
          <button
            key={a}
            onClick={() => onChange({ align: a })}
            aria-pressed={layer.align === a}
            aria-label={label}
            className={cn("rounded-md border p-1.5", TAP, layer.align === a ? "bg-foreground text-background" : "hover:bg-muted")}
          >
            <Icon className="mx-auto size-3.5" />
          </button>
        ))}
      </div>
      <Swatches
        label="Cor do texto"
        colors={withHouse(house, PALETTE.map((p) => ({ value: p.value, name: p.name })))}
        value={layer.color}
        onPick={(color) => onChange({ color })}
      />
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 text-xs max-sm:min-h-11">
          <input
            type="checkbox"
            checked={Boolean(layer.bgColor)}
            onChange={(e) => onChange({ bgColor: e.target.checked ? PILL_COLORS[0] : undefined })}
            className="accent-ember"
          />
          Fundo atrás do texto (melhora a leitura)
        </label>
        {layer.bgColor && (
          <Swatches
            label="Cor do fundo"
            colors={PILL_COLORS.map((c, i) => ({ value: c, name: ["Café", "Papel", "Brasa", "Manjericão"][i] }))}
            value={layer.bgColor}
            onPick={(bgColor) => onChange({ bgColor })}
          />
        )}
      </div>
    </>
  );
}

function ShapePanel({ layer, house, onChange }: { layer: ShapeLayer; house: Swatch[]; onChange: (patch: LayerPatch, key?: string) => void }) {
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Forma">
        {SHAPES.map((s) => {
          const Icon = SHAPE_ICONS[s.value];
          return (
            <button
              key={s.value}
              role="radio"
              aria-checked={layer.shape === s.value}
              onClick={() => onChange({ shape: s.value })}
              className={cn(
                "flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
                TAP,
                layer.shape === s.value ? "bg-foreground text-background" : "hover:bg-muted",
              )}
            >
              <Icon className="size-3.5" /> {s.label}
            </button>
          );
        })}
      </div>
      <Swatches
        label="Cor"
        colors={withHouse(
          house,
          SHAPE_COLORS.map((c) => ({ value: c, name: PALETTE.find((p) => p.value === c)?.name ?? (c === "#000000" ? "Preto" : c) })),
        )}
        value={layer.fill}
        onPick={(fill) => onChange({ fill })}
      />
      <RangeField
        label="Opacidade"
        min={0.1}
        max={1}
        step={0.05}
        value={layer.opacity ?? 1}
        format={pct}
        onChange={(opacity) => onChange({ opacity: opacity >= 1 ? undefined : opacity }, `op:${layer.id}`)}
      />
      {layer.shape === "retangulo" && (
        <RangeField
          label="Cantos"
          min={RADIUS_RANGE.min}
          max={RADIUS_RANGE.max}
          step={0.01}
          value={layer.radius ?? 0}
          format={pct}
          onChange={(radius) => onChange({ radius }, `rad:${layer.id}`)}
        />
      )}
    </>
  );
}

function ImagePanel({ layer, onChange }: { layer: ImageLayer; onChange: (patch: LayerPatch, key?: string) => void }) {
  return (
    <RangeField
      label="Cantos"
      min={RADIUS_RANGE.min}
      max={RADIUS_RANGE.max}
      step={0.01}
      value={layer.radius ?? 0}
      format={pct}
      onChange={(radius) => onChange({ radius }, `rad:${layer.id}`)}
    />
  );
}

function StickerPanel({ layer, onChange }: { layer: StickerLayer; onChange: (patch: LayerPatch, key?: string) => void }) {
  return (
    <>
      <RangeField
        label="Tamanho"
        min={STICKER_RANGE.min}
        max={STICKER_RANGE.max}
        step={0.005}
        value={layer.size}
        format={pct}
        onChange={(size) => onChange({ size }, `size:${layer.id}`)}
      />
      <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Trocar figurinha">
        {STICKERS.map((emoji) => (
          <button
            key={emoji}
            role="radio"
            aria-checked={layer.emoji === emoji}
            aria-label={`Figurinha ${emoji}`}
            onClick={() => onChange({ emoji })}
            className={cn("flex min-h-9 items-center justify-center rounded-md text-xl max-sm:min-h-11", layer.emoji === emoji ? "bg-ember/15 ring-ember ring-1" : "hover:bg-muted")}
          >
            {emoji}
          </button>
        ))}
      </div>
    </>
  );
}

function Swatches({
  label,
  colors,
  value,
  onPick,
}: {
  label: string;
  colors: Array<{ value: string; name: string }>;
  value: string;
  onPick: (color: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="text-muted-foreground mr-1 text-xs">{label}</span>
      {colors.map((c) => (
        <button
          key={c.value}
          role="radio"
          aria-checked={value === c.value}
          aria-label={c.name}
          title={c.name}
          onClick={() => onPick(c.value)}
          className={cn("size-6 rounded-full border shadow-xs max-sm:size-9", value === c.value && "ring-ember ring-2 ring-offset-1")}
          style={{ background: c.value }}
        />
      ))}
    </div>
  );
}
