"use client";

// Story avulso: o cartão (na conversa e em Posts), o pedido e a mudança. A arte já vem pronta do servidor: é a mesma
// imagem que vai para o Instagram.
import { useMutation, useQuery } from "convex/react";
import { Check, CirclePlus, Download, Loader2, Pencil, X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { formatWhenBr, parseWhenPtBr, whenRetryText } from "@/convex/lib/schedule";
import { APOIO_MAX, FRASE_MAX } from "@/convex/lib/storyPedido";
import type { StoryNaTela } from "@/convex/storiesAvulsos";
import { useCan } from "@/hooks/use-business";
import { slug } from "@/lib/export-post";
import { cn } from "@/lib/utils";
import { MediaPicker } from "./media-picker";
import { deliver } from "./post-download-menu";

const SITUACAO: Record<StoryNaTela["situacao"], string> = {
  montando: "Montando",
  aprovacao: "Esperando seu OK",
  marcado: "Marcado",
  saindo: "Saindo agora",
  publicado: "No ar por 24 horas",
  entregue: "Pronto para você postar",
  erro: "Não saiu",
};

function situacao(s: StoryNaTela): string {
  if (s.situacao === "marcado" && s.at) return `Sai ${formatWhenBr(s.at)}`;
  if (s.situacao === "publicado" && s.at) return `Saiu ${formatWhenBr(s.at)}`;
  return SITUACAO[s.situacao];
}

/** O story na conversa: a prévia desta mensagem. Mudou depois, a mensagem antiga só avisa. */
export function StoryInChat({ story }: { story: NonNullable<Doc<"chatMessages">["story"]> }) {
  const atual = useQuery(api.storiesAvulsos.one, { storyId: story.id });
  if (atual === undefined) return null;
  if (atual === null) return <p className="text-muted-foreground text-sm">Este story foi cancelado.</p>;
  if (atual.versao !== story.versao) return <p className="text-muted-foreground text-sm">Este story mudou depois. Vale a prévia mais nova.</p>;
  // Esperando o OK, a mensagem logo acima já diz quando sai e por quê.
  return <StoryCard story={atual.situacao === "aprovacao" ? { ...atual, linha: "" } : atual} className="w-full max-w-sm" />;
}

export function StoryCard({ story, className }: { story: StoryNaTela; className?: string }) {
  const approve = useMutation(api.storiesAvulsos.approve);
  const cancel = useMutation(api.storiesAvulsos.cancel);
  const canPublish = useCan("conteudo_publicar");
  const canCreate = useCan("conteudo_criar");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    limpar();
    void fn()
      .then((text) => {
        deuCerto();
        if (typeof text === "string") toast.success(text);
      })
      .catch((e) => falhou(e, "Não deu certo agora. Tente de novo."))
      .finally(() => setBusy(false));
  };
  const { situacao: estado } = story;
  const espera = estado === "aprovacao";
  const url = story.imageUrl ?? story.videoUrl;
  return (
    <article className={cn("bg-card flex gap-3 rounded-2xl border p-3", className)} aria-label={`Story: ${story.titulo}`}>
      {(url || estado !== "erro") && <div className="bg-muted relative aspect-[9/16] w-28 shrink-0 self-start overflow-hidden rounded-lg">
        {story.imageUrl ? (
          <a href={story.imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Ver o story em tamanho grande">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={story.imageUrl} alt={[story.frase, story.apoio].filter(Boolean).join(". ") || `Story ${story.titulo}`} className="size-full object-cover" />
          </a>
        ) : story.videoUrl ? (
          <video src={story.videoUrl} className="size-full object-contain" controls playsInline preload="metadata" />
        ) : estado === "montando" ? (
          <span className="grid size-full place-items-center">
            <Loader2 className="text-muted-foreground size-5 animate-spin" aria-hidden="true" />
          </span>
        ) : null}
      </div>}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className={cn("text-sm font-medium", espera && "text-ember", estado === "erro" && "text-destructive")} role="status">
            {situacao(story)}
          </p>
          <h3 className="font-medium break-words">{story.titulo}</h3>
          {estado === "montando" ? (
            <p className="text-muted-foreground text-sm">Leva um ou dois minutos.</p>
          ) : (
            story.linha && <p className="text-muted-foreground text-sm">{story.linha}</p>
          )}
        </div>
        <div className="mt-auto flex flex-wrap gap-2 max-md:[&_button]:min-h-11">
          {espera && canPublish && (
            <Button size="sm" className="bg-basil hover:bg-basil/90 text-white" disabled={busy} onClick={() => run(() => approve({ storyId: story._id, versao: story.versao }))}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />} Pode
            </Button>
          )}
          {(estado === "entregue" || (espera && !canPublish)) && url && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const res = await fetch(url);
                  if (!res.ok) throw new Error("falhou");
                  const blob = await res.blob();
                  await deliver([new File([blob], `${slug(story.titulo)}-story.${story.videoUrl ? "mp4" : "jpg"}`, { type: blob.type })]);
                })
              }
            >
              <Download /> Guardar
            </Button>
          )}
          {(espera || estado === "marcado" || (estado === "erro" && Boolean(url))) && canCreate && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setChanging(true)}>
              <Pencil /> {estado === "erro" ? "Tentar de novo" : "Quero mudar"}
            </Button>
          )}
          {(espera || estado === "marcado" || estado === "erro") && canPublish && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => cancel({ storyId: story._id }))}>
              <X /> {estado === "erro" ? "Tirar daqui" : "Cancelar"}
            </Button>
          )}
        </div>
        <AvisoDeErro falha={falha} assunto="cuidar de um story" guardado="O story continua aqui." />
      </div>
      {changing && <ChangeStory story={story} onClose={() => setChanging(false)} />}
    </article>
  );
}

