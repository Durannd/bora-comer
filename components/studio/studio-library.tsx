"use client";

import { useMutation, useQuery } from "convex/react";
import { AlertCircle, Ban, Film, ImageIcon, Loader2, Pencil, RotateCw, Trash2, Upload, WandSparkles } from "lucide-react";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RoleNote } from "@/components/app/role-note";
import { useCan, useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { MAX_ESCOLHIDAS } from "@/convex/lib/firstPostText";
import { isDemoMediaPath } from "@/convex/lib/demoMedia";
import { MAX_MEDIA_MB, mediaState, shotsFor, shotsOf } from "@/convex/lib/gallery";
import { isFoodNiche, normalizeNiche } from "@/convex/lib/niche";
import { errorMessage } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import { STOCK_TAG } from "@/convex/lib/imageAi";
import { ArtGenerateButton } from "./media-ai-actions";
import { AvisoDeFoto, MelhorarFotoButton, type MediaRow } from "./melhorar-foto";
import { useUpload } from "./use-upload";

/** O que filmar primeiro: o mínimo para a Nina montar Reels e carrosséis da semana. */
// Comida ganha a lista de cozinha (burger, chapa, batata); os demais comércios, a lista geral.
// QA N-14: o trio do topo acompanha o nicho (pizzaria não recebe "Close do burger").
const FOOD_TOP: Array<{ re: RegExp; shots: Array<[string, string]> }> = [
  { re: /pizz/, shots: [["Close da pizza", "foto, o queijo puxando"], ["Forno", "vídeo de 10 s, com som"], ["Borda e fatia", "foto saindo do forno"]] },
  { re: /hamburg|burger|lanche/, shots: [["Close do burger", "foto, luz natural"], ["Chapa", "vídeo de 10 s, com som"], ["Batata", "foto saindo da fritura"]] },
  { re: /padaria|panific|confeit|doce|bolo|cafe/, shots: [["Vitrine", "foto, luz natural"], ["Forno", "vídeo de 10 s da fornada"], ["Close do mais pedido", "foto bem de perto"]] },
  { re: /acai|sorvet/, shots: [["Copo montado", "foto, luz natural"], ["Montagem", "vídeo de 10 s, com som"], ["Coberturas", "foto de cima"]] },
];
function foodShotList(niche: string) {
  const n = normalizeNiche(niche);
  const top = FOOD_TOP.find((f) => f.re.test(n))?.shots ?? [["Close do prato", "foto, luz natural"], ["Preparo", "vídeo de 10 s, com som"], ["Mais pedido", "foto bem de perto"]];
  return [
    { label: top[0][0], hint: top[0][1], icon: ImageIcon },
    { label: top[1][0], hint: top[1][1], icon: Film },
    { label: top[2][0], hint: top[2][1], icon: ImageIcon },
    { label: "Bastidor", hint: "vídeo de 10 s da montagem", icon: Film },
    { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
    { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
  ];
}
const GENERAL_SHOT_LIST = [
  { label: "Produto em close", hint: "foto, luz natural", icon: ImageIcon },
  { label: "Serviço em ação", hint: "vídeo de 10 s, com som", icon: Film },
  { label: "Antes e depois", hint: "2 fotos do mesmo ângulo", icon: ImageIcon },
  { label: "Bastidor", hint: "vídeo de 10 s do preparo", icon: Film },
  { label: "Fachada", hint: "foto de dia", icon: ImageIcon },
  { label: "Equipe", hint: "foto com autorização", icon: ImageIcon },
] as const;

type Filter = "todas" | "image" | "video";

export function StudioLibrary({ business, onFazerPost }: { business: Doc<"businesses">; onFazerPost: (ids: string[]) => void }) {
  const food = isFoodNiche(business.niche);
  const say = useRaviVoice();
  const media = useQuery(api.media.list, { businessId: business._id });
  const remove = useMutation(api.media.remove);
  const reanalyze = useMutation(api.media.reanalyze);
  const setExcluded = useMutation(api.media.setExcluded);
  // Visitante da demo só corrige/pausa o que ele subiu (a mídia compartilhada é de todos).
  const library = useQuery(api.media.count, { businessId: business._id });
  const guest = library ? library.guestUploadsLeft !== null : true;
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter>("todas");
  const [editing, setEditing] = useState<MediaRow | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  /** O que acabou de chegar, até a pessoa decidir se faz um post. */
  const [chegaram, setChegaram] = useState<string[]>([]);
  const { locals, uploading, upload, retry, dismiss } = useUpload(business._id, (id, file) => {
    if (media?.some((m) => m._id === id)) toast.info(`${file.name} já estava nas suas fotos.`);
    setChegaram((l) => (l.includes(id) ? l : [...l, id]));
  });
  // L08: sem a permissão, o envio fica desligado e explicado (antes o erro só vinha depois do clique).
  const canUpload = useCan("midia_enviar");
  // M7: apagar é outra permissão (midia_apagar); corrigir, não usar e reanalisar seguem midia_enviar.
  const canDelete = useCan("midia_apagar");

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
      if (canUpload) void upload(e.dataTransfer.files);
    },
  };
  const canCreate = useCan("conteudo_criar");
  const advanced = useFeature("ajustes_avancados");
  const foto = media?.find((m) => m._id === aberta);
  const pick = () => input.current?.click();
  const uploadLabel = uploading > 0 ? `Enviando ${uploading}…` : null;
  const empty = media !== undefined && media.length === 0 && locals.length === 0;
  const counts = { todas: media?.length ?? 0, image: 0, video: 0 };
  for (const m of media ?? []) counts[m.kind] += 1;
  const shown = (media ?? []).filter((m) => filter === "todas" || m.kind === filter);

  return (
    <div className="space-y-4">
      <input
        ref={input}
        type="file"
        accept="image/*,video/*,.heic,.heif"
        multiple
        className="hidden"
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = "";
        }}
        data-testid="media-input"
      />

      {chegaram.length > 0 && uploading === 0 && (
        <section role="status" className="border-ember/40 bg-ember-soft/40 grid gap-4 rounded-3xl border-2 p-5">
          <div className="flex items-center gap-4">
            <div className="flex -space-x-5" aria-hidden="true">
              {(media ?? [])
                .filter((m) => m.kind === "image" && m.url && chegaram.includes(m._id))
                .slice(0, 3)
                .map((m) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={m._id} src={imageSrc(m.url)} alt="" className="border-background size-16 rounded-2xl border-4 object-cover" />
                ))}
            </div>
            <p className="font-display text-xl leading-tight">
              {chegaram.length === 1 ? "Recebi! Quer um post com ela?" : `Recebi as ${chegaram.length}! Quer um post com elas?`}
            </p>
          </div>
          <div className="grid gap-2 sm:flex">
            <Button
              className="bg-ember hover:bg-ember/90 min-h-14 rounded-2xl text-lg text-white sm:px-8"
              onClick={() => {
                onFazerPost(chegaram.slice(0, MAX_ESCOLHIDAS));
                setChegaram([]);
              }}
            >
              <WandSparkles /> Fazer o post
            </Button>
            <Button variant="ghost" className="min-h-12 text-base" onClick={() => setChegaram([])}>
              Só guardar
            </Button>
          </div>
        </section>
      )}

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
                Gravado no celular, na vertical, já serve. {say("A Nina só usa mídia real da casa")}: {food ? "a comida" : "o produto"} nunca é
                gerado por IA.
              </p>
            </div>
            <Button
              className="bg-ember hover:bg-ember/90 w-full text-white max-md:min-h-11 sm:w-auto"
              onClick={pick}
              disabled={uploading > 0 || !canUpload}
            >
              {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploadLabel ?? "Escolher fotos e vídeos"}
            </Button>
            {!canUpload && <RoleNote cap="midia_enviar" className="w-full" />}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
            {(food ? foodShotList(business.niche) : GENERAL_SHOT_LIST).map(({ label, hint, icon: Icon }) => (
              <li key={label} className="bg-muted/50 flex items-start gap-2 rounded-lg px-3 py-2">
                <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-medium">{label}</span>
                  <span className="text-muted-foreground block text-xs">{hint}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-3 text-xs">
            Ou arraste os arquivos para cá. Até {MAX_MEDIA_MB} MB por arquivo; vídeo de até 1 minuto rende mais.
          </p>
        </div>
      ) : (
        <div
          {...dropProps}
          className={cn(
            "flex flex-wrap items-center gap-3 rounded-2xl transition-colors sm:border-2 sm:border-dashed sm:p-4",
            dragging && "border-ember bg-ember-soft/40",
          )}
        >
          <p className="min-w-0 flex-1 text-base max-sm:hidden">{dragging ? "Solte para enviar" : "Arraste fotos e vídeos para cá, ou"}</p>
          <Button onClick={pick} disabled={uploading > 0 || !canUpload} className="min-h-12 text-base max-sm:w-full">
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploadLabel ?? "Mandar fotos ou vídeos"}
          </Button>
          {advanced && <ArtGenerateButton businessId={business._id} className="max-sm:w-full" />}
          {!canUpload && <RoleNote cap="midia_enviar" className="w-full" />}
        </div>
      )}

      {locals.length > 0 && (
        <ul className="space-y-1.5" aria-label="Arquivos sendo enviados">
          {locals.map((u) => (
            <li key={u.id} className="bg-card flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              {u.state === "enviando" ? (
                <Loader2 className="text-muted-foreground size-4 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <AlertCircle className="text-destructive size-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">{u.name}</span>
              <span className={cn("text-xs", u.state === "falhou" ? "text-destructive" : "text-muted-foreground")}>
                {u.state === "enviando" ? "Enviando…" : u.reason}
              </span>
              {u.state === "falhou" && (
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => void retry(u)}>
                    <RotateCw /> Tentar de novo
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="max-md:min-h-11"
                    onClick={() => dismiss(u.id)}
                  >
                    Dispensar
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ul>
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
        media.length > 0 && (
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
                  <MediaTile key={m._id} m={m} onOpen={() => setAberta(m._id)} onFazerPost={canCreate ? () => onFazerPost([m._id]) : undefined} />
                ))}
              </div>
            )}
          </>
        )
      )}
      {foto && (
        <FotoAberta
          key={foto._id}
          m={foto}
          canEdit={canUpload && (!guest || Boolean(foto.uploaderUserId))}
          canAnalyze={canUpload}
          canDelete={canDelete}
          onFazerPost={canCreate ? () => onFazerPost([foto._id]) : undefined}
          onEdit={() => {
            setAberta(null);
            setEditing(foto);
          }}
          onUsar={(id) => setAberta(id)}
          onReanalyze={() => reanalyze({ mediaId: foto._id }).catch((e) => toast.error(errorMessage(e, "Não deu para tentar de novo agora.")))}
          onRemove={() => {
            setAberta(null);
            remove({ mediaId: foto._id }).catch((e) => toast.error(errorMessage(e, "Não deu para apagar agora.")));
          }}
          onToggleExcluded={() => setExcluded({ mediaId: foto._id, excluded: !foto.excluded }).catch((e) => toast.error(errorMessage(e, "Não deu agora.")))}
          onClose={() => setAberta(null)}
        />
      )}
      {editing && <CorrectDialog key={editing._id} m={editing} niche={business.niche} onClose={() => setEditing(null)} />}
    </div>
  );
}

