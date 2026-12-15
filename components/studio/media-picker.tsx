"use client";

import type { useQuery } from "convex/react";
import Link from "next/link";
import { Film, Loader2 } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";

type MediaRow = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];

/**
 * Escolhe uma mídia da biblioteca: fundo do slide ou foto sobreposta. Só o que está na biblioteca do negócio:
 * fotos reais e, com selo, as versões melhoradas e as artes de fundo feitas com IA (nunca o produto gerado).
 */
export function MediaPicker({
  media,
  selected,
  onPick,
  onlyImages = false,
  title = "Escolha uma foto ou vídeo da sua biblioteca",
}: {
  media: MediaRow[] | undefined;
  selected?: string;
  onPick: (m: MediaRow) => void;
  onlyImages?: boolean;
  title?: string;
}) {
  if (media === undefined)
    return (
      <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
        <Loader2 className="size-3.5 animate-spin" /> Carregando biblioteca…
      </p>
    );
  const usable = media.filter((m) => m.url && m.status !== "erro" && (!onlyImages || m.kind === "image"));
  if (!usable.length)
    return (
      <p className="text-muted-foreground text-sm">
        Suba fotos em <Link href="/estudio?aba=fotos" className="text-foreground font-medium underline underline-offset-2">Fotos e vídeos</Link> para usar aqui.
      </p>
    );
  return (
    <div className="rounded-lg border p-2">
      <p className="text-muted-foreground mb-2 text-xs">{title}</p>
      <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto sm:grid-cols-6">
        {usable.map((m) => (
          <button
            key={m._id}
            type="button"
            onClick={() => onPick(m)}
            aria-label={`Usar ${m.description ?? m.filename}`}
            aria-pressed={selected === m._id}
            className={cn("relative aspect-square overflow-hidden rounded-md bg-stone-900", selected === m._id && "ring-ember ring-2")}
          >
            {m.kind === "video" ? (
              // Sem baixar o vídeo só para a miniatura: o ícone basta para escolher.
              <span className="grid h-full w-full place-items-center text-[10px] text-white/80 tabular-nums">
                {m.durationSec !== undefined ? `${Math.round(m.durationSec)} s` : "Vídeo"}
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc(m.url)} alt="" loading="lazy" className="h-full w-full object-cover" />
            )}
            {m.kind === "video" && <Film className="absolute top-1 left-1 size-3 text-white drop-shadow" />}
          </button>
        ))}
      </div>
    </div>
  );
}
