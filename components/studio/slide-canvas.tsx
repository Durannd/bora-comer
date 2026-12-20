"use client";

// Casca DOM do palco Konva: mede a largura disponível e carrega o SlideStage só no cliente
// (o Konva não roda no servidor). Miniatura, editor e exportação usam o mesmo desenho.
import dynamic from "next/dynamic";
import { memo, useEffect, useRef, useState } from "react";
import { ASPECTS, type Aspect, type LayerPatch, type Slide } from "@/convex/lib/slides";
import { cn } from "@/lib/utils";
import type { ResolveMedia } from "./render-slide";

const SlideStage = dynamic(() => import("./konva/slide-stage").then((m) => m.SlideStage), { ssr: false });

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // O ResizeObserver já chama uma vez ao observar: não precisa medir à mão.
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Miniatura/preview estático do slide (sem interação), desenhada igual à exportação. */
export const SlideThumb = memo(function SlideThumb({
  slide,
  aspect,
  resolve,
  className,
  hiddenId,
}: {
  slide: Slide;
  aspect: Aspect;
  resolve: ResolveMedia;
  className?: string;
  /** Texto que está sendo reescrito por cima do desenho. */
  hiddenId?: string;
}) {
  const { w, h } = ASPECTS[aspect];
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("relative overflow-hidden", className)} style={{ aspectRatio: `${w} / ${h}`, background: slide.bg ?? "#23170f" }}>
      {width > 0 && (
        <div className="pointer-events-none absolute inset-0">
          <SlideStage slide={slide} aspect={aspect} width={width} resolve={resolve} hiddenId={hiddenId} />
        </div>
      )}
    </div>
  );
});

/**
 * Palco interativo estilo Canva: toque/clique seleciona; alças redimensionam e giram (gruda a cada 45°);
 * arrastar encosta nas guias de centro; duplo clique/toque edita o texto no lugar.
 */
export function SlideCanvas({
  slide,
  aspect,
  resolve,
  selectedId,
  onSelect,
  onLayerChange,
  editingId,
  onEditText,
}: {
  slide: Slide;
  aspect: Aspect;
  resolve: ResolveMedia;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** `key` agrupa mudanças contínuas (giro/redimensionar/digitação) num único passo de desfazer. */
  onLayerChange: (id: string, patch: LayerPatch, key?: string) => void;
  editingId: string | null;
  onEditText: (id: string | null) => void;
}) {
  const { w, h } = ASPECTS[aspect];
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <div
      ref={ref}
      role="group"
      aria-label="Slide em edição. Use a lista de camadas ao lado para selecionar pelo teclado."
      // Sem overflow-hidden: as alças do Transformer podem passar da borda do slide (o conteúdo é recortado no canvas).
      className="relative mx-auto my-8 touch-none shadow-sm select-none"
      style={{
        aspectRatio: `${w} / ${h}`,
        // L23: --slide-chrome é a altura do resto do editor (no computador as miniaturas ficam acima do slide).
        width: `min(calc(100% - 64px), max(240px, calc((100dvh - var(--slide-chrome, 340px)) * ${w / h})))`,
        background: slide.bg ?? "#23170f",
      }}
      data-testid="slide-canvas"
    >
      {width > 0 && (
        <SlideStage
          slide={slide}
          aspect={aspect}
          width={width}
          resolve={resolve}
          edit={{ selectedId, onSelect, onChange: onLayerChange, editingId, onEditText }}
        />
      )}
    </div>
  );
}
