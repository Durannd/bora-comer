"use client";

import { useMutation } from "convex/react";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { ReelProps } from "./reel-composition";
import type { ReelTake } from "./timeline";

type PostTake = { url: string | null; kind: "image" | "video"; start: number; end: number; overlay: string };

export function reelTakes(takes: PostTake[]): ReelTake[] {
  return takes.filter((t): t is PostTake & { url: string } => Boolean(t.url)).map((t) => ({ ...t, src: t.url }));
}

/**
 * Gera o MP4 do Reel no navegador e grava no post (posts.setVideoRender). O módulo pesado
 * (@remotion/web-renderer) só é baixado no clique. `progress` vai de 0 a 1 durante o render.
 */
export function useReelRender(postId: Id<"posts">, props: ReelProps) {
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const setVideoRender = useMutation(api.posts.setVideoRender);
  const [progress, setProgress] = useState<number | null>(null);
  const busy = useRef(false);

  const render = useCallback(async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    const toastId = toast.loading("Gerando o vídeo no seu navegador…");
    try {
      const mod = await import("./render-reel");
      const support = await mod.reelRenderSupport();
      if (!support.ok) {
        toast.error(support.reason, { id: toastId });
        return false;
      }
      setProgress(0);
      const blob = await mod.renderReelMp4(props, support.codec, (p) => {
        setProgress(p);
        toast.loading(`Gerando o vídeo no seu navegador… ${Math.round(p * 100)}%`, { id: toastId });
      });
      toast.loading("Enviando o vídeo…", { id: toastId });
      const storageId = await mod.uploadReel(blob, () => generateUploadUrl());
      await setVideoRender({ postId, storageId });
      toast.success(`Vídeo pronto (${(blob.size / 1024 / 1024).toFixed(1)} MB) — é ele que vai para o Instagram`, { id: toastId });
      return true;
    } catch (error) {
      console.error("reel.render", error);
      toast.error(`Não deu para gerar o vídeo: ${(error as Error).message.slice(0, 140)}`, { id: toastId });
      return false;
    } finally {
      busy.current = false;
      setProgress(null);
    }
  }, [generateUploadUrl, postId, props, setVideoRender]);

  return { render, progress };
}
