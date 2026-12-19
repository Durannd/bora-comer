"use client";

// Botão "Baixar" do post pronto: o dono leva o vídeo do Reel ou as imagens do feed para postar em
// Status, TikTok etc., e copia a legenda com as hashtags. No celular abre a folha de compartilhar
// (vai direto para WhatsApp, TikTok, Fotos); no computador baixa os arquivos.
import { useConvex } from "convex/react";
import { Copy, Download, Film, ImageDown, Loader2, Video } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import { slug } from "@/lib/export-post";
import { plural } from "@/lib/plural";
import { downloadBlob, pause, renderSlide } from "./render-slide";
import type { PostActions } from "./use-post-actions";

const ITEM = "min-h-11 md:min-h-9";

const isTouch = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

/** Celular com folha de compartilhar que aceita arquivos (Android, iOS). */
function canShareFiles(files: File[]): boolean {
  return isTouch() && typeof navigator.canShare === "function" && navigator.canShare({ files });
}

/** Abre a URL do arquivo em outra aba (link direto com nome de arquivo): último recurso, ex. iOS. */
function openDirect(url: string, filename: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.target = "_blank";
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Compartilha (celular) ou baixa (computador). `null` = cancelado ou esperando novo toque. */
export async function deliver(files: File[]): Promise<"compartilhado" | "baixado" | null> {
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files });
      return "compartilhado";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return null;
      // Preparar o arquivo demorou e o navegador perdeu o toque: um novo toque resolve.
      if (e instanceof DOMException && e.name === "NotAllowedError") {
        toast("Arquivo pronto", {
          duration: 15000,
          action: { label: "Enviar", onClick: () => void navigator.share({ files }).catch(() => undefined) },
        });
        return null;
      }
    }
  }
  for (const [i, f] of files.entries()) {
    downloadBlob(f, f.name);
    // Navegadores bloqueiam rajadas de downloads; um respiro entre arquivos evita isso.
    if (i < files.length - 1) await pause(400);
  }
  return "baixado";
}

async function fetchFile(url: string, filename: string): Promise<File> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return new File([blob], filename, { type: blob.type || undefined });
}

export function PostDownloadMenu({ a }: { a: PostActions }) {
  const { post, isReel, reel, reelReady, feedSlides, feedAspect, resolveMedia } = a;
  const convex = useConvex();
  const [busy, setBusy] = useState(false);
  const name = slug(post.title) || "post";
  const videoUrl = reelReady ? post.render.url : undefined;
  const canGenerate = isReel && !reelReady && a.canCreate && (post.status === "aprovacao" || post.status === "agendado");
  const imageCount = feedSlides?.length ?? 0;

  async function downloadVideo() {
    if (!videoUrl) return;
    setBusy(true);
    const filename = `${name}.mp4`;
    try {
      const file = await fetchFile(videoUrl, filename);
      if ((await deliver([file])) === "baixado") toast.success("Vídeo baixado");
    } catch {
      // Sem o arquivo na memória (rede, iOS): abre o vídeo direto; de lá dá para salvar.
      toast("Não consegui baixar aqui", {
        description: "Abra o vídeo e salve por lá (no iPhone: Compartilhar, Salvar vídeo).",
        duration: 15000,
        action: { label: "Abrir vídeo", onClick: () => openDirect(videoUrl, filename) },
      });
    } finally {
      setBusy(false);
    }
  }

  async function downloadImages() {
    setBusy(true);
    try {
      // Imagens finais do servidor (as mesmas do Instagram) quando já existem; senão gera aqui.
      const server = post.slideImages?.length ? await convex.query(api.posts.mediaDownloads, { postId: post._id }) : null;
      const pad = (i: number) => String(i + 1).padStart(2, "0");
      let files: File[] = [];
      if (server?.slideImageUrls.length) {
        try {
          files = await Promise.all(server.slideImageUrls.map((u, i) => fetchFile(u, `${name}-${pad(i)}.jpg`)));
        } catch {
          files = [];
        }
      }
      if (!files.length && feedSlides) {
        for (const [i, s] of feedSlides.entries()) {
          const blob = await renderSlide(s, feedAspect, resolveMedia);
          files.push(new File([blob], `${name}-${pad(i)}.png`, { type: blob.type }));
        }
      }
      if (!files.length) throw new Error("sem imagens");
      if ((await deliver(files)) === "baixado") toast.success(plural(files.length, "imagem baixada", "imagens baixadas"));
    } catch {
      toast.error("Não consegui preparar as imagens. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function copyCaption() {
    const text = post.hashtags.length ? `${a.caption}\n\n${post.hashtags.join(" ")}` : a.caption;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Legenda copiada");
    } catch {
      toast.error("Não deu para copiar. Abra os detalhes e copie a legenda por lá.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={busy} aria-label="Baixar mídia e legenda">
          {busy ? <Loader2 className="animate-spin" /> : <Download />} Baixar
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {isReel ? (
          <>
            <DropdownMenuItem className={ITEM} disabled={!videoUrl} onSelect={() => void downloadVideo()}>
              <Video />
              <span className="flex flex-col">
                <span>Baixar vídeo</span>
                {!videoUrl && <span className="text-muted-foreground text-xs">o vídeo ainda não foi gerado</span>}
              </span>
            </DropdownMenuItem>
            {canGenerate && (
              <DropdownMenuItem className={ITEM} disabled={reel.progress !== null} onSelect={a.renderVideo}>
                <Film />
                {reel.progress !== null ? `Gerando ${Math.round(reel.progress * 100)}%` : "Gerar vídeo agora"}
              </DropdownMenuItem>
            )}
          </>
        ) : (
          <DropdownMenuItem className={ITEM} disabled={!imageCount} onSelect={() => void downloadImages()}>
            <ImageDown />
            <span className="flex flex-col">
              <span>{imageCount > 1 ? `Baixar ${imageCount} imagens` : "Baixar imagem"}</span>
              {!imageCount && <span className="text-muted-foreground text-xs">este post ainda não tem imagem</span>}
            </span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className={ITEM} onSelect={() => void copyCaption()}>
          <Copy /> Copiar legenda e hashtags
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
