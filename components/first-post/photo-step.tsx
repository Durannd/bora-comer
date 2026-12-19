"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { prepareMedia } from "@/components/studio/prepare-media";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { errorMessage } from "@/lib/errors";
import { photoProblem, type PhotoProblem } from "@/lib/first-post";
import { imageSrc } from "@/lib/media-url";
import { BigButton, QuietButton, SecondButton, StepShell, useSeconds, Waiting } from "./shell";

/** Aviso de demora e, depois, a saída: ninguém fica olhando a tela girar para sempre. */
const SLOW_AFTER_S = 60;
const GIVE_UP_AFTER_S = 240;
/** Um post que começou a ser feito há pouco (a pessoa fechou a tela e voltou) ainda pode chegar. */
const WRITING_WINDOW_MS = 4 * 60_000;

type Media = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];
type Work =
  | { kind: "escolher" }
  | { kind: "enviando" }
  /** Foto guardada: espera a leitura dela e faz o post. */
  | { kind: "foto"; mediaId: Id<"media"> }
  /** Post já estava sendo feito quando a pessoa voltou. */
  | { kind: "escrevendo" }
  | { kind: "problema"; problem: PhotoProblem | "internet"; mediaId?: Id<"media"> };

const PROBLEM: Record<PhotoProblem | "internet", { title: string; text: string }> = {
  foto: { title: "Não consegui usar essa foto", text: "Tente outra, ou tire uma foto agora." },
  internet: { title: "A foto não chegou", text: "Confira a internet e tente de novo." },
  ocupado: { title: "Não consegui terminar agora", text: "O Ravi está com muito trabalho neste momento. Sua foto está guardada. Tente de novo daqui a pouco." },
  limite: { title: "Por hoje, chegamos ao limite", text: "Sua foto está guardada. Volte amanhã que eu faço o post." },
};

/**
 * Foto → leitura da foto → post. `another`: trocar a foto do post que já existe (não oferece a mesma). O post pronto aparece sozinho (a lista de
 * posts é viva) e a tela avança.
 */
export function PhotoStep({ business, another = false, onLeave }: { business: Doc<"businesses">; another?: boolean; onLeave: () => void }) {
  const media = useQuery(api.media.list, { businessId: business._id });
  const runs = useQuery(api.runs.recent, { businessId: business._id, limit: 10 });
  if (!media || !runs) {
    return (
      <StepShell title="Só um instante">
        <Waiting>Abrindo…</Waiting>
      </StepShell>
    );
  }
  return <PhotoWork business={business} media={media} runs={runs} another={another} onLeave={onLeave} />;
}

const writingRun = (runs: Doc<"agentRuns">[]) => runs.find((r) => r.agent === "nina" && r.status === "rodando" && r.task.startsWith("Escrevendo um post"));
const isWriting = (runs: Doc<"agentRuns">[]) => Date.now() - (writingRun(runs)?.startedAt ?? 0) < WRITING_WINDOW_MS;

function initialWork(media: Media[], runs: Doc<"agentRuns">[]): Work {
  if (isWriting(runs)) return { kind: "escrevendo" };
  // `list` vem da mais nova para a mais antiga.
  const last = media.find((m) => m.kind === "image" && !m.excluded);
  return last && (last.status === "pendente" || last.status === "analisando") ? { kind: "foto", mediaId: last._id } : { kind: "escolher" };
}

type WorkProps = { business: Doc<"businesses">; media: Media[]; runs: Doc<"agentRuns">[]; another: boolean; onLeave: () => void };

