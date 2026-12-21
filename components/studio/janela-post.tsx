"use client";

import { useAction, useQuery } from "convex/react";
import { Check, ImagePlus, Loader2, WandSparkles, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { PostStep } from "@/components/first-post/post-step";
import { BigButton, DentroDoFluxo, QuietButton, StepShell, Waiting } from "@/components/first-post/shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { MAX_ESCOLHIDAS } from "@/convex/lib/firstPostText";
import { preferEnhanced } from "@/convex/lib/imageAi";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { UserError } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import { AvisoDeFoto, MelhorarFotoButton, type MediaRow } from "./melhorar-foto";
import type { IgState, PostRow } from "./post-meta";
import { FalhasDeEnvio, useUpload } from "./use-upload";

type Props = {
  business: Doc<"businesses">;
  ig: IgState;
  posts: PostRow[] | undefined;
  postId: string | null;
  novo: boolean;
  /** Fotos que já chegam escolhidas (vindas de Fotos). */
  fotos: string[];
  onPost: (id: string) => void;
  onNovo: () => void;
  onClose: () => void;
};

/** A janela única dos posts: pedir, ver, mudar e postar sem trocar de tela. */
export function JanelaPost({ business, ig, posts, postId, novo, fotos, onPost, onNovo, onClose }: Props) {
  const router = useRouter();
  const post = postId ? posts?.find((p) => p._id === postId) : undefined;
  const aberta = novo || Boolean(postId && (posts === undefined || post));
  return (
    <Dialog open={aberta} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-auto sm:max-h-[92dvh] sm:max-w-4xl sm:rounded-3xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Tocar num aviso não fecha o post que a pessoa está vendo.
        onInteractOutside={(e) => (e.target as Element | null)?.closest?.("[data-sonner-toaster]") && e.preventDefault()}
      >
        <header className="flex items-center justify-between gap-3 py-2 pr-2 pl-5 sm:pl-6">
          <DialogTitle className="font-display text-xl">{post ? "Seu post" : "Fazer um post"}</DialogTitle>
          <DialogDescription className="sr-only">Veja, mude e poste sem sair desta janela.</DialogDescription>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="size-12" aria-label="Fechar">
              <X className="size-5" />
            </Button>
          </DialogClose>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DentroDoFluxo value={true}>
            {post ? (
              <PostStep
                key={post._id}
                business={business}
                post={post}
                instagramConnected={Boolean(ig?.connected)}
                onConnectInstagram={() => router.push("/configuracoes#integracoes")}
                onDone={onClose}
                fluxo={{ onOutro: onNovo }}
              />
            ) : novo ? (
              <NovoPost business={business} fotos={fotos} onPronto={onPost} onClose={onClose} />
            ) : (
              <StepShell title="Só um instante">
                <Waiting>Abrindo o post…</Waiting>
              </StepShell>
            )}
          </DentroDoFluxo>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type Pedido = { ids: Id<"media">[]; brief: string; video: boolean };

function NovoPost({ business, fotos, onPronto, onClose }: { business: Doc<"businesses">; fotos: string[]; onPronto: (id: string) => void; onClose: () => void }) {
  const businessId = business._id;
  const media = useQuery(api.media.list, { businessId });
  const comFotos = useAction(api.firstPost.createFromMedia);
  const semFotos = useAction(api.nina.createPost);
  const canUpload = useCan("midia_enviar");
  const say = useRaviVoice();
  const campo = useId();
  const input = useRef<HTMLInputElement>(null);
  const [ids, setIds] = useState<Id<"media">[]>(fotos as Id<"media">[]);
  const [brief, setBrief] = useState("");
  const [video, setVideo] = useState(false);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const { falha, falhou, limpar } = useFalha();
  const aberta = useRef(true);
  useEffect(() => {
    aberta.current = true;
    return () => {
      aberta.current = false;
    };
  }, []);
  const enviado = useRef<Pedido | null>(null);
  const envio = useUpload(businessId, (id) => setIds((l) => (l.includes(id) || l.length >= MAX_ESCOLHIDAS ? l : [...l, id])));

  const escolhidas = ids.flatMap((id) => media?.find((m) => m._id === id) ?? []);
  const ruim = escolhidas.find((m) => m.status === "erro");
  const lendo = envio.uploading > 0 || escolhidas.length < ids.length || escolhidas.some((m) => m.status !== "pronto");

  // O pedido espera a leitura das fotos e sai uma vez só; o post abre aqui mesmo quando fica pronto.
  useEffect(() => {
    if (!pedido || enviado.current === pedido || (pedido.ids.length > 0 && lendo && !ruim)) return;
    enviado.current = pedido;
    const naoDeu = (e: unknown) => {
      const { texto } = falhou(e, "Não consegui fazer o post agora. Tente de novo.");
      setPedido(null);
      // Fechou a janela para ver depois: sem isto, a pessoa ficaria esperando um post que não vem.
      if (!aberta.current) toast.error(say(texto), { description: "O post que você pediu não ficou pronto.", duration: 15000 });
    };
    // A foto que não abriu sai da escolha: ela nem aparece na lista, então a pessoa não teria como tirar.
    if (ruim)
      return void Promise.resolve().then(() => {
        setIds((l) => l.filter((id) => id !== ruim._id));
        naoDeu(new UserError("Não consegui abrir esse arquivo, então tirei ele do post. Escolha outra foto."));
      });
    const formato = pedido.video ? { format: "reel" as const } : {};
    const texto = pedido.brief.trim() ? { brief: pedido.brief } : {};
    (pedido.ids.length ? comFotos({ businessId, mediaIds: pedido.ids, ...texto, ...formato }) : semFotos({ businessId, ...texto, ...formato })).then((id) => {
      // Fechou para ver depois: pode estar olhando outro post. Só avisa; quem abre é a pessoa.
      if (aberta.current) onPronto(id);
      else toast.success(say("O post que você pediu ficou pronto."), { duration: 15000, action: { label: "Ver", onClick: () => onPronto(id) } });
    }, naoDeu);
  }, [pedido, lendo, ruim, businessId, comFotos, semFotos, onPronto, say, falhou]);

  if (pedido)
    return (
      <StepShell key="fazendo" title="Estou fazendo o seu post">
        {escolhidas.length > 0 && <Fileira fotos={escolhidas} />}
        <Waiting>{lendo && pedido.ids.length > 0 ? "Olhando as suas fotos…" : "Escrevendo e montando. Leva cerca de um minuto."}</Waiting>
        <p className="text-base">Ele aparece aqui. Se precisar sair, pode fechar: o post fica em Posts esperando você.</p>
        <QuietButton onClick={onClose}>Fechar e ver depois</QuietButton>
      </StepShell>
    );

  const disponiveis = preferEnhanced(media?.filter((m) => !m.excluded && m.status !== "erro") ?? [], ids);
  const trocar = (id: Id<"media">) => setIds((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length >= MAX_ESCOLHIDAS ? l : [...l, id]));
  const vazio = media !== undefined && disponiveis.length === 0 && envio.uploading === 0;
  const umaFoto = escolhidas.length === 1 ? escolhidas[0] : undefined;
  const fazer = () => {
    limpar();
    setPedido({ ids, brief, video });
  };

  return (
    <StepShell key="pedir" title={vazio ? "Mande uma foto do que você vende" : "Sobre o que vai ser?"} focusTitle={false}>
      <input
        ref={input}
        type="file"
        accept="image/*,video/*,.heic,.heif"
        multiple
        className="hidden"
        aria-label="Escolher fotos ou vídeos"
        onChange={(e) => {
          void envio.upload(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="grid gap-2">
        <label htmlFor={campo} className="text-muted-foreground text-base">
          Se quiser, me conte. Se não, eu escolho.
        </label>
        <Textarea id={campo} rows={2} maxLength={200} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Exemplo: promoção de sexta, R$ 25" className="bg-card rounded-2xl p-4 text-lg md:text-lg" />
      </div>

      <div className="grid gap-2">
        <p className="text-base font-medium" aria-live="polite">
          {ids.length === 0 ? "Fotos: toque nas que você quer, ou deixe que eu escolho" : ids.length === 1 ? "1 foto escolhida" : `${ids.length} fotos, num post só`}
        </p>
        <ul className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          {canUpload && (
            <li className="shrink-0">
              <button
                type="button"
                onClick={() => input.current?.click()}
                className="border-ember/50 text-ember focus-visible:ring-ring/60 grid h-32 w-28 place-items-center rounded-2xl border-2 border-dashed p-2 text-center text-sm font-medium outline-none focus-visible:ring-2"
              >
                <span className="grid justify-items-center gap-1.5">
                  {envio.uploading > 0 ? <Loader2 className="size-6 animate-spin" aria-hidden="true" /> : <ImagePlus className="size-6" aria-hidden="true" />}
                  {envio.uploading > 0 ? "Enviando…" : "Mandar foto nova"}
                </span>
              </button>
            </li>
          )}
          {disponiveis.slice(0, 40).map((m) => (
            <li key={m._id} className="shrink-0">
              <Escolha m={m} ordem={ids.indexOf(m._id) + 1} onClick={() => trocar(m._id)} />
            </li>
          ))}
        </ul>
        <FalhasDeEnvio envio={envio} onOutra={() => input.current?.click()} />
        {umaFoto && (
          <div className="grid gap-2">
            <AvisoDeFoto m={umaFoto} />
            <MelhorarFotoButton m={umaFoto} onUsar={(id) => setIds([id])} />
          </div>
        )}
      </div>

      {escolhidas.length > 1 && escolhidas.every((m) => m.kind === "image") && (
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Como você quer o post">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={video === v}
              onClick={() => setVideo(v)}
              className={cn("min-h-12 rounded-2xl border px-3 text-base", video === v ? "border-foreground bg-foreground text-background" : "bg-card")}
            >
              {v ? "Fazer um vídeo" : "Fotos para passar"}
            </button>
          ))}
        </div>
      )}

      <AvisoDeErro falha={falha} assunto="fazer um post" guardado={brief.trim() || ids.length ? "O que você escreveu e escolheu continua aqui." : undefined} />
      <BigButton disabled={vazio || envio.uploading > 0} onClick={fazer}>
        <WandSparkles aria-hidden="true" /> {falha && ["internet", "ocupado", "falha"].includes(falha.tipo) ? "Tentar de novo" : "Fazer o post"}
      </BigButton>
    </StepShell>
  );
}

function Imagem({ m, className }: { m: MediaRow; className?: string }) {
  return m.kind === "image" && m.url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={imageSrc(m.url)} alt="" loading="lazy" className={cn("h-full w-full object-cover", className)} />
  ) : (
    <span className="grid h-full w-full place-items-center bg-stone-800 text-sm text-white">Vídeo</span>
  );
}

function Escolha({ m, ordem, onClick }: { m: MediaRow; ordem: number; onClick: () => void }) {
  const on = ordem > 0;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={m.dishes?.[0] ?? m.description ?? (m.kind === "video" ? "Vídeo" : "Foto")}
      onClick={onClick}
      className={cn("focus-visible:ring-ring/60 relative block h-32 w-28 overflow-hidden rounded-2xl outline-none focus-visible:ring-4", on && "ring-ember ring-4 ring-inset")}
    >
      <Imagem m={m} className={on ? "opacity-90" : undefined} />
      {on && <span className="border-ember pointer-events-none absolute inset-0 rounded-2xl border-4" aria-hidden="true" />}
      {on && (
        <span className="bg-ember absolute top-2 right-2 grid size-7 place-items-center rounded-full text-white" aria-hidden="true">
          <Check className="size-4" strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

function Fileira({ fotos }: { fotos: MediaRow[] }) {
  return (
    <div className="flex justify-center -space-x-6" aria-hidden="true">
      {fotos.slice(0, 4).map((m) => (
        <div key={m._id} className="border-background h-36 w-28 overflow-hidden rounded-2xl border-4 shadow-md">
          <Imagem m={m} />
        </div>
      ))}
    </div>
  );
}
