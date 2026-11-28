"use client";

import { PencilRuler } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { Doc } from "@/convex/_generated/dataModel";
import { SlideEditor, type EditablePost } from "./slide-editor";

/** Abre o editor leve de criativo/carrossel. Só para posts em rascunho ou aguardando aprovação. */
export function EditPostButton({ post, business }: { post: EditablePost & { status: Doc<"posts">["status"] }; business: Doc<"businesses"> }) {
  const [open, setOpen] = useState(false);
  if (post.status !== "rascunho" && post.status !== "aprovacao") return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <PencilRuler /> Editar
      </Button>
      <DialogContent
        className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:h-[92dvh] sm:max-w-6xl sm:rounded-xl"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Com um elemento selecionado (ou texto em edição), Esc só solta a seleção: não fecha o editor.
        onEscapeKeyDown={(e) => {
          if (document.querySelector("[data-slide-editor][data-escape-local]")) e.preventDefault();
        }}
      >
        <DialogTitle className="sr-only">Editar post</DialogTitle>
        <DialogDescription className="sr-only">Ajuste textos, fotos e ordem dos slides antes de aprovar.</DialogDescription>
        {/* Monta só quando aberto: o rascunho do editor sempre parte do que está salvo. */}
        {open && <SlideEditor post={post} business={business} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
