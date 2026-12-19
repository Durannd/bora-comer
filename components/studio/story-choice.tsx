"use client";

// O story que acompanha o post: na aprovação (quando, por quê, como fica e a chave para dispensar) e depois, em Posts.
import { useMutation } from "convex/react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { activeTrack } from "@/convex/lib/music";
import { formatWhenBr } from "@/convex/lib/schedule";
import { coverForStory, decideStory, STORY_IMAGE_ID, storyLine, storySlide, type StoryInput } from "@/convex/lib/stories";
import { useBusiness } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";
import { renderSlide } from "./render-slide";
import { SlideThumb } from "./slide-canvas";
import { PostToStory } from "./story-avulso";
import type { PostActions } from "./use-post-actions";

/** Chave do story na aprovação. `at`: quando o post sai com a escolha que está na tela. */
export function useStoryChoice(context: Omit<StoryInput, "now"> | null | undefined, at: number, now: number) {
  const [wanted, setWanted] = useState(true);
  const decision = context ? decideStory({ ...context, now: at }) : null;
  const possible = Boolean(decision && decision.quando !== "nao");
  return { line: decision ? storyLine(decision, now) : null, possible, on: possible && wanted, setWanted };
}

export function StoryChoice({ a, choice, disabled }: { a: PostActions; choice: ReturnType<typeof useStoryChoice>; disabled?: boolean }) {
  const id = useId();
  if (!choice.line) return null;
  if (!choice.possible) return <p className="text-muted-foreground text-sm">{choice.line}</p>;
  return (
    <div className="bg-muted/40 flex items-start gap-3 rounded-xl border p-3 text-sm">
      {choice.on && a.feedSlides && <StoryThumb a={a} />}
      <div className="min-w-0 flex-1 space-y-1">
        <label htmlFor={id} className="flex min-h-11 items-center gap-3 font-medium">
          <Switch id={id} checked={choice.on} disabled={disabled} onCheckedChange={choice.setWanted} />
          Publicar também nos stories
        </label>
        <p className="text-muted-foreground">
          {choice.on ? choice.line : "Este post vai só para o seu perfil."}
          {choice.on && activeTrack(a.post.audio) ? " No story, o vídeo vai sem a música do Instagram." : ""}
        </p>
      </div>
    </div>
  );
}

/** A mesma arte que vai para o Instagram, em miniatura. */
function StoryThumb({ a }: { a: PostActions }) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  const marca = useBusiness()?.name;
  const [url, setUrl] = useState<string | null>(null);
  const first = feedSlides?.[0];
  useEffect(() => {
    if (!first) return;
    let alive = true;
    let made: string | null = null;
    renderSlide(coverForStory(first) ?? first, feedAspect, resolveMedia)
      .then((blob) => {
        if (!alive) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [first, feedAspect, resolveMedia]);
  const count = feedSlides?.length ?? 1;
  const slide = useMemo(() => storySlide({ slide: first, aspect: feedAspect, caption: post.caption, marca, imagens: count }), [first, feedAspect, post.caption, marca, count]);
  const resolve = useCallback((id: string) => (id === STORY_IMAGE_ID && url ? { url, kind: "image" as const } : undefined), [url]);
  if (!url) return <div className="bg-muted aspect-[9/16] w-20 shrink-0 rounded-lg" aria-hidden="true" />;
  return (
    <div className="w-20 shrink-0 overflow-hidden rounded-lg" role="img" aria-label="Como o story fica">
      <SlideThumb slide={slide} aspect="9:16" resolve={resolve} className="w-full" />
    </div>
  );
}

/** Em Posts, depois de aprovado: onde o story está e, se ainda não saiu, o botão para tirar. */
export function StoryStatus({ post, canPublish }: { post: Doc<"posts">; canPublish: boolean }) {
  const dismiss = useMutation(api.stories.dismiss);
  const [busy, setBusy] = useState(false);
  const s = post.story;
  const semStory = post.status === "publicado" && (!s || ["nao", "dispensado", "erro"].includes(s.status));
  const podePedir = semStory && (post.format === "reel" ? post.render.status === "pronto" : Boolean(post.slideImages?.length));
  if (!s) return podePedir ? <PostToStory post={post} /> : null;
  if (!["agendado", "publicando", "publicado"].includes(post.status)) return null;
  const text = {
    aprovado: "Depois que o post sair, ele vai também para os stories.",
    esperando: s.tries ? "O story não saiu de primeira. Vou tentar de novo daqui a pouco." : `Story marcado para ${s.at ? formatWhenBr(s.at) : "daqui a pouco"}${s.motivo ? `: ${s.motivo}` : ""}.`,
    publicando: "O story está saindo agora.",
    publicado: `Também saiu nos stories${s.publishedAt ? `, ${formatWhenBr(s.publishedAt)}` : ""}. Fica no ar por 24 horas.`,
    nao: `Não foi para os stories: ${s.motivo}.`,
    dispensado: "Este post fica só no seu perfil, sem story.",
    erro: `O story não saiu: ${s.motivo}.`,
  }[s.status];
  const pending = s.status === "aprovado" || s.status === "esperando";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status">
      <p className="text-muted-foreground min-w-0">{text}</p>
      {podePedir && <PostToStory post={post} />}
      {pending && canPublish && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:min-h-11"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void dismiss({ postId: post._id })
              .then(() => toast.success("Pronto, este post não vai para os stories."))
              .catch((e) => toast.error(errorMessage(e)))
              .finally(() => setBusy(false));
          }}
        >
          Não publicar o story
        </Button>
      )}
    </div>
  );
}