function ChangeStory({ story, onClose }: { story: StoryNaTela; onClose: () => void }) {
  const change = useMutation(api.storiesAvulsos.change);
  const id = useId();
  const [frase, setFrase] = useState(story.frase);
  const [apoio, setApoio] = useState(story.apoio);
  const [comTexto, setComTexto] = useState(Boolean(story.frase || story.apoio));
  const [foto, setFoto] = useState<Id<"media"> | "outra" | null>(null);
  const [escolhendo, setEscolhendo] = useState(false);
  const [quando, setQuando] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [saiuDoCampo, setSaiuDoCampo] = useState(false);
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const media = useQuery(api.media.list, escolhendo ? { businessId: story.businessId } : "skip");

  // O story do próprio post e o vídeo não têm texto nem foto para trocar por aqui.
  const temArte = !story.doPost && !story.videoUrl;
  const when = quando.trim() ? parseWhenPtBr(quando, now, { defaultHour: 18 }) : null;
  const hora = when?.kind === "at" ? when.at : when?.kind === "agora" ? 0 : undefined;
  const tinhaTexto = Boolean(story.frase || story.apoio);
  const mudouTexto = temArte && (comTexto ? frase.trim() !== story.frase || apoio.trim() !== story.apoio : tinhaTexto);
  const pronto = mudouTexto || foto !== null || hora !== undefined || story.situacao === "erro";

  const salvar = async () => {
    setBusy(true);
    limpar();
    try {
      const text = await change({
        storyId: story._id,
        versao: story.versao,
        ...(mudouTexto && comTexto && frase.trim() ? { frase: frase.trim(), apoio: apoio.trim() } : mudouTexto ? { semTexto: true } : {}),
        ...(foto === "outra" ? { outraFoto: true } : foto ? { mediaId: foto } : {}),
        ...(hora !== undefined ? { quando: hora } : {}),
      });
      toast.success(text);
      onClose();
    } catch (e) {
      falhou(e, "Não consegui mudar o story agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Mudar o story</DialogTitle>
          <DialogDescription>Mexa só no que quiser. Mudou a arte, eu mostro de novo antes de sair.</DialogDescription>
        </DialogHeader>
        {temArte && (
          <>
            <div className="grid gap-3">
              <label htmlFor={`${id}-texto`} className="flex min-h-11 items-center gap-3 text-sm font-medium">
                <Switch id={`${id}-texto`} checked={comTexto} onCheckedChange={setComTexto} /> Escrever na foto
              </label>
              {comTexto && (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-frase`}>Texto principal</Label>
                    <Textarea id={`${id}-frase`} rows={2} maxLength={FRASE_MAX} value={frase} onChange={(e) => setFrase(e.target.value)} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-apoio`}>Linha menor (opcional)</Label>
                    <Input id={`${id}-apoio`} maxLength={APOIO_MAX} value={apoio} onChange={(e) => setApoio(e.target.value)} />
                  </div>
                </>
              )}
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Foto</p>
              <div className="flex flex-wrap gap-2 max-md:[&_button]:min-h-11">
                <Button type="button" size="sm" variant={foto === "outra" ? "default" : "outline"} aria-pressed={foto === "outra"} onClick={() => setFoto(foto === "outra" ? null : "outra")}>
                  Usar outra parecida
                </Button>
                <Button type="button" size="sm" variant="outline" aria-expanded={escolhendo} onClick={() => setEscolhendo(!escolhendo)}>
                  Escolher na galeria
                </Button>
              </div>
              {escolhendo && <MediaPicker media={media} selected={foto ?? undefined} onPick={(m) => setFoto(m._id)} title="Toque na foto ou no vídeo" />}
            </div>
          </>
        )}
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-quando`}>Quando sai</Label>
          <Input
            id={`${id}-quando`}
            placeholder="agora, ou hoje às 18h"
            value={quando}
            onChange={(e) => {
              setQuando(e.target.value);
              setNow(Date.now());
              setSaiuDoCampo(false);
            }}
            onBlur={() => setSaiuDoCampo(true)}
            aria-describedby={`${id}-quando-sai`}
            aria-invalid={(saiuDoCampo && when !== null && hora === undefined) || undefined}
          />
          {when && (hora !== undefined || saiuDoCampo) && (
            <p id={`${id}-quando-sai`} className={cn("text-sm", hora === undefined ? "text-destructive" : "text-muted-foreground")} role="status">
              {hora === 0 ? "Assim que você der o OK." : hora !== undefined ? formatWhenBr(hora) : whenRetryText(when).replace(/\*/g, "")}
            </p>
          )}
        </div>
        <AvisoDeErro falha={falha} assunto="mudar um story" guardado="O que você mudou continua aqui." />
        <DialogFooter className="max-md:[&_button]:min-h-11">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Voltar
          </Button>
          <Button onClick={() => void salvar()} disabled={busy || !pronto || (Boolean(quando.trim()) && hora === undefined)}>
            {busy && <Loader2 className="animate-spin" />} Mudar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Botão discreto de Posts que abre o pedido. */
export function AskStoryButton({ businessId }: { businessId: Id<"businesses"> }) {
  const canCreate = useCan("conteudo_criar");
  const [open, setOpen] = useState(false);
  if (!canCreate) return null;
  return (
    <>
      <Button variant="outline" className="min-h-14 rounded-2xl px-5 text-base" onClick={() => setOpen(true)}>
        <CirclePlus /> Pedir story
      </Button>
      {open && <AskStory businessId={businessId} onClose={() => setOpen(false)} />}
    </>
  );
}

function AskStory({ businessId, onClose }: { businessId: Id<"businesses">; onClose: () => void }) {
  const ask = useMutation(api.storiesAvulsos.ask);
  const id = useId();
  const [pedido, setPedido] = useState("");
  const [mediaId, setMediaId] = useState<Id<"media">>();
  const [escolhendo, setEscolhendo] = useState(false);
  const [busy, setBusy] = useState(false);
  const media = useQuery(api.media.list, escolhendo ? { businessId } : "skip");
  const { falha, falhou, limpar } = useFalha();
  const pedir = async () => {
    setBusy(true);
    limpar();
    try {
      await ask({ businessId, pedido: pedido.trim() || "story", ...(mediaId ? { mediaId } : {}) });
      toast.success("Estou montando o story. Ele aparece aqui em Posts em um ou dois minutos.");
      onClose();
    } catch (e) {
      falhou(e, "Não consegui fazer o story agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pedir um story</DialogTitle>
          <DialogDescription>Eu monto a imagem e mostro para você. Só sai com o seu OK.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={id}>Sobre o quê? (opcional)</Label>
          <Textarea id={id} rows={3} maxLength={400} placeholder="Hoje tem feijoada até as 15h, R$ 35" value={pedido} onChange={(e) => setPedido(e.target.value)} />
        </div>
        <div className="grid gap-2">
          <Button type="button" variant="outline" className="justify-self-start max-md:min-h-11" aria-expanded={escolhendo} onClick={() => setEscolhendo(!escolhendo)}>
            {mediaId ? "Trocar a foto escolhida" : "Escolher a foto"}
          </Button>
          {!escolhendo && !mediaId && <p className="text-muted-foreground text-sm">Se você não escolher, eu pego a melhor da sua galeria.</p>}
          {escolhendo && (
            <MediaPicker media={media} selected={mediaId} onPick={(m) => setMediaId(mediaId === m._id ? undefined : m._id)} title="Foto, ou vídeo de 3 a 60 segundos" />
          )}
        </div>
        <AvisoDeErro falha={falha} assunto="pedir um story" guardado={pedido.trim() || mediaId ? "O que você escreveu e escolheu continua aqui." : undefined} />
        <DialogFooter className="max-md:[&_button]:min-h-11">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Voltar
          </Button>
          <Button className="bg-ember hover:bg-ember/90 text-white" onClick={() => void pedir()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Fazer o story
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Em Posts: os stories avulsos, fora da contagem de posts. Os que esperam o dono vêm antes da fila; os marcados e os da
 * última semana, depois dela.
 */
export function StoriesSection({ businessId, esperando }: { businessId: Id<"businesses">; esperando: boolean }) {
  const todos = useQuery(api.storiesAvulsos.list, { businessId });
  const stories = todos?.filter((s) => (s.situacao === "montando" || s.situacao === "aprovacao") === esperando);
  if (!stories?.length) return null;
  const id = esperando ? "stories-esperando" : "stories";
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="font-display text-lg leading-tight">
        {esperando ? "Stories esperando você" : "Stories"}
      </h2>
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {stories.map((s) => (
          <StoryCard key={s._id} story={s} />
        ))}
      </div>
    </section>
  );
}

/** No post que já saiu: põe ele também nos stories. */
export function PostToStory({ post }: { post: Pick<Doc<"posts">, "_id" | "businessId" | "title"> }) {
  const ask = useMutation(api.storiesAvulsos.ask);
  const canCreate = useCan("conteudo_criar");
  const [busy, setBusy] = useState(false);
  const { falha, falhou, deuCerto, limpar } = useFalha();
  if (!canCreate) return null;
  return (
    <div className="grid gap-2">
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start max-md:min-h-11"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          limpar();
          void ask({ businessId: post.businessId, pedido: `story do post ${post.title}`, postId: post._id })
            .then(() => {
              deuCerto();
              toast.success("Estou montando o story deste post. Ele aparece em Posts, em Stories, para você dar o OK.");
            })
            .catch((e) => falhou(e, "Não consegui fazer o story agora. Tente de novo."))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <CirclePlus />} Pôr no story
      </Button>
      <AvisoDeErro falha={falha} assunto="pôr um post no story" guardado="O post continua como estava." />
    </div>
  );
}
