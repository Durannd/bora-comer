"use client";

// Seletor "Estilo" do Estúdio: miniaturas da capa em cada estilo (desenhadas pelo MESMO palco Konva da
// exportação). Trocar o estilo vale para todos os slides; o texto do dono não muda.
import { useMutation } from "convex/react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { LOOK_IDS, LOOKS, restyleSlides, type LookId } from "@/convex/lib/looks";
import type { Aspect, Slide } from "@/convex/lib/slides";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { cn } from "@/lib/utils";
import type { ResolveMedia } from "./render-slide";
import { SlideThumb } from "./slide-canvas";

/** O "Sob medida" abre a lista: é o padrão dos posts novos. */
const OPCOES: LookId[] = ["autoral", ...LOOK_IDS.filter((id) => id !== "autoral")];

export function LookPicker({
  slides,
  aspect,
  resolve,
  value,
  brand,
  accent,
  reason,
  onChange,
}: {
  slides: Slide[];
  aspect: Aspect;
  resolve: ResolveMedia;
  value: LookId;
  brand?: string;
  /** Cor principal do tema da casa (destaque dos estilos). */
  accent?: string;
  /** Motivo da escolha (quando foi a Nina). */
  reason?: string;
  onChange: (id: LookId) => void;
}) {
  const cover = slides[0];
  const previews = useMemo(
    () => (cover ? OPCOES.map((id) => ({ id, slide: restyleSlides([cover], id, { brand, aspect, accent })[0] })) : []),
    [cover, brand, aspect, accent],
  );
  if (!cover) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <span className="text-xs font-semibold">Estilo</span>
        <span className="text-muted-foreground truncate text-xs">{LOOKS[value].hint}</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Estilo visual do post">
        {previews.map(({ id, slide }) => (
          <button
            key={id}
            role="radio"
            aria-checked={value === id}
            title={`${LOOKS[id].label}: ${LOOKS[id].hint}. Bom para ${LOOKS[id].when}.`}
            onClick={() => value !== id && onChange(id)}
            className={cn(
              "flex w-[68px] shrink-0 flex-col items-center gap-1 rounded-md p-1 text-[11px] leading-tight",
              value === id ? "bg-foreground/5 ring-foreground ring-2" : "hover:bg-muted",
            )}
          >
            <SlideThumb slide={slide} aspect={aspect} resolve={resolve} className="w-full rounded-sm" />
            <span className={cn("text-center", value === id && "font-semibold")}>{LOOKS[id].label}</span>
          </button>
        ))}
      </div>
      {reason && <p className="text-muted-foreground text-xs">💡 {reason}</p>}
    </div>
  );
}

/** Reel: o estilo vale para a capa do gancho, o acabamento e o cartão final (troca direto no post). */
export function ReelLookChips({
  post,
}: {
  post: { _id: Id<"posts">; status: string; look?: { id: LookId; reason: string; by: "nina" | "dono" } };
}) {
  const setLook = useMutation(api.posts.setLook);
  const [busy, setBusy] = useState<LookId | null>(null);
  const value = post.look?.id ?? "classico";
  const say = useRaviVoice();
  const editable = post.status === "aprovacao" || post.status === "rascunho";
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold">Estilo do Reel</span>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Estilo visual do Reel">
        {OPCOES.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={value === id}
            disabled={!editable || busy !== null}
            title={`${LOOKS[id].hint}. Bom para ${LOOKS[id].when}.`}
            onClick={async () => {
              if (value === id) return;
              setBusy(id);
              try {
                await setLook({ postId: post._id, look: id });
                toast.success(`Estilo ${LOOKS[id].label}. Gere o vídeo de novo para o MP4 sair nele.`);
              } catch (error) {
                toast.error(errorMessage(error));
              } finally {
                setBusy(null);
              }
            }}
            className={cn("rounded-full border px-2.5 py-1 text-xs max-sm:min-h-11", value === id ? "bg-foreground text-background" : "hover:bg-muted")}
          >
            {busy === id ? "…" : LOOKS[id].label}
          </button>
        ))}
      </div>
      {post.look && <p className="text-muted-foreground text-xs">{post.look.by === "nina" ? `💡 ${say("A Nina escolheu")}: ${post.look.reason}` : post.look.reason}</p>}
    </div>
  );
}
