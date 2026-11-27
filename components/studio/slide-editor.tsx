"use client";

import { useMutation, useQuery } from "convex/react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  ImageIcon,
  Loader2,
  Plus,
  Redo2,
  Save,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { getAdminToken } from "@/lib/admin-token";
import { errorMessage } from "@/lib/errors";
import {
  ASPECTS,
  deriveSlides,
  duplicateSlide,
  historyOf,
  LIMITS,
  moveItem,
  PALETTE,
  parseHashtags,
  PILL_COLORS,
  pushHistory,
  redo,
  replacePresent,
  SIZE_RANGE,
  textLayer,
  undo,
  validateSlides,
  type Aspect,
  type History,
  type Slide,
  type TextLayer,
} from "@/convex/lib/slides";
import { cn } from "@/lib/utils";
import { GuardChips } from "./guard-chips";
import { MediaPicker } from "./media-picker";
import { downloadBlob, pause, renderSlide, type MediaSource } from "./render-slide";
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
  takes: Array<{ mediaId: Id<"media">; start: number; end: number; overlay: string; url: string | null; kind: "image" | "video" }>;
};

type Draft = { aspect: Aspect; slides: Slide[]; caption: string; hashtags: string };

const COALESCE_MS = 1200;


const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "post";

function initialDraft(post: EditablePost): Draft {
  const derived = post.slides?.length ? { slides: post.slides, aspect: post.aspect ?? "4:5" } : deriveSlides(post);
  return { aspect: post.aspect ?? derived.aspect, slides: derived.slides, caption: post.caption, hashtags: post.hashtags.join(" ") };
}

/** Remove a chave em vez de gravar undefined (o Convex não aceita undefined aninhado). */
function patchLayer(layer: TextLayer, patch: Partial<TextLayer>): TextLayer {
  const next = { ...layer, ...patch };
  if ("bgColor" in patch && patch.bgColor === undefined) delete next.bgColor;
  return next;
}

