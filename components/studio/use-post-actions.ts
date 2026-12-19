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
import { errorMessage, UserError } from "@/lib/errors";
import { absoluteImageSrc, cachedSource } from "@/lib/media-url";
import type { IgState, PostRow } from "./post-meta";
import { renderAndUploadSlides } from "./publish-slides";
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
  const setSlideImages = useMutation(api.posts.setSlideImages);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const rejectMut = useMutation(api.posts.reject);
  const publishNowMut = useMutation(api.posts.publishNow);
  const unscheduleMut = useMutation(api.posts.unschedule);
  const updateDraft = useMutation(api.posts.updateDraft);
  const saveSlides = useMutation(api.posts.saveSlides);
  const media = useQuery(api.media.list, post.slides?.length ? { businessId: post.businessId } : "skip");
  // Feed (foto/carrossel): publica as imagens dos slides; Reel segue no vídeo. Post da Nina ainda sem
  // slides usa os slides derivados do roteiro (gancho + texto de cada corte), os MESMOS que o editor
  // abre — senão a foto crua iria ao ar sem o texto que a prévia mostra.
  const derived = useMemo(
    // Com a Identidade da Casa confirmada, já sai com as cores, fontes e logo do tema padrão.
    () => (post.format !== "reel" && !post.slides?.length && post.takes.length ? deriveThemedSlides(post, brandKit) : null),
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

  // Legenda local: quando a legenda salva muda (editor ou "Salvar legenda"), recomeça dela, senão
  // aprovar regravaria a versão antiga por cima.
  const [caption, setCaption] = useState(post.caption);
  const [savedCaption, setSavedCaption] = useState(post.caption);
  if (savedCaption !== post.caption) {
    setSavedCaption(post.caption);
    setCaption(post.caption);
  }
  const dirty = caption !== post.caption;
  const [busy, setBusy] = useState(false);
  const [mountedAt] = useState(() => Date.now());

  async function run(task: () => Promise<unknown>, success?: string) {
    setBusy(true);
    try {
      await task();
      if (success) toast.success(success);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  /** `story`: a tela mostrou que sai também um story e a pessoa deixou ligado. */
  const approve = (quando: "agora" | "sugerido" | number, story = false) =>
    run(
      async () => {
        if (dirty) await updateDraft({ postId: post._id, caption });
        // Reel: gera o MP4 no navegador antes de aprovar (com Instagram conectado é obrigatório).
        if (isReel && !reelReady) {
          const ok = await reel.render();
          if (!ok && ig?.connected)
            throw new UserError("Sem o vídeo gerado o Reel não publica. Tente de novo ou use o Chrome do computador.");
        }
        // Gera os JPEGs dos slides ANTES de aprovar: a publicação nunca roda sem as imagens.
        // Já aprovado (Instagram conectado depois): as imagens foram feitas na aprovação e não mudam mais.
        if (feedSlides && post.status !== "aprovado") {
          // Slides derivados viram slides de verdade antes de gerar as imagens (setSlideImages exige o par).
          if (!post.slides?.length) await saveSlides({ postId: post._id, slides: feedSlides as NonNullable<Doc<"posts">["slides"]>, aspect: feedAspect });
          try {
            const ids = await renderAndUploadSlides(feedSlides, feedAspect, resolveMedia, () => generateUploadUrl());
            await setSlideImages({ postId: post._id, storageIds: ids });
          } catch {
            if (ig?.connected) throw new UserError("Não consegui gerar as imagens dos slides. Tente aprovar de novo.");
            toast.warning(handoff ? "Não consegui montar as imagens agora. Tente pelo botão Baixar." : "Imagens dos slides não geradas (só importa ao publicar no Instagram real).");
          }
        }
        const result = await approveMut({ postId: post._id, quando, story });
        const text = `${result.charAt(0).toUpperCase()}${result.slice(1).replace(/; eu aviso aqui[^;]*$/, "")}`;
        // L16: agendou com um clique? Dá para desfazer por alguns segundos (volta para "esperando você").
        if (handoff) toast.success("Pronto! Guarde a foto, copie o texto e poste no seu Instagram.", { duration: 8000 });
        else if (quando === "agora") toast.success(text);
        else
          toast.success(text.replace(/^Aprovado e agendado/, "Agendado"), {
            duration: 8000,
            action: { label: "Desfazer", onClick: () => void run(() => unscheduleMut({ postId: post._id }), "Voltou para esperando você") },
          });
      },
    );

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
    handoff,
    feedSlides,
    feedAspect,
    resolveMedia,
    reelProps,
    reel,
    isReel,
    reelReady,
    canPublish,
    canCreate,
    caption,
    setCaption,
    dirty,
    busy,
    mountedAt,
    approve,
    saveCaption: () => run(() => updateDraft({ postId: post._id, caption }), "Legenda salva"),
    reject: () => run(() => rejectMut({ postId: post._id }), "Post rejeitado"),
    publishNow: () =>
      run(async () => {
        const warning = await publishNowMut({ postId: post._id });
        if (warning) toast.warning(`Publicação enviada. Atenção: ${warning}`, { duration: 8000 });
        else toast.success("Publicação enviada");
      }),
    reschedule,
    unschedule: () => run(() => unscheduleMut({ postId: post._id }), "Desagendado: o post voltou para esperando você"),
    renderVideo: () => void reel.render(),
    /** Horário passou, Instagram conectado e publicação automática desligada: precisa do clique. */
    overdueManual: post.status === "agendado" && Boolean(ig?.connected) && !ig?.autoPublish && post.scheduledFor < mountedAt,
  };
}

export type PostActions = ReturnType<typeof usePostActions>;
