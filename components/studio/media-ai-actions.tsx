"use client";

// Imagem (frente I2, revista no QA-C2 G1): selo honesto, "Melhorar esta foto" (luz, cor e nitidez nos pixels,
// sem IA) com antes/depois, "Trocar o fundo com IA" só quando o dono pede (conferido contra a original),
// "Gerar arte de fundo" e a troca no editor e nas cenas do post. Produto sempre real.
import { useAction, useQuery } from "convex/react";
import { Film, Loader2, Palette, Sparkles, SunMedium, Wand2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { derivationLabel, FACE_NOTICE, hasPeople, isPoorPhoto, qualityIssuesText } from "@/convex/lib/imageAi";
import { errorMessage } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";

type MediaRow = NonNullable<ReturnType<typeof useQuery<typeof api.media.list>>>[number];

const POLICY = "Ajusta só a luz, a cor e a nitidez da sua foto, sem IA: mesmo enquadramento, produto igualzinho.";
const BG_POLICY = "Trocar o fundo usa IA. Depois de gerar, a Nina confere com a original: se o produto ou o enquadramento mudar, a imagem é descartada.";
const ART_POLICY = "A arte usa as cores e o estilo da casa, o bairro e o tema. Ela nunca mostra o produto: produto só aparece em foto real.";

/** Selo da imagem com IA e aviso de foto fraca (na legenda do item da biblioteca). */
export function MediaAiBadge({ m }: { m: MediaRow }) {
  const label = derivationLabel(m);
  if (label) {
    const ai = m.enhancement !== "luz_cor";
    return (
      <p
        className="text-ember mb-0.5 flex items-center gap-1 text-[10px] font-medium"
        title={ai ? "Imagem feita ou editada com IA" : "Mesma foto, com luz e cor ajustadas (sem IA)"}
      >
        {ai ? <Sparkles className="size-3" aria-hidden="true" /> : <SunMedium className="size-3" aria-hidden="true" />} {label}
      </p>
    );
  }
  if (m.status === "pronto" && isPoorPhoto(m)) {
    const what = qualityIssuesText(m.qualityIssues);
    return (
      <p className="mb-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400" title={m.qualityNote ?? undefined}>
        Foto {what || "fraca"}: dá para melhorar
      </p>
    );
  }
  return null;
}

function Quota({ businessId }: { businessId: Id<"businesses"> }) {
  const q = useQuery(api.imageAi.quota, { businessId });
  if (!q) return null;
  return (
    <p className="text-muted-foreground text-xs">
      {q.left > 0
        ? `${q.cost.charAt(0).toUpperCase()}${q.cost.slice(1)}. Hoje ainda dá para gerar ${q.left} de ${q.limit}.`
        : `O limite de ${q.limit} imagens com IA de hoje acabou. Amanhã libera de novo.`}
    </p>
  );
}

function BeforeAfter({ before, after, afterLabel }: { before?: string | null; after?: string | null; afterLabel: string }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {[
        ["Antes (original)", before],
        [`Depois (${afterLabel.toLowerCase()})`, after],
      ].map(([label, url]) => (
        <figure key={label} className="space-y-1">
          <div className="aspect-[4/5] overflow-hidden rounded-lg bg-stone-900">
            {url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc(url)} alt={label ?? ""} className="h-full w-full object-cover" />
            )}
          </div>
          <figcaption className="text-muted-foreground text-center text-xs">{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/**
 * Botão do item da biblioteca: foto original → "Melhorar esta foto" (gera uma nova e mostra antes/depois);
 * versão melhorada → "Antes e depois". Vídeo e arte não têm botão.
 */
export function MediaAiActions({ m, className }: { m: MediaRow; className?: string }) {
  const can = useCan("conteudo_criar");
  const [open, setOpen] = useState(false);
  if (m.kind !== "image" || m.status !== "pronto" || m.derivation === "arte_ia" || !can) return null;
  const enhanced = m.derivation === "melhorada_ia";
  return (
    <>
      <button
        className={className}
        title={enhanced ? "Ver antes e depois" : "Melhorar esta foto"}
        aria-label={enhanced ? `Ver antes e depois de ${m.filename}` : `Melhorar ${m.filename}`}
        onClick={() => setOpen(true)}
      >
        <Wand2 className="size-3.5" />
      </button>
      {open && <EnhanceDialog m={m} onClose={() => setOpen(false)} />}
    </>
  );
}

function EnhanceDialog({ m, onClose }: { m: MediaRow; onClose: () => void }) {
  const media = useQuery(api.media.list, { businessId: m.businessId });
  const enhance = useAction(api.imageAi.enhance);
  const say = useRaviVoice();
  const [busy, setBusy] = useState(false);
  const [resultId, setResultId] = useState<string | null>(m.derivation === "melhorada_ia" ? m._id : null);
  const sourceId = m.derivation === "melhorada_ia" ? m.sourceMediaId : m._id;
  const source = media?.find((x) => x._id === sourceId) ?? (m.derivation === "melhorada_ia" ? undefined : m);
  const result = resultId ? media?.find((x) => x._id === resultId) : undefined;
  const issues = qualityIssuesText(source?.qualityIssues);
  const [bg, setBg] = useState<string | null>(null);
  const people = source ? hasPeople(source) : false;

  async function run(fundo?: string) {
    setBusy(true);
    try {
      const out = await enhance({ mediaId: m._id, ...(fundo ? { fundo } : {}) });
      setResultId(out.mediaId);
      toast.success(fundo ? "Fundo trocado e conferido. A original continua na biblioteca." : "Luz e cor ajustadas. A original continua na biblioteca.");
    } catch (e) {
      toast.error(say(errorMessage(e, "Não consegui melhorar a foto agora.")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{resultId ? "Antes e depois" : "Melhorar esta foto"}</DialogTitle>
          <DialogDescription>{say(bg !== null ? BG_POLICY : POLICY)}</DialogDescription>
        </DialogHeader>
        {resultId ? (
          <BeforeAfter before={source?.url} after={result?.url} afterLabel={(result && derivationLabel(result)) ?? "ajustada"} />
        ) : (
          <div className="space-y-2">
            <div className="mx-auto aspect-[4/5] w-40 overflow-hidden rounded-lg bg-stone-900">
              {m.url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageSrc(m.url)} alt={m.description ?? m.filename} className="h-full w-full object-cover" />
              )}
            </div>
            {issues && (
              <p className="text-sm">
                {say("A Nina viu")}: foto {issues}.{source?.qualityNote ? ` ${source.qualityNote}` : ""}
              </p>
            )}
            {people && <p className="text-sm text-amber-700 dark:text-amber-400">{FACE_NOTICE}</p>}
            {bg === null ? (
              <p className="text-muted-foreground text-xs">
                Vira uma foto nova com o selo Luz e cor ajustadas, sem custo. A original fica. Quer outro fundo?{" "}
                <button type="button" className="text-ember underline" onClick={() => setBg("")} disabled={busy}>
                  Trocar o fundo com IA
                </button>
              </p>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="ai-bg">Qual fundo?</Label>
                <Input id="ai-bg" value={bg} maxLength={200} placeholder="Ex.: mesa de madeira clara" onChange={(e) => setBg(e.target.value)} />
                <Quota businessId={m.businessId} />
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {resultId ? (
            <Button onClick={onClose}>Fechar</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                Voltar
              </Button>
              {bg === null ? (
                <Button className="bg-ember hover:bg-ember/90 text-white" onClick={() => void run()} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <SunMedium />} {busy ? "Ajustando…" : "Ajustar luz e cor"}
                </Button>
              ) : (
                <Button className="bg-ember hover:bg-ember/90 text-white" onClick={() => void run(bg.trim())} disabled={busy || bg.trim().length < 3}>
                  {busy ? <Loader2 className="animate-spin" /> : <Wand2 />} {busy ? "Trocando e conferindo, leva uns 30 s…" : "Trocar o fundo com IA"}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** "Gerar arte de fundo" (cabeçalho da biblioteca): arte de contexto com a identidade da casa, sem produto. */
export function ArtGenerateButton({ businessId, className }: { businessId: Id<"businesses">; className?: string }) {
  const can = useCan("conteudo_criar");
  const [open, setOpen] = useState(false);
  if (!can) return null;
  return (
    <>
      <Button variant="outline" className={cn("max-md:min-h-11", className)} onClick={() => setOpen(true)}>
        <Palette /> Gerar arte de fundo
      </Button>
      {open && <ArtDialog businessId={businessId} onClose={() => setOpen(false)} onDone={() => setOpen(false)} />}
    </>
  );
}

function ArtDialog({
  businessId,
  onClose,
  onDone,
  postId,
  take,
  initialTheme = "",
}: {
  businessId: Id<"businesses">;
  onClose: () => void;
  onDone: (mediaId: Id<"media">) => void;
  postId?: Id<"posts">;
  take?: number;
  initialTheme?: string;
}) {
  const media = useQuery(api.media.list, { businessId });
  const generate = useAction(api.imageAi.generateArt);
  const [tema, setTema] = useState(initialTheme);
  const [busy, setBusy] = useState(false);
  const [resultId, setResultId] = useState<Id<"media"> | null>(null);
  const result = resultId ? media?.find((x) => x._id === resultId) : undefined;

  async function run() {
    setBusy(true);
    try {
      const out = await generate({ businessId, ...(tema.trim() ? { tema: tema.trim() } : {}), ...(postId ? { postId, take } : {}) });
      setResultId(out.mediaId);
      toast.success(postId ? "Arte pronta e já colocada no post." : "Arte pronta na biblioteca.");
    } catch (e) {
      toast.error(errorMessage(e, "Não consegui gerar a arte agora."), { duration: 12000 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Gerar arte de fundo com IA</DialogTitle>
          <DialogDescription>{ART_POLICY}</DialogDescription>
        </DialogHeader>
        {resultId ? (
          <div className="mx-auto aspect-[4/5] w-48 overflow-hidden rounded-lg bg-stone-900">
            {result?.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc(result.url)} alt="Arte gerada por IA" className="h-full w-full object-cover" />
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="art-tema">Tema ou clima (opcional)</Label>
            <Textarea
              id="art-tema"
              value={tema}
              maxLength={300}
              placeholder="Ex.: noite de sexta no bairro, chuva fina, fundo para anunciar o horário novo"
              onChange={(e) => setTema(e.target.value)}
            />
            <Quota businessId={businessId} />
          </div>
        )}
        <DialogFooter>
          {resultId ? (
            <Button onClick={() => onDone(resultId)}>{postId ? "Fechar" : "Pronto"}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                Voltar
              </Button>
              <Button className="bg-ember hover:bg-ember/90 text-white" onClick={() => void run()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Palette />} {busy ? "Criando, leva uns 20 s…" : "Gerar arte"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Editor do post (painel Fundo): troca a foto do slide pela versão melhorada (usa a que já existe ou gera)
 * ou por uma arte de fundo. Só muda o rascunho do editor; o dono salva como sempre.
 */
export function SlideAiSwap({
  businessId,
  mediaId,
  theme,
  onUse,
}: {
  businessId: Id<"businesses">;
  mediaId?: string;
  theme?: string;
  /** `from`: a foto que estava no slide quando o dono pediu (o editor acha o slide por ela). */
  onUse: (mediaId: Id<"media">, from?: string) => void;
}) {
  const can = useCan("conteudo_criar");
  const media = useQuery(api.media.list, { businessId });
  const enhance = useAction(api.imageAi.enhance);
  const say = useRaviVoice();
  const [busy, setBusy] = useState(false);
  const [art, setArt] = useState(false);
  if (!can) return null;
  const current = media?.find((m) => m._id === mediaId);
  const sourceId = current?.derivation === "melhorada_ia" ? current.sourceMediaId : current?._id;
  const existing = media?.find(
    (m) => m.derivation === "melhorada_ia" && m.enhancement !== "fundo_ia" && m.sourceMediaId === sourceId && m._id !== current?._id,
  );
  const canEnhance = current?.kind === "image" && current.derivation !== "arte_ia" && current.derivation !== "melhorada_ia";

  async function improve() {
    if (!current) return;
    if (existing) return onUse(existing._id, current._id);
    setBusy(true);
    try {
      const out = await enhance({ mediaId: current._id });
      onUse(out.mediaId, current._id);
      toast.success("Luz e cor ajustadas no slide. A original continua na biblioteca.");
    } catch (e) {
      toast.error(say(errorMessage(e, "Não consegui melhorar a foto agora.")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2">
      <p className="text-muted-foreground w-full text-xs">Melhorar a foto (sem IA) ou arte de fundo com IA (o produto nunca é inventado):</p>
      {canEnhance && (
        <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => void improve()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Wand2 />}{" "}
          {busy ? "Ajustando…" : existing ? "Usar versão melhorada" : "Ajustar luz e cor"}
          {current && isPoorPhoto(current) && !busy && <span className="text-amber-700 dark:text-amber-400"> (recomendado)</span>}
        </Button>
      )}
      <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => setArt(true)} disabled={busy}>
        <Palette /> Arte de fundo
      </Button>
      {art && (
        <ArtDialog
          businessId={businessId}
          initialTheme={theme}
          onClose={() => setArt(false)}
          onDone={(id) => {
            setArt(false);
            onUse(id, mediaId);
          }}
        />
      )}
    </div>
  );
}

/**
 * Detalhes do post (vale também para o Reel): cada cena pode virar a versão melhorada da foto ou uma arte
 * de fundo; o servidor troca a mídia da cena (a prévia sai de novo).
 */
export function PostScenesAi({
  post,
}: {
  post: { _id: Id<"posts">; businessId: Id<"businesses">; status: string; title: string; takes: Array<{ mediaId: string; url: string | null; kind: string }> };
}) {
  const can = useCan("conteudo_criar");
  const media = useQuery(api.media.list, { businessId: post.businessId });
  const enhance = useAction(api.imageAi.enhance);
  const say = useRaviVoice();
  const [busy, setBusy] = useState<number | null>(null);
  const [artFor, setArtFor] = useState<number | null>(null);
  if (!can || !["rascunho", "aprovacao", "agendado"].includes(post.status) || !post.takes.length) return null;
  const byId = new Map((media ?? []).map((m) => [m._id as string, m]));

  async function improve(i: number) {
    setBusy(i);
    try {
      const out = await enhance({ mediaId: post.takes[i].mediaId as Id<"media">, postId: post._id, take: i });
      if (out.swapped) toast.success(`Cena ${i + 1} trocada pela versão com luz e cor ajustadas.`);
      else toast.message("A foto dessa cena mudou enquanto eu trabalhava: a versão nova ficou na biblioteca.");
    } catch (e) {
      toast.error(say(errorMessage(e, "Não consegui melhorar a foto agora.")));
    } finally {
      setBusy(null);
    }
  }

  return (
    <details className="rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        <Sparkles className="text-ember mr-1 inline size-4" aria-hidden="true" /> Melhorar fotos
      </summary>
      <p className="text-muted-foreground mt-1 text-xs">{POLICY}</p>
      <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {post.takes.map((t, i) => {
          const m = byId.get(t.mediaId);
          const ok = t.kind === "image" && m && m.derivation !== "arte_ia" && m.derivation !== "melhorada_ia";
          return (
            <li key={`${t.mediaId}-${i}`} className="space-y-1">
              <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-stone-900">
                {t.url &&
                  (t.kind === "video" ? (
                    <span className="grid h-full w-full place-items-center text-white/80">
                      <Film className="size-6" aria-hidden="true" />
                      <span className="sr-only">Vídeo</span>
                    </span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageSrc(t.url)} alt={`Cena ${i + 1}`} className="h-full w-full object-cover" />
                  ))}
                <span className="absolute top-1 left-1 rounded-full bg-black/60 px-1.5 text-[10px] text-white">{i + 1}</span>
              </div>
              {m && <MediaAiBadge m={m} />}
              <div className="flex flex-col gap-1">
                {ok && (
                  <Button size="sm" variant="outline" className="max-md:min-h-11" disabled={busy !== null} onClick={() => void improve(i)}>
                    {busy === i ? <Loader2 className="animate-spin" /> : <Wand2 />} Melhorar
                  </Button>
                )}
                <Button size="sm" variant="ghost" className="max-md:min-h-11" disabled={busy !== null} onClick={() => setArtFor(i)}>
                  <Palette /> Arte de fundo
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {artFor !== null && (
        <ArtDialog
          businessId={post.businessId}
          postId={post._id}
          take={artFor}
          initialTheme={post.title}
          onClose={() => setArtFor(null)}
          onDone={() => setArtFor(null)}
        />
      )}
    </details>
  );
}
