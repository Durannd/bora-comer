"use client";

import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { ASPECTS, DEFAULT_MAX_WIDTH, LINE_HEIGHT, PILL_PAD, snap, type Aspect, type Slide, type TextLayer } from "@/convex/lib/slides";
import { cn } from "@/lib/utils";
import type { MediaSource } from "./render-slide";

// Tudo em unidades de container (cqw): o mesmo slide renderiza igual no canvas grande, na miniatura e no PNG.
function layerBoxStyle(layer: TextLayer): CSSProperties {
  return {
    left: `${layer.x * 100}%`,
    top: `${layer.y * 100}%`,
    width: `${(layer.maxWidth ?? DEFAULT_MAX_WIDTH) * 100}%`,
    transform: "translate(-50%, -50%)",
    fontSize: `${layer.size * 100}cqw`,
    fontWeight: layer.weight,
    lineHeight: LINE_HEIGHT,
    color: layer.color,
    textAlign: layer.align,
    paddingInline: layer.bgColor ? `${PILL_PAD.x}em` : 0,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  };
}

function pillStyle(layer: TextLayer): CSSProperties {
  return layer.bgColor
    ? {
        background: layer.bgColor,
        padding: `${PILL_PAD.y / 2}em ${PILL_PAD.x}em`,
        marginInline: `-${PILL_PAD.x}em`,
        borderRadius: "0.22em",
        boxDecorationBreak: "clone",
        WebkitBoxDecorationBreak: "clone",
      }
    : { textShadow: "0 0 0.25em rgba(0,0,0,0.45)" };
}

function Backdrop({ slide, media }: { slide: Slide; media?: MediaSource }) {
  if (!slide.mediaId || !media?.url) return null;
  return media.kind === "video" ? (
    <video
      key={`${media.url}-${slide.frameAt ?? 0.5}`}
      src={`${media.url}#t=${slide.frameAt ?? 0.5}`}
      muted
      playsInline
      preload="metadata"
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={media.url}
      alt=""
      draggable={false}
      className="pointer-events-none absolute inset-0 h-full w-full object-cover select-none"
    />
  );
}

/** Miniatura/preview estático do slide (sem interação). */
export function SlideThumb({ slide, aspect, media, className }: { slide: Slide; aspect: Aspect; media?: MediaSource; className?: string }) {
  const { w, h } = ASPECTS[aspect];
  return (
    <div
      className={cn("relative overflow-hidden", className)}
      style={{ aspectRatio: `${w} / ${h}`, background: slide.bg ?? "#23170f", containerType: "inline-size" }}
    >
      <Backdrop slide={slide} media={media} />
      {slide.layers.map((l) => (
        <div key={l.id} className="absolute" style={layerBoxStyle(l)}>
          <span style={pillStyle(l)}>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

type Drag = { id: string; startX: number; startY: number; x: number; y: number; w: number; h: number; moved: boolean };

/**
 * Canvas interativo: arrastar textos (pointer events, com ímã nas guias de centro), toque/clique
 * seleciona, duplo clique edita o texto no lugar.
 */
export function SlideCanvas({
  slide,
  aspect,
  media,
  selectedId,
  onSelect,
  onLayerChange,
  onDragEnd,
}: {
  slide: Slide;
  aspect: Aspect;
  media?: MediaSource;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** `key` agrupa mudanças contínuas (arraste/digitação) num único passo de desfazer. */
  onLayerChange: (id: string, patch: Partial<TextLayer>, key: string) => void;
  onDragEnd?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [editing, setEditing] = useState<string | null>(null);
  const { w, h } = ASPECTS[aspect];

  function down(e: ReactPointerEvent<HTMLDivElement>, layer: TextLayer) {
    if (editing === layer.id) return;
    e.stopPropagation();
    onSelect(layer.id);
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: layer.id, startX: e.clientX, startY: e.clientY, x: layer.x, y: layer.y, w: rect.width, h: rect.height, moved: false };
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.w;
    const dy = (e.clientY - d.startY) / d.h;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 3) return;
    d.moved = true;
    const sx = snap(d.x + dx);
    const sy = snap(d.y + dy);
    setGuides({ x: sx.guide !== null, y: sy.guide !== null });
    onLayerChange(d.id, { x: sx.value, y: sy.value }, `drag:${d.id}:${d.startX}:${d.startY}`);
  }

  function up() {
    if (drag.current?.moved) onDragEnd?.();
    drag.current = null;
    setGuides({ x: false, y: false });
  }

  return (
    <div
      ref={ref}
      className="relative mx-auto touch-none overflow-hidden rounded-xl shadow-sm select-none"
      style={{
        aspectRatio: `${w} / ${h}`,
        width: `min(100%, max(240px, calc((100dvh - 300px) * ${w / h})))`,
        background: slide.bg ?? "#23170f",
        containerType: "inline-size",
      }}
      onPointerDown={() => {
        onSelect(null);
        setEditing(null);
      }}
      data-testid="slide-canvas"
    >
      <Backdrop slide={slide} media={media} />
      {guides.x && <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-fuchsia-500" />}
      {guides.y && <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-fuchsia-500" />}
      {slide.layers.map((layer) => {
        const selected = selectedId === layer.id;
        const isEditing = editing === layer.id;
        return (
          <div
            key={layer.id}
            role="button"
            tabIndex={0}
            aria-label={`Texto: ${layer.text || "vazio"}. Arraste para mover, duplo clique para editar.`}
            className={cn(
              "absolute cursor-move rounded-sm outline-offset-2",
              selected && "outline-2 outline-dashed outline-white/90",
              isEditing && "cursor-text",
            )}
            style={layerBoxStyle(layer)}
            onPointerDown={(e) => down(e, layer)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onDoubleClick={() => setEditing(layer.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isEditing) {
                e.preventDefault();
                setEditing(layer.id);
              }
            }}
          >
            {isEditing ? (
              <span
                key={`edit-${layer.id}`}
                ref={(el) => {
                  // Conteúdo não controlado enquanto edita (o React não reescreve o cursor a cada tecla).
                  if (el && el.dataset.init !== layer.id) {
                    el.dataset.init = layer.id;
                    el.textContent = layer.text;
                    el.focus();
                    const range = document.createRange();
                    range.selectNodeContents(el);
                    range.collapse(false);
                    const sel = window.getSelection();
                    sel?.removeAllRanges();
                    sel?.addRange(range);
                  }
                }}
                contentEditable="plaintext-only"
                suppressContentEditableWarning
                className="outline-none"
                style={pillStyle(layer)}
                onPointerDown={(e) => e.stopPropagation()}
                onInput={(e) => onLayerChange(layer.id, { text: e.currentTarget.innerText.slice(0, 220) }, `text:${layer.id}`)}
                onBlur={() => setEditing(null)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditing(null);
                  }
                }}
              />
            ) : (
              <span key="view" style={pillStyle(layer)}>
                {layer.text || " "}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
