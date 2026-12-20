"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Loader2, MoveHorizontal, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { FACE_NOTICE, hasPeople, isPoorPhoto, qualityIssuesText } from "@/convex/lib/imageAi";
import { useCan } from "@/hooks/use-business";
import { estaForaDoAr, marcarForaDoAr } from "@/lib/indisponivel";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import type { PostRow } from "./post-meta";
import { useImagemNoAr } from "./media-ai-actions";

export type MediaRow = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];

const FUNDOS = ["mesa de madeira clara", "fundo branco liso", "bancada de mármore"];

/** Foto da própria pessoa, pronta: dá para melhorar. Arte gerada e vídeo, não. */
export const podeMelhorar = (m: MediaRow | undefined): m is MediaRow => m?.kind === "image" && m.status === "pronto" && m.derivation !== "arte_ia";

export function MelhorarFotoButton({ m, onUsar, className }: { m: MediaRow; /** A versão que a pessoa escolheu usar. */ onUsar?: (id: Id<"media">) => unknown; className?: string }) {
  const can = useCan("conteudo_criar");
  const [open, setOpen] = useState(false);
  if (!can || !podeMelhorar(m)) return null;
  const pronta = m.derivation === "melhorada_ia";
  return (
    <>
      <Button type="button" variant="outline" className={cn("min-h-12 text-base", className)} onClick={() => setOpen(true)}>
        <WandSparkles /> {pronta ? "Ver antes e depois" : "Deixar a foto mais bonita"}
      </Button>
      {open && <MelhorarFoto m={m} onUsar={onUsar} onClose={() => setOpen(false)} />}
    </>
  );
}

