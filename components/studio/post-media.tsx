"use client";

import { Film, GalleryHorizontal, ImageIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import { FORMAT_LABEL, type PostRow } from "./post-meta";
import { SlideThumb } from "./slide-canvas";
import type { PostActions } from "./use-post-actions";

// Remotion só no navegador (Player usa APIs do DOM); o bundle pesado não entra no SSR nem na grade.
const ReelPreview = dynamic(() => import("./reel/lazy").then((m) => m.ReelPreview), {
  ssr: false,
  loading: () => <div className="mx-auto aspect-[9/16] w-full max-w-[300px] animate-pulse rounded-2xl bg-black/80" />,
});

/** Proporção da miniatura: Reel em 9:16; feed na proporção dos slides (padrão 4:5). */
export function postAspect(post: PostRow): string {
  if (post.format === "reel") return "9 / 16";
  const [w, h] = (post.aspect ?? "4:5").split(":");
  return `${w} / ${h}`;
}

/**
 * Capa estática do post: a primeira FOTO do roteiro (pelo cache do site). Vídeo nunca baixa só para
 * virar miniatura (estourava o "Data Egress" do Convex): sem foto, fica o ícone de vídeo.
 */
function posterOf(post: PostRow): string | undefined {
  return imageSrc(post.takes.find((t) => t.url && t.kind === "image")?.url);
}

/** Miniatura de vídeo sem baixar o arquivo: a capa do post ou o ícone. */
function VideoStill({ poster }: { poster?: string }) {
  return poster ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" />
  ) : (
    <div className="grid h-full place-items-center text-white/70">
      <Film className="size-6" aria-hidden="true" />
    </div>
  );
}

function FormatBadge({ post, count }: { post: PostRow; count?: number }) {
  const Icon = post.format === "reel" ? Film : post.format === "carrossel" ? GalleryHorizontal : ImageIcon;
  return (
    <>
      {/* Embaixo: no topo ele cobria o gancho que o Reel escreve na tela. */}
      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white">
        <Icon className="size-3" aria-hidden="true" /> {FORMAT_LABEL[post.format] ?? post.format}
      </span>
      {count !== undefined && count > 1 && (
        <span className="absolute right-2 bottom-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] text-white tabular-nums">
          1/{count}
        </span>
      )}
    </>
  );
}

/**
 * Miniatura estática e leve para a grade e o calendário: imagem ou um quadro do vídeo, nunca o
 * Player do Remotion nem a moldura do Reel com o botão de chamada.
 */
export function PostThumb({ a, className, badge = true }: { a: PostActions; className?: string; badge?: boolean }) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  const firstTake = post.takes.find((t) => t.url);
  let content: React.ReactNode;
  if (feedSlides) {
    const bg = feedSlides[0].mediaId ? resolveMedia(feedSlides[0].mediaId) : undefined;
    content =
      bg?.url && bg.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageSrc(bg.url)} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <SlideThumb slide={feedSlides[0]} aspect={feedAspect} resolve={resolveMedia} className="h-full w-full" />
      );
  } else if (firstTake?.url) {
    // F5: a miniatura é a 1ª cena de mídia (o produto), não o quadro de 0,5 s do Reel pronto: quase todos
    // abrem com o personagem e a Agenda parecia ter o mesmo vídeo repetido.
    content =
      firstTake.kind === "video" ? (
        <VideoStill poster={posterOf(post)} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageSrc(firstTake.url)} alt="" loading="lazy" className="h-full w-full object-cover" />
      );
  } else if (post.render.status === "pronto" && post.render.url) {
    content = <VideoStill poster={posterOf(post)} />;
  } else {
    content = <div className="grid h-full place-items-center text-xs text-white/70">Sem mídia</div>;
  }
  return (
    <div className={cn("relative overflow-hidden bg-stone-900", className)} style={{ aspectRatio: postAspect(post) }}>
      {content}
      {badge && <FormatBadge post={post} count={feedSlides?.length ?? (post.format === "reel" ? undefined : post.takes.length)} />}
    </div>
  );
}

/** Prévia completa (gaveta ou destaque): vídeo pronto com capa, Reel ao vivo, ou as fotos do feed. */
export function PostPreview({ a, autoPlay }: { a: PostActions; autoPlay?: boolean }) {
  const { post, feedSlides, feedAspect, resolveMedia, reelProps, isReel } = a;
  if (feedSlides) {
    return (
      <Strip label={`${feedSlides.length} slides`}>
        {feedSlides.map((slide, i) => (
          <SlideThumb
            key={i}
            slide={slide}
            aspect={feedAspect}
            resolve={resolveMedia}
            className={cn("rounded-2xl", feedSlides.length > 1 ? "w-[78%] shrink-0 snap-center" : "w-full")}
          />
        ))}
      </Strip>
    );
  }
  if (post.render.status === "pronto" && post.render.url) {
    return (
      // preload="none": o MP4 só baixa no play (a capa é a 1ª foto). O <video> existe desde já para a
      // música da prévia (music-picker) se prender a ele.
      <video
        src={post.render.url}
        poster={posterOf(post)}
        data-reel-video={post.format === "reel" ? post._id : undefined}
        controls
        playsInline
        preload="none"
        className="mx-auto aspect-[9/16] w-full max-w-[300px] rounded-2xl bg-black object-cover"
      />
    );
  }
  if (isReel) return <ReelPreview {...reelProps} autoPlay={autoPlay} />;
  // Foto e carrossel sem slides: só as fotos reais, sem a moldura do Reel nem o botão de chamada sobreposto.
  const images = post.takes.filter((t) => t.url);
  if (!images.length) return <PostThumb a={a} badge={false} className="mx-auto w-full max-w-[300px] rounded-2xl" />;
  return (
    <Strip label={`${images.length} ${images.length === 1 ? "foto" : "fotos"}`}>
      {images.map((t, i) => (
        <div
          key={`${t.mediaId}-${i}`}
          className={cn("overflow-hidden rounded-2xl bg-stone-900", images.length > 1 ? "w-[78%] shrink-0 snap-center" : "w-full")}
          style={{ aspectRatio: postAspect(post) }}
        >
          {t.kind === "video" ? (
            <video src={t.url!} poster={posterOf(post)} muted playsInline controls preload="none" className="h-full w-full bg-black object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageSrc(t.url!)} alt={t.overlay || `Foto ${i + 1}`} className="h-full w-full object-cover" />
          )}
        </div>
      ))}
    </Strip>
  );
}

export function Strip({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className={cn("mx-auto flex w-full max-w-[340px] snap-x snap-mandatory gap-2 overflow-x-auto pb-1", className)}>
      {children}
    </div>
  );
}