export function SlideEditor({ post, business, onDone }: { post: EditablePost; business: Doc<"businesses">; onDone: () => void }) {
  const media = useQuery(api.media.list, { businessId: post.businessId });
  const saveSlides = useMutation(api.posts.saveSlides);
  const [history, setHistory] = useState<History<Draft>>(() => historyOf(initialDraft(post)));
  const [rawActive, setActive] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<null | "save" | "export">(null);
  const last = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const draft = history.present;
  // Desfazer pode remover o slide aberto: o índice sempre cabe na lista atual.
  const active = Math.min(rawActive, draft.slides.length - 1);
  const slide = draft.slides[active];
  const layer = slide.layers.find((l) => l.id === selectedId) ?? null;

  const sources = useMemo(() => {
    const map = new Map<string, MediaSource>();
    for (const t of post.takes) map.set(t.mediaId, { url: t.url, kind: t.kind });
    for (const m of media ?? []) map.set(m._id, { url: m.url, kind: m.kind });
    return map;
  }, [media, post.takes]);
  const sourceOf = (s: Slide) => (s.mediaId ? sources.get(s.mediaId) : undefined);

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
    setHistory(fn);
  }, []);

  const updateSlide = useCallback(
    (index: number, fn: (s: Slide) => Slide, key?: string) =>
      apply((d) => ({ ...d, slides: d.slides.map((s, i) => (i === index ? fn(s) : s)) }), key),
    [apply],
  );

  const updateLayer = useCallback(
    (id: string, patch: Partial<TextLayer>, key?: string) =>
      updateSlide(active, (s) => ({ ...s, layers: s.layers.map((l) => (l.id === id ? patchLayer(l, patch) : l)) }), key),
    [active, updateSlide],
  );

  const removeLayer = useCallback(
    (id: string) => {
      updateSlide(active, (s) => ({ ...s, layers: s.layers.filter((l) => l.id !== id) }));
      setSelectedId(null);
    },
    [active, updateSlide],
  );

  // Atalhos mínimos: desfazer/refazer, apagar texto, mover com as setas. Ignorados enquanto digita.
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
      } else if (layer && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        removeLayer(layer.id);
      } else if (layer && e.key.startsWith("Arrow")) {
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
  }, [layer, removeLayer, travel, updateLayer]);

  const error = validateSlides(draft.slides);
  const profileText = useProfileText(business);
  const guardText = [draft.caption, ...draft.slides.flatMap((s) => s.layers.map((l) => l.text))].join(" ");
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  function goTo(i: number) {
    setActive(Math.max(0, Math.min(draft.slides.length - 1, i)));
    setSelectedId(null);
  }

  function addSlide() {
    if (draft.slides.length >= LIMITS.slides) return toast.error(`No máximo ${LIMITS.slides} slides.`);
    apply((d) => ({ ...d, slides: [...d.slides.slice(0, active + 1), { ...duplicateSlide({ ...slide, layers: [] }) }, ...d.slides.slice(active + 1)] }));
    goTo(active + 1);
  }

  function duplicate() {
    if (draft.slides.length >= LIMITS.slides) return toast.error(`No máximo ${LIMITS.slides} slides.`);
    apply((d) => ({ ...d, slides: [...d.slides.slice(0, active + 1), duplicateSlide(slide), ...d.slides.slice(active + 1)] }));
    goTo(active + 1);
  }

  function removeSlide() {
    if (draft.slides.length <= 1) return toast.error("O post precisa de pelo menos 1 slide.");
    apply((d) => ({ ...d, slides: d.slides.filter((_, i) => i !== active) }));
    goTo(Math.max(0, active - 1));
  }

  function reorder(from: number, to: number) {
    if (to < 0 || to >= draft.slides.length) return;
    apply((d) => ({ ...d, slides: moveItem(d.slides, from, to) }));
    setActive(to);
  }

  function addText() {
    if (slide.layers.length >= LIMITS.layers) return toast.error(`No máximo ${LIMITS.layers} textos por slide.`);
    const l = textLayer("Seu texto aqui", { y: 0.3 + 0.08 * slide.layers.length, size: 0.06 });
    updateSlide(active, (s) => ({ ...s, layers: [...s.layers, l] }));
    setSelectedId(l.id);
  }

  async function save() {
    if (error) return toast.error(error);
    setBusy("save");
    try {
      await saveSlides({
        postId: post._id,
        slides: draft.slides.map((s) => {
          const out = { ...s, mediaId: s.mediaId as Id<"media"> | undefined };
          delete out.publicPath;
          if (!out.mediaId) delete out.mediaId;
          return out;
        }),
        aspect: draft.aspect,
        caption: draft.caption,
        hashtags: parseHashtags(draft.hashtags),
        adminToken: getAdminToken(),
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
        const s = draft.slides[i];
        const blob = await renderSlide(s, draft.aspect, sourceOf(s));
        downloadBlob(blob, `${slug(post.title)}-${String(i + 1).padStart(2, "0")}.png`);
        // Navegadores bloqueiam rajadas de downloads; um respiro entre arquivos evita isso.
        if (n < indexes.length - 1) await pause(400);
      }
      toast.success(indexes.length > 1 ? `${indexes.length} PNGs baixados` : "PNG baixado");
    } catch (e) {
      toast.error(`Não consegui exportar: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 pr-12">
        <div className="mr-auto min-w-0">
          <h2 className="font-display truncate text-lg leading-tight">Editar: {post.title}</h2>
          <p className="text-muted-foreground text-xs">Só fotos e vídeos reais da sua biblioteca. Nada sai sem você aprovar.</p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Desfazer (Ctrl+Z)" disabled={!canUndo} onClick={() => travel(undo)}>
          <Undo2 />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Refazer (Ctrl+Shift+Z)" disabled={!canRedo} onClick={() => travel(redo)}>
          <Redo2 />
        </Button>
        <Button size="sm" className="bg-basil hover:bg-basil/90 text-white" disabled={busy !== null} onClick={save}>
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Salvar
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[1fr_360px] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col gap-3 p-4 lg:overflow-y-auto">
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Proporção">
            {(Object.keys(ASPECTS) as Aspect[]).map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={draft.aspect === a}
                onClick={() => apply((d) => ({ ...d, aspect: a }))}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs",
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

          <SlideCanvas
            slide={slide}
            aspect={draft.aspect}
            media={sourceOf(slide)}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onLayerChange={updateLayer}
          />

          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="outline" onClick={addText}>
              <Type /> Texto
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
              <ImageIcon /> Trocar foto
            </Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => exportSlides([active])}>
              {busy === "export" ? <Loader2 className="animate-spin" /> : <Download />} PNG
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() => exportSlides(draft.slides.map((_, i) => i))}
            >
              <Download /> Baixar tudo
            </Button>
          </div>

          {picking && (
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
                setPicking(false);
              }}
            />
          )}

          <SlideStrip
            slides={draft.slides}
            aspect={draft.aspect}
            active={active}
            sourceOf={sourceOf}
            onSelect={goTo}
            onReorder={reorder}
          />
          <div className="flex flex-wrap justify-center gap-1.5">
            <Button size="sm" variant="ghost" aria-label="Mover slide para a esquerda" disabled={active === 0} onClick={() => reorder(active, active - 1)}>
              <ArrowLeft />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Mover slide para a direita"
              disabled={active === draft.slides.length - 1}
              onClick={() => reorder(active, active + 1)}
            >
              <ArrowRight />
            </Button>
            <Button size="sm" variant="ghost" onClick={addSlide} disabled={draft.slides.length >= LIMITS.slides}>
              <Plus /> Slide
            </Button>
            <Button size="sm" variant="ghost" onClick={duplicate} disabled={draft.slides.length >= LIMITS.slides}>
              <Copy /> Duplicar
            </Button>
            <Button size="sm" variant="ghost" onClick={removeSlide} disabled={draft.slides.length <= 1}>
              <Trash2 /> Remover
            </Button>
          </div>
        </section>

        <aside className="space-y-4 border-t p-4 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          {layer ? (
            <LayerToolbar layer={layer} onChange={(patch, key) => updateLayer(layer.id, patch, key)} onRemove={() => removeLayer(layer.id)} />
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">
              Toque num texto do slide para editar tamanho, cor e alinhamento. Arraste para mover; ele encosta no centro sozinho.
            </p>
          )}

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
            placeholder="#smash #curitiba"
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

/** Mesmo texto de perfil que a Nina usa na trava anti-promessa (objetivo, canais e ofertas cadastradas). */
function useProfileText(business: Doc<"businesses">): string {
  const knowledge = useQuery(api.knowledge.list, { businessId: business._id });
  return `${business.goal} ${JSON.stringify(business.ctas)} ${(knowledge ?? [])
    .filter((k) => k.kind === "oferta")
    .map((k) => k.text)
    .join(" ")}`;
}

function SlideStrip({
  slides,
  aspect,
  active,
  sourceOf,
  onSelect,
  onReorder,
}: {
  slides: Slide[];
  aspect: Aspect;
  active: number;
  sourceOf: (s: Slide) => MediaSource | undefined;
  onSelect: (i: number) => void;
  onReorder: (from: number, to: number) => void;
}) {
  const dragFrom = useRef<number | null>(null);
  return (
    <ol className="flex gap-2 overflow-x-auto pb-1" aria-label="Slides">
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
            className={cn("relative block w-16 overflow-hidden rounded-md ring-offset-2", i === active ? "ring-2 ring-ember" : "opacity-80 hover:opacity-100")}
          >
            <SlideThumb slide={s} aspect={aspect} media={sourceOf(s)} />
            <span className="absolute top-0.5 left-0.5 rounded bg-black/60 px-1 text-[10px] text-white">{i + 1}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function LayerToolbar({
  layer,
  onChange,
  onRemove,
}: {
  layer: TextLayer;
  onChange: (patch: Partial<TextLayer>, key?: string) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-3 rounded-lg border p-3" aria-label="Texto selecionado">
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
      <label className="flex items-center gap-2 text-xs">
        Tamanho
        <input
          type="range"
          min={SIZE_RANGE.min}
          max={SIZE_RANGE.max}
          step={0.002}
          value={layer.size}
          onChange={(e) => onChange({ size: Number(e.target.value) }, `size:${layer.id}`)}
          className="accent-ember flex-1"
        />
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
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
            className={cn("rounded-md border px-2 py-1 text-xs", layer.weight === w ? "bg-foreground text-background" : "hover:bg-muted")}
            style={{ fontWeight: w }}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-border" />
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
            className={cn("rounded-md border p-1.5", layer.align === a ? "bg-foreground text-background" : "hover:bg-muted")}
          >
            <Icon className="size-3.5" />
          </button>
        ))}
      </div>
      <Swatches label="Cor do texto" colors={PALETTE.map((p) => ({ value: p.value, name: p.name }))} value={layer.color} onPick={(color) => onChange({ color })} />
      <div className="space-y-1.5">
        <label className="flex items-center gap-2 text-xs">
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
      <Button size="sm" variant="ghost" className="text-destructive" onClick={onRemove}>
        <Trash2 /> Remover texto
      </Button>
    </div>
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
          className={cn("size-6 rounded-full border shadow-xs", value === c.value && "ring-ember ring-2 ring-offset-1")}
          style={{ background: c.value }}
        />
      ))}
    </div>
  );
}