const abre = (m: MediaRow, broken: boolean) => m.kind === "video" || !(broken || /^image\/hei[cf]/i.test(m.contentType) || /\.hei[cf]$/i.test(m.filename));
const nomeDe = (m: MediaRow) => m.dishes?.join(", ") || m.description || (m.kind === "video" ? "Vídeo" : "Foto");

/** Tocar na foto abre as ações escritas; em cima dela não fica botão nenhum. */
function MediaTile({ m, onOpen, onFazerPost }: { m: MediaRow; onOpen: () => void; onFazerPost?: () => void }) {
  // O relógio só decide se uma leitura travou.
  const [now] = useState(() => Date.now());
  const state = mediaState(m, now);
  const [broken, setBroken] = useState(false);
  const busy = state === "na_fila" || state === "analisando";
  return (
    <figure className={cn("bg-card flex flex-col overflow-hidden rounded-2xl border", state === "nao_usar" && "opacity-60")}>
      <button type="button" onClick={onOpen} aria-label={`Abrir ${nomeDe(m)}`} className="focus-visible:ring-ring/60 relative block aspect-[4/5] w-full bg-stone-900 outline-none focus-visible:ring-4 focus-visible:ring-inset">
        {m.url && m.kind === "image" && abre(m, broken) ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc(m.url)} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
        ) : (
          // Sem baixar o vídeo só para a miniatura (tráfego do Convex): ícone e duração.
          <span className="grid h-full w-full place-items-center text-sm text-white/85">
            <span className="flex flex-col items-center gap-1 tabular-nums">
              {m.kind === "video" ? <Film className="size-7" aria-hidden="true" /> : <AlertCircle className="size-7" aria-hidden="true" />}
              {m.kind === "video" ? m.durationSec !== undefined && `${Math.round(m.durationSec)} s` : "Não abriu"}
            </span>
          </span>
        )}
        {busy && (
          <span className="absolute inset-0 grid place-items-center bg-black/50 text-sm text-white" role="status">
            <span className="flex items-center gap-1.5">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Olhando…
            </span>
          </span>
        )}
        {state === "falhou" && <span className="absolute inset-x-0 bottom-0 bg-black/70 p-2 text-sm text-white">Não consegui ler. Toque para ver.</span>}
        {state === "nao_usar" && <span className="absolute inset-x-0 bottom-0 bg-black/70 p-2 text-sm text-white">Não usar</span>}
      </button>
      <figcaption className="flex flex-1 flex-col gap-2 p-2">
        <p className="line-clamp-2 text-sm">{nomeDe(m)}</p>
        {state === "pronto" && onFazerPost && (
          <Button variant="outline" className="mt-auto min-h-11 text-base" onClick={onFazerPost}>
            Fazer post
          </Button>
        )}
      </figcaption>
    </figure>
  );
}

