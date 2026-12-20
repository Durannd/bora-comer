"use client";

import { useMutation } from "convex/react";
import dynamic from "next/dynamic";
import { useEffect, useEffectEvent, useState } from "react";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { Slide, TextLayer } from "@/convex/lib/slides";
import { cn } from "@/lib/utils";
import { comTexto, podeMexer } from "./konva/texto-editavel";
import { PostPreview, Strip } from "./post-media";
import { SlideThumb } from "./slide-canvas";
import type { PostActions } from "./use-post-actions";

const CamadaDeTextos = dynamic(() => import("./konva/camada-de-textos").then((m) => m.CamadaDeTextos), { ssr: false });

/**
 * As fotos do post com os textos tocáveis: tocou, escreve ali mesmo. `onEditing` fica verdadeiro do toque até
 * a mudança estar salva (aprovar no meio disso levaria o texto antigo).
 */
export function TextoNaFoto({ a, onEditing }: { a: PostActions; onEditing?: (editando: boolean) => void }) {
  const { post, feedSlides, feedAspect, resolveMedia } = a;
  const saveSlides = useMutation(api.posts.saveSlides);
  const [aberto, setAberto] = useState<{ foto: number; id: string } | null>(null);
  /** O que a pessoa acabou de escrever, até o servidor confirmar. */
  const [salvando, setSalvando] = useState<Slide[] | null>(null);
  /** O que não foi salvo fica na tela até a pessoa tentar de novo ou desistir. */
  const [pendente, setPendente] = useState<{ foto: number; antes: TextLayer; nova: TextLayer | null } | null>(null);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  /** Como cada texto era antes das mudanças desta visita: encurtar a frase devolve o tamanho da letra. */
  const [origens, setOrigens] = useState<Record<string, { antes: TextLayer; virou: TextLayer }>>({});

  const ocupado = Boolean(aberto || salvando);
  const avisar = useEffectEvent((editando: boolean) => onEditing?.(editando));
  useEffect(() => {
    if (!ocupado) return;
    avisar(true);
    return () => avisar(false);
  }, [ocupado]);

  if (!feedSlides || !a.canCreate || post.status !== "aprovacao") return <PostPreview a={a} />;
  const slides: Slide[] = salvando ?? feedSlides;

  async function salvar(foto: number, antes: TextLayer, nova: TextLayer | null) {
    limpar();
    setPendente(null);
    const novos = comTexto(feedSlides!, foto, antes.id, nova);
    setAberto(null);
    setSalvando(novos);
    try {
      // Grava as fotos inteiras: no post que ainda não tinha nenhuma gravada, o desenho e o texto novo entram juntos.
      await saveSlides({ postId: post._id, slides: novos as NonNullable<Doc<"posts">["slides"]>, aspect: feedAspect });
      if (nova) setOrigens((o) => ({ ...o, [`${foto}:${antes.id}`]: { antes: origemDe(foto, antes) ?? antes, virou: nova } }));
      deuCerto();
      setSalvando(null);
    } catch (error) {
      setPendente({ foto, antes, nova });
      falhou(error, "Não consegui guardar o texto da foto agora. Tente de novo.");
    }
  }

  function origemDe(foto: number, l: TextLayer): TextLayer | undefined {
    const o = origens[`${foto}:${l.id}`];
    return o?.virou.text === l.text && o.virou.size === l.size ? o.antes : undefined;
  }

  const varias = slides.length > 1;
  return (
    <div className="grid gap-2">
      <Strip label={varias ? `${slides.length} fotos` : "Foto do post"} className={cn("items-start", aberto && "overflow-x-hidden")}>
        {slides.map((slide, i) => (
          <div key={i} className={cn("relative", varias ? "w-[78%] shrink-0 snap-center" : "w-full")}>
            <SlideThumb slide={slide} aspect={feedAspect} resolve={resolveMedia} className="rounded-2xl" hiddenId={aberto?.foto === i ? aberto.id : undefined} />
            <CamadaDeTextos
              slide={slide}
              aspect={feedAspect}
              editandoId={aberto?.foto === i ? aberto.id : undefined}
              parado={ocupado}
              origemDe={(l) => origemDe(i, l)}
              onAbrir={(id) => setAberto({ foto: i, id })}
              onPronto={(antes, nova) => void salvar(i, antes, nova)}
              onCancelar={() => setAberto(null)}
            />
          </div>
        ))}
      </Strip>
      {slides.some((s) => s.layers.some(podeMexer)) && (
        <p role="status" className="text-muted-foreground text-center text-sm">
          {salvando && !pendente ? "Salvando…" : aberto ? "Escreva do seu jeito e toque em Pronto." : "Toque no texto da foto para mudar."}
        </p>
      )}
      {pendente && (
        <AvisoDeErro falha={falha} assunto="mudar o texto da foto" guardado="O que você escreveu continua na foto, mas ainda não está valendo.">
          {falha?.tipo !== "pedido" && (
            <Button type="button" variant="outline" className="bg-background min-h-12 text-base" onClick={() => void salvar(pendente.foto, pendente.antes, pendente.nova)}>
              Guardar de novo
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className="min-h-12 text-base"
            onClick={() => {
              setPendente(null);
              setSalvando(null);
              deuCerto();
            }}
          >
            Deixar como estava
          </Button>
        </AvisoDeErro>
      )}
    </div>
  );
}
