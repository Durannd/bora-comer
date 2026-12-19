"use client";

import { useMutation, useQuery } from "convex/react";
import { AlertCircle, Ban, Clock, Film, ImageIcon, Loader2, MessageCircle, Pencil, RotateCw, Sparkles, Trash2, Upload } from "lucide-react";
import Link from "next/link";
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
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { isDemoMediaPath } from "@/convex/lib/demoMedia";
import { joinPt, MAX_MEDIA_MB, mediaState, missingShots, shotsFor, shotsOf, type MediaState } from "@/convex/lib/gallery";
import { isFoodNiche, normalizeNiche } from "@/convex/lib/niche";
import { errorMessage, UserError } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import { STOCK_TAG } from "@/convex/lib/imageAi";
import { ArtGenerateButton, MediaAiActions, MediaAiBadge } from "./media-ai-actions";
import { prepareMedia, videoDuration } from "./prepare-media";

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

/** Arquivo ainda no navegador: subindo, ou falhou antes de virar mídia (com o arquivo para tentar de novo). */
type LocalUpload = { id: number; name: string; state: "enviando" | "falhou"; reason?: string; file: File };
let uploadSeq = 0;

export function StudioLibrary({ business }: { business: Doc<"businesses"> }) {
  const food = isFoodNiche(business.niche);
  const say = useRaviVoice();
  const media = useQuery(api.media.list, { businessId: business._id });
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const create = useMutation(api.media.create);
  const remove = useMutation(api.media.remove);
  const reanalyze = useMutation(api.media.reanalyze);
  const setExcluded = useMutation(api.media.setExcluded);
  // Visitante da demo só corrige/pausa o que ele subiu (a mídia compartilhada é de todos).
  const library = useQuery(api.media.count, { businessId: business._id });
  const guest = library ? library.guestUploadsLeft !== null : true;
  const input = useRef<HTMLInputElement>(null);
  const [locals, setLocals] = useState<LocalUpload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter>("todas");
  const [editing, setEditing] = useState<MediaRow | null>(null);
  const uploading = locals.filter((u) => u.state === "enviando").length;
  // L08: sem a permissão, o envio fica desligado e explicado (antes o erro só vinha depois do clique).
  const canUpload = useCan("midia_enviar");
  // M7: apagar é outra permissão (midia_apagar); corrigir, não usar e reanalisar seguem midia_enviar.
  const canDelete = useCan("midia_apagar");

  async function sendOne(file: File, id: number) {
    setLocals((l) => l.map((u) => (u.id === id ? { ...u, state: "enviando", reason: undefined } : u)));
    try {
      const prepared = await prepareMedia(file);
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": prepared.type }, body: prepared.blob });
      if (!res.ok) throw new UserError("O envio caiu no meio. Confira a internet e tente de novo.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      const durationSec = prepared.type.startsWith("video/") ? await videoDuration(prepared.blob) : undefined;
      const known = new Set((media ?? []).map((m) => m._id as string));
      const mediaId = await create({
        businessId: business._id,
        storageId,
        filename: prepared.name,
        contentType: prepared.type,
        durationSec,
      });
      if (known.has(mediaId)) toast.info(`${file.name} já estava na galeria. Não guardei de novo.`);
      setLocals((l) => l.filter((u) => u.id !== id));
    } catch (error) {
      const reason = errorMessage(error, "Não deu para enviar agora. Tente de novo.");
      setLocals((l) => l.map((u) => (u.id === id ? { ...u, state: "falhou", reason } : u)));
    }
  }

  async function upload(files: FileList | null) {
    if (!files?.length || !canUpload) return;
    const batch = [...files].map((file) => ({ id: ++uploadSeq, name: file.name, state: "enviando" as const, file }));
    setLocals((l) => [...batch, ...l]);
    // Um por vez: o servidor enfileira a análise de cada um.
    for (const u of batch) await sendOne(u.file, u.id);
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
  const empty = media !== undefined && media.length === 0 && locals.length === 0;
  const counts = { todas: media?.length ?? 0, image: 0, video: 0 };
  for (const m of media ?? []) counts[m.kind] += 1;
  const shown = (media ?? []).filter((m) => filter === "todas" || m.kind === filter);
  const missing = media ? missingShots(media, business.niche) : null;
  const variety = food ? "pratos, bebidas, equipe, salão, bastidores" : "produtos, serviço, equipe, ambiente, bastidores";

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

      <GalleryExplainer variety={variety} missing={missing} />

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
              {say("A Nina assiste cada arquivo e marca")} {food ? "pratos" : "produtos"}, cenas e qualidade. Até {MAX_MEDIA_MB} MB por arquivo; foto
              grande é reduzida antes de subir.
            </p>
          </div>
          <Button variant="outline" onClick={pick} disabled={uploading > 0 || !canUpload} className="max-sm:w-full max-md:min-h-11">
            {uploading > 0 ? <Loader2 className="animate-spin" /> : <Upload />} {uploadLabel ?? "Escolher arquivos"}
          </Button>
          <ArtGenerateButton businessId={business._id} className="max-sm:w-full" />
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
                  <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => void sendOne(u.file, u.id)}>
                    <RotateCw /> Tentar de novo
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="max-md:min-h-11"
                    onClick={() => setLocals((l) => l.filter((x) => x.id !== u.id))}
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
                  <MediaTile
                    key={m._id}
                    m={m}
                    canEdit={canUpload && (!guest || Boolean(m.uploaderUserId))}
                    canAnalyze={canUpload}
                    canDelete={canDelete}
                    onReanalyze={() =>
                      reanalyze({ mediaId: m._id }).catch((e) => toast.error(errorMessage(e, "Não deu para tentar de novo agora.")))
                    }
                    onRemove={() => remove({ mediaId: m._id }).catch((e) => toast.error(errorMessage(e, "Não deu para remover agora.")))}
                    onEdit={() => setEditing(m)}
                    onToggleExcluded={() =>
                      setExcluded({ mediaId: m._id, excluded: !m.excluded }).catch((e) => toast.error(errorMessage(e, "Não deu agora.")))
                    }
                  />
                ))}
              </div>
            )}
          </>
        )
      )}
      {editing && <CorrectDialog key={editing._id} m={editing} niche={business.niche} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** O que é a galeria, de onde as mídias vêm e o que ainda falta (a Nina também pede isso no chat). */
function GalleryExplainer({ variety, missing }: { variety: string; missing: string[] | null }) {
  const say = useRaviVoice();
  return (
    <section className="bg-card rounded-2xl border p-4 sm:p-5" aria-labelledby="galeria-titulo">
      <div className="flex items-start gap-3">
        <span className="bg-mustard/30 grid size-9 shrink-0 place-items-center rounded-full" aria-hidden="true">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id="galeria-titulo" className="font-medium">
            {say("Suas fotos e vídeos são a base da Nina", "O Ravi faz os posts com as suas fotos e vídeos")}
          </h3>
          <p className="text-muted-foreground mt-0.5 text-sm">
            {say(
              `Ela só cria posts com o que está aqui. Quanto mais variado (${variety}), melhores os posts. Você mesmo adiciona as suas mídias e corrige o que ela entendeu.`,
              `Quanto mais variado (${variety}), melhores os posts.`,
            )}
          </p>
        </div>
      </div>
      <p className="text-muted-foreground mt-3 flex items-start gap-2 text-sm">
        <MessageCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Arraste os arquivos no quadro abaixo ou mande pelo WhatsApp ou Telegram: o que você manda para o Ravi entra aqui, e ele te conta
          {say(" o que a Nina viu.", " o que viu.")}{" "}
          <Link href="/configuracoes" className="text-foreground underline underline-offset-2">
            Conectar o chat
          </Link>
        </span>
      </p>
      {missing && missing.length > 0 && (
        <p className="mt-3 text-sm" data-testid="gallery-missing">
          <span className="font-medium">Faltam fotos de: {joinPt(missing)}.</span>{" "}
          <span className="text-muted-foreground">{say("Com isso a Nina varia mais os posts da semana.")}</span>
        </p>
      )}
    </section>
  );
}

type MediaRow = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];

