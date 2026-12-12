"use client";

// "Estilo do vídeo": três opções com prévia de verdade (a mesma composição do MP4), troca com um toque, e um
// campo para o dono pedir com as próprias palavras. Post antigo continua no desenho dele até alguém trocar.
import { Thumbnail } from "@remotion/player";
import { useAction, useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { Estilo } from "@/convex/lib/direcao";
import type { ReelInputProps } from "@/convex/lib/render";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { ReelComposition } from "./reel/reel-composition";
import { REEL_FPS, REEL_HEIGHT, REEL_WIDTH, reelTimeline } from "./reel/timeline";

export function EstiloDoVideo({ post, reelProps, canEdit }: { post: Pick<Doc<"posts">, "_id" | "status" | "format" | "direcao">; reelProps: ReelInputProps; canEdit: boolean }) {
  const opcoes = useQuery(api.direcao.opcoes, post.format === "reel" ? { postId: post._id } : "skip");
  const trocar = useMutation(api.direcao.trocar);
  const pedir = useAction(api.direcao.pedir);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [pedido, setPedido] = useState("");
  const editavel = canEdit && (post.status === "aprovacao" || post.status === "rascunho");
  if (!opcoes?.length || !reelProps.takes.length || (!editavel && !post.direcao)) return null;
  const atual = opcoes.find((o) => o.emUso);
  const rodar = async (chave: string, f: () => Promise<string>) => {
    setOcupado(chave);
    try {
      toast.success(await f());
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setOcupado(null);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col">
        <span className="text-sm font-semibold">Estilo do vídeo</span>
        <span className="text-muted-foreground text-xs">{atual ? atual.motivo : "Escolha um estilo para este vídeo."}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:max-w-[420px]">
        {opcoes.map((o) => {
          const props: ReelInputProps = { ...reelProps, direcao: o.direcao ?? undefined };
          return (
            <button
              key={o.estilo}
              type="button"
              aria-pressed={o.emUso}
              disabled={!editavel || ocupado !== null}
              title={o.emUso ? "Toque para ver outra versão deste estilo" : o.motivo}
              onClick={() =>
                rodar(o.estilo, async () => {
                  await trocar({ postId: post._id, estilo: o.estilo as Estilo });
                  return o.emUso ? `Outra versão de ${o.nome}. Gere o vídeo de novo.` : `Estilo ${o.nome}. Gere o vídeo de novo.`;
                })
              }
              className={cn(
                "flex flex-col gap-1.5 rounded-lg p-1.5 text-left transition-colors disabled:opacity-60",
                o.emUso ? "bg-foreground/5 ring-foreground ring-2" : "hover:bg-muted",
              )}
            >
              <span className="block w-full overflow-hidden rounded-md">
                <Thumbnail
                  component={ReelComposition}
                  inputProps={props}
                  durationInFrames={reelTimeline(props).total}
                  frameToDisplay={Math.min(24, reelTimeline(props).total - 1)}
                  compositionWidth={REEL_WIDTH}
                  compositionHeight={REEL_HEIGHT}
                  fps={REEL_FPS}
                  style={{ width: "100%", aspectRatio: "9 / 16" }}
                />
              </span>
              <span className="text-sm leading-tight font-semibold">{ocupado === o.estilo ? "Trocando…" : o.nome}</span>
              <span className="text-muted-foreground text-xs leading-snug">{o.resumo}</span>
            </button>
          );
        })}
      </div>
      {editavel && (
        <form
          className="flex gap-2 sm:max-w-[420px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pedido.trim()) return;
            void rodar("pedido", async () => {
              const r = await pedir({ postId: post._id, pedido });
              setPedido("");
              return r ? `${r.motivo} Gere o vídeo de novo.` : "Esse Reel não tem fotos para montar.";
            });
          }}
        >
          <input
            value={pedido}
            onChange={(e) => setPedido(e.target.value)}
            maxLength={200}
            aria-label="Diga como você quer o vídeo"
            placeholder="Do seu jeito: mais sofisticado, bem rápido…"
            className="bg-background focus-visible:ring-ring/40 min-h-11 w-full min-w-0 rounded-lg border px-3 text-sm outline-none focus-visible:ring-2"
          />
          <button type="submit" disabled={!pedido.trim() || ocupado !== null} className="bg-foreground text-background min-h-11 shrink-0 rounded-lg px-4 text-sm font-medium disabled:opacity-50">
            {ocupado === "pedido" ? "Criando…" : "Criar"}
          </button>
        </form>
      )}
    </div>
  );
}