function MelhorarFoto({ m, onUsar, onClose }: { m: MediaRow; onUsar?: (id: Id<"media">) => unknown; onClose: () => void }) {
  const media = useQuery(api.media.list, { businessId: m.businessId });
  const enhance = useAction(api.imageAi.enhance);
  const remove = useMutation(api.media.remove);
  const jaPronta = m.derivation === "melhorada_ia";
  const [versao, setVersao] = useState<Id<"media"> | null>(jaPronta ? m._id : null);
  const [criadas, setCriadas] = useState<Id<"media">[]>([]);
  const [busy, setBusy] = useState<"luz" | "fundo" | "usar" | null>(jaPronta ? null : "luz");
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const [semFundo, setSemFundo] = useState(() => estaForaDoAr("imagem"));
  const fundoNoAr = useImagemNoAr(m.businessId);
  const [fundo, setFundo] = useState<string | null>(null);
  const comecou = useRef(false);
  const antes = jaPronta ? media?.find((x) => x._id === m.sourceMediaId) : m;
  const depois = versao ? media?.find((x) => x._id === versao) : undefined;

  async function fazer(pedido?: string) {
    limpar();
    setBusy(pedido ? "fundo" : "luz");
    const conhecidas = new Set((media ?? []).map((x) => x._id));
    try {
      const out = await enhance({ mediaId: m._id, ...(pedido ? { fundo: pedido } : {}) });
      if (!conhecidas.has(out.mediaId)) setCriadas((c) => [...c, out.mediaId]);
      setVersao(out.mediaId);
      setFundo(null);
      deuCerto();
    } catch (e) {
      const { tipo } = falhou(e, pedido ? "Não consegui trocar o fundo agora. Tente de novo." : "Não consegui melhorar a foto agora. Tente de novo.");
      if (pedido && tipo === "indisponivel") {
        marcarForaDoAr("imagem");
        setSemFundo(true);
        setFundo(null);
        limpar();
      }
    } finally {
      setBusy(null);
    }
  }

  // Luz e cor não usam IA nem custam nada: a foto já abre com o resultado na tela.
  useEffect(() => {
    if (jaPronta || !media || comecou.current) return;
    comecou.current = true;
    void fazer();
  });

  /** O que foi feito agora e não vai ser usado não fica sobrando nas fotos da pessoa. */
  const tirarSobras = (fica?: Id<"media">) => criadas.filter((id) => id !== fica).forEach((mediaId) => void remove({ mediaId }).catch(() => undefined));

  async function usar() {
    if (!versao) return;
    setBusy("usar");
    limpar();
    try {
      await onUsar?.(versao);
      tirarSobras(versao);
      if (!jaPronta) toast.success("Pronto, vou usar a foto mais bonita");
      onClose();
    } catch (e) {
      falhou(e, "Não consegui trocar a foto agora. Tente de novo.");
      setBusy(null);
    }
  }
  const sair = () => {
    if (busy) return;
    if (!jaPronta) tirarSobras();
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && sair()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Antes e depois</DialogTitle>
          <DialogDescription className="text-base">{depois ? "Arraste para comparar. É a mesma foto, só mais bonita." : "É a sua foto de verdade, com a luz e as cores acertadas."}</DialogDescription>
        </DialogHeader>
        {busy === "luz" || busy === "fundo" || (versao && !depois) ? (
          <div className="relative overflow-hidden rounded-2xl bg-stone-900">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {m.url && <img src={imageSrc(m.url)} alt="" className="max-h-[55dvh] w-full object-contain opacity-60" />}
            <p role="status" className="absolute inset-0 grid place-items-center text-base font-medium text-white">
              <span className="flex items-center gap-2 rounded-full bg-black/60 px-4 py-2">
                <Loader2 className="size-5 animate-spin" aria-hidden="true" /> {busy === "fundo" ? "Trocando o fundo, meio minuto…" : "Melhorando a sua foto…"}
              </span>
            </p>
          </div>
        ) : (
          antes?.url && depois?.url && <Comparar antes={imageSrc(antes.url)!} depois={imageSrc(depois.url)!} />
        )}
        <AvisoDeErro falha={falha} assunto="melhorar uma foto" guardado={versao ? "As duas versões da sua foto continuam aqui." : "A sua foto original continua igual."} onTentar={versao ? undefined : () => void fazer()} />
        {hasPeople(m) && <p className="text-muted-foreground text-sm">{FACE_NOTICE}</p>}
        {versao && !jaPronta && (
          <Button className="bg-ember hover:bg-ember/90 min-h-14 rounded-2xl text-lg text-white" disabled={busy !== null} onClick={() => void usar()}>
            {busy === "usar" && <Loader2 className="animate-spin" />} Usar a mais bonita
          </Button>
        )}
        {versao && depois?.enhancement !== "fundo_ia" && semFundo && (
          <p role="status" className="bg-muted rounded-2xl px-4 py-3 text-base">
            Trocar o fundo não está disponível no momento. A luz e as cores melhoradas continuam valendo.
          </p>
        )}
        {versao && depois?.enhancement !== "fundo_ia" && !semFundo && fundoNoAr && (
          <TrocarFundo businessId={m.businessId} valor={fundo} onValor={setFundo} busy={busy !== null} onPedir={(f) => void fazer(f)} />
        )}
        <Button variant="ghost" className="min-h-12 text-base" disabled={busy !== null} onClick={sair}>
          {jaPronta ? "Fechar" : "Ficar com a original"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** Fundo novo usa IA, tem limite por dia e é conferido contra a original no servidor. */
function TrocarFundo({ businessId, valor, onValor, busy, onPedir }: { businessId: Id<"businesses">; valor: string | null; onValor: (v: string | null) => void; busy: boolean; onPedir: (fundo: string) => void }) {
  const quota = useQuery(api.imageAi.quota, valor !== null ? { businessId } : "skip");
  if (valor === null)
    return (
      <Button variant="outline" className="min-h-12 text-base" disabled={busy} onClick={() => onValor("")}>
        Trocar o fundo da foto
      </Button>
    );
  const acabou = quota !== undefined && quota !== null && quota.left <= 0;
  return (
    <div className="grid gap-3 rounded-2xl border p-4">
      <label htmlFor="fundo-novo" className="text-base font-medium">
        Qual fundo você quer?
      </label>
      <div className="flex flex-wrap gap-2">
        {FUNDOS.map((f) => (
          <button key={f} type="button" aria-pressed={valor === f} onClick={() => onValor(f)} className={cn("min-h-11 rounded-full border px-4 text-base", valor === f && "bg-foreground text-background")}>
            {f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      <Input id="fundo-novo" value={valor} maxLength={200} placeholder="Ou escreva outro" onChange={(e) => onValor(e.target.value)} className="min-h-12 text-base md:text-base" />
      {acabou && <p className="text-base">Por hoje acabaram as trocas de fundo. Amanhã tem mais.</p>}
      <Button className="min-h-12 text-base" disabled={busy || acabou || valor.trim().length < 3} onClick={() => onPedir(valor.trim())}>
        Trocar o fundo
      </Button>
    </div>
  );
}

/** A mesma foto nas duas versões, com a divisória no dedo. */
function Comparar({ antes, depois }: { antes: string; depois: string }) {
  const [corte, setCorte] = useState(50);
  return (
    <div className="relative mx-auto w-fit overflow-hidden rounded-2xl bg-stone-900 select-none">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={depois} alt="Depois" className="max-h-[55dvh] max-w-full" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={antes} alt="Antes" className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - corte}% 0 0)` }} draggable={false} />
      <span className="absolute top-3 left-3 rounded-full bg-black/60 px-3 py-1 text-sm font-medium text-white">Antes</span>
      <span className="absolute top-3 right-3 rounded-full bg-black/60 px-3 py-1 text-sm font-medium text-white">Depois</span>
      <span className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white" style={{ left: `${corte}%` }} aria-hidden="true">
        <span className="absolute top-1/2 left-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-stone-900 shadow-lg">
          <MoveHorizontal className="size-5" />
        </span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={corte}
        onChange={(e) => setCorte(Number(e.target.value))}
        aria-label="Comparar antes e depois"
        className="absolute inset-0 h-full w-full cursor-ew-resize touch-pan-y opacity-0"
      />
    </div>
  );
}

/** Convite ao lado da foto que saiu ruim; a boa só mostra o botão. */
export function AvisoDeFoto({ m }: { m: MediaRow }) {
  if (m.derivation || !isPoorPhoto(m)) return null;
  const problema = qualityIssuesText(m.qualityIssues);
  return <p className="text-base">{problema ? `Esta foto ficou ${problema}.` : "Esta foto pode ficar melhor."} Quer que eu arrume?</p>;
}

/** No post: cada foto dele, com o botão embaixo. Trocar refaz a prévia na hora. */
export function FotosDoPost({ post }: { post: PostRow }) {
  const can = useCan("conteudo_criar");
  const media = useQuery(api.media.list, can ? { businessId: post.businessId } : "skip");
  if (!can || post.status !== "aprovacao" || !media) return null;
  const fotos = post.takes.flatMap((t, take) => {
    const m = media.find((x) => x._id === t.mediaId);
    return podeMelhorar(m) && m.derivation !== "melhorada_ia" ? [{ m, take }] : [];
  });
  if (!fotos.length) return null;
  return (
    <section className="grid gap-3" aria-label="Fotos do post">
      {fotos.length === 1 ? (
        <>
          <AvisoDeFoto m={fotos[0].m} />
          <MelhorarNoPost {...fotos[0]} postId={post._id} />
        </>
      ) : (
        <details className="rounded-2xl border">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-base font-medium">
            <WandSparkles className="size-4" aria-hidden="true" /> Deixar as fotos mais bonitas
          </summary>
          <ul className="grid gap-3 px-4 pb-4">
            {fotos.map((f) => (
              <li key={`${f.m._id}:${f.take}`} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {f.m.url && <img src={imageSrc(f.m.url)} alt={f.m.description ?? ""} className="size-16 shrink-0 rounded-xl object-cover" />}
                <MelhorarNoPost {...f} postId={post._id} className="flex-1" />
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Fora de FotosDoPost: dentro, a janela fechava sozinha quando a lista de fotos mudava. */
function MelhorarNoPost({ m, take, postId, className }: { m: MediaRow; take: number; postId: Id<"posts">; className?: string }) {
  const enhance = useAction(api.imageAi.enhance);
  return <MelhorarFotoButton m={m} className={className} onUsar={(versao) => enhance({ mediaId: m._id, postId, take, versao })} />;
}
