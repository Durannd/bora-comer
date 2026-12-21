"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AvisoDeErro, FalarComAEquipe, useFalha } from "@/components/app/aviso-de-erro";
import { EscolherHorario } from "@/components/studio/escolher-horario";
import { FotosDoPost } from "@/components/studio/melhorar-foto";
import { PostAberto } from "@/components/studio/post-aberto";
import { deliver } from "@/components/studio/post-download-menu";
import { PostThumb } from "@/components/studio/post-media";
import type { PostRow } from "@/components/studio/post-meta";
import { isPromiseBlockedPost } from "@/components/studio/promise-block-actions";
import { renderAndUploadSlides } from "@/components/studio/publish-slides";
import { renderSlide } from "@/components/studio/render-slide";
import { StoryChoice, useStoryChoice } from "@/components/studio/story-choice";
import { TextoNaFoto } from "@/components/studio/texto-na-foto";
import { TextosDoPost } from "@/components/studio/textos-do-post";
import { usePostActions, type PostActions } from "@/components/studio/use-post-actions";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { captionWithTags } from "@/convex/lib/instagram";
import { formatWhenBr } from "@/convex/lib/schedule";
import { slug } from "@/lib/export-post";
import { BigButton, ErrorNote, QuietButton, SecondButton, StepShell, useSeconds, Waiting } from "./shell";

type View = "ver" | "postar" | "dia" | "postando" | "agendado" | "guardar" | "guardado";

/** O Instagram costuma responder em segundos; passou disto, a tela libera a pessoa. */
const POSTING_LIMIT_S = 150;
/** O Reel ainda é montado depois do toque. */
const POSTING_REEL_LIMIT_S = 420;

type Props = {
  business: Doc<"businesses">;
  post: PostRow;
  instagramConnected: boolean;
  onConnectInstagram: () => void;
  onChangePhoto?: () => void;
  onDone: () => void;
  /** Na janela de posts: tudo numa tela só, com agendar e apagar. O primeiro post segue uma pergunta por vez. */
  fluxo?: { onOutro: () => void };
};

