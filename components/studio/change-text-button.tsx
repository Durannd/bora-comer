"use client";

import { useAction, useMutation } from "convex/react";
import { Loader2, PencilLine } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import { textPiecesOf, type TextPiece } from "@/convex/lib/firstPostText";
import { errorMessage } from "@/lib/errors";
import type { PostRow } from "./post-meta";

/** Número do slide ("2/6") não é texto para corrigir. */
const editable = (post: PostRow) => textPiecesOf(post).filter((p) => !/^\d+\/\d+$/.test(p.text.trim()));
const labelOf = (id: string, i: number) => (id === "titulo" ? "Nome do post" : id === "legenda" ? "Texto do post" : `Frase na foto ${i - 1}`);

/** Corrigir o post: dizer o que está errado ("não é couro, é tecido") ou escrever o texto. */
export function ChangeTextButton({ post }: { post: PostRow }) {
  const [open, setOpen] = useState(false);
  if (post.status !== "aprovacao") return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PencilLine /> Quero mudar
      </Button>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>O que você quer mudar?</DialogTitle>
          <DialogDescription>Escreva do seu jeito, que eu arrumo o post todo.</DialogDescription>
        </DialogHeader>
        {open && <ChangeForm post={post} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ChangeForm({ post, onDone }: { post: PostRow; onDone: () => void }) {
  const requestChange = useAction(api.firstPost.requestChange);
  const saveTexts = useMutation(api.firstPost.saveTexts);
  const [asked, setAsked] = useState("");
  const [byHand, setByHand] = useState<TextPiece[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (byHand) await saveTexts({ postId: post._id, pieces: byHand });
      else await requestChange({ postId: post._id, pedido: asked });
      toast.success("Pronto, mudei o post");
      onDone();
    } catch (e) {
      setError(errorMessage(e, "Não consegui mudar agora. Seu post continua como estava."));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {byHand ? (
        byHand.map((p, i) => (
          <label key={p.id} className="grid gap-1.5 text-sm font-medium">
            {labelOf(p.id, i)}
            <Textarea
              rows={p.id === "legenda" ? 7 : 2}
              maxLength={p.id === "legenda" ? 2200 : p.id === "titulo" ? 90 : p.id === "gancho" ? 140 : 200}
              value={p.text}
              disabled={busy}
              onChange={(e) => setByHand(byHand.map((x) => (x.id === p.id ? { ...x, text: e.target.value } : x)))}
              className="text-base font-normal"
            />
          </label>
        ))
      ) : (
        <Textarea
          aria-label="O que você quer mudar?"
          rows={4}
          maxLength={500}
          placeholder="Exemplo: não é couro, é tecido"
          value={asked}
          disabled={busy}
          onChange={(e) => setAsked(e.target.value)}
          className="text-base"
        />
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button type="submit" className="min-h-12 text-base" disabled={busy || (byHand ? byHand.some((p) => !p.text.trim()) : !asked.trim())}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />} {busy ? "Mudando…" : byHand ? "Salvar" : "Mudar"}
      </Button>
      <Button type="button" variant="ghost" className="min-h-11" disabled={busy} onClick={() => setByHand(byHand ? null : editable(post))}>
        {byHand ? "Prefiro pedir para o Ravi" : "Escrever eu mesmo"}
      </Button>
    </form>
  );
}
