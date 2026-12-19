"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Copy, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { deliver } from "@/components/studio/post-download-menu";
import { PostPreview } from "@/components/studio/post-media";
import type { PostRow } from "@/components/studio/post-meta";
import { isPromiseBlockedPost } from "@/components/studio/promise-block-actions";
import { renderAndUploadSlides } from "@/components/studio/publish-slides";
import { renderSlide } from "@/components/studio/render-slide";
import { StoryChoice, useStoryChoice } from "@/components/studio/story-choice";
import { usePostActions, type PostActions } from "@/components/studio/use-post-actions";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { captionWithTags } from "@/convex/lib/instagram";
import { errorMessage } from "@/lib/errors";
import { slug } from "@/lib/export-post";
import { BigButton, ErrorNote, QuietButton, SecondButton, StepShell, useSeconds, Waiting } from "./shell";

type View = "ver" | "mudar" | "postar" | "postando" | "guardar" | "guardado";

/** O Instagram costuma responder em segundos; passou disto, a tela libera a pessoa. */
const POSTING_LIMIT_S = 150;

type Props = {
  business: Doc<"businesses">;
  post: PostRow;
  instagramConnected: boolean;
  onConnectInstagram: () => void;
  onChangePhoto: () => void;
  onDone: () => void;
};