export function PostStep({ business, post, instagramConnected, onConnectInstagram, onChangePhoto, onDone, fluxo }: Props) {
  const a = usePostActions(post, { ig: { connected: instagramConnected, autoPublish: false }, brandKit: business.brandKit });
  const checkText = useMutation(api.firstPost.checkText);
  const approve = useMutation(api.posts.approveWith);
  const prepare = usePrepareImages(a);
  const [view, setView] = useState<View>("ver");
  const [now, setNow] = useState(() => Date.now());
  /** Na demonstração sem Instagram ligado, postar é de mentira e segue o mesmo caminho. */
  const podePostar = instagramConnected || Boolean(business.isDemo);
  const options = useQuery(api.posts.approvalOptions, podePostar && a.canPublish && (post.status === "aprovacao" || post.status === "aprovado") && (fluxo || view === "postar") ? { postId: post._id } : "skip");
  const story = useStoryChoice(options?.story, now, now);
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  /** Texto aberto na foto: seguir agora levaria o antigo. */
  const [editando, setEditando] = useState(false);

  const goTo = (next: View) => {
    limpar();
    setNow(Date.now());
    setView(next);
  };

  async function like() {
    setBusy(true);
    limpar();
    try {
      // Texto com promessa fora do cadastro: o post ganha o aviso e a tela pergunta se é verdade.
      const ok = await checkText({ postId: post._id });
      deuCerto();
      if (ok) goTo(podePostar ? "postar" : "guardar");
    } catch (e) {
      falhou(e, "Não consegui seguir agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function postar(quando: "agora" | "sugerido" | number) {
    setBusy(true);
    limpar();
    try {
      // Promessa fora do cadastro: a tela troca sozinha para a pergunta.
      if (!(await checkText({ postId: post._id }))) return;
      await prepare();
      await approve({ postId: post._id, quando, story: story.on });
      deuCerto();
      goTo(quando === "agora" ? "postando" : "agendado");
    } catch (e) {
      falhou(e, quando === "agora" ? "Não consegui postar agora. Tente de novo." : "Não consegui agendar agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  /** Em segundo plano: se falhar, o post segue em Posts esperando, e nada é dito a mais. */
  const aprovarSemPostar = () => {
    if (post.status === "aprovacao")
      void prepare()
        .catch(() => undefined)
        .then(() => approve({ postId: post._id, quando: "agora" }))
        .catch(() => undefined);
  };

  // Se a conexão caiu no meio, o pedido pode ter chegado: aí não dá para garantir que nada saiu.
  const aviso = <AvisoDeErro falha={falha} assunto="aprovar um post" guardado={falha?.tipo === "internet" ? "Seu post continua guardado em Posts." : "Seu post continua guardado e nada foi para o Instagram."} />;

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

  if (view === "postando") return <Posting a={a} simulado={Boolean(business.isDemo)} onDone={onDone} onOutro={fluxo?.onOutro} onKeep={() => goTo("guardar")} onBack={() => goTo("ver")} />;

  if (view === "guardar" || view === "guardado") {
    return (
      <KeepPost
        a={a}
        saved={view === "guardado"}
        onAprovar={aprovarSemPostar}
        onSaved={() => {
          goTo("guardado");
          aprovarSemPostar();
        }}
        onConnectInstagram={instagramConnected ? undefined : onConnectInstagram}
        onDone={onDone}
        onOutro={fluxo?.onOutro}
      />
    );
  }

  if (view === "agendado") {
    return (
      <Feito a={a} title={`Pronto! Seu post sai ${formatWhenBr(post.scheduledFor)}`} onOutro={fluxo?.onOutro} onDone={onDone}>
        Eu posto sozinho nessa hora. Para mudar o horário, é só abrir a Agenda.
      </Feito>
    );
  }

  if (view === "dia") {
    return (
      <StepShell key="dia" title="Que dia você quer postar?">
        {aviso}
        {options ? (
          <EscolherHorario inicial={options.suggestedAt} hours={options.hours} busy={busy} acao="Agendar" onEscolher={(at) => void postar(at)} />
        ) : (
          <Waiting>Só um instante.</Waiting>
        )}
        <QuietButton disabled={busy} onClick={() => goTo("ver")}>
          Voltar
        </QuietButton>
      </StepShell>
    );
  }

  if (fluxo) {
    return (
      <PostAberto
        a={a}
        business={business}
        busy={busy}
        erro={aviso}
        sugerido={options?.label ?? null}
        podePostar={podePostar}
        story={<StoryChoice a={a} choice={story} disabled={busy} />}
        onPostar={(quando) => void postar(quando)}
        onOutroDia={() => goTo("dia")}
        onGuardar={() => (post.status === "aprovado" ? goTo("guardar") : void like())}
        onApagado={onDone}
      />
    );
  }

  if (view === "postar") {
    return (
      <StepShell key="postar" title="Posso postar agora no seu Instagram?">
        {aviso}
        <StoryChoice a={a} choice={story} disabled={busy} />
        <BigButton busy={busy} onClick={() => void postar("agora")}>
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
      <TextoNaFoto a={a} onEditing={setEditando} />
      <FotosDoPost post={post} />
      <TextosDoPost post={post} canEdit />
      {aviso}
      <BigButton busy={busy} disabled={editando} onClick={() => void like()}>
        Gostei
      </BigButton>
      {onChangePhoto && (
        <SecondButton disabled={busy} onClick={onChangePhoto}>
          Trocar a foto
        </SecondButton>
      )}
    </StepShell>
  );
}

function Miniatura({ a }: { a: PostActions }) {
  return <PostThumb a={a} badge={false} className="mx-auto w-40 rounded-2xl shadow-lg" />;
}

/** Fim do caminho: o que aconteceu com o post e o convite para o próximo. */
function Feito({ a, title, children, onOutro, onDone }: { a: PostActions; title: string; children: ReactNode; onOutro?: () => void; onDone: () => void }) {
  return (
    <StepShell key="feito" title={title}>
      <div className="relative mx-auto w-fit py-2">
        <Miniatura a={a} />
        <span className="bg-basil animate-in zoom-in-50 absolute -right-4 -bottom-2 grid size-14 place-items-center rounded-full text-white shadow-lg duration-300 motion-reduce:animate-none" aria-hidden="true">
          <Check className="size-8" strokeWidth={3} />
        </span>
      </div>
      <p>{children}</p>
      {onOutro ? (
        <>
          <p className="font-medium">Quer fazer outro?</p>
          <BigButton onClick={onOutro}>Fazer outro post</BigButton>
          <SecondButton onClick={onDone}>Ver meus posts</SecondButton>
        </>
      ) : (
        <BigButton onClick={onDone}>Ver meus posts</BigButton>
      )}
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
    // Já aprovado (Instagram ligado depois): as imagens foram feitas na aprovação.
    if (!feedSlides || post.status !== "aprovacao") return;
    if (!post.slides?.length) await saveSlides({ postId: post._id, slides: feedSlides as NonNullable<Doc<"posts">["slides"]>, aspect: feedAspect });
    const storageIds = await renderAndUploadSlides(feedSlides, feedAspect, resolveMedia, () => generateUploadUrl());
    await setSlideImages({ postId: post._id, storageIds });
  };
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
  const { falha, falhou, limpar } = useFalha();
  const terms = post.publishBlock?.terms ?? [];
  const said = terms[0]?.sentence ?? terms[0]?.label ?? "";

  async function run(which: "sim" | "nao", task: () => Promise<unknown>) {
    setBusy(which);
    limpar();
    try {
      await task();
      if (which === "sim") onTrue();
      else onRemoved();
    } catch (e) {
      falhou(e, "Não consegui guardar a sua resposta agora. Tente de novo.");
      setBusy(null);
    }
  }

  return (
    <StepShell key="promessa" title="Isto é verdade?">
      <p>O post diz:</p>
      <p className="bg-card rounded-2xl border p-4 break-words">“{said}”</p>
      <AvisoDeErro falha={falha} assunto="aprovar um post" guardado="Seu post continua guardado." />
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
function Posting({ a, simulado, onDone, onOutro, onKeep, onBack }: { a: PostActions; simulado: boolean; onDone: () => void; onOutro?: () => void; onKeep: () => void; onBack: () => void }) {
  const { post } = a;
  const seconds = useSeconds();
  const status: string = post.status;
  if (status === "publicado" && post.publishMode === "instagram") {
    return (
      <Feito a={a} title="Pronto! Seu post está no Instagram" onOutro={onOutro} onDone={onDone}>
        Seus clientes já podem ver.
      </Feito>
    );
  }
  if (status === "publicado" && simulado) {
    return (
      <Feito a={a} title="Pronto! Post feito" onOutro={onOutro} onDone={onDone}>
        Aqui é uma demonstração, então ele não foi para um Instagram de verdade.
      </Feito>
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
  if (seconds >= (post.format === "reel" ? POSTING_REEL_LIMIT_S : POSTING_LIMIT_S) || post.publishBlock) {
    return (
      <StepShell key="demora" title="Está demorando mais que o normal">
        <p>Eu continuo tentando. Pode fechar esta tela e olhar daqui a pouco em Posts.</p>
        <BigButton onClick={onDone}>Ver meus posts</BigButton>
      </StepShell>
    );
  }
  return (
    <StepShell key="postando" title="Estou postando no seu Instagram">
      <Waiting>{etapaDoEnvio(post)}</Waiting>
      <p>Pode fechar esta tela. Eu termino sozinho.</p>
      <SecondButton onClick={onDone}>Ver meus posts</SecondButton>
    </StepShell>
  );
}

/** O que está acontecendo agora: o vídeo é montado antes de ir para o Instagram. */
function etapaDoEnvio(post: PostRow): string {
  if (post.format !== "reel") return "Leva um minutinho.";
  if (post.render.status === "pronto") return "Vídeo pronto. Enviando para o Instagram.";
  const feito = Math.round((post.serverRender?.progress ?? 0) * 100);
  return feito > 0 ? `Montando o vídeo: ${feito}%` : "Montando o vídeo.";
}

const withTimeout = <T,>(task: Promise<T>, ms: number) =>
  Promise.race([task, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("demorou")), ms))]);

/** Foto no celular e texto copiado, num toque só. A foto é preparada antes, para o toque valer no iPhone. */
function KeepPost({
  a,
  saved,
  onAprovar,
  onSaved,
  onConnectInstagram,
  onDone,
  onOutro,
}: {
  a: PostActions;
  saved: boolean;
  /** O vídeo só é montado no servidor depois do "gostei". */
  onAprovar: () => void;
  onSaved: () => void;
  onConnectInstagram?: () => void;
  onDone: () => void;
  onOutro?: () => void;
}) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  // A foto final fica como estava ao abrir a tela: aprovar em segundo plano não a refaz.
  const [source] = useState({ feedSlides, feedAspect, resolveMedia, name: slug(post.title) || "post" });
  const [files, setFiles] = useState<File[] | "falhou" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  const video = a.isReel ? (a.reelReady ? post.render.url : null) : undefined;
  const pediu = useRef(false);
  useEffect(() => {
    if (video !== null || pediu.current) return;
    pediu.current = true;
    onAprovar();
  }, [video, onAprovar]);

  useEffect(() => {
    if (video === null) return;
    let alive = true;
    const work = async () => {
      if (video) {
        const res = await fetch(video);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return [new File([await res.blob()], `${source.name}.mp4`, { type: "video/mp4" })];
      }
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
  }, [source, attempt, video]);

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
        {onOutro && <BigButton onClick={onOutro}>Fazer outro post</BigButton>}
        {onOutro ? <SecondButton onClick={onDone}>Ver meus posts</SecondButton> : <BigButton onClick={onDone}>Ver meus posts</BigButton>}
      </StepShell>
    );
  }
  return (
    <StepShell key="guardar" title="Seu post está pronto!">
      <p>Guarde {a.isReel ? "o vídeo" : "a foto"} e copie o texto. Depois é só colar no Instagram ou no WhatsApp.{a.isReel && files === null ? " Pode fechar esta tela: o vídeo fica esperando você em Posts." : ""}</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {copyNote}
      {files === "falhou" ? (
        <>
          <ErrorNote>
            {attempt === 0
              ? `Não consegui preparar ${a.isReel ? "o vídeo" : "a foto"}. O post continua guardado. Confira a internet e tente de novo.`
              : `Ainda não consegui preparar ${a.isReel ? "o vídeo" : "a foto"}, e não é nada que você fez. O post continua guardado, e o texto você já pode copiar.`}
          </ErrorNote>
          {attempt > 0 && (
            <>
              <PostText post={post} />
              <SecondButton onClick={() => void copy()}>
                <Copy aria-hidden="true" /> {copied ? "Texto copiado" : "Copiar o texto"}
              </SecondButton>
              <FalarComAEquipe assunto="guardar a foto de um post" />
            </>
          )}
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
          {files === null ? (a.isReel ? "Montando o vídeo, leva uns minutos…" : "Preparando a foto…") : a.isReel ? "Guardar o vídeo e copiar o texto" : "Guardar foto e copiar o texto"}
        </BigButton>
      )}
      {onConnectInstagram && <SecondButton onClick={onConnectInstagram}>Conectar meu Instagram</SecondButton>}
    </StepShell>
  );
}
