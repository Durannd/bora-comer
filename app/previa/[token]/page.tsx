"use client";

// Prévia do post aberta pelo link do WhatsApp (sem login: o token do link é a permissão). O Reel toca
// com a MESMA composição do Estúdio e o botão gera o MP4 no próprio celular; o agente manda o vídeo
// de volta no chat de quem pediu.
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Film, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { errorMessage } from "@/lib/errors";
import { imageSrc } from "@/lib/media-url";

const ReelPreview = dynamic(() => import("@/components/studio/reel/reel-preview"), {
  ssr: false,
  loading: () => <div className="mx-auto aspect-[9/16] w-full max-w-[340px] animate-pulse rounded-2xl bg-black/80" />,
});

type Phase = { kind: "idle" } | { kind: "rendering"; progress: number } | { kind: "uploading" } | { kind: "done" } | { kind: "error"; message: string };

export default function PreviaPage() {
  const { token } = useParams<{ token: string }>();
  const data = useQuery(api.preview.get, { token });
  const uploadUrl = useMutation(api.preview.uploadUrl);
  const saveVideo = useMutation(api.preview.saveVideo);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const props = useMemo(
    () => (data ? { takes: data.takes, hook: data.hook, cta: data.cta, handle: data.handle ?? undefined } : null),
    [data],
  );

  async function generate() {
    if (!props) return;
    try {
      const mod = await import("@/components/studio/reel/render-reel");
      const support = await mod.reelRenderSupport();
      if (!support.ok) return setPhase({ kind: "error", message: support.reason });
      setPhase({ kind: "rendering", progress: 0 });
      const blob = await mod.renderReelMp4(props, support.codec, (p) => setPhase({ kind: "rendering", progress: p }));
      setPhase({ kind: "uploading" });
      const storageId = await mod.uploadReel(blob, () => uploadUrl({ token }));
      await saveVideo({ token, storageId });
      setPhase({ kind: "done" });
    } catch (error) {
      setPhase({ kind: "error", message: errorMessage(error, "Não deu para gerar o vídeo. Tente de novo.") });
    }
  }

  if (data === undefined)
    return (
      <main className="grid min-h-dvh place-items-center">
        <Loader2 className="text-muted-foreground animate-spin" />
      </main>
    );
  if (data === null)
    return (
      <main className="mx-auto grid min-h-dvh max-w-sm place-items-center px-6 text-center">
        <div>
          <h1 className="font-display mb-2 text-2xl">Link expirado</h1>
          <p className="text-muted-foreground text-sm">Peça a prévia de novo no WhatsApp do Ravi.</p>
        </div>
      </main>
    );

  const busy = phase.kind === "rendering" || phase.kind === "uploading";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 py-6">
      <header>
        <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{data.businessName} · prévia</p>
        <h1 className="font-display text-2xl leading-tight">{data.title}</h1>
      </header>

      {data.format === "reel" ? (
        data.videoUrl ? (
          // preload="none": o MP4 só baixa no play; a capa é a 1ª foto do Reel (pelo cache do site).
          <video
            src={data.videoUrl}
            poster={imageSrc(data.takes.find((t) => t.kind === "image")?.src)}
            controls
            playsInline
            preload="none"
            className="mx-auto aspect-[9/16] w-full max-w-[340px] rounded-2xl bg-black"
          />
        ) : props && props.takes.length ? (
          <ReelPreview {...props} autoPlay />
        ) : (
          <p className="text-muted-foreground rounded-xl border border-dashed p-6 text-center text-sm">Sem mídia disponível para este Reel.</p>
        )
      ) : (
        <div className="flex snap-x gap-2 overflow-x-auto">
          {(data.slideImages.length ? data.slideImages : data.takes.map((t) => t.src)).map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={imageSrc(src)} alt={`Imagem ${i + 1}`} className="aspect-[4/5] w-4/5 shrink-0 snap-center rounded-2xl object-cover" />
          ))}
        </div>
      )}

      {data.format === "reel" && data.canSendVideo && (
        <section className="bg-card rounded-2xl border p-4">
          {phase.kind === "done" ? (
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-800">
              <CheckCircle2 className="size-5" /> Vídeo pronto! Ele já está a caminho do seu WhatsApp.
            </p>
          ) : (
            <>
              <p className="text-muted-foreground mb-3 text-sm">
                {data.videoUrl
                  ? "Quer refazer o vídeo? Ele é gerado aqui no seu celular e volta para o WhatsApp."
                  : "O vídeo é gerado aqui no seu celular (leva alguns segundos) e eu mando ele no WhatsApp."}
              </p>
              <Button className="bg-ember hover:bg-ember/90 h-12 w-full text-white" disabled={busy} onClick={generate}>
                {busy ? <Loader2 className="animate-spin" /> : <Film />}
                {phase.kind === "rendering"
                  ? `Gerando… ${Math.round(phase.progress * 100)}%`
                  : phase.kind === "uploading"
                    ? "Enviando…"
                    : data.videoUrl
                      ? "Gerar de novo"
                      : "Gerar vídeo"}
              </Button>
              {phase.kind === "error" && (
                <p role="alert" className="text-destructive mt-2 text-sm">
                  {phase.message}
                </p>
              )}
              <p className="text-muted-foreground mt-2 text-xs">Deixe esta tela aberta até terminar.</p>
            </>
          )}
        </section>
      )}

      <section className="bg-card rounded-2xl border p-4 text-sm">
        <h2 className="mb-1 font-medium">Legenda</h2>
        <p className="whitespace-pre-line">{data.caption}</p>
        {data.hashtags.length > 0 && <p className="text-muted-foreground mt-2 text-xs">{data.hashtags.join(" ")}</p>}
      </section>
      <p className="text-muted-foreground text-center text-xs">Para aprovar ou rejeitar, use os botões no WhatsApp.</p>
    </main>
  );
}
