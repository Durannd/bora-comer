"use client";

import { useMutation } from "convex/react";
import { Check, Loader2, Pencil } from "lucide-react";
import { useId, useState } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import { textPiecesOf } from "@/convex/lib/firstPostText";
import type { PostRow } from "./post-meta";

/** Número do slide ("2/6") não é texto para corrigir. */
const frasesDaImagem = (post: PostRow) => textPiecesOf(post).filter((p) => p.id !== "titulo" && p.id !== "legenda" && !/^\d+\/\d+$/.test(p.text.trim()));

/** Os textos do post em campos abertos, que guardam sozinhos quando a pessoa termina de escrever. */
export function TextosDoPost({ post, canEdit }: { post: PostRow; canEdit: boolean }) {
  // Na foto, a pessoa toca no próprio texto; no vídeo ele se mexe, então muda por aqui.
  const frases = post.format === "reel" ? frasesDaImagem(post) : [];
  if (!canEdit || post.status !== "aprovacao")
    return post.caption ? <p className="bg-card rounded-2xl border p-4 text-base break-words whitespace-pre-wrap">{post.caption}</p> : null;
  return (
    <div className="grid gap-4">
      <Campo post={post} id="legenda" label="Texto do post" inicial={post.caption} max={2200} rows={6} />
      {frases.length > 0 && (
        <details className="group rounded-2xl border">
          <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-base font-medium">
            <Pencil className="size-4" aria-hidden="true" /> Frases que aparecem no vídeo
          </summary>
          <div className="grid gap-4 px-4 pb-4">
            {frases.map((f, i) => (
              <Campo key={f.id} post={post} id={f.id} label={`Frase ${i + 1}`} inicial={f.text} max={140} rows={2} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function Campo({ post, id, label, inicial, max, rows }: { post: PostRow; id: string; label: string; inicial: string; max: number; rows: number }) {
  const saveTexts = useMutation(api.firstPost.saveTexts);
  const campo = useId();
  const [text, setText] = useState(inicial);
  const [estado, setEstado] = useState<"parado" | "guardando" | "guardado">("parado");
  const { falha, falhou, limpar, deuCerto } = useFalha();
  // O texto também muda por fora (toque na imagem, Telegram): o campo acompanha.
  const [visto, setVisto] = useState(inicial);
  if (visto !== inicial) {
    setVisto(inicial);
    setText(inicial);
  }

  async function guardar() {
    if (!text.trim()) return setText(inicial);
    if (text.trim() === inicial.trim()) return;
    setEstado("guardando");
    limpar();
    try {
      await saveTexts({ postId: post._id, pieces: [{ id, text }] });
      setEstado("guardado");
      deuCerto();
    } catch (e) {
      setEstado("parado");
      falhou(e, "Não consegui guardar a mudança agora. Tente de novo.");
    }
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <label htmlFor={campo} className="flex items-center gap-2 text-base font-medium">
          {label}
        </label>
        <span className="text-muted-foreground flex items-center gap-1 text-sm" role="status">
          {estado === "guardando" ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Guardando…
            </>
          ) : estado === "guardado" && text.trim() === inicial.trim() ? (
            <>
              <Check className="text-basil size-4" aria-hidden="true" /> Guardado
            </>
          ) : (
            <>
              <Pencil className="size-3.5" aria-hidden="true" /> Toque para mudar
            </>
          )}
        </span>
      </div>
      <Textarea id={campo} rows={rows} maxLength={max} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => void guardar()} className="bg-card rounded-2xl p-4 text-base md:text-base" />
      <AvisoDeErro falha={falha} assunto="mudar o texto de um post" guardado="O que você escreveu continua aqui no campo." onTentar={() => void guardar()} />
    </div>
  );
}