const STATE_LABEL: Record<Exclude<MediaState, "pronto" | "nao_usar">, string> = {
  na_fila: "Na fila da Nina",
  analisando: "Nina assistindo…",
  falhou: "Falhou",
};

const tileButton =
  "grid size-11 place-items-center rounded-full bg-black/60 text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:size-9";

function MediaTile({
  m,
  canEdit,
  canAnalyze,
  canDelete,
  onReanalyze,
  onRemove,
  onEdit,
  onToggleExcluded,
}: {
  m: MediaRow;
  canEdit: boolean;
  canAnalyze: boolean;
  canDelete: boolean;
  onReanalyze: () => void;
  onRemove: () => void;
  onEdit: () => void;
  onToggleExcluded: () => void;
}) {
  // A cada mudança a lista re-renderiza; o relógio só decide se uma análise travou.
  const [now] = useState(() => Date.now());
  const state = mediaState(m, now);
  const say = useRaviVoice();
  const failed = state === "falhou";
  const busy = state === "na_fila" || state === "analisando";
  const ready = state === "pronto" || state === "nao_usar";
  // S-20: HEIC antigo (antes da conversão no envio) ou imagem que não abre: aviso no lugar da miniatura quebrada.
  const [broken, setBroken] = useState(false);
  const unviewable = m.kind !== "video" && (broken || /^image\/hei[cf]/i.test(m.contentType) || /\.hei[cf]$/i.test(m.filename));
  return (
    <figure className={cn("group bg-card relative overflow-hidden rounded-xl border", state === "nao_usar" && "opacity-60")}>
      <div className="relative aspect-[4/5] bg-stone-900">
        {m.url &&
          (m.kind === "video" ? (
            // Sem baixar o vídeo só para a miniatura (Data Egress do Convex): ícone e duração.
            <div className="grid h-full w-full place-items-center text-white/80">
              <span className="flex flex-col items-center gap-1 text-xs tabular-nums">
                <Film className="size-7" aria-hidden="true" />
                {m.durationSec !== undefined && `${Math.round(m.durationSec)} s`}
              </span>
            </div>
          ) : unviewable ? (
            <div className="grid h-full w-full place-items-center p-3 text-center text-xs text-white/85" role="note">
              <span className="space-y-1">
                <AlertCircle className="mx-auto size-5" aria-hidden="true" />
                <span className="block">Esta foto não abre no navegador (HEIC do iPhone). Suba de novo em JPG ou mande pelo WhatsApp.</span>
              </span>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageSrc(m.url)} alt={m.description ?? m.filename} loading="lazy" className="h-full w-full object-cover" onError={() => setBroken(true)} />
          ))}
        <span className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
          {m.kind === "video" ? <Film className="size-3" aria-hidden="true" /> : <ImageIcon className="size-3" aria-hidden="true" />}
          {m.kind === "video" ? "Vídeo" : "Foto"}
        </span>
        {m.quality !== undefined && state === "pronto" && (
          <span
            className="absolute top-1.5 right-1.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white"
            title={say("Nota da Nina para a qualidade")}
          >
            {m.quality.toFixed(0)}/10
          </span>
        )}
        {state === "nao_usar" && (
          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] text-white">
            <Ban className="size-3" aria-hidden="true" /> Não usar
          </span>
        )}
        {(isDemoMediaPath(m.publicPath) || (m.derivation && m.tags?.includes(STOCK_TAG))) && (
          <span
            // No topo, abaixo do tipo: embaixo ele ficava sob os botões de reanalisar/remover no celular.
            className="bg-mustard absolute top-7 left-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium text-stone-900"
            title="Foto real de banco de imagens aberto (não é do negócio). Créditos em /demo-media/CREDITS.md"
          >
            Banco de imagens
          </span>
        )}
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-black/50 text-xs text-white" role="status">
            <span className="flex items-center gap-1.5">
              {state === "na_fila" ? (
                <Clock className="size-3.5" aria-hidden="true" />
              ) : (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              )}{" "}
              {say(STATE_LABEL[state], state === "na_fila" ? "Na fila" : "Olhando…")}
            </span>
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 grid place-items-center bg-black/60 p-2 text-center text-xs text-white">
            <div className="space-y-2">
              <p className="flex items-center justify-center gap-1 font-medium">
                <AlertCircle className="size-3.5" aria-hidden="true" /> {STATE_LABEL.falhou}
              </p>
              {canAnalyze && (
                <Button size="sm" variant="secondary" className="max-md:min-h-11" onClick={onReanalyze}>
                  <RotateCw /> Tentar de novo
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="absolute right-1.5 bottom-1.5 flex gap-1 group-focus-within:flex sm:hidden sm:group-hover:flex">
          {ready && canEdit && (
            <button className={tileButton} title={say("Corrigir o que a Nina entendeu")} aria-label={`Corrigir ${m.filename}`} onClick={onEdit}>
              <Pencil className="size-3.5" />
            </button>
          )}
          {ready && !unviewable && <MediaAiActions m={m} className={tileButton} />}
          {ready && canAnalyze && (
            <button
              className={tileButton}
              title="Reanalisar"
              aria-label={`${say("Pedir para a Nina reanalisar")} ${m.filename}`}
              onClick={onReanalyze}
            >
              <RotateCw className="size-3.5" />
            </button>
          )}
          {canEdit && (
            <button
              className={tileButton}
              title={m.excluded ? "Voltar a usar nos posts" : "Não usar nos posts"}
              aria-label={m.excluded ? `Voltar a usar ${m.filename}` : `Não usar ${m.filename} nos posts`}
              aria-pressed={Boolean(m.excluded)}
              onClick={onToggleExcluded}
            >
              <Ban className="size-3.5" />
            </button>
          )}
          {/* No celular os botões ficam sempre à mostra: um toque perdido não pode apagar a mídia. */}
          {canDelete && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <button className={tileButton} title="Remover" aria-label={`Remover ${m.filename}`}>
                <Trash2 className="size-3.5" />
              </button>
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
              <AlertDialogHeader>
                <AlertDialogTitle>Remover da biblioteca?</AlertDialogTitle>
                <AlertDialogDescription>
                  {say("A Nina deixa de usar")} {m.kind === "video" ? "este vídeo" : "esta foto"} nos próximos posts. Para só pausar, use Não usar.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={onRemove}>
                  Remover
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          )}
        </div>
      </div>
      <figcaption className="p-2 text-[11px]">
        {failed ? (
          <span className="text-destructive flex gap-1">
            <AlertCircle className="size-3 shrink-0" aria-hidden="true" />{" "}
            {m.status === "erro" ? m.error : "A análise travou. Tente de novo."}
          </span>
        ) : (
          <>
            <MediaAiBadge m={m} />
            {m.dishes && m.dishes.length > 0 && <p className="font-medium">{m.dishes.join(", ")}</p>}
            <p className="line-clamp-2">{m.description ?? m.filename}</p>
            <p className="text-muted-foreground mt-1 line-clamp-2">{m.tags?.join(" · ")}</p>
          </>
        )}
      </figcaption>
    </figure>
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