function PhotoWork({ business, media, runs, another, onLeave }: WorkProps) {
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const create = useMutation(api.media.create);
  const reanalyze = useMutation(api.media.reanalyze);
  const createFromPhoto = useAction(api.firstPost.createFromPhoto);
  const [work, setWork] = useState<Work>(() => (another ? { kind: "escolher" } : initialWork(media, runs)));
  const input = useRef<HTMLInputElement>(null);
  const asked = useRef<string | null>(null);
  const saved = another ? undefined : media.find((m) => m.kind === "image" && !m.excluded && m.status === "pronto");
  const current = work.kind === "foto" ? media.find((m) => m._id === work.mediaId) : undefined;

  // Foto lida: faz o post (uma vez por foto).
  const readyId = current?.status === "pronto" ? current._id : null;
  useEffect(() => {
    if (!readyId || asked.current === readyId) return;
    asked.current = readyId;
    createFromPhoto({ businessId: business._id, mediaId: readyId }).catch((e: unknown) => {
      asked.current = null;
      const problem = photoProblem(errorMessage(e));
      setWork({ kind: "problema", problem: problem === "foto" ? "ocupado" : problem, mediaId: readyId });
    });
  }, [readyId, business._id, createFromPhoto]);

  async function send(file: File | undefined) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) return setWork({ kind: "problema", problem: "foto" });
    setWork({ kind: "enviando" });
    let prepared;
    try {
      prepared = await prepareMedia(file);
    } catch {
      return setWork({ kind: "problema", problem: "foto" });
    }
    try {
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": prepared.type }, body: prepared.blob });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      const mediaId = await create({ businessId: business._id, storageId, filename: prepared.name, contentType: prepared.type });
      asked.current = null;
      setWork({ kind: "foto", mediaId });
    } catch (e) {
      const limit = photoProblem(errorMessage(e)) === "limite";
      setWork({ kind: "problema", problem: limit ? "limite" : "internet" });
    }
  }

  async function retry(mediaId: Id<"media">) {
    const m = media.find((x) => x._id === mediaId);
    // O pedido anterior ainda está rodando no servidor: espera por ele em vez de fazer dois posts.
    if (isWriting(runs)) return setWork({ kind: "escrevendo" });
    asked.current = null;
    setWork({ kind: "foto", mediaId });
    if (m?.status === "pronto") return;
    try {
      await reanalyze({ mediaId });
    } catch (e) {
      const problem = photoProblem(errorMessage(e));
      setWork({ kind: "problema", problem, mediaId });
    }
  }

  const pick = () => input.current?.click();
  const picker = (
    <input
      ref={input}
      type="file"
      accept="image/*,.heic,.heif"
      className="hidden"
      aria-label="Escolher uma foto"
      onChange={(e) => {
        void send(e.target.files?.[0]);
        e.target.value = "";
      }}
    />
  );

  // A leitura da foto falhou no servidor: vira o mesmo aviso das outras falhas.
  const shown: Work =
    work.kind === "foto" && current?.status === "erro"
      ? { kind: "problema", problem: photoProblem(current.error), mediaId: work.mediaId }
      : work.kind === "escrevendo" && !writingRun(runs)
        ? { kind: "escolher" }
        : work;

  if (shown.kind === "problema") {
    const { title, text } = PROBLEM[shown.problem];
    const again = shown.problem === "ocupado" ? shown.mediaId : undefined;
    return (
      <StepShell key={title} title={title}>
        {picker}
        <p role="alert">{text}</p>
        {shown.problem === "limite" ? (
          <BigButton onClick={onLeave}>Ver minhas fotos e posts</BigButton>
        ) : again ? (
          <>
            <BigButton onClick={() => void retry(again)}>Tentar de novo</BigButton>
            <QuietButton onClick={onLeave}>Voltar depois</QuietButton>
          </>
        ) : (
          <BigButton onClick={pick}>
            <Camera aria-hidden="true" /> Escolher outra foto
          </BigButton>
        )}
      </StepShell>
    );
  }

  if (shown.kind !== "escolher") {
    const mediaId = shown.kind === "foto" ? shown.mediaId : undefined;
    return (
      <Working
        key={shown.kind === "foto" ? shown.mediaId : shown.kind}
        // Já falhou uma vez e o servidor vai tentar de novo sozinho: avisa na hora, sem esperar o relógio.
        retrying={Boolean(current && current.status === "pendente" && (current.attempts ?? 0) > 0)}
        onGiveUp={() => setWork(shown.kind === "enviando" ? { kind: "problema", problem: "internet" } : mediaId ? { kind: "problema", problem: "ocupado", mediaId } : { kind: "escolher" })}
        onLeave={shown.kind === "enviando" ? undefined : onLeave}
      />
    );
  }

  return (
    <StepShell title={saved ? "Vamos fazer seu post" : "Escolha uma foto do que você vende"}>
      {picker}
      {saved ? (
        <>
          <p>Você já me mandou esta foto.</p>
          {saved.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageSrc(saved.url)} alt={saved.description ?? "Sua foto"} className="max-h-72 w-full rounded-2xl border object-contain" />
          )}
          <BigButton onClick={() => setWork({ kind: "foto", mediaId: saved._id })}>Fazer o post com esta foto</BigButton>
          <SecondButton onClick={pick}>Escolher outra foto</SecondButton>
        </>
      ) : (
        <>
          <p>Pode ser uma foto simples, tirada no celular.</p>
          <BigButton onClick={pick}>
            <Camera aria-hidden="true" /> Escolher uma foto
          </BigButton>
          <QuietButton onClick={onLeave}>Fazer depois</QuietButton>
        </>
      )}
    </StepShell>
  );
}

function Working({ retrying, onGiveUp, onLeave }: { retrying: boolean; onGiveUp: () => void; onLeave?: () => void }) {
  const seconds = useSeconds();
  const giveUp = useRef(onGiveUp);
  useEffect(() => {
    giveUp.current = onGiveUp;
  });
  const over = seconds >= GIVE_UP_AFTER_S;
  useEffect(() => {
    if (over) giveUp.current();
  }, [over]);
  const slow = retrying || seconds >= SLOW_AFTER_S;
  return (
    <StepShell title="Estou fazendo seu post">
      <Waiting>Pode deixar esta tela aberta.</Waiting>
      {slow && <p role="status">Está demorando mais do que o normal. {onLeave ? "Sua foto está guardada, você não perde nada." : "Confira se a internet está boa."}</p>}
      {slow && onLeave && <QuietButton onClick={onLeave}>Voltar depois</QuietButton>}
    </StepShell>
  );
}