export function PostStep({ business, post, instagramConnected, onConnectInstagram, onChangePhoto, onDone }: Props) {
  const a = usePostActions(post, { ig: { connected: instagramConnected, autoPublish: false }, brandKit: business.brandKit });
  const checkText = useMutation(api.firstPost.checkText);
  const approve = useMutation(api.posts.approveWith);
  const prepare = usePrepareImages(a);
  const [view, setView] = useState<View>("ver");
  const [now, setNow] = useState(() => Date.now());
  const options = useQuery(api.posts.approvalOptions, instagramConnected && view === "postar" ? { postId: post._id } : "skip");
  const story = useStoryChoice(options?.story, now, now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const goTo = (next: View) => {
    setError(null);
    setNow(Date.now());
    setView(next);
  };

  async function like() {
    setBusy(true);
    setError(null);
    try {
      // Texto com promessa fora do cadastro: o post ganha o aviso e a tela pergunta se é verdade.
      if (await checkText({ postId: post._id })) goTo(instagramConnected ? "postar" : "guardar");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function postNow() {
    setBusy(true);
    setError(null);
    try {
      await prepare();
      await approve({ postId: post._id, quando: "agora", story: story.on });
      goTo("postando");
    } catch {
      setError("Não consegui postar agora. Nada foi para o Instagram. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (isPromiseBlockedPost(post)) {
    return (
      <PromiseQuestion
        post={post}
        instagramConnected={instagramConnected}
        prepare={prepare}
        onTrue={() => goTo(instagramConnected ? "postando" : "guardar")}
        onRemoved={() => goTo("ver")}
      />
    );
  }

  if (view === "postando") return <Posting post={post} onDone={onDone} onKeep={() => goTo("guardar")} onBack={() => goTo("ver")} />;

  if (view === "guardar" || view === "guardado") {
    return (
      <KeepPost
        a={a}
        saved={view === "guardado"}
        onSaved={() => {
          goTo("guardado");
          // Aprova em segundo plano: se falhar, o post segue em Posts esperando o ok, e nada é dito a mais.
          if (post.status === "aprovacao")
            void prepare()
              .catch(() => undefined)
              .then(() => approve({ postId: post._id, quando: "agora" }))
              .catch(() => undefined);
        }}
        onConnectInstagram={instagramConnected ? undefined : onConnectInstagram}
        onDone={onDone}
      />
    );
  }

  if (view === "mudar") return <ChangePost post={post} onChangePhoto={onChangePhoto} onBack={() => goTo("ver")} />;

  if (view === "postar") {
    return (
      <StepShell key="postar" title="Posso postar agora no seu Instagram?">
        {error && <ErrorNote>{error}</ErrorNote>}
        <StoryChoice a={a} choice={story} disabled={busy} />
        <BigButton busy={busy} onClick={() => void postNow()}>
          Postar agora
        </BigButton>
        <SecondButton disabled={busy} onClick={onDone}>
          Depois
        </SecondButton>
        <p className="text-muted-foreground text-base">Se deixar para depois, ele fica guardado em Posts e só sai quando você disser.</p>
      </StepShell>
    );
  }

  return (
    <StepShell key="ver" title="Olha como ficou">
      <PostPreview a={a} />
      <PostText post={post} />
      {error && <ErrorNote>{error}</ErrorNote>}
      <BigButton busy={busy} onClick={() => void like()}>
        Gostei
      </BigButton>
      <SecondButton disabled={busy} onClick={() => goTo("mudar")}>
        Quero mudar
      </SecondButton>
    </StepShell>
  );
}

const fullText = (post: PostRow) => captionWithTags(post.caption, post.hashtags);

function PostText({ post }: { post: PostRow }) {
  return <p className="bg-card rounded-2xl border p-4 text-base break-words whitespace-pre-wrap">{fullText(post)}</p>;
}

/** As imagens finais sobem antes de aprovar: a publicação nunca roda sem elas (mesmo caminho de Posts). */
function usePrepareImages(a: PostActions) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  const saveSlides = useMutation(api.posts.saveSlides);
  const setSlideImages = useMutation(api.posts.setSlideImages);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  return async () => {
    if (!feedSlides) return;
    if (!post.slides?.length) await saveSlides({ postId: post._id, slides: feedSlides as NonNullable<Doc<"posts">["slides"]>, aspect: feedAspect });
    const storageIds = await renderAndUploadSlides(feedSlides, feedAspect, resolveMedia, () => generateUploadUrl());
    await setSlideImages({ postId: post._id, storageIds });
  };
}

function ChangePost({ post, onChangePhoto, onBack }: { post: PostRow; onChangePhoto: () => void; onBack: () => void }) {
  const requestChange = useAction(api.firstPost.requestChange);
  const updateDraft = useMutation(api.posts.updateDraft);
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Saída quando a IA não responde: a própria pessoa ajusta o texto.
  const [byHand, setByHand] = useState<string | null>(null);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      onBack();
    } catch (e) {
      setError(errorMessage(e, "Não consegui mudar agora. Seu post continua como estava."));
      setBusy(false);
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (byHand !== null) void run(() => updateDraft({ postId: post._id, caption: byHand.trim() }));
    else void run(() => requestChange({ postId: post._id, pedido: asked }));
  };
  const value = byHand ?? asked;

  return (
    <StepShell key="mudar" title="O que você quer mudar?">
      <form onSubmit={submit} className="space-y-5">
        <p id="mudar-ajuda">{byHand === null ? "Escreva do seu jeito." : "Mude o texto aqui embaixo."}</p>
        <Textarea
          aria-labelledby="passo-titulo"
          aria-describedby="mudar-ajuda"
          rows={byHand === null ? 4 : 8}
          maxLength={byHand === null ? 500 : 2200}
          placeholder={byHand === null ? "Exemplo: diga que também faço por encomenda" : undefined}
          value={value}
          onChange={(e) => (byHand === null ? setAsked(e.target.value) : setByHand(e.target.value))}
          disabled={busy}
          className="bg-card rounded-2xl p-4 text-lg md:text-lg"
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        {busy && <Waiting>Mudando o seu post…</Waiting>}
        <BigButton type="submit" busy={busy} disabled={!value.trim()}>
          {byHand === null ? "Mudar" : "Salvar"}
        </BigButton>
        {error && byHand === null && (
          <SecondButton type="button" onClick={() => setByHand(post.caption)}>
            Escrever o texto eu mesmo
          </SecondButton>
        )}
        {!busy && (
          <>
            <QuietButton type="button" onClick={onChangePhoto}>
              Trocar a foto
            </QuietButton>
            <QuietButton type="button" onClick={onBack}>
              Voltar
            </QuietButton>
          </>
        )}
      </form>
    </StepShell>
  );
}

/** O texto promete algo que não está no cadastro: uma pergunta de sim ou não, sem falar em regra. */
function PromiseQuestion({
  post,
  instagramConnected,
  prepare,
  onTrue,
  onRemoved,
}: {
  post: PostRow;
  instagramConnected: boolean;
  prepare: () => Promise<void>;
  onTrue: () => void;
  onRemoved: () => void;
}) {
  const resolve = useMutation(api.posts.resolvePromiseBlock);
  const requestChange = useAction(api.firstPost.requestChange);
  const [busy, setBusy] = useState<"sim" | "nao" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const terms = post.publishBlock?.terms ?? [];
  const said = terms[0]?.sentence ?? terms[0]?.label ?? "";

  async function run(which: "sim" | "nao", task: () => Promise<unknown>) {
    setBusy(which);
    setError(null);
    try {
      await task();
      if (which === "sim") onTrue();
      else onRemoved();
    } catch (e) {
      setError(errorMessage(e, "Não consegui agora. Tente de novo."));
      setBusy(null);
    }
  }

  return (
    <StepShell key="promessa" title="Isto é verdade?">
      <p>O post diz:</p>
      <p className="bg-card rounded-2xl border p-4 break-words">“{said}”</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      <BigButton
        busy={busy === "sim"}
        disabled={busy !== null}
        onClick={() =>
          void run("sim", async () => {
            // Sem Instagram as imagens não são publicadas: falhar aqui não impede de seguir.
            await prepare().catch((e: unknown) => {
              if (instagramConnected) throw e;
            });
            const out = await resolve({ postId: post._id, action: "oferta" });
            if (!out.ok) throw new Error("recusado");
          })
        }
      >
        {instagramConnected ? "Sim, pode postar" : "Sim, é verdade"}
      </BigButton>
      <SecondButton
        disabled={busy !== null}
        onClick={() => void run("nao", () => requestChange({ postId: post._id, pedido: `Tire do post esta informação, que não é verdade: ${terms.map((t) => t.sentence || t.label).join("; ")}` }))}
      >
        {busy === "nao" && <Loader2 className="animate-spin" aria-hidden="true" />} Não, tire isso
      </SecondButton>
    </StepShell>
  );
}

/** Só diz que publicou quando o Instagram confirmou. */
function Posting({ post, onDone, onKeep, onBack }: { post: PostRow; onDone: () => void; onKeep: () => void; onBack: () => void }) {
  const seconds = useSeconds();
  const status: string = post.status;
  if (status === "publicado" && post.publishMode === "instagram") {
    return (
      <StepShell key="publicado" title="Pronto! Seu post está no Instagram">
        <p className="flex items-center gap-3">
          <CheckCircle2 className="text-basil size-7 shrink-0" aria-hidden="true" /> O primeiro já foi.
        </p>
        <BigButton onClick={onDone}>Ver meus posts</BigButton>
      </StepShell>
    );
  }
  // Voltou para a fila (o Instagram recusou) ou saiu sem Instagram: nada foi publicado.
  const refused = status === "aprovacao" || status === "aprovado" || status === "publicado";
  if (refused) {
    return (
      <StepShell key="recusado" title="Ainda não foi para o Instagram">
        <p>O Instagram não aceitou o post desta vez. Ele continua guardado. Você pode salvar a foto e postar por lá.</p>
        <BigButton onClick={onKeep}>Guardar a foto e o texto</BigButton>
        {status === "aprovacao" && <SecondButton onClick={onBack}>Tentar de novo</SecondButton>}
      </StepShell>
    );
  }
  if (seconds >= POSTING_LIMIT_S || post.publishBlock) {
    return (
      <StepShell key="demora" title="O Instagram está demorando">
        <p>Eu continuo tentando. Pode fechar esta tela e olhar daqui a pouco em Posts.</p>
        <BigButton onClick={onDone}>Ver meus posts</BigButton>
      </StepShell>
    );
  }
  return (
    <StepShell key="postando" title="Estou postando no seu Instagram">
      <Waiting>Leva um minutinho.</Waiting>
    </StepShell>
  );
}

const withTimeout = <T,>(task: Promise<T>, ms: number) =>
  Promise.race([task, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("demorou")), ms))]);

