"use client";

import { useAction, useQuery } from "convex/react";
import { ImagePlus, Loader2, WandSparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoleNote } from "@/components/app/role-note";
import { useCan } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { errorMessage } from "@/lib/errors";

export const EMPTY_LIBRARY_TEXT = "Sua biblioteca está vazia. Suba fotos e vídeos reais em Posts.";

export function CreatePostButton({
  businessId,
  trendId,
  insightId,
  label: labelProp,
  size = "sm",
}: {
  businessId: Id<"businesses">;
  trendId?: Id<"trends">;
  insightId?: Id<"insights">;
  label?: string;
  size?: "sm" | "default";
}) {
  const create = useAction(api.nina.createPost);
  const say = useRaviVoice();
  const label = labelProp ?? say("Criar post com a Nina");
  // A6: createPost exige conteudo_criar; sem a permissão a query lançaria e derrubaria a tela.
  const canCreate = useCan("conteudo_criar");
  const library = useQuery(api.media.count, canCreate ? { businessId } : "skip");
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const naTela = useRef(true);
  useEffect(() => {
    naTela.current = true;
    return () => {
      naTela.current = false;
    };
  }, []);

  if (!canCreate) return <RoleNote cap="conteudo_criar" />;

  // Biblioteca sem mídia pronta: em vez de gastar uma chamada, leva o dono para subir fotos reais.
  if (library && !library.hasMedia) {
    const analyzing = library.total > 0;
    const hint = analyzing ? "Suas mídias ainda estão sendo analisadas. Já já dá para criar o post." : EMPTY_LIBRARY_TEXT;
    if (pathname.startsWith("/estudio")) {
      return (
        <Button size={size} variant="outline" disabled title={hint} aria-label={`${label}: ${hint}`}>
          {analyzing ? <Loader2 className="animate-spin" /> : <ImagePlus />} {analyzing ? "Analisando mídias…" : "Suba fotos para criar"}
        </Button>
      );
    }
    return (
      <Button size={size} variant="outline" asChild title={hint}>
        <Link href="/estudio" aria-label={hint}>
          <ImagePlus /> {analyzing ? "Mídias em análise" : "Suba fotos em Posts"}
        </Link>
      </Button>
    );
  }

  return (
    <Button
      size={size}
      className="bg-ember hover:bg-ember/90 text-white"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await create({
            businessId,
            trendId,
            insightId,
          });
          const pronto = say("Roteiro pronto para aprovação em Posts", "Post pronto. Veja se você gostou.");
          // Foi para outra tela enquanto esperava: só avisa, sem tirar a pessoa de lá.
          if (naTela.current) {
            toast.success(pronto);
            router.push("/estudio");
          } else toast.success(pronto, { duration: 15000, action: { label: "Ver", onClick: () => router.push("/estudio") } });
        } catch (error) {
          const message = say(errorMessage(error, "Não consegui fazer o post agora. Tente de novo."));
          toast.error(message, /biblioteca/i.test(message) ? { action: { label: "Abrir Posts", onClick: () => router.push("/estudio") } } : undefined);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <WandSparkles />} {busy ? say("Nina roteirizando…", "Fazendo o post…") : label}
    </Button>
  );
}
