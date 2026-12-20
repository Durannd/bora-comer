"use client";

// Imagem (frente I2, revista no QA-C2 G1): selo honesto, "Melhorar esta foto" (luz, cor e nitidez nos pixels,
// sem IA) com antes/depois, "Trocar o fundo com IA" só quando o dono pede (conferido contra a original),
// "Gerar arte de fundo" e a troca no editor e nas cenas do post. Produto sempre real.
import { useAction, useQuery } from "convex/react";
import { Film, Loader2, Palette, Sparkles, SunMedium, Wand2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCan } from "@/hooks/use-business";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { derivationLabel, FACE_NOTICE, hasPeople, isPoorPhoto, qualityIssuesText } from "@/convex/lib/imageAi";
import { estaForaDoAr, marcarForaDoAr } from "@/lib/indisponivel";
import { imageSrc } from "@/lib/media-url";
import { cn } from "@/lib/utils";

const ART_POLICY = "A arte usa as cores e o estilo da casa, o bairro e o tema. Ela nunca mostra o produto: produto só aparece em foto real.";

function Quota({ businessId }: { businessId: Id<"businesses"> }) {
  const q = useQuery(api.imageAi.quota, { businessId });
  if (!q) return null;
  return (
    <p className="text-muted-foreground text-xs">
      {q.left > 0
        ? `Hoje ainda dá para gerar ${q.left} de ${q.limit}.`
        : "Por hoje acabaram as artes. Amanhã tem mais."}
    </p>
  );
}

/** Trocar fundo e gerar arte estão no ar? Enquanto não se sabe, a opção fica escondida (não aparece e some). */
export function useImagemNoAr(businessId: Id<"businesses">): boolean {
  return useQuery(api.imageAi.quota, { businessId })?.noAr === true;
}

/** "Gerar arte de fundo" (cabeçalho da biblioteca): arte de contexto com a identidade da casa, sem produto. */
export function ArtGenerateButton({ businessId, className }: { businessId: Id<"businesses">; className?: string }) {
  const can = useCan("conteudo_criar");
  const noAr = useImagemNoAr(businessId);
  const [open, setOpen] = useState(false);
  if (!can || !noAr) return null;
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
  const { falha, falhou, limpar } = useFalha();
  const [foraDoAr, setForaDoAr] = useState(() => estaForaDoAr("imagem"));
  const [resultId, setResultId] = useState<Id<"media"> | null>(null);
  const result = resultId ? media?.find((x) => x._id === resultId) : undefined;

  async function run() {
    setBusy(true);
    limpar();
    try {
      const out = await generate({ businessId, ...(tema.trim() ? { tema: tema.trim() } : {}), ...(postId ? { postId, take } : {}) });
      setResultId(out.mediaId);
      toast.success(postId ? "Arte pronta e já colocada no post." : "Arte pronta na biblioteca.");
    } catch (e) {
      if (falhou(e, "Não consegui fazer a arte agora. Tente de novo.").tipo === "indisponivel") {
        marcarForaDoAr("imagem");
        setForaDoAr(true);
      }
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
        {foraDoAr && !resultId ? (
          <p role="status" className="bg-muted rounded-2xl px-4 py-3 text-base">
            Fazer arte de fundo não está disponível no momento. As suas fotos e os seus posts continuam funcionando.
          </p>
        ) : resultId ? (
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
        {!foraDoAr && <AvisoDeErro falha={falha} assunto="fazer uma arte de fundo" guardado={tema.trim() ? "O que você escreveu continua aqui." : undefined} />}
        <DialogFooter>
          {resultId ? (
            <Button onClick={() => onDone(resultId)}>{postId ? "Fechar" : "Pronto"}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={onClose} disabled={busy}>
                Voltar
              </Button>
              {!foraDoAr && (
                <Button className="bg-ember hover:bg-ember/90 text-white" onClick={() => void run()} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Palette />} {busy ? "Criando, leva uns 20 s…" : "Gerar arte"}
                </Button>
              )}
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
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const [art, setArt] = useState(false);
  const arteNoAr = useImagemNoAr(businessId);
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
    limpar();
    try {
      const out = await enhance({ mediaId: current._id });
      onUse(out.mediaId, current._id);
      toast.success("Luz e cor ajustadas no slide. A original continua na biblioteca.");
    } catch (e) {
      falhou(e, "Não consegui melhorar a foto agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-2">
      <p className="text-muted-foreground w-full text-xs">
        {arteNoAr ? "Melhorar a foto (sem IA) ou arte de fundo com IA (o produto nunca é inventado):" : "Melhorar a luz e as cores da foto:"}
      </p>
      {canEnhance && (
        <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => void improve()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Wand2 />}{" "}
          {busy ? "Ajustando…" : existing ? "Usar versão melhorada" : "Ajustar luz e cor"}
          {current && isPoorPhoto(current) && !busy && <span className="text-amber-700 dark:text-amber-400"> (recomendado)</span>}
        </Button>
      )}
      {arteNoAr && (
        <Button size="sm" variant="outline" className="max-md:min-h-11" onClick={() => setArt(true)} disabled={busy}>
          <Palette /> Arte de fundo
        </Button>
      )}
      <AvisoDeErro falha={falha} assunto="melhorar uma foto" guardado="A sua foto continua igual." className="w-full" />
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
