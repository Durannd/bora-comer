"use client";

import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { AuthOpening } from "@/components/app/auth-boot";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { clearInstagramTrip, firstPostStep, onInstagramTrip, readSkipped, skip, waitingPost, type FirstPostFacts, type FirstPostStep, type Skipped } from "@/lib/first-post";
import { InstagramConnect } from "./instagram-connect";
import { PhotoStep } from "./photo-step";
import { PostStep } from "./post-step";
import { BigButton, QuietButton, StepShell } from "./shell";
import { TELEGRAM_WHY, TelegramConnect } from "./telegram-connect";

/**
 * Do negócio criado ao primeiro post. O passo inicial sai do estado do servidor, então fechar no meio ou
 * voltar do Telegram/Instagram cai no lugar certo. `finished`: o que mostrar para quem já passou por aqui.
 */
export function FirstPostFlow({ business, finished }: { business: Doc<"businesses">; finished: ReactNode }) {
  const businessId = business._id;
  const telegram = useQuery(api.telegram.linkStatus, { businessId });
  const connections = useQuery(api.integrations.connections, { businessId });
  const posts = useQuery(api.posts.list, { businessId });
  if (!telegram || !connections || !posts) return <AuthOpening />;
  const facts: FirstPostFacts = {
    telegramAvailable: telegram.configured,
    telegramLinked: telegram.linked,
    instagramConnected: Boolean(connections.find((c) => c.provider === "instagram")?.connected),
    posts,
  };
  return <Steps business={business} facts={facts} posts={posts} finished={finished} />;
}

/** Volta do Instagram: `?conectado=instagram`, `?erro=ig_…`, ou nada (a pessoa desistiu no meio). */
function instagramReturn(): { back: boolean; help: string | null } {
  const params = new URLSearchParams(window.location.search);
  if (params.get("conectado") === "instagram") return { back: true, help: null };
  const error = params.get("erro");
  if (error) return { back: true, help: error };
  return onInstagramTrip() ? { back: true, help: "sem_resposta" } : { back: false, help: null };
}

type StepsProps = { business: Doc<"businesses">; facts: FirstPostFacts; posts: NonNullable<ReturnType<typeof useQuery<typeof api.posts.list>>>; finished: ReactNode };

function Steps({ business, facts, posts, finished }: StepsProps) {
  const router = useRouter();
  const reject = useMutation(api.posts.reject);
  const [returned] = useState(instagramReturn);
  // A tela só muda quando a pessoa toca (ou o post fica pronto): conectar mostra "Pronto" antes de seguir.
  const [step, setStep] = useState<FirstPostStep>(() => (returned.back ? "instagram" : firstPostStep(facts, readSkipped(business._id))));
  const [postId, setPostId] = useState<Id<"posts"> | null>(null);
  /** Post que vai sair da fila quando o da foto nova chegar. */
  const [replacing, setReplacing] = useState<Id<"posts"> | null>(null);

  useEffect(() => {
    clearInstagramTrip();
    if (/[?&](conectado|erro)=/.test(window.location.search)) window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  const waiting = waitingPost(posts.filter((p) => p._id !== replacing));
  // O post ficou pronto enquanto a foto era lida: mostra na hora, mesmo que o pedido ainda não tenha respondido.
  const shown: FirstPostStep = step === "foto" && (waiting || postId) ? "post" : step;
  const post = posts.find((p) => p._id === postId) ?? (shown === "post" ? waiting : null);
  // Fixa o post da tela: depois de aprovado ele deixa de ser "o que espera você".
  if (shown === "post" && post && post._id !== postId) setPostId(post._id);

  useEffect(() => {
    if (shown !== "post" || !replacing) return;
    // Só agora o antigo sai: se a foto nova falhasse, a pessoa continuaria com um post.
    reject({ postId: replacing }).catch(() => undefined);
  }, [shown, replacing, reject]);

  const leave = () => {
    skip(business._id, "fim");
    router.push("/estudio");
  };
  const next = (skipped: Skipped) => {
    const to = firstPostStep(facts, skipped);
    if (to === "fim") leave();
    else setStep(to);
  };
  const later = (what: "telegram" | "instagram") => next(skip(business._id, what));

  if (shown === "fim") return finished;

  if (shown === "telegram") {
    return (
      <StepShell key="telegram" title="Conecte seu Telegram">
        <p>{TELEGRAM_WHY}</p>
        <TelegramConnect businessId={business._id} />
        {facts.telegramLinked ? <BigButton onClick={() => later("telegram")}>Continuar</BigButton> : <QuietButton onClick={() => later("telegram")}>Fazer depois</QuietButton>}
      </StepShell>
    );
  }

  if (shown === "instagram") {
    return (
      <StepShell key="instagram" title="Conecte seu Instagram">
        <p>Assim eu posto para você, sempre depois do seu “Gostei”.</p>
        <InstagramConnect businessId={business._id} help={returned.help} trip />
        {facts.instagramConnected ? <BigButton onClick={() => later("instagram")}>Continuar</BigButton> : <QuietButton onClick={() => later("instagram")}>Fazer depois</QuietButton>}
      </StepShell>
    );
  }

  if (shown === "post" && post) {
    return (
      <PostStep
        key={post._id}
        business={business}
        post={post}
        instagramConnected={facts.instagramConnected}
        onConnectInstagram={() => setStep("instagram")}
        onChangePhoto={() => {
          setReplacing(post._id);
          setPostId(null);
          setStep("foto");
        }}
        onDone={leave}
      />
    );
  }

  return <PhotoStep key={replacing ?? "primeira"} business={business} another={replacing !== null} onLeave={() => router.push("/estudio")} />;
}