/** Foto no celular e texto copiado, num toque só. A foto é preparada antes, para o toque valer no iPhone. */
function KeepPost({
  a,
  saved,
  onSaved,
  onConnectInstagram,
  onDone,
}: {
  a: PostActions;
  saved: boolean;
  onSaved: () => void;
  onConnectInstagram?: () => void;
  onDone: () => void;
}) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  // A foto final fica como estava ao abrir a tela: aprovar em segundo plano não a refaz.
  const [source] = useState({ feedSlides, feedAspect, resolveMedia, name: slug(post.title) || "post" });
  const [files, setFiles] = useState<File[] | "falhou" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const work = async () => {
      if (!source.feedSlides?.length) throw new Error("sem imagem");
      const out: File[] = [];
      for (const [i, s] of source.feedSlides.entries()) {
        const blob = await renderSlide(s, source.feedAspect, source.resolveMedia, "image/jpeg");
        out.push(new File([blob], `${source.name}${i ? `-${i + 1}` : ""}.jpg`, { type: "image/jpeg" }));
      }
      return out;
    };
    withTimeout(work(), 40_000).then(
      (f) => alive && setFiles(f),
      () => alive && setFiles("falhou"),
    );
    return () => {
      alive = false;
    };
  }, [source, attempt]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(fullText(post));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function keep() {
    if (!Array.isArray(files)) return;
    setError(null);
    await copy();
    try {
      if (await deliver(files)) onSaved();
      else setError("A foto ainda não foi guardada. Toque no botão de novo.");
    } catch {
      setError("Não consegui guardar a foto. Toque no botão de novo.");
    }
  }

  const copyNote = copied === false && <ErrorNote>Não consegui copiar o texto. Segure o dedo em cima dele e toque em Copiar.</ErrorNote>;

  if (saved) {
    return (
      <StepShell key="guardado" title="Pronto! Agora é só postar">
        <p>{copied ? "A foto está com você e o texto está copiado." : "A foto está com você."} Abra o Instagram ou o WhatsApp, escolha a foto e cole o texto.</p>
        {copyNote}
        <PostText post={post} />
        <SecondButton onClick={() => void copy()}>
          <Copy aria-hidden="true" /> Copiar o texto de novo
        </SecondButton>
        <BigButton onClick={onDone}>Ver meus posts</BigButton>
      </StepShell>
    );
  }
  return (
    <StepShell key="guardar" title="Seu post está pronto!">
      <p>Guarde a foto e copie o texto. Depois é só colar no Instagram ou no WhatsApp.</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {copyNote}
      {files === "falhou" ? (
        <>
          <ErrorNote>Não consegui preparar a foto. Confira a internet.</ErrorNote>
          <BigButton
            onClick={() => {
              setFiles(null);
              setAttempt(attempt + 1);
            }}
          >
            Tentar de novo
          </BigButton>
          <QuietButton onClick={onDone}>Ver meus posts</QuietButton>
        </>
      ) : (
        <BigButton busy={files === null} onClick={() => void keep()}>
          {files === null ? "Preparando a foto…" : "Guardar foto e copiar o texto"}
        </BigButton>
      )}
      {onConnectInstagram && <SecondButton onClick={onConnectInstagram}>Conectar meu Instagram</SecondButton>}
    </StepShell>
  );
}
