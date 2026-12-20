"use client";

import { useMutation } from "convex/react";
import { Trash2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { formatDateTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import type { PostRow } from "./post-meta";

function oQueAcontece(post: PostRow): string {
  if (post.status === "publicado")
    return post.publishMode === "instagram"
      ? "Ele some da sua lista aqui, mas continua no Instagram. Para apagar de lá, abra o post no aplicativo do Instagram."
      : "Ele some da sua lista.";
  if (post.status === "agendado") return `Ele não sai mais em ${formatDateTime(post.scheduledFor)}.`;
  return "Ele sai da sua lista e não vai para o Instagram. Suas fotos continuam guardadas.";
}

export function ApagarPost({ post, compact, onApagado }: { post: PostRow; /** Só o ícone, para o cartão. */ compact?: boolean; onApagado?: () => void }) {
  const apagar = useMutation(api.posts.apagar);
  const desfazer = useMutation(api.posts.desfazerApagar);
  const [busy, setBusy] = useState(false);

  async function confirmar() {
    setBusy(true);
    try {
      await apagar({ postId: post._id });
      const agendado = post.status === "agendado";
      toast.success("Post apagado", {
        duration: 8000,
        action: {
          label: "Desfazer",
          onClick: () =>
            void desfazer({ postId: post._id }).then(
              () => toast.success(agendado ? "O post voltou, sem horário. Toque em Postar para agendar de novo." : "O post voltou"),
              (e: unknown) => toast.error(errorMessage(e)),
            ),
        },
      });
      onApagado?.();
    } catch (e) {
      toast.error(errorMessage(e, "Não consegui apagar agora. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-destructive size-11 shrink-0 md:size-9" disabled={busy} aria-label={`Apagar ${post.title}`}>
            <Trash2 />
          </Button>
        ) : (
          <Button variant="ghost" className="text-destructive hover:text-destructive min-h-11" disabled={busy}>
            <Trash2 /> Apagar post
          </Button>
        )}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Apagar este post?</AlertDialogTitle>
          <AlertDialogDescription>{oQueAcontece(post)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Voltar</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => void confirmar()}>
            Apagar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
