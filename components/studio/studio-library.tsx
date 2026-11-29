"use client";

import { useMutation, useQuery } from "convex/react";
import { AlertCircle, Film, ImageIcon, Loader2, RotateCw, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { isDemoMediaPath } from "@/convex/lib/demoMedia";
import { isFoodNiche } from "@/convex/lib/niche";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** O que filmar primeiro: o mínimo para a Nina montar Reels e carrosséis da semana. */
// Comida ganha a lista de cozinha (burger, chapa, batata); os demais comércios, a lista geral.
const FOOD_SHOT_LIST = [
  { label: "Close do burger", hint: "foto, luz natural", icon: ImageIcon },
  { label: "Chapa", hint: "vídeo de 10 s, com som", icon: Film },
  { label: "Batata", hint: "foto saindo da fritura", icon: ImageIcon },
  { label: "Bastidor", hint: "vídeo de 10 s da montagem", icon: Film },
  { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
  { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
] as const;
const GENERAL_SHOT_LIST = [
  { label: "Produto em close", hint: "foto, luz natural", icon: ImageIcon },
  { label: "Serviço em ação", hint: "vídeo de 10 s, com som", icon: Film },
  { label: "Antes e depois", hint: "2 fotos do mesmo ângulo", icon: ImageIcon },
  { label: "Bastidor", hint: "vídeo de 10 s do preparo", icon: Film },
  { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
  { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
] as const;

async function videoDuration(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement("video");
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      resolve(Number.isFinite(el.duration) ? el.duration : undefined);
      URL.revokeObjectURL(el.src);
    };
    el.onerror = () => resolve(undefined);
    el.src = URL.createObjectURL(file);
  });
}

type Filter = "todas" | "image" | "video";

export function StudioLibrary({ business }: { business: Doc<"businesses"> }) {
  const food = isFoodNiche(business.niche);
  const media = useQuery(api.media.list, { businessId: business._id });
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const create = useMutation(api.media.create);
  const remove = useMutation(api.media.remove);
  const reanalyze = useMutation(api.media.reanalyze);
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter>("todas");

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files];
    setUploading(list.length);
    for (const file of list) {
      try {
        if (file.size > 18 * 1024 * 1024) throw new Error(`${file.name}: acima de 18 MB`);
        const url = await generateUploadUrl();
        const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
        const { storageId } = await res.json();
        const durationSec = file.type.startsWith("video/") ? await videoDuration(file) : undefined;
        await create({ businessId: business._id, storageId, filename: file.name, contentType: file.type, durationSec });
      } catch (error) {
        toast.error(errorMessage(error, "Não deu para enviar o arquivo agora. Tente de novo."));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      void upload(e.dataTransfer.files);
    },
  };
  const pick = () => input.current?.click();
  const uploadLabel = uploading > 0 ? `Enviando ${uploading}…` : null;
  const empty = media !== undefined && media.length === 0;
  const counts = { todas: media?.length ?? 0, image: 0, video: 0 };
  for (const m of media ?? []) counts[m.kind] += 1;
  const shown = (media ?? []).filter((m) => filter === "todas" || m.kind === filter);

  return (
    <div className="space-y-4">
      <input
        ref={input}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = "";
        }}
        data-testid="media-input"
      />

      {empty ? (
        <div
          {...dropProps}
          className={cn("bg-card rounded-2xl border-2 border-dashed p-5 sm:p-6", dragging && "border-ember bg-ember-soft/40")}
        >
          <div className="flex flex-wrap items-start gap-4">
            <span className="bg-ember-soft text-ember grid size-11 shrink-0 place-items-center rounded-full" aria-hidden="true">
              <Upload className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg leading-tight">Comece com 6 fotos e 2 vídeos curtos</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                Gravado no celular, na vertical, já serve. A Nina só usa mídia real da casa: nada {food ? "de comida feita" : "gerado"} por
                IA.
              </p>
            </div>
            <Button
              className="bg-ember hover:bg-ember/90 w-full text-white max-md:min-h-11 sm:w-auto"
              onClick={pick}
              disabled={uploading > 0}
            >
              {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploadLabel ?? "Escolher fotos e vídeos"}
            </Button>
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {(food ? FOOD_SHOT_LIST : GENERAL_SHOT_LIST).map(({ label, hint, icon: Icon }) => (
              <li key={label} className="bg-muted/50 flex items-start gap-2 rounded-lg px-3 py-2">
                <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted-foreground block text-xs">{hint}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-3 text-xs">Ou arraste os arquivos para cá · até 18 MB por arquivo.</p>
        </div>
      ) : (
        <div
          {...dropProps}
          className={cn(
            "bg-card flex flex-wrap items-center gap-3 rounded-2xl border-2 border-dashed p-4 transition-colors",
            dragging && "border-ember bg-ember-soft/40",
          )}
        >
          <span className="bg-ember-soft text-ember grid size-10 shrink-0 place-items-center rounded-full" aria-hidden="true">
            <Upload className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-medium">{dragging ? "Solte para enviar" : "Arraste fotos e vídeos para cá"}</p>
            <p className="text-muted-foreground text-xs">
              A Nina assiste cada arquivo e marca {food ? "pratos" : "produtos"}, cenas e qualidade · até 18 MB por arquivo.
            </p>
          </div>
          <Button variant="outline" onClick={pick} disabled={uploading > 0} className="max-sm:w-full max-md:min-h-11">
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploadLabel ?? "Escolher arquivos"}
          </Button>
        </div>
      )}

      {media === undefined ? (
        <div
          className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6"
          aria-busy="true"
          aria-label="Carregando biblioteca"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-xl" />
          ))}
        </div>
      ) : (
        !empty && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar mídias">
              {(
                [
                  ["todas", "Todas"],
                  ["image", "Fotos"],
                  ["video", "Vídeos"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={filter === value}
                  onClick={() => setFilter(value)}
                  className={cn(
                    "focus-visible:ring-ring/60 min-h-9 rounded-full border px-3 text-sm outline-none focus-visible:ring-2 max-md:min-h-11",
                    filter === value ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
                  )}
                >
                  {label} <span className="tabular-nums opacity-70">{counts[value]}</span>
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="text-muted-foreground rounded-xl border border-dashed p-6 text-center text-sm">
                {filter === "video" ? "Nenhum vídeo ainda. Um bastidor de 10 s já rende um Reel." : "Nenhuma foto ainda."}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                {shown.map((m) => (
                  <MediaTile
                    key={m._id}
                    m={m}
                    onReanalyze={() => reanalyze({ mediaId: m._id })}
                    onRemove={() => remove({ mediaId: m._id })}
                  />
                ))}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}

type MediaRow = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];

function MediaTile({ m, onReanalyze, onRemove }: { m: MediaRow; onReanalyze: () => void; onRemove: () => void }) {
  return (
    <figure className="group bg-card relative overflow-hidden rounded-xl border">
      <div className="relative aspect-[4/5] bg-stone-900">
        {m.url &&
          (m.kind === "video" ? (
            <video src={`${m.url}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.url} alt={m.description ?? m.filename} loading="lazy" className="h-full w-full object-cover" />
          ))}
        <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          {m.kind === "video" ? <Film className="size-3" aria-hidden="true" /> : <ImageIcon className="size-3" aria-hidden="true" />}
          {m.kind === "video" ? "Vídeo" : "Foto"}
        </span>
        {m.quality !== undefined && (
          <span
            className="absolute top-1.5 right-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
            title="Nota da Nina para a qualidade"
          >
            {m.quality.toFixed(0)}/10
          </span>
        )}
        {isDemoMediaPath(m.publicPath) && (
          <span
            // No topo, abaixo do tipo: embaixo ele ficava sob os botões de reanalisar/remover no celular.
            className="bg-mustard absolute top-7 left-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-stone-900"
            title="Foto real de banco de imagens aberto (não é do negócio). Créditos em /demo-media/CREDITS.md"
          >
            Banco de imagens
          </span>
        )}
        {(m.status === "pendente" || m.status === "analisando") && (
          <div className="absolute inset-0 grid place-items-center bg-black/50 text-xs text-white">
            <span className="flex items-center gap-1.5">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Nina assistindo…
            </span>
          </div>
        )}
        <div className="absolute right-1.5 bottom-1.5 flex gap-1 group-focus-within:flex sm:hidden sm:group-hover:flex">
          <button
            className="grid size-11 place-items-center rounded-full bg-black/60 text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:size-9"
            title="Reanalisar"
            aria-label={`Pedir para a Nina reanalisar ${m.filename}`}
            onClick={onReanalyze}
          >
            <RotateCw className="size-3.5" />
          </button>
          {/* No celular os botões ficam sempre à mostra: um toque perdido não pode apagar a mídia. */}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button
                className="grid size-11 place-items-center rounded-full bg-black/60 text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:size-9"
                title="Remover"
                aria-label={`Remover ${m.filename}`}
              >
                <Trash2 className="size-3.5" />
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
              <AlertDialogHeader>
                <AlertDialogTitle>Remover da biblioteca?</AlertDialogTitle>
                <AlertDialogDescription>A Nina deixa de usar {m.kind === "video" ? "este vídeo" : "esta foto"} nos próximos posts.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={onRemove}>
                  Remover
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
      <figcaption className="p-2 text-[11px]">
        {m.status === "erro" ? (
          <span className="text-destructive flex gap-1">
            <AlertCircle className="size-3 shrink-0" aria-hidden="true" /> {m.error}
          </span>
        ) : (
          <>
            <p className="line-clamp-2">{m.description ?? m.filename}</p>
            <p className="text-muted-foreground mt-1 line-clamp-2">{m.tags?.join(" · ")}</p>
          </>
        )}
      </figcaption>
    </figure>
  );
}
