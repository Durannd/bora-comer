"use client";

// Exportação com o MESMO SlideStage do editor: monta o palco fora da tela (1080 px de largura, escala 1),
// com mídias e fontes já carregadas, e pede o blob ao Konva. Carregado via import() só no navegador.
import type Konva from "konva";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ASPECTS, type Aspect, type Slide } from "@/convex/lib/slides";
import { loadSlideFonts } from "./fonts";
import { loadMedia, missingMedia, type Drawable } from "./media-cache";
import { SlideStage, slideMediaWants, type Resolve } from "./slide-stage";

export async function renderSlideBlob(
  slide: Slide,
  aspect: Aspect,
  resolve: Resolve,
  type: "image/png" | "image/jpeg" = "image/png",
): Promise<Blob> {
  const W = ASPECTS[aspect].w;
  // Nunca publica um slide sem a foto de fundo ou a foto sobreposta (ex.: biblioteca ainda carregando).
  if (missingMedia(slide, resolve).length) throw new Error("Mídia do slide ainda carregando. Tente de novo em instantes.");
  // Baixa tudo ANTES de desenhar; se alguma mídia falhar, rejeita (quem chama mostra o erro).
  const images = new Map<string, Drawable>();
  // A logo da casa é opcional (sai sem ela se não baixar); a foto real é obrigatória.
  await Promise.all(
    slideMediaWants(slide, resolve).map(async (w) => {
      const d = w.optional ? await loadMedia(w.source, w.frameAt).catch(() => null) : await loadMedia(w.source, w.frameAt);
      if (d) images.set(w.key, d);
    }),
  );
  await loadSlideFonts([slide]);

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, { position: "fixed", left: "-20000px", top: "0", width: `${W}px`, pointerEvents: "none" });
  document.body.appendChild(host);
  const root = createRoot(host);
  let stage: Konva.Stage | null = null;
  try {
    flushSync(() => {
      root.render(
        <SlideStage
          slide={slide}
          aspect={aspect}
          width={W}
          resolve={resolve}
          images={images}
          stageRef={(s) => {
            stage = s;
          }}
        />,
      );
    });
    const ready = stage as Konva.Stage | null;
    if (!ready) throw new Error("Não consegui montar o slide para exportar.");
    return await ready.toBlob({ pixelRatio: W / ready.width(), mimeType: type, quality: type === "image/jpeg" ? 0.92 : undefined });
  } finally {
    root.unmount();
    host.remove();
  }
}
