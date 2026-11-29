"use client";

// Avatar realista por selfie (Avaturn): o editor deles roda num iframe (embed gratuito); a pessoa tira as
// fotos lá dentro, e no "Next" o SDK entrega o GLB. Nós só guardamos o GLB no storage do negócio — a selfie
// nunca passa pelo nosso servidor. Subdomínio próprio: NEXT_PUBLIC_AVATURN_SUBDOMAIN (developer.avaturn.me);
// sem ele usamos o "demo" deles, que funciona mas tem limitações.
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const SUBDOMAIN = process.env.NEXT_PUBLIC_AVATURN_SUBDOMAIN || "demo";
const AVATURN_ORIGIN = `https://${SUBDOMAIN}.avaturn.dev`;

export function AvaturnDialog({
  open,
  onOpenChange,
  onExport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Recebe o GLB exportado (o chamador sobe para o Convex). */
  onExport: (glb: Blob) => Promise<void>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"carregando" | "pronto" | "salvando" | "erro">("carregando");
  const exportRef = useRef(onExport);
  useEffect(() => {
    exportRef.current = onExport;
  });

  useEffect(() => {
    if (!open) return;
    let destroyed = false;
    let sdk: { destroy: () => void } | null = null;
    // O SDK do Avaturn não confere quem mandou o postMessage: qualquer janela com referência a esta (um
    // window.opener, outro iframe) poderia forjar o "export" com um GLB qualquer. Barra antes do SDK (captura)
    // tudo que se diz do Avaturn mas não vem do iframe dele (a origem não basta: o editor pode navegar entre
    // subdomínios deles; o `source` é a janela do próprio iframe, que outra página não consegue imitar).
    const guard = (event: MessageEvent) => {
      const claimsAvaturn = typeof event.data === "object" && event.data !== null && "source" in event.data;
      if (!claimsAvaturn) return;
      const frame = container.current?.querySelector("iframe")?.contentWindow ?? null;
      if (!frame || event.source !== frame || !event.origin.startsWith("https://")) event.stopImmediatePropagation();
    };
    window.addEventListener("message", guard, { capture: true });
    // O Radix monta o conteúdo no próximo frame: espera o container existir.
    const start = window.setTimeout(async () => {
      const el = container.current;
      if (!el || destroyed) return;
      try {
        const { AvaturnSDK } = await import("@avaturn/sdk");
        const instance = new AvaturnSDK();
        sdk = instance;
        await instance.init(el, { url: AVATURN_ORIGIN, iframeClassName: "size-full border-0" });
        if (destroyed) return instance.destroy();
        setState("pronto");
        instance.on("export", async (data) => {
          setState("salvando");
          try {
            const res = await fetch(data.url);
            await exportRef.current(await res.blob());
          } catch (error) {
            console.error("avaturn export", error);
            setState("erro");
          }
        });
      } catch (error) {
        console.error("avaturn init", error);
        if (!destroyed) setState("erro");
      }
    }, 50);
    return () => {
      destroyed = true;
      window.clearTimeout(start);
      sdk?.destroy();
      window.removeEventListener("message", guard, { capture: true });
    };
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setState("carregando");
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex h-[92dvh] max-w-[min(960px,96vw)] flex-col gap-3 p-3 sm:max-w-[min(960px,96vw)] sm:p-4">
        <DialogHeader>
          <DialogTitle>Avatar realista pela selfie</DialogTitle>
          <DialogDescription>
            Siga os passos do editor (fotos de frente e de lado), ajuste roupa e cabelo e toque em <strong>Next</strong> no fim. As fotos
            ficam no Avaturn; aqui só guardamos o avatar 3D.
          </DialogDescription>
        </DialogHeader>
        <div className="bg-muted relative min-h-0 flex-1 overflow-hidden rounded-xl">
          <div ref={container} className="absolute inset-0" />
          {state !== "pronto" && (
            <div className="bg-background/80 absolute inset-0 grid place-items-center p-6 text-center text-sm">
              {state === "carregando" && "Abrindo o editor do Avaturn…"}
              {state === "salvando" && "Guardando o seu avatar…"}
              {state === "erro" && "Não deu para abrir ou salvar o avatar agora. Tente de novo ou use o boneco estilizado."}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