function FotoAberta({
  m,
  canEdit,
  canAnalyze,
  canDelete,
  onFazerPost,
  onEdit,
  onUsar,
  onReanalyze,
  onRemove,
  onToggleExcluded,
  onClose,
}: {
  m: MediaRow;
  canEdit: boolean;
  canAnalyze: boolean;
  canDelete: boolean;
  onFazerPost?: () => void;
  onEdit: () => void;
  onUsar: (id: string) => void;
  onReanalyze: () => void;
  onRemove: () => void;
  onToggleExcluded: () => void;
  onClose: () => void;
}) {
  const [now] = useState(() => Date.now());
  const state = mediaState(m, now);
  const [broken, setBroken] = useState(false);
  const ready = state === "pronto" || state === "nao_usar";
  const visivel = abre(m, broken);
  const coisa = m.kind === "video" ? "este vídeo" : "esta foto";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display pr-8 text-xl leading-tight">{nomeDe(m)}</DialogTitle>
          <DialogDescription className="sr-only">O que fazer com {coisa}</DialogDescription>
        </DialogHeader>
        {m.url && m.kind === "video" ? (
          <video src={m.url} controls playsInline preload="none" className="max-h-[45dvh] w-full rounded-2xl bg-black" />
        ) : m.url && visivel ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc(m.url)} alt={m.description ?? ""} className="max-h-[45dvh] w-full rounded-2xl bg-stone-900 object-contain" onError={() => setBroken(true)} />
        ) : (
          <p className="text-base">Esta foto não abre no navegador. Mande de novo, de preferência tirada agora pela câmera.</p>
        )}
        {(isDemoMediaPath(m.publicPath) || m.tags?.includes(STOCK_TAG)) && <p className="text-muted-foreground text-sm">Foto de exemplo, de um banco de imagens aberto.</p>}
        {state === "falhou" && (
          <p role="alert" className="text-destructive text-base">
            {m.status === "erro" ? m.error : "Não consegui olhar esta foto."}
          </p>
        )}
        <div className="grid gap-2 [&_button]:min-h-12 [&_button]:text-base">
          {state === "pronto" && onFazerPost && (
            <Button className="bg-ember hover:bg-ember/90 min-h-14! rounded-2xl text-lg! text-white" onClick={onFazerPost}>
              <WandSparkles /> Fazer post com {coisa}
            </Button>
          )}
          {state === "falhou" && canAnalyze && (
            <Button onClick={onReanalyze}>
              <RotateCw /> Tentar de novo
            </Button>
          )}
          {ready && visivel && (
            <>
              <AvisoDeFoto m={m} />
              <MelhorarFotoButton m={m} onUsar={onUsar} />
            </>
          )}
          {ready && canEdit && (
            <Button variant="outline" onClick={onEdit}>
              <Pencil /> O nome está errado
            </Button>
          )}
          {canEdit && (
            <Button variant="ghost" onClick={onToggleExcluded}>
              <Ban /> {m.excluded ? "Voltar a usar nos posts" : `Não usar ${coisa} nos posts`}
            </Button>
          )}
          {canDelete && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="text-destructive hover:text-destructive">
                  <Trash2 /> Apagar
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent size="sm">
                <AlertDialogHeader>
                  <AlertDialogTitle>Apagar {coisa}?</AlertDialogTitle>
                  <AlertDialogDescription>Não dá para desfazer. Para só deixar de usar, toque em Não usar.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={onRemove}>
                    Apagar
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

const splitList = (s: string) =>
  s
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Correção do dono: o nome do prato, as tags, a descrição, as cenas e o "não usar". A Nina aprende os nomes. */
function CorrectDialog({ m, niche, onClose }: { m: MediaRow; niche: string; onClose: () => void }) {
  const food = isFoodNiche(niche);
  const correct = useMutation(api.media.correct);
  const say = useRaviVoice();
  const setExcluded = useMutation(api.media.setExcluded);
  const [dishes, setDishes] = useState((m.dishes ?? []).join(", "));
  const [tags, setTags] = useState((m.tags ?? []).join(", "));
  const [description, setDescription] = useState(m.description ?? "");
  const [shots, setShots] = useState<string[]>(() => shotsOf(m, niche));
  const [excluded, setExcludedState] = useState(Boolean(m.excluded));
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await correct({ mediaId: m._id, dishes: splitList(dishes), tags: splitList(tags), description, shots });
      if (excluded !== Boolean(m.excluded)) await setExcluded({ mediaId: m._id, excluded });
      toast.success(say("Corrigido. A Nina usa esses nomes daqui para frente."));
      onClose();
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para salvar agora. Tente de novo."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{say("Corrigir o que a Nina entendeu")}</DialogTitle>
          <DialogDescription>
            {say(
              "O que você escrever aqui vale mais que a análise dela, e ela usa os mesmos nomes nas próximas.",
              "Vale o que você escrever aqui. O Ravi usa os mesmos nomes nas próximas.",
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="fix-dishes">{food ? "Prato ou bebida" : "Produto ou serviço"}</Label>
            <Input
              id="fix-dishes"
              value={dishes}
              onChange={(e) => setDishes(e.target.value)}
              placeholder={food ? "Smash duplo, batata rústica" : "Corte degradê"}
            />
            <p className="text-muted-foreground text-xs">Separe por vírgula. Use o nome que está no seu {food ? "cardápio" : "catálogo"}.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="fix-description">Descrição</Label>
            <Textarea id="fix-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="fix-tags">Tags</Label>
            <Input id="fix-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
          </div>
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">O que aparece</legend>
            <div className="flex flex-wrap gap-2">
              {shotsFor(niche).map((s) => {
                const on = shots.includes(s.key);
                return (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setShots((cur) => (on ? cur.filter((k) => k !== s.key) : [...cur, s.key]))}
                    className={cn(
                      "min-h-9 rounded-full border px-3 text-sm max-md:min-h-11",
                      on ? "bg-foreground text-background border-foreground" : "bg-card hover:bg-muted",
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <Label htmlFor="fix-excluded" className="block text-sm">
              Não usar nos posts
              <span className="text-muted-foreground block text-xs font-normal">{say("Fica guardada aqui, mas a Nina não escolhe.")}</span>
            </Label>
            <Switch id="fix-excluded" checked={excluded} onCheckedChange={setExcludedState} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="animate-spin" />} Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
