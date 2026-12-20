"use client";

// F1 · Post bloqueado pela trava anti-promessa: o motivo e as 3 saídas (as mesmas do Telegram/WhatsApp).
import { useMutation } from "convex/react";
import { AlertCircle, BookmarkPlus, Send, Sparkles } from "lucide-react";
import { useState } from "react";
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
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { isPromiseBlockReason } from "@/convex/lib/promiseGuard";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { cn } from "@/lib/utils";
import type { PostRow } from "./post-meta";

export const isPromiseBlockedPost = (post: Pick<PostRow, "status" | "publishBlock">) =>
  post.status === "aprovacao" && Boolean(post.publishBlock && (post.publishBlock.kind === "promessa" || isPromiseBlockReason(post.publishBlock.reason)));

const termsOf = (post: PostRow) => {
  const block = post.publishBlock;
  const labels = block?.terms?.length ? block.terms.map((t) => t.label) : [...(block?.reason ?? "").matchAll(/"([^"]{1,40})"/g)].map((m) => m[1]);
  return [...new Set(labels)].map((l) => `“${l}”`).join(", ") || "uma promessa";
};

export function PromiseBlockActions({ post, compact = false }: { post: PostRow; compact?: boolean }) {
  const resolve = useMutation(api.posts.resolvePromiseBlock);
  const canPublish = useCan("conteudo_publicar");
  const say = useRaviVoice();
  const canRegister = useCan("conhecimento_editar");
  const canRewrite = useCan("conteudo_criar");
  const canOverride = useCan("negocio_editar");
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  if (!isPromiseBlockedPost(post)) return null;
  const terms = termsOf(post);
  const sentence = post.publishBlock?.terms?.[0]?.sentence;

  async function run(action: "oferta" | "reescrever" | "forcar") {
    setBusy(true);
    limpar();
    try {
      const out = await resolve({ postId: post._id, action });
      deuCerto();
      if (say(out.text)) (out.ok ? toast.success : toast.info)(say(out.text));
    } catch (error) {
      falhou(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="alert" className={cn("grid gap-2 rounded-xl border border-red-200 bg-red-50 text-red-900", compact ? "p-2.5 text-xs" : "p-3 text-sm")}>
      <p className="flex gap-2">
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Não publicado: o texto cita {terms}, que não está nas ofertas cadastradas.
          {sentence && !compact && <span className="mt-1 block italic">“{sentence}”</span>}
        </span>
      </p>
      {canPublish && (
        <div className="flex flex-wrap gap-2">
          {canRegister && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("oferta")} className="max-md:min-h-11">
              <BookmarkPlus /> Cadastrar {terms} como oferta
            </Button>
          )}
          {canRewrite && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void run("reescrever")} className="max-md:min-h-11">
              <Sparkles /> {say("Pedir à Nina para reescrever")}
            </Button>
          )}
          {canOverride && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" disabled={busy} className="text-red-800 max-md:min-h-11">
                  <Send /> Publicar mesmo assim
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Publicar mesmo assim?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O post “{post.title}” vai ao ar prometendo {terms} sem estar nas ofertas cadastradas. Se um cliente cobrar, vale o
                    que está no post. Fica registrado que foi você, agora.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Voltar</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => void run("forcar")}>
                    Sim, publicar mesmo assim
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}
      <AvisoDeErro falha={falha} assunto="liberar um post" guardado="O post continua guardado." />
    </div>
  );
}
