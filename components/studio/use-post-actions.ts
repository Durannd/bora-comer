"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useBusiness, useCan } from "@/hooks/use-business";
import { reelInputProps } from "@/convex/lib/render";
import { deriveThemedSlides } from "@/convex/lib/brandKit";
import type { BrandKit } from "@/convex/lib/contracts/brand";
import { useFalha } from "@/components/app/aviso-de-erro";
import { absoluteImageSrc, cachedSource } from "@/lib/media-url";
import type { IgState, PostRow } from "./post-meta";
import { useReelExtras } from "./reel/use-reel-extras";
import { useReelRender } from "./reel/use-reel-render";
import type { MediaSource } from "./render-slide";

/**
 * Estado e ações de um post do Estúdio. Uma instância por post: o card compacto e a gaveta de
 * detalhes leem a mesma (legenda editada, progresso do vídeo e "ocupado" são compartilhados).
 */
export function usePostActions(post: PostRow, { ig, handle, brandKit }: { ig: IgState; handle?: string; brandKit?: BrandKit | null }) {
  // P1: aprovar sempre com a escolha do dono (agora, horário sugerido ou um horário dele): o mesmo
  // approveWithChoice do Telegram/WhatsApp e do chat.
  const approveMut = useMutation(api.posts.approveWith);
  const publishNowMut = useMutation(api.posts.publishNow);
  const media = useQuery(api.media.list, post.slides?.length ? { businessId: post.businessId } : "skip");
  // Feed (foto/carrossel): publica as imagens dos slides; Reel segue no vídeo. Post da Nina ainda sem
  // slides usa os slides derivados do roteiro (gancho + texto de cada corte), os MESMOS que o editor
  // abre — senão a foto crua iria ao ar sem o texto que a prévia mostra.
  const derived = useMemo(
    // Com a Identidade da Casa confirmada, já sai com as cores, fontes e logo do tema padrão.
    // Arte que não monta mostra as fotos do post: um post com defeito não pode fechar a tela inteira.
    () => {
      if (post.format === "reel" || post.slides?.length || !post.takes.length) return null;
      try {
        return deriveThemedSlides(post, brandKit);
      } catch (error) {
        console.error("arte do post", post._id, error);
        return null;
      }
    },
    [post, brandKit],
  );
  const feedSlides = post.format !== "reel" ? (post.slides?.length ? post.slides : (derived?.slides ?? null)) : null;
  const feedAspect = post.slides?.length ? (post.aspect ?? "4:5") : (derived?.aspect ?? post.aspect ?? "4:5");
  const sources = useMemo(() => {
    const map = new Map<string, MediaSource>();
    for (const t of post.takes) map.set(t.mediaId, cachedSource({ url: t.url, kind: t.kind }));
    for (const m of media ?? []) map.set(m._id, cachedSource({ url: m.url, kind: m.kind }));
    return map;
  }, [media, post.takes]);
  const resolveMedia = useCallback((id: string) => sources.get(id), [sources]);
  // Mesma montagem do render no servidor (convex/lib/render): o que se vê aqui é o que sai de lá.
  const reelExtras = useReelExtras(post);
  // Fotos do Reel pelo cache do site (prévia e MP4 gerados aqui no navegador); vídeo segue direto do Convex.
  // No SSR não há origem: fica a URL original (o Player só monta no navegador).
  const reelProps = useMemo(() => {
    const origin = typeof window === "undefined" ? undefined : window.location.origin;
    const takes = origin ? post.takes.map((t) => (t.kind === "image" && t.url ? { ...t, url: absoluteImageSrc(t.url, origin) } : t)) : post.takes;
    return reelInputProps({ ...post, takes }, handle, reelExtras);
  }, [post, handle, reelExtras]);
  const reel = useReelRender(post._id, reelProps);
  const isReel = post.format === "reel";
  // Negócio real sem Instagram: aprovar não publica nada; o dono guarda a foto, copia o texto e posta.
  const business = useBusiness();
  const handoff = Boolean(business && !business.isDemo && ig && !ig.connected);
  const canPublish = useCan("conteudo_publicar");
  const canCreate = useCan("conteudo_criar");
  const reelReady = isReel && post.render.status === "pronto" && Boolean(post.render.url);

  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const [mountedAt] = useState(() => Date.now());

  /** Devolve se deu certo; o erro fica em `falha`, para a tela mostrar perto do botão. */
  async function run(task: () => Promise<unknown>, success?: string): Promise<boolean> {
    setBusy(true);
    limpar();
    try {
      await task();
      deuCerto();
      if (success) toast.success(success);
      return true;
    } catch (error) {
      falhou(error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** L02: post já agendado muda de horário (o mesmo approveWith: num agendado, um instante reagenda). */
  const reschedule = (at: number) =>
    run(async () => {
      const result = await approveMut({ postId: post._id, quando: at });
      toast.success(`${result.charAt(0).toUpperCase()}${result.slice(1).replace(/; eu aviso aqui[^;]*$/, "")}`);
    });

  return {
    post,
    handle,
    ig,
    feedSlides,
    feedAspect,
    resolveMedia,
    reelProps,
    reel,
    isReel,
    reelReady,
    canPublish,
    canCreate,
    busy,
    falha,
    mountedAt,
    publishNow: () =>
      run(async () => {
        const warning = await publishNowMut({ postId: post._id });
        if (warning) toast.warning(`Publicação enviada. Atenção: ${warning}`, { duration: 8000 });
        else toast.success("Publicação enviada");
      }),
    reschedule,
    renderVideo: () => void reel.render(),
    /** Horário passou, Instagram conectado e publicação automática desligada: precisa do clique. */
    overdueManual: post.status === "agendado" && Boolean(ig?.connected) && !ig?.autoPublish && post.scheduledFor < mountedAt,
  };
}

export type PostActions = ReturnType<typeof usePostActions>;
